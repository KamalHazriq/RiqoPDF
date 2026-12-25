// Lets the site open without a connection. It keeps copies of the site's own
// pages and code, and nothing else: documents never pass through here, because
// tools on your device don't make requests, and uploads aren't GET requests to
// this site.
const CACHE = "riqopdf-app";
const BASE = new URL("./", self.location).pathname;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

/** Files whose name changes whenever their content does. */
const isFixed = (path) => path.startsWith(`${BASE}_next/static/`);

/** One copy per file, whatever comes after the "?". */
const nameOf = ({ url }) => url.split(/[?#]/)[0];

/** Get a file and keep a copy. A copy that can't be saved, for example because the disk is full, doesn't matter. */
async function fetchAndKeep(event) {
  const response = await fetch(event.request);
  if (response.status === 200) {
    const copy = response.clone();
    event.waitUntil(
      caches
        .open(CACHE)
        .then((cache) => cache.put(nameOf(event.request), copy))
        .catch(() => {}),
    );
  }
  return response;
}

const fromCache = async (request) => (await caches.open(CACHE)).match(nameOf(request));

async function answer(event) {
  const { request } = event;
  if (isFixed(new URL(request.url).pathname)) return (await fromCache(request)) ?? fetchAndKeep(event);
  // Everything else comes from the network when there is one, so nobody is
  // left on an old version.
  try {
    return await fetchAndKeep(event);
  } catch (error) {
    const saved = await fromCache(request);
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === "GET" && url.origin === self.location.origin && url.pathname.startsWith(BASE)) {
    event.respondWith(answer(event));
  }
});

/** Keep the whole site, and drop files left over from older versions. */
async function saveEverything() {
  const response = await fetch(`${BASE}offline.json`, { cache: "no-cache" });
  if (!response.ok) return;
  const wanted = (await response.json()).map((path) => new URL(BASE + path, self.location).href);
  const cache = await caches.open(CACHE);
  const saved = new Set((await cache.keys()).map((request) => request.url));
  // Pages keep their address when they change, so those are always fetched.
  const missing = wanted.filter((url) => !saved.has(url) || !isFixed(new URL(url).pathname));
  for (let i = 0; i < missing.length; i += 8) await Promise.all(missing.slice(i, i + 8).map((url) => cache.add(url)));
  for (const url of saved) if (isFixed(new URL(url).pathname) && !wanted.includes(url)) await cache.delete(url);
}

self.addEventListener("message", (event) => {
  if (event.data !== "save-everything") return;
  event.waitUntil(
    saveEverything().then(
      () => event.source?.postMessage("saved"),
      () => event.source?.postMessage("not-saved"),
    ),
  );
});
