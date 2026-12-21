import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import manifest from "../src/app/manifest";

const root = fileURLToPath(new URL(".", import.meta.url));
const repo = resolve(root, "..");
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repo, "VITE_");
  const backend = env.VITE_API_URL || process.env.VITE_API_URL;
  if (mode === "production" && !backend) throw new Error("Set VITE_API_URL to the HTTPS Render backend URL before building the Firebase frontend.");
  if (backend) {
    const url = new URL(backend);
    if (url.pathname !== "/" || url.search || url.hash || url.username || url.password || (url.protocol !== "https:" && !(mode !== "production" && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) throw new Error("VITE_API_URL must be a backend origin (HTTPS in production).");
  }
  return {
    root, envDir: repo, publicDir: resolve(repo, "public"),
    plugins: [react(), tailwindcss(), { name: "crm-manifest", generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: JSON.stringify(manifest()) });
      this.emitFile({ type: "asset", fileName: "favicon.ico", source: readFileSync(resolve(repo, "src/app/favicon.ico")) });
    } }],
    define: { "import.meta.env.VITE_API_URL": JSON.stringify(backend || "http://localhost:3000"), "process.env.NODE_ENV": JSON.stringify(mode) },
    resolve: { alias: {
      "@": resolve(repo, "src"),
      "next/link": resolve(root, "src/next/link.tsx"),
      "next/navigation": resolve(root, "src/next/navigation.tsx"),
      "next/image": resolve(root, "src/next/image.tsx"),
      "next/script": resolve(root, "src/next/script.tsx"),
    } },
    build: { outDir: resolve(repo, "dist"), emptyOutDir: true },
    server: { port: 5173 },
  };
});
