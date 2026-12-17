// Test the install files, offline and push worker, mobile updates and device-session boundaries without a browser.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installPlatform, isStandalone, latestBuild, safeToUpgrade } from "./pwa";
import { TOKEN_KEY, useAppStore } from "./store";
import { api } from "./api";

afterEach(() => {
  useAppStore.setState(useAppStore.getInitialState());
  vi.unstubAllGlobals();
});

it("starts at a clean root and ships correctly sized Android and Apple icons", () => {
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  expect(manifest).toMatchObject({ id: "/", start_url: "/", scope: "/", display: "standalone" });
  expect(manifest.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ sizes: "192x192", purpose: "any" }),
    expect.objectContaining({ sizes: "512x512", purpose: "any" }),
    expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
  ]));
  for (const { src, sizes } of [...manifest.icons, { src: "/apple-touch-icon.png", sizes: "180x180" }]) {
    const png = readFileSync("public" + src);
    expect(png.toString("ascii", 1, 4)).toBe("PNG");
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
  }
});

it("covers iPhone, iPad desktop mode, Android, embedded browsers and standalone launches", () => {
  expect(installPlatform("iPhone Safari", 5)).toBe("ios");
  expect(installPlatform("Macintosh Safari", 5)).toBe("ios");
  expect(installPlatform("Android Chrome", 5)).toBe("android");
  expect(installPlatform("iPhone MicroMessenger", 5)).toBe("embedded");
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
  vi.stubGlobal("navigator", { standalone: true });
  expect(isStandalone()).toBe(true);
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
  expect(isStandalone()).toBe(true);
});

describe("automatic updates", () => {
  const ready = {
    url: new URL("https://book.test/timeline?month=2026-12"), standalone: true, persisted: true,
    visible: true, busy: false, idleMs: 31_000, now: 1_000_000, lastAttempt: 0,
  };
  it("refreshes only a quiet persisted timeline and prevents reload loops", () => {
    expect(safeToUpgrade(ready)).toBe(true);
    for (const change of [
      { busy: true }, { visible: false }, { standalone: false }, { persisted: false },
      { idleMs: 1000 }, { lastAttempt: 999_900 },
    ]) expect(safeToUpgrade({ ...ready, ...change })).toBe(false);
    for (const path of ["/", "/me", "/create", "/todo", "/timeline/1", "/journal", "/timeline#token=x", "/timeline?token=x"]) {
      expect(safeToUpgrade({ ...ready, url: new URL(path, ready.url) })).toBe(false);
    }
  });

  it("ignores failed probes and sends no credentials or referrer", async () => {
    const build = "12345678-1234-1234-1234-123456789abc";
    const fetch = vi.fn().mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json({ build: "bad" })).mockResolvedValueOnce(Response.json({ build }));
    vi.stubGlobal("fetch", fetch);
    expect(await latestBuild()).toBeNull();
    expect(await latestBuild()).toBeNull();
    expect(await latestBuild()).toBe(build);
    expect(fetch).toHaveBeenCalledWith("/pwa-build", expect.objectContaining({
      credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
    }));
  });
});

it("only intercepts same-origin page navigations and keeps the offline fallback free of user data", async () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const fetch = vi.fn().mockRejectedValue(new Error("offline"));
  const origin = "https://book.test";
  const self = { location: { origin }, addEventListener: (type: string, fn: (event: unknown) => void) => { handlers[type] = fn; } };
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self, URL, Response, fetch });
  const respondWith = vi.fn();
  const request = { method: "GET", mode: "navigate", url: origin + "/", headers: new Headers() };
  for (const change of [
    { method: "POST" }, { mode: "cors" }, { url: origin + "/api/images/1" },
    { url: origin + "/admin" }, { url: "https://other.test/" },
    { headers: new Headers({ Authorization: "Bearer private" }) },
  ]) handlers.fetch({ request: { ...request, ...change }, respondWith });
  expect(respondWith).not.toHaveBeenCalled();
  handlers.fetch({ request: { ...request, url: origin + "/?token=private" }, respondWith });
  const page = await respondWith.mock.calls[0][0] as Response;
  expect(page.headers.get("cache-control")).toBe("no-store");
  const html = await page.text();
  expect(html).toContain("重新打开");
  expect(html).not.toContain("private");
  expect(fetch).toHaveBeenCalledWith(expect.anything(), { cache: "no-store" });
});

it("keeps push content generic and opens only supported internal routes", async () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const self = {
    location: { origin: "https://book.test" }, registration: { showNotification }, clients: { openWindow },
    addEventListener: (type: string, fn: (event: unknown) => void) => { handlers[type] = fn; },
  };
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self, URL });
  const waitUntil = vi.fn();
  handlers.push({ data: { json: () => ({ path: "/timeline/7", body: "secret" }) }, waitUntil });
  expect(showNotification).toHaveBeenCalledWith("Love Book", expect.objectContaining({
    body: "你有一条新的手账消息。", data: { path: "/timeline/7" },
  }));
  for (const path of ["/todo?meeting=9", "/timeline/7", "/me", "//other.test/", "/timeline?token=x"]) {
    handlers.notificationclick({ notification: { data: { path }, close: vi.fn() }, waitUntil });
    const safe = path.startsWith("//") || path.includes("token") ? "/timeline" : path;
    expect(openWindow).toHaveBeenLastCalledWith("https://book.test" + safe);
  }
});

it("restores the previous session, validates new credentials separately, and clears on logout", async () => {
  const data = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  } });
  const store = useAppStore.getState;
  store().setToken("saved");
  useAppStore.setState({ token: null });
  store().hydrate();
  expect(store().token).toBe("saved");
  const fetch = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", fetch);
  await expect(api.me({ silent: true, credential: "incoming" })).rejects.toMatchObject({ status: 0 });
  expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    headers: { Authorization: "Bearer incoming" }, cache: "no-store",
  }));
  expect(data.get(TOKEN_KEY)).toBe("saved");
  store().logout();
  expect(data.has(TOKEN_KEY)).toBe(false);
});

it("does not crash, persist, or reload a session when storage is blocked", () => {
  vi.stubGlobal("window", { get localStorage() { throw new Error("denied"); } });
  const store = useAppStore.getState;
  store().hydrate();
  expect(store().hydrated).toBe(true);
  store().setToken("temporary");
  expect(store()).toMatchObject({ memoryOnly: true, token: "temporary" });
  store().logout();
  expect(store().token).toBeNull();
});
