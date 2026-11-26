// render.js — Three.js scene setup, the courier plane, chase + cockpit cameras,
// the render loop, and the ?shot= presets used to stage screenshots.
import * as THREE from 'three';
import { buildWorld, updateWorld, terrainHeight, RUNWAY } from './world.js';
import {
  createFlight, resetFlight, updateFlight, headingDegrees, altitudeAgl,
} from './flight.js';
import { createInput, readControls, wasPressed, endFrame } from './input.js';
import { createHud, updateHud, showOverlay } from './hud.js';
import {
  createMissions, updateMissions, tryDropParcel, updateTargetArrow, setMission,
} from './missions.js';
import {
  createAudio, startAudio, updateEngineSound, playRingChime,
  playDeliverChime, playThud, playWarningBeep, stopEngineSound,
} from './audio.js';

// Build the courier plane from primitives: orange high-wing bush plane with
// white wings, a spinning prop and a little parcel pod under the fuselage.
// The model faces -z (Three.js forward): nose at -z, tail at +z.
export function buildPlane() {
  const plane = new THREE.Group();
  const orange = new THREE.MeshStandardMaterial({ color: 0xe86a1e, roughness: 0.55, metalness: 0.15 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f2ea, roughness: 0.6, metalness: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2e3138, roughness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fd4ff, roughness: 0.15, metalness: 0.4 });

  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.7, 7.2, 12), orange);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.castShadow = true;
  plane.add(fuselage);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.15, 1.6, 12), orange);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -4.3;
  plane.add(nose);

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.05, 14, 10), glass);
  canopy.scale.set(0.92, 0.75, 1.5);
  canopy.position.set(0, 0.75, -1.4);
  plane.add(canopy);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.28, 2.4), white);
  wing.position.set(0, 0.85, -0.6);
  wing.castShadow = true;
  plane.add(wing);
  const wingTipL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 2.4), orange);
  wingTipL.position.set(-6.8, 0.85, -0.6);
  plane.add(wingTipL);
  const wingTipR = wingTipL.clone();
  wingTipR.position.x = 6.8;
  plane.add(wingTipR);

  const tailWing = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.22, 1.5), white);
  tailWing.position.set(0, 0.45, 3.3);
  plane.add(tailWing);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.2, 1.8), orange);
  fin.position.set(0, 1.15, 3.3);
  plane.add(fin);

  const prop = new THREE.Group();
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 10), dark);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.z = -0.45;
  prop.add(spinner);
  const bladeGeo = new THREE.BoxGeometry(0.34, 4.6, 0.12);
  const blade1 = new THREE.Mesh(bladeGeo, dark);
  prop.add(blade1);
  const blade2 = new THREE.Mesh(bladeGeo, dark);
  blade2.rotation.z = Math.PI / 2;
  prop.add(blade2);
  prop.position.z = -5.3;
  plane.add(prop);

  // Parcel pod slung under the fuselage.
  const pod = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 2.2),
    new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.8 }));
  pod.position.set(0, -1.15, -0.4);
  plane.add(pod);

  // Landing gear: two wheels + struts.
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.4, 6), dark);
    strut.position.set(side * 1.1, -1.2, -0.9);
    strut.rotation.z = side * 0.35;
    plane.add(strut);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.35, 12), dark);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 1.35, -1.85, -0.9);
    plane.add(wheel);
  }
  return { group: plane, prop };
}

// Smoke puffs for the damage shot and hard-hit feedback.
function buildDamageSmoke(scene) {
  const puffs = [];
  const mat = new THREE.MeshBasicMaterial({ color: 0x666666, transparent: true, opacity: 0.7 });
  for (let i = 0; i < 6; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), mat.clone());
    puff.visible = false;
    scene.add(puff);
    puffs.push(puff);
  }
  return puffs;
}

export function startGame(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 6000);
  const world = buildWorld(scene);
  const flight = createFlight();
  const missions = createMissions(scene, world);
  const input = createInput(canvas);
  const hud = createHud();
  const audio = createAudio();
  const plane = buildPlane();
  scene.add(plane.group);
  const smoke = buildDamageSmoke(scene);

  let cameraMode = 'chase'; // chase | cockpit
  let started = false;
  let lastScore = 0;
  let lastDamage = 0;
  let lastRings = 0;
  let warnBeepAt = 0;
  let shotMode = null;

  const params = new URLSearchParams(window.location.search);
  shotMode = params.get('shot');
  if (shotMode) applyShotPreset(shotMode);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  hud.startBtn.addEventListener('click', () => {
    startAudio(audio);
    started = true;
    showOverlay(hud, 'hide');
    if (missions.type === 'takeoff') setMission(missions, 'deliver');
  });

  function applyShotPreset(shot) {
    // Stage the game for a screenshot: real game state, camera and mission
    // placed so the shot reads at a glance. Heights are terrain-aware: the
    // island interior rises 60-150 m, so every altitude is ground + clearance.
    // The camera is snapped to its chase position at once (no lerp lag).
    started = true;
    showOverlay(hud, 'hide');
    const clear = (x, z, above) => terrainHeight(x, z) + above;
    if (shot === 'cover') {
      cameraMode = 'chase';
      // Over the sea east of the island, flying at the island: ring 5 ahead,
      // volcano and town beyond it, sea below.
      flight.x = 430; flight.z = 60;
      flight.y = clear(430, 60, 105);
      flight.heading = -1.71; flight.pitch = -0.02; flight.roll = -0.12;
      flight.speed = 58; flight.throttle = 0.72; flight.fuel = 78;
      setMission(missions, 'rings');
    } else if (shot === 'cockpit') {
      cameraMode = 'cockpit';
      // Over the beach south of town, heading up the coast: town and runway
      // ahead, volcano on the left, sea on the right.
      flight.x = 120; flight.z = 330;
      flight.y = clear(120, 330, 95);
      flight.heading = 2.75; flight.pitch = -0.03; flight.roll = 0.06;
      flight.speed = 64; flight.throttle = 0.8; flight.fuel = 64;
      setMission(missions, 'deliver');
    } else if (shot === 'landing') {
      cameraMode = 'chase';
      // On final approach, 120 m out, lined up with the strip.
      const dirX = Math.sin(RUNWAY.heading);
      const dirZ = Math.cos(RUNWAY.heading);
      flight.x = RUNWAY.x - dirX * 120;
      flight.z = RUNWAY.z - dirZ * 120;
      flight.y = RUNWAY.height + 30;
      flight.heading = RUNWAY.heading; flight.pitch = -0.05; flight.roll = 0.02;
      flight.speed = 30; flight.throttle = 0.3; flight.fuel = 52;
      setMission(missions, 'land');
    } else if (shot === 'damage') {
      cameraMode = 'chase';
      // Low over the volcano's flank, heavy damage, smoke trailing, low fuel.
      flight.x = -60; flight.z = -120;
      flight.y = clear(-60, -120, 55);
      flight.heading = 2.4; flight.pitch = -0.1; flight.roll = 0.3;
      flight.speed = 47; flight.throttle = 0.55; flight.fuel = 18; flight.damage = 82;
      setMission(missions, 'rings');
    }
    snapCamera();
  }

  function snapCamera() {
    const forward = new THREE.Vector3(Math.sin(flight.heading), 0, Math.cos(flight.heading));
    if (cameraMode === 'cockpit') {
      camera.position.set(
        flight.x + forward.x * 0.8,
        flight.y + 2.0,
        flight.z + forward.z * 0.8,
      );
    } else {
      const back = 15 + flight.speed * 0.06;
      const up = 5.2 + flight.speed * 0.02;
      camera.position.set(
        flight.x - forward.x * back,
        flight.y + up,
        flight.z - forward.z * back,
      );
    }
    camera.lookAt(flight.x + forward.x * 18, flight.y + 1, flight.z + forward.z * 18);
  }

  function restartSortie() {
    resetFlight(flight);
    missions.score = 0;
    missions.jobsDone = 0;
    missions.sortie = 1;
    missions.ended = false;
    missions.endReason = '';
    missions.log.length = 0;
    setMission(missions, 'deliver');
    lastScore = 0;
    lastDamage = 0;
    lastRings = 0;
    showOverlay(hud, 'hide');
    started = true;
  }

  function placePlane() {
    plane.group.position.set(flight.x, flight.y, flight.z);
    // Three.js: -z is forward, so yaw = heading + PI and pitch/roll sign-flip.
    plane.group.rotation.order = 'YXZ';
    plane.group.rotation.y = flight.heading + Math.PI;
    plane.group.rotation.x = flight.pitch;
    plane.group.rotation.z = -flight.roll;
    plane.prop.rotation.z += 0.35 + flight.throttle * 0.9;
  }

  function placeCamera(dt) {
    // The prop reads as giant black slabs from the cockpit camera, so it is
    // hidden in cockpit mode (it still spins in chase view).
    plane.prop.visible = cameraMode !== 'cockpit';
    const forward = new THREE.Vector3(Math.sin(flight.heading), 0, Math.cos(flight.heading));
    if (cameraMode === 'cockpit') {
      // Just above the canopy, looking forward over the nose and the prop:
      // the wing roots and nose stay in frame, so it reads as a cockpit view.
      const eye = new THREE.Vector3(
        flight.x + forward.x * 0.8,
        flight.y + 2.0,
        flight.z + forward.z * 0.8,
      );
      camera.position.copy(eye);
      const look = new THREE.Vector3(
        flight.x + forward.x * 70,
        flight.y + Math.sin(flight.pitch) * 35 - 1,
        flight.z + forward.z * 70,
      );
      camera.lookAt(look);
      camera.rotateZ(-flight.roll * 0.9);
    } else {
      const back = 15 + flight.speed * 0.06;
      const up = 5.2 + flight.speed * 0.02;
      const target = new THREE.Vector3(
        flight.x - forward.x * back,
        flight.y + up,
        flight.z - forward.z * back,
      );
      camera.position.lerp(target, Math.min(1, dt * 5));
      camera.lookAt(flight.x + forward.x * 18, flight.y + 1, flight.z + forward.z * 18);
    }
    void dt;
  }

  function updateSmoke(dt) {
    const show = flight.damage > 45 && !flight.crashed;
    for (let i = 0; i < smoke.length; i++) {
      const puff = smoke[i];
      if (!show) {
        puff.visible = false;
        continue;
      }
      puff.visible = true;
      const t = performance.now() / 1000 + i * 0.9;
      // Trail low and behind the tail, clear of the fuselage in chase view.
      const back = 5 + i * 2.4;
      puff.position.set(
        flight.x - Math.sin(flight.heading) * back + Math.sin(t * 2 + i) * 0.8,
        flight.y - 1.6 - i * 0.5 + Math.sin(t * 1.4 + i * 2) * 0.5,
        flight.z - Math.cos(flight.heading) * back + Math.cos(t * 1.7 + i) * 0.8,
      );
      const s = 0.8 + 0.3 * Math.sin(t * 3 + i);
      puff.scale.setScalar(s);
      puff.material.opacity = 0.5;
    }
    void dt;
  }

  let last = performance.now();
  let frames = 0;
  let lastDt = 0;
  let firstDt = null;
  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = (now - last) / 1000;
    const dt = Math.min(0.05, Math.max(0, rawDt));
    if (firstDt === null) firstDt = rawDt;
    lastDt = dt;
    last = now;
    frames += 1;

    if (started && !missions.ended) {
      const controls = readControls(input);
      input.decaySteer(dt);
      updateFlight(flight, controls, dt);
      updateMissions(missions, flight, dt);
      updateTargetArrow(missions, flight, dt);
      if (wasPressed(input, 'Space')) {
        if (tryDropParcel(missions, flight)) playDeliverChime(audio);
      }
      if (wasPressed(input, 'KeyC')) cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
      if (wasPressed(input, 'KeyR')) restartSortie();
      if (missions.score > lastScore) {
        if (missions.ringsHit > lastRings) playRingChime(audio);
        lastScore = missions.score;
        lastRings = missions.ringsHit;
      }
      if (flight.damage > lastDamage + 8) {
        playThud(audio);
        lastDamage = flight.damage;
      }
      if ((flight.fuel < 20 || flight.damage > 60) && now - warnBeepAt > 1400) {
        playWarningBeep(audio);
        warnBeepAt = now;
      }
      updateEngineSound(audio, flight.throttle, flight.speed);
    }

    if (missions.ended && started) {
      stopEngineSound(audio);
      showOverlay(hud, 'over', 'SORTIE OVER', missions.endReason
        + ' Score ' + missions.score + ' · ' + missions.jobsDone + ' jobs done. Press R or FLY AGAIN.');
      started = false;
      if (wasPressed(input, 'KeyR')) restartSortie();
    }

    updateWorld(world, dt, now / 1000);
    placePlane();
    placeCamera(dt);
    updateSmoke(dt);
    updateHud(hud, flight, missions, started, now);
    renderer.render(scene, camera);
    endFrame(input);
    void frames;
  }
  requestAnimationFrame(frame);

  // Test hooks: the play-test driver reads these (no network, local only).
  window.__game = {
    flight,
    missions,
    cameraMode: () => cameraMode,
    started: () => started,
    setStarted: (v) => { started = v; },
    restart: restartSortie,
    frames: () => frames,
    lastDt: () => lastDt,
    firstDt: () => firstDt,
    groundAt: (x, z) => terrainHeight(x, z),
    version: 'ashwind-courier-1',
  };
  return { flight, missions, world };
}
