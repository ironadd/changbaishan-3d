import * as T from 'three';

const WEST = 739,
  EAST = 759,
  Z = -2206;
const RUN = 0.36,
  RISE = 0.17,
  STEPS = 290;
const HALF = 1.67,
  DEPTH = 4.2;

// Generated, tileable luminance maps. The per-instance tint varies by plank.
export function grainTexture(rand, stone = false) {
  const width = 512,
    height = 256;
  const bytes = new Uint8Array(width * height * 4);
  const bands = Float32Array.from({ length: height }, () => rand() - 0.5);
  const flecks = stone ? Float32Array.from({ length: 64 * 64 }, rand) : null;
  function mineral(u, v) {
    const i = Math.floor(u),
      j = Math.floor(v);
    const x = u - i,
      y = v - j;
    const at = (a, b) => flecks[(a & 63) + 64 * (b & 63)];
    return T.MathUtils.lerp(
      T.MathUtils.lerp(at(i, j), at(i + 1, j), x),
      T.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), x),
      y,
    );
  }
  for (let j = 0; j < height; j++) {
    const v = j / height;
    for (let i = 0; i < width; i++) {
      const u = i / width;
      const r = Math.hypot((u - 0.41) * 10, (v - 0.62) * 3);
      const y = j + 3.5 * Math.sin(u * 6.283) + 2 * Math.cos(u * 18.85) + 18 * Math.exp(-4 * r);
      const grain =
        bands[Math.floor(y + height) % height] * 57 +
        Math.sin(1.9 * y) * 11 +
        Math.sin(0.51 * y) * 9 +
        2.1 * Math.cos(0.21 * y + u * 12.566) -
        72 * Math.exp(-10 * r);
      const speckle = rand() - 0.5;
      const value = stone
        ? 186 +
          86 * speckle +
          43 * (mineral(u * 16, v * 16) - 0.5) +
          29 * (mineral(u * 64, v * 64) - 0.5) +
          8 * Math.cos(17 * u + 14 * v + 4 * mineral(u * 8, v * 8)) +
          (rand() < 0.09 ? -80 : 0)
        : 199 + grain + 32 * speckle - 28 * Math.pow(2 * v - 1, 18);
      const index = 4 * (i + j * width);
      bytes[index] = bytes[index + 1] = bytes[index + 2] = T.MathUtils.clamp(value, 0, 255);
      bytes[index + 3] = 255;
    }
  }
  const map = new T.DataTexture(bytes, width, height);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export function makeBatch(group, geometry, material, name) {
  const entries = [];
  const axis = new T.Vector3(1, 0, 0);
  function beam(a, b, width, depth, color, light = 1, roll = 0) {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b);
    const direction = end.clone().sub(start),
      len = direction.length();
    if (len < 1e-5) return;
    const q = new T.Quaternion().setFromUnitVectors(axis, direction.normalize());
    if (roll) q.multiply(new T.Quaternion().setFromAxisAngle(axis, roll));
    const m = new T.Matrix4().compose(start.lerp(end, 0.5), q, new T.Vector3(len, width, depth));
    entries.push([m, new T.Color(color).multiplyScalar(light)]);
  }
  function finish() {
    const mesh = new T.InstancedMesh(geometry, material, entries.length);
    entries.forEach(([m, c], i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c);
    });
    mesh.name = name;
    mesh.receiveShadow = mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  }
  return { beam, finish };
}

function timberwork(group, height, random, stairs, deck, obstacles) {
  const grain = grainTexture(random);
  const wood = makeBatch(
    group,
    new T.BoxGeometry(),
    new T.MeshStandardMaterial({
      map: grain,
      bumpMap: grain,
      bumpScale: 0.012,
      roughness: 0.88,
    }),
    '防腐木 · 踏板与梁柱',
  );
  const iron = new T.MeshStandardMaterial({ roughness: 0.63, metalness: 0.21 });
  const metal = makeBatch(group, new T.BoxGeometry(), iron, '栈道 · 柱箍与支架');
  const pins = makeBatch(
    group,
    new T.CylinderGeometry(0.5, 0.5, 1, 8).rotateZ(-Math.PI / 2),
    iron,
    '栈道 · 铆钉和栏杆',
  );
  const rusty = 0x54483c,
    dark = 0x453c36,
    pine = 0x976749;
  function plank(x, y, half, size, thickness) {
    const yy = y - thickness / 2;
    wood.beam(
      [x, yy, Z - half],
      [x, yy, Z + half],
      thickness,
      size - 0.008,
      0x9e8065,
      0.74 + 0.38 * random(),
    );
    for (const side of [-1, 1]) {
      for (const edge of [-1, 1]) {
        const dx = x + (size * 0.5 - 0.046) * edge,
          dz = Z + (half - 0.29) * side;
        pins.beam([dx, y - 0.002, dz], [dx, y + 0.003, dz], 0.02, 0.02, rusty);
      }
    }
  }
  const n = 100;
  for (let i = 0; i < n; i++) {
    const dx = (EAST - WEST) / n;
    plank(WEST + (i + 0.5) * dx, deck, DEPTH, dx, 0.095);
  }
  for (let i = 0; i < STEPS; i++) {
    const x = EAST + (i + 0.5) * RUN;
    for (const offset of [-0.25, 0.25]) plank(x + offset * RUN, stairs[i], HALF, RUN / 2, 0.182);
  }

  // Piles meet the DEM below the outermost planks. Bracing and joists remain
  // visible when orbiting the cliff face from outside the viewing platform.
  function pile(x, y, z) {
    const bottom = Math.min(y - 0.5, height(x, z) - 0.65);
    metal.beam([x, bottom, z], [x, y - 0.15, z], 0.186, 0.186, dark);
    metal.beam([x, bottom - 0.4, z], [x, bottom + 1, z], 0.36, 0.36, 0x827c70);
    return bottom;
  }
  for (let cross = -2; cross <= 2; cross++) {
    const z = Z + (cross * (DEPTH - 0.29)) / 2;
    wood.beam([WEST, deck - 0.218, z], [EAST, deck - 0.218, z], 0.29, 0.2, 0x604331);
    for (let x = WEST + 0.4; x < EAST; x += 3.2) {
      const bottom = pile(x, deck, z);
      if (bottom < deck - 2 && x + 3.2 < EAST) {
        metal.beam(
          [x, Math.max(bottom + 0.6, deck - 3), z],
          [x + 3.2, deck - 0.25, z],
          0.105,
          0.105,
          dark,
        );
        metal.beam(
          [x, deck - 0.25, z],
          [x + 3.2, Math.max(bottom + 0.6, deck - 3), z],
          0.105,
          0.105,
          dark,
        );
      }
    }
  }

  function rail(x0, z0, x1, z1, count, at, steps = false) {
    let prev;
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const x = T.MathUtils.lerp(x0, x1, t),
        z = T.MathUtils.lerp(z0, z1, t),
        y = at(t);
      wood.beam([x, y - 0.23, z], [x, y + 1.125, z], 0.141, 0.141, 0x79533d);
      metal.beam([x, y - 0.02, z], [x, y + 0.111, z], 0.155, 0.155, rusty);
      metal.beam([x, y + 1.125, z], [x, y + 1.148, z], 0.167, 0.167, 0x514337);
      if (steps && i % 2 === 0) pile(x, y, z);
      if (prev) {
        const [a, b, c] = prev;
        wood.beam([a, b + 1.042, c], [x, y + 1.042, z], 0.095, 0.14, pine);
        wood.beam([a, b + 0.216, c], [x, y + 0.216, z], 0.084, 0.086, 0x71503b);
        if (steps) wood.beam([a, b - 0.31, c], [x, y - 0.31, z], 0.38, 0.185, 0x543c2d);
        for (let j = 1; j < 10; j++) {
          const f = j / 10;
          const u = T.MathUtils.lerp(a, x, f),
            v = T.MathUtils.lerp(c, z, f),
            h = T.MathUtils.lerp(b, y, f);
          pins.beam([u, h + 0.254, v], [u, h + 1, v], 0.024, 0.024, 0x3d3730);
        }
        obstacles.push([
          Math.min(x, a) - 0.08,
          Math.min(z, c) - 0.08,
          Math.max(x, a) + 0.08,
          Math.max(z, c) + 0.08,
          Math.max(y, b) + 1.15,
        ]);
      }
      prev = [x, y, z];
    }
  }
  rail(WEST + 0.11, Z - DEPTH + 0.11, WEST + 0.11, Z + DEPTH - 0.11, 6, () => deck);
  for (const side of [-1, 1]) {
    const z = Z + side * (DEPTH - 0.11),
      inner = Z + side * (HALF - 0.11);
    rail(WEST + 0.11, z, EAST - 0.11, z, 14, () => deck);
    rail(EAST - 0.11, z, EAST - 0.11, inner, 2, () => deck);
    rail(
      EAST,
      inner,
      EAST + STEPS * RUN - 0.08,
      inner,
      73,
      (t) => stairs[Math.min(STEPS - 1, Math.floor(t * STEPS))],
      true,
    );
  }
  wood.finish();
  metal.finish();
  return pins.finish();
}

function stele(group, random, deck, obstacles) {
  const x = 748.22,
    z = Z + 3.48;
  const stone = new T.Group();
  stone.name = '天池 · 观景台题石';
  stone.position.set(x, deck, z);
  stone.rotation.y = Math.PI - 0.57;
  const profile = new T.Shape(
    [
      [-0.66, 0],
      [-0.63, 0.44],
      [-0.55, 1.17],
      [-0.4, 1.42],
      [-0.17, 1.5],
      [0.25, 1.56],
      [0.48, 1.41],
      [0.58, 1.16],
      [0.54, 0.68],
      [0.69, 0.36],
      [0.67, 0],
    ].map((p) => new T.Vector2(...p)),
  );
  const geometry = new T.ExtrudeGeometry(profile, {
    depth: 0.49,
    bevelSize: 0.065,
    bevelThickness: 0.08,
    bevelSegments: 2,
  }).translate(0, 0.11, -0.245);
  const stoneMap = grainTexture(random, true);
  const marker = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({
      color: 0xc6c5bf,
      map: stoneMap,
      bumpMap: stoneMap,
      bumpScale: 0.018,
      roughness: 0.95,
    }),
  );
  marker.receiveShadow = marker.castShadow = true;
  const footing = new T.Mesh(
    new T.BoxGeometry(1.64, 0.15, 0.84),
    new T.MeshStandardMaterial({ map: stoneMap, color: 0x464544 }),
  );
  footing.position.y = 0.075;
  stone.add(marker, footing);
  obstacles.push([x - 0.94, z - 0.82, x + 0.94, z + 0.82, deck + 1.8]);
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 768;
    const ctx = canvas.getContext('2d');
    const font = '"STKaiti","KaiTi","Kaiti SC","Noto Serif CJK SC",serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    function inscription(word, u, v, size) {
      ctx.font = 'bold ' + size + 'px ' + font;
      for (const [dy, ink] of [
        [4, '#ffc6a4'],
        [-3, '#501a12'],
        [0, '#a52a17'],
      ]) {
        ctx.fillStyle = ink;
        [...word].forEach((character, i) => ctx.fillText(character, u, v + i * size + dy));
      }
    }
    inscription('天池', 213, 221, 296);
    inscription('长白山', 429, 181, 64);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const relief = new T.Mesh(
      new T.PlaneGeometry(0.94, 1.41),
      new T.MeshStandardMaterial({ map, transparent: true, roughness: 0.97, depthWrite: false }),
    );
    relief.position.set(0, 0.875, 0.327);
    stone.add(relief);
  }
  group.add(stone);
}

// Apply a monotone envelope to the sampled hillside. Each tread clears the
// terrain across its full width. Every flight is followed by a level landing.
function stairProfile(height) {
  const y = [];
  let deck = 0;
  for (let x = WEST; x <= EAST; x += 0.25) {
    for (let z = -DEPTH; z <= DEPTH; z += 0.25) deck = Math.max(deck, height(x, Z + z) + 0.5);
  }
  for (let i = 0; i < STEPS; i++) {
    const x = EAST + (i + 0.5) * RUN;
    let highest = -Infinity;
    for (let dz = -HALF; dz <= HALF; dz += 0.25) {
      highest = Math.max(highest, height(x, Z + dz));
    }
    y[i] = Math.ceil((highest + 0.5) / RISE);
  }
  y[0] = Math.max(y[0], Math.ceil(deck / RISE));
  for (let i = STEPS - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1]);
  for (let i = 1; i < STEPS; i++) {
    y[i] = Math.max(y[i], y[i - 1] - (i % 19 < 4 ? 0 : 1));
  }
  return y.map((v) => v * RISE);
}

export function buildWalk(scene, height, random) {
  const stairs = stairProfile(height);
  const deck = stairs[0],
    obstacles = [];
  function walkwayHeight(x, z) {
    if (x >= WEST && x < EAST && Math.abs(z - Z) <= DEPTH) return deck;
    if (x < EAST || x >= EAST + STEPS * RUN || Math.abs(z - Z) > HALF) return null;
    return stairs[Math.floor((x - EAST) / RUN)];
  }
  const walk = [];
  for (let i = STEPS - 1; i >= 0; i--) walk.push([EAST + (i + 0.5) * RUN, stairs[i], Z]);
  for (let i = 1; i <= 30; i++) walk.push([EAST - (9.2 * i) / 30, deck, Z]);
  for (let i = 1; i <= 6; i++) walk.push([749.8, deck, Z + (1.7 * i) / 6]);
  const group = new T.Group();
  group.name = '北坡观景台与登山栈道';
  const hardware = timberwork(group, height, random, stairs, deck, obstacles);
  stele(group, random, deck, obstacles);
  scene.add(group);
  const centre = new T.Vector3(796, deck, Z);
  function updateWalk(camera) {
    const d2 = camera.position.distanceToSquared(centre);
    group.visible = d2 < 3300 ** 2;
    hardware.visible = d2 < 285 ** 2;
  }
  return { deck, walk, obstacles, walkwayHeight, updateWalk };
}
