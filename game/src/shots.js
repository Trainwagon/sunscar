// shots.js — the four screenshot scenes behind ?shot=title|sunlit|canopy|obelisk. Each one poses the
// camera on the real mesa, builds the thing the picture is about out of real blocks, steps the real
// rules forward with a fixed step, paints, and sets window.__shotReady. Same seed, same frame.
import { AIR, BASALT, COOL_MOSS, PLAYER, SANDSTONE, SUN_GLASS } from './config.js';

const STEP = 1 / 60;
const EMPTY = { forward: false, back: false, left: false, right: false, jump: false, sprint: false };

/** The highest solid block in a column. */
function topSolid(world, x, z) {
  for (let y = world.height - 1; y >= 0; y -= 1) if (world.sample(x, y, z) !== AIR) return y;
  return 0;
}

/** Stand a body on a column's surface. */
function stand(ctx, x, z) {
  ctx.player.pos.set(x + 0.5, topSolid(ctx.world, x, z) + 1, z + 0.5);
  ctx.player.vel.set(0, 0, 0);
  ctx.player.syncCamera();
}

/** Look from the eye at a point in the world. */
function lookAt(ctx, x, y, z) {
  const p = ctx.player.pos;
  const dx = x - p.x;
  const dy = y - (p.y + PLAYER.eye);
  const dz = z - p.z;
  ctx.player.yaw = Math.atan2(-dx, -dz);
  ctx.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  ctx.player.syncCamera();
}

/** Run the real rules for a while: gravity, the sun, the shadow rig, the shafts. No input. */
function settle(ctx, seconds) {
  for (let t = 0; t < seconds; t += STEP) {
    ctx.sun.update(STEP, ctx.player.pos, ctx.player.camera);
    ctx.step(STEP, EMPTY);
  }
  ctx.voxels.flush(200);
}

/**
 * A patch of ground flat enough to build on: the middle of a square whose highest and lowest columns
 * differ by one block at most, as near the middle of the mesa as the search can find.
 */
function flatSpot(world, radius = 5) {
  let best = { x: 34, z: 46, spread: 99 };
  for (let z = 16; z < world.depth - 16; z += 2) {
    for (let x = 16; x < world.width - 16; x += 2) {
      let low = 99;
      let high = 0;
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const y = topSolid(world, x + dx, z + dz);
          if (y < low) low = y;
          if (y > high) high = y;
        }
      }
      const spread = high - low;
      const middle = Math.abs(x - world.width / 2) + Math.abs(z - world.depth / 2);
      const score = spread * 10 + middle * 0.2;
      const bestScore = best.spread * 10;
      if (score < bestScore) best = { x, z, spread };
    }
  }
  return best;
}

/** The highest ground column in a box. */
function highGround(world, x0, x1, z0, z1) {
  let best = { x: x0, z: z0, y: -1 };
  for (let z = z0; z <= z1; z += 2) {
    for (let x = x0; x <= x1; x += 2) {
      const y = topSolid(world, x, z);
      if (y > best.y) best = { x, z, y };
    }
  }
  return best;
}

/** A stone shade shelter: a five-by-five deck on four basalt legs, one block missing overhead. */
function shelter(ctx, cx, cz, deckY, holeDx = 0, holeDz = 0) {
  const floor = deckY - 4;
  for (let dz = -2; dz <= 2; dz += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      // level the floor to four under the deck, so the hole is always four up from it
      const base = topSolid(ctx.world, cx + dx, cz + dz);
      for (let y = base + 1; y <= floor; y += 1) ctx.voxels.set(cx + dx, y, cz + dz, SANDSTONE);
      if (dx === holeDx && dz === holeDz) continue;
      ctx.voxels.set(cx + dx, deckY, cz + dz, SANDSTONE);
    }
  }
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    for (let y = floor + 1; y < deckY; y += 1) ctx.voxels.set(cx + dx, y, cz + dz, BASALT);
  }
}

/** The vista both the title and the sunlit shot stand on: high ground with the mesa falling away. */
function vista(ctx) {
  const spot = highGround(ctx.world, 44, 62, 28, 46);
  stand(ctx, spot.x, spot.z);
  return spot;
}

/**
 * Paint the scene, then keep painting: the frame is posed and still, and a live canvas is what a
 * capture takes. After four frames the harness is told it is ready.
 */
function present(ctx) {
  let painted = 0;
  const paint = () => {
    ctx.present();
    painted += 1;
    if (painted === 4) window.__shotReady = true;
    requestAnimationFrame(paint);
  };
  requestAnimationFrame(paint);
}

export function stageShot(name, ctx) {
  ctx.run.state = 'play';
  ctx.hud.setVisible(true);
  ctx.hud.setScreen(null);
  ctx.player.heat = 0;
  ctx.player.hazard = null;

  if (name === 'title') {
    vista(ctx);
    ctx.sun.time = 0.1;
    ctx.player.yaw = 2.95;
    ctx.player.pitch = 0.01;
    ctx.player.syncCamera();
    settle(ctx, 0.6);
    ctx.player.yaw = 2.95;
    ctx.player.pitch = 0.01;
    ctx.player.syncCamera();
    ctx.hud.setVisible(false);
    ctx.hud.setScreen('title');
    present(ctx);
    return;
  }

  if (name === 'sunlit') {
    // Dawn-light on the plateau: long shadows, a hot body, and a shade shelter with a hole in its
    // roof, the sun standing a golden shaft inside it.
    const spot = vista(ctx);
    const ground = topSolid(ctx.world, spot.x, spot.z);
    const sx = spot.x - 7;
    const sz = spot.z - 2;
    const deck = ground + 3;
    shelter(ctx, sx, sz, deck, -2, 0); // the hole at the near edge, where the camera can see the shaft
    ctx.sun.time = 0.14;
    settle(ctx, 1.5);
    lookAt(ctx, sx - 1.2, deck + 0.4, sz + 0.5);
    ctx.run.time = 47;
    ctx.run.moss = 2;
    ctx.player.heat = 74;
    ctx.run.inventory[SANDSTONE] = 9;
    ctx.run.inventory[BASALT] = 5;
    ctx.run.inventory[SUN_GLASS] = 3;
    ctx.player.heatRate = 14;
    ctx.player.inShade = false;
    present(ctx);
    return;
  }

  if (name === 'canopy') {
    // A canopy the player built: a stone deck on four basalt legs, amber panes at its far edge, the
    // body standing under it and cooling, the mesa open beyond. The panes glow: light comes through.
    const spot = flatSpot(ctx.world, 5);
    const gx = spot.x;
    const gz = spot.z;
    const gy = topSolid(ctx.world, gx, gz);
    const deck = gy + 4;
    for (let dz = -2; dz <= 2; dz += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const pane = dx >= 1;
        ctx.voxels.set(gx + dx, deck, gz + dz, pane ? SUN_GLASS : SANDSTONE);
      }
    }
    for (const [px, pz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
      for (let y = topSolid(ctx.world, gx + px, gz + pz) + 1; y < deck; y += 1) ctx.voxels.set(gx + px, y, gz + pz, BASALT);
    }
    // Stand under the near edge of the deck, in its shade, looking out through the legs: the amber
    // panes overhead, the pillars, and the mesa burning beyond.
    // The sun stands behind the canopy, so its shade reaches out toward the camera: stand there, in
    // it, and look back at the stone that keeps you cool.
    ctx.player.pos.set(gx - 4.5, gy + 1, gz - 1.5);
    ctx.player.vel.set(0, 0, 0);
    ctx.player.syncCamera();
    ctx.sun.time = 0.3;
    settle(ctx, 1.0);
    lookAt(ctx, gx + 0.5, deck - 0.4, gz + 0.5);
    settle(ctx, 0.2);
    lookAt(ctx, gx + 0.5, deck - 0.2, gz + 0.5);
    ctx.run.time = 88;
    ctx.run.moss = 5;
    ctx.run.inventory[SANDSTONE] = 7;
    ctx.run.inventory[BASALT] = 6;
    ctx.run.inventory[SUN_GLASS] = 3;
    ctx.run.inventory[COOL_MOSS] = 2;
    ctx.run.slot = 2;
    ctx.player.heat = 47;
    ctx.player.heatRate = -26;
    ctx.player.inShade = true;
    ctx.player.shadeBlock = SANDSTONE;
    present(ctx);
    return;
  }

  // obelisk: the first one lit, its beam in the sky, the HUD counting it. The camera stands in the
  // basin, on its flat floor, a few paces back from the pedestal.
  const site = ctx.world.obelisks[0];
  const cx = Math.floor(site.x);
  const cz = Math.floor(site.z);
  stand(ctx, cx - 4, cz + 3);
  ctx.sun.time = 0.2;
  settle(ctx, 0.4);
  const first = ctx.obelisks.obelisks[0];
  ctx.obelisks.activate(first);
  ctx.sun.setActivated(1);
  ctx.sun.time = 0.2;
  ctx.run.lit = 1;
  ctx.run.time = 96;
  ctx.run.moss = 4;
  ctx.run.inventory[COOL_MOSS] = 2;
  ctx.player.heat = 34;
  ctx.player.heatRate = -18;
  ctx.player.inShade = true;
  settle(ctx, 0.9);
  lookAt(ctx, site.x, site.y + 2.6, site.z);
  present(ctx);
}
