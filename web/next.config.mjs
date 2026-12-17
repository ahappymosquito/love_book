// Use the same per-build identifier in the app and update probe, even between releases with the same VERSION.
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
  transpilePackages: ["three"],
};

export default nextConfig;
