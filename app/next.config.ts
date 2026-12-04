import type { NextConfig } from "next";

// ADR-005 FE-02: no Cache Components; every page reads live local SQLite data.
const nextConfig: NextConfig = {
  serverExternalPackages: ["sharp", "@typesafe-ai/sdk"],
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
