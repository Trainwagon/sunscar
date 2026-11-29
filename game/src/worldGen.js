// worldGen.js — the mesa, built once from a seed: stepped terracotta plateaus with hard edges, two
// meandering canyons and a cross chasm cut into them, caves under the plateaus reached down the walls
// and through sinkholes, Cool-Moss in the deep shade, sun-glass lenses married into the strata, five
// obelisk basins on plateaus of their own, and a spawn under a rock shelf on a plateau edge.
import { AIR, BASALT, COOL_MOSS, SANDSTONE, SUN_GLASS, WORLD } from './config.js';
import { createRng, fbm2, fbm3, hash3, intBetween, valueNoise2 } from './random.js';

/** One world, as a flat block array plus the handful of facts the game needs to talk about it. */
export function generateWorld(seed = WORLD.seed) {
  const W = WORLD.width;
  const D = WORLD.depth;
  const H = WORLD.height;
  const blocks = new Uint8Array(W * H * D);
  const inside = (x, y, z) => x >= 0 && x < W && y >= 0 && y < H && z >= 0 && z < D;
  const at = (x, y, z) => x + W * (z + D * y);
  const get = (x, y, z) => (inside(x, y, z) ? blocks[at(x, y, z)] : y < 0 ? BASALT : AIR);
  const set = (x, y, z, id) => {
    if (inside(x, y, z)) blocks[at(x, y, z)] = id;
  };
  const fill = (x, y, z, id) => {
    if (get(x, y, z) === AIR) set(x, y, z, id);
  };
  const rng = createRng(seed ^ 0x51a7c3);

  // ---- 1. the plateau field: four tiers with hard edges, a terrace step or two inside each
  const surface = new Int32Array(W * D);
  for (let z = 0; z < D; z += 1) {
    for (let x = 0; x < W; x += 1) {
      const field = fbm2(x * 0.0195, z * 0.0195, seed, 3);
      const tier = Math.min(WORLD.tiers.length - 1, Math.floor(field * WORLD.tiers.length));
      const terrace = Math.floor(fbm2(x * 0.052 + 9.3, z * 0.052 + 2.7, seed + 5, 2) * 3);
      let h = WORLD.tiers[tier] + terrace;
      const edge = Math.min(x, z, W - 1 - x, D - 1 - z);
      if (edge < 2) h += WORLD.rim;
      surface[z * W + x] = h;
    }
  }

  // ---- 2. the strata: sandstone the default, basalt in wavy bands, bedrock at the floor
  for (let z = 0; z < D; z += 1) {
    for (let x = 0; x < W; x += 1) {
      const h = surface[z * W + x];
      const wobble = Math.round(valueNoise2(x * 0.055, z * 0.055, seed + 9) * 5);
      for (let y = 0; y < h; y += 1) {
        const band = (y + wobble) % 11;
        let id = SANDSTONE;
        if (y === 0) id = BASALT;
        else if (band < 3 && y < h - 3) id = BASALT; // bands stay under the plateau tops
        blocks[at(x, y, z)] = id;
      }
    }
  }

  // ---- 3. sun-glass lenses: amber panes married into the rock, floors and roofs that leak light
  for (let i = 0; i < 26; i += 1) {
    const x = 6 + intBetween(rng, W - 12);
    const z = 6 + intBetween(rng, D - 12);
    const h = surface[z * W + x];
    const y = Math.max(3, h - 3 - intBetween(rng, 12));
    const r = 1 + intBetween(rng, 2);
    for (let dz = -r; dz <= r; dz += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (dx * dx + dz * dz > r * r) continue;
        if (get(x + dx, y, z + dz) === SANDSTONE) set(x + dx, y, z + dz, SUN_GLASS);
      }
    }
  }

  // ---- 4. canyons: meandering chasms with an undercut, so their walls overhang
  function carveCanyon(centerOf, axis) {
    const span = axis === 'z' ? D : W;
    for (let t = 0; t < span; t += 1) {
      const center = centerOf(t);
      for (let o = -10; o <= 10; o += 1) {
        const across = Math.round(center + o);
        const x = axis === 'z' ? across : t;
        const z = axis === 'z' ? t : across;
        if (!inside(x, 0, z)) continue;
        const top = surface[z * W + x];
        const depth = WORLD.canyonDepth + Math.round((valueNoise2(x * 0.08, z * 0.08, seed + 21) - 0.5) * 10);
        const floor = Math.max(WORLD.failDepth + 2, top - depth);
        for (let y = floor; y <= top; y += 1) {
          let width = 3.7 + Math.sin(t * 0.11) * 0.9 + (valueNoise2(x * 0.19, z * 0.19, seed + 3) - 0.5) * 2.0;
          if (y > floor + 5 && y < floor + 12) width += 2.1; // the undercut the moss grows under
          if (y > top - 3) width -= 1.3; // a lip at the rim
          if (Math.abs(o) <= width) set(x, y, z, AIR);
        }
      }
    }
  }
  const canyons = [
    { axis: 'z', line: (z) => 29 + Math.sin(z * 0.083 + 1.1) * 9 + Math.sin(z * 0.031 + 0.4) * 4 },
    { axis: 'z', line: (z) => 66 + Math.sin(z * 0.072 + 3.6) * 8 + Math.sin(z * 0.027) * 3 },
    { axis: 'x', line: (x) => 48 + Math.sin(x * 0.061 + 0.6) * 10 },
  ];
  for (const c of canyons) carveCanyon(c.line, c.axis);

  // ---- 5. caves: 3D pockets under the plateaus, kept clear of the very top
  for (let z = 0; z < D; z += 1) {
    for (let x = 0; x < W; x += 1) {
      const top = surface[z * W + x];
      for (let y = 7; y < top - 3; y += 1) {
        if (blocks[at(x, y, z)] === AIR) continue;
        if (fbm3(x * 0.088, y * 0.125, z * 0.088, seed + 31, 3) > 0.607) set(x, y, z, AIR);
      }
    }
  }

  // ---- 6. sinkholes: three-wide shafts from the surface down into the caves
  for (let i = 0; i < 7; i += 1) {
    const x = 12 + intBetween(rng, W - 24);
    const z = 12 + intBetween(rng, D - 24);
    const top = surface[z * W + x];
    const bottom = 9 + intBetween(rng, 5);
    for (let y = bottom; y <= top + 1; y += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx * dx + dz * dz > 2) continue;
          set(x + dx, y, z + dz, AIR);
        }
      }
    }
  }

  // ---- 7. Cool-Moss: teal crust on deep floors and under overhanging ceilings
  for (let z = 0; z < D; z += 1) {
    for (let x = 0; x < W; x += 1) {
      const top = surface[z * W + x];
      for (let y = 3; y < top - 4; y += 1) {
        if (blocks[at(x, y, z)] !== AIR) continue;
        const below = get(x, y - 1, z);
        const deep = y < top - 7;
        if (!deep) continue;
        const roll = hash3(x, y, z, seed + 77);
        if (below === SANDSTONE || below === BASALT) {
          if (roll > 0.8) {
            set(x, y - 1, z, COOL_MOSS);
            continue;
          }
        }
        const above = get(x, y + 1, z);
        if ((above === SANDSTONE || above === BASALT) && roll < 0.07) set(x, y + 1, z, COOL_MOSS);
      }
    }
  }

  // ---- 8. the five obelisk basins, each on its own plateau, with shade beside the pedestal
  const obelisks = [];
  const clampX = (v) => Math.max(3, Math.min(W - 4, v));
  const clampZ = (v) => Math.max(3, Math.min(D - 4, v));
  for (let k = 0; k < 5; k += 1) {
    const angle = k * ((Math.PI * 2) / 5) + 0.62;
    const radius = 30 + (k % 2 === 0 ? 0 : 7);
    const cx = clampX(Math.round(W / 2 + Math.cos(angle) * radius));
    const cz = clampZ(Math.round(D / 2 + Math.sin(angle) * radius));
    let top = 0;
    for (let dz = -6; dz <= 6; dz += 1) {
      for (let dx = -6; dx <= 6; dx += 1) {
        if (!inside(cx + dx, 0, cz + dz)) continue;
        top = Math.max(top, surface[(cz + dz) * W + cx + dx]);
      }
    }
    const floorY = top - 1;
    for (let dz = -6; dz <= 6; dz += 1) {
      for (let dx = -6; dx <= 6; dx += 1) {
        if (dx * dx + dz * dz > 32) continue;
        const x = cx + dx;
        const z = cz + dz;
        if (!inside(x, 0, z)) continue;
        for (let y = floorY + 1; y <= floorY + 7; y += 1) set(x, y, z, AIR);
        for (let y = floorY - 3; y <= floorY; y += 1) fill(x, y, z, SANDSTONE);
      }
    }
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let y = floorY; y <= floorY + 2; y += 1) set(cx + dx, y, cz + dz, BASALT);
      }
    }
    const shelfX = clampX(cx + 5);
    for (let dz = -2; dz <= 2; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) set(clampX(shelfX + dx), floorY + 5, clampZ(cz + dz), SANDSTONE);
      set(clampX(shelfX + 1), floorY + 3, clampZ(cz + dz), BASALT);
      set(clampX(shelfX + 1), floorY + 4, clampZ(cz + dz), BASALT);
    }
    obelisks.push({ x: cx + 0.5, y: floorY + 3, z: cz + 0.5, floorY });
  }

  // ---- 9. rock bridges: a walkable span over each chasm, so no obelisk needs a leap of faith
  function bridge(axis, along) {
    const canyon = canyons.find((c) => c.axis === axis);
    if (!canyon) return;
    const center = Math.round(canyon.line(along));
    let deck = 0;
    for (const end of [center - 8, center + 8]) {
      const x = axis === 'z' ? end : along;
      const z = axis === 'z' ? along : end;
      if (inside(x, 0, z)) deck = Math.max(deck, surface[z * W + x]);
    }
    if (deck < 2) return;
    for (let o = -9; o <= 9; o += 1) {
      for (let w = -1; w <= 1; w += 1) {
        const x = axis === 'z' ? center + o : along + w;
        const z = axis === 'z' ? along + w : center + o;
        set(x, deck, z, SANDSTONE);
        set(x, deck - 1, z, SANDSTONE);
      }
    }
  }
  bridge('z', 20);
  bridge('z', 74);
  bridge('x', 22);
  bridge('x', 76);

  // ---- 10. spawn: a plateau edge near the middle, with a rock shelf to stand under
  const topSolid = (x, z) => {
    for (let y = H - 1; y >= 0; y -= 1) if (blocks[at(x, y, z)] !== AIR) return y;
    return 0;
  };
  let spawnX = Math.floor(W / 2);
  let spawnZ = Math.floor(D / 2) + 8;
  let best = -1;
  for (let z = 14; z < D - 14; z += 2) {
    for (let x = 14; x < W - 14; x += 2) {
      const top = topSolid(x, z);
      if (top < 24) continue;
      const drop = Math.abs(top - topSolid(x + 9, z)) + Math.abs(top - topSolid(x, z + 9));
      const middle = Math.abs(x - W / 2) + Math.abs(z - D / 2);
      const score = drop * 2 - middle * 0.35;
      if (drop >= 5 && score > best) {
        best = score;
        spawnX = x;
        spawnZ = z;
      }
    }
  }
  const groundY = topSolid(spawnX, spawnZ);
  for (let y = groundY + 1; y <= groundY + 7; y += 1) set(spawnX, y, spawnZ, AIR);
  for (let y = groundY + 1; y <= groundY + 4; y += 1) set(spawnX + 1, y, spawnZ, AIR);
  // The shelf: five by five of sandstone on basalt legs, four blocks off the spawn, in shade.
  const shelfX = Math.max(3, spawnX - 4);
  const shelfZ = spawnZ;
  for (let dz = -2; dz <= 2; dz += 1) {
    for (let dx = -2; dx <= 2; dx += 1) set(shelfX + dx, groundY + 4, shelfZ + dz, SANDSTONE);
  }
  for (const dz of [-2, 2]) {
    for (let y = groundY + 1; y <= groundY + 3; y += 1) {
      set(shelfX - 2, y, shelfZ + dz, BASALT);
      set(shelfX + 2, y, shelfZ + dz, BASALT);
    }
  }

  return {
    blocks,
    width: W,
    depth: D,
    height: H,
    seed,
    surface,
    spawn: { x: spawnX + 0.5, y: groundY + 1, z: spawnZ + 0.5, yaw: Math.PI / 2 },
    obelisks,
    /** A read-only sample, handy for tests and for the screenshot scenes. */
    sample: (x, y, z) => get(x, y, z),
  };
}
