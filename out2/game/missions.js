// missions.js — the courier job board: deliver a package, fly the sky rings,
// land on the strip. Completing a job pays points and queues the next one;
// a sortie ends on crash, fuel exhaustion or 100% damage.
import * as THREE from 'three';
import { RUNWAY, RING_DEFS } from './world.js';
import { overRunway, altitudeAgl } from './flight.js';

export const POINTS_DELIVER = 500;
export const POINTS_RING = 200;
export const POINTS_LAND = 400;
export const POINTS_GREASED_BONUS = 150;

export function createMissions(scene, world) {
  // Drop-zone beacon: a glowing column over the town square.
  const beaconGeo = new THREE.CylinderGeometry(9, 9, 90, 20, 1, true);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0x7dffb0, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false,
  });
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.position.set(RUNWAY.x - 150, 55, RUNWAY.z + 55);
  scene.add(beacon);
  const beaconRingGeo = new THREE.RingGeometry(7, 10, 28);
  beaconRingGeo.rotateX(-Math.PI / 2);
  const beaconRing = new THREE.Mesh(beaconRingGeo, new THREE.MeshBasicMaterial({ color: 0x7dffb0, side: THREE.DoubleSide }));
  beaconRing.position.set(RUNWAY.x - 150, 8.2, RUNWAY.z + 55);
  scene.add(beaconRing);

  // Floating target arrow: a small chevron hovering ahead of the plane.
  const arrow = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.5, 5, 4), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
  cone.rotation.x = Math.PI / 2;
  arrow.add(cone);
  scene.add(arrow);

  const missions = {
    scene, world, beacon, beaconRing, arrow,
    score: 0, jobsDone: 0, sortie: 1,
    type: 'takeoff', // takeoff | deliver | rings | land | done
    ringIndex: 0, ringsHit: 0,
    message: 'Warm up the engine and take off.',
    sub: 'SHIFT throttles up — lift off above 90 km/h.',
    log: [],
    ended: false, endReason: '',
    dropReady: false,
  };
  setMission(missions, 'deliver');
  return missions;
}

export function missionTitle(missions) {
  if (missions.type === 'deliver') return 'JOB 1 · DELIVER PARCEL';
  if (missions.type === 'rings') return 'JOB 2 · RING RUN';
  if (missions.type === 'land') return 'JOB 3 · LAND ON THE STRIP';
  if (missions.type === 'takeoff') return 'TAKE OFF';
  return 'SORTIE COMPLETE';
}

export function setMission(missions, type) {
  missions.type = type;
  missions.ringIndex = 0;
  missions.ringsHit = 0;
  if (type === 'deliver') {
    missions.message = 'Carry the parcel to the green beacon over the town square.';
    missions.sub = 'Get low and slow over the beacon, then press SPACE to drop it.';
  } else if (type === 'rings') {
    missions.message = 'Thread all 5 orange sky rings in order. The next one glows bright.';
    missions.sub = 'Fly through the centre of each ring — no shortcuts.';
  } else if (type === 'land') {
    missions.message = 'Bring her home: land on the runway strip by the town.';
    missions.sub = 'Slow under 120 km/h, descend gently, flare at the threshold.';
  }
  for (const ring of missions.world.rings) ring.passed = false;
  missions.beacon.visible = type === 'deliver';
  missions.beaconRing.visible = type === 'deliver';
}

export function addLog(missions, text, kind) {
  missions.log.unshift({ text, kind: kind || '', at: Date.now() });
  if (missions.log.length > 5) missions.log.pop();
}

export function addScore(missions, points, text) {
  missions.score += points;
  missions.jobsDone += 1;
  addLog(missions, '+' + points + '  ' + text, 'good');
}

// The drop-zone target point.
export function dropZone() {
  return { x: RUNWAY.x - 150, z: RUNWAY.z + 55 };
}

// Distance from the plane to the current job target (for the HUD arrow).
export function targetPoint(missions) {
  if (missions.type === 'deliver') {
    const dz = dropZone();
    return { x: dz.x, y: 30, z: dz.z };
  }
  if (missions.type === 'rings') {
    const def = RING_DEFS[missions.ringIndex % RING_DEFS.length];
    return { x: def.x, y: def.y, z: def.z };
  }
  return { x: RUNWAY.x, y: RUNWAY.height + 5, z: RUNWAY.z };
}

function ringPassed(missions, flight, def) {
  // Passed when close to the ring plane and near its centre.
  const dx = flight.x - def.x;
  const dy = flight.y - def.y;
  const dz = flight.z - def.z;
  const dist = Math.hypot(dx, dy, dz);
  return dist < 14;
}

export function updateMissions(missions, flight, dt) {
  if (missions.ended) return;
  const t = missions.type;

  // Take-off detection: first time properly airborne with speed.
  if (t === 'takeoff' && flight.airborne && flight.speed > 26) {
    setMission(missions, 'deliver');
    addLog(missions, 'Airborne — parcel job is live.', 'good');
  }

  if (t === 'deliver') {
    const dz = dropZone();
    const d = Math.hypot(flight.x - dz.x, flight.z - dz.z);
    const agl = altitudeAgl(flight);
    missions.dropReady = d < 34 && agl < 55 && flight.speed < 46;
    if (missions.dropReady) {
      missions.sub = 'DROP READY — press SPACE now!';
    } else if (d < 120) {
      missions.sub = 'Over the beacon soon — slow down and descend below 55 m.';
    }
  }

  if (t === 'rings') {
    const def = RING_DEFS[missions.ringIndex % RING_DEFS.length];
    if (ringPassed(missions, flight, def)) {
      missions.world.rings[missions.ringIndex].passed = true;
      missions.ringsHit += 1;
      addScore(missions, POINTS_RING, 'Ring ' + (missions.ringIndex + 1) + ' threaded');
      missions.ringIndex += 1;
      if (missions.ringIndex >= RING_DEFS.length) {
        missions.message = 'Ring run complete — beautiful flying.';
        setMission(missions, 'land');
        addLog(missions, 'Ring run done. Bring her home.', 'good');
      } else {
        missions.message = 'Ring ' + (missions.ringIndex + 1) + ' of 5 — next one glows bright.';
      }
    }
  }

  if (t === 'land' && flight.landed) {
    addScore(missions, POINTS_LAND, 'Landed on the strip');
    if (flight.landingQuality === 'greased') {
      addScore(missions, POINTS_GREASED_BONUS, 'Greased landing bonus');
    }
    // Refuel and patch up for the next sortie, then queue a fresh job board.
    flight.fuel = Math.min(100, flight.fuel + 45);
    flight.damage = Math.max(0, flight.damage - 30);
    flight.landed = false;
    missions.sortie += 1;
    missions.message = 'Sortie ' + missions.sortie + ' — parcel waiting on the strip.';
    setMission(missions, 'deliver');
    addLog(missions, 'Refuelled +45, patched up. Next parcel is ready.', 'good');
  }

  // Sortie end conditions.
  if (flight.crashed) {
    missions.ended = true;
    missions.endReason = 'Sortie over — ' + flight.crashReason + '.';
    addLog(missions, missions.endReason, 'bad');
  } else if (flight.fuel <= 0 && !flight.airborne) {
    missions.ended = true;
    missions.endReason = 'Out of fuel on the ground. Sortie over.';
    addLog(missions, missions.endReason, 'bad');
  } else if (flight.damage >= 100) {
    missions.ended = true;
    missions.endReason = 'Airframe gave out. Sortie over.';
    addLog(missions, missions.endReason, 'bad');
  }
}

// SPACE drops the parcel when the drop is ready.
export function tryDropParcel(missions, flight) {
  if (missions.type !== 'deliver') return false;
  if (!missions.dropReady) {
    addLog(missions, 'Not over the beacon yet — get low and slow first.');
    return false;
  }
  addScore(missions, POINTS_DELIVER, 'Parcel delivered to the town');
  missions.message = 'Parcel delivered — the town cheers.';
  setMission(missions, 'rings');
  return true;
}

// Point the floating arrow at the current job target.
export function updateTargetArrow(missions, flight, dt) {
  const target = targetPoint(missions);
  const ax = target.x - flight.x;
  const ay = target.y - flight.y;
  const az = target.z - flight.z;
  const dist = Math.hypot(ax, ay, az) || 1;
  // Hover the arrow 32 m ahead of the plane, toward the target.
  const ahead = 32;
  missions.arrow.position.set(
    flight.x + (ax / dist) * ahead,
    flight.y + (ay / dist) * ahead + 2,
    flight.z + (az / dist) * ahead,
  );
  missions.arrow.lookAt(target.x, target.y, target.z);
  const pulse = 1 + 0.15 * Math.sin(Date.now() * 0.006);
  missions.arrow.scale.setScalar(pulse);
  missions.arrow.visible = !missions.ended && missions.type !== 'takeoff';
  // Beacon pulse.
  missions.beacon.material.opacity = 0.28 + 0.14 * Math.sin(Date.now() * 0.004);
  void dt;
  void overRunway;
}
