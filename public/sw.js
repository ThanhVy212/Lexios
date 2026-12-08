/* Lexio service worker — offline app shell, deck media and pronunciation.
 *
 * Hand-written on purpose: the app only needs a handful of strategies, and a
 * generated Workbox bundle would add a build dependency for the same result.
 * Bump CACHE_VERSION when the precache list or a strategy changes; `activate`
 * removes every older bucket.
 */

const CACHE_VERSION = "v4";
const PRECACHE = `lexio-precache-${CACHE_VERSION}`;
const RUNTIME = `lexio-runtime-${CACHE_VERSION}`;
// Shared with the page downloader; not version-suffixed so a worker update
// never orphans decks the learner already downloaded.
const MEDIA = "lexio-media";

const APP_SHELL = [
  "/",
  "/learn",
  "/review",
  "/decks",
  "/vocabulary",
  "/games",
  "/progress",
  "/settings",
  "/achievements",
  "/offline.html",
  "/manifest.webmanifest",
  "/icon.png",
  "/apple-icon.png",
  "/lexios-logo.webp",
  "/assets/brand/lexio-mark.webp",
  "/assets/icons/round1.svg",
  "/assets/icons/round2.svg",
  "/assets/icons/round3.svg",
  "/assets/icons/round4.svg",
  "/assets/icons/round5.svg",
  "/assets/icons/empty-folder.svg",
  "/assets/streak-badge/ice-streak-badge-small.svg",
  "/assets/streak-badge/ice-streak-badge-full.svg",
  "/assets/streak-badge/ice-streak-badge-icon.svg",
  "/assets/streak-badge/fire-streak-badge-small-1.svg",
  "/assets/streak-badge/fire-streak-badge-small-2.svg",
  "/assets/streak-badge/fire-streak-badge-small-3.svg",
  "/assets/streak-badge/fire-streak-badge-small-4.svg",
  "/assets/streak-badge/fire-streak-badge-small-5.svg",
  "/assets/streak-badge/fire-streak-badge-full-1.svg",
  "/assets/streak-badge/fire-streak-badge-full-2.svg",
  "/assets/streak-badge/fire-streak-badge-full-3.svg",
  "/assets/streak-badge/fire-streak-badge-full-4.svg",
  "/assets/streak-badge/fire-streak-badge-full-5.svg",
  "/assets/streak-badge/fire-streak-badge-icon-1.svg",
  "/assets/streak-badge/fire-streak-badge-icon-2.svg",
  "/assets/streak-badge/fire-streak-badge-icon-3.svg",
  "/assets/streak-badge/fire-streak-badge-icon-4.svg",
  "/assets/streak-badge/fire-streak-badge-icon-5.svg",
  "/audio/button.mp3",
  "/audio/correct.mp3",
  "/audio/incorrect.mp3",
  "/audio/learn-button.mp3",
  "/audio/mobile-menu-popon-off.mp3",
  "/audio/mobile-loading-app.mp3",
  "/audio/achivement-receive.mp3",
];

const NAVIGATION_TIMEOUT = 4000;

async function cacheResource(cache, url) {
  try {
    const existing = await cache.match(url);
    if (existing) return null;
    const response = await fetch(url, { cache: "reload" });
    if (!response.ok) return null;
    await cache.put(url, response.clone());
    return response;
  } catch {
    return null;
  }
}

/**
 * The HTML shell is not enough for a cold start: its script/style/font chunks
 * must be present too, or the browser shows a cached page that cannot hydrate.
 * Each page is fetched, then every `/_next/static/...` reference is cached, and
 * stylesheets are scanned once more for their font files.
 */
async function precache() {
  const cache = await caches.open(PRECACHE);

  await Promise.all(
    APP_SHELL.map(async (url) => {
      const response = await cacheResource(cache, url);
      if (!response) return;
      const type = response.headers.get("content-type") || "";
      if (!type.includes("text/html")) return;

      const html = await response.text();
      const urls = new Set();
      for (const match of html.matchAll(/["'](\/(?:_next\/static|assets)\/[^"'\s]+)["']/g)) {
        urls.add(match[1]);
      }

      await Promise.all(
        Array.from(urls).map(async (assetUrl) => {
          const asset = await cacheResource(cache, assetUrl);
          if (!asset || !assetUrl.endsWith(".css")) return;
          const css = await asset.text();
          const base = new URL(assetUrl, self.location.origin);
          for (const match of css.matchAll(/url\(([^)]+)\)/g)) {
            const ref = match[1].trim().replace(/^['"]|['"]$/g, "");
            if (!ref || ref.startsWith("data:") || ref.startsWith("http")) continue;
            try {
              const resolved = new URL(ref, base);
              if (resolved.origin === self.location.origin) urls.add(resolved.pathname);
            } catch {
              // Ignore an unparsable CSS reference.
            }
          }
        })
      );

      await Promise.all(Array.from(urls).map((assetUrl) => cacheResource(cache, assetUrl)));
    })
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== MEDIA && !key.endsWith(`-${CACHE_VERSION}`))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/_next/image") ||
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/audio/") ||
    url.pathname.startsWith("/icon") ||
    url.pathname === "/apple-icon.png" ||
    url.pathname === "/lexios-logo.webp" ||
    url.pathname === "/manifest.webmanifest"
  );
}

function withTimeout(promise, milliseconds) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), milliseconds)),
  ]);
}

/** Network first, cache as both the freshness copy and the offline fallback. */
async function navigation(request) {
  const cache = await caches.open(RUNTIME);
  try {
    const response = await withTimeout(fetch(request), NAVIGATION_TIMEOUT);
    if (response && response.ok) {
      cache.put(request, response.clone()).catch(() => undefined);
      return response;
    }
  } catch {
    // Offline: fall through to the cached copy.
  }

  return (
    (await caches.match(request, { ignoreSearch: true })) ||
    (await caches.match("/", { ignoreSearch: true })) ||
    (await caches.match("/offline.html")) ||
    new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } })
  );
}

async function networkFirst(request) {
  const cache = await caches.open(RUNTIME);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone()).catch(() => undefined);
    return response;
  } catch {
    return (
      (await cache.match(request, { ignoreSearch: true })) ||
      (await caches.match(request)) ||
      new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } })
    );
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  // Opaque (cross-origin image) responses report status 0 but are still valid
  // Cache Storage entries; failed HTTP responses are not stored.
  if (response && (response.ok || response.type === "opaque")) {
    cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

/**
 * Images are network-first. Cross-origin image responses are opaque, so a
 * blocked or failed request looks successful to the worker; caching it
 * cache-first would pin that broken image forever, even after the network
 * recovers. The cached copy is still the offline fallback.
 */
async function networkFirstImage(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === "opaque")) {
      cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response("", { status: 504 });
  }
}

async function handle(request) {
  const url = new URL(request.url);

  // Admin screens are per-request and must never sit in the shared cache.
  if (url.origin === self.location.origin && url.pathname.startsWith("/admin")) {
    return fetch(request);
  }

  // Pronunciation clips are immutable for a word/voice pair, so the cached
  // clip is always the right one and works with no connection.
  if (url.origin === self.location.origin && url.pathname === "/api/tts") {
    return cacheFirst(request, MEDIA);
  }

  // API routes answer with redirects (Google OAuth starts and returns through
  // /api/auth/*). A navigation request is fetched with `redirect: "manual"`, so
  // the worker only sees an opaque redirect: it cannot follow it and must not
  // answer with the cached app shell. API responses also carry account data,
  // so they are never stored in a shared Cache Storage bucket.
  if (url.origin === self.location.origin && url.pathname.startsWith("/api/")) {
    return fetch(request);
  }

  if (request.mode === "navigate") return navigation(request);

  // Next.js client navigations fetch the RSC payload; keep the last copy so a
  // route still opens when the tab changes page offline.
  if (url.origin === self.location.origin && url.searchParams.has("_rsc")) {
    return networkFirst(request);
  }

  if (url.origin === self.location.origin && isStaticAsset(url)) {
    return cacheFirst(request, PRECACHE);
  }

  if (request.destination === "image") {
    return networkFirstImage(request, MEDIA);
  }

  return fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // Only same-origin requests plus images (word photos live on many hosts).
  if (!sameOrigin && request.destination !== "image") return;

  event.respondWith(handle(request));
});

/** Copies one media URL into the shared bucket; true when it is available. */
async function cacheOneMedia(url) {
  const cache = await caches.open(MEDIA);
  try {
    if (await cache.match(url)) return true;
    const response = await fetch(url, {
      mode: url.startsWith("/") ? "same-origin" : "no-cors",
    });
    if (response && (response.ok || response.type === "opaque")) {
      await cache.put(url, response);
      return true;
    }
  } catch {
    // A missing photo never fails the whole deck.
  }
  return false;
}

/** The deck downloader asks the worker to warm the shared media bucket. */
async function cacheUrls(urls) {
  let done = 0;
  for (const url of urls) {
    if (await cacheOneMedia(url)) done += 1;
  }
  return done;
}

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "CACHE_URLS" && Array.isArray(data.urls)) {
    event.waitUntil(
      cacheUrls(data.urls).then((count) => {
        event.source?.postMessage({ type: "CACHE_URLS_DONE", count });
      })
    );
  }
  // Cross-origin photos cannot be fetched by the page itself: the page CSP
  // keeps `connect-src 'self'`, while this worker is allowed to reach https.
  if (data.type === "CACHE_URL" && typeof data.url === "string") {
    const port = event.ports?.[0];
    event.waitUntil(
      cacheOneMedia(data.url).then((ok) => {
        port?.postMessage({ type: "CACHE_URL_DONE", id: data.id, ok });
      })
    );
  }
});

/* Background Sync where supported: the page flushes its IndexedDB queue when
   it receives this message. Browsers without Background Sync simply rely on
   the `online` listener in the app. */
self.addEventListener("sync", (event) => {
  if (event.tag !== "lexio-progress") return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) client.postMessage({ type: "FLUSH_PROGRESS" });
    })
  );
});
