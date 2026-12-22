import type { InputState, Vec2 } from '../engine/types';
import { screenToWorldGround, type Camera, type Viewport } from '../render/projection';
import type { JoystickVisual } from '../render/renderer';

export interface InputCallbacks {
  onTogglePause: () => void;
  onToggleCampModal: () => void;
  onDraftHotkey: (index: number) => void;
}

const MAX_STICK_RADIUS = 52;
const STICK_DEADZONE = 8;

export class InputManager {
  private canvas: HTMLCanvasElement;
  private camera: Camera;
  private viewport: Viewport;
  private callbacks: InputCallbacks;

  private keys = new Set<string>();
  private activeStickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private stickCurrentX = 0;
  private stickCurrentY = 0;
  private stickDownTime = 0;
  private stickMoved = false;

  private tapPointerStart = new Map<number, { x: number; y: number; time: number }>();

  private pendingRally: Vec2 | null = null;
  private pendingRecall = false;
  private pendingBurst = false;
  private pendingDash = false;
  private pendingGather = false;
  private pendingStartNight = false;

  constructor(
    canvas: HTMLCanvasElement,
    camera: Camera,
    viewport: Viewport,
    callbacks: InputCallbacks
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.viewport = viewport;
    this.callbacks = callbacks;

    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointercancel', this.handlePointerCancel);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
  }

  reset(): void {
    this.keys.clear();
    this.activeStickPointerId = null;
    this.stickMoved = false;
    this.tapPointerStart.clear();
    this.pendingRally = null;
    this.pendingRecall = false;
    this.pendingBurst = false;
    this.pendingDash = false;
    this.pendingGather = false;
    this.pendingStartNight = false;
  }

  triggerBurst(): void {
    this.pendingBurst = true;
  }

  triggerDash(): void {
    this.pendingDash = true;
  }

  triggerRecall(): void {
    this.pendingRecall = true;
  }

  triggerGather(): void {
    this.pendingGather = true;
  }

  triggerStartNight(): void {
    this.pendingStartNight = true;
  }

  getJoystickVisual(): JoystickVisual {
    return {
      active: this.activeStickPointerId !== null && this.stickMoved,
      originX: this.stickOriginX,
      originY: this.stickOriginY,
      currentX: this.stickCurrentX,
      currentY: this.stickCurrentY
    };
  }

  consumeInput(): InputState {
    let moveX = 0;
    let moveY = 0;

    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveY -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveY += 1;

    if (this.activeStickPointerId !== null && this.stickMoved) {
      const dx = this.stickCurrentX - this.stickOriginX;
      const dy = this.stickCurrentY - this.stickOriginY;
      const dist = Math.hypot(dx, dy);
      if (dist > STICK_DEADZONE) {
        const strength = Math.min(1, (dist - STICK_DEADZONE) / (MAX_STICK_RADIUS - STICK_DEADZONE));
        moveX = (dx / dist) * strength;
        moveY = (dy / dist) * strength;
      }
    }

    const mag = Math.hypot(moveX, moveY);
    if (mag > 1) {
      moveX /= mag;
      moveY /= mag;
    }

    const state: InputState = {
      moveX,
      moveY,
      rallyWorldPos: this.pendingRally,
      recallPressed: this.pendingRecall,
      burstPressed: this.pendingBurst,
      dashPressed: this.pendingDash,
      gatherPressed: this.pendingGather,
      startNightPressed: this.pendingStartNight
    };

    this.pendingRally = null;
    this.pendingRecall = false;
    this.pendingBurst = false;
    this.pendingDash = false;
    this.pendingGather = false;
    this.pendingStartNight = false;
    return state;
  }

  private handleBlur = (): void => {
    this.reset();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (e.repeat) return;

    this.keys.add(code);

    if (code === 'Space' || code === 'KeyE') {
      this.pendingBurst = true;
    } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
      this.pendingDash = true;
    } else if (code === 'KeyR' || code === 'KeyQ') {
      this.pendingRecall = true;
    } else if (code === 'KeyG') {
      this.pendingGather = true;
    } else if (code === 'KeyN') {
      this.pendingStartNight = true;
    } else if (code === 'KeyC' || code === 'KeyU') {
      this.callbacks.onToggleCampModal();
    } else if (code === 'KeyP' || code === 'Escape') {
      this.callbacks.onTogglePause();
    } else if (code === 'Digit1') {
      this.callbacks.onDraftHotkey(0);
    } else if (code === 'Digit2') {
      this.callbacks.onDraftHotkey(1);
    } else if (code === 'Digit3') {
      this.callbacks.onDraftHotkey(2);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private getCanvasLocal(e: PointerEvent): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  private handlePointerDown = (e: PointerEvent): void => {
    const pt = this.getCanvasLocal(e);
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      if (e.button !== 0) return;
      this.pendingRally = screenToWorldGround(pt.x, pt.y, this.camera, this.viewport);
      return;
    }

    // Touch controls: left 55% spawns floating virtual joystick; short taps anywhere set Rally
    this.canvas.setPointerCapture(e.pointerId);
    if (this.activeStickPointerId === null && pt.x < this.viewport.width * 0.55) {
      this.activeStickPointerId = e.pointerId;
      this.stickOriginX = pt.x;
      this.stickOriginY = pt.y;
      this.stickCurrentX = pt.x;
      this.stickCurrentY = pt.y;
      this.stickDownTime = performance.now();
      this.stickMoved = false;
    } else {
      this.tapPointerStart.set(e.pointerId, {
        x: pt.x,
        y: pt.y,
        time: performance.now()
      });
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.activeStickPointerId) return;
    const pt = this.getCanvasLocal(e);
    const dx = pt.x - this.stickOriginX;
    const dy = pt.y - this.stickOriginY;
    const dist = Math.hypot(dx, dy);
    if (dist > 10) this.stickMoved = true;

    if (dist > MAX_STICK_RADIUS) {
      this.stickCurrentX = this.stickOriginX + (dx / dist) * MAX_STICK_RADIUS;
      this.stickCurrentY = this.stickOriginY + (dy / dist) * MAX_STICK_RADIUS;
    } else {
      this.stickCurrentX = pt.x;
      this.stickCurrentY = pt.y;
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const pt = this.getCanvasLocal(e);
    if (e.pointerId === this.activeStickPointerId) {
      const elapsed = performance.now() - this.stickDownTime;
      if (!this.stickMoved && elapsed < 240) {
        this.pendingRally = screenToWorldGround(pt.x, pt.y, this.camera, this.viewport);
      }
      this.activeStickPointerId = null;
      this.stickMoved = false;
      return;
    }

    const tap = this.tapPointerStart.get(e.pointerId);
    if (tap) {
      this.tapPointerStart.delete(e.pointerId);
      const dist = Math.hypot(pt.x - tap.x, pt.y - tap.y);
      const elapsed = performance.now() - tap.time;
      if (dist < 20 && elapsed < 260) {
        this.pendingRally = screenToWorldGround(pt.x, pt.y, this.camera, this.viewport);
      }
    }
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    if (e.pointerId === this.activeStickPointerId) {
      this.activeStickPointerId = null;
      this.stickMoved = false;
    }
    this.tapPointerStart.delete(e.pointerId);
  };
}
