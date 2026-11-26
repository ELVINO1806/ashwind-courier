// world.js — Ember Isle: volcano, sea, coastal town, runway strip, sky rings.
// One analytic height function drives both the rendered terrain mesh and the
// flight collision checks, so what you see is exactly what you can hit.
import * as THREE from 'three';

export const ISLAND_RADIUS = 560;
export const WORLD_SIZE = 1500;
export const RUNWAY = { x: 250, z: 165, length: 230, width: 26, heading: 0.35, height: 7 };

// Smoothstep helper for blending terrain features.
export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Deterministic pseudo-random from a seed, for town and tree placement.
export function seededRandom(seed) {
  let s = seed >>> 0;
  return function nextRandom() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Analytic terrain height in metres. Sea level is y = 0.
export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);
  // Island base: a broad dome falling into the sea.
  const dome = 46 * Math.max(0, 1 - r / (ISLAND_RADIUS * 1.05));
  const domeShape = dome * dome * 0.055 + dome * 0.35;
  // Rolling hills, gentle away from the volcano and the runway.
  const hills = 7 * Math.sin(x * 0.012 + 1.7) * Math.cos(z * 0.014 - 0.6)
    + 4 * Math.sin(x * 0.031 - z * 0.017 + 2.2);
  // Volcano cone at (-190, -230): steep, up to ~150 m, crater dip at the top.
  const dv = Math.hypot(x + 190, z + 230);
  const cone = 150 * Math.max(0, 1 - dv / 210);
  const crater = -26 * Math.max(0, 1 - dv / 55);
  // Flatten a pad for the coastal town and the runway strip.
  const dr = Math.hypot(x - RUNWAY.x, z - RUNWAY.z);
  const pad = smoothstep(190, 60, dr);
  let h = domeShape + hills * (1 - pad * 0.85) + cone + crater;
  h = h * (1 - pad) + RUNWAY.height * pad;
  // Beach: ease down to sea level at the island edge.
  const beach = smoothstep(ISLAND_RADIUS, ISLAND_RADIUS - 90, r);
  h = h * beach + 1.2 * (1 - beach) * Math.max(0, 1 - (r - ISLAND_RADIUS) / 120);
  return Math.max(h, -6);
}

function terrainColor(x, z, h) {
  const r = Math.hypot(x, z);
  const dv = Math.hypot(x + 190, z + 230);
  const sand = new THREE.Color(0xe8d29a);
  const grass = new THREE.Color(0x4d9a4a);
  const jungle = new THREE.Color(0x2e7d46);
  const rock = new THREE.Color(0x6b5a52);
  const lavaRock = new THREE.Color(0x3a2c28);
  const c = new THREE.Color();
  if (h < 3.5) c.copy(sand);
  else if (dv < 210) {
    const t = smoothstep(210, 60, dv);
    c.copy(rock).lerp(lavaRock, t);
    if (dv < 60) c.lerp(new THREE.Color(0x8a3a1e), 0.35 * (1 - dv / 60));
  } else {
    const t = smoothstep(4, 30, h);
    c.copy(grass).lerp(jungle, Math.min(1, t + 0.25 * Math.sin(x * 0.05) * Math.cos(z * 0.05)));
  }
  // Shore tint near the waterline.
  if (r > ISLAND_RADIUS - 40) c.lerp(sand, smoothstep(ISLAND_RADIUS - 40, ISLAND_RADIUS + 10, r) * 0.7);
  return c;
}

export function buildTerrain(scene) {
  const segments = 150;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
    const c = terrainColor(x, z, h);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

export function buildSea(scene) {
  const geo = new THREE.PlaneGeometry(5200, 5200, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1a7f9e, roughness: 0.25, metalness: 0.1,
    transparent: true, opacity: 0.94,
  });
  const sea = new THREE.Mesh(geo, mat);
  sea.position.y = 0;
  sea.receiveShadow = true;
  scene.add(sea);
  return sea;
}

export function buildVolcano(scene) {
  const group = new THREE.Group();
  // Glowing crater pool.
  const craterGeo = new THREE.CircleGeometry(34, 28);
  craterGeo.rotateX(-Math.PI / 2);
  const craterMat = new THREE.MeshBasicMaterial({ color: 0xff5a1a });
  const crater = new THREE.Mesh(craterGeo, craterMat);
  crater.position.set(-190, terrainHeight(-190, -230) + 2.5, -230);
  group.add(crater);
  // Lava glow ring on the cone.
  const ringGeo = new THREE.RingGeometry(40, 58, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xff7a26, transparent: true, opacity: 0.55, side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(-190, terrainHeight(-190, -230) + 1.2, -230);
  group.add(ring);
  // Smoke puffs drifting up from the crater (unlit so they read grey, not black).
  const smoke = [];
  const smokeMat = new THREE.MeshBasicMaterial({ color: 0x9aa0a6, transparent: true, opacity: 0.5 });
  for (let i = 0; i < 9; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(9 + (i % 4) * 4, 10, 8), smokeMat.clone());
    puff.position.set(-190 + (i % 3 - 1) * 14, 150 + i * 16, -230 + ((i * 7) % 3 - 1) * 12);
    puff.scale.y = 0.7;
    group.add(puff);
    smoke.push(puff);
  }
  scene.add(group);
  return { group, crater, ring, smoke };
}

export function buildTown(scene) {
  const group = new THREE.Group();
  const rand = seededRandom(20261126);
  const wallColors = [0xf2e8d5, 0xffffff, 0xf6d9a8, 0xdfeef5, 0xf2c9b0];
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xb5502e, roughness: 0.9 });
  const roofMat2 = new THREE.MeshStandardMaterial({ color: 0x4a6b8a, roughness: 0.9 });
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
  for (let i = 0; i < 46; i++) {
    const a = rand() * Math.PI * 2;
    const d = 40 + rand() * 130;
    const x = RUNWAY.x - 190 + Math.cos(a) * d;
    const z = RUNWAY.z + 60 + Math.sin(a) * d * 0.7;
    if (Math.hypot(x - RUNWAY.x, z - RUNWAY.z) < 60) continue;
    const w = 8 + rand() * 10;
    const h = 6 + rand() * 9;
    const dep = 8 + rand() * 8;
    const wallMat = new THREE.MeshStandardMaterial({ color: wallColors[i % wallColors.length], roughness: 0.9 });
    const house = new THREE.Mesh(new THREE.BoxGeometry(w, h, dep), wallMat);
    const gy = terrainHeight(x, z);
    house.position.set(x, gy + h / 2, z);
    house.rotation.y = rand() * Math.PI;
    house.castShadow = true;
    group.add(house);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, dep) * 0.72, 3.5 + rand() * 2, 4), i % 2 ? roofMat : roofMat2);
    roof.position.set(x, gy + h + 1.8, z);
    roof.rotation.y = house.rotation.y + Math.PI / 4;
    group.add(roof);
    // Lit windows: a warm strip on the town-facing side.
    const win = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.5, 1.6), winMat);
    win.position.set(x, gy + h * 0.55, z + dep / 2 + 0.06);
    win.rotation.y = house.rotation.y;
    group.add(win);
  }
  // A little lighthouse on the headland, south of town.
  const lhBase = new THREE.Mesh(
    new THREE.CylinderGeometry(5, 7, 26, 12),
    new THREE.MeshStandardMaterial({ color: 0xf5f0e6, roughness: 0.8 }),
  );
  lhBase.position.set(120, terrainHeight(120, 330) + 13, 330);
  group.add(lhBase);
  const lhTop = new THREE.Mesh(
    new THREE.CylinderGeometry(4, 4, 5, 12),
    new THREE.MeshBasicMaterial({ color: 0xffd27a }),
  );
  lhTop.position.set(120, terrainHeight(120, 330) + 28, 330);
  group.add(lhTop);
  scene.add(group);
  return group;
}

export function buildRunway(scene) {
  const group = new THREE.Group();
  const gy = RUNWAY.height;
  const stripMat = new THREE.MeshStandardMaterial({ color: 0x2e3138, roughness: 0.9 });
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(RUNWAY.length, RUNWAY.width), stripMat);
  strip.rotation.x = -Math.PI / 2;
  strip.rotation.z = RUNWAY.heading;
  strip.position.set(RUNWAY.x, gy + 0.3, RUNWAY.z);
  strip.receiveShadow = true;
  group.add(strip);
  // Centreline dashes.
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf5f5f5 });
  const dirX = Math.cos(RUNWAY.heading);
  const dirZ = -Math.sin(RUNWAY.heading);
  for (let d = -90; d <= 90; d += 24) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.6), dashMat);
    dash.rotation.x = -Math.PI / 2;
    dash.rotation.z = RUNWAY.heading;
    dash.position.set(RUNWAY.x + dirX * d, gy + 0.45, RUNWAY.z + dirZ * d);
    group.add(dash);
  }
  // Threshold bars at both ends.
  for (const end of [-1, 1]) {
    for (let o = -8; o <= 8; o += 5.5) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.2), dashMat);
      bar.rotation.x = -Math.PI / 2;
      bar.rotation.z = RUNWAY.heading;
      const cx = RUNWAY.x + dirX * end * 100 - dirZ * o;
      const cz = RUNWAY.z + dirZ * end * 100 + dirX * o;
      bar.position.set(cx, gy + 0.45, cz);
      group.add(bar);
    }
  }
  // Edge lights: small warm beacons along both sides.
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xffc861 });
  for (let d = -105; d <= 105; d += 21) {
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), lightMat);
      lamp.position.set(
        RUNWAY.x + dirX * d - dirZ * side * (RUNWAY.width / 2 + 2),
        gy + 1.2,
        RUNWAY.z + dirZ * d + dirX * side * (RUNWAY.width / 2 + 2),
      );
      group.add(lamp);
    }
  }
  scene.add(group);
  return group;
}

// The five sky rings of the ring-run mission, strung around the island.
export const RING_DEFS = [
  { x: 60, y: 95, z: -40, tilt: 0.5 },
  { x: -120, y: 120, z: -140, tilt: -0.4 },
  { x: -260, y: 150, z: 60, tilt: 0.9 },
  { x: 40, y: 110, z: 260, tilt: -0.9 },
  { x: 300, y: 90, z: -60, tilt: 0.2 },
];

export function buildRings(scene) {
  const group = new THREE.Group();
  const rings = [];
  for (let i = 0; i < RING_DEFS.length; i++) {
    const def = RING_DEFS[i];
    const geo = new THREE.TorusGeometry(14, 1.4, 12, 40);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff8c1a });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.set(def.x, def.y, def.z);
    ring.rotation.y = def.tilt;
    group.add(ring);
    // Inner glow disc so the ring reads from far away.
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(13, 32),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.14, side: THREE.DoubleSide }),
    );
    disc.position.copy(ring.position);
    disc.rotation.y = def.tilt;
    group.add(disc);
    rings.push({ mesh: ring, disc, x: def.x, y: def.y, z: def.z, passed: false, index: i });
  }
  scene.add(group);
  return rings;
}

export function buildClouds(scene) {
  const group = new THREE.Group();
  // Unlit white: a lit sphere's dark side reads as a black blob from below.
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 });
  const rand = seededRandom(777);
  const clouds = [];
  for (let i = 0; i < 16; i++) {
    const cloud = new THREE.Group();
    const puffs = 3 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p++) {
      const s = 14 + rand() * 18;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(s, 10, 8), mat);
      puff.position.set((p - puffs / 2) * 18 + rand() * 6, rand() * 5, rand() * 10 - 5);
      puff.scale.y = 0.45;
      cloud.add(puff);
    }
    cloud.position.set((rand() - 0.5) * 1400, 190 + rand() * 90, (rand() - 0.5) * 1400);
    group.add(cloud);
    clouds.push({ group: cloud, speed: 1.5 + rand() * 2 });
  }
  scene.add(group);
  return clouds;
}

export function buildPalmTrees(scene) {
  const group = new THREE.Group();
  const rand = seededRandom(4242);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f8f4e, roughness: 0.9 });
  for (let i = 0; i < 60; i++) {
    const a = rand() * Math.PI * 2;
    const r = ISLAND_RADIUS - 30 - rand() * 130;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.hypot(x - RUNWAY.x, z - RUNWAY.z) < 130) continue;
    if (Math.hypot(x + 190, z + 230) < 190) continue;
    const gy = terrainHeight(x, z);
    if (gy < 3) continue;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 7, 6), trunkMat);
    trunk.position.set(x, gy + 3.5, z);
    trunk.rotation.z = (rand() - 0.5) * 0.25;
    group.add(trunk);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(4.2, 4.5, 7), leafMat);
    crown.position.set(x + trunk.rotation.z * -3, gy + 8.5, z);
    group.add(crown);
  }
  scene.add(group);
  return group;
}

export function buildSkyAndLights(scene) {
  scene.background = new THREE.Color(0x87bfe8);
  scene.fog = new THREE.Fog(0xa8c8e0, 700, 2600);
  const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x3d7a4a, 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d0, 1.7);
  sun.position.set(400, 520, 200);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -700;
  sun.shadow.camera.right = 700;
  sun.shadow.camera.top = 700;
  sun.shadow.camera.bottom = -700;
  sun.shadow.camera.far = 1600;
  scene.add(sun);
  // Visible sun disc so the sky reads in screenshots.
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(46, 32),
    new THREE.MeshBasicMaterial({ color: 0xfff6c8, fog: false }),
  );
  sunDisc.position.set(1500, 700, -900);
  sunDisc.lookAt(0, 0, 0);
  scene.add(sunDisc);
  return { sun, sunDisc };
}

// Builds the whole island and returns every handle the game needs.
export function buildWorld(scene) {
  const terrain = buildTerrain(scene);
  const sea = buildSea(scene);
  const volcano = buildVolcano(scene);
  const town = buildTown(scene);
  const runway = buildRunway(scene);
  const rings = buildRings(scene);
  const clouds = buildClouds(scene);
  const palms = buildPalmTrees(scene);
  const sky = buildSkyAndLights(scene);
  return { terrain, sea, volcano, town, runway, rings, clouds, palms, sky };
}

// Per-frame ambient motion: drifting clouds, pulsing lava, rising smoke.
export function updateWorld(world, dt, t) {
  for (const cloud of world.clouds) {
    cloud.group.position.x += cloud.speed * dt;
    if (cloud.group.position.x > 900) cloud.group.position.x = -900;
  }
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
  world.volcano.crater.material.color.setHSL(0.03 + 0.02 * pulse, 1, 0.45 + 0.15 * pulse);
  world.volcano.ring.material.opacity = 0.35 + 0.3 * pulse;
  for (let i = 0; i < world.volcano.smoke.length; i++) {
    const puff = world.volcano.smoke[i];
    puff.position.y += dt * (4 + i * 0.4);
    if (puff.position.y > 320) puff.position.y = 155;
    puff.material.opacity = 0.55 - (puff.position.y - 150) / 340;
  }
  for (const ring of world.rings) {
    const s = ring.passed ? 0.25 : 1;
    ring.mesh.material.color.setHex(ring.passed ? 0x37d67a : 0xff8c1a);
    ring.mesh.scale.setScalar(s * (1 + 0.03 * Math.sin(t * 3 + ring.index)));
  }
}
