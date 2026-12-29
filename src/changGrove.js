import * as T from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { silver, jade, bankDistance, noise, seedRandom, smooth, clamp } from './height.js';
import { levelAt } from './terrain.js';
import { forestWalk } from './changValley.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { grainTexture, makeBatch } from './changWalk.js';

// Local reflection pass for the two enclosed basins only. Layer 3 contains
// the wooded valley and the nearest land tiles, and neither water plane.
function pond(group, p, uniforms) {
  const isJade = p === jade;
  const water = new Reflector(new T.CircleGeometry(1, 96).scale(p.rx + 4, p.rz + 4, 1), {
    textureWidth: 512,
    textureHeight: 384,
    multisample: 0,
    color: isJade ? 0x087b65 : 0x294330,
    shader: {
      ...Reflector.ReflectorShader,
      vertexShader: Reflector.ReflectorShader.vertexShader
        .replace('varying vec4 vUv;', 'varying vec4 vUv; varying vec3 vPos;')
        .replace('vUv =', 'vPos = (modelMatrix*vec4(position,1.)).xyz; vUv ='),
      fragmentShader: /* glsl */ `
        varying vec4 vUv;
        varying vec3 vPos;
        uniform vec3 color, uSky;
        uniform sampler2D uWind,tDiffuse;
        uniform float uTime,uReady,uWinter;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        void main(){
          #include <logdepthbuf_fragment>
          vec2 st=vPos.xz;
          vec3 dir = normalize(cameraPosition-vPos);
          vec3 a=texture2D(uWind,st*vec2(.018,.043)+uTime*vec2(.002,.008)).rgb-.5;
          vec3 b=texture2D(uWind,st.yx*vec2(.031,.064)-uTime*vec2(.011,.003)).rgb-.5;
          vec2 uv=vUv.xy/max(.001,vUv.w)+(a.rg+b.rg)*vec2(.007,.025);
          vec4 reflected=texture2D(tDiffuse,clamp(uv,.002,.998));
          vec3 mirror=mix(uSky*.65,reflected.rgb,reflected.a);
          float glint=.19+.62*pow(1.-abs(dir.y),3.);
          vec3 base=color*(.61+.18*a.b+.23*b.g+.12*sin(st.y*.41));
          vec3 result=mix(base,mirror*vec3(.61,.72,.62),glint*uReady);
          float impact=length(vec2((st.x-128.)*.34, st.y+6105.));
          float crest=smoothstep(.14,.5,a.r+b.g+.17*sin(impact*5.-uTime*3.));
          result+=vec3(.65,.79,.83)*crest*(1.-smoothstep(2.,7.,impact));
          result=mix(result,vec3(.65,.79,.84)*(.87+a.r*.13),.77*uWinter);
          gl_FragColor=vec4(result,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    },
  });
  water.rotation.x = -Math.PI / 2;
  water.position.set(p.x, p.y, p.z);
  water.name = isJade ? '绿渊潭 · 潭面' : '银环湖 · 湖面';
  water.userData.exportColor = isJade ? 0x137962 : 0x294632;
  water.camera.layers.set(3);
  const ready = { value: 0 };
  Object.assign(water.material.uniforms, uniforms, { uReady: ready });
  const reflect = water.onBeforeRender;
  let last = -1;
  water.onBeforeRender = function (renderer, scene, camera) {
    const distance = camera.position.distanceTo(this.position);
    if (distance > 145 || !renderer.extensions.has('EXT_color_buffer_float')) {
      ready.value = 0;
      return;
    }
    ready.value = 1 - T.MathUtils.smoothstep(distance, 95, 145);
    if (Math.abs(last - uniforms.uTime.value) < 0.073) return;
    last = uniforms.uTime.value;
    reflect.call(this, renderer, scene, camera);
  };
  group.add(water);
}

// Aperiodic whitewater, with alpha baked into the generated map for the GLB.
// The live scene advects the streaks down the same parabolic paths.
function spindriftMap(mist) {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const k = 4 * (i + size * j),
        u = i / size,
        v = j / size;
      const x = mist ? u * 8 : u * 19,
        y = v * (mist ? 8 : 4);
      const patch = noise(x * 0.39, y * 0.64);
      const vein =
        noise(x + patch * 1.3, y) + 0.55 * noise(x * 2.7, y * 2.8) + 0.32 * noise(x * 8, y * 7);
      const tone = clamp(0.81 + vein * 0.21);
      const edge = mist
        ? 1 - smooth(0.06, 0.49, Math.hypot(u - 0.5, v - 0.5) + 0.07 * patch)
        : smooth(0, 0.26, Math.min(u, 1 - u));
      const density = mist ? 0.65 + 0.35 * patch + 0.21 * vein : 0.48 + 0.59 * vein + 0.31 * patch;
      data[k] = 174 * tone;
      data[k + 1] = 220 * tone;
      data[k + 2] = 245 * tone;
      data[k + 3] = Math.round(clamp(edge * density) * 255);
    }
  const map = new T.DataTexture(data, size, size);
  map.colorSpace = T.SRGBColorSpace;
  map.userData.mimeType = 'image/png';
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function cataract(group, uniforms, height) {
  const random = seedRandom(2587);
  const sheets = [],
    haze = [],
    froth = [];
  function material(name, mist, opacity) {
    const m = new T.MeshStandardMaterial({
      name,
      map: spindriftMap(mist),
      transparent: true,
      opacity,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      roughness: 0.79,
      emissive: mist ? 0x859594 : 0x748b95,
    });
    if (!mist)
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = uniforms.uTime;
        shader.fragmentShader =
          'uniform float uTime;\n' +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `vec2 streamUV=vMapUv;
        streamUV.y+=uTime*.74;
        float froth=texture2D(map,streamUV+vec2(.0,sin(streamUV.x*16.)*.21)).r;
        streamUV.x=clamp(streamUV.x+(froth-.37)*.081,.001,.999);
        diffuseColor*=texture2D(map,streamUV);`,
          );
      };
    return m;
  }
  function pack(parts, mat, order) {
    const mesh = new T.Mesh(mergeGeometries(parts), mat);
    mesh.name = mat.name;
    mesh.renderOrder = order;
    group.add(mesh);
  }

  // Ledges are embedded into the triangulated scarp at the corresponding
  // elevations. The two broadest slabs interrupt the flow at different levels.
  const outcrop = new T.IcosahedronGeometry(0.55, 1);
  const pos = outcrop.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const d = 1 + 0.19 * Math.sin(23 * x + 17 * z + 2 * y);
    pos.setXYZ(i, x * d, Math.sign(y) * Math.pow(Math.abs(y * 2), 0.58) * 0.48 + x * 0.18, z * d);
  }
  outcrop.computeVertexNormals();
  const basalt = makeBatch(
    group,
    outcrop,
    new T.MeshStandardMaterial({
      name: '苔岩 · 断层',
      map: grainTexture(random, true),
      roughness: 0.78,
      emissive: 0x141412,
    }),
    '苔岩 · 叠层崖壁',
  );
  function ledge(x, top, w, d, h, moss = false) {
    const y = top - h * 0.81;
    let front = -6102,
      back = -6092;
    if (levelAt(x, back, height, false) < y) return;
    for (let i = 0; i < 14; i++) {
      const z = (front + back) / 2;
      if (levelAt(x, z, height, false) > y) back = z;
      else front = z;
    }
    const c = moss ? 0x52652f : 0x68635e;
    basalt.beam(
      [x - w, y + 0.13 * h, back],
      [x + w, y - 0.13 * h, back],
      h * 2,
      d * 2,
      c,
      0.61 + 0.67 * random(),
    );
  }
  for (let k = 0; k < 245; k++) {
    const x = 102 + random() * 51,
      y = -451 + random() * 20;
    const r = 0.37 + random() ** 2 * 1.07;
    ledge(x, y, 2.38 * r, r, 0.76 * r, random() < 0.13);
  }
  ledge(129.7, -438.05, 2.8, 3.05, 1.11);
  ledge(130.4, -439.65, 3.96, 2.75, 1.3, true);
  ledge(120.13, -446.35, 2.51, 3.38, 1.04);
  ledge(119.76, -447.98, 2.9, 3.2, 1.42);
  basalt.finish();
  // Water breaks on two projecting ledges, and fans into smaller jets.
  // The starts and impact coordinates are shared by the spray and foam.
  function jet(start, end, width, spread, count, launch = 0) {
    const [sx, sy, sz] = start,
      [ex, ey, ez] = end;
    for (let n = 0; n < count; n++) {
      const g = new T.PlaneGeometry(1, 1, 4, 29);
      const { position, uv } = g.attributes;
      const lane = (n + random()) / count - 0.5,
        seed = random() * 61;
      const core = 1 - 0.57 * Math.abs(lane);
      const r = ((0.56 + 1.12 * random()) * width * core) / Math.sqrt(count);
      const dx = lane * spread + (random() - 0.5) * spread * 0.18;
      const dz = (random() - 0.5) * 1.45;
      const up = launch * random(),
        rate = 0.77 + 0.26 * Math.sin(seed);
      for (let i = 0; i < position.count; i++) {
        const u = uv.getX(i) - 0.5,
          t = 1 - uv.getY(i);
        const ripple = noise(seed + u * 2, t * 16);
        const x =
          T.MathUtils.lerp(sx + lane * width, ex + dx, t) +
          r * u * (0.91 + t * t * 2.05 + 0.52 * noise(seed, t * 14)) +
          t * (0.18 * ripple + 0.36 * noise(seed + 1, t * 9));
        const z = T.MathUtils.lerp(sz, ez + dz, t) + 0.27 * ripple - 0.42 * Math.sin(t * Math.PI);
        const y = T.MathUtils.lerp(sy, ey, t * t) + 4 * up * t * (1 - t) + 0.11 * ripple;
        position.setXYZ(i, x, y, z);
        uv.setY(i, seed + (1 - t) * rate);
      }
      g.computeVertexNormals();
      sheets.push(g);
    }
  }

  const main = [131.4, -428.1, -6092.6],
    left = [118.5, -428.2, -6093];
  const shelf = [129.6, -438.2, -6099.55],
    lower = [120, -446.3, -6101.4];
  jet(main, shelf, 2.62, 3.05, 10);
  jet(main, [134.8, -454.45, -6104.5], 0.78, 2.36, 6);
  jet([130.1, -428.4, -6093], [125.6, -454.8, -6102.9], 0.34, 2.91, 4);
  jet(shelf, [127.1, -454.5, -6106.4], 1.43, 4.13, 8, 0.63);
  jet([130.23, -438.2, -6099.62], [132, -454.5, -6104.1], 1.67, 2.61, 7, 0.36);
  jet([128.54, -438.47, -6099.42], [124.5, -454.5, -6103.7], 0.52, 4.16, 6, 0.44);
  jet(left, lower, 1.02, 2.28, 6);
  jet(left, [115.5, -454.5, -6104.1], 0.38, 1.13, 4);
  jet(lower, [122.4, -454.5, -6104.3], 0.78, 2.55, 5, 0.34);
  jet(lower, [118.2, -454.5, -6105.1], 0.47, 2.29, 4, 0.26);
  // Secondary trickles escape from wet fissures below the main ledges.
  jet([131.3, -439.2, -6099.24], [134.2, -454.5, -6102.4], 0.34, 3.7, 5, 0.28);
  jet([128, -438.4, -6099.3], [123.4, -454.5, -6104], 0.26, 2.7, 4, 0.41);
  jet([119.6, -446.2, -6101.2], [116.7, -454.5, -6103.3], 0.26, 2.36, 3, 0.21);
  pack(sheets, material('绿渊潭 · 悬泉', false, 0.84), 2);

  const spray = makeBatch(
    group,
    new T.IcosahedronGeometry(0.5),
    new T.MeshStandardMaterial({ roughness: 0.64, emissive: 0x476772 }),
    '绿渊潭 · 浪花与飞沫',
  );
  function impact(x, y, z, radius, n, pool = true) {
    // Fine airborne droplets with a short ballistic rise followed by a
    // low, spreading skirt of turbulent foam at the base of the falls.
    for (let i = 0; i < n; i++) {
      const a = i * 2.4,
        age = random();
      const reach = radius * (0.04 + random() * 0.98) * age;
      const px = x + reach * Math.cos(a),
        pz = z + reach * Math.sin(a);
      const flight = 4 * age * (1 - age);
      const y0 = y + flight * radius * (0.025 + 0.89 * random() ** 3);
      const r = (0.018 + 0.047 * random()) * (1 - 0.42 * flight);
      spray.beam([px - r, y0, pz], [px + r, y0 + r * 1.55, pz], r * 1.31, r * 1.58, 0xbcd8de);
    }
    for (let i = 0; i < 7; i++) {
      const size = radius * (0.71 + random());
      const g = new T.PlaneGeometry(size * 1.52, size);
      g.rotateX(-0.18 * random());
      g.rotateY(2.48 * i);
      g.translate(
        x + size * (random() - 0.5),
        y + size * (0.32 * random() + 0.027),
        z - size * random() * 0.63,
      );
      haze.push(g);
    }
    if (pool)
      for (let i = 0; i < 8; i++) {
        const size = radius * (1.15 + random() * 1.32);
        const g = new T.PlaneGeometry(size * 1.42, size);
        g.rotateX(-Math.PI / 2);
        g.rotateY(2.48 * i);
        g.translate(
          x + size * (random() - 0.5) * 0.7,
          y + 0.016 + 0.003 * i,
          z - size * random() * 0.62,
        );
        froth.push(g);
      }
  }
  impact(129.6, -438.11, -6099.95, 2.54, 378, false);
  impact(120, -446.25, -6101.65, 2.17, 275, false);
  impact(119.4, jade.y, -6104.5, 2.22, 273);
  impact(115.5, jade.y, -6104.1, 1.25, 84);
  impact(122.4, jade.y, -6104.3, 1.84, 159);
  impact(127.1, jade.y, -6106.3, 3.47, 530);
  impact(131.9, jade.y, -6104.2, 2.82, 360);
  impact(134.8, jade.y, -6104.5, 2.12, 317);
  spray.finish();
  pack(froth, material('绿渊潭 · 泡沫', true, 0.42), 3);
  pack(haze, material('绿渊潭 · 轻雾', true, 0.39), 4);
}

function foliage(random) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  function twig(x, y, angle, length, n) {
    let tx = x + Math.sin(angle) * length,
      ty = y - Math.cos(angle) * length;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tx, ty);
    ctx.lineWidth = 0.7 + n * 1.3;
    ctx.strokeStyle = '#514735';
    ctx.stroke();
    if (n > 0) {
      for (let k = -1; k <= 1; k++) {
        const d = 0.65 + 0.35 * random();
        twig(
          x + (tx - x) * d,
          y + (ty - y) * d,
          angle + k * (0.36 + random() * 0.58),
          length * (0.54 + random() * 0.27),
          n - 1,
        );
      }
    } else
      for (let j = 0; j < 10; j++) {
        const c = Math.floor(125 + 130 * random());
        ctx.fillStyle = 'rgb(' + c + ',' + c + ',' + Math.round(c * 0.89) + ')';
        ctx.beginPath();
        ctx.ellipse(
          tx + 69 * random() - 34.5,
          ty + 63 * random() - 31.5,
          2 + 3.6 * random(),
          4 + 4.5 * random(),
          6.3 * random(),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
  }
  for (let i = -2; i <= 2; i++) twig(256, 510, i * 0.32, 89 + random() * 28, 4);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

function woods(group, height, random, walk, walkwayHeight, obstacles, grain) {
  const bark = grainTexture(random);
  const stem = makeBatch(
    group,
    new T.CylinderGeometry(0.52, 1, 1, 6, 1, true).rotateZ(-Math.PI / 2),
    new T.MeshStandardMaterial({ map: bark, bumpMap: bark, bumpScale: 0.03, roughness: 0.94 }),
    '岳桦 · 斑驳树干',
  );
  const mat = new T.MeshLambertMaterial({
    name: '岳桦 · 林叶',
    emissive: 0x141d08,
    map: foliage(random),
    side: T.DoubleSide,
    alphaTest: 0.49,
  });
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n normal=normalize(mat3(viewMatrix)*vec3(.14,1.,.08));',
    );
  };
  const canopy = makeBatch(group, new T.PlaneGeometry().rotateZ(-Math.PI / 2), mat, '岳桦 · 叶簇');
  const stone = makeBatch(
    group,
    new T.IcosahedronGeometry(0.53),
    new T.MeshStandardMaterial({
      map: grain,
      bumpMap: grain,
      name: '苔岩 · 湿石',
      emissive: 0x171510,
      bumpScale: 0.14,
      roughness: 0.91,
    }),
    '苔岩 · 岸滩碎石与崖壁',
  );
  function boulder(x, z, rx, ry, rz, c) {
    const y = levelAt(x, z, height, false) - ry * 0.1;
    const off = rx * (random() - 0.5) * 0.41;
    stone.beam([x - rx, y + off, z], [x + rx, y - off, z], ry * 2, rz * 2, c, 0.62 + 0.63 * random());
  }
  for (let i = 0; i < 850; i++) {
    const x = 99 + 58 * random(),
      z = -6100 + 5.8 * random(),
      r = 0.51 + 1.14 * random();
    boulder(
      x,
      z,
      r * (0.41 + random()),
      r * (0.66 + 1.29 * random()),
      r * 0.76,
      random() < 0.16 ? 0x79834b : 0x736c5e,
    );
  }
  for (const p of [silver, jade]) {
    for (let i = 0; i < 950; i++) {
      const theta = 6.283 * random(),
        r = 1 + random() * 0.26 - 0.06;
      const x = p.x + Math.sin(theta) * p.rx * r,
        z = p.z + Math.cos(theta) * p.rz * r;
      const size = 0.07 + random() ** 3 * (p === silver ? 0.59 : 1.45);
      if (walkwayHeight(x, z, 2 * size) != null) continue;
      boulder(
        x,
        z,
        size,
        size * (0.37 + random() * 0.64),
        size * 0.87,
        random() < 0.17 ? 0x6d7045 : 0x70665c,
      );
    }
  }
  // Place every trunk against the actual triangle, with the root embedded.
  for (let i = 0; i < 2360; i++) {
    const centre = walk[Math.floor(random() * walk.length)];
    const p = random() < 0.5 ? jade : silver;
    const theta = random() * 6.283,
      r = 1.14 + random() * 1.66;
    const x = i < 1280 ? centre[0] + 75 * random() - 37.5 : p.x + Math.cos(theta) * p.rx * r;
    const z = i < 1280 ? centre[2] + 75 * random() - 37.5 : p.z + Math.sin(theta) * p.rz * r;
    if (
      walkwayHeight(x, z, 3.8) != null ||
      bankDistance(jade, x, z) < 3 ||
      bankDistance(silver, x, z) < 2.5
    )
      continue;
    const y = levelAt(x, z, height, false);
    const h = 3 + random() ** 0.91 * 10.5,
      dx = (random() - 0.5) * 2.6,
      dz = (random() - 0.5) * 2.6;
    const tint = random() > 0.38 ? 0xd6c9ac : 0x877360;
    const a = [x + dx * 0.42, y + h * 0.36, z + dz * 0.42];
    stem.beam([x, y - 0.65, z], a, h * 0.021, h * 0.019, tint);
    obstacles.push([x - 1.48, z - 1.48, x + 1.48, z + 1.48, y + h + 1.1]);
    for (let j = 0; j < 3; j++) {
      const angle = theta + j * 2.1;
      const bx = x + dx + Math.cos(angle) * h * 0.14,
        bz = z + dz + Math.sin(angle) * h * 0.14;
      const e = [bx, y + h * (0.58 + 0.21 * random()), bz];
      stem.beam(a, e, h * 0.013, h * 0.012, tint, 0.76);
      const green = [0x799442, 0x677f32, 0x4c732c, 0x93a949, 0x648837][Math.floor(random() * 5)];
      for (let k = 0; k < 3; k++) {
        const dir = angle + k * 1.047;
        // Allow high crowns to reach above the trail. A low hanging branch
        // must keep all corners of its leaf card behind the handrail.
        const deck = walkwayHeight(bx, bz, h * 0.56);
        if (deck != null && e[1] < deck + 3.9) continue;
        canopy.beam(
          e,
          [
            bx + Math.cos(dir) * h * 0.156,
            e[1] + h * (0.44 + 0.104 * Math.sin(angle * 34)),
            bz + Math.sin(dir) * h * 0.156,
          ],
          h * 0.72,
          h * 0.72,
          green,
          0.88 + random() * 0.38,
          dir,
        );
      }
    }
    for (let j = 0; j < 3; j++) {
      const b = [x, y - 0.2, z],
        angle = theta + j * 2.09;
      canopy.beam(
        b,
        [x + 1.2 * Math.sin(angle), y + 1.7, z + 1.2 * Math.cos(angle)],
        2.22,
        2,
        0x5c7a29,
        1,
        angle,
      );
    }
  }
  // Low saplings and herbs close the gap between the ground and tree canopy.
  for (let i = 0; i < 6500; i++) {
    const centre = walk[Math.floor(random() * walk.length)],
      p = random() < 0.5 ? jade : silver;
    const theta = random() * 6.283,
      r = 1.06 + random() * 0.94;
    const x = i < 3700 ? centre[0] + 30 * random() - 15 : p.x + Math.cos(theta) * p.rx * r;
    const z = i < 3700 ? centre[2] + 30 * random() - 15 : p.z + Math.sin(theta) * p.rz * r;
    if (
      walkwayHeight(x, z, 1.5) != null ||
      bankDistance(jade, x, z) < 2 ||
      bankDistance(silver, x, z) < 1.5
    )
      continue;
    const y = levelAt(x, z, height, false),
      size = 0.6 + 2.35 * random();
    if (walkwayHeight(x, z, size * 1.19) != null) continue;
    const base = [x, y - 0.16, z];
    for (let j = 0; j < 2; j++) {
      const a = theta + j * 1.57;
      canopy.beam(
        base,
        [x + 0.3 * size * Math.sin(a), y + size, z + 0.32 * size * Math.cos(a)],
        size * 1.74,
        size,
        random() < 0.6 ? 0x73902d : 0x597824,
        1,
        a,
      );
    }
  }
  // Small wind-bent shrubs grow out of joints on both outer walls.
  for (let i = 0; i < 240; i++) {
    const x = random() < 0.5 ? 101 + random() * 11 : 139 + random() * 15;
    const z = -6094 - random() * 6.5;
    const y = levelAt(x, z, height, false);
    if (y < jade.y + 0.41) continue;
    const base = [x, y - 0.27, z + 0.05];
    const size = 0.65 + 1.73 * random();
    for (let k = 0; k < 3; k++) {
      const a = k * 2.095 + i * 1.71;
      canopy.beam(
        base,
        [x + 0.36 * size * Math.cos(a), y + 0.67 * size, z - size * 0.78],
        1.22 * size,
        size,
        random() > 0.29 ? 0x5b7c35 : 0x809641,
        1,
        a,
      );
    }
  }
  stem.finish();
  canopy.finish();
  stone.finish();
}

function marker(group, point, grain, obstacles) {
  const [px, y, z] = point,
    x = px - 1.79;
  const smooth = new T.MeshStandardMaterial({
    color: 0x686266,
    map: grain,
    bumpMap: grain,
    bumpScale: 0.013,
  });
  for (const [d, h, w, o] of [
    [0.73, 0.42, 2.12, -0.23],
    [0.55, 0.16, 1.98, 0.19],
    [0.42, 0.91, 1.83, 0.35],
  ]) {
    const slab = new T.Mesh(
      new T.BoxGeometry(d, h, w),
      o < 0.35
        ? smooth
        : new T.MeshStandardMaterial({
            color: 0xe3ded4,
            emissive: 0x514a41,
            map: grain,
            bumpMap: grain,
            bumpScale: 0.022,
          }),
    );
    slab.name = '银环湖 · 题石';
    slab.position.set(x, y + o + h * 0.5, z);
    slab.receiveShadow = slab.castShadow = true;
    group.add(slab);
  }
  obstacles.push([x - 0.33, z - 1.06, x + 0.33, z + 1.06, y + 1.26]);
  if (typeof document === 'undefined') return;
  const face = document.createElement('canvas');
  face.width = 768;
  face.height = 320;
  const ctx = face.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#a62114';
  ctx.font = 'bold 204px KaiTi, STKaiti, serif';
  ctx.fillText('銀環湖', 384, 173);
  const map = new T.CanvasTexture(face);
  map.colorSpace = T.SRGBColorSpace;
  const m = new T.Mesh(
    new T.PlaneGeometry(1.74, 0.74),
    new T.MeshStandardMaterial({ map, alphaTest: 0.35, emissive: 0x6f1209 }),
  );
  m.name = '银环湖 · 朱砂题字';
  m.rotation.y = Math.PI / 2;
  m.position.set(x + 0.212, y + 0.81, z);
  group.add(m);
}

export function buildGrove(scene, height, random, obstacles, uniforms) {
  const group = new T.Group();
  group.name = '岳桦林 · 小天池至绿渊潭';
  const { walk, walkwayHeight } = forestWalk(group, height, random, obstacles);
  const grain = grainTexture(random, true);
  woods(group, height, random, walk, walkwayHeight, obstacles, grain);
  marker(group, walk[683], grain, obstacles);
  for (const p of [silver, jade]) pond(group, p, uniforms);
  cataract(group, uniforms, height);
  scene.add(group);
  group.traverse((o) => {
    if (!o.isReflector) o.layers.enable(3);
  });
  scene.traverse((o) => {
    if (o.isLight || (o.userData.terrain && o.geometry.boundingSphere?.center.z < -5300))
      o.layers.enable(3);
  });
  function eye(i, h = 1.8) {
    const [x, y, z] = walk.at(i);
    return [x, y + h, z];
  }
  const views = [
    {
      id: 'birches',
      name: '岳桦林栈道',
      desc: '从白色树干间沿阶而下，林下木栈道通向小天池。',
      eye: eye(62),
      target: eye(130, 1.58),
    },
    {
      id: 'yinhuan',
      name: '银环湖',
      desc: '小天池又名银环湖。林间有一片平静的湖水，岳桦的倒影一直延伸到岸边。',
      eye: [walk[681][0] + 0.77, walk[681][1] + 1.82, walk[681][2]],
      target: [-30, -414, -5826],
    },
    {
      id: 'lvyuantan',
      name: '绿渊潭',
      desc: '绕过林下坡道，潭水从树梢下显出碧绿色。对岸溪流沿岩壁分股跌落。',
      eye: eye(2095, 2.4),
      target: [128, -444, -6103],
    },
    {
      id: 'jadeFalls',
      name: '潭畔观瀑台',
      desc: '沿潭边木栈道走到尽头，侧看约 26 米高的悬泉，白浪在潭心散开。',
      eye: eye(-1),
      target: [128, -442, -6102],
    },
  ];
  return {
    walk,
    walkwayHeight,
    views,
    update(camera) {
      group.visible = camera.position.z < -3650;
    },
  };
}
