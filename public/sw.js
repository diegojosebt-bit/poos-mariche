const CACHE_VERSION = 'v3';
const SHELL_CACHE = `cobranza-online-shell-${CACHE_VERSION}`;
const ASSETS_CACHE = `cobranza-online-assets-${CACHE_VERSION}`;
const OFFLINE_URL = '/offline.html';

const PRECACHE_URLS = [
  OFFLINE_URL,
  '/manifest.json',
  '/icon-192.png',
  '/icon.png',
  '/logo.webp',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)))
    )
  );
});

self.addEventListener('activate', (event) => {
  const activeCaches = new Set([SHELL_CACHE, ASSETS_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('cobranza-online-') && !activeCaches.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Ping explícito de conectividad desde offline.html (nunca servir desde caché)
  if (url.searchParams.has('_ping')) {
    event.respondWith(fetch(request));
    return;
  }

  // 1. Navegación HTML: red primero; si no hay red, intenta caché de esa ruta o POS;
  //    si no existe en caché, devuelve siempre /offline.html (con estilos inline).
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const shellCache = await caches.open(SHELL_CACHE);
          const cachedExact = await shellCache.match(request);
          if (cachedExact) return cachedExact;

          const cachedPos = await shellCache.match('/dashboard/pos');
          if (cachedPos) return cachedPos;

          const offlinePage = await shellCache.match(OFFLINE_URL);
          if (offlinePage) return offlinePage;

          return new Response(
            '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión</title></head><body style="font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#f8fafc;color:#0f172a;margin:0;padding:24px;text-align:center"><div><h1 style="font-size:20px;margin:0 0 8px">Sin conexión a internet</h1><p style="font-size:14px;color:#475569;margin:0 0 16px">Verifica tu red y vuelve a intentarlo.</p><button onclick="location.reload()" style="background:#2563eb;color:#fff;border:0;border-radius:10px;padding:10px 20px;font-weight:700;cursor:pointer">Reintentar</button></div></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  // 2. Assets inmutables de Next.js (CSS, JS, fuentes): caché primero + llenado automático.
  //    Evita que la app cargue "sin estilos" cuando se abre sin internet desde HTML cacheado.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(ASSETS_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;

        const response = await fetch(request);
        if (response && response.ok) {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })
    );
    return;
  }

  // 3. Íconos, logos y manifest: caché primero con actualización en segundo plano.
  if (
    url.pathname === '/manifest.json' ||
    url.pathname === OFFLINE_URL ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.webp') ||
    url.pathname.endsWith('.ico')
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const fetched = fetch(request)
            .then((response) => {
              if (response && response.ok) {
                cache.put(request, response.clone()).catch(() => {});
              }
              return response;
            })
            .catch(() => cached);
          return cached || fetched;
        })
      )
    );
  }
});
