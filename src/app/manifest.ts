import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Make My Drive Fun", short_name: "Drive Fun", description: "Road trips planned from real data.", start_url: "/", display: "standalone", background_color: "#ffffff", theme_color: "#00664f",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
