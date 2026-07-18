/* ============================================================================
 * menu.js — shared overlay UI: pause menu, game-over panel, dialogs, toasts
 * ----------------------------------------------------------------------------
 * Everything renders into #overlay-root so overlays always stack above the
 * active screen. All overlays clean up their own listeners on close.
 *
 * Games use these through the context they receive at creation:
 *   ctx.ui.pauseMenu({...})     — Resume / Restart / Mute / Return to Arcade
 *   ctx.ui.gameOverPanel({...}) — stats + Retry / Return to Arcade
 *   ctx.ui.confirmDialog(msg)   — Promise<boolean>
 *   ctx.ui.toast(text)          — transient notification (achievements etc.)
 * ========================================================================== */

import { audio } from './audio.js';
import { el, on } from './util.js';

const root = () => document.getElementById('overlay-root');

/* --------------------------------------------------------------------------
 * Base overlay: dimmed backdrop + centered panel with enter/exit animation.
 * Returns { el, close() } — close resolves after the exit animation.
 * ------------------------------------------------------------------------ */
function overlay(panelEl, { className = '' } = {}) {
  const wrap = el('div', `overlay ${className}`);
  const backdrop = el('div', 'overlay-backdrop');
  wrap.appendChild(backdrop);
  wrap.appendChild(panelEl);
  root().appendChild(wrap);

  // enter animation on next frame
  requestAnimationFrame(() => wrap.classList.add('open'));

  let closed = false;
  const close = () =>
    new Promise((resolve) => {
      if (closed) return resolve();
      closed = true;
      wrap.classList.remove('open');
      setTimeout(() => {
        wrap.remove();
        resolve();
      }, 240);
    });

  return { el: wrap, close };
}

/** Menu button factory with UI click sound baked in. */
function menuButton(label, onClick, className = '') {
  const b = el('button', `menu-btn ${className}`, `<span>${label}</span>`);
  b.addEventListener('click', () => {
    audio.click();
    onClick();
  });
  return b;
}

/* --------------------------------------------------------------------------
 * Pause menu
 * ------------------------------------------------------------------------ */

/**
 * opts: { title?, subtitle?, onResume, onRestart, onQuit,
 *         extraButtons?: [{ label, cb }] }   // inserted before Return to Arcade
 * Esc (and the browser Back-style gesture of pressing Esc again) resumes.
 * The mute button reflects and toggles the GLOBAL mute setting.
 * Returns { close() }.
 */
export function pauseMenu(opts) {
  const panel = el('div', 'panel pause-panel');
  panel.appendChild(el('h2', 'panel-title', opts.title || 'Paused'));
  if (opts.subtitle) panel.appendChild(el('p', 'panel-subtitle', opts.subtitle));

  const stack = el('div', 'panel-actions');
  panel.appendChild(stack);

  const o = overlay(panel, { className: 'overlay-pause' });

  const finish = async (cb) => {
    offEsc();
    await o.close();
    if (cb) cb();
  };

  stack.appendChild(menuButton('Resume', () => finish(opts.onResume), 'primary'));
  stack.appendChild(menuButton('Restart', () => finish(opts.onRestart)));

  const muteLabel = () => (audio.muted ? 'Unmute Audio' : 'Mute Audio');
  const muteBtn = menuButton(muteLabel(), () => {
    audio.toggleMuted();
    muteBtn.querySelector('span').textContent = muteLabel();
  });
  stack.appendChild(muteBtn);

  for (const extra of opts.extraButtons || []) {
    stack.appendChild(menuButton(extra.label, () => finish(extra.cb)));
  }

  stack.appendChild(menuButton('Return to Arcade', () => finish(opts.onQuit), 'danger'));

  const offEsc = on(window, 'keydown', (e) => {
    if (e.code === 'Escape') {
      e.preventDefault();
      finish(opts.onResume);
    }
  });

  // focus for keyboard users
  stack.querySelector('button').focus({ preventScroll: true });

  return {
    close: () => {
      offEsc();
      return o.close();
    },
  };
}

/* --------------------------------------------------------------------------
 * Game-over / run-summary panel
 * ------------------------------------------------------------------------ */

/**
 * opts: {
 *   headline, subline?,
 *   stats: [{ label, value, highlight? }],
 *   primary: { label, cb },        // e.g. Retry
 *   secondary?: { label, cb },     // e.g. View Leaderboard
 *   onQuit,                        // Return to Arcade
 * }
 * Returns { close() }.
 */
export function gameOverPanel(opts) {
  const panel = el('div', 'panel gameover-panel');
  panel.appendChild(el('h2', 'panel-title', opts.headline));
  if (opts.subline) panel.appendChild(el('p', 'panel-subtitle', opts.subline));

  if (opts.stats && opts.stats.length) {
    const grid = el('div', 'stat-grid');
    for (const s of opts.stats) {
      const cell = el('div', `stat-cell${s.highlight ? ' highlight' : ''}`);
      cell.appendChild(el('div', 'stat-value', String(s.value)));
      cell.appendChild(el('div', 'stat-label', s.label));
      grid.appendChild(cell);
    }
    panel.appendChild(grid);
  }

  if (opts.body) panel.appendChild(opts.body); // arbitrary extra DOM (leaderboard…)

  const stack = el('div', 'panel-actions');
  panel.appendChild(stack);

  const o = overlay(panel, { className: 'overlay-gameover' });
  const finish = async (cb) => {
    await o.close();
    if (cb) cb();
  };

  stack.appendChild(menuButton(opts.primary.label, () => finish(opts.primary.cb), 'primary'));
  if (opts.secondary) {
    stack.appendChild(menuButton(opts.secondary.label, () => finish(opts.secondary.cb)));
  }
  stack.appendChild(menuButton('Return to Arcade', () => finish(opts.onQuit), 'danger'));

  stack.querySelector('button').focus({ preventScroll: true });
  return { close: o.close };
}

/* --------------------------------------------------------------------------
 * Generic titled panel (used by the library settings sheet)
 * ------------------------------------------------------------------------ */

/**
 * opts: { title, body (Element), actions?: [{label, cb, className}] }
 * A "Close" action is appended automatically if none provided.
 * Returns { close() }.
 */
export function panelOverlay(opts) {
  const panel = el('div', 'panel');
  panel.appendChild(el('h2', 'panel-title', opts.title));
  panel.appendChild(opts.body);

  const stack = el('div', 'panel-actions');
  panel.appendChild(stack);

  const o = overlay(panel, { className: opts.className || '' });

  const actions = opts.actions || [{ label: 'Close', cb: null, className: 'primary' }];
  for (const a of actions) {
    stack.appendChild(
      menuButton(a.label, async () => {
        await o.close();
        if (a.cb) a.cb();
      }, a.className || '')
    );
  }

  return { close: o.close };
}

/* --------------------------------------------------------------------------
 * Confirm dialog — Promise<boolean>
 * ------------------------------------------------------------------------ */

export function confirmDialog(message, { danger = false, yes = 'Confirm', no = 'Cancel' } = {}) {
  return new Promise((resolve) => {
    const panel = el('div', 'panel confirm-panel');
    panel.appendChild(el('p', 'confirm-message', message));
    const stack = el('div', 'panel-actions row');
    panel.appendChild(stack);

    const o = overlay(panel, { className: 'overlay-confirm' });
    const finish = async (val) => {
      await o.close();
      resolve(val);
    };

    stack.appendChild(menuButton(no, () => finish(false)));
    stack.appendChild(menuButton(yes, () => finish(true), danger ? 'danger' : 'primary'));
    stack.querySelector('button').focus({ preventScroll: true });
  });
}

/* --------------------------------------------------------------------------
 * Toasts — transient, stacked, top-center. Optional action button
 * (used for the "Update ready — Reload" service-worker prompt).
 * ------------------------------------------------------------------------ */

let toastStack = null;

export function toast(text, { icon = '', duration = 3400, action = null } = {}) {
  if (!toastStack || !toastStack.isConnected) {
    toastStack = el('div', 'toast-stack');
    root().appendChild(toastStack);
  }

  const t = el('div', 'toast');
  if (icon) t.appendChild(el('span', 'toast-icon', icon));
  t.appendChild(el('span', 'toast-text', text));

  let sticky = false;
  if (action) {
    sticky = true; // toasts with actions stay until used/dismissed
    const btn = el('button', 'toast-action', action.label);
    btn.addEventListener('click', () => {
      audio.click();
      dismiss();
      action.cb();
    });
    t.appendChild(btn);
    const x = el('button', 'toast-dismiss', '&times;');
    x.addEventListener('click', () => dismiss());
    t.appendChild(x);
  }

  toastStack.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  audio.toast();

  let done = false;
  const dismiss = () => {
    if (done) return;
    done = true;
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  };
  if (!sticky) setTimeout(dismiss, duration);
  return dismiss;
}
