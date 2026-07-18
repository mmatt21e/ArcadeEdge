/* ============================================================================
 * router.js — tiny hash router with animated screen transitions
 * ----------------------------------------------------------------------------
 * Routes: '#/install', '#/library', '#/game/<id>'
 *
 * - Hash-based so the browser Back button works naturally on GitHub Pages
 *   subdirectories (no server rewrites needed) and inside the installed PWA.
 * - Screen swaps are SPA-style: the previous screen's async exit() is
 *   AWAITED before its DOM is removed — this is where a running game gets
 *   to tear down its WebGL context, listeners, and audio completely.
 * - A navigation token guards against re-entrant navigations (e.g. user
 *   mashing Back during a transition).
 * ========================================================================== */

import { on, wait } from './util.js';

export class Router {
  /** @param rootEl element that hosts the active screen */
  constructor(rootEl) {
    this.root = rootEl;
    this.routes = new Map(); // name -> { enter(el, param), exit(el)? }
    this.current = null; // { name, param, el }
    this._token = 0;
    this._offHash = on(window, 'hashchange', () => this._fromHash());
    this._fallback = 'library';
  }

  /** Register a screen. enter(el, param) builds it; exit(el) tears it down. */
  add(name, def) {
    this.routes.set(name, def);
    return this;
  }

  /** Parse '#/name/param' → { name, param } (or null). */
  _parse() {
    const m = location.hash.match(/^#\/([\w-]+)(?:\/([\w-]+))?/);
    if (!m || !this.routes.has(m[1])) return null;
    return { name: m[1], param: m[2] || null };
  }

  /** Begin routing: honor a deep-link hash if valid, else go to `initial`. */
  start(initial) {
    this._fallback = initial;
    const parsed = this._parse();
    if (parsed) {
      this._apply(parsed.name, parsed.param);
    } else {
      this.go(initial, null, { replace: true });
    }
  }

  /**
   * Navigate. Updates the hash (pushing history unless replace:true); the
   * hashchange listener performs the actual swap. If the hash is already
   * current (e.g. re-entry), applies directly.
   */
  go(name, param = null, { replace = false } = {}) {
    const hash = param ? `#/${name}/${param}` : `#/${name}`;
    if (location.hash === hash) {
      this._apply(name, param);
      return;
    }
    if (replace) {
      history.replaceState(null, '', hash);
      this._apply(name, param);
    } else {
      location.hash = hash; // triggers hashchange → _apply
    }
  }

  _fromHash() {
    const parsed = this._parse();
    if (!parsed) {
      // Unknown/cleared hash (e.g. user edited the URL) → fallback screen.
      this.go(this._fallback, null, { replace: true });
      return;
    }
    if (this.current && this.current.name === parsed.name && this.current.param === parsed.param) {
      return; // already there
    }
    this._apply(parsed.name, parsed.param);
  }

  async _apply(name, param) {
    const def = this.routes.get(name);
    if (!def) return;
    const token = ++this._token;

    // -- tear down the previous screen (awaits game cleanup) --------------
    const prev = this.current;
    this.current = null;
    if (prev) {
      prev.el.classList.add('off');
      const prevDef = this.routes.get(prev.name);
      try {
        if (prevDef && prevDef.exit) await prevDef.exit(prev.el, prev.param);
      } catch (err) {
        console.error(`[router] exit(${prev.name}) failed:`, err);
      }
      await wait(180); // let the fade-out play
      prev.el.remove();
    }

    if (token !== this._token) return; // superseded mid-transition

    // -- build the new screen ---------------------------------------------
    const el = document.createElement('section');
    el.className = `screen screen-${name}`;
    this.root.appendChild(el);
    this.current = { name, param, el };

    try {
      await def.enter(el, param);
    } catch (err) {
      console.error(`[router] enter(${name}) failed:`, err);
    }

    if (token !== this._token) return;
    requestAnimationFrame(() => el.classList.add('on'));
  }
}
