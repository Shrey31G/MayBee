import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The marketing pages are static files in public/ (built with their own
  // design kit in public/assets). Rewrites keep the clean addresses.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", destination: "/landing.html" },
        { source: "/how-it-works", destination: "/how-it-works.html" },
        { source: "/ledger", destination: "/ledger.html" },
        { source: "/faq", destination: "/faq.html" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
