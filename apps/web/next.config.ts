import type { NextConfig } from "next";

if (process.env.VERCEL && !process.env.API_ORIGIN) {
  throw new Error("API_ORIGIN must be set for this environment");
}

const nextConfig: NextConfig = {
  devIndicators: false,
  transpilePackages: ["@tasksight/shared"],
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${process.env.API_ORIGIN || "http://localhost:4000"}/:path*`,
      },
    ];
  },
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
