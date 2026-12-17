// Simulate browser consent, opt-out, session changes and subscription renewal without sending notifications.
import { afterEach, expect, it, vi } from "vitest";
import { disablePush, enablePush, preparePush, pushDisabled, pushOwner, restorePush, stopPush } from "./push";
import { useAppStore } from "./store";

function device(permission: NotificationPermission = "granted") {
  const storage = new Map<string, string>();
  const subscription = {
    endpoint: "https://example.invalid/test",
    toJSON: () => ({ keys: { auth: "test", p256dh: "point" } }),
    unsubscribe: vi.fn(async () => true),
  };
  const pushManager = {
    getSubscription: vi.fn<() => Promise<typeof subscription | null>>().mockResolvedValue(null),
    subscribe: vi.fn(async () => subscription),
  };
  const registration = { pushManager };
  const serviceWorker = { ready: Promise.resolve(registration), getRegistration: async () => registration };
  vi.stubGlobal("navigator", { serviceWorker });
  vi.stubGlobal("Notification", { permission });
  vi.stubGlobal("window", {
    isSecureContext: true, PushManager: {}, Notification,
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  const fetch = vi.fn(async (url: string, _init: RequestInit) =>
    url.endsWith("/key") ? Response.json({ public_key: "key" }) : new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  useAppStore.setState({ token: "first" });
  return { fetch, pushManager, subscription };
}

afterEach(() => {
  useAppStore.setState(useAppStore.getInitialState());
  vi.unstubAllGlobals();
});

it.each(["default", "denied"] as const)("never requests permission automatically when %s", async (permission) => {
  const { fetch, pushManager } = device(permission);
  await restorePush(1, "first");
  expect(fetch).not.toHaveBeenCalled();
  expect(pushManager.subscribe).not.toHaveBeenCalled();
});

it("enables by default with permission, deduplicates startup and renews a missing subscription", async () => {
  const { fetch, pushManager, subscription } = device();
  await Promise.all([restorePush(1, "first"), restorePush(1, "first")]);
  expect(pushManager.subscribe).toHaveBeenCalledExactlyOnceWith({ userVisibleOnly: true, applicationServerKey: "key" });
  expect(pushOwner()).toBe("1");
  pushManager.getSubscription.mockResolvedValueOnce(subscription);
  await restorePush(1, "first");
  expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
  await restorePush(1, "first");
  expect(pushManager.subscribe).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls.filter(([, opts]) => opts.method === "PUT")).toHaveLength(3);
});

it("keeps a manual opt-out through logout and permits explicit re-enabling", async () => {
  const { pushManager, subscription } = device();
  await restorePush(1, "first");
  pushManager.getSubscription.mockResolvedValueOnce(subscription);
  await disablePush(1, "first");
  expect(subscription.unsubscribe).toHaveBeenCalledOnce();
  expect(pushOwner()).toBeNull();
  await stopPush("first");
  useAppStore.setState({ token: "second" });
  await restorePush(1, "second");
  expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
  expect(pushDisabled(1)).toBe(true);
  expect(pushDisabled(2)).toBe(false);
  await enablePush(await preparePush(), 1, "second");
  expect(pushDisabled(1)).toBe(false);
  expect(pushOwner()).toBe("1");
});

it("removes a revoked subscription and never binds a stale session", async () => {
  const { pushManager, subscription } = device();
  await restorePush(1, "first");
  pushManager.getSubscription.mockResolvedValueOnce(subscription);
  vi.stubGlobal("Notification", { permission: "denied" });
  await restorePush(1, "first");
  expect(subscription.unsubscribe).toHaveBeenCalledOnce();
  expect(pushOwner()).toBeNull();
  vi.stubGlobal("Notification", { permission: "granted" });
  useAppStore.setState({ token: "second" });
  await restorePush(1, "first");
  expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
  await restorePush(2, "second");
  expect(pushOwner()).toBe("2");
});
