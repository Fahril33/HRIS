// HRIS Progressive Web App Service Worker
// Strategy:
// - Hashed Next.js build chunks (/_next/static/*): Cache-First on production, Network-First on localhost
// - Unhashed static assets (/manifest.webmanifest, /assets/*, /icons/*, Google Fonts): Stale-While-Revalidate
// - Navigation (HTML app shell): Network-First with multi-tier fallback (never caches redirected HTML)
// - API requests (/api/*): Strictly network-only (never cache private HRIS/auth payloads)
// - Safe against Safari Private Mode / QuotaExceededError (every CacheStorage call is guarded)

const CACHE_VERSION = 'v5';
const IMMUTABLE_CACHE = `hris-immutable-${CACHE_VERSION}`;
const RUNTIME_CACHE = `hris-runtime-${CACHE_VERSION}`;
const ACTIVE_CACHES = new Set([IMMUTABLE_CACHE, RUNTIME_CACHE]);
const MAX_IMMUTABLE_ENTRIES = 160;
const MAX_RUNTIME_ENTRIES = 80;
const APP_SHELL_KEY = '/__app_shell__';
const OFFLINE_FALLBACK_URL = '/offline.html';
const PRECACHE_URLS = [OFFLINE_FALLBACK_URL, '/manifest.webmanifest', '/assets/LOGO HRIS.png'];
const IS_LOCAL_HOST =
  self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1';

async function openCacheSafe(cacheName) {
  try {
    return await caches.open(cacheName);
  } catch {
    return null;
  }
}

async function putCacheSafe(cache, key, response, maxEntries) {
  if (!cache) return;
  try {
    await cache.put(key, response);
    if (maxEntries) {
      await pruneCache(cache, maxEntries);
    }
  } catch {
    // Ignore QuotaExceededError / private-browsing cache write failures
  }
}

async function pruneCache(cache, maxEntries) {
  try {
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    await Promise.all(
      keys
        .slice(0, excess)
        .filter((req) => {
          const path = new URL(req.url).pathname;
          return path !== OFFLINE_FALLBACK_URL && path !== APP_SHELL_KEY;
        })
        .map((key) => cache.delete(key).catch(() => false)),
    );
  } catch {
    // Ignore cache pruning errors
  }
}

function buildEmergencyOfflineResponse() {
  return new Response(
    '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Offline — Yudha Nusantara HRIS</title></head><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100dvh;margin:0;background:#F4F7FB;color:#162032;padding:20px;text-align:center"><div><h1>Perangkat Sedang Offline</h1><p>Hubungkan ke internet lalu muat ulang halaman.</p><button onclick="location.reload()" style="padding:10px 18px;border:0;border-radius:8px;background:#0022B8;color:#fff;font-weight:600;cursor:pointer">Muat Ulang</button></div></body></html>',
    {
      status: 503,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    },
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    openCacheSafe(RUNTIME_CACHE)
      .then((cache) => {
        if (!cache) return;
        return Promise.all(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined),
          ),
        );
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                (key.startsWith('hris-static-') ||
                  key.startsWith('hris-immutable-') ||
                  key.startsWith('hris-runtime-')) &&
                !ACTIVE_CACHES.has(key),
            )
            .map((key) => caches.delete(key).catch(() => false)),
        ),
      )
      .catch(() => undefined)
      .then(() => self.clients.claim()),
  );
});

function isHashedBuildAsset(url) {
  return url.origin === self.location.origin && url.pathname.startsWith('/_next/static/');
}

function isMutableStaticAsset(url) {
  if (url.origin === self.location.origin) {
    return (
      url.pathname.startsWith('/assets/') ||
      url.pathname.startsWith('/icons/') ||
      url.pathname === '/manifest.webmanifest' ||
      url.pathname === OFFLINE_FALLBACK_URL
    );
  }
  return url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Never intercept API calls, auth endpoints, Next.js dev HMR, or health probes.
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/_next/webpack-hmr') ||
      url.pathname === '/health')
  ) {
    return;
  }

  // Next.js static chunks:
  // - Production hosts: Cache-First (chunks are content-hashed & immutable)
  function isValidBuildAssetResponse(urlObj, response) {
    if (!response || !response.ok || response.redirected || response.type !== 'basic') {
      return false;
    }
    const ct = (response.headers.get('content-type') || '').toLowerCase();
    // Never poison IMMUTABLE_CACHE with an HTML error/fallback page for a JS/CSS chunk.
    if (ct.includes('text/html')) return false;
    if (urlObj.pathname.endsWith('.js') && !ct.includes('javascript') && !ct.includes('ecmascript')) {
      return false;
    }
    if (urlObj.pathname.endsWith('.css') && !ct.includes('text/css')) {
      return false;
    }
    return true;
  }

  // - Localhost (dev/Turbopack): Network-First with cache fallback so fresh rebuilds never clash.
  if (isHashedBuildAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await openCacheSafe(IMMUTABLE_CACHE);
        if (IS_LOCAL_HOST) {
          try {
            const response = await fetch(request);
            if (isValidBuildAssetResponse(url, response)) {
              event.waitUntil(putCacheSafe(cache, request, response.clone(), MAX_IMMUTABLE_ENTRIES));
            }
            return response;
          } catch {
            const cached = cache ? await cache.match(request).catch(() => undefined) : undefined;
            return cached || Response.error();
          }
        }

        const cached = cache ? await cache.match(request).catch(() => undefined) : undefined;
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (isValidBuildAssetResponse(url, response)) {
            event.waitUntil(putCacheSafe(cache, request, response.clone(), MAX_IMMUTABLE_ENTRIES));
          }
          return response;
        } catch {
          return Response.error();
        }
      })(),
    );
    return;
  }

  // Stale-While-Revalidate for unhashed assets (/manifest.webmanifest, /assets/*, /icons/*, fonts).
  if (isMutableStaticAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await openCacheSafe(RUNTIME_CACHE);
        const cached = cache ? await cache.match(request).catch(() => undefined) : undefined;
        const networkPromise = fetch(request)
          .then((response) => {
            if (
              response &&
              response.ok &&
              !response.redirected &&
              (response.type === 'basic' || response.type === 'cors')
            ) {
              event.waitUntil(putCacheSafe(cache, request, response.clone(), MAX_RUNTIME_ENTRIES));
            }
            return response;
          })
          .catch(() => cached || Response.error());
        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        return networkPromise;
      })(),
    );
    return;
  }

  // Network-First with 7s timeout + latest APP_SHELL_KEY fallback for HTML navigations.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 7000) : null;
        try {
          const response = await fetch(request, ctrl ? { signal: ctrl.signal } : undefined);
          if (timer) clearTimeout(timer);
          const contentType = response.headers.get('content-type') || '';
          // Treat upstream 502/503/504 on HTML navigation as transient failure -> serve app shell.
          if (response.status >= 500) {
            throw new Error(`HTTP ${response.status}`);
          }
          // Never cache redirected HTML responses (prevents Safari/Chrome SW redirection errors)
          if (response && response.ok && !response.redirected && contentType.includes('text/html')) {
            const cache = await openCacheSafe(RUNTIME_CACHE);
            if (cache) {
              event.waitUntil(putCacheSafe(cache, APP_SHELL_KEY, response.clone(), MAX_RUNTIME_ENTRIES));
            }
          }
          return response;
        } catch {
          if (timer) clearTimeout(timer);
          const cache = await openCacheSafe(RUNTIME_CACHE);
          if (cache) {
            // Prioritize freshest SPA APP_SHELL_KEY over stale per-pathname snapshots.
            const match =
              (await cache.match(APP_SHELL_KEY).catch(() => undefined)) ||
              (await cache.match('/').catch(() => undefined)) ||
              (await cache.match(url.pathname).catch(() => undefined)) ||
              (await cache.match(OFFLINE_FALLBACK_URL).catch(() => undefined));
            if (match) return match;
          }
          return buildEmergencyOfflineResponse();
        }
      })(),
    );
  }
});
