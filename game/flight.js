// flight.js — arcade flight model: throttle, pitch/roll/yaw, lift and stall,
// fuel burn, damage, crash and landing detection. All speeds in m/s, angles in rad.
import { terrainHeight, RUNWAY } from './world.js';

export const MAX_SPEED = 92;
export const STALL_SPEED = 24;
export const CRUISE_CLIMB = 14;
export const FUEL_BURN_FULL = 0.32; // percent per second at full throttle
export const DAMAGE_CRASH_SPEED = 42;

export function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// Fresh flight state, parked on the runway threshold, engine idling.
export function createFlight() {
  return {
    x: RUNWAY.x - 95, y: RUNWAY.height + 2, z: RUNWAY.z + 8,
    heading: RUNWAY.heading, pitch: 0, roll: 0,
    speed: 0, throttle: 0,
    fuel: 100, damage: 0,
    verticalSpeed: 0, groundSpeed: 0,
    airborne: false, landed: false, crashed: false, ditched: false,
    crashReason: '', landingQuality: '',
    distanceFlown: 0, timeAirborne: 0,
  };
}

export function resetFlight(state) {
  const fresh = createFlight();
  Object.assign(state, fresh);
}

// Is the point over the runway strip (within the strip rectangle)?
export function overRunway(x, z) {
  const dx = x - RUNWAY.x;
  const dz = z - RUNWAY.z;
  const along = dx * Math.cos(RUNWAY.heading) - dz * Math.sin(RUNWAY.heading);
  const across = dx * Math.sin(RUNWAY.heading) + dz * Math.cos(RUNWAY.heading);
  return Math.abs(along) < RUNWAY.length / 2 && Math.abs(across) < RUNWAY.width / 2;
}

// Apply one physics step. `input` is { pitch, roll, throttleDelta, steerX, steerY }.
export function updateFlight(state, input, dt) {
  if (state.crashed || state.landed) return;

  // Throttle: 0..1, eased toward the target.
  state.throttle = clamp(state.throttle + input.throttleDelta * dt, 0, 1);

  // Roll from keys / mouse, eased; pitch likewise. Banking yaws the nose.
  const targetRoll = clamp(input.roll * 1.1 + input.steerX * 0.9, -1.2, 1.2);
  state.roll += (targetRoll - state.roll) * Math.min(1, dt * 4);
  const targetPitch = clamp(input.pitch * 0.55 + input.steerY * 0.5, -0.6, 0.6);
  state.pitch += (targetPitch - state.pitch) * Math.min(1, dt * 3.5);
  state.heading = wrapAngle(state.heading - Math.sin(state.roll) * dt * 1.15);

  // Speed chases throttle; drag grows with the square of speed.
  const targetSpeed = state.throttle * MAX_SPEED;
  const drag = 0.22 + 0.0009 * state.speed * state.speed;
  state.speed += (targetSpeed - state.speed) * Math.min(1, dt * (state.throttle > 0.05 ? 0.55 : drag));

  // Lift: climb from pitch while fast enough; stall sinks the nose.
  const stalled = state.speed < STALL_SPEED && state.y > terrainHeight(state.x, state.z) + 4;
  let climb = Math.sin(state.pitch) * state.speed;
  if (stalled) climb -= (STALL_SPEED - state.speed) * 0.9;
  climb = clamp(climb, -CRUISE_CLIMB * 1.4, CRUISE_CLIMB);
  state.verticalSpeed = climb;

  const prevY = state.y;
  state.x += Math.sin(state.heading) * Math.cos(state.pitch) * state.speed * dt;
  state.z += Math.cos(state.heading) * Math.cos(state.pitch) * state.speed * dt;
  state.y += climb * dt;
  state.groundSpeed = state.speed * Math.cos(state.pitch);
  state.distanceFlown += state.speed * dt;
  if (state.y > terrainHeight(state.x, state.z) + 3) state.timeAirborne += dt;

  // Fuel burns with throttle; a dead tank glides the plane down.
  state.fuel = Math.max(0, state.fuel - FUEL_BURN_FULL * (0.15 + state.throttle) * dt);
  if (state.fuel <= 0 && state.throttle > 0) state.throttle = 0;

  // Stay inside the playable bowl; the sea fog turns you back.
  const r = Math.hypot(state.x, state.z);
  if (r > 950) {
    const s = 950 / r;
    state.x *= s;
    state.z *= s;
    state.heading = wrapAngle(state.heading + Math.PI);
  }

  // Ground contact.
  const ground = terrainHeight(state.x, state.z);
  const clearance = state.y - ground;
  state.airborne = clearance > 3;
  if (clearance <= 0.6) {
    state.y = ground + 0.6;
    const impact = Math.abs(state.verticalSpeed) + state.speed * 0.12;
    if (overRunway(state.x, state.z) && state.speed < 34 && Math.abs(state.verticalSpeed) < 4.5) {
      // A landing: bleed speed on the strip, then stop.
      state.landed = true;
      state.landingQuality = Math.abs(state.verticalSpeed) < 1.8 && state.speed < 22 ? 'greased' : 'firm';
      state.speed *= Math.max(0, 1 - dt * 1.6);
      state.pitch = 0;
      state.roll = 0;
    } else if (impact > 6) {
      // Hard contact: damage scales with impact; fast hits end the sortie.
      const hit = Math.min(100, impact * 2.4);
      state.damage = Math.min(100, state.damage + hit);
      state.speed *= 0.35;
      state.pitch = 0;
      if (state.damage >= 100 || impact > DAMAGE_CRASH_SPEED) {
        state.crashed = true;
        state.crashReason = ground < 1.5 ? 'ditched in the sea' : 'crashed into terrain';
        state.ditched = ground < 1.5;
      }
    } else {
      // Gentle scrape on a hillside: bounce off with a little damage per second.
      state.damage = Math.min(100, state.damage + 6 * dt);
      state.y = ground + 2.5;
      state.verticalSpeed = 2;
      state.speed *= 0.92;
    }
  }

  // Damage over the limit ends the sortie even without a single big hit.
  if (state.damage >= 100 && !state.crashed) {
    state.crashed = true;
    state.crashReason = 'airframe gave out';
  }
  // Out of fuel over the sea or the volcano ends the sortie when you touch down hard.
  if (state.fuel <= 0 && !state.airborne && state.speed < 2 && !state.landed) {
    state.crashed = true;
    state.crashReason = 'ran out of fuel';
  }
  void prevY;
}

// Heading in degrees 0..360, 0 = north (+z in world space).
export function headingDegrees(state) {
  return ((state.heading * 180) / Math.PI + 360) % 360;
}

// Altitude above ground in metres.
export function altitudeAgl(state) {
  return Math.max(0, state.y - terrainHeight(state.x, state.z));
}
