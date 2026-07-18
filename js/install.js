/* ============================================================================
 * install.js — PWA install detection + cinematic install splash
 * ----------------------------------------------------------------------------
 * - Captures `beforeinstallprompt` at module load (static imports are
 *   hoisted, so this listener is registered before Chromium fires the event
 *   — and if it fires later, subscribers are notified and the splash swaps
 *   its CTA in live).
 * - `isStandalone()` covers both the display-mode media query and the
 *   legacy iOS `navigator.standalone` flag.
 * - iOS Safari has no install API: we render step-by-step "Share → Add to
 *   Home Screen" instructions with inline SVG glyphs.
 * - "Continue in Browser" is always present and remembered (settings), so
 *   the splash never becomes a dead end or a nag.
 * ========================================================================== */

import { audio } from './audio.js';
import { keyArt, brandMark } from './keyart.js';
import { settings } from './storage.js';
import { el, on } from './util.js';

/* --------------------------------------------------------------------------
 * Install-prompt capture (Chromium: Chrome/Edge/Android)
 * ------------------------------------------------------------------------ */

let deferredPrompt = null;
const listeners = new Set();

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // suppress the mini-infobar; we show our own button
  deferredPrompt = e;
  listeners.forEach((fn) => fn());
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  listeners.forEach((fn) => fn());
});

export const installState = {
  /** True when a captured prompt is ready to show. */
  get canPrompt() {
    return !!deferredPrompt;
  },

  /** Subscribe to prompt availability changes. Returns an unsubscriber. */
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Show the native install dialog. Resolves 'accepted' | 'dismissed' | 'unavailable'. */
  async prompt() {
    if (!deferredPrompt) return 'unavailable';
    const p = deferredPrompt;
    p.prompt();
    const { outcome } = await p.userChoice;
    if (outcome === 'accepted') deferredPrompt = null;
    return outcome;
  },
};

/* --------------------------------------------------------------------------
 * Environment detection
 * ------------------------------------------------------------------------ */

export function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true // iOS Safari legacy flag
  );
}

export function isIOS() {
  const ua = navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    // iPadOS 13+ masquerades as macOS but reports touch points
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/* --------------------------------------------------------------------------
 * Inline SVG glyphs for the iOS walkthrough
 * ------------------------------------------------------------------------ */

const shareGlyph =
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M12 3v12"/><path d="M8 7l4-4 4 4"/>` +
  `<path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/>` +
  `</svg>`;

const addHomeGlyph =
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<rect x="4" y="4" width="16" height="16" rx="4"/>` +
  `<path d="M12 9v6M9 12h6"/>` +
  `</svg>`;

const menuGlyph =
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">` +
  `<circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/>` +
  `</svg>`;

/* --------------------------------------------------------------------------
 * The install splash screen
 * ------------------------------------------------------------------------ */

/**
 * Render the splash into `root`.
 * opts.onEnterLibrary() — called after install accepted OR "continue in
 * browser" chosen (the choice is persisted here).
 */
export function renderInstallScreen(root, { onEnterLibrary }) {
  const offs = [];

  root.innerHTML = '';
  root.appendChild(el('div', 'install-backdrop', keyArt('astro')));
  root.appendChild(el('div', 'install-scrim'));

  const content = el('div', 'install-content');
  root.appendChild(content);

  content.appendChild(el('div', 'install-mark', brandMark(64)));
  content.appendChild(el('h1', 'install-title', 'ARCADE&nbsp;EDGE'));
  content.appendChild(
    el('p', 'install-tagline', 'A personal arcade. One install, every game, fully offline.')
  );

  const cta = el('div', 'install-cta');
  content.appendChild(cta);

  const renderCTA = () => {
    cta.innerHTML = '';

    if (installState.canPrompt) {
      // Chromium path: real one-tap install
      const btn = el(
        'button',
        'btn-install',
        `<span class="btn-install-glyph">${addHomeGlyph}</span><span>Install App</span>`
      );
      offs.push(
        on(btn, 'click', async () => {
          audio.confirm();
          const outcome = await installState.prompt();
          if (outcome === 'accepted') {
            // `appinstalled` will also fire; enter the library right away.
            onEnterLibrary();
          } else {
            renderCTA(); // prompt may be single-use; re-evaluate
          }
        })
      );
      cta.appendChild(btn);
    } else if (isIOS()) {
      // iOS Safari path: guided Add-to-Home-Screen steps
      const steps = el('div', 'ios-steps');
      steps.appendChild(el('p', 'ios-steps-title', 'Install on your iPhone or iPad'));
      steps.appendChild(
        el(
          'ol',
          'ios-steps-list',
          `<li><span class="ios-glyph">${shareGlyph}</span>Tap the <strong>Share</strong> button in Safari's toolbar</li>` +
            `<li><span class="ios-glyph">${addHomeGlyph}</span>Choose <strong>Add&nbsp;to&nbsp;Home&nbsp;Screen</strong></li>` +
            `<li><span class="ios-glyph">${brandMark(22)}</span>Open <strong>Arcade&nbsp;Edge</strong> from your home screen</li>`
        )
      );
      cta.appendChild(steps);
    } else {
      // Other browsers (Firefox, prompt not yet fired, …)
      cta.appendChild(
        el(
          'div',
          'install-hint',
          `<span class="ios-glyph">${menuGlyph}</span>` +
            `Your browser can install this app from its menu — look for ` +
            `<strong>“Install app”</strong> or <strong>“Add to Home screen”</strong>.`
        )
      );
    }

    // Always present: never a dead end.
    const continueLink = el('button', 'btn-continue', 'Continue in browser');
    offs.push(
      on(continueLink, 'click', () => {
        audio.click();
        settings.set('continueInBrowser', true);
        onEnterLibrary();
      })
    );
    cta.appendChild(continueLink);
  };

  renderCTA();

  // If beforeinstallprompt arrives after first paint (common), or the app
  // gets installed from the browser menu, refresh the CTA / enter the app.
  offs.push(installState.onChange(() => renderCTA()));
  offs.push(
    on(window, 'appinstalled', () => {
      settings.set('continueInBrowser', false);
      onEnterLibrary();
    })
  );

  content.appendChild(
    el('p', 'install-footnote', 'No account. No downloads from the network after this page. Yours, offline.')
  );

  // teardown for the router
  return () => offs.forEach((off) => off());
}
