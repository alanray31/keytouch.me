// Input for Penny & Pigpool: mouse (pointer lock or free cursor), keyboard-only aiming, and touch
// (drag to aim, big fire button, move stick). Keys are only captured while a level is running,
// so the page scrolls and navigates normally otherwise.

export interface InputFrame {
  dYaw: number;
  dPitch: number;
  moveX: number;
  moveZ: number;
  fireHeld: boolean;
  firePressed: boolean;
  reloadPressed: boolean;
  scopePressed: boolean;
  pausePressed: boolean;
  /** Cursor aim in normalised device coordinates when the mouse is not locked, else null. */
  cursor: { x: number; y: number } | null;
}

const KEYS = {
  up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
  aimUp: ['ArrowUp'], aimDown: ['ArrowDown'], aimLeft: ['ArrowLeft'], aimRight: ['ArrowRight'],
  fire: ['Space', 'Enter', 'KeyF'], reload: ['KeyR'], scope: ['KeyQ', 'KeyZ'], pause: ['Escape', 'KeyP'],
};
const GAME_KEYS = new Set(Object.values(KEYS).flat());

export class PennyInput {
  active = false;
  sensitivity = 1;
  invertY = false;
  /** True after the player has used touch, which turns on gentle aim assist. */
  touchMode = false;
  onLockLost: (() => void) | null = null;

  private down = new Set<string>();
  private pressed = new Set<string>();
  private dx = 0;
  private dy = 0;
  private mouseFire = false;
  private mouseFireEdge = false;
  private scopeEdge = false;
  private cursor: { x: number; y: number } | null = null;
  private locked = false;
  private wantLock = false;
  private touch = { fire: false, fireEdge: false, reloadEdge: false, scopeEdge: false, aimId: -1, lastX: 0, lastY: 0, stickId: -1, sx: 0, sy: 0, mx: 0, mz: 0 };
  private cleanup: (() => void)[] = [];

  constructor(private surface: HTMLElement, controls: HTMLElement) {
    const on = (t: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };

    on(window, 'keydown', (e: KeyboardEvent) => {
      if (!GAME_KEYS.has(e.code)) return;
      const tag = (e.target as HTMLElement | null)?.tagName ?? '';
      if (!this.active || ['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
      e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    on(window, 'keyup', (e: KeyboardEvent) => { this.down.delete(e.code); });
    on(window, 'blur', () => this.releaseAll());

    // Mouse
    on(surface, 'mousedown', (e: MouseEvent) => {
      if (!this.active) return;
      if (e.button === 0) {
        this.mouseFire = true; this.mouseFireEdge = true;
        if (!this.locked && this.wantLock && !this.touchMode) this.requestLock();
      } else if (e.button === 2) this.scopeEdge = true;
    });
    on(window, 'mouseup', (e: MouseEvent) => { if (e.button === 0) this.mouseFire = false; });
    on(surface, 'contextmenu', (e: Event) => { if (this.active) e.preventDefault(); });
    on(window, 'mousemove', (e: MouseEvent) => {
      if (!this.active) return;
      if (this.locked) { this.dx += e.movementX; this.dy += e.movementY; return; }
      const r = surface.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      this.cursor = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1) };
    });
    on(document, 'pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === surface;
      if (this.locked) this.cursor = null;
      if (was && !this.locked && this.active) this.onLockLost?.();
    });
    on(document, 'pointerlockerror', () => { this.wantLock = false; });

    // Touch: drag anywhere on the game surface to aim
    on(surface, 'pointerdown', (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      this.touchMode = true;
      if (!this.active || this.touch.aimId !== -1) return;
      this.touch.aimId = e.pointerId; this.touch.lastX = e.clientX; this.touch.lastY = e.clientY;
    });
    on(window, 'pointermove', (e: PointerEvent) => {
      if (e.pointerId === this.touch.aimId) {
        this.dx += (e.clientX - this.touch.lastX) * 1.6;
        this.dy += (e.clientY - this.touch.lastY) * 1.6;
        this.touch.lastX = e.clientX; this.touch.lastY = e.clientY;
      } else if (e.pointerId === this.touch.stickId) {
        const max = 46;
        let x = e.clientX - this.touch.sx, y = e.clientY - this.touch.sy;
        const len = Math.hypot(x, y);
        if (len > max) { x = (x / len) * max; y = (y / len) * max; }
        this.touch.mx = x / max; this.touch.mz = y / max;
        stickKnob?.style.setProperty('transform', `translate(${x}px, ${y}px)`);
      }
    });
    const endPointer = (e: PointerEvent) => {
      if (e.pointerId === this.touch.aimId) this.touch.aimId = -1;
      if (e.pointerId === this.touch.stickId) {
        this.touch.stickId = -1; this.touch.mx = 0; this.touch.mz = 0;
        stickKnob?.style.removeProperty('transform');
        stickBase?.classList.remove('on');
      }
    };
    on(window, 'pointerup', endPointer);
    on(window, 'pointercancel', endPointer);

    // Touch buttons
    const btn = (name: string) => controls.querySelector<HTMLElement>(`[data-btn="${name}"]`);
    const press = (el: HTMLElement | null, down: () => void, up?: () => void) => {
      if (!el) return;
      on(el, 'pointerdown', (e: PointerEvent) => { e.preventDefault(); e.stopPropagation(); this.touchMode = true; el.classList.add('down'); down(); try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ } });
      const release = () => { el.classList.remove('down'); up?.(); };
      on(el, 'pointerup', release);
      on(el, 'pointercancel', release);
      on(el, 'lostpointercapture', release);
    };
    press(btn('fire'), () => { this.touch.fire = true; this.touch.fireEdge = true; }, () => { this.touch.fire = false; });
    press(btn('reload'), () => { this.touch.reloadEdge = true; });
    press(btn('scope'), () => { this.touch.scopeEdge = true; });
    const stickZone = controls.querySelector<HTMLElement>('[data-stick]');
    const stickBase = controls.querySelector<HTMLElement>('[data-stick-base]');
    const stickKnob = controls.querySelector<HTMLElement>('[data-stick-knob]');
    if (stickZone) {
      on(stickZone, 'pointerdown', (e: PointerEvent) => {
        e.preventDefault(); e.stopPropagation();
        this.touchMode = true;
        this.touch.stickId = e.pointerId;
        const r = (stickBase ?? stickZone).getBoundingClientRect();
        this.touch.sx = r.left + r.width / 2; this.touch.sy = r.top + r.height / 2;
        stickBase?.classList.add('on');
      });
    }
  }

  /** Asks for pointer lock on desktop so the mouse turns the camera like a game. */
  enableLock(): void {
    this.wantLock = !this.touchMode && 'requestPointerLock' in this.surface;
  }

  requestLock(): void {
    try {
      const r = (this.surface as HTMLElement & { requestPointerLock: (o?: unknown) => Promise<void> | void }).requestPointerLock();
      if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => { this.wantLock = false; });
    } catch { this.wantLock = false; }
  }

  exitLock(): void { if (document.pointerLockElement === this.surface) document.exitPointerLock(); }

  get isLocked(): boolean { return this.locked; }

  private releaseAll(): void {
    this.down.clear();
    this.mouseFire = false;
    this.touch.fire = false;
    this.touch.mx = 0; this.touch.mz = 0;
  }

  read(dt: number): InputFrame {
    const has = (k: keyof typeof KEYS) => KEYS[k].some((c) => this.down.has(c));
    const hit = (k: keyof typeof KEYS) => KEYS[k].some((c) => this.pressed.has(c));
    const sens = this.sensitivity;
    let dYaw = -this.dx * 0.0024 * sens;
    let dPitch = -this.dy * 0.0024 * sens * (this.invertY ? -1 : 1);
    const keyAim = 1.5 * dt * sens;
    if (has('aimLeft')) dYaw += keyAim;
    if (has('aimRight')) dYaw -= keyAim;
    if (has('aimUp')) dPitch += keyAim * 0.7;
    if (has('aimDown')) dPitch -= keyAim * 0.7;
    const f: InputFrame = {
      dYaw, dPitch,
      moveX: (has('right') ? 1 : 0) - (has('left') ? 1 : 0) + this.touch.mx,
      moveZ: (has('down') ? 1 : 0) - (has('up') ? 1 : 0) + this.touch.mz,
      fireHeld: has('fire') || this.mouseFire || this.touch.fire,
      firePressed: hit('fire') || this.mouseFireEdge || this.touch.fireEdge,
      reloadPressed: hit('reload') || this.touch.reloadEdge,
      scopePressed: hit('scope') || this.scopeEdge || this.touch.scopeEdge,
      pausePressed: hit('pause'),
      cursor: this.locked || this.touchMode ? null : this.cursor,
    };
    this.dx = 0; this.dy = 0;
    this.pressed.clear();
    this.mouseFireEdge = false; this.scopeEdge = false;
    this.touch.fireEdge = false; this.touch.reloadEdge = false; this.touch.scopeEdge = false;
    return f;
  }

  /** Clears held buttons (used when pausing so nothing fires on resume). */
  reset(): void { this.releaseAll(); this.read(0); }

  dispose(): void { this.exitLock(); for (const c of this.cleanup) c(); this.cleanup = []; }
}
