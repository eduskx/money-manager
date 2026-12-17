import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The service worker (Web Push) must never be served from a cache, or a
  // fix would reach installed apps only days later.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  experimental: {
    serverActions: {
      // CSV import uploads a bank export (MAX_IMPORT_BYTES = 1.5 MB in
      // src/lib/import/index.ts). The default limit is 1 MB.
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
