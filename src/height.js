import { channelHeight } from './changRiver.js';
export const extent = 18432;
export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
export function seedRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const random = seedRandom(17177),
  table = Float32Array.from({ length: 65536 }, () => random() * 2 - 1);
export function noise(x, z) {
  const i = Math.floor(x),
    j = Math.floor(z),
    i1 = (i + 1) & 255,
    i0 = i & 255,
    j0 = (j & 255) << 8,
    j1 = ((j + 1) & 255) << 8;
  let a = x - i,
    b = z - j;
  a = a * a * (3 - 2 * a);
  b = b * b * (3 - 2 * b);
  return (
    ((1 - a) * table[j0 + i0] + a * table[j0 + i1]) * (1 - b) +
    ((1 - a) * table[j1 + i0] + a * table[j1 + i1]) * b
  );
}
// The two small basins are below the resolving power of the source DSM.
// Blend their reconstructed shores and the 26 m scarp into the measured valley.
export const silver = { x: -43, z: -5820, y: -409, rx: 42, rz: 40.75 };
export const jade = { x: 128, z: -6116, y: -454, rx: 28, rz: 24 };
export function bankDistance(p, x, z) {
  const u = (x - p.x) / p.rx,
    v = (z - p.z) / p.rz;
  return (
    (Math.hypot(u, v) - 1) * p.rx +
    noise(x * 0.121, z * 0.122) * 0.61 +
    noise(x * 0.038, z * 0.041) * (p === jade ? 2.4 : 1.1)
  );
}
function valleyFloor(x, z, h) {
  const p = z > -5990 ? silver : jade;
  const d = bankDistance(p, x, z);
  if (d > 69) return h;
  const rock = noise(x * 0.067, z * 0.062) * 1.95 + 0.57 * noise(x * 0.61, z * 0.46);
  let shelf = p.y + (d < 0 ? Math.max(-4, d * 0.6) : d * 0.24) + rock * smooth(0.2, 18, d);
  if (p === jade) {
    const wall = smooth(-6101, -6095, z + 0.88 * noise(x * 0.34, z * 0.27));
    shelf = shelf + wall * (26 - Math.max(0, d) * 0.17 + rock) * (1 - smooth(15, 38, Math.abs(x - p.x)));
  }
  return shelf + (h - shelf) * smooth(14, 69, d);
}
export function createHeight(buffer) {
  const data = new Int16Array(buffer),
    size = 1537;
  if (data.length !== size * size) throw Error('高程文件不完整');
  function raw(x, z) {
    const a = clamp(x / 24 + 768, 0, 1535.99999),
      b = clamp(z / 24 + 768, 0, 1535.99999);
    const i = a | 0,
      j = b | 0,
      p = j * size + i,
      u = a - i,
      v = b - j;
    return (
      0.25 *
      ((data[p] * (1 - u) + data[p + 1] * u) * (1 - v) +
        (data[p + size] * (1 - u) + data[p + size + 1] * u) * v)
    );
  }
  function height(x, z) {
    let h = raw(x, z);
    if (z < -5520 && z > -6320 && x > -205 && x < 325) return valleyFloor(x, z, h);
    if (Math.abs(x) > 5800 || Math.abs(z) > 5800) return h;
    const close = Math.abs(x) < 1250 && Math.abs(z) < 3600;
    const micro = close ? noise(x * 0.156, z * 0.165) * 0.9 + noise(x * 0.41, z * 0.42) * 0.32 : 0;
    const detail =
      (noise(x * 0.032, z * 0.034) * 4.6 + noise(x * 0.065, z * 0.069) * 1.9 + micro) *
      (1 - smooth(5300, 5500, Math.abs(z)));
    // Suppress micro-relief at the shoreline. Keep the breach and waterfalls
    // in their own local profile, independent of the outer slope.
    h += detail * smooth(1, 35, Math.abs(h));
    return z < -1850 && z > -3800 && x > -950 && x < 250 ? channelHeight(x, z, h) : h;
  }
  return { height, raw };
}
