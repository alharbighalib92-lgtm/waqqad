import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every FASILY screen depends on the signed-in user, so pages render per request.
  cacheComponents: false,
  experimental: { serverActions: { bodySizeLimit: "45mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
