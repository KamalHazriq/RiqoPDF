import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RiqoPDF",
    short_name: "RiqoPDF",
    description: "A free, privacy-first PDF toolkit.",
    start_url: `${BASE}/`,
    scope: `${BASE}/`,
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#004cc0",
    icons: [
      { src: `${BASE}/icon.png`, sizes: "512x512", type: "image/png" },
      { src: `${BASE}/apple-icon.png`, sizes: "180x180", type: "image/png" },
    ],
  };
}
