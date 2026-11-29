// random.js — the seeded PRNG and the value-noise helpers the mesa is built from. One seed gives one
// world, on every machine: no Math.random, no clock, no floating-point order to worry about beyond
// the arithmetic itself.

/** mulberry32: a 32-bit PRNG, fast and good enough for terrain, returning 0..1. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A named generator: `createRng(seed)` returns next() in 0..1. */
export function createRng(seed) {
  return mulberry32(seed >>> 0);
}

/** A whole number in [0, n) from a generator. */
export function intBetween(rng, n) {
  return Math.min(n - 1, Math.floor(rng() * n));
}

/** A stable 0..1 hash of two integers: the same cell always gets the same value. */
export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** A stable 0..1 hash of three integers. */
export function hash3(x, y, z, seed = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 1440670447) + Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 15;
  h = Math.imul(h, 668265263);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smoothstep, for softening noise between cells. */
export function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

/** Value noise on a 2D lattice, smoothly interpolated, in 0..1. */
export function valueNoise2(x, y, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smoothstep(x - xi);
  const v = smoothstep(y - yi);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Value noise on a 3D lattice, in 0..1. */
export function valueNoise3(x, y, z, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = smoothstep(x - xi);
  const v = smoothstep(y - yi);
  const w = smoothstep(z - zi);
  const lerp = (p, q, t) => p * (1 - t) + q * t;
  const corners = (k) => {
    const a = hash3(xi, yi, zi + k, seed);
    const b = hash3(xi + 1, yi, zi + k, seed);
    const c = hash3(xi, yi + 1, zi + k, seed);
    const d = hash3(xi + 1, yi + 1, zi + k, seed);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  };
  return lerp(corners(0), corners(1), w);
}

/** Fractal value noise, 2D, in 0..1: a few octaves at halving strength. */
export function fbm2(x, y, seed = 0, octaves = 4) {
  let sum = 0;
  let norm = 0;
  let amp = 0.5;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise2(fx, fy, seed + i * 101) * amp;
    norm += amp;
    amp *= 0.5;
    fx = fx * 2.03 + 7.1;
    fy = fy * 2.01 + 3.7;
  }
  return sum / norm;
}

/** Fractal value noise, 3D, in 0..1. */
export function fbm3(x, y, z, seed = 0, octaves = 3) {
  let sum = 0;
  let norm = 0;
  let amp = 0.5;
  let fx = x;
  let fy = y;
  let fz = z;
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise3(fx, fy, fz, seed + i * 131) * amp;
    norm += amp;
    amp *= 0.5;
    fx = fx * 2.02 + 5.3;
    fy = fy * 2.04 + 1.9;
    fz = fz * 1.99 + 8.7;
  }
  return sum / norm;
}
