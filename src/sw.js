/* Service worker: makes the app available offline and receives PDFs shared from other apps. */
const CACHE = `swim-schedule-${__VERSION__}`;
const ASSETS = __ASSETS__;
const PAGES = __PAGES__;
const SHARED = 'shared-files';

/**
 * Stores the page and its files for offline use.
 *
 * Everything is fetched past the browser's own cache, and the page is checked against the
 * files of this version. Otherwise, right after a new deployment, a page kept by the browser
 * from the previous one could be stored next to the new files: it would ask for scripts that
 * exist nowhere any more, and the app would stay blank.
 */
async function precache() {
  const cache = await caches.open(CACHE);
  await Promise.all(
    ASSETS.map(async (url) => {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      await cache.put(url, response);
    }),
  );
  // Every script and style sheet a page asks for must be one of the files of this version.
  const known = new Set(ASSETS.map((url) => new URL(url, self.registration.scope).href));
  for (const page of PAGES) {
    const address = new URL(page, self.registration.scope);
    const html = await (await cache.match(address)).text();
    const wanted = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => new URL(m[1], address).href);
    if (wanted.length === 0 || !wanted.every((url) => known.has(url))) {
      await caches.delete(CACHE);
      throw new Error(`${page} does not belong to this version: retrying at the next visit.`);
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARED).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function receiveShare(request) {
  const form = await request.formData();
  const cache = await caches.open(SHARED);
  let n = 0;
  for (const file of form.getAll('pdf')) {
    if (!(file instanceof File)) continue;
    const name = encodeURIComponent(file.name || `shared-${n}.pdf`);
    await cache.put(new URL(`./shared/${n++}/${name}`, self.registration.scope), new Response(file, { headers: { 'Content-Type': 'application/pdf' } }));
  }
  // Back to the page the files were shared to: the plain app or a club's page.
  return Response.redirect(new URL('./?shared', request.url), 303);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== 'GET') return;
  event.respondWith(request.mode === 'navigate' ? openPage(request) : serveFile(request));
});

/**
 * The page itself comes from the network whenever it answers quickly, so that it always
 * matches the files online; the stored copy is for offline use and slow connections.
 */
async function openPage(request) {
  const cache = await caches.open(CACHE);
  // The stored copy of this very page (a club's page has its own), else of the plain app.
  const stored = async () =>
    (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) ?? cache.match(new URL('./', self.registration.scope), { ignoreVary: true });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(request.url, { cache: 'no-store', signal: controller.signal });
    if (response.ok) return response;
  } catch {
    // Offline, or too slow: fall back on the stored page.
  } finally {
    clearTimeout(timer);
  }
  return (await stored()) ?? fetch(request);
}

async function serveFile(request) {
  const cache = await caches.open(CACHE);
  // ignoreVary: the files were stored without the Origin header that module requests send.
  return (await cache.match(request, { ignoreVary: true })) ?? fetch(request);
}
