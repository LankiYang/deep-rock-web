// 输入：桌面键鼠指针锁 + 移动端全多点触控（虚拟摇杆 / 右屏滑屏瞄准 / 边射边瞄 / 虚拟战术按键）
export function detectTouchDevice() {
  if (typeof window === 'undefined') return false;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const hasTouch = 'ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
  return coarse || (hasTouch && window.innerWidth <= 1100);
}

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouse = { dx: 0, dy: 0, down: [false, false, false], pressed: [false, false, false], wheel: 0 };
    this.moveAxis = { x: 0, y: 0 }; // 移动端虚拟摇杆连续模拟量（x: 右+, y: 前+）
    this.locked = false;
    this.enabled = false; // 仅在游戏进行时接收
    this.fake = false; // 自测模式：不需要指针锁
    this.touchMode = detectTouchDevice();
    this.onLockChange = null;

    window.addEventListener('keydown', (e) => {
      if (this.enabled && (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Digit') || e.code === 'KeyF' || e.code === 'KeyT')) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.clearAll();
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled || this.touchMode) return;
      if (!this.locked && !this.fake) {
        this.requestLock();
        return;
      }
      if (e.button < 3) {
        this.mouse.down[e.button] = true;
        this.mouse.pressed[e.button] = true;
      }
      e.preventDefault();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button < 3) this.mouse.down[e.button] = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouse.dx += e.movementX || 0;
      this.mouse.dy += e.movementY || 0;
    });
    window.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      this.mouse.wheel += Math.sign(e.deltaY);
    }, { passive: true });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked && !this.touchMode) {
        this.mouse.down = [false, false, false];
        this.keys.clear();
      }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  }

  setTouchMode(on) {
    this.touchMode = !!on;
    if (this.touchMode && document.pointerLockElement) this.exitLock();
  }

  clearAll() {
    this.keys.clear();
    this.pressed.clear();
    this.mouse.down = [false, false, false];
    this.mouse.pressed = [false, false, false];
    this.moveAxis.x = 0;
    this.moveAxis.y = 0;
  }

  setVirtualKey(code, isDown) {
    if (!this.enabled && isDown) return;
    if (isDown) {
      if (!this.keys.has(code)) this.pressed.add(code);
      this.keys.add(code);
    } else {
      this.keys.delete(code);
    }
  }

  tapVirtualKey(code) {
    if (!this.enabled) return;
    this.pressed.add(code);
  }

  setVirtualMouse(btn, isDown) {
    if (btn < 0 || btn > 2) return;
    if (!this.enabled && isDown) return;
    if (isDown && !this.mouse.down[btn]) this.mouse.pressed[btn] = true;
    this.mouse.down[btn] = !!isDown;
  }

  addLookDelta(dx, dy) {
    if (!this.enabled) return;
    this.mouse.dx += dx;
    this.mouse.dy += dy;
  }

  requestLock() {
    if (this.fake || this.touchMode) return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {
      /* ignore */
    }
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  down(code) {
    return this.keys.has(code);
  }

  hit(code) {
    return this.pressed.has(code);
  }

  endFrame() {
    this.pressed.clear();
    this.mouse.dx = 0;
    this.mouse.dy = 0;
    this.mouse.wheel = 0;
    this.mouse.pressed[0] = this.mouse.pressed[1] = this.mouse.pressed[2] = false;
  }
}
