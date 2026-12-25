// Lets the site open without a connection. It keeps copies of the site's own
// pages and code, and nothing else. Tools on your device don't make requests,
// and uploads go to another address. The only documents that pass through are
// the ones shared from another app, which stay in memory until the page asks
// for them.
const CACHE = "riqopdf-app";
const BASE = new URL("./", self.location).pathname;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

/** Files whose name changes whenever their content does. */
const isFixed = (path) => /^(_next\/static\/|vendor\/translat(ion\/|or-)|vendor\/python\/[^/]+-)/.test(path.slice(BASE.length));
/** Python and its packages, about 50 MB: worth keeping, but not with "save data" on. */
const isBig = (path) => path.startsWith(`${BASE}vendor/python/`);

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

/** Files shared from another app, until the page has picked them up. */
let shared = { files: [], pickedUp: () => {} };
const PICK_UP_MS = 60_000;

/** The share button of a phone or computer posts here (share_target in the manifest). */
async function receiveShared(event) {
  const form = await event.request.formData();
  const waiting = new Promise((resolve) => {
    shared = { files: form.getAll("files").filter((file) => file instanceof File), pickedUp: resolve };
    setTimeout(resolve, PICK_UP_MS);
  });
  const mine = shared;
  // The browser may stop this worker when it's idle, and the files with it.
  event.waitUntil(waiting.then(() => (mine.files = [])));
  return Response.redirect(`${BASE}open/?shared`, 303);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === "POST" && url.origin === self.location.origin && url.pathname === `${BASE}open/`) {
    event.respondWith(receiveShared(event));
    return;
  }
  if (request.method === "GET" && url.origin === self.location.origin && url.pathname.startsWith(BASE)) {
    event.respondWith(answer(event));
  }
});

/** Keep the whole site, and drop files left over from older versions. */
async function saveEverything() {
  const response = await fetch(`${BASE}offline.json`, { cache: "no-cache" });
  if (!response.ok) return;
  const { save, keep } = await response.json();
  const toUrl = (path) => new URL(BASE + path, self.location).href;
  const wanted = save.map(toUrl);
  const current = new Set([...save, ...keep].map(toUrl));
  const cache = await caches.open(CACHE);
  const saved = new Set((await cache.keys()).map((request) => request.url));
  // Pages keep their address when they change, so those are always fetched.
  const missing = wanted.filter((url) => !saved.has(url) || !isFixed(new URL(url).pathname));
  const big = missing.filter((url) => isBig(new URL(url).pathname));
  const small = missing.filter((url) => !big.includes(url));
  for (let i = 0; i < small.length; i += 8) await Promise.all(small.slice(i, i + 8).map((url) => cache.add(url)));
  if (!self.navigator.connection?.saveData) for (const url of big) await cache.add(url);
  for (const url of saved) if (isFixed(new URL(url).pathname) && !current.has(url)) await cache.delete(url);
}

self.addEventListener("message", (event) => {
  if (event.data === "pick-up") {
    event.ports[0].postMessage(shared.files);
    shared.pickedUp();
  }
  if (event.data !== "save-everything") return;
  event.waitUntil(
    saveEverything().then(
      () => event.source?.postMessage("saved"),
      () => event.source?.postMessage("not-saved"),
    ),
  );
});
