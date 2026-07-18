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
 * Design notes:
 * - Pointer Events only (no touchstart/mousedown pairs), with
 *   `touch-action: none` on the touch layer — this is what prevents the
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
    this._stick = { active: false, x: 0, y: 0 };
    this._touchHeld = new Set();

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

  /**
   * Build the touch layer inside `container`:
   * - left half: floating virtual stick (appears where the thumb lands)
   * - right side: held action buttons + a small pause button (top-right)
   * The layer only renders on coarse-pointer devices; it is inert otherwise.
   */
  attachTouch(container, { stick = true, buttons = [] } = {}) {
    if (!window.matchMedia('(pointer: coarse)').matches) return null;

    const layer = el('div', 'touch-layer');
    container.appendChild(layer);
    this._touchLayer = layer;

    // --- virtual stick (left half, floating origin) ----------------------
    if (stick) {
      const zone = el('div', 'touch-stick-zone');
      const base = el('div', 'touch-stick-base');
      const nub = el('div', 'touch-stick-nub');
      base.appendChild(nub);
      base.style.display = 'none';
      zone.appendChild(base);
      layer.appendChild(zone);

      let pointerId = null;
      let origin = { x: 0, y: 0 };
      const RADIUS = 52; // px of full deflection

      const setStick = (dx, dy) => {
        const len = Math.hypot(dx, dy);
        const k = len > RADIUS ? RADIUS / len : 1;
        const nx = (dx * k) / RADIUS;
        const ny = (dy * k) / RADIUS;
        this._stick.x = nx;
        this._stick.y = ny;
        nub.style.transform = `translate(${nx * RADIUS * 0.55}px, ${ny * RADIUS * 0.55}px)`;
      };

      this._offs.push(
        on(zone, 'pointerdown', (e) => {
          if (pointerId != null) return;
          pointerId = e.pointerId;
          zone.setPointerCapture(pointerId);
          origin = { x: e.clientX, y: e.clientY };
          const zr = zone.getBoundingClientRect();
          base.style.display = '';
          base.style.left = `${origin.x - zr.left}px`;
          base.style.top = `${origin.y - zr.top}px`;
          this._stick.active = true;
          setStick(0, 0);
        }),
        on(zone, 'pointermove', (e) => {
          if (e.pointerId !== pointerId) return;
          setStick(e.clientX - origin.x, e.clientY - origin.y);
        }),
        on(zone, 'pointerup', (e) => {
          if (e.pointerId !== pointerId) return;
          pointerId = null;
          base.style.display = 'none';
          this._stick.active = false;
          this._stick.x = 0;
          this._stick.y = 0;
        }),
        on(zone, 'pointercancel', (e) => {
          if (e.pointerId !== pointerId) return;
          pointerId = null;
          base.style.display = 'none';
          this._stick.active = false;
          this._stick.x = 0;
          this._stick.y = 0;
        })
      );
    }

    // --- held action buttons (bottom-right stack) ------------------------
    if (buttons.length) {
      const stackEl = el('div', 'touch-buttons');
      layer.appendChild(stackEl);
      for (const btn of buttons) {
        const b = el('div', 'touch-btn', `<span>${btn.label}</span>`);
        stackEl.appendChild(b);
        this._offs.push(
          on(b, 'pointerdown', (e) => {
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
    }

    // --- pause button (top-right, tap = edge) ----------------------------
    const pauseBtn = el('div', 'touch-pause', '<span>II</span>');
    layer.appendChild(pauseBtn);
    this._offs.push(
      on(pauseBtn, 'pointerdown', (e) => {
        e.stopPropagation();
        this._edges.add('pause');
      })
    );

    return layer;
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
    this._offs.forEach((off) => off());
    this._offs = [];
    if (this._touchLayer) {
      this._touchLayer.remove();
      this._touchLayer = null;
    }
    this._down.clear();
    this._edges.clear();
    this._touchHeld.clear();
  }
}
