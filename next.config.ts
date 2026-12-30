import type { NextConfig } from "next";

// Inline scripts stay allowed: the theme script must run before the first
// paint, and a nonce per request would make the static pages (/login) dynamic.
// Everything else is limited to this site: no foreign scripts, no data sent
// elsewhere, no framing (clickjacking), no plugins.
const isDev = process.env.NODE_ENV === "development";
const contentSecurityPolicy = [
  "default-src 'self'",
  // React needs eval in development only.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The service worker (Web Push) must never be served from a cache, or a
  // fix would reach installed apps only days later.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // After the rule for every path: for the same header the last one wins.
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
    // Without a connection, navigations and server actions wait and are sent
    // once it is back, instead of throwing the page away (OfflineNotice).
    useOffline: true,
    serverActions: {
      // CSV import uploads a bank export (MAX_IMPORT_BYTES = 1.5 MB in
      // src/lib/import/index.ts). The default limit is 1 MB.
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
