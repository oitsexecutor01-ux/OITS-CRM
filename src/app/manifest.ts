import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "OITS CRM",
    short_name: "OITS CRM",
    description: "Sales workflow and client management",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffcc6b",
    icons: [
      { src: "/pwa/oits-crm-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/oits-crm-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/oits-crm-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
