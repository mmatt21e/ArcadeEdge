/* ============================================================================
 * Arcade Edge — Service Worker
 * ----------------------------------------------------------------------------
 * Strategy:
 *   - Pre-cache EVERY file of the app at install time (the app is a pure
 *     static site, so the pre-cache list IS the app).
 *   - Serve cache-first; anything not cached falls through to the network
 *     and is cached opportunistically.
 *   - Versioned cache name: bump CACHE_VERSION on every release so old
 *     caches are purged on activate and updates propagate cleanly.
 *
 * IMPORTANT — GitHub Pages subdirectory hosting:
 *   Every path below is RELATIVE ('./...'). The service worker's scope is
 *   the directory it is served from, so the same file works at
 *   https://user.github.io/repo-name/ without edits. Never use '/...' paths.
 *
 * Adding a new game later (see GAME_TEMPLATE.md):
 *   1. Add the game's module file(s) to PRECACHE below.
 *   2. Bump CACHE_VERSION.
 * ========================================================================== */

'use strict';

const CACHE_VERSION = 'arcade-edge-v0.6.0';

const PRECACHE = [
  // -- shell -----------------------------------------------------------------
  './',
  './index.html',
  './manifest.json',
  './css/app.css',

  // -- shared core -----------------------------------------------------------
  './js/main.js',
  './js/router.js',
  './js/registry.js',
  './js/install.js',
  './js/library.js',
  './js/keyart.js',
  './js/audio.js',
  './js/storage.js',
  './js/input.js',
  './js/menu.js',
  './js/util.js',

  // -- flagship game: Astro Blaster Elite ------------------------------------
  // (dynamic-imported at launch; pre-cached here so launch works offline)
  './js/games/astro/game.js',
  './js/games/astro/world.js',
  './js/games/astro/entities.js',
  './js/games/astro/data.js',

  // -- game #2: Turbo Titan Arena --------------------------------------------
  './js/games/titan/game.js',
  './js/games/titan/world.js',
  './js/games/titan/entities.js',
  './js/games/titan/data.js',

  // -- vendored libraries (never loaded from a CDN) --------------------------
  './vendor/three.min.js',
  './vendor/postprocessing/EffectComposer.js',
  './vendor/postprocessing/RenderPass.js',
  './vendor/postprocessing/ShaderPass.js',
  './vendor/postprocessing/UnrealBloomPass.js',
  './vendor/shaders/CopyShader.js',
  './vendor/shaders/LuminosityHighPassShader.js',
  './vendor/shaders/FXAAShader.js',

  // -- icons -----------------------------------------------------------------
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

/* --------------------------------------------------------------------------
 * Install: pre-cache the entire app. cache.addAll is atomic — if any file
 * 404s the install fails loudly rather than leaving a half-cached app.
 * ------------------------------------------------------------------------ */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(PRECACHE))
  );
});

/* --------------------------------------------------------------------------
 * Activate: delete every cache that isn't the current version, then take
 * control of open clients so the new version serves immediately.
 * ------------------------------------------------------------------------ */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('arcade-edge-') && key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

/* --------------------------------------------------------------------------
 * Fetch: cache-first for same-origin GETs. `ignoreSearch` lets the PWA
 * start_url ('./index.html?source=pwa') hit the cached './index.html'.
 * Offline navigations that miss the cache fall back to the app shell.
 * ------------------------------------------------------------------------ */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;

      try {
        const res = await fetch(req);
        // Cache successful, basic (same-origin) responses opportunistically.
        if (res && res.ok && res.type === 'basic') {
          cache.put(req, res.clone());
        }
        return res;
      } catch (err) {
        if (req.mode === 'navigate') {
          const shell = await cache.match('./index.html');
          if (shell) return shell;
        }
        throw err;
      }
    })()
  );
});

/* --------------------------------------------------------------------------
 * Messages: the app shell posts SKIP_WAITING when the user accepts an
 * update toast; the new worker then activates immediately.
 * ------------------------------------------------------------------------ */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
