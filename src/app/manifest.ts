import type { MetadataRoute } from "next";

/** The web app manifest: what the home screen and install prompt show for Tidal. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tidal",
    short_name: "Tidal",
    description: "Task tracker for teams: boards, subtasks and an audit trail",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#08090a",
    theme_color: "#5e6ad2",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
