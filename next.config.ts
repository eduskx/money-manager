import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // CSV import uploads a bank export (MAX_IMPORT_BYTES = 1.5 MB in
      // src/lib/import/index.ts). The default limit is 1 MB.
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
