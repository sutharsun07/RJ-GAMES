// Unified input handler: Keyboard + Gamepad API (Xbox/PS) + Mobile Touch virtual controls.
// Matches gallmerci/rocket-arena bindings with browser-safe extras (Shift=Boost, C=Powerslide,
// E/Alt=AirRoll, W/S=Throttle+Pitch, Arrows=Pitch, Space=Jump/Dodge, Q=BallCam, R=Reset).

export function createInputController(callbacks = {}) {
  const keys = new Set();
  let jumpPressedPending = false;
  let prevGamepadJump = false;
  let prevGamepadBallCam = false;
  let activePadControls = {
    throttle: 0,
    steer: 0,
    airPitch: 0,
    boost: false,
    jump: false,
    powerslide: false,
    airRoll: false,
  };

  // Touch state (strictly button-based on phones/tablets; laptops use keyboard/gamepad)
  const isTouch = 'ontouchstart' in window
    || navigator.maxTouchPoints > 0
    || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const touch = {
    up: false,
    down: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    powerslide: false,
  };

  const onKeyDown = (e) => {
    // Don't hijack typing inside name input!
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

    const code = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'AltLeft', 'AltRight'].includes(code)) {
      e.preventDefault();
    }

    if (!keys.has(code)) {
      if (code === 'Space') jumpPressedPending = true;
      if (code === 'KeyQ' || code === 'KeyY') callbacks.onToggleBallCam?.();
      if (code === 'KeyR') callbacks.onReset?.();
      if (code === 'Escape') callbacks.onEscape?.();
      if (code === 'KeyM') callbacks.onToggleMute?.();
      if (code === 'KeyH') callbacks.onToggleControls?.();
    }
    keys.add(code);
    if (code === 'Tab') callbacks.onScoreboard?.(true);
    callbacks.onFirstInteraction?.();
  };

  const onKeyUp = (e) => {
    keys.delete(e.code);
    if (e.code === 'Tab') callbacks.onScoreboard?.(false);
  };

  const onBlur = () => {
    keys.clear();
    callbacks.onScoreboard?.(false);
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  function pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[0];
    if (!gp) return false;

    const dz = (v) => (Math.abs(v) < 0.14 ? 0 : v);
    const rt = gp.buttons[7]?.value || 0;
    const lt = gp.buttons[6]?.value || 0;
    activePadControls.throttle = rt - lt;
    activePadControls.steer = dz(gp.axes[0] || 0);
    activePadControls.airPitch = -dz(gp.axes[1] || 0); // Push stick forward (negative Y) -> nose down (+1)
    activePadControls.boost = !!(gp.buttons[1]?.pressed); // B / Circle
    activePadControls.powerslide = !!(gp.buttons[2]?.pressed); // X / Square
    activePadControls.airRoll = !!(gp.buttons[4]?.pressed); // LB / L1
    const jumpNow = !!(gp.buttons[0]?.pressed); // A / Cross
    if (jumpNow && !prevGamepadJump) jumpPressedPending = true;
    prevGamepadJump = jumpNow;
    activePadControls.jump = jumpNow;

    const camNow = !!(gp.buttons[3]?.pressed); // Y / Triangle
    if (camNow && !prevGamepadBallCam) callbacks.onToggleBallCam?.();
    prevGamepadBallCam = camNow;

    return true;
  }

  function setupTouchControls() {
    const container = document.getElementById('touch-controls');
    if (!container) return;
    container.classList.add('hidden');
    if (!isTouch) return;

    const bindBtn = (id, onDown, onUp) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('touchstart', (e) => {
        e.preventDefault();
        callbacks.onFirstInteraction?.();
        el.classList.add('active');
        onDown();
      }, { passive: false });
      const release = (e) => {
        e.preventDefault();
        el.classList.remove('active');
        onUp();
      };
      el.addEventListener('touchend', release);
      el.addEventListener('touchcancel', release);
    };

    bindBtn('t-up', () => { touch.up = true; }, () => { touch.up = false; });
    bindBtn('t-down', () => { touch.down = true; }, () => { touch.down = false; });
    bindBtn('t-left', () => { touch.left = true; }, () => { touch.left = false; });
    bindBtn('t-right', () => { touch.right = true; }, () => { touch.right = false; });
    bindBtn('t-jump', () => { touch.jump = true; jumpPressedPending = true; }, () => { touch.jump = false; });
    bindBtn('t-boost', () => { touch.boost = true; }, () => { touch.boost = false; });
    bindBtn('t-drift', () => { touch.powerslide = true; }, () => { touch.powerslide = false; });
    bindBtn('t-cam', () => { callbacks.onToggleBallCam?.(); }, () => { });
  }

  setupTouchControls();

  return {
    isTouch,
    setVisible(show) {
      const container = document.getElementById('touch-controls');
      if (!container) return;
      container.classList.toggle('hidden', !(isTouch && show));
    },
    readInput() {
      const hasPad = pollGamepad();

      const w = keys.has('KeyW');
      const s = keys.has('KeyS');
      const a = keys.has('KeyA');
      const d = keys.has('KeyD');
      const up = keys.has('ArrowUp');
      const down = keys.has('ArrowDown');
      const left = keys.has('ArrowLeft');
      const right = keys.has('ArrowRight');

      let throttle = (w || up ? 1 : 0) - (s || down ? 1 : 0);
      let steer = (d || right ? 1 : 0) - (a || left ? 1 : 0);
      let airPitch = (up ? 1 : 0) - (down ? 1 : 0);
      if (airPitch === 0 && throttle !== 0) airPitch = throttle; // Natural W/S pitching in air too!

      let boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyJ');
      let jump = keys.has('Space');
      let powerslide = keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight');
      let airRoll = keys.has('KeyE') || keys.has('AltLeft') || keys.has('AltRight');

      // Merge mobile button controls cleanly (airPitch matches ▲/▼ before Boost overrides throttle)
      const tThrottle = (touch.up ? 1 : 0) - (touch.down ? 1 : 0);
      const tSteer = (touch.right ? 1 : 0) - (touch.left ? 1 : 0);
      if (tThrottle !== 0) {
        throttle = tThrottle;
        airPitch = tThrottle;
      }
      if (tSteer !== 0) steer = tSteer;
      if (touch.boost) { boost = true; throttle = Math.max(throttle, 1); }
      if (touch.jump) jump = true;
      if (touch.powerslide) powerslide = true;

      // Merge gamepad if active
      if (hasPad) {
        if (Math.abs(activePadControls.throttle) > 0.05) throttle = activePadControls.throttle;
        if (Math.abs(activePadControls.steer) > 0.05) steer = activePadControls.steer;
        if (Math.abs(activePadControls.airPitch) > 0.05) airPitch = activePadControls.airPitch;
        boost = boost || activePadControls.boost;
        jump = jump || activePadControls.jump;
        powerslide = powerslide || activePadControls.powerslide;
        airRoll = airRoll || activePadControls.airRoll;
      }

      const jumpPressed = jumpPressedPending;
      jumpPressedPending = false;

      return { throttle, steer, airPitch, boost, jump, jumpPressed, powerslide, airRoll };
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    },
  };
}
