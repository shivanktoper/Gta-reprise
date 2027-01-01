/**
 * Centralized input manager for keyboard, mouse buttons (Mouse0/Mouse2),
 * mouse orbit (pointer lock optional or drag), and clean UI-focus gating.
 */
export class InputManager {
  constructor(domElement) {
    this.domElement = domElement;
    this.keys = new Set();
    this.justPressed = new Set();
    this._suppressedUntil = new Map();

    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
    this.isPointerLocked = false;
    this.isDragging = false;
    this.lastMouseX = 0;
    this.lastMouseY = 0;

    this.onPointerLockChange = null;
    this._enabled = true;

    this._bindEvents();
  }

  _isTextFocused() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  _isSuppressed(code) {
    const until = this._suppressedUntil.get(code);
    if (!until) return false;
    if (performance.now() < until) return true;
    this._suppressedUntil.delete(code);
    return false;
  }

  suppressKey(code, durationMs = 180) {
    this._suppressedUntil.set(code, performance.now() + durationMs);
    this.keys.delete(code);
    this.justPressed.delete(code);
  }

  _isUiElement(target) {
    if (!target || typeof target.closest !== 'function') return false;
    return Boolean(
      target.closest(
        'button, a, input, select, textarea, #emote-wheel-overlay, #vice-phone-shell, #ownership-modal-overlay, #mission-menu-overlay, #cinematic-choice-overlay, [data-mission-modal]'
      )
    );
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (this._isTextFocused()) return;
      const code = e.code;

      if (
        code === 'Tab' ||
        code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        e.preventDefault();
      }

      if (!e.repeat) {
        this.justPressed.add(code);
      }
      this.keys.add(code);
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onBlur = () => {
      this.keys.clear();
      this.justPressed.clear();
      this.isDragging = false;
    };

    this._onMouseDown = (e) => {
      if (!this._enabled || this._isTextFocused()) return;
      if (e.button !== 0 && e.button !== 2) return;
      const lockedToCanvas = document.pointerLockElement === this.domElement;
      if (!lockedToCanvas) {
        if (this._isUiElement(e.target)) return;
        if (e.target !== this.domElement && e.target !== document.body) return;
      }
      const mCode = e.button === 0 ? 'Mouse0' : 'Mouse2';
      this.keys.add(mCode);
      this.justPressed.add(mCode);
      this.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    };

    this._onMouseUp = (e) => {
      if (e.button === 0) this.keys.delete('Mouse0');
      else if (e.button === 2) this.keys.delete('Mouse2');
      this.isDragging = false;
    };

    this._onMouseMove = (e) => {
      if (!this._enabled) return;
      if (this.isPointerLocked) {
        this.mouseDeltaX += e.movementX || 0;
        this.mouseDeltaY += e.movementY || 0;
      } else if (this.isDragging) {
        this.mouseDeltaX += e.clientX - this.lastMouseX;
        this.mouseDeltaY += e.clientY - this.lastMouseY;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      }
    };

    this._onWheel = (e) => {
      if (e.target !== this.domElement) return;
      e.preventDefault();
      this.wheelDelta += Math.sign(e.deltaY);
    };

    this._onLockChange = () => {
      this.isPointerLocked = document.pointerLockElement === this.domElement;
      if (this.onPointerLockChange) this.onPointerLockChange(this.isPointerLocked);
    };

    this._onContextMenu = (e) => {
      if (e.target === this.domElement) e.preventDefault();
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    this.domElement.addEventListener('wheel', this._onWheel, { passive: false });
    document.addEventListener('pointerlockchange', this._onLockChange);
    this.domElement.addEventListener('contextmenu', this._onContextMenu);
  }

  requestPointerLock() {
    try {
      const el = this.domElement;
      if (
        !this.isPointerLocked &&
        el?.requestPointerLock &&
        el.isConnected &&
        typeof document !== 'undefined' &&
        document.contains(el)
      ) {
        Promise.resolve(el.requestPointerLock()).catch(() => {});
      }
    } catch {
      // Safe fallback to drag-orbit when pointer lock is unavailable
    }
  }

  isDown(code) {
    if (!this._enabled || this._isSuppressed(code)) return false;
    return this.keys.has(code);
  }

  consumePress(code) {
    if (!this._enabled || this._isSuppressed(code)) return false;
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    return false;
  }

  consumeMouseDelta() {
    const dx = this.mouseDeltaX;
    const dy = this.mouseDeltaY;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    return { dx, dy };
  }

  consumeWheelDelta() {
    const w = this.wheelDelta;
    this.wheelDelta = 0;
    return w;
  }

  getMoveAxes() {
    const forward = (this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0)
      - (this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0);
    const right = (this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0)
      - (this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0);
    return { forward, right };
  }

  clearJustPressed() {
    this.justPressed.clear();
  }

  setEnabled(enabled) {
    this._enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.justPressed.clear();
      this.isDragging = false;
    }
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    this.domElement.removeEventListener('wheel', this._onWheel);
    document.removeEventListener('pointerlockchange', this._onLockChange);
    this.domElement.removeEventListener('contextmenu', this._onContextMenu);
  }
}
