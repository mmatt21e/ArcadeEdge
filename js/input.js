/* ============================================================================
 * input.js — shared input abstraction (keyboard / touch / gamepad)
 * ----------------------------------------------------------------------------
 * Games create one GameInput per run and POLL it once per frame:
 *
 *   const input = new GameInput();
 *   input.attachTouch(container, { buttons: [{ action:'fire', label:'FIRE' }] });
 *   ...
 *   const s = input.poll();
 *   // s.moveX / s.moveY   analog -1..1 (keyboard, stick, or gamepad)
 *   // s.fire / s.alt      held booleans
 *   // s.pause             true for exactly one poll after Esc/P/start/pause-btn
 *   ...
 *   input.dispose();       // removes every listener + touch DOM
 *
 * Touch layout is user-configurable: every control (stick, action buttons,
 * pause) sits at a percentage position of the container. Games call
 * `input.enterLayoutEdit(onDone)` (wired to a pause-menu button) to let the
 * player drag controls anywhere; positions persist globally in settings
 * under 'touchLayout' and apply to every game.
 *
 * Design notes:
 * - Pointer Events only (no touchstart/mousedown pairs), with
 *   `touch-action: none` on the controls — this is what prevents the
 *   classic "touch fires mouse events too" double-input bug.
 * - Edge-triggered actions (pause) accumulate between polls and clear on
 *   read, so a fast tap is never missed by the game loop.
 * - Gamepad state is sampled inside poll() (the Gamepad API is poll-based).
 * ========================================================================== */

import { settings } from './storage.js';
import { clamp, el, on } from './util.js';

const DEFAULT_MAP = {
  moveUp: ['KeyW', 'ArrowUp'],
  moveDown: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  fire: ['Space'],
  alt: ['ShiftLeft', 'ShiftRight', 'KeyK'],
  pause: ['Escape', 'KeyP'],
};

const GAMEPAD_DEADZONE = 0.18;
const STICK_RADIUS = 52; // px of full deflection

// Default control anchors as % of the container (center points).
const DEFAULT_LAYOUT = {
  stick: { x: 17, y: 76 },
  fire: { x: 88, y: 78 },
  alt: { x: 86, y: 58 },
  pause: { x: 93, y: 6 },
};

function loadLayout() {
  const saved = settings.get('touchLayout') || {};
  const out = {};
  for (const k of Object.keys(DEFAULT_LAYOUT)) {
    out[k] = { ...DEFAULT_LAYOUT[k], ...(saved[k] || {}) };
  }
  return out;
}

export class GameInput {
  constructor(opts = {}) {
    this.map = { ...DEFAULT_MAP, ...(opts.map || {}) };

    // Reverse lookup: KeyCode -> action
    this._codeToAction = new Map();
    for (const [action, codes] of Object.entries(this.map)) {
      for (const code of codes) this._codeToAction.set(code, action);
    }

    this._down = new Set(); // actions currently held (keyboard)
    this._edges = new Set(); // edge-triggered actions since last poll
    this._offs = []; // listener removers

    // Touch state
    this._touchLayer = null;
    this._container = null;
    this._stick = { active: false, x: 0, y: 0 };
    this._touchHeld = new Set();
    this._layout = loadLayout();
    this._controls = []; // [{key, el}] for the layout editor
    this._editing = false;
    this._editCleanup = null;

    // Gamepad state
    this._padIndex = null;
    this._padPrevButtons = [];

    this._offs.push(
      on(window, 'keydown', (e) => this._onKey(e, true)),
      on(window, 'keyup', (e) => this._onKey(e, false)),
      on(window, 'blur', () => this._down.clear()),
      on(window, 'gamepadconnected', (e) => {
        if (this._padIndex == null) this._padIndex = e.gamepad.index;
      }),
      on(window, 'gamepaddisconnected', (e) => {
        if (this._padIndex === e.gamepad.index) this._padIndex = null;
      })
    );
  }

  _onKey(e, isDown) {
    const action = this._codeToAction.get(e.code);
    if (!action) return;
    // Stop arrows/space from scrolling the page while a game is running.
    e.preventDefault();
    if (isDown) {
      if (!e.repeat) {
        this._edges.add(action);
        this._down.add(action);
      }
    } else {
      this._down.delete(action);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Touch controls                                                         */
  /* ---------------------------------------------------------------------- */

  _place(elm, key) {
    const p = this._layout[key] || DEFAULT_LAYOUT.fire;
    elm.style.left = `${p.x}%`;
    elm.style.top = `${p.y}%`;
  }

  /**
   * Build the touch layer inside `container`:
   * - a fixed virtual stick at its saved position
   * - held action buttons + a pause button, each at saved positions
   * The layer only renders on coarse-pointer devices; it is inert otherwise.
   */
  attachTouch(container, { stick = true, buttons = [] } = {}) {
    if (!window.matchMedia('(pointer: coarse)').matches) return null;

    const layer = el('div', 'touch-layer');
    container.appendChild(layer);
    this._touchLayer = layer;
    this._container = container;
    this._controls = [];

    // --- virtual stick (fixed base at saved anchor) ----------------------
    if (stick) {
      const base = el('div', 'touch-stick-base');
      const nub = el('div', 'touch-stick-nub');
      base.appendChild(nub);
      layer.appendChild(base);
      this._place(base, 'stick');
      this._controls.push({ key: 'stick', el: base });

      let pointerId = null;

      const setStick = (dx, dy) => {
        const len = Math.hypot(dx, dy);
        const k = len > STICK_RADIUS ? STICK_RADIUS / len : 1;
        const nx = (dx * k) / STICK_RADIUS;
        const ny = (dy * k) / STICK_RADIUS;
        this._stick.x = nx;
        this._stick.y = ny;
        nub.style.transform = `translate(${nx * STICK_RADIUS * 0.55}px, ${ny * STICK_RADIUS * 0.55}px)`;
      };
      const reset = () => {
        pointerId = null;
        base.classList.remove('active');
        this._stick.active = false;
        this._stick.x = 0;
        this._stick.y = 0;
        nub.style.transform = '';
      };

      this._offs.push(
        on(base, 'pointerdown', (e) => {
          if (this._editing || pointerId != null) return;
          pointerId = e.pointerId;
          base.setPointerCapture(pointerId);
          base.classList.add('active');
          this._stick.active = true;
          const r = base.getBoundingClientRect();
          setStick(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
        }),
        on(base, 'pointermove', (e) => {
          if (this._editing || e.pointerId !== pointerId) return;
          const r = base.getBoundingClientRect();
          setStick(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
        }),
        on(base, 'pointerup', (e) => {
          if (e.pointerId === pointerId) reset();
        }),
        on(base, 'pointercancel', (e) => {
          if (e.pointerId === pointerId) reset();
        })
      );
    }

    // --- held action buttons ---------------------------------------------
    for (const btn of buttons) {
      const b = el('div', 'touch-btn', `<span>${btn.label}</span>`);
      layer.appendChild(b);
      this._place(b, btn.action);
      this._controls.push({ key: btn.action, el: b });
      this._offs.push(
        on(b, 'pointerdown', (e) => {
          if (this._editing) return;
          b.setPointerCapture(e.pointerId);
          b.classList.add('held');
          this._touchHeld.add(btn.action);
          this._edges.add(btn.action);
        }),
        on(b, 'pointerup', () => {
          b.classList.remove('held');
          this._touchHeld.delete(btn.action);
        }),
        on(b, 'pointercancel', () => {
          b.classList.remove('held');
          this._touchHeld.delete(btn.action);
        })
      );
    }

    // --- pause button (tap = edge) ---------------------------------------
    const pauseBtn = el('div', 'touch-pause', '<span>II</span>');
    layer.appendChild(pauseBtn);
    this._place(pauseBtn, 'pause');
    this._controls.push({ key: 'pause', el: pauseBtn });
    this._offs.push(
      on(pauseBtn, 'pointerdown', (e) => {
        if (this._editing) return;
        e.stopPropagation();
        this._edges.add('pause');
      })
    );

    return layer;
  }

  /** True when the touch layer exists (coarse-pointer device). */
  hasTouch() {
    return !!this._touchLayer;
  }

  /* ---------------------------------------------------------------------- */
  /* Layout editor — drag controls anywhere; positions persist globally.    */
  /* ---------------------------------------------------------------------- */

  /**
   * Enter drag-to-reposition mode. The game should be paused. `onDone` is
   * called after the player taps DONE (positions saved) — typically to
   * reopen the pause menu.
   */
  enterLayoutEdit(onDone) {
    if (!this._touchLayer || this._editing) {
      if (onDone) onDone();
      return;
    }
    this._editing = true;
    const layer = this._touchLayer;
    layer.classList.add('editing');

    const bar = el(
      'div',
      'touch-edit-bar',
      `<span class="touch-edit-hint">DRAG CONTROLS TO REPOSITION</span>`
    );
    const resetBtn = el('button', 'touch-edit-btn', 'RESET');
    const doneBtn = el('button', 'touch-edit-btn primary', 'DONE');
    bar.appendChild(resetBtn);
    bar.appendChild(doneBtn);
    layer.appendChild(bar);

    const dragOffs = [];
    for (const ctl of this._controls) {
      let dragging = null;
      dragOffs.push(
        on(ctl.el, 'pointerdown', (e) => {
          dragging = e.pointerId;
          ctl.el.setPointerCapture(dragging);
          ctl.el.classList.add('dragging');
        }),
        on(ctl.el, 'pointermove', (e) => {
          if (e.pointerId !== dragging) return;
          const r = this._container.getBoundingClientRect();
          const x = clamp(((e.clientX - r.left) / r.width) * 100, 5, 95);
          const y = clamp(((e.clientY - r.top) / r.height) * 100, 5, 95);
          this._layout[ctl.key] = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
          this._place(ctl.el, ctl.key);
        }),
        on(ctl.el, 'pointerup', () => {
          dragging = null;
          ctl.el.classList.remove('dragging');
        }),
        on(ctl.el, 'pointercancel', () => {
          dragging = null;
          ctl.el.classList.remove('dragging');
        })
      );
    }

    const cleanup = () => {
      dragOffs.forEach((off) => off());
      bar.remove();
      layer.classList.remove('editing');
      this._editing = false;
      this._editCleanup = null;
    };
    this._editCleanup = cleanup;

    resetBtn.addEventListener('click', () => {
      this._layout = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
      for (const ctl of this._controls) this._place(ctl.el, ctl.key);
    });
    doneBtn.addEventListener('click', () => {
      settings.set('touchLayout', this._layout);
      cleanup();
      if (onDone) onDone();
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Gamepad                                                                */
  /* ---------------------------------------------------------------------- */

  _readGamepad(state) {
    if (this._padIndex == null || !navigator.getGamepads) return;
    const pad = navigator.getGamepads()[this._padIndex];
    if (!pad || !pad.connected) return;

    // Left stick with radial deadzone
    let ax = pad.axes[0] || 0;
    let ay = pad.axes[1] || 0;
    const mag = Math.hypot(ax, ay);
    if (mag > GAMEPAD_DEADZONE) {
      const scaled = (mag - GAMEPAD_DEADZONE) / (1 - GAMEPAD_DEADZONE);
      state.moveX += (ax / mag) * scaled;
      state.moveY += (ay / mag) * scaled;
    }

    const pressed = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);

    // D-pad (standard mapping 12-15)
    if (pressed(12)) state.moveY -= 1;
    if (pressed(13)) state.moveY += 1;
    if (pressed(14)) state.moveX -= 1;
    if (pressed(15)) state.moveX += 1;

    if (pressed(0) || pressed(7)) state.fire = true; // A / RT
    if (pressed(1) || pressed(6)) state.alt = true; // B / LT

    // Start button: edge-detect against previous sample
    const startNow = pressed(9);
    if (startNow && !this._padPrevButtons[9]) this._edges.add('pause');
    this._padPrevButtons[9] = startNow;
  }

  /* ---------------------------------------------------------------------- */
  /* Per-frame poll                                                         */
  /* ---------------------------------------------------------------------- */

  poll() {
    const state = {
      moveX: 0,
      moveY: 0,
      fire: this._down.has('fire') || this._touchHeld.has('fire'),
      alt: this._down.has('alt') || this._touchHeld.has('alt'),
      pause: false,
      firePressed: false,
      altPressed: false,
    };

    if (this._down.has('moveLeft')) state.moveX -= 1;
    if (this._down.has('moveRight')) state.moveX += 1;
    if (this._down.has('moveUp')) state.moveY -= 1;
    if (this._down.has('moveDown')) state.moveY += 1;

    if (this._stick.active) {
      state.moveX += this._stick.x;
      state.moveY += this._stick.y;
    }

    this._readGamepad(state);

    state.moveX = clamp(state.moveX, -1, 1);
    state.moveY = clamp(state.moveY, -1, 1);

    // Consume edges accumulated since the previous poll
    state.pause = this._edges.has('pause');
    state.firePressed = this._edges.has('fire');
    state.altPressed = this._edges.has('alt');
    this._edges.clear();

    return state;
  }

  /** Haptic pulse (mobile), respecting the user's haptics setting. */
  vibrate(pattern) {
    if (!settings.get('haptics')) return;
    if (navigator.vibrate) {
      try {
        navigator.vibrate(pattern);
      } catch {
        /* ignore */
      }
    }
  }

  /** Remove every listener and any touch DOM. Call from game destroy(). */
  dispose() {
    if (this._editCleanup) this._editCleanup();
    this._offs.forEach((off) => off());
    this._offs = [];
    if (this._touchLayer) {
      this._touchLayer.remove();
      this._touchLayer = null;
    }
    this._controls = [];
    this._down.clear();
    this._edges.clear();
    this._touchHeld.clear();
  }
}
