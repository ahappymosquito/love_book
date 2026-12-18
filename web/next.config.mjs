// Share the app build ID with the update probe, disable caching for PWA entry points and use standard Next.js asset handling.
import { randomUUID } from "node:crypto";

const build = process.env.LOVE_BOOK_WEB_BUILD ??= randomUUID();

/** @type {import('next').NextConfig} */
const nextConfig = {
  generateBuildId: async () => build,
  env: { NEXT_PUBLIC_BOOK_BUILD: build },
  async headers() {
    return ["/sw.js", "/manifest.webmanifest", "/pwa-build"].map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: "no-store" }],
    }));
  },
  reactStrictMode: true,
};

export default nextConfig;
