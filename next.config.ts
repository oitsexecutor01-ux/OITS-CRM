import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  webpack(config) {
    // Reuse Next's CSS pipeline (including CSS modules), compiling Tailwind first.
    function addTailwind(rules: typeof config.module.rules) {
      for (const rule of rules) {
        if (!rule || typeof rule !== "object") continue;
        if (rule.oneOf) addTailwind(rule.oneOf);
        if (rule.rules) addTailwind(rule.rules);
        if (Array.isArray(rule.use) && rule.use.some((entry: string | { loader?: string }) => {
          const loader = typeof entry === "string" ? entry : entry?.loader;
          return loader?.includes("/css-loader/");
        })) rule.use.push({ loader: "@tailwindcss/turbopack" });
      }
    }
    addTailwind(config.module.rules);
    return config;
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
