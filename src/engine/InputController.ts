import type { InputDeviceKind, InputState } from '../types/arena';
import type { ForceFieldType } from '../types/physics';

const STICK_DEADZONE = 0.16;

function applyDeadzone(value: number, deadzone = STICK_DEADZONE): number {
  if (Math.abs(value) < deadzone) return 0;
  return ((Math.abs(value) - deadzone) / (1 - deadzone)) * Math.sign(value);
}

export class InputController {
  private readonly keys = new Set<string>();
  private readonly targetElement: HTMLElement;

  // Virtual touch controls
  private virtualStickX = 0;
  private virtualStickY = 0;
  private virtualVertical = 0;
  private virtualDash = false;

  // Camera drag deltas accumulated between frames
  private pendingYawDelta = 0;
  private pendingPitchDelta = 0;
  private pendingZoomDelta = 0;
  private isDraggingCamera = false;
  private dragPointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Edge-triggered one-shot actions + Hold-to-Charge skill slots (0..4)
  private queuedShockwave = false;
  private queuedForceField: ForceFieldType | null = null;
  private queuedSkillPress: number | null = null;
  private queuedSkillRelease: number | null = null;
  private activeHeldSlot: number | null = null;
  private queuedRewind = false;
  private queuedLockToggle = false;
  private queuedCameraPreset = false;
  private queuedTimeOfDay = false;
  private queuedDashBurst = false;
  private queuedWarp = false;

  // Gamepad previous button states for edge detection
  private prevGpShockwave = false;
  private prevGpBeam = false;
  private prevGpVortex = false;
  private prevGpRewind = false;
  private prevGpLock = false;
  private prevGpDash = false;
  private prevGpWarp = false;

  private activeDevice: InputDeviceKind = 'keyboard';
  private gamepadName: string | null = null;
  private paused = false;

  constructor(targetElement: HTMLElement) {
    this.targetElement = targetElement;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);

    this.targetElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.targetElement.addEventListener('wheel', this.handleWheel, { passive: false });
    this.targetElement.addEventListener('contextmenu', this.handleContextMenu);
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.keys.clear();
      this.isDraggingCamera = false;
      this.dragPointerId = null;
      this.pendingYawDelta = 0;
      this.pendingPitchDelta = 0;
      this.pendingZoomDelta = 0;
    }
  }

  public setVirtualStick(x: number, y: number): void {
    this.virtualStickX = Math.max(-1, Math.min(1, x));
    this.virtualStickY = Math.max(-1, Math.min(1, y));
    if (Math.abs(x) > 0.05 || Math.abs(y) > 0.05) {
      this.activeDevice = 'touch';
    }
  }

  public setVirtualVertical(value: number): void {
    this.virtualVertical = Math.max(-1, Math.min(1, value));
    if (value !== 0) this.activeDevice = 'touch';
  }

  public setVirtualDash(active: boolean): void {
    this.virtualDash = active;
    if (active) this.activeDevice = 'touch';
  }

  public pulseShockwave(): void {
    this.queuedShockwave = true;
  }

  public pulseRewind(): void {
    this.queuedRewind = true;
  }

  public pulseLockToggle(): void {
    this.queuedLockToggle = true;
  }

  public pulseDashBurst(): void {
    this.queuedDashBurst = true;
  }

  public poll(dt: number): InputState {
    let moveX = 0;
    let moveZ = 0;
    let vertical = 0;
    let dash = this.virtualDash;

    // 1. Keyboard input
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;

    if (this.keys.has('Space') || this.keys.has('KeyE')) vertical += 1;
    if (this.keys.has('KeyQ') || this.keys.has('ControlLeft')) {
      vertical -= 1;
    }
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) {
      dash = true;
    }

    // 2. Virtual touch input blend
    if (Math.abs(this.virtualStickX) > 0.01 || Math.abs(this.virtualStickY) > 0.01) {
      moveX = this.virtualStickX;
      moveZ = -this.virtualStickY;
    }
    if (this.virtualVertical !== 0) {
      vertical = this.virtualVertical;
    }

    // 3. Gamepad API polling (PS5 DualSense / Xbox / Standard layout)
    let gpYawDelta = 0;
    let gpPitchDelta = 0;
    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = gamepads.find((pad): pad is Gamepad => pad !== null && pad.connected) ?? null;

    if (gp) {
      this.gamepadName = gp.id;
      const lx = applyDeadzone(gp.axes[0] ?? 0);
      const ly = applyDeadzone(gp.axes[1] ?? 0);
      const rx = applyDeadzone(gp.axes[2] ?? 0);
      const ry = applyDeadzone(gp.axes[3] ?? 0);

      const l2 = gp.buttons[6]?.value ?? 0;
      const r2 = gp.buttons[7]?.value ?? 0;
      const l1 = gp.buttons[4]?.pressed ?? false;
      const r1 = gp.buttons[5]?.pressed ?? false;
      const btnA = gp.buttons[0]?.pressed ?? false;
      const btnB = gp.buttons[1]?.pressed ?? false;
      const btnX = gp.buttons[2]?.pressed ?? false;
      const btnY = gp.buttons[3]?.pressed ?? false;
      const btnSelect = gp.buttons[8]?.pressed ?? false;
      const btnR3 = gp.buttons[11]?.pressed ?? false;

      if (Math.abs(lx) > 0 || Math.abs(ly) > 0) {
        moveX = lx;
        moveZ = -ly;
        this.activeDevice = 'gamepad';
      }
      if (r2 > 0.08 || l2 > 0.08) {
        vertical = r2 - l2;
        this.activeDevice = 'gamepad';
      }
      if (Math.abs(rx) > 0 || Math.abs(ry) > 0) {
        gpYawDelta = -rx * 2.4 * dt;
        gpPitchDelta = -ry * 1.6 * dt;
        this.activeDevice = 'gamepad';
      }
      if (btnB) {
        dash = true;
        if (!this.prevGpDash) this.queuedDashBurst = true;
        this.activeDevice = 'gamepad';
      }

      if (btnA && !this.prevGpShockwave) {
        this.queuedShockwave = true;
        this.queuedForceField = 'RadialImpulse';
        this.activeDevice = 'gamepad';
      }
      if (btnX && !this.prevGpBeam) {
        this.queuedForceField = 'DirectionalBeam';
        this.activeDevice = 'gamepad';
      }
      if (btnY && !this.prevGpVortex) {
        this.queuedForceField = 'VortexPull';
        this.activeDevice = 'gamepad';
      }
      if (btnSelect && !this.prevGpRewind) {
        this.queuedRewind = true;
        this.activeDevice = 'gamepad';
      }
      if (btnR3 && !this.prevGpLock) {
        this.queuedLockToggle = true;
        this.activeDevice = 'gamepad';
      }
      const warpCombo = l1 && r1;
      if (warpCombo && !this.prevGpWarp) {
        this.queuedWarp = true;
        this.activeDevice = 'gamepad';
      }

      this.prevGpShockwave = btnA;
      this.prevGpBeam = btnX;
      this.prevGpVortex = btnY;
      this.prevGpRewind = btnSelect;
      this.prevGpLock = btnR3;
      this.prevGpDash = btnB;
      this.prevGpWarp = warpCombo;
    } else {
      this.gamepadName = null;
    }

    // Clamp horizontal vector length to 1
    const planarLen = Math.hypot(moveX, moveZ);
    if (planarLen > 1) {
      moveX /= planarLen;
      moveZ /= planarLen;
    }

    const state: InputState = {
      moveX,
      moveZ,
      vertical: Math.max(-1, Math.min(1, vertical)),
      dash,
      triggerDashBurst: this.queuedDashBurst,
      cameraYawDelta: this.pendingYawDelta + gpYawDelta,
      cameraPitchDelta: this.pendingPitchDelta + gpPitchDelta,
      zoomDelta: this.pendingZoomDelta,
      triggerShockwave: this.queuedShockwave,
      triggerForceField: this.queuedForceField,
      pressedSkillSlot: this.queuedSkillPress,
      heldSkillSlot: this.activeHeldSlot,
      releasedSkillSlot: this.queuedSkillRelease,
      triggerRewind: this.queuedRewind,
      triggerLockToggle: this.queuedLockToggle,
      triggerCameraPreset: this.queuedCameraPreset,
      triggerTimeOfDay: this.queuedTimeOfDay,
      triggerWarp: this.queuedWarp,
      activeDevice: this.activeDevice,
      gamepadName: this.gamepadName,
    };

    // Consume deltas & one-shot edges
    this.pendingYawDelta = 0;
    this.pendingPitchDelta = 0;
    this.pendingZoomDelta = 0;
    this.queuedShockwave = false;
    this.queuedForceField = null;
    this.queuedSkillPress = null;
    this.queuedSkillRelease = null;
    this.queuedRewind = false;
    this.queuedLockToggle = false;
    this.queuedCameraPreset = false;
    this.queuedTimeOfDay = false;
    this.queuedDashBurst = false;
    this.queuedWarp = false;

    return state;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);

    this.targetElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.targetElement.removeEventListener('wheel', this.handleWheel);
    this.targetElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.keys.clear();
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (this.paused) return;
    this.activeDevice = 'keyboard';
    if (e.code === 'Tab' || e.code === 'Space') {
      e.preventDefault();
    }
    if (!e.repeat) {
      const slot = this.keyCodeToSlot(e.code);
      if (slot !== null) {
        this.queuedSkillPress = slot;
        this.activeHeldSlot = slot;
      }
      if (e.code === 'KeyR') this.queuedRewind = true;
      if (e.code === 'KeyC') this.queuedCameraPreset = true;
      if (e.code === 'KeyT') this.queuedTimeOfDay = true;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.queuedDashBurst = true;
      if (e.code === 'KeyV') this.queuedWarp = true;
      if (e.code === 'Tab' || e.code === 'KeyL') this.queuedLockToggle = true;
    }
    this.keys.add(e.code);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    const slot = this.keyCodeToSlot(e.code);
    if (slot !== null && this.activeHeldSlot === slot) {
      this.queuedSkillRelease = slot;
      this.activeHeldSlot = null;
    }
  };

  private keyCodeToSlot(code: string): number | null {
    if (code === 'Digit1' || code === 'KeyF') return 0;
    if (code === 'Digit2') return 1;
    if (code === 'Digit3') return 2;
    if (code === 'Digit4') return 3;
    if (code === 'Digit5') return 4;
    if (code === 'Digit6') return 5;
    if (code === 'Digit7') return 6;
    return null;
  }

  private readonly handleWindowBlur = (): void => {
    this.keys.clear();
    this.isDraggingCamera = false;
    this.dragPointerId = null;
  };

  private readonly handleGamepadConnected = (e: GamepadEvent): void => {
    this.gamepadName = e.gamepad.id;
    this.activeDevice = 'gamepad';
  };

  private readonly handleGamepadDisconnected = (): void => {
    this.gamepadName = null;
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (this.paused) return;
    if (e.target !== this.targetElement && !(e.target instanceof HTMLCanvasElement)) return;
    if (e.button === 1) {
      e.preventDefault();
      this.queuedLockToggle = true;
      return;
    }
    this.isDraggingCamera = true;
    this.dragPointerId = e.pointerId;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (!this.isDraggingCamera || e.pointerId !== this.dragPointerId) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.pendingYawDelta -= dx * 0.0055;
    this.pendingPitchDelta += dy * 0.0045;
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (e.pointerId === this.dragPointerId) {
      this.isDraggingCamera = false;
      this.dragPointerId = null;
    }
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    if (this.paused) return;
    e.preventDefault();
    this.pendingZoomDelta += e.deltaY * 0.012;
  };

  private readonly handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };
}
