/* ============================================================================
 * main.js — Arcade Edge app shell / boot
 * ----------------------------------------------------------------------------
 * Wires everything together:
 *   - decides the first screen (installed PWA → library; else install splash
 *     unless the user already chose "continue in browser")
 *   - registers the three routes (install / library / game)
 *   - launches game modules: loads their vendored scripts, dynamic-imports
 *     the module, builds its context, and — critically — awaits full
 *     disposal on exit so relaunches never leak
 *   - registers the service worker and surfaces update toasts
 * ========================================================================== */

import { audio } from './audio.js';
import { GameInput } from './input.js';
import { installState, isStandalone, renderInstallScreen } from './install.js';
import { renderLibrary } from './library.js';
import { confirmDialog, gameOverPanel, pauseMenu, toast } from './menu.js';
import { getGame } from './registry.js';
import { Router } from './router.js';
import { gameStore, settings } from './storage.js';
import { dailyLabel, dailySeed, el } from './util.js';

export const APP_VERSION = '0.4.0';

/* --------------------------------------------------------------------------
 * Vendored-script loader (UMD globals like THREE). Each file is injected as
 * a classic <script> exactly once; the service worker pre-caches them all,
 * so this works offline. Paths are relative to index.html.
 * ------------------------------------------------------------------------ */

const loadedScripts = new Map(); // src -> Promise

function loadScript(src) {
  if (loadedScripts.has(src)) return loadedScripts.get(src);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => {
      loadedScripts.delete(src); // allow retry on next launch
      reject(new Error(`Failed to load ${src}`));
    };
    document.head.appendChild(s);
  });
  loadedScripts.set(src, p);
  return p;
}

/* --------------------------------------------------------------------------
 * Quality tier resolution ('auto' → concrete tier from device heuristics)
 * ------------------------------------------------------------------------ */

function resolveQuality() {
  const q = settings.get('quality');
  if (q !== 'auto') return q;

  const mem = navigator.deviceMemory || 4; // GB (Chromium only)
  const cores = navigator.hardwareConcurrency || 4;
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  if (mem <= 2 || cores <= 2) return 'low';
  if (coarse || mem <= 4 || cores <= 4) return 'medium';
  return 'high';
}

/* --------------------------------------------------------------------------
 * Boot
 * ------------------------------------------------------------------------ */

const screenRoot = document.getElementById('screen-root');
const router = new Router(screenRoot);

audio.init();

let currentGame = null; // the live game instance (interface object)
let libraryTeardown = null;
let installTeardown = null;

router
  .add('install', {
    enter(elRoot) {
      installTeardown = renderInstallScreen(elRoot, {
        onEnterLibrary: () => router.go('library', null, { replace: true }),
      });
    },
    exit() {
      if (installTeardown) installTeardown();
      installTeardown = null;
    },
  })
  .add('library', {
    enter(elRoot) {
      libraryTeardown = renderLibrary(elRoot, {
        version: APP_VERSION,
        onPlay: (id) => router.go('game', id),
        onCheckUpdates: checkForUpdates,
      });
      audio.startAmbient();
    },
    exit() {
      audio.stopAmbient();
      if (libraryTeardown) libraryTeardown();
      libraryTeardown = null;
    },
  })
  .add('game', {
    enter: (elRoot, id) => launchGame(elRoot, id),
    exit: () => disposeGame(),
  });

router.start(
  isStandalone() || settings.get('continueInBrowser') ? 'library' : 'install'
);

registerServiceWorker();

/* --------------------------------------------------------------------------
 * Game launch / dispose
 * ------------------------------------------------------------------------ */

async function launchGame(elRoot, id) {
  const entry = getGame(id);
  if (!entry || entry.status !== 'ready') {
    router.go('library', null, { replace: true });
    return;
  }

  elRoot.classList.add('game-host');

  // Loading veil while vendor scripts + module arrive (instant when cached).
  const veil = el(
    'div',
    'game-veil',
    `<div class="game-veil-inner"><div class="spinner"></div><p>${entry.title}</p></div>`
  );
  elRoot.appendChild(veil);

  try {
    for (const src of entry.vendor) await loadScript(src);
    const mod = await import(entry.module);

    // The module's default export is a factory receiving the game context.
    currentGame = mod.default({
      exit: () => router.go('library'), // Return to Arcade
      audio,
      store: gameStore(entry.id),
      settings,
      quality: resolveQuality(),
      entry,
      version: APP_VERSION,
      daily: { seed: dailySeed(), label: dailyLabel() },
      InputClass: GameInput,
      ui: { pauseMenu, gameOverPanel, confirmDialog, toast },
    });

    await currentGame.init(elRoot);

    veil.classList.add('done');
    setTimeout(() => veil.remove(), 450);
  } catch (err) {
    console.error(`[arcade] failed to launch '${id}':`, err);
    toast('Could not launch the game. Please try again.');
    await disposeGame();
    router.go('library', null, { replace: true });
  }
}

/** Awaited by the router BEFORE the game screen's DOM is removed. */
async function disposeGame() {
  if (!currentGame) return;
  const g = currentGame;
  currentGame = null;
  try {
    await g.destroy(); // cancels rAF, removes listeners, tears down WebGL + audio
  } catch (err) {
    console.error('[arcade] game destroy() failed:', err);
  }
}

/* --------------------------------------------------------------------------
 * Service worker + update flow
 * ------------------------------------------------------------------------ */

let swReg = null; // live registration, set once registered

/**
 * Manual update check (Settings → "Check now"). Forces the browser to
 * refetch sw.js; if a new version is waiting or installs, it is activated
 * immediately — the controllerchange handler below then reloads the app,
 * which updates the shell AND every game (one cache covers the whole
 * arcade). Resolves: 'updated' | 'current' | 'offline' | 'unavailable'.
 */
export async function checkForUpdates() {
  if (!('serviceWorker' in navigator) || !swReg) return 'unavailable';
  try {
    await swReg.update();
  } catch {
    return 'offline'; // update() rejects when the server is unreachable
  }

  const fresh = swReg.installing || swReg.waiting;
  if (!fresh) return 'current';

  // If a new worker is mid-install, wait for it to finish.
  const worker = await new Promise((resolve) => {
    if (swReg.waiting) return resolve(swReg.waiting);
    const w = swReg.installing;
    w.addEventListener('statechange', () => {
      if (w.state === 'installed') resolve(w);
      else if (w.state === 'redundant') resolve(null);
    });
  });
  if (!worker) return 'current';

  worker.postMessage({ type: 'SKIP_WAITING' }); // → controllerchange → reload
  return 'updated';
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  // SW requires a secure context; localhost counts (for local testing).
  if (location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(location.hostname)) {
    return;
  }

  // Relative path + explicit relative scope → works from any GitHub Pages
  // subdirectory (https://user.github.io/repo/).
  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((reg) => {
      swReg = reg;
      // A new worker is waiting (updated deploy while an old tab was open).
      if (reg.waiting && navigator.serviceWorker.controller) {
        offerUpdate(reg.waiting);
      }
      reg.addEventListener('updatefound', () => {
        const fresh = reg.installing;
        if (!fresh) return;
        fresh.addEventListener('statechange', () => {
          if (fresh.state === 'installed' && navigator.serviceWorker.controller) {
            offerUpdate(fresh);
          }
        });
      });
    })
    .catch((err) => console.warn('[arcade] service worker registration failed:', err));

  // When the new worker takes over, reload once to pick up fresh assets.
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  });
}

function offerUpdate(worker) {
  toast('A new version of Arcade Edge is ready.', {
    action: {
      label: 'Update',
      cb: () => worker.postMessage({ type: 'SKIP_WAITING' }),
    },
  });
}
