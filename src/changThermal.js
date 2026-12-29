import * as T from 'three';
import { waterMaterial } from './changLake.js';

// The mineral apron is approximately 1,000 m². Its channels and individual
// vents are procedural, not a survey of the spring field.
const { smoothstep, lerp, clamp } = T.MathUtils;
const cx = -154,
  cz = -3544;
const level = (x, z) => -242.12 + 0.079 * (x - cx) + 0.069 * (z - cz);
const radius = (x, z) => Math.hypot((x - cx) / 15, (z - cz) / 23);

export function springGrade(x, z, h) {
  return lerp(level(x, z) - 0.87, h, smoothstep(radius(x, z), 1.04, 1.46));
}

const pools = [
  [-149, -3559, 2.4, 2.3],
  [-145, -3552, 3.2, 2.3],
  [-153, -3551, 2.5, 2.2],
  [-160, -3555, 2.8, 3.5],
  [-159, -3545, 3.2, 2.2],
  [-148, -3544, 4.3, 3.2],
  [-144, -3539, 1.8, 1.7],
  [-151, -3534, 2.1, 2.8],
  [-157, -3537, 2.3, 1.5],
  [-162, -3534, 1.4, 2.5],
  [-156, -3528, 2.1, 1.1],
  [-165, -3546, 1.6, 2.8],
].map(([x, z, w, d]) => ({ x, z, w, d, y: level(x, z) + 0.04 }));

function irregular(x, z) {
  return (
    0.46 * Math.sin(1.6 * x + 0.9 * z) +
    0.29 * Math.sin(3 * z - 1.7 * x) +
    0.25 * Math.cos(6.2 * x + 6.4 * z)
  );
}

function relief(x, z) {
  let dist = Infinity,
    basin;
  for (const p of pools) {
    const d = Math.hypot((x - p.x) / p.w, (z - p.z) / p.d);
    if (d < dist) {
      dist = d;
      basin = p;
    }
  }
  const waviness = irregular(x, z);
  const r = dist + 0.19 * waviness;
  const wet = smoothstep(r, 0.64, 1.08);
  const bank = level(x, z) + waviness * 0.087 + 0.118 * Math.sin(z * 1.3 + x * 0.51);
  const surface = lerp(basin.y - 0.32, basin.y + 0.21, wet);
  const h = lerp(surface, bank, smoothstep(r, 1.08, 1.61));
  return { h, r, basin };
}

function apron(group, height, random) {
  const nx = 184,
    nz = 266;
  const pos = [],
    colors = [],
    indices = [];
  const palette = [
    0x513925, 0x885134, 0xbc7239, 0xd79d58, 0xd1b58d, 0x939779, 0x637f73, 0x576351, 0x5c5948,
  ].map((c) => new T.Color(c));
  const color = new T.Color();
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const x = cx + 37 * (i / nx - 0.5),
        z = cz + 54 * (j / nz - 0.5);
      const { h, r } = relief(x, z);
      const v = irregular(x * 0.37, z * 0.37);
      const edge = smoothstep(radius(x, z) + 0.073 * v, 0.87, 1.12);
      pos.push(x, lerp(h, height(x, z) - 0.43, edge), z);
      const vein = Math.sin(0.64 * z - 0.27 * x + v * 1.55);
      const u = clamp(3.1 + 1.8 * v + 1.78 * vein + 1.86 * Math.cos(6.3 * r) + edge * 4, 0, 7.99);
      const k = Math.floor(u);
      color
        .copy(palette[k])
        .lerp(palette[k + 1], u - k)
        .multiplyScalar(0.79 + 0.36 * random());
      colors.push(color.r, color.g, color.b);
      if (i < nx && j < nz) {
        const a = j * (nx + 1) + i,
          b = a + nx + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.79 }));
  mesh.name = '聚龙泉 · 矿物沉积滩';
  mesh.receiveShadow = true;
  group.add(mesh);
  // Match the triangular mineral apron, including its transition to bare ground.
  return (x, z) => {
    const u = nx * ((x - cx) / 37 + 0.5),
      v = nz * ((z - cz) / 54 + 0.5);
    const i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j;
    const k = 3 * (i + (nx + 1) * j) + 1,
      step = 3 * (nx + 1);
    return a + b <= 1
      ? pos[k] * (1 - a - b) + a * pos[k + 3] + b * pos[k + step]
      : pos[k + 3 + step] * (a + b - 1) + (1 - a) * pos[k + step] + (1 - b) * pos[k + 3];
  };
}

function vents(group, random, uniforms, bed) {
  const pos = [],
    uv = [],
    indices = [];
  for (const { x, y, z, w, d } of pools) {
    const k = pos.length / 3;
    pos.push(x, y, z);
    uv.push(0.5, 0.5);
    for (let i = 0; i <= 56; i++) {
      const a = (i * Math.PI) / 28,
        u = Math.cos(a),
        v = Math.sin(a);
      pos.push(x + w * u * 1.11, y, z + d * v * 1.11);
      uv.push(0.5 + 0.5 * u, 0.5 + 0.5 * v);
      if (i > 0) indices.push(k, k + i + 1, k + i);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = waterMaterial(
    uniforms,
    /* glsl */ `
    vec4 shade(){
      float r=length(vUv-.5)*2.;
      vec2 p=vWorld.xz;
      float n=texture2D(uWind,p*.025+.003*uTime).g;
      float wave=sin(41.*r-uTime*3.4+.67*n);
      float day=.24+.76*smoothstep(-.12,.5,uSun.y);
      vec3 water=mix(vec3(.025,.153,.126),vec3(.182,.291,.19),smoothstep(.2,.84,r));
      vec3 eye=normalize(cameraPosition-vWorld);
      float glass=.098+.35*pow(1.-max(eye.y,0.),3.);
      return vec4(mix(water*(.82+.33*n+.09*wave)*day,uSky,glass),1.);
    }`,
  );
  const springs = new T.Mesh(geo, mat);
  springs.name = '聚龙泉 · 泉眼';
  springs.userData.exportColor = 0x567865;
  group.add(springs);
  const rubble = new T.IcosahedronGeometry(1, 0);
  const material = new T.MeshStandardMaterial({ roughness: 0.89, flatShading: true });
  const stones = new T.InstancedMesh(rubble, material, 740);
  const transform = new T.Object3D();
  let count = 0;
  for (let i = 0; i < 740; i++) {
    const x = cx + 28 * (random() - 0.5),
      z = cz + 43 * (random() - 0.5);
    if (radius(x, z) > 0.82) continue;
    const { r } = relief(x, z);
    if (r < 1.04) continue;
    const s = 0.078 + 0.6 * random() ** 4;
    transform.position.set(x, bed(x, z) - 0.17 * s, z);
    transform.scale.set(s, s * (0.51 + 0.46 * random()), s * 0.79);
    transform.rotation.set(0.4 * random(), random() * 6.28, 0.19);
    transform.updateMatrix();
    stones.setMatrixAt(count, transform.matrix);
    stones.setColorAt(
      count++,
      new T.Color().setHSL(0.081, 0.19, 0.24 + random() * 0.24, T.SRGBColorSpace),
    );
  }
  stones.name = '泉滩 · 火山砾石';
  stones.count = count;
  stones.castShadow = stones.receiveShadow = true;
  group.add(stones);
}

function steam(group, random, uniforms) {
  const count = 216,
    source = [],
    seed = [];
  for (let i = 0; i < count; i++) {
    const p = pools[i % pools.length];
    source.push(p.x - cx, p.y + 242, p.z - cz);
    seed.push(random(), random(), random(), random());
  }
  const geo = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
  geo.instanceCount = count;
  geo.setAttribute('source', new T.InstancedBufferAttribute(new Float32Array(source), 3));
  geo.setAttribute('seed', new T.InstancedBufferAttribute(new Float32Array(seed), 4));
  geo.boundingSphere = new T.Sphere(new T.Vector3(), 40);
  const mat = waterMaterial(
    uniforms,
    /* glsl */ `
    uniform float uWinter;
    vec4 shade(){
      vec2 uv=vUv-.5;
      float billow=texture2D(uWind,vUv*.017+vWorld.xy).r;
      float edge=1.-smoothstep(.015,.5,length(uv)+.13*(billow-.5));
      float alpha=edge*vWorld.z*(.073+.109*billow)*(1.+.6*uWinter);
      return vec4(mix(uSky,vec3(.95,.98,1.),.57),alpha);
    }`,
    true,
  );
  mat.vertexShader = /* glsl */ `
    attribute vec3 source;
    attribute vec4 seed;
    uniform float uTime;
    varying vec2 vUv;
    varying vec3 vWorld;
    #include <fog_pars_vertex>
    void main(){
      float q=fract(seed.x+uTime*(.082+.129*seed.w));
      vec3 wind=vec3((seed.y-.5)*3.+q*q*5.,q*(2.4+5.8*seed.w),(seed.z-.5)*2.6+q);
      vec4 mvPosition=modelViewMatrix*vec4(source+wind,1.);
      mvPosition.xy+=position.xy*vec2(2.6+5.2*q,2.+4.7*q);
      vUv=uv;vWorld=vec3(seed.yz+.016*q,sin(q*3.14159)*sqrt(1.-q));
      gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
    }`;
  const mesh = new T.Mesh(geo, mat);
  mesh.position.set(cx, -242, cz);
  mesh.name = '聚龙泉 · 地热蒸汽';
  mesh.renderOrder = 6;
  group.add(mesh);
}

export function buildThermal(scene, height, random, uniforms) {
  const group = new T.Group();
  group.name = '聚龙温泉群';
  const bed = apron(group, height, random);
  vents(group, random, uniforms, bed);
  steam(group, random, uniforms);
  scene.add(group);
  const centre = new T.Vector3(cx, -242, cz);
  return (camera) => {
    group.visible = camera.position.distanceToSquared(centre) < 1800 ** 2;
  };
}
