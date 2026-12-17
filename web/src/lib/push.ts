// Device-local push consent. Register only the current user's browser subscription and detach it on logout.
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

export async function savePush(subscription: PushSubscription, userId: number, token: string) {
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

export async function restorePush(userId: number, token: string) {
  if (!pushSupported() || !pushOwner()) return;
  if (pushOwner() !== String(userId) || Notification.permission !== "granted") {
    await stopPush(token);
    return;
  }
  const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (subscription && pushOwner() === String(userId)) await savePush(subscription, userId, token);
}
