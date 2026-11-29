// main.js — boot and the one loop. It builds the mesa, puts a body on it, and runs one state machine:
// title, play, paused, won, failed. Play reads the keys and the mouse every frame, advances the body
// and the sun in fixed 1/60 s steps, mines and places at the crosshair, lights obelisks, and keeps the
// HUD honest about the heat.
import * as THREE from 'three';
import { AIR, BASALT, COOL_MOSS, LOOK, OBELISKS, PLAYER, SANDSTONE, SCORE, SUN_GLASS, WORLD } from './config.js';
import { AudioRig } from './audio.js';
import { Hud } from './hud.js';
import { ObeliskField } from './obelisk.js';
import { Player } from './player.js';
import { SunSystem } from './sunShadow.js';
import { generateWorld } from './worldGen.js';
import { stageShot } from './shots.js';
import { VoxelWorld } from './voxelEngine.js';

const STEP = 1 / 60;
const STATE = { TITLE: 'title', PLAY: 'play', PAUSED: 'paused', WON: 'won', FAIL: 'fail' };
const HOTBAR = [SANDSTONE, BASALT, SUN_GLASS, COOL_MOSS];

const params = new URLSearchParams(window.location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const SEED = Number.isInteger(seedParam) ? seedParam : WORLD.seed;

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  powerPreference: 'high-performance',
  // A screenshot scene paints a handful of frames and stops; the buffer has to outlive them.
  preserveDrawingBuffer: params.get('shot') !== null,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(LOOK.haze, LOOK.fogNear, LOOK.fogFar);

// The block the crosshair is on: a thin brass wire box, so mining always answers where it will land.
const highlight = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006)),
  new THREE.LineBasicMaterial({ color: 0xffe2b0, transparent: true, opacity: 0.6 }),
);
highlight.visible = false;
scene.add(highlight);

const hud = new Hud();
const audio = new AudioRig();

let world = null;
let voxels = null;
let sun = null;
let obelisks = null;
let player = null;
let run = null;

// ---------------------------------------------------------------- a run

function disposeRun() {
  if (voxels !== null) voxels.dispose();
  if (sun !== null) sun.dispose();
  if (obelisks !== null) obelisks.dispose();
  voxels = null;
  sun = null;
  obelisks = null;
  player = null;
}

function buildRun(seed) {
  disposeRun();
  const data = generateWorld(seed);
  world = data;
  voxels = new VoxelWorld(data, scene, data.seed);
  sun = new SunSystem(scene, voxels);
  obelisks = new ObeliskField(scene, data.obelisks);
  player = new Player(voxels);
  player.spawn(data.spawn);
  run = {
    state: STATE.TITLE,
    time: 0,
    moss: 0,
    lit: 0,
    slot: 0,
    inventory: { [SANDSTONE]: 14, [BASALT]: 6, [SUN_GLASS]: 2, [COOL_MOSS]: 0 },
    mineProgress: 0,
    mineKey: '',
    placeCooldown: 0,
    titleSpin: 0,
    wasSunlit: false,
  };
  highlight.visible = false;
  resize();
  hud.setVisible(false);
  hud.setScreen('title');
}

// ---------------------------------------------------------------- input

const keys = new Set();
const look = { dx: 0, dy: 0 };
const held = { mine: false, place: false };
let firstGesture = false;

function gesture() {
  if (firstGesture) return;
  firstGesture = true;
  audio.start();
}

function startPlay() {
  gesture();
  run.state = STATE.PLAY;
  run.time = 0;
  run.moss = 0;
  run.lit = 0;
  run.mineProgress = 0;
  run.placeCooldown = 0;
  run.wasSunlit = false;
  player.heat = 0;
  player.hazard = null;
  player.spawn(world.spawn);
  obelisks.reset();
  sun.reset();
  hud.setVisible(true);
  hud.setScreen(null);
  hud.toast('Stay out of the light');
  if (document.pointerLockElement !== canvas) canvas.requestPointerLock();
}

function pause() {
  if (run.state !== STATE.PLAY) return;
  run.state = STATE.PAUSED;
  held.mine = false;
  held.place = false;
  hud.setScreen('paused');
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function resume() {
  if (run.state !== STATE.PAUSED) return;
  run.state = STATE.PLAY;
  hud.setScreen(null);
  if (document.pointerLockElement !== canvas) canvas.requestPointerLock();
}

function restart() {
  const seed = SEED;
  buildRun(seed);
  startPlay();
}

function scoreNow() {
  return (
    Math.floor(run.time) * SCORE.perSecond +
    run.moss * SCORE.moss +
    run.lit * SCORE.obelisk +
    (run.state === STATE.WON ? SCORE.finish : 0)
  );
}

function endRun(won, reason = '') {
  if (run.state !== STATE.PLAY) return;
  run.state = won ? STATE.WON : STATE.FAIL;
  held.mine = false;
  held.place = false;
  const score = scoreNow();
  hud.update({
    heat: player.heat,
    rate: 0,
    status: '',
    lit: run.lit,
    score,
    time: run.time,
    inventory: run.inventory,
    slots: HOTBAR,
    slot: run.slot,
    prompt: '',
    moss: 0,
    dt: 0,
  });
  hud.setScreen(won ? 'won' : 'fail', { score, time: run.time, lit: run.lit, moss: run.moss, reason });
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  audio.ending(won);
}

window.addEventListener('keydown', (event) => {
  const code = event.code;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) event.preventDefault();
  if (event.repeat) {
    keys.add(code);
    return;
  }
  keys.add(code);
  if (code === 'Escape' && run.state === STATE.PLAY) pause();
  if (code === 'KeyR' && (run.state === STATE.WON || run.state === STATE.FAIL)) restart();
  if (code === 'KeyM') audio.toggleMute();
  if (code.startsWith('Digit')) {
    const n = Number.parseInt(code.slice(5), 10);
    if (n >= 1 && n <= HOTBAR.length) run.slot = n - 1;
  }
  if (code === 'KeyE' && run.state === STATE.PLAY) tryActivate();
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

document.addEventListener('mousemove', (event) => {
  if (document.pointerLockElement === canvas) {
    look.dx += event.movementX;
    look.dy += event.movementY;
  }
});
document.addEventListener('mousedown', (event) => {
  gesture();
  if (run.state !== STATE.PLAY || document.pointerLockElement !== canvas) return;
  if (event.button === 0) held.mine = true;
  if (event.button === 2) held.place = true;
});
document.addEventListener('mouseup', (event) => {
  if (event.button === 0) held.mine = false;
  if (event.button === 2) held.place = false;
});
document.addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && run.state === STATE.PLAY) pause();
});
hud.screenEl.addEventListener('click', () => {
  if (run.state === STATE.TITLE) startPlay();
  else if (run.state === STATE.PAUSED) resume();
  else if (run.state === STATE.WON || run.state === STATE.FAIL) restart();
});

// ---------------------------------------------------------------- the world at the crosshair

const eye = new THREE.Vector3();
const aimDir = new THREE.Vector3();

function aim() {
  player.eye(eye);
  player.lookDir(aimDir);
  return voxels.raycast(eye, aimDir, PLAYER.reach);
}

function mine(hit) {
  if (hit === null || hit.id === AIR) return;
  voxels.set(hit.x, hit.y, hit.z, AIR);
  run.inventory[hit.id] = (run.inventory[hit.id] ?? 0) + 1;
  if (hit.id === COOL_MOSS) {
    run.moss += 1;
    hud.toast('+25 cool-moss');
  }
  audio.mine(hit.id);
  if (hit.y <= 1) voxels.set(hit.x, 1, hit.z, BASALT);
}

function canStandAt(x, y, z) {
  const r = PLAYER.radius;
  return !(
    x + 1 > player.pos.x - r &&
    x < player.pos.x + r &&
    z + 1 > player.pos.z - r &&
    z < player.pos.z + r &&
    y + 1 > player.pos.y &&
    y < player.pos.y + PLAYER.height
  );
}

function place(hit) {
  if (hit === null) return;
  const id = HOTBAR[run.slot];
  if ((run.inventory[id] ?? 0) <= 0) {
    hud.toast(`No ${id === SANDSTONE ? 'sandstone' : 'blocks'} left`);
    return;
  }
  const x = hit.x + hit.nx;
  const y = hit.y + hit.ny;
  const z = hit.z + hit.nz;
  if (voxels.get(x, y, z) !== AIR) return;
  if (!canStandAt(x, y, z)) return;
  voxels.set(x, y, z, id);
  run.inventory[id] -= 1;
  audio.place();
}

function tryActivate() {
  const obelisk = obelisks.nearest(player.pos, 3);
  if (obelisk === null) {
    hud.toast('No obelisk within reach');
    return;
  }
  obelisks.activate(obelisk, player.pos);
  run.lit = obelisks.litCount;
  sun.setActivated(run.lit);
  sun.pushForward(0.055);
  audio.chime(run.lit);
  hud.toast(`Obelisk ${run.lit}/${OBELISKS} — the sun climbs`);
  if (run.lit >= OBELISKS) endRun(true);
}

/** The body, its heat, the fall and the win. */
function readInput() {
  return {
    forward: keys.has('KeyW') || keys.has('ArrowUp'),
    back: keys.has('KeyS') || keys.has('ArrowDown'),
    left: keys.has('KeyA') || keys.has('ArrowLeft'),
    right: keys.has('KeyD') || keys.has('ArrowRight'),
    jump: keys.has('Space'),
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  };
}

function simulate(dt, input = readInput()) {
  player.update(dt, input, sun);
  run.time += dt;
  if (player.hazard === 'sunstroke') endRun(false, 'sunstroke');
  else if (player.hazard === 'canyon') endRun(false, 'canyon');
  else if (run.lit >= OBELISKS && run.state === STATE.PLAY) endRun(true);
}

/** Mining and placing, once a frame: mine wants a held button, place a press. */
function handleEdits(dt) {
  const hit = aim();
  if (hit !== null) {
    highlight.visible = true;
    highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
  } else {
    highlight.visible = false;
  }
  if (held.mine && hit !== null) {
    const key = `${hit.x},${hit.y},${hit.z}`;
    if (run.mineKey !== key) {
      run.mineKey = key;
      run.mineProgress = 0;
    }
    run.mineProgress += dt;
    if (run.mineProgress >= PLAYER.mineSeconds) {
      mine(hit);
      run.mineProgress = 0;
    }
  } else {
    run.mineKey = '';
    run.mineProgress = 0;
  }
  run.placeCooldown = Math.max(0, run.placeCooldown - dt);
  if (held.place && run.placeCooldown === 0) {
    place(hit);
    run.placeCooldown = 0.17;
  }
}

function statusLine() {
  if (!player.inShade) return 'SUNLIT — cooking';
  if (player.mossAura > 0) return 'Cool-Moss — cooling fast';
  if (player.shadeBlock === BASALT) return 'Basalt shade — cold rock';
  return 'In shade';
}

function updateHud(dt) {
  const prompt = obelisks.nearest(player.pos, 3) === null ? '' : 'E — light the obelisk';
  hud.update({
    heat: player.heat,
    rate: player.heatRate,
    status: statusLine(),
    lit: run.lit,
    score: scoreNow(),
    time: run.time,
    inventory: run.inventory,
    slots: HOTBAR,
    slot: run.slot,
    prompt,
    moss: player.mossAura,
    dt,
  });
  hud.drawDial({ progress: sun.dayProgress(), night: sun.night, lit: run.lit });
  audio.setHeat(player.heat, player.heatRate > 0);
  if (run.wasSunlit && player.inShade) audio.relief();
  run.wasSunlit = !player.inShade;
}

// ---------------------------------------------------------------- loop

let last = performance.now();
let accumulator = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.12);
  last = now;

  if (look.dx !== 0 || look.dy !== 0) {
    player.look(look.dx, look.dy);
    look.dx = 0;
    look.dy = 0;
  }

  if (run.state === STATE.PLAY) {
    sun.update(dt, player.pos, player.camera);
    accumulator += dt;
    let steps = 0;
    while (accumulator >= STEP && steps < 5 && run.state === STATE.PLAY) {
      simulate(STEP);
      accumulator -= STEP;
      steps += 1;
    }
    if (steps >= 5) accumulator = 0;
    if (run.state === STATE.PLAY) {
      handleEdits(dt);
      updateHud(dt);
    }
  } else if (run.state === STATE.TITLE) {
    run.titleSpin += dt * 0.09;
    player.yaw = 2.6 + Math.sin(run.titleSpin) * 0.85;
    player.pitch = -0.06;
    player.syncCamera();
    sun.update(dt * 0.7, player.pos, player.camera);
    accumulator = 0;
  } else {
    accumulator = 0;
  }

  obelisks.update(dt);
  voxels.flush(3);
  renderer.render(scene, player.camera);
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  if (player !== null) {
    player.camera.aspect = w / h;
    player.camera.updateProjectionMatrix();
  }
}

window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && run.state === STATE.PLAY) pause();
});

buildRun(SEED);

// A handle for playtests and for anyone poking at the page: ?debug=1 exposes the live run.
if (params.get('debug') === '1') {
  window.__sunscar = {
    get state() { return run.state; },
    get pos() { return { x: player.pos.x, y: player.pos.y, z: player.pos.z }; },
    get vel() { return { x: player.vel.x, y: player.vel.y, z: player.vel.z }; },
    get onGround() { return player.onGround; },
    get heat() { return player.heat; },
    get lit() { return run.lit; },
    get inventory() { return { ...run.inventory }; },
    get underfoot() { return voxels.get(Math.floor(player.pos.x), Math.floor(player.pos.y - 0.1), Math.floor(player.pos.z)); },
    setPos(x, y, z) { player.pos.set(x, y, z); player.vel.set(0, 0, 0); },
    setHeat(value) { player.heat = value; },
    look(yaw, pitch) { player.yaw = yaw; player.pitch = pitch; player.syncCamera(); },
    blockAt(x, y, z) { return voxels.get(x, y, z); },
    get sun() {
      return {
        time: sun.time,
        elevation: sun.elevation,
        dir: [sun.dir.x, sun.dir.y, sun.dir.z],
        intensity: sun.light.intensity,
        hemi: sun.hemi.intensity,
        shadowMap: renderer.shadowMap.enabled && sun.light.shadow.map !== null,
        size: sun.light.shadow.map ? sun.light.shadow.map.width : 0,
      };
    },
    groundAt(x, z) { for (let y = world.height - 1; y >= 0; y -= 1) if (voxels.get(x, y, z) !== 0) return y; return 0; },
  };
}

const shot = params.get('shot');
if (shot !== null) {
  // A screenshot scene: pose the real game, paint it, and tell the harness it is ready.
  stageShot(shot, {
    get world() { return world; },
    get voxels() { return voxels; },
    get sun() { return sun; },
    get obelisks() { return obelisks; },
    get player() { return player; },
    get run() { return run; },
    hud,
    scene,
    step: simulate,
    fail(reason) { endRun(false, reason); },
    present() {
      // Show what the crosshair has, without mining it: a scene is a still frame.
      const hit = aim();
      highlight.visible = hit !== null;
      if (hit !== null) highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      if (run.state === STATE.PLAY) updateHud(1 / 60);
      renderer.render(scene, player.camera);
    },
  });
} else {
  requestAnimationFrame(frame);
}
