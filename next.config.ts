import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/sw.js", headers: [
      { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
      { key: "Service-Worker-Allowed", value: "/" },
      { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
    ] }];
  },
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
