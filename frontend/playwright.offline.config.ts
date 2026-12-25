import { defineConfig } from "@playwright/test";

/** Runs against the finished static build in out/, which has the service worker. Build first. */
export default defineConfig({
  testDir: "./tests/offline",
  use: { baseURL: "http://localhost:3200/RiqoPDF/" },
  webServer: {
    command: "node scripts/serve-out.mjs",
    env: { NEXT_PUBLIC_BASE_PATH: "/RiqoPDF", PORT: "3200" },
    url: "http://localhost:3200/RiqoPDF/",
    reuseExistingServer: false,
  },
});
