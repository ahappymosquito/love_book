// Verify production PWA assets and the update marker across all loaded chunks, using an ephemeral loopback Next server.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import next from "next";

const app = next({ dev: false, hostname: "127.0.0.1" });
const server = createServer(app.getRequestHandler());
const deadline = setTimeout(() => {
  console.error("PWA verification timed out");
  process.exit(1);
}, 25000);

async function verify() {
  await app.prepare();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  console.log(`PWA smoke test pid=${process.pid} ${base}`);
  async function get(path, mime) {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(4000), redirect: "error" });
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type") || "", mime, path);
    if (["/manifest.webmanifest", "/sw.js", "/pwa-build"].includes(path)) {
      assert.match(response.headers.get("cache-control") || "", /no-store/, path);
    }
    return response;
  }
  const html = await (await get("/", /text\/html/)).text();
  assert.match(html, /rel="manifest" href="\/manifest.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon" href="\/apple-touch-icon.png"/);
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(html, /viewport-fit=cover/);
  const manifest = await (await get("/manifest.webmanifest", /application\/manifest\+json/)).json();
  for (const src of ["/apple-touch-icon.png", ...manifest.icons.map((icon) => icon.src)]) {
    await (await get(src, /image\/png/)).arrayBuffer();
  }
  await (await get("/sw.js", /javascript/)).text();
  const { build } = await (await get("/pwa-build", /application\/json/)).json();
  assert.equal(build, (await readFile(".next/BUILD_ID", "utf8")).trim());
  const chunks = Array.from(html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g), (match) => match[1]);
  const sources = await Promise.all(chunks.map(async (src) => (await get(src, /javascript/)).text()));
  assert.ok(sources.some((source) => source.includes("/pwa-build") && source.includes(build)), "stale client build marker");
  console.log("Manifest, launcher icons, worker and build marker passed.");
}

try {
  await verify();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (server.listening) {
    server.close();
    server.closeAllConnections();
    await once(server, "close");
  }
  await app.close();
  clearTimeout(deadline);
  console.log("PWA test server closed.");
}
