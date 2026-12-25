import { languageIsSet } from "./i18n/language";

/** Chrome and Edge pass on files that were opened with an installed site. */
interface LaunchQueue {
  setConsumer(consumer: (launch: { files: readonly FileSystemFileHandle[] }) => void): void;
}

/** Files shared from another app wait in the service worker (public/sw.js). */
async function pickUpShared(): Promise<File[]> {
  const worker = (await navigator.serviceWorker.ready).active;
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => resolve(data);
    worker!.postMessage("pick-up", [port2]);
  });
}

/** Calls back with files that came from outside the site. Returns how to stop. */
export function onOpenedFiles(callback: (files: File[]) => void): () => void {
  let stopped = false;
  const pass = (files: File[]) => {
    if (!stopped && files.length) callback(files);
  };
  const { launchQueue } = window as unknown as { launchQueue?: LaunchQueue };
  // The page is built again if the language changes, and files only come once.
  languageIsSet.then(() => {
    if (stopped) return;
    launchQueue?.setConsumer(({ files }) => {
      Promise.all(files.map((handle) => handle.getFile())).then(pass, () => {});
    });
    if (new URLSearchParams(location.search).has("shared") && "serviceWorker" in navigator) pickUpShared().then(pass, () => {});
  });
  return () => {
    stopped = true;
  };
}
