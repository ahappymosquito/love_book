// Network-only navigation, offline retry and private Web Push notices with same-origin, credential-free targets.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function notificationPath(path) {
  return typeof path === "string" && /^\/(timeline\/\d+|todo\?meeting=\d+|me)$/.test(path) ? path : "/timeline";
}

self.addEventListener("push", (event) => {
  let path = "/timeline";
  try {
    path = notificationPath(event.data?.json()?.path);
  } catch {
    // Every delivery must show a notification, even without a valid destination.
  }
  event.waitUntil(self.registration.showNotification("Love Book", {
    body: path === "/me" ? "这台设备可以收到手账提醒了。" : "你有一条新的手账消息。",
    icon: "/book-192.png",
    data: { path },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = notificationPath(event.notification.data?.path);
  event.waitUntil(self.clients.openWindow(new URL(path, self.location.origin).href));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.mode !== "navigate" || request.headers.has("Authorization")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || /^\/(api|admin|_next)(\/|$)/.test(url.pathname)) return;
  event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>暂时离线 · Love Book</title>
<style>
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;text-align:center;
background:#fff4eb;color:#543638;font:16px/1.6 system-ui}main{padding:24px}h1{font-size:22px}
button{border:0;border-radius:24px;background:#a63e56;color:white;padding:12px 26px;font:inherit}
</style></head><body><main><h1>暂时没连上手账</h1><p>连上网络后再试一次吧。</p>
<button onclick="location.reload()">重新打开</button></main>
<script>addEventListener('online',()=>location.reload(),{once:true})</script></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } },
  )));
});
