"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Chrome and Edge offer this event when the site can be installed. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

let installPrompt: InstallPromptEvent | null = null;

/** Registers the service worker. Installed copies also save the whole site. */
export function OfflineSupport() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const saveEverything = async () => (await navigator.serviceWorker.ready).active?.postMessage("save-everything");
    navigator.serviceWorker.register(`${BASE}/sw.js`).then(
      () => {
        if (window.matchMedia("(display-mode: standalone)").matches) saveEverything();
      },
      () => {}, // Private windows can refuse. The site works without it.
    );
    const remember = (event: Event) => {
      event.preventDefault();
      installPrompt = event as InstallPromptEvent;
      window.dispatchEvent(new Event("riqopdf-installable"));
    };
    window.addEventListener("beforeinstallprompt", remember);
    window.addEventListener("appinstalled", saveEverything);
    return () => {
      window.removeEventListener("beforeinstallprompt", remember);
      window.removeEventListener("appinstalled", saveEverything);
    };
  }, []);
  return null;
}

/** Only shows up in browsers that can install the site from a button. */
export function InstallButton() {
  const [installable, setInstallable] = useState(false);
  useEffect(() => {
    const update = () => setInstallable(installPrompt !== null);
    update();
    window.addEventListener("riqopdf-installable", update);
    window.addEventListener("appinstalled", update);
    return () => {
      window.removeEventListener("riqopdf-installable", update);
      window.removeEventListener("appinstalled", update);
    };
  }, []);

  if (!installable) return null;
  return (
    <div className="mt-6 flex flex-col items-center gap-2">
      <Button
        variant="outline"
        onClick={async () => {
          await installPrompt?.prompt();
          installPrompt = null; // Each prompt works once.
          setInstallable(false);
        }}
      >
        <Download size={16} />
        Install RiqoPDF
      </Button>
      <p className="text-xs text-neutral-500 dark:text-neutral-400">Tools marked “In your browser” then work offline too.</p>
    </div>
  );
}
