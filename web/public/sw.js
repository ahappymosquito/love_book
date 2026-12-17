// Network-only page navigation. Keep private data out of Cache Storage and serve a self-contained retry page offline.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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
