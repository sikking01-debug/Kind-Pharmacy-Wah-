// Kind Pharmacy — service worker
// Keeps the suite available offline. Live data still needs a connection to
// reach the Google Sheets backend; offline, the UI opens with the last copy.
//
// v3 changes:
//  - Pages AND scripts/styles are now network-first. Before, scripts/styles were
//    cache-first, so after you updated billing.js or pms.css the old copy kept
//    being served until a second reload.
//  - Pre-cache is per-file: one missing file no longer cancels the whole
//    pre-cache (cache.addAll fails entirely if any single URL 404s).
//  - The PMS app files (assets/pms/*) are now pre-cached so index.html opens offline.
//  - Expiry_Check / New_Stock_Expiry_Check are no longer pre-cached
//    (Expired_Medicines is the only expiry page).
const CACHE_NAME = 'kind-pharmacy-v3';
const APP_SHELL = [
  './index.html',
  './Kind_Pharmacy_Demand_Creator.html',
  './Expired_Medicines.html',
  './manifest.json',
  './assets/kind.css',
  './assets/kp-core.js',
  './assets/kp-store.js',
  './assets/kp-ui.js',
  './assets/expired-app.js',
  './assets/pms/pms.css',
  './assets/pms/data.js',
  './assets/pms/cloud.js',
  './assets/pms/commerce.js',
  './assets/pms/importer.js',
  './assets/pms/shell.js',
  './assets/pms/app.js',
  './assets/pms/modules/dashboard.js',
  './assets/pms/modules/billing.js',
  './assets/pms/modules/sales.js',
  './assets/pms/modules/inventory.js',
  './assets/pms/modules/purchases.js',
  './assets/pms/modules/parties.js',
  './assets/pms/modules/reports.js',
  './assets/pms/modules/settings.js',
  './assets/vendor/xlsx.full.min.js',
  './assets/vendor/chart.umd.min.js',
  './assets/vendor/jspdf.umd.min.js',
  './assets/vendor/jspdf.plugin.autotable.min.js',
  './assets/vendor/html2canvas.min.js',
  './assets/vendor/fa/css/all.min.css',
  './assets/vendor/fa/webfonts/fa-solid-900.woff2',
  './assets/vendor/fa/webfonts/fa-regular-400.woff2',
  './assets/vendor/fa/webfonts/fa-brands-400.woff2',
  './assets/vendor/fa/webfonts/fa-v4compatibility.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(APP_SHELL.map((url) =>
        cache.add(url).catch((err) => console.warn('Pre-cache skipped', url, err && err.message))
      ))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Backend calls (script.google.com) and other origins always go to the network.
  if (url.origin !== self.location.origin) return;

  const isPage = request.mode === 'navigate';
  // Network-first for everything on this origin: updates show up immediately,
  // and the cache is only used when the network is unreachable.
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(request, { ignoreSearch: true }).then((hit) =>
          hit || (isPage ? caches.match('./index.html') : Response.error())
        )
      )
  );
});
