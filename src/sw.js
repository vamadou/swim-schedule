/* Service worker: makes the app available offline and receives PDFs shared from other apps. */
const CACHE = `swim-schedule-${__VERSION__}`;
const ASSETS = __ASSETS__;
const SHARED = 'shared-files';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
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
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      // ignoreVary: the files were cached without the Origin header that module requests send.
      const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate', ignoreVary: true });
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const shell = await cache.match(new URL('./', self.registration.scope), { ignoreVary: true });
        if (shell) return shell;
      }
      return fetch(request);
    }),
  );
});
