import type { MetadataRoute } from "next";
import { getTool } from "@/lib/tools-catalog";

export const dynamic = "force-static";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** What people can send here from other apps, or open with RiqoPDF. */
const FILES = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
};
const SHORTCUTS = ["merge-pdf", "compress-pdf", "sign-pdf", "pdf-to-word"];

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
    // The service worker (public/sw.js) receives shared files and passes them to the page.
    share_target: {
      action: `${BASE}/open/`,
      method: "post",
      enctype: "multipart/form-data",
      params: { files: [{ name: "files", accept: Object.keys(FILES) }] },
    },
    file_handlers: [{ action: `${BASE}/open/`, accept: FILES }],
    shortcuts: SHORTCUTS.map((slug) => ({ name: getTool(slug)!.name, url: `${BASE}/tools/${slug}/` })),
  };
}
