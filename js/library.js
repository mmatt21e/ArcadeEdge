/* ============================================================================
 * library.js — the game library screen
 * ----------------------------------------------------------------------------
 * Renders ENTIRELY from the registry (registry.js): one interactive card per
 * 'ready' game, locked cards for 'soon' titles. Shows the player's persisted
 * best score (storage convention: gameStore(id) key 'best.score').
 *
 * Header: brand, an Install button (only when a captured install prompt is
 * available and we're not already standalone), and Settings (global mute,
 * quality, haptics, reset progress w/ confirmation).
 * ========================================================================== */

import { audio } from './audio.js';
import { installState, isStandalone } from './install.js';
import { keyArt, brandMark } from './keyart.js';
import { confirmDialog, panelOverlay, toast } from './menu.js';
import { GAMES } from './registry.js';
import { gameStore, settings, storage } from './storage.js';
import { el, fmtScore, on } from './util.js';

/**
 * Render the library into `root`.
 * ctx: { onPlay(id), version }
 * Returns a teardown function for the router.
 */
export function renderLibrary(root, ctx) {
  const offs = [];
  root.innerHTML = '';

  /* ---- header ---------------------------------------------------------- */

  const header = el('header', 'lib-header');
  root.appendChild(header);

  const brand = el(
    'div',
    'lib-brand',
    `<span class="lib-brand-mark">${brandMark(26)}</span><span class="lib-brand-name">ARCADE&nbsp;EDGE</span>`
  );
  header.appendChild(brand);

  const headerActions = el('div', 'lib-actions');
  header.appendChild(headerActions);

  // Small install button — only when installable and not already installed.
  const installBtn = el('button', 'lib-btn lib-btn-install', 'Install');
  const syncInstallBtn = () => {
    installBtn.style.display = installState.canPrompt && !isStandalone() ? '' : 'none';
  };
  syncInstallBtn();
  offs.push(installState.onChange(syncInstallBtn));
  offs.push(
    on(installBtn, 'click', async () => {
      audio.click();
      const outcome = await installState.prompt();
      if (outcome === 'accepted') toast('Installed — launch Arcade Edge from your home screen.');
      syncInstallBtn();
    })
  );
  headerActions.appendChild(installBtn);

  // Mute toggle (quick access; also in settings)
  const muteBtn = el('button', 'lib-btn lib-btn-icon', muteGlyph());
  const syncMute = () => (muteBtn.innerHTML = muteGlyph());
  offs.push(
    on(muteBtn, 'click', () => {
      audio.toggleMuted();
      audio.click();
      syncMute();
    })
  );
  headerActions.appendChild(muteBtn);

  // Settings
  const settingsBtn = el('button', 'lib-btn lib-btn-icon', gearGlyph());
  offs.push(
    on(settingsBtn, 'click', () => {
      audio.click();
      openSettings(ctx, syncMute);
    })
  );
  headerActions.appendChild(settingsBtn);

  /* ---- card grid ------------------------------------------------------- */

  const grid = el('main', 'lib-grid');
  root.appendChild(grid);

  for (const game of GAMES) {
    grid.appendChild(game.status === 'ready' ? readyCard(game, ctx, offs) : soonCard(game));
  }

  /* ---- footer ---------------------------------------------------------- */

  root.appendChild(
    el(
      'footer',
      'lib-footer',
      `Arcade Edge v${ctx.version} · works fully offline · ${GAMES.filter((g) => g.status === 'ready').length} game${GAMES.filter((g) => g.status === 'ready').length === 1 ? '' : 's'} live, ${GAMES.filter((g) => g.status === 'soon').length} in development`
    )
  );

  return () => offs.forEach((off) => off());
}

/* -------------------------------------------------------------------------- */

function readyCard(game, ctx, offs) {
  const card = el('article', 'card card-ready');
  card.style.setProperty('--accent', game.accent);
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `Play ${game.title}`);

  card.appendChild(el('div', 'card-art', keyArt(game.id)));

  const body = el('div', 'card-body');
  body.appendChild(el('h3', 'card-title', game.title));
  body.appendChild(el('p', 'card-tagline', game.tagline));

  const meta = el('div', 'card-meta');
  const best = gameStore(game.id).get('best.score', 0);
  meta.appendChild(
    el('span', 'card-best', best > 0 ? `BEST&nbsp;&nbsp;${fmtScore(best)}` : 'NO RUNS LOGGED')
  );
  meta.appendChild(el('span', 'card-play', 'PLAY&nbsp;▸'));
  body.appendChild(meta);
  card.appendChild(body);

  const launch = () => {
    audio.confirm();
    ctx.onPlay(game.id);
  };
  offs.push(on(card, 'click', launch));
  offs.push(
    on(card, 'keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        launch();
      }
    })
  );
  return card;
}

function soonCard(game) {
  const card = el('article', 'card card-soon');
  card.style.setProperty('--accent', game.accent);
  card.setAttribute('aria-label', `${game.title} — coming soon`);

  card.appendChild(el('div', 'card-art', keyArt(game.id)));
  card.appendChild(
    el('div', 'card-lock', `<span class="card-lock-glyph">${lockGlyph()}</span><span>COMING&nbsp;SOON</span>`)
  );

  const body = el('div', 'card-body');
  body.appendChild(el('h3', 'card-title', game.title));
  body.appendChild(el('p', 'card-tagline', game.tagline));
  card.appendChild(body);
  return card;
}

/* -------------------------------------------------------------------------- */

function openSettings(ctx, syncHeaderMute) {
  const body = el('div', 'settings-body');

  // --- audio toggle ------------------------------------------------------
  body.appendChild(
    toggleRow('Audio', !audio.muted, (onState) => {
      audio.setMuted(!onState);
      syncHeaderMute();
    })
  );

  // --- haptics -----------------------------------------------------------
  body.appendChild(
    toggleRow('Haptics (mobile)', settings.get('haptics'), (onState) => settings.set('haptics', onState))
  );

  // --- quality -----------------------------------------------------------
  const qRow = el('div', 'settings-row');
  qRow.appendChild(el('span', 'settings-label', 'Graphics quality'));
  const qSelect = el('div', 'seg-control');
  for (const q of ['auto', 'high', 'medium', 'low']) {
    const seg = el('button', 'seg', q.toUpperCase());
    if (settings.get('quality') === q) seg.classList.add('active');
    seg.addEventListener('click', () => {
      audio.click();
      settings.set('quality', q);
      qSelect.querySelectorAll('.seg').forEach((s) => s.classList.remove('active'));
      seg.classList.add('active');
    });
    qSelect.appendChild(seg);
  }
  qRow.appendChild(qSelect);
  body.appendChild(qRow);
  body.appendChild(
    el('p', 'settings-note', 'Auto picks a tier for this device. Applies the next time a game starts.')
  );

  // --- app updates -------------------------------------------------------
  const updRow = el('div', 'settings-row');
  updRow.appendChild(el('span', 'settings-label', 'App updates'));
  const updBtn = el('button', 'lib-btn settings-update', 'Check now');
  updRow.appendChild(updBtn);
  body.appendChild(updRow);
  body.appendChild(
    el('p', 'settings-note', 'Fetches the latest version of the arcade and every game, then restarts.')
  );
  updBtn.addEventListener('click', async () => {
    audio.click();
    updBtn.disabled = true;
    updBtn.textContent = 'Checking…';
    const result = await ctx.onCheckUpdates();
    if (result === 'updated') {
      updBtn.textContent = 'Updating…';
      toast('Update found — restarting with the new version.');
      // controllerchange reloads the app momentarily; nothing more to do.
      return;
    }
    updBtn.disabled = false;
    updBtn.textContent = 'Check now';
    toast(
      result === 'current'
        ? `You're on the latest version (v${ctx.version}).`
        : result === 'offline'
          ? 'Could not reach the server — try again when online.'
          : 'Updates are managed by your browser in this mode.'
    );
  });

  // --- reset progress ----------------------------------------------------
  const resetBtn = el('button', 'menu-btn danger settings-reset', '<span>Reset all progress</span>');
  resetBtn.addEventListener('click', async () => {
    audio.click();
    const sure = await confirmDialog(
      'Erase every score, upgrade, and unlock on this device? This cannot be undone.',
      { danger: true, yes: 'Erase everything' }
    );
    if (sure) {
      storage.clearAll();
      settings.reload();
      toast('All progress erased.');
      // Re-render the library so card scores update.
      location.reload();
    }
  });
  body.appendChild(resetBtn);

  body.appendChild(el('p', 'settings-version', `Arcade Edge v${ctx.version}`));

  panelOverlay({ title: 'Settings', body, className: 'overlay-settings' });
}

function toggleRow(label, initial, onChange) {
  const row = el('div', 'settings-row');
  row.appendChild(el('span', 'settings-label', label));
  const t = el('button', `toggle${initial ? ' on' : ''}`, '<span class="toggle-knob"></span>');
  t.setAttribute('role', 'switch');
  t.setAttribute('aria-checked', String(initial));
  t.addEventListener('click', () => {
    audio.click();
    const nowOn = !t.classList.contains('on');
    t.classList.toggle('on', nowOn);
    t.setAttribute('aria-checked', String(nowOn));
    onChange(nowOn);
  });
  row.appendChild(t);
  return row;
}

/* ---- glyphs -------------------------------------------------------------- */

function gearGlyph() {
  return (
    `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<circle cx="12" cy="12" r="3.2"/>` +
    `<path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.01a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/>` +
    `</svg>`
  );
}

function muteGlyph() {
  const base =
    `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<path d="M11 5 6 9H2v6h4l5 4z"/>`;
  return audio.muted
    ? `${base}<line x1="16" y1="9" x2="22" y2="15"/><line x1="22" y1="9" x2="16" y2="15"/></svg>`
    : `${base}<path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`;
}

function lockGlyph() {
  return (
    `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">` +
    `<rect x="5" y="11" width="14" height="9" rx="2"/>` +
    `<path d="M8 11V8a4 4 0 0 1 8 0v3"/>` +
    `</svg>`
  );
}
