/* Service worker: makes the app available offline and receives PDFs shared from other apps. */
const CACHE = `swim-schedule-${__VERSION__}`;
const ASSETS = __ASSETS__;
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
  const page = await (await cache.match('./')).text();
  const entries = ASSETS.filter((url) => /(^|\/)index-[^/]*\.(js|css)$/.test(url));
  if (!entries.every((url) => page.includes(url))) {
    await caches.delete(CACHE);
    throw new Error('The page does not belong to this version: retrying at the next visit.');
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
  return Response.redirect(new URL('./?shared', self.registration.scope), 303);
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
  const stored = () => cache.match(new URL('./', self.registration.scope), { ignoreVary: true });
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
