// shots.js — the four stills behind ?shot=cover|title|bridge|fail. Each one poses the real game: it
// builds out of the same blocks the player has, sets the sun where the frame needs it, steps the real
// rules for a moment, paints, and sets window.__shotReady. Same seed, same frame.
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

/** Step the sun alone, so its direction is right even when the body may not be stepped again. */
function cosmos(ctx, seconds) {
  for (let t = 0; t < seconds; t += STEP) ctx.sun.update(STEP, ctx.player.pos, ctx.player.camera);
  ctx.voxels.flush(200);
}

/**
 * The ledge every scene stands on: a shelf where the ground falls away into a wide chasm five or
 * so blocks ahead, with an obelisk standing in that same direction. Looking along it puts the drop,
 * its far wall and the obelisk in one frame instead of a slit under the feet.
 */
function chasmVista(world) {
  let best = null;
  for (let z = 10; z < world.depth - 10; z += 1) {
    for (let x = 10; x < world.width - 10; x += 1) {
      const gy = topSolid(world, x, z);
      if (gy < 30) continue;
      let open = true;
      for (let y = gy + 1; y <= gy + 5 && open; y += 1) if (world.sample(x, y, z) !== AIR) open = false;
      if (!open) continue;
      // Only the four square directions: a canopy, a span and a frame all line up with the world, and
      // the drop is what the eye reads, not the angle it is seen from.
      for (const [vx, vz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        let run = 0;
        let widest = 0;
        let start = -1;
        let deepest = 0;
        for (let d = 1; d <= 22; d += 1) {
          const g = topSolid(world, Math.round(x + vx * d), Math.round(z + vz * d));
          if (g < gy - 9) {
            if (start < 0) start = d;
            run += 1;
            widest = Math.max(widest, run);
            deepest = Math.max(deepest, gy - g);
          } else run = 0;
        }
        if (widest < 5 || start < 3 || start > 9) continue;
        let site = null;
        let viewDist = 0;
        let cos = 0;
        for (const candidate of world.obelisks) {
          const ddx = candidate.x - x;
          const ddz = candidate.z - z;
          const dist = Math.hypot(ddx, ddz);
          if (dist < 9 || dist > 30) continue;
          const c = (ddx * vx + ddz * vz) / dist;
          if (c < 0.92) continue;
          if (site === null || dist < viewDist) {
            site = candidate;
            viewDist = dist;
            cos = c;
          }
        }
        if (site === null) continue;
        let clear = true;
        for (let d = 1; d <= 20 && clear; d += 1) {
          if (world.sample(Math.round(x + vx * d), gy + 2, Math.round(z + vz * d)) !== AIR) clear = false;
        }
        if (!clear) continue;
        const score = widest * 4 + deepest + cos * 10 - Math.abs(start - 6) * 4 - (viewDist > 24 ? 6 : 0);
        if (best === null || score > best.score) best = { x, z, gy, vx, vz, widest, deepest, start, site, score };
      }
    }
  }
  return best;
}

/**
 * A canopy the player built: a five-by-five sandstone deck, a missing block overhead, basalt legs
 * wherever the ground is close enough to reach, and amber panes along one edge.
 */
function canopy(ctx, cx, cz, deckY, dir, r = 1) {
  const edge = { x: dir.x >= 0 ? r : -r, z: dir.z >= 0 ? r : -r };
  const alongX = Math.abs(dir.x) >= Math.abs(dir.z);
  for (let dz = -r; dz <= r; dz += 1) {
    for (let dx = -r; dx <= r; dx += 1) {
      if (dx === r && dz === -r) continue; // the hole the sun finds, over the open edge
      // amber along the edge over the view, so the deck carries a line of light
      const pane = alongX ? dx === edge.x : dz === edge.z;
      ctx.voxels.set(cx + dx, deckY, cz + dz, pane ? SUN_GLASS : SANDSTONE);
    }
  }
  for (const [dx, dz] of [[-r, -r], [r, -r], [-r, r], [r, r]]) {
    const base = topSolid(ctx.world, cx + dx, cz + dz);
    if (deckY - 1 - base > 4) continue; // over the void: no leg to stand on
    for (let y = base + 1; y < deckY; y += 1) ctx.voxels.set(cx + dx, y, cz + dz, BASALT);
  }
}

/** How far ahead the ground gives way to the chasm. */
function firstDrop(world, x, z, gy, vx, vz) {
  for (let d = 1; d <= 16; d += 1) {
    if (topSolid(world, Math.round(x + vx * d), Math.round(z + vz * d)) < gy - 6) return d;
  }
  return 6;
}

/** A three-wide stone span walked out over the chasm along a direction, from one step behind the lip. */
function spanOut(ctx, x, z, gy, vx, vz, from, to) {
  const alongX = vx !== 0;
  for (let i = from; i <= to; i += 1) {
    const cx = Math.round(x + vx * i);
    const cz = Math.round(z + vz * i);
    for (let w = -1; w <= 1; w += 1) {
      const bx = cx + (alongX ? 0 : w);
      const bz = cz + (alongX ? w : 0);
      // a basalt kerb down both edges: a built span reads against the rock it crosses
      ctx.voxels.set(bx, gy + 1, bz, w === 0 ? SANDSTONE : BASALT);
      ctx.voxels.set(bx, gy, bz, i <= 2 ? BASALT : SANDSTONE);
    }
  }
}

/** Give the run the numbers a body would have earned by the time the frame is taken. */
function earn(ctx, { time, moss = 0, lit = 0, sandstone = 14, basalt = 6, glass = 2, cool = 0, slot = 0 }) {
  ctx.run.time = time;
  ctx.run.moss = moss;
  ctx.run.lit = lit;
  ctx.run.inventory[SANDSTONE] = sandstone;
  ctx.run.inventory[BASALT] = basalt;
  ctx.run.inventory[SUN_GLASS] = glass;
  ctx.run.inventory[COOL_MOSS] = cool;
  ctx.run.slot = slot;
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

  const vista = chasmVista(ctx.world);
  const light = (site) => ctx.obelisks.obelisks.find((o) => o.site === site) ?? ctx.obelisks.obelisks[0];

  if (name === 'title') {
    // The name, the one-line twist and the controls, over a chasm with an obelisk burning across it.
    stand(ctx, vista.x, vista.z);
    ctx.sun.time = 0.12;
    ctx.obelisks.activate(light(vista.site));
    ctx.sun.setActivated(1);
    cosmos(ctx, 1.2);
    lookAt(ctx, vista.site.x, vista.site.y + 1.4, vista.site.z);
    ctx.player.yaw -= 0.2; // park the beam off the middle, where the panel sits
    ctx.player.syncCamera();
    earn(ctx, { time: 0, moss: 0, lit: 0 });
    ctx.hud.setVisible(false);
    ctx.hud.setScreen('title');
    present(ctx);
    return;
  }

  if (name === 'cover') {
    // Mid-run: under a canopy the player built, on the ledge of a sunlit chasm, an oasis obelisk lit
    // across it. Full HUD, heat falling, the deck overhead and its legs at the frame's edges.
    const { x, z, gy, vx, vz, site } = vista;
    const deck = gy + 3;
    canopy(ctx, x, z, deck, { x: vx, z: vz });
    // At the deck's open edge, not its middle: the ceiling stays overhead, the front legs frame the
    // view, and the ledge under the feet does not swallow half the frame.
    ctx.player.pos.set(x + 0.5 - vx * 0.9, gy + 1, z + 0.5 - vz * 0.9);
    ctx.player.vel.set(0, 0, 0);
    ctx.player.syncCamera();
    ctx.sun.time = 0.28;
    ctx.obelisks.activate(light(site));
    ctx.sun.setActivated(1);
    settle(ctx, 1.1);
    lookAt(ctx, site.x, site.y, site.z);
    ctx.player.syncCamera();
    earn(ctx, { time: 143, moss: 4, lit: 1, sandstone: 8, basalt: 4, glass: 3, cool: 2, slot: 2 });
    ctx.player.heat = 52;
    ctx.player.heatRate = -18;
    ctx.player.inShade = true;
    ctx.player.shadeBlock = SANDSTONE;
    present(ctx);
    return;
  }

  if (name === 'bridge') {
    // Building in the open: a stone span half out over the chasm, the sun three hours around the dial
    // from the cover shot, heat climbing, the block under the crosshair the next one to go in.
    const { x, z, gy, vx, vz } = vista;
    // From one step behind the lip out over the chasm, the last two rows still going in.
    const edge = firstDrop(ctx.world, x, z, gy, vx, vz);
    spanOut(ctx, x, z, gy, vx, vz, edge - 1, edge + 9);
    const tip = edge + 9;
    ctx.voxels.set(Math.round(x + vx * tip) + (vx ? 0 : -1), gy + 1, Math.round(z + vz * tip) + (vx ? -1 : 0), AIR);
    ctx.voxels.set(Math.round(x + vx * tip) + (vx ? 0 : 1), gy + 1, Math.round(z + vz * tip) + (vx ? 1 : 0), AIR);
    // Stand up on a block set down beside the work, the way a builder does: from two blocks up the
    // drop opens on both sides of the span and the far wall is under it.
    const px = x + Math.round(-vz * 4);
    const pz = z + Math.round(vx * 4);
    const base = topSolid(ctx.world, px, pz);
    ctx.voxels.set(px, base + 1, pz, BASALT);
    ctx.voxels.set(px, base + 2, pz, BASALT);
    ctx.player.pos.set(px + 0.5, base + 3, pz + 0.5);
    ctx.player.vel.set(0, 0, 0);
    ctx.player.syncCamera();
    ctx.sun.time = 0.5;
    settle(ctx, 1.0);
    lookAt(ctx, x + vx * (edge + 4) + 0.5, gy + 1.3, z + vz * (edge + 4) + 0.5);
    ctx.player.syncCamera();
    earn(ctx, { time: 96, moss: 3, lit: 0, sandstone: 11, basalt: 6, glass: 2, cool: 1, slot: 0 });
    ctx.player.heat = 68;
    ctx.player.heatRate = 16;
    ctx.player.inShade = false;
    present(ctx);
    return;
  }

  // fail: the run ended the way most of them end. Same ledge, the sun down, the gauge full, the
  // panel over it with the score and the way back in.
  const { x, z, gy, vx, vz } = vista;
  const edge = firstDrop(ctx.world, x, z, gy, vx, vz);
  spanOut(ctx, x, z, gy, vx, vz, edge - 1, edge + 4);
  ctx.player.pos.set(x + 0.5, gy + 1, z + 0.5);
  ctx.player.vel.set(0, 0, 0);
  ctx.player.syncCamera();
  ctx.sun.time = 0.56;
  settle(ctx, 0.8);
  ctx.player.yaw = Math.atan2(-vx, -vz) + 0.42;
  ctx.player.pitch = 0.2;
  ctx.player.syncCamera();
  earn(ctx, { time: 187, moss: 6, lit: 2, sandstone: 5, basalt: 3, glass: 1, cool: 2, slot: 0 });
  ctx.player.heat = 100;
  ctx.player.heatRate = 16;
  ctx.player.inShade = false;
  ctx.fail('sunstroke');
  present(ctx);
}
