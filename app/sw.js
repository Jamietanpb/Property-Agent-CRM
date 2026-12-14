// Service worker (spec §6.7): offline app shell, cache-first.
// Bump CACHE on every release. Keep APP_SHELL complete: `node scripts/sw-shell.mjs --check` verifies it
// against the files in app/, and `--write` regenerates the list between the markers.
const CACHE = 'crm-v3';

// APP_SHELL:BEGIN
const APP_SHELL = [
  './',
  './css/styles.css',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg',
  './icons/maskable-512.png',
  './index.html',
  './js/core/activity.js',
  './js/core/auth.js',
  './js/core/backup.js',
  './js/core/csv.js',
  './js/core/dates.js',
  './js/core/db.js',
  './js/core/duplicates.js',
  './js/core/followups.js',
  './js/core/format.js',
  './js/core/matching.js',
  './js/core/models.js',
  './js/core/phone.js',
  './js/core/pipeline.js',
  './js/core/query.js',
  './js/core/services.js',
  './js/core/templates.js',
  './js/core/viewings.js',
  './js/ui/app.js',
  './js/ui/components/form.js',
  './js/ui/components/modal.js',
  './js/ui/components/timeline.js',
  './js/ui/components/toast.js',
  './js/ui/contact.js',
  './js/ui/dom.js',
  './js/ui/lock.js',
  './js/ui/notify.js',
  './js/ui/photos.js',
  './js/ui/router.js',
  './js/ui/state.js',
  './js/ui/views/dashboard.js',
  './js/ui/views/lead-detail.js',
  './js/ui/views/lead-form.js',
  './js/ui/views/leads.js',
  './js/ui/views/listing-detail.js',
  './js/ui/views/listing-form.js',
  './js/ui/views/listings.js',
  './js/ui/views/more.js',
  './js/ui/views/pipeline.js',
  './js/ui/views/settings.js',
  './js/ui/views/templates.js',
  './js/ui/views/viewing-detail.js',
  './js/ui/views/viewing-form.js',
  './js/ui/views/viewings.js',
  './manifest.json',
];
// APP_SHELL:END

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        await cache.addAll(APP_SHELL);
      } catch (e) {
        // One missing file must not leave the app without any offline shell: cache what exists.
        console.warn('[sw] addAll failed, caching files individually', e);
        await Promise.allSettled(APP_SHELL.map((url) => cache.add(url)));
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cached = (await caches.match(req, { ignoreSearch: true })) || (await caches.match('./index.html'));
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res.ok) (await caches.open(CACHE)).put('./index.html', res.clone());
          return res;
        } catch {
          return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(req, { ignoreSearch: true });
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of all) {
        if ('focus' in client) return client.focus();
      }
      return self.clients.openWindow('./#/');
    })(),
  );
});
