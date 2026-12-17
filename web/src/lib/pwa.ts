// Device-specific install help and conservative, testable rules for foreground upgrades.
export type InstallPlatform = "ios" | "android" | "desktop" | "embedded";

export function installPlatform(agent: string, touches: number): InstallPlatform {
  if (/MicroMessenger|QQ\/|Weibo|; wv\)/i.test(agent)) return "embedded";
  if (/iPhone|iPad|iPod/i.test(agent) || (/Macintosh/i.test(agent) && touches > 1)) return "ios";
  return /Android/i.test(agent) ? "android" : "desktop";
}

export function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function safeToUpgrade(state: {
  url: URL; visible: boolean; standalone: boolean; persisted: boolean;
  busy: boolean; idleMs: number; lastAttempt: number; now: number;
}): boolean {
  const { url } = state;
  return state.standalone && state.visible && state.persisted && !state.busy &&
    state.idleMs >= 30_000 && state.now - state.lastAttempt > 5 * 60_000 &&
    url.pathname === "/timeline" && !url.hash && !url.searchParams.has("token");
}

export async function latestBuild(): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch("/pwa-build", {
      credentials: "omit", cache: "no-store", signal: controller.signal, referrerPolicy: "no-referrer",
    });
    if (!response.ok) return null;
    const { build } = await response.json();
    return typeof build === "string" && /^[a-f0-9-]{36}$/i.test(build) ? build : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
