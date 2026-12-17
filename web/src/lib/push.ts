// Default to reminders after system consent, remember per-account opt-outs on this device and detach on logout.
import { apiRequest } from "./api";
import { readLocal, writeLocal } from "./browser-storage";
import { useAppStore } from "./store";

const OWNER = "love-book:push-owner";

export function pushSupported(): boolean {
  return window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function pushOwner(): string | null {
  return readLocal(OWNER);
}

async function savePush(subscription: PushSubscription, userId: number, token: string) {
  const keys = subscription.toJSON().keys;
  if (!keys?.auth || !keys.p256dh || useAppStore.getState().token !== token) throw new Error("Cannot subscribe");
  await apiRequest<void>("/push/subscription", {
    method: "PUT", silent: true,
    json: { endpoint: subscription.endpoint, auth: keys.auth, p256dh: keys.p256dh },
  });
  if (useAppStore.getState().token !== token || !writeLocal(OWNER, String(userId))) {
    await subscription.unsubscribe();
    throw new Error("Cannot save device preference");
  }
}

export async function stopPush(token: string | null) {
  writeLocal(OWNER, null);
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const remove = token ? apiRequest<void>("/push/subscription", {
    method: "DELETE", silent: true, withAuth: false,
    headers: { Authorization: `Bearer ${token}` }, json: { endpoint: subscription.endpoint },
  }).catch(() => undefined) : Promise.resolve();
  await subscription.unsubscribe();
  await remove;
}

const preferenceKey = (userId: number) => `love-book:push-disabled:${userId}`;

export function pushDisabled(userId: number) {
  return readLocal(preferenceKey(userId)) === "1";
}

export function disablePush(userId: number, token: string) {
  writeLocal(preferenceKey(userId), "1");
  return stopPush(token);
}

export async function preparePush() {
  const [registration, data] = await Promise.all([
    navigator.serviceWorker.ready,
    apiRequest<{ public_key: string }>("/push/key", { silent: true }),
  ]);
  return { registration, key: data.public_key };
}

export async function enablePush(
  setup: Awaited<ReturnType<typeof preparePush>>, userId: number, token: string, automatic = false,
) {
  if (useAppStore.getState().token !== token || (automatic && pushDisabled(userId))) return;
  // Keep subscribe synchronous with the button tap when permission has not yet been granted.
  const subscription = await setup.registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: setup.key,
  });
  try {
    if (automatic && pushDisabled(userId)) throw new Error("Reminders disabled");
    await savePush(subscription, userId, token);
    if (automatic && pushDisabled(userId)) await stopPush(token);
    if (!automatic) writeLocal(preferenceKey(userId), null);
  } catch (error) {
    await subscription.unsubscribe();
    throw error;
  }
}

async function syncPush(userId: number, token: string) {
  if (!pushSupported() || useAppStore.getState().token !== token) return;
  if (pushOwner() && pushOwner() !== String(userId)) await stopPush(token);
  if (pushDisabled(userId) || Notification.permission !== "granted") {
    if (pushOwner()) await stopPush(token);
    return;
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (useAppStore.getState().token !== token || pushDisabled(userId)) return;
  if (subscription && pushOwner() === String(userId)) {
    await savePush(subscription, userId, token);
    if (pushDisabled(userId)) await stopPush(token);
  } else {
    await enablePush(await preparePush(), userId, token, true);
  }
}

// The settings screen and app shell can mount together. Only create one device subscription.
let pending: { token: string; work: Promise<void> } | undefined;

export function restorePush(userId: number, token: string) {
  if (pending?.token === token) return pending.work;
  const work = syncPush(userId, token).finally(() => {
    if (pending?.work === work) pending = undefined;
  });
  pending = { token, work };
  return work;
}
