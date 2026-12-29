import * as T from 'three';
import { waterMaterial } from './changLake.js';
import { springGrade } from './changThermal.js';

// Local eastings (x) at successive northings (-z), inferred from the DEM trough.
// Subpixel bends, widths and channel elevations are illustrative refinements.
// Reference dimensions: https://www.changbaishan.gov.cn/zjzbs/lyzy/201612/t20161229_208418.html
export const OUTLET = [-248, -2030];
export const LIP = [-454, -22, -3130];
export const DROP = 68;
const TOP = -LIP[2];
const BASE = LIP[1] - DROP;
const controls = [
  [1980, -252],
  [2030, -248],
  [2068, -240],
  [2111, -260],
  [2143, -230],
  [2181, -216],
  [2220, -237],
  [2262, -265],
  [2313, -258],
  [2360, -272],
  [2410, -285],
  [2464, -291],
  [2520, -329],
  [2554, -359],
  [2598, -395],
  [2646, -457],
  [2671, -439],
  [2705, -451],
  [2742, -485],
  [2780, -493],
  [2838, -487],
  [2908, -495],
  [2967, -507],
  [3000, -488],
  [3036, -476],
  [3084, -471],
  [3110, -457],
  [TOP, LIP[0]],
  [3151, -452],
  [3172, -443],
  [3200, -416],
  [3227, -380],
  [3267, -349],
  [3300, -324],
  [3340, -300],
  [3380, -274],
  [3422, -252],
  [3466, -212],
  [3500, -188],
  [3550, -183],
  [3595, -174],
  [3640, -139],
  [3676, -74],
  [3710, -30],
];
// [northing, water level, half-width] in metres.
const profile = [
  [1980, -0.02, 14],
  [2030, -0.02, 14],
  [2074, -0.22, 8],
  [2142, -0.52, 12],
  [2185, -0.65, 16],
  [2230, -0.83, 11],
  [2305, -1.08, 7],
  [2402, -1.35, 9],
  [2480, -1.6, 8],
  [2548, -1.99, 11],
  [2610, -2.44, 10],
  [2675, -2.9, 9],
  [2737, -3.2, 10],
  [2790, -3.8, 7],
  [2850, -4.5, 8],
  [2940, -5.65, 6],
  [2990, -8, 8],
  [3035, -11, 6],
  [3064, -13, 9],
  [3102, -18, 8],
  [TOP, LIP[1], 7],
  [TOP + 4, BASE, 15],
  [3154, BASE, 21],
  [3173, BASE - 0.4, 14],
  [3205, -93, 9],
  [3227, -102, 8],
  [3267, -150, 7],
  [3302, -193, 10],
  [3340, -215, 9],
  [3380, -226, 8],
  [3422, -231, 7],
  [3466, -235, 9],
  [3500, -238, 9],
  [3530, -243.8, 7],
  [3550, -246.5, 8],
  [3595, -251, 8],
  [3640, -255, 9],
  [3676, -258, 8],
  [3710, -271, 8],
];
const { lerp, smoothstep } = T.MathUtils;

function section(d) {
  const i = controls.findIndex((p) => p[0] >= d);
  const p1 = controls[Math.max(0, i - 1)],
    p2 = controls[Math.max(1, i)];
  const p0 = controls[Math.max(0, i - 2)],
    p3 = controls[Math.min(controls.length - 1, i + 1)];
  const dt = p2[0] - p1[0],
    t = (d - p1[0]) / dt;
  const s0 = (p2[1] - p0[1]) / (p2[0] - p0[0]);
  const s1 = (p3[1] - p1[1]) / (p3[0] - p1[0]);
  const x = lerp(p1[1], p2[1], t * t * (3 - 2 * t)) + dt * t * (1 - t) * ((1 - t) * s0 - t * s1);
  const j = Math.max(
    1,
    profile.findIndex((p) => p[0] >= d),
  );
  const a = profile[j - 1],
    b = profile[j],
    f = (d - a[0]) / (b[0] - a[0]);
  const y = lerp(a[1], b[1], f);
  const downstream = smoothstep(d, 3170, 3210);
  const w =
    lerp(a[2], b[2], f) *
    (1 + 0.075 * Math.sin(0.29 * d) + 0.08 * Math.cos(0.106 * d)) *
    (1 - downstream * (0.26 + 0.091 * Math.cos(d * 0.128) + 0.04 * Math.sin(d * 0.063)));
  return { x, y, w };
}

const sections = [];
for (let d = 1980; d <= 3710; d++) sections[d] = section(d);

export function riverSection(northing) {
  return sections[Math.round(northing)];
}

// Called by the terrain generator and by the navigation height sampler.
// Use the very same cross sections for channel, plunge pool and water surface.
export function channelHeight(x, z, h) {
  const d = -z;
  if (x < -620 || x > 60 || d <= 1980 || d >= 3710) return h;
  if (d > 3505 && d < 3585 && x > -185 && x < -121) h = springGrade(x, z, h);
  const k = Math.floor(d),
    a = sections[k],
    b = sections[k + 1],
    t = d - k;
  const lateral = Math.abs(x - lerp(a.x, b.x, t));
  if (lateral > 90) return h;
  const y = lerp(a.y, b.y, t),
    w = lerp(a.w, b.w, t);
  const cliff = smoothstep(d, 2980, 3100) * (1 - smoothstep(d, 3155, 3240));
  const outer = lateral - w;
  const mask =
    smoothstep(d, 1990, 2031) *
    (1 - smoothstep(d, 3668, 3710)) *
    (1 - smoothstep(outer, 5, 20 + cliff * 38));
  if (mask <= 0) return h;
  const noise = Math.sin(d * 0.853 + x * 0.211) * 0.63 + Math.cos(x * 0.93 - d * 0.382) * 0.51;
  const broken = smoothstep(d, 3170, 3220);
  const bed = y - 1.65 + 3.9 * smoothstep(outer, -4.5, 4) + (0.36 + 0.29 * broken) * noise;
  const bank = Math.max(bed, lerp(bed, h, smoothstep(outer, 2.5, 20)));
  const shelf = y + 1.5 + (0.47 + 0.23 * noise) * Math.max(0, outer);
  const rock = Math.max(bank, lerp(bed, shelf, cliff * smoothstep(outer, 1, 7)));
  return lerp(h, rock, mask);
}

const current = /* glsl */ `
  vec4 shade() {
    float crossRiver = abs(vUv.x * 2. - 1.);
    float t = uTime;
    vec2 p = vec2(vUv.x, vUv.y - 2.45*t);
    vec4 flow = texture2D(uWind, p * vec2(.104,.0014));
    vec4 chop = texture2D(uWind, vWorld.xz * .015 - vec2(.004,-.022)*t);
    float wake = smoothstep(.51, .86, flow.x*.5 + chop.g*.5 + .13*crossRiver);
    float d = -vWorld.z;
    float rapid = smoothstep(2930., 3130., d) * (1.-smoothstep(3130., 3140., d))
                + smoothstep(3190., 3260., d) * (1.-smoothstep(3310., 3380., d));
    float radius = length((vWorld.xz - vec2(-454.,-3149.)) * vec2(.79,1.));
    float ring = .5 + .5*sin(1.74*radius - 3.2*t + 3.1*flow.b);
    float splash = (1. - smoothstep(4., 27., radius + 6.*(chop.y-.5)))
                   * (.48 + .42*chop.a + .26*ring);
    float foam = max(splash*.76, wake * (.13 + rapid * .42));
    float day = .09 + .91 * smoothstep(-.12,.45,uSun.y);
    vec3 color = mix(vec3(.018,.074,.082), vec3(.058,.145,.148), chop.r);
    color = mix(color,vec3(.102,.101,.081),smoothstep(.43,.78,crossRiver)*.56);
    color = mix(color, vec3(.67,.78,.81), clamp(foam + .034*flow.g, 0., 1.));
    return vec4(color * day + .035 * uSky, 1.);
  }`;

const curtain = /* glsl */ `
  vec4 shade() {
    // vUv.y is proportional to flight time, not height. Advecting the
    // streaks in this coordinate accelerates them towards the pool.
    float elapsed = vUv.y - .266*uTime;
    vec2 p = vec2(vUv.x + .011*vUv.y*sin(elapsed*37. + vWorld.x), elapsed);
    vec4 threads = texture2D(uWind, p * vec2(.24,.057));
    vec4 water = texture2D(uWind, vec2(vUv.x, .88*vUv.y-.232*uTime) * vec2(.095,.037));
    vec4 streak = texture2D(uWind, vec2(vWorld.x*.008,p.y*.021));
    float edge = 1. - smoothstep(.66, 1.0, abs(vUv.x * 2. - 1.) - .24*(water.r-.5));
    float stripe = clamp(threads.g * .49 + .28 * water.b + .33*streak.g, 0., 1.);
    float alpha = edge * (.25 + .74 * smoothstep(.15,.76,stripe));
    alpha *= 1. - .32 * smoothstep(.65, 1., vUv.y);
    vec3 color = mix(vec3(.21,.38,.47), vec3(1.31,1.39,1.45), stripe * .79 + .21*vUv.y);
    return vec4(color * (.09 + .91 * smoothstep(-.12,.45,uSun.y)) + .08*uSky, alpha);
  }`;

function strip(name, rows, cols, sample, material) {
  const geometry = new T.PlaneGeometry(1, 1, cols, rows);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= cols; j++) {
      const index = i * (cols + 1) + j;
      const [x, y, z, v] = sample(j / cols, i / rows);
      position.setXYZ(index, x, y, z);
      uv.setXY(index, j / cols, v);
    }
  }
  // Rows advance north (-Z), so the plane's default winding points down.
  const winding = geometry.index.array;
  for (let k = 0; k < winding.length; k += 3) {
    const first = winding[k];
    winding[k] = winding[k + 2];
    winding[k + 2] = first;
  }
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(geometry, material);
  mesh.name = name;
  mesh.userData.exportColor = material.transparent ? 0xadd7dd : 0x49828a;
  return mesh;
}

function mist(group, uniforms, random) {
  const count = 980;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  const geo = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
  geo.instanceCount = count;
  geo.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 4));
  const mat = waterMaterial(
    uniforms,
    /* glsl */ `
    vec4 shade() {
      float radius = length(vUv - .5) * 2.;
      float smoke = texture2D(uWind, vUv / 55. + vWorld.xy).r;
      float alpha = (1. - smoothstep(.06, 1., radius)) * (.14 + smoke * .12) * vWorld.z;
      return vec4(vec3(.82,.92,.98) * (.12 + .88*smoothstep(-.12,.44,uSun.y)), alpha);
    }`,
    true,
  );
  mat.vertexShader = /* glsl */ `
    attribute vec4 seed;
    uniform float uTime;
    varying vec2 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <fog_pars_vertex>
    #include <logdepthbuf_pars_vertex>
    void main() {
      float age = fract(seed.x + uTime * (.15 + .18*seed.y));
      vec3 shift = vec3((seed.y - .5)*(18. + 33.*age) + age*8.,
                        age * (5. + seed.w*19.),
                        (seed.z - .5)*14. - age * 8.);
      vec2 size = vec2(6. + 10.*age + 5.*seed.z);
      float density = 1.;
      if (gl_InstanceID >= 128) {
        // Short ballistic splash arcs rising from the impact zone.
        age = fract(seed.x + uTime*(.56 + .53*seed.z));
        float arc = 4.*age*(1.-age);
        shift = vec3((seed.y-.5)*(18.+age*17.),
                     arc*(1.8 + seed.w*seed.w*9.2),
                     (seed.z-.5)*6. - age*(5. + 10.*seed.w));
        size = vec2(.19+.49*seed.z, .38+.98*seed.w);
        density = 3.4;
      }
      vec4 mvPosition = modelViewMatrix * vec4(shift, 1.);
      mvPosition.xy += position.xy * size;
      vUv = uv;
      vWorld = vec3(seed.yz + .017*age, density*sin(3.14159 * age));
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      #include <logdepthbuf_vertex>
    }`;
  const mesh = new T.Mesh(geo, mat);
  mesh.name = '长白瀑布 · 水雾';
  mesh.position.set(LIP[0], BASE, LIP[2] - 18);
  geo.boundingSphere = new T.Sphere(new T.Vector3(), 60);
  mesh.renderOrder = 6;
  group.add(mesh);
}

export function addRiver(scene, uniforms, random) {
  const group = new T.Group();
  group.name = '乘槎河与长白瀑布';
  const water = waterMaterial(uniforms, current);
  function reach(name, start, end) {
    const mesh = strip(
      name,
      end - start,
      12,
      (u, v) => {
        const d = Math.round(lerp(start, end, v));
        const { x, y, w } = sections[d];
        const dx = (u * 2 - 1) * (w + 2.8);
        const bank = smoothstep(Math.abs(dx), w * 0.6, w + 2.65);
        const swash = 0.081 * Math.sin(d * 1.3 + dx * 0.77) + 0.065 * Math.sin(d * 0.72 - dx * 1.31);
        const sink = smoothstep(d, 3165, 3210);
        return [x + dx, y + sink * (swash - 0.38 - 1.36 * bank), -d, d];
      },
      water,
    );
    group.add(mesh);
  }
  reach('闼门至瀑顶', 2017, TOP);
  // Tuck the end under the unmodified DEM to avoid a visible cut edge.
  reach('瀑底与下游河谷', TOP + 4, 3706);

  // Ballistic descent: distance travelled grows quadratically with flight time.
  // Staggered sheets keep the silhouette broken when seen from the side.
  const foam = waterMaterial(
    uniforms,
    curtain,
    true,
    /* glsl */ `
    float travel = uv.y - .266*uTime;
    float pulse = sin(19.2*travel + .89*vWorld.x) + .43*sin(52.*travel + vWorld.z);
    vWorld.x += uv.y * (.36*pulse + .43*sin(.98*uTime));
    vWorld.z -= uv.y * (.54*pulse + .7*sin(1.47*uTime + .36*vWorld.x));
  `,
  );
  for (const [offset, width, speed, drift] of [
    [-4.6, 2.9, 13.5, 1.25],
    [-4.3, 2.05, 15.1, 0.6],
    [3.1, 4.2, 17.7, 0.1],
    [4.9, 2.4, 20.2, -1.4],
    [1.8, 2.3, 18.9, -0.6],
  ]) {
    const sheet = strip(
      '长白瀑布 · 水帘',
      52,
      28,
      (u, t) => {
        const vein = Math.cos(u * 13.74 + offset) + 0.5 * Math.sin(u * 38.1);
        const x =
          LIP[0] + offset + (u * 2 - 1) * width * (1 + 0.52 * t * t) + drift * t + vein * t * 0.48;
        const y = LIP[1] + 0.08 - t * t * (DROP + 1.1);
        const z = LIP[2] + 0.26 - (speed + 1.74 * vein) * t;
        return [x, y, z, t];
      },
      foam,
    );
    sheet.renderOrder = 5;
    group.add(sheet);
  }
  mist(group, uniforms, random);
  scene.add(group);
  return group;
}
