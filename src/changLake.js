import * as T from 'three';

const SIZE = 640;
const SPAN = 6400;
const CELL = SPAN / SIZE;

// Connected-component mask, shoreline distance and reflected terrain heights.
// This field describes the rendered DEM, not surveyed underwater bathymetry.
function lakeField(height, outlet) {
  const n = SIZE;
  const cells = n * n;
  const field = new Uint8Array(4 * cells);
  const distance = new Float32Array(cells);
  const queue = new Int32Array(cells);
  for (let j = 0; j < n; j++) {
    const z = (j + 0.5) * CELL - SPAN * 0.5;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * CELL - SPAN * 0.5;
      const id = j * n + i;
      const h = height(x, z);
      field[4 * id] = T.MathUtils.clamp(Math.round(h / 3), 0, 255);
      // Seal the drainage channel for the flood fill. A separate mesh follows its fall.
      const inGorge = z < outlet[1] - 30 && Math.abs(x - outlet[0]) < 48;
      if (!inGorge && h < 0 && i > 0 && i < n - 1 && j > 0 && j < n - 1) distance[id] = -1;
    }
  }

  let count = 0;
  const visit = (id) => {
    if (distance[id] !== -1) return;
    distance[id] = 1e4;
    queue[count++] = id;
  };
  visit(((n + 1) * n) / 2);
  for (let k = 0; k < count; k++) {
    const id = queue[k];
    visit(id + 1);
    visit(id - 1);
    visit(id + n);
    visit(id - n);
  }
  if (count === 0) throw new Error('Lake centre must be below the water plane.');
  // Two-pass chamfer transform. Dilate the mask by one texel to hide seams
  // between the fine terrain mesh and the 10 m shoreline approximation.
  const s = Math.SQRT2;
  for (let id = n + 1; id < cells - n - 1; id++) {
    if (distance[id] <= 0) {
      distance[id] = 0;
      continue;
    }
    distance[id] = Math.min(
      distance[id - 1] + 1,
      distance[id - n] + 1,
      distance[id - n - 1] + s,
      distance[id - n + 1] + s,
    );
    for (let j = -1; j <= 1; j++) {
      const p = 4 * (id + j * n) + 3;
      field[p - 4] = field[p] = field[p + 4] = 255;
    }
  }
  for (let id = cells - n - 2; id > n; id--) {
    if (distance[id] <= 0) continue;
    const d = Math.min(
      distance[id],
      distance[id + 1] + 1,
      distance[id + n] + 1,
      distance[id + n + 1] + s,
      distance[id + n - 1] + s,
    );
    distance[id] = d;
    field[id * 4 + 1] = Math.min(255, Math.round(d * 1.25));
    field[id * 4 + 2] = Math.min(255, Math.round(d * 18));
  }
  const texture = new T.DataTexture(field, n, n);
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Keep only cells touched by the lake, including a small buffer below the
// banks. This also preserves the lake footprint in a static mesh export.
function lakeGeometry(texture) {
  const mask = texture.image.data;
  const step = 4;
  const n = SIZE / step;
  const occupied = new Uint8Array(n * n);
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      if (!mask[4 * (j * SIZE + i) + 3]) continue;
      occupied[Math.floor(j / step) * n + Math.floor(i / step)] = 1;
    }
  }
  const coordinates = [],
    texcoords = [],
    indices = [];
  const ids = new Int32Array((n + 1) ** 2).fill(-1);
  function corner(x, z) {
    const key = z * (n + 1) + x;
    if (ids[key] !== -1) return ids[key];
    ids[key] = coordinates.length / 3;
    coordinates.push((x / n - 0.5) * SPAN, 0, (z / n - 0.5) * SPAN);
    texcoords.push(x / n, z / n);
    return ids[key];
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (!occupied[j * n + i]) continue;
      const a = corner(i, j),
        b = corner(i + 1, j),
        c = corner(i, j + 1),
        d = corner(i + 1, j + 1);
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(coordinates, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(texcoords, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// A tile of filtered random values, sampled at several wind directions and scales.
// Mipmaps prevent distant wavelets from shimmering in flight.
export function windMap(random) {
  const n = 256;
  const bytes = new Uint8Array(n * n * 4);
  for (let i = 0; i < bytes.length; i++) bytes[i] = random() * 256;
  const tex = new T.DataTexture(bytes, n, n);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function waterMaterial(uniforms, body, transparent = false, deformation = '') {
  return new T.ShaderMaterial({
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), ...uniforms },
    fog: true,
    transparent,
    depthWrite: !transparent,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec2 vUv;
      uniform float uTime;
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vUv = uv;
        vWorld = (modelMatrix * vec4(position, 1.)).xyz;
        ${deformation}
        vec4 mvPosition = viewMatrix * vec4(vWorld, 1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec2 vUv;
      uniform sampler2D uWind;
      uniform float uTime;
      uniform vec3 uSun;
      uniform vec3 uSky;
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      ${body}
      void main() {
        #include <logdepthbuf_fragment>
        gl_FragColor = shade();
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

const lakeShader = /* glsl */ `
  uniform sampler2D uField;
  uniform float uExtent;
  uniform float uWinter;

  vec3 iceColor(vec2 p, float nearBank, float day) {
    vec4 field = texture2D(uWind, p * vec2(.000012, .000024));
    vec4 grain = texture2D(uWind, p * vec2(.000081, .000133));
    vec2 streak = texture2D(uWind, p * vec2(.0004, .0025)).rg;
    float split = abs(field.r - .53 + .074*(grain.g-.5));
    float crack = 1. - smoothstep(.001, .002 + fwidth(split), split);
    float snow = smoothstep(.23,.69, field.b*.45 + grain.r*.39 + streak.g*.16);
    vec3 ice = mix(vec3(.14,.31,.43), vec3(.67,.82,.93), snow);
    ice *= .83 + .22*streak.x + .11*grain.b - .24*crack;
    return ice * (day*.92 + .08) * (1. - nearBank*.27) + .058*uSky;
  }

  // Trace a reflected sightline through the height field. Distance-to-shore
  // gives a conservative step across water. No second scene render is needed.
  vec3 reflection(vec2 pos, vec3 ray, vec3 sky, float light) {
    vec2 dir = ray.xz / max(length(ray.xz), 0.001);
    float slope = max(ray.y, 0.) / max(length(ray.xz), 0.001);
    float along = 0.;
    float ridge = -1000.;
    float crest = 0.;
    for (int i = 0; i < 11; ++i) {
      if (along * slope > 670.) break;
      vec2 st = (pos + along * dir) / uExtent + .5;
      vec2 sampleRG = texture2D(uField, st).rg;
      float high = sampleRG.r * 765.;
      float clearance = high - slope * along;
      if (high > 3. && clearance > ridge) {
        ridge = clearance;
        crest = high;
      }
      if (ridge > 32.) break;
      along += max(100., sampleRG.g * 2040.);
    }
    vec3 mountain = mix(vec3(.035,.060,.074), vec3(.143,.146,.155), crest/620.) * light;
    mountain = mix(mountain, sky, clamp(along / 12500., .02, .3));
    return mix(sky, mountain, smoothstep(-21., 15., ridge));
  }

  vec4 shade() {
    vec2 p = vWorld.xz;
    vec4 data = texture2D(uField, p / uExtent + .5);
    if (data.a < .15) discard;
    float t = uTime;
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float light = .07 + .93 * smoothstep(-.13, .46, uSun.y);
    vec3 ice = vec3(0.);
    if (uWinter > .001) ice = iceColor(p, 1. - data.b, light);
    if (uWinter > .999) return vec4(ice, 1.);
    vec2 q = mat2(.92, .39, -.39, .92) * p;
    vec4 swell = texture2D(uWind, q * vec2(.00029,.00078) - t * vec2(.00034,.00087));
    vec4 wave = texture2D(uWind, p * vec2(.0013,.0039) + t * vec2(-.0019,.0018));
    vec2 ripple = texture2D(uWind, q * vec2(.014,.047) - t * vec2(.003,.018)).rg;
    vec2 slope = (swell.xy - .5) * .050 + (wave.xy - .5) * .094 + (ripple - .5) * .145;
    vec3 normal = normalize(vec3(slope.x, 1., slope.y));
    vec3 ray = reflect(-viewDir, normal);
    float angle = clamp(dot(viewDir, normal), 0., 1.);

    vec3 sky = mix(uSky, vec3(.76,.85,.98) * light, .28 * (1. - angle));
    vec3 reflected = reflection(p, ray, sky, light);
    float nearShore = max(0., data.b * 141.67 - 5.);
    float shore = nearShore * (.76 + .48 * swell.g);
    vec2 shallows = texture2D(uWind, p * .000018).xy;
    float deep = smoothstep(0., 600., data.g * 2040. * (.67 + .66*shallows.r));
    vec3 bottom = mix(vec3(.021,.154,.162), vec3(.010,.091,.158), smoothstep(0., 141., shore));
    bottom *= .84 + .26 * shallows.g;
    bottom = mix(bottom, vec3(.0055,.049,.129), deep);
    bottom *= light * (.94 + .13 * wave.a + .10 * swell.a);
    float fresnel = .07 + .67 * pow(1. - angle, 3.7);
    vec3 color = mix(bottom, reflected * vec3(.57,.78,.94), fresnel);
    float spec = max(0., dot(ray, uSun));
    color += vec3(1., .91, .76) * smoothstep(-.04, .12, uSun.y)
          * (.26 * pow(spec, 48.) + 3.7 * pow(spec, 810.));
    float foam = sin(shore * 1.5 + t * 1.55 + wave.z * 2.9);
    color += vec3(.063, .088, .092) * light * smoothstep(.42, 1., foam)
           * (1. - smoothstep(.4, 9., nearShore)) * wave.w;
    return vec4(mix(color, ice, uWinter), 1.);
  }`;

export function addLake(scene, height, outlet, uniforms) {
  const field = lakeField(height, outlet);
  const material = waterMaterial(
    {
      ...uniforms,
      uField: { value: field },
      uExtent: { value: SPAN },
    },
    lakeShader,
  );
  const mesh = new T.Mesh(lakeGeometry(field), material);
  mesh.name = '天池 · 湖面';
  mesh.userData.exportColor = 0x195877;
  mesh.renderOrder = 1;
  scene.add(mesh);
  return mesh;
}
