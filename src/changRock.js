import * as T from 'three';
import { riverSection, LIP } from './changRiver.js';

// Use a handful of deformed stone profiles. The variation is a function of
// vertex position, so duplicate vertices along the UV seam move together.
function stoneGeometry(ledge) {
  const geometry = new T.IcosahedronGeometry(1, ledge ? 3 : 1);
  const pos = geometry.attributes.position;
  const tint = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const jitter = Math.sin(7.45 * x + 3.14 * z - 17.1 * y);
    const scale = 1 + 0.095 * jitter - 0.061 * Math.cos(y * 18.3 + x * 6.1);
    const v = y + (ledge ? 0.08 : 0.105) * (jitter + x);
    pos.setXYZ(i, x * scale + 0.08 * y, v, z * scale - 0.13 * y);
    const c = 0.65 + 0.235 * y + 0.095 * jitter;
    tint.push(c, c, c);
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
  geometry.computeVertexNormals();
  const norm = geometry.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const radial = new T.Vector3().fromBufferAttribute(pos, i).normalize();
    const v = new T.Vector3().fromBufferAttribute(norm, i).lerp(radial, 0.54).normalize();
    norm.setXYZ(i, v.x, v.y, v.z);
  }
  return geometry;
}

// Match the 2 m terrain triangles here, including on steep faces where a
// continuous height query may be several metres above the rendered surface.
function ground(height, x, z) {
  const a = Math.floor(x / 2) * 2,
    b = Math.floor(z / 2) * 2;
  const u = (x - a) * 0.5,
    v = (z - b) * 0.5;
  const h1 = height(a + 2, b),
    h2 = height(a, b + 2);
  return u + v <= 1
    ? height(a, b) * (1 - u - v) + u * h1 + v * h2
    : height(a + 2, b + 2) * (u + v - 1) + (1 - v) * h1 + (1 - u) * h2;
}

function volcanicRock(noise) {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    flatShading: false,
    roughness: 0.96,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBasalt = noise;
    shader.vertexShader =
      'varying vec3 vBasalt;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBasalt = (instanceMatrix * vec4(position,1.)).xyz;`,
      );
    shader.fragmentShader =
      'uniform sampler2D uBasalt; varying vec3 vBasalt;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        vec2 wallP = vec2(vBasalt.x*.84 + vBasalt.z*.45,
                         vBasalt.y + .08*vBasalt.x - .066*vBasalt.z);
        vec3 broadRock = texture2D(uBasalt,wallP*.00047).rgb;
        wallP.y += (broadRock.r-.5)*1.7;
        vec3 strata = texture2D(uBasalt,wallP*vec2(.001,.0042)).rgb;
        vec3 grainRock = texture2D(uBasalt,wallP*.026).rgb;
        float seam = smoothstep(.09,.39,strata.g);
        float joints = smoothstep(.12,.36,texture2D(uBasalt,wallP*vec2(.0065,.00055)).b);
        float tone = .39 + broadRock.g*.29 + strata.r*.49 + grainRock.r*.51;
        float wet = 1. - smoothstep(7.,31.,length(vBasalt.xz-vec2(-454.,-3142.)));
        diffuseColor.rgb *= mix(vec3(.59,.67,.71),vec3(.97,.76,.58),broadRock.b)
                          * tone * (.58 + .42*seam) * (.68+.32*joints) * (1. - .34*wet);
        float moss = smoothstep(.55,.82,.43*strata.r+.57*broadRock.g) * (1.-wet);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.064,.097,.029)*tone,.48*moss);
      `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
        normal = normalize(normal + .35*(grainRock-.5) + .33*(strata-.5));
      `,
        );
  };
  return material;
}

export function addStones(scene, height, random, season, noise, onTrail) {
  const group = new T.Group();
  group.name = '火山岩与崩积石';
  const gravel = stoneGeometry(false),
    ledge = stoneGeometry(true);
  const rock = volcanicRock(noise);
  const piece = new T.Object3D();
  const stones = [];
  function place(x, y, z, w, h, d, outcrop = false, moss = false) {
    piece.position.set(x, y, z);
    piece.rotation.set(
      (random() - 0.5) * 0.48,
      outcrop ? (random() - 0.5) * 0.73 : random() * 6.283,
      (random() - 0.5) * 0.39,
    );
    piece.scale.set(w, h, d);
    piece.updateMatrix();
    const color = new T.Color().setHSL(
      moss ? 0.18 : 0.066 + random() * 0.042,
      moss ? 0.29 : 0.063 + random() * 0.105,
      (outcrop ? 0.27 : 0.31) + random() * 0.19,
      T.SRGBColorSpace,
    );
    stones.push([piece.matrix.clone(), color]);
  }
  function flush(name, geometry) {
    const mesh = new T.InstancedMesh(geometry, rock, stones.length);
    stones.forEach(([m, c], i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c);
    });
    stones.length = 0;
    mesh.name = name;
    mesh.receiveShadow = mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  }

  // Interlocking fractured ledges, each rooted directly in the cliff face.
  // Locate the elevation of every ledge on a horizontal section of the wall.
  for (let i = 0; i < 430; i++) {
    const x = LIP[0] + (random() - 0.5) * 109;
    const mid = Math.abs(x - LIP[0]) < 19;
    const top = ground(height, x, -3130) - (mid ? 3.5 : 0.5);
    const base = ground(height, x, -3134);
    if (top < base + 1) continue;
    const y = base + (top - base) * random();
    let front = 3130,
      back = 3134;
    for (let k = 0; k < 8; k++) {
      const d = (front + back) * 0.5;
      if (ground(height, x, -d) > y) front = d;
      else back = d;
    }
    const r = 1.35 + random() ** 2 * (mid ? 2.1 : 5.9);
    place(x, y, -front, r * 1.37, r * (0.59 + random() * 0.48), r * (mid ? 0.48 : 0.92), true);
  }
  // The outcrop at the lip divides the stream into two unequal falls.
  place(
    LIP[0] - 1.5,
    ground(height, LIP[0] - 1.5, LIP[2] + 1.08) - 0.12,
    LIP[2] + 1.08,
    2.35,
    3.97,
    3.21,
    true,
  );
  flush('瀑口 · 节理岩壁', ledge);
  for (let i = 0; i < 1800; i++) {
    const d = Math.round(i < 675 ? 3136 + random() * 130 : 2050 + random() * 1405);
    const { x, y, w } = riverSection(d);
    const offset = w + (i < 675 ? random() ** 2 * 45 : random() ** 3 * 72) - 2;
    const xx = x + offset * (random() < 0.5 ? -1 : 1);
    const h = ground(height, xx, -d);
    if (h < y - 1.3 || Math.abs(d - 3132) < 4) continue;
    const r = 0.24 + random() ** 3 * (i < 675 ? 2.64 : 2.12);
    if (onTrail?.(xx, -d, 1.55 * r + 0.55) != null) continue;
    const grade = Math.abs(ground(height, xx + 2, -d) - h) + Math.abs(ground(height, xx, 2 - d) - h);
    if (grade > 2.3 && h > y + 6) continue;
    place(
      xx,
      h - r * 0.47,
      -d,
      r,
      r * (0.6 + random() * 0.7),
      r * 0.91,
      false,
      offset > w + 8 && h < y + 2 && random() < 0.07,
    );
  }
  flush('河槽与潭边 · 砾石', gravel);
  // Break the continuous downstream waterline with half-submerged blocks
  // and patches of grey-brown gravel. Use a separate stream for this detail
  // to leave the summit scree distribution unchanged.
  let state = 48301;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const riverStones = new T.InstancedMesh(stoneGeometry(false), rock, 1740);
  let count = 0;
  for (let i = 0; i < 1740; i++) {
    const d = 3180 + rand() * 428;
    const { x, w, y } = riverSection(d);
    const r = 0.23 + rand() ** 2 * (d < 3340 ? 1.86 : 1.14);
    const inner = i % 7 === 0;
    const offset = inner ? rand() * w * 0.77 : w - 2.1 + rand() ** 2 * 7.1;
    const xx = x + (rand() > 0.5 ? offset : -offset);
    if (onTrail?.(xx, -d, 1.45 * r + 0.52) != null) continue;
    const bed = ground(height, xx, -d);
    if (bed > y + 4.5 || bed < y - 2.1) continue;
    piece.position.set(xx, bed - r * (inner ? 0.07 : 0.32), -d);
    piece.rotation.set((rand() - 0.5) * 0.64, rand() * 6.28, (rand() - 0.5) * 0.48);
    piece.scale.set(r * 1.06, r * (inner ? 1.29 : 0.62 + rand() * 0.28), r * 0.91);
    piece.updateMatrix();
    riverStones.setMatrixAt(count, piece.matrix);
    const tint = new T.Color().setHSL(
      0.059 + rand() * 0.039,
      0.089 + rand() * 0.083,
      (inner ? 0.23 : 0.35) + rand() * 0.175,
      T.SRGBColorSpace,
    );
    riverStones.setColorAt(count++, tint);
  }
  riverStones.count = count;
  riverStones.name = '二道白河 · 浅滩与湿砾岸';
  riverStones.receiveShadow = true;
  group.add(riverStones);
  for (let i = 0; i < 770; i++) {
    const x = 715 + random() * 160,
      z = -2227 + 48 * random();
    const dist = Math.abs(z + 2206);
    if (x > 735 && x < 866 && dist < (x < 762 ? 6.3 : 3.85)) continue;
    const r = 0.115 + random() ** 3 * 1.55;
    place(
      x,
      ground(height, x, z) - r * 0.26,
      z,
      r,
      r * (0.52 + random() * 0.8),
      r * 0.82,
      false,
      random() < 0.08,
    );
  }
  const talus = flush('观景台 · 火山碎石', gravel);
  scene.add(group);
  const centre = new T.Vector3(785, 449, -2206);
  return (camera) => {
    group.visible = camera.position.z < -400 && Math.abs(camera.position.x) < 3000;
    talus.visible = camera.position.distanceToSquared(centre) < 1800 ** 2;
    rock.color.setScalar(1 + 0.6 * season.value);
  };
}
