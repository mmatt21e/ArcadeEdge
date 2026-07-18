/* ============================================================================
 * storage.js — namespaced localStorage helper + app settings
 * ----------------------------------------------------------------------------
 * All persistence goes through here so:
 *   - every key carries the `arcadeEdge.v1:` prefix (safe to clear en masse,
 *     no collisions with other apps on the same origin — e.g. other repos
 *     under the same github.io domain share localStorage!)
 *   - JSON (de)serialisation and quota/privacy-mode failures are handled in
 *     one place; every getter takes a default and never throws.
 * ========================================================================== */

const PREFIX = 'arcadeEdge.v1:';

function read(key, def) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? def : JSON.parse(raw);
  } catch {
    return def;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* quota exceeded / private mode — degrade silently */
  }
}

function remove(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

export const storage = {
  get: read,
  set: write,
  remove,

  /** Wipe every Arcade Edge key (used by "Reset progress"). */
  clearAll() {
    try {
      const doomed = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(PREFIX)) doomed.push(k);
      }
      doomed.forEach((k) => localStorage.removeItem(k));
    } catch {
      /* ignore */
    }
  },
};

/**
 * Per-game namespace. A game only ever touches its own keys:
 *   const store = gameStore('astro');
 *   store.set('best.score', 12800);
 * Convention used by the library screen: 'best.score' holds the player's
 * best score for display on the game card.
 */
export function gameStore(id) {
  const ns = `game.${id}.`;
  return {
    get: (k, def) => read(ns + k, def),
    set: (k, v) => write(ns + k, v),
    remove: (k) => remove(ns + k),
  };
}

// ---------------------------------------------------------------------------
// App settings — a tiny cached facade so reads are synchronous and cheap.
// ---------------------------------------------------------------------------

const SETTINGS_DEFAULTS = {
  muted: false,
  quality: 'auto', // 'auto' | 'high' | 'medium' | 'low'
  haptics: true,
  continueInBrowser: false, // user dismissed the install splash
};

let cache = { ...SETTINGS_DEFAULTS, ...read('settings', {}) };

export const settings = {
  get(key) {
    return cache[key];
  },
  set(key, value) {
    cache[key] = value;
    write('settings', cache);
  },
  all() {
    return { ...cache };
  },
  /** Re-read after storage.clearAll() so defaults apply again. */
  reload() {
    cache = { ...SETTINGS_DEFAULTS, ...read('settings', {}) };
  },
};
