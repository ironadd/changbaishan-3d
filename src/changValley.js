import * as T from 'three';
import { grainTexture, makeBatch } from './changWalk.js';
import { riverSection } from './changRiver.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// An interpretive path fitted to this DEM, not a surveyed trail centreline.
// It passes the spring terrace, crosses the Baihe and bends back on the
// western slope to distribute the climb over several flights of stairs.
const bends = [
  [-128, -3570],
  [-132, -3555],
  [-134, -3537],
  [-141, -3521],
  [-165, -3509],
  [-220, -3483],
  [-272, -3461],
  [-299, -3448],
  [-325, -3464],
  [-342, -3480],
  [-360, -3461],
  [-388, -3410],
  [-399, -3371],
  [-400, -3340],
  [-399, -3305],
  [-404, -3271],
  [-400, -3244],
  [-397, -3225],
  [-401, -3216],
];
const { smoothstep } = T.MathUtils;
const rise = 0.17;
const cell = 8;

function centreline(height, route = bends) {
  const forest = route !== bends;
  const path = new T.CatmullRomCurve3(route.map(([x, z]) => new T.Vector3(x, 0, z)));
  path.arcLengthDivisions = 2000;
  const length = path.getLength(),
    count = Math.ceil(length / 0.3);
  const stations = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count,
      d = length * t;
    const { x, z } = path.getPointAt(t),
      dir = path.getTangentAt(t);
    const w =
      1.53 +
      (forest ? 1.14 * (1 - smoothstep(Math.abs(d - 205), 3, 10)) : 0) +
      0.63 * smoothstep(d, 10, 20) * (1 - smoothstep(d, 50, 60)) +
      1.86 * smoothstep(d, length - 13, length - 6);
    let high = -Infinity;
    for (let k = -8; k <= 8; k++) {
      const off = ((w + 0.19) * k) / 8;
      high = Math.max(high, height(x + dir.z * off, z - dir.x * off));
    }
    const minimum = Math.ceil((high + 0.72) / rise);
    const steps = forest ? minimum : Math.max(minimum, stations[i - 1]?.steps ?? minimum);
    stations.push({ x, z, dx: dir.x, dz: dir.z, d, w, steps });
  }
  // The cross-river bridge and last viewpoint are level. Limit risers to
  // one per board and provide regular intermediate landings.
  for (let i = count - 1; i >= 0; i--) {
    const p = stations[i];
    const level = (!forest && p.d > 87 && p.d < 120) || p.d > length - 8 || i % 21 < 3;
    p.steps = Math.max(p.steps, stations[i + 1].steps - (level ? 0 : 1));
  }
  if (forest)
    for (let i = 1; i <= count; i++) {
      const level = stations[i - 1].d > length - 8 || (i - 1) % 21 < 3;
      stations[i].steps = Math.max(stations[i].steps, stations[i - 1].steps - (level ? 0 : 1));
    }
  for (const p of stations) p.y = p.steps * rise;
  return stations;
}

function spatialIndex(stations) {
  const index = new Map();
  const key = (x, z) => Math.floor(x / cell) * 4096 + Math.floor(z / cell);
  for (const p of stations) {
    const id = key(p.x, p.z);
    if (!index.has(id)) index.set(id, []);
    index.get(id).push(p);
  }
  return (x, z, buffer = 0) => {
    if (x < -425 || x > 235 || z < -6205 || z > -3195) return null;
    let dist = Infinity,
      floor = null;
    const id = key(x, z);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const candidates = index.get(id + 4096 * a + b);
        if (!candidates) continue;
        for (const p of candidates) {
          const u = x - p.x,
            v = z - p.z,
            d2 = u * u + v * v;
          if (d2 < dist && d2 <= (p.w + buffer) ** 2) {
            if (!buffer && Math.abs(p.dx * u + p.dz * v) > 0.23) continue;
            floor = p.y;
            dist = d2;
          }
        }
      }
    return floor;
  };
}

function edge(p, side, dy = 0, inside = 0.09) {
  const off = side * (p.w - inside);
  return [p.x + p.dz * off, p.y + dy, p.z - p.dx * off];
}

// Each tread is a trapezoid whose two ends follow the curve. This avoids
// gaps at the inside of bends and overlapping planks on the outside.
function treads(group, stations, material, random) {
  const pos = [],
    indices = [],
    uv = [],
    colors = [];
  function face(a, b, c, d, color) {
    const n = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    indices.push(n, n + 2, n + 1, n, n + 3, n + 2);
    const s = random(),
      t = random();
    uv.push(s, t, s + 1, t, s + 1, t + 1, s, t + 1);
    for (let i = 0; i < 4; i++) colors.push(color.r, color.g, color.b);
  }
  for (let i = 0; i < stations.length - 1; i++) {
    const p = stations[i],
      q = stations[i + 1],
      c = new T.Color(0x998373).multiplyScalar(0.75 + 0.37 * random());
    const a = edge(p, -1, 0, 0),
      b = edge(p, 1, 0, 0);
    const e = edge(q, -1, p.y - q.y, 0),
      f = edge(q, 1, p.y - q.y, 0);
    for (const v of [e, f]) {
      v[0] -= 0.006 * q.dx;
      v[2] -= 0.006 * q.dz;
    }
    face(a, b, f, e, c);
    c.multiplyScalar(0.47);
    const A = [a[0], a[1] - 0.19, a[2]],
      B = [b[0], b[1] - 0.19, b[2]];
    const E = [e[0], e[1] - 0.19, e[2]],
      F = [f[0], f[1] - 0.19, f[2]];
    face(A, B, b, a, c);
    face(e, f, F, E, c);
    face(a, e, E, A, c);
    face(b, B, F, f, c);
    face(A, E, F, B, c);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const boards = material.clone();
  boards.vertexColors = true;
  boards.side = T.DoubleSide;
  const mesh = new T.Mesh(geo, boards);
  mesh.name = group.name + ' · 木踏步';
  mesh.receiveShadow = mesh.castShadow = true;
  group.add(mesh);
}

function frame(group, stations, material, height, obstacles) {
  const { beam, finish } = makeBatch(group, new T.BoxGeometry(), material, '栈桥 · 交叉撑和临水护栏');
  const dark = 0x5b4737,
    brown = 0x80604b,
    rail = 0x927155;
  const last = stations.length - 1;
  function barrier(a, b) {
    const n = Math.ceil(Math.hypot(a[0] - b[0], a[2] - b[2]) / 0.9);
    for (let j = 0; j < n; j++) {
      const x = a[0] + ((b[0] - a[0]) * j) / n,
        z = a[2] + ((b[2] - a[2]) * j) / n;
      const u = x + (b[0] - a[0]) / n,
        v = z + (b[2] - a[2]) / n;
      obstacles.push([
        Math.min(x, u) - 0.07,
        Math.min(z, v) - 0.07,
        Math.max(x, u) + 0.07,
        Math.max(z, v) + 0.07,
        Math.max(a[1], b[1]) + 0.07,
      ]);
    }
  }
  function connect(p, q, s, t) {
    const a = edge(p, s, 1.045),
      b = edge(q, t, 1.045);
    beam(a, b, 0.108, 0.132, rail);
    beam(edge(p, s, 0.19), edge(q, t, 0.19), 0.09, 0.095, brown);
    beam(edge(p, s, 0.21), edge(q, t, 1.01), 0.077, 0.086, brown);
    beam(edge(p, s, 1.01), edge(q, t, 0.21), 0.077, 0.086, brown);
    barrier(a, b);
  }
  for (let i = 0; i <= last; i += 5) {
    const p = stations[i],
      q = stations[Math.min(i + 5, last)];
    for (const side of [-1, 1]) {
      const bottom = edge(p, side, -0.4),
        top = edge(p, side, 1.13);
      if (i % 10 === 0 && !(p.d > 91 && p.d < 116)) {
        bottom[1] = height(bottom[0], bottom[2]) - 1;
        beam(bottom, edge(p, side, -0.25), 0.216, 0.216, dark);
      }
      beam(edge(p, side, -0.39), top, 0.136, 0.136, brown);
      beam(top, edge(p, side, 1.17), 0.161, 0.161, dark);
      if (i === last) continue;
      connect(p, q, side, side);
      beam(edge(p, side, -0.31), edge(q, side, -0.31), 0.32, 0.19, dark);
      if (p.d > 84 && p.d < 122) beam(edge(p, side, -0.65), edge(q, side, -0.65), 0.5, 0.21, dark);
    }
    if (i % 10 === 0) beam(edge(p, 1, -0.42), edge(p, -1, -0.42), 0.22, 0.2, dark);
  }
  const end = stations[last];
  for (let i = 0; i < 4; i++) {
    const side = i * 0.5 - 1;
    connect(end, end, side, side + 0.5);
    beam(edge(end, side, -0.2), edge(end, side, 1.12), 0.14, 0.14, brown);
  }
  beam(edge(end, 1, -0.2), edge(end, 1, 1.12), 0.14, 0.14, brown);
  finish();
}

// Dense low scrub on the banks, thinning out below the exposed gorge.
// Each clump uses three intersecting shoots from a generated alpha atlas.
function bankScrub(group, height, random, walkwayHeight) {
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.lineCap = 'round';
  function shoot(x, y, a, length, depth) {
    const u = x + length * Math.sin(a),
      v = y - length * Math.cos(a);
    ctx.strokeStyle = depth > 2 ? '#715f43' : '#858352';
    ctx.lineWidth = depth * 1.95;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
    if (depth > 1) {
      for (let i = -1; i <= 1; i++)
        shoot(
          u,
          v,
          0.85 * a + 0.58 * i + random() * 0.46 - 0.23,
          length * (0.48 + 0.28 * random()),
          depth - 1,
        );
      return;
    }
    for (let i = 0; i < 46; i++) {
      const dx = (random() - 0.5) * 55,
        dy = (random() - 0.5) * 46;
      ctx.fillStyle =
        'hsl(' +
        (78 + random() * 27) +
        ',31%,' +
        (25 + random() * 21 - 11 * (v / 512) - dy * 0.3) +
        '%)';
      ctx.beginPath();
      ctx.ellipse(
        u + dx,
        v + dy,
        4 + random() * 5,
        2 + random() * 3,
        random() * Math.PI,
        0,
        2 * Math.PI,
      );
      ctx.fill();
    }
  }
  for (let i = -4; i <= 4; i++)
    shoot(256 + i * 3, 505, i * 0.24, 118 + random() * 25 - 6 * Math.abs(i), 4);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const cards = Array.from({ length: 3 }, (_, i) => {
    const geo = new T.PlaneGeometry(1.27, 1, 5, 3).translate(0, 0.5, 0);
    const pos = geo.attributes.position;
    for (let j = 0; j < pos.count; j++) {
      const x = pos.getX(j),
        y = pos.getY(j);
      pos.setXYZ(j, x, y - 0.29 * x * x, (i === 1 ? -1 : 1) * (0.75 * x * x + 0.095 * y * y));
      geo.attributes.normal.setXYZ(j, x * 0.39, 0.98, 0.09);
    }
    geo.rotateY((i * Math.PI) / 3);
    return geo;
  });
  const material = new T.MeshLambertMaterial({
    map,
    alphaTest: 0.32,
    side: T.DoubleSide,
    emissive: 0x0e1505,
    emissiveIntensity: 0.48,
  });
  // Both sides of a shoot receive skylight. Three's back-face inversion
  // would otherwise point the interpolated canopy normal into the soil.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
       normal = normalize(vNormal + mat3(viewMatrix)*vec3(0.,.65,0.));`,
    );
  };
  const shrubs = new T.InstancedMesh(mergeGeometries(cards), material, 3800);
  const obj = new T.Object3D();
  let n = 0;
  for (let i = 0; i < 3800; i++) {
    const d = 3260 + random() * 354,
      x = -420 + random() * 361;
    const river = riverSection(d);
    const gap = Math.abs(x - river.x) - river.w;
    if (gap < 5 || (x > -180 && x < -126 && d > 3519 && d < 3570)) continue;
    const near = smoothstep(d, 3280, 3510);
    if (random() > 0.09 + 0.83 * near || Math.abs(height(x + 2, -d) - height(x, -d)) > 1.42) continue;
    const size = (0.47 + near * 2.8) * (0.43 + 0.96 * random());
    if (walkwayHeight(x, -d, size * 0.85 + 0.65) !== null) continue;
    const a = Math.floor(x / 2) * 2,
      b = Math.floor(-d / 2) * 2;
    const u = (x - a) * 0.5,
      v = (-d - b) * 0.5;
    const ground =
      u + v <= 1
        ? height(a, b) * (1 - u - v) + height(a + 2, b) * u + height(a, b + 2) * v
        : height(a + 2, b + 2) * (u + v - 1) + height(a + 2, b) * (1 - v) + height(a, b + 2) * (1 - u);
    const slope =
      Math.hypot(height(x + 1, -d) - height(x - 1, -d), height(x, 1 - d) - height(x, -1 - d)) * 0.5;
    obj.position.set(x, ground - size * Math.min(0.43, 0.265 + 0.22 * slope), -d);
    obj.rotation.set(0, random() * Math.PI, 0);
    obj.scale.set(size * 1.03, size, size * 0.99);
    obj.updateMatrix();
    shrubs.setMatrixAt(n, obj.matrix);
    shrubs.setColorAt(
      n++,
      new T.Color(0.72 + random() * 0.49, 0.86 + random() * 0.29, 0.72 + random() * 0.24),
    );
  }
  shrubs.count = n;
  shrubs.name = '白河谷地 · 河岸灌丛';
  shrubs.receiveShadow = true;
  group.add(shrubs);
}

function waymark(group, p, cn, en, height, obstacles) {
  if (typeof document === 'undefined') return;
  const face = document.createElement('canvas');
  face.width = 768;
  face.height = 256;
  const ctx = face.getContext('2d');
  ctx.fillStyle = '#362d21';
  ctx.fillRect(0, 0, 768, 256);
  ctx.strokeStyle = '#ae996d';
  ctx.lineWidth = 4;
  ctx.strokeRect(11, 11, 746, 234);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f6ecd2';
  ctx.font = 'bold 100px "Microsoft YaHei",sans-serif';
  ctx.fillText(cn, 384, 97);
  ctx.fillStyle = '#d3c8ad';
  ctx.font = 'bold 34px Arial,sans-serif';
  ctx.fillText(en, 384, 192);
  const map = new T.CanvasTexture(face);
  map.colorSpace = T.SRGBColorSpace;
  const base = new T.MeshStandardMaterial({ color: 0x64503e, roughness: 0.91 });
  const x = p.x + p.dz * (p.w + 0.89),
    z = p.z - p.dx * (p.w + 0.89);
  const sign = new T.Group();
  sign.position.set(x, p.y, z);
  sign.rotation.y = Math.atan2(-p.dx, -p.dz);
  sign.name = cn + ' · 木质路标';
  const footing = Math.min(height(x, z) - p.y - 0.76, -0.4);
  const support = new T.Mesh(new T.BoxGeometry(0.123, 1.57 - footing, 0.115), base);
  support.position.set(0, (1.57 + footing) * 0.5, -0.086);
  const plaque = new T.Mesh(new T.BoxGeometry(1.32, 0.44, 0.08), base);
  plaque.position.y = 1.48;
  const inscription = new T.Mesh(
    new T.PlaneGeometry(1.3, 0.424),
    new T.MeshStandardMaterial({ map, roughness: 0.91 }),
  );
  inscription.position.set(0, 1.48, 0.041);
  sign.add(support, plaque, inscription);
  group.add(sign);
  obstacles.push([x - 0.7, z - 0.7, x + 0.7, z + 0.7, p.y + 1.74]);
}

export function buildValleyWalk(scene, height, random, obstacles) {
  const stations = centreline(height);
  const walkwayHeight = spatialIndex(stations);
  const group = new T.Group();
  group.name = '聚龙泉 · 观瀑栈道';
  const grain = grainTexture(random);
  const timber = new T.MeshStandardMaterial({
    map: grain,
    bumpMap: grain,
    bumpScale: 0.012,
    roughness: 0.92,
  });
  treads(group, stations, timber, random);
  frame(group, stations, timber, height, obstacles);
  bankScrub(group, height, random, walkwayHeight);
  waymark(group, stations[53], '聚龙泉', 'JULONG HOT SPRINGS', height, obstacles);
  waymark(group, stations[712], '长白瀑布', 'CHANGBAI WATERFALL', height, obstacles);
  scene.add(group);
  const walk = stations.slice(1, -5).map((p) => [p.x, p.y, p.z]);
  const end = walk.at(-1);
  const centre = new T.Vector3(-300, -183, -3410);
  return {
    walk,
    walkwayHeight,
    view: {
      id: 'fallsWalk',
      name: '观瀑栈道',
      desc: '木桥跨过二道白河。沿坡上行，穿过几段弯道，长白瀑布才在谷口露出全貌。',
      eye: [end[0], end[1] + 1.69, end[2]],
      target: [-454, -53, -3139],
    },
    update(camera) {
      group.visible = camera.position.distanceToSquared(centre) < 2800 ** 2;
    },
  };
}

export function forestWalk(group, height, random, obstacles) {
  const route = [
    [53, -5635],
    [36, -5664],
    [44, -5700],
    [19, -5731],
    [22, -5767],
    [7, -5799],
    [3.7, -5820],
    [7, -5846],
    [34, -5870],
    [43, -5913],
    [73, -5942],
    [69, -5983],
    [100, -6010],
    [136, -6024],
    [161, -6055],
    [172, -6089],
    [162, -6111],
    [156, -6133],
    [143, -6144],
    [126, -6147],
    [110, -6140],
    [106, -6133],
  ];
  const stations = centreline(height, route);
  const grain = grainTexture(random);
  const timber = new T.MeshStandardMaterial({
    map: grain,
    bumpMap: grain,
    bumpScale: 0.015,
    roughness: 0.88,
  });
  treads(group, stations, timber, random);
  frame(group, stations, timber, height, obstacles);
  waymark(group, stations[98], '小天池', 'SMALL TIANCHI', height, obstacles);
  waymark(
    group,
    stations[Math.floor(stations.length * 0.67)],
    '绿渊潭',
    'GREEN ABYSS POOL',
    height,
    obstacles,
  );
  const walk = stations.slice(1, -5).map((p) => [p.x, p.y, p.z]);
  return { walk, walkwayHeight: spatialIndex(stations) };
}
