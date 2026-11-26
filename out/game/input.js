// input.js — keyboard + mouse handling. Keys are tracked as a live set;
// mouse steering works by dragging on the canvas (no pointer lock needed).
export function createInput(canvas) {
  const input = {
    keys: new Set(),
    pressed: new Set(),
    mouseDown: false,
    steerX: 0,
    steerY: 0,
    lastX: 0,
    lastY: 0,
  };

  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    input.keys.add(event.code);
    input.pressed.add(event.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    input.keys.delete(event.code);
  });
  window.addEventListener('blur', () => {
    input.keys.clear();
    input.mouseDown = false;
    input.steerX = 0;
    input.steerY = 0;
  });

  canvas.addEventListener('mousedown', (event) => {
    input.mouseDown = true;
    input.lastX = event.clientX;
    input.lastY = event.clientY;
  });
  window.addEventListener('mouseup', () => {
    input.mouseDown = false;
    input.steerX = 0;
    input.steerY = 0;
  });
  window.addEventListener('mousemove', (event) => {
    if (!input.mouseDown) return;
    const dx = event.clientX - input.lastX;
    const dy = event.clientY - input.lastY;
    input.lastX = event.clientX;
    input.lastY = event.clientY;
    // Drag steers: horizontal drag rolls, vertical drag pitches.
    input.steerX = Math.max(-1, Math.min(1, input.steerX + dx * 0.012));
    input.steerY = Math.max(-1, Math.min(1, input.steerY + dy * 0.012));
  });
  // Mouse steer eases back to neutral when the drag ends.
  input.decaySteer = function decaySteer(dt) {
    if (input.mouseDown) return;
    input.steerX *= Math.max(0, 1 - dt * 3);
    input.steerY *= Math.max(0, 1 - dt * 3);
  };

  return input;
}

export function isDown(input, code) {
  return input.keys.has(code);
}

// True once for the frame the key went down; call once per frame per key.
export function wasPressed(input, code) {
  return input.pressed.has(code);
}

export function endFrame(input) {
  input.pressed.clear();
}

// Collapse keys + mouse into the flight model's control vector.
export function readControls(input) {
  let pitch = 0;
  let roll = 0;
  if (isDown(input, 'KeyW') || isDown(input, 'ArrowUp')) pitch -= 1;
  if (isDown(input, 'KeyS') || isDown(input, 'ArrowDown')) pitch += 1;
  if (isDown(input, 'KeyA') || isDown(input, 'ArrowLeft')) roll -= 1;
  if (isDown(input, 'KeyD') || isDown(input, 'ArrowRight')) roll += 1;
  let throttleDelta = 0;
  if (isDown(input, 'ShiftLeft') || isDown(input, 'ShiftRight')) throttleDelta += 0.55;
  if (isDown(input, 'ControlLeft') || isDown(input, 'ControlRight')) throttleDelta -= 0.55;
  if (isDown(input, 'KeyR') && false) throttleDelta = 0; // R is handled by the game loop
  return {
    pitch,
    roll,
    throttleDelta,
    steerX: input.steerX,
    steerY: input.steerY,
  };
}
