// config.js — every tuning constant for SUNSCAR in one table: the mesa's size and seed, the four
// blocks, the sun's orbit and the heat curve, the player's body and controls, the score, the look.
// Nothing else in the game hard-codes a number that a designer would want to turn.

/** Block ids. Air is empty space; the other four are the whole palette. */
export const AIR = 0;
export const SANDSTONE = 1;
export const BASALT = 2;
export const SUN_GLASS = 3;
export const COOL_MOSS = 4;

/**
 * The four blocks, each with its look, its mining feel and the two rules the world reads from it:
 * `lightPass` (sunlight goes through it, so it casts no shade) and `cools` (it is a cooling source).
 */
export const BLOCKS = {
  [SANDSTONE]: { name: 'Sandstone', color: [0.86, 0.62, 0.42], opacity: 1, lightPass: false, cools: false, minePitch: 330, mineNoise: 1500, hard: 0.18 },
  [BASALT]: { name: 'Basalt', color: [0.17, 0.19, 0.25], opacity: 1, lightPass: false, cools: false, minePitch: 150, mineNoise: 900, hard: 0.26 },
  [SUN_GLASS]: { name: 'Sun-Glass', color: [0.98, 0.71, 0.31], opacity: 0.35, lightPass: true, cools: false, minePitch: 900, mineNoise: 2600, hard: 0.14 },
  [COOL_MOSS]: { name: 'Cool-Moss', color: [0.30, 0.95, 0.82], opacity: 1, lightPass: false, cools: true, minePitch: 620, mineNoise: 1900, hard: 0.12 },
};

/** The world: 96 x 96 columns of 64 blocks, cut into 16 x 16 columns of geometry. */
export const WORLD = {
  width: 96,
  depth: 96,
  height: 64,
  chunk: 16,
  seed: 20261129,
  /** The four plateau heights, so the mesa reads as steps with hard edges. */
  tiers: [19, 25, 31, 37],
  /** How much the map's rim rises, so nobody walks off the mesa. */
  rim: 6,
  /** How deep a canyon floor sits under the plateau that holds it. */
  canyonDepth: 26,
  /** Below this height a fall is the canyon's, not the sun's. */
  failDepth: 6,
  /** Cooling aura of Cool-Moss, in blocks. */
  mossRadius: 2,
};

/** The sun: one tilted orbit, one shadow rig, one heat curve. */
export const SUN = {
  /** Seconds for a full day at the start of a run. */
  daySeconds: 150,
  /** The night's share of that day, at 0 obelisks... */
  nightShare: 0.35,
  /** ...and at all 5. */
  minNightShare: 0.08,
  /** The orbit's tilt off the vertical, so shadows lean instead of lying straight. */
  tilt: 0.46,
  /** Distance the light rides from the player. */
  orbit: 80,
  /** Half-width of the shadow camera that follows the player. */
  shadowHalf: 40,
  shadowMap: 2048,
  /** Heat per second in full sun, before escalation. */
  heatSun: 14,
  /** Heat per second in ordinary shade. */
  heatShade: -18,
  /** Cooling while the block that shades you is basalt. */
  heatBasaltShade: -26,
  /** Cooling while Cool-Moss is at hand, whatever the light. */
  heatMoss: -30,
  /** Cooling on a night walk. */
  heatNight: -9,
  /** Each obelisk: heat gain x1.18, the day x0.88, the night a little smaller. */
  escalateHeat: 1.18,
  escalateCycle: 0.88,
  /** How far the shade ray looks before it gives up and calls it sun. */
  rayMax: 78,
  /** The lowest the sun sinks: below this the sky is night. */
  nightElevation: 0.0,
};

/** The player: a body, a camera and a feel. */
export const PLAYER = {
  radius: 0.3,
  height: 1.78,
  eye: 1.62,
  walk: 5.2,
  sprint: 8.0,
  jump: 9.0,
  gravity: 28,
  /** How long after leaving a ledge a jump still works. */
  coyote: 0.1,
  /** A lip this tall is walked over, not climbed. */
  stepUp: 1.0,
  reach: 6,
  mineSeconds: 0.18,
  /** Camera bob, walking only. */
  bobSpeed: 11,
  bobAmount: 0.05,
  /** Field of view. */
  fov: 74,
};

/** What a run is worth. */
export const SCORE = {
  moss: 25,
  obelisk: 250,
  perSecond: 1,
  finish: 500,
};

/** How many obelisks light the goal. */
export const OBELISKS = 5;

/** The look: warm sand, teal relief, brass HUD. */
export const LOOK = {
  fogNear: 58,
  fogFar: 210,
  sunColor: 0xfff0cf,
  nightColor: 0x2a3a66,
  sunbeamColor: 0xffcf8a,
  obeliskColor: 0x39f0d4,
  haze: 0xd8a877,
};

/** Keys a player can be asked to press, by one name each. */
export const KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  pause: ['Escape'],
  act: ['KeyE'],
  restart: ['KeyR'],
};
