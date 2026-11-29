// sunShadow.js — the sky and the thing that kills you. The sun rides one tilted arc, drives a tight
// shadow rig that follows the player, paints the sky by how high it stands, and answers the only
// question heat cares about: is there rock between this eye and the sun? Golden shafts mark the holes
// a roof has in it, and every lit obelisk pushes the sun higher and faster.
import * as THREE from 'three';
import { LOOK, OBELISKS, SUN } from './config.js';
import { isOpaque } from './voxelEngine.js';

/** The sky: a gradient dome with a warm glow around the sun, drawn behind everything. */
const SKY_VERTEX = `
varying vec3 vWorld;
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAGMENT = `
uniform vec3 topColor;
uniform vec3 horizonColor;
uniform vec3 glowColor;
uniform vec3 sunDir;
varying vec3 vWorld;
void main() {
  vec3 d = normalize(vWorld - cameraPosition);
  float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 c = mix(horizonColor, topColor, pow(h, 1.35));
  float glow = pow(max(dot(d, normalize(sunDir)), 0.0), 28.0);
  c += glowColor * glow * 0.85;
  // The renderer hands colours over in linear space; a custom shader has to come back to sRGB.
  gl_FragColor = vec4(pow(max(c, vec3(0.0)), vec3(0.4545)), 1.0);
}`;

const DAY_TOP = new THREE.Color(0x6394cf);
const DAY_HORIZON = new THREE.Color(0xecd6b4);
const DUSK_TOP = new THREE.Color(0x4a3b60);
const DUSK_HORIZON = new THREE.Color(0xff9a52);
const NIGHT_TOP = new THREE.Color(0x0a1024);
const NIGHT_HORIZON = new THREE.Color(0x20304f);
const NOON_LIGHT = new THREE.Color(0xfff3d6);
const DUSK_LIGHT = new THREE.Color(0xffb066);
const MOON_LIGHT = new THREE.Color(0x7d9bd6);

export class SunSystem {
  constructor(scene, voxels) {
    this.scene = scene;
    this.voxels = voxels;
    this.time = 0.12; // start just after dawn
    this.activated = 0;
    this.heatMultiplier = 1;
    this.cycleScale = 1;
    this.nightShare = SUN.nightShare;
    this.elevation = 1;
    this.night = false;
    this.flash = 0;
    this.dir = new THREE.Vector3(0, 1, 0);

    this.light = new THREE.DirectionalLight(LOOK.sunColor, 2.1);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(SUN.shadowMap, SUN.shadowMap);
    const cam = this.light.shadow.camera;
    cam.left = -SUN.shadowHalf;
    cam.right = SUN.shadowHalf;
    cam.top = SUN.shadowHalf;
    cam.bottom = -SUN.shadowHalf;
    cam.near = 0.5;
    cam.far = 240;
    cam.updateProjectionMatrix();
    this.light.shadow.bias = -0.0009;
    this.light.shadow.normalBias = 0.045;
    scene.add(this.light);
    scene.add(this.light.target);

    this.hemi = new THREE.HemisphereLight(0xdce8ff, 0xb07a4a, 0.5);
    scene.add(this.hemi);

    // ---- the sky dome
    this.skyUniforms = {
      topColor: { value: DAY_TOP.clone() },
      horizonColor: { value: DAY_HORIZON.clone() },
      glowColor: { value: new THREE.Color(0xffd9a0) },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(320, 20, 14),
      new THREE.ShaderMaterial({
        uniforms: this.skyUniforms,
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.sky = sky;
    scene.add(sky);

    // ---- the sun's own disc, so the arc in the HUD has something to point at
    this.disc = new THREE.Mesh(
      new THREE.SphereGeometry(9, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff2c4, fog: false, transparent: true, opacity: 0.95 }),
    );
    this.disc.frustumCulled = false;
    scene.add(this.disc);
    this.halo = new THREE.Mesh(
      new THREE.SphereGeometry(26, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffc978, fog: false, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.halo.frustumCulled = false;
    scene.add(this.halo);

    // ---- sunbeam shafts: a small pool of additive cones, placed where a roof has a hole
    this.beams = [];
    const beamGeometry = new THREE.CylinderGeometry(0.3, 0.5, 1, 9, 1, true);
    for (let i = 0; i < 4; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: LOOK.sunbeamColor,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      });
      const mesh = new THREE.Mesh(beamGeometry, material);
      mesh.visible = false;
      mesh.renderOrder = 5;
      scene.add(mesh);
      this.beams.push(mesh);
    }
    this.beamTimer = 0;
    this.beamTurn = 0;
    // The columns the shaft hunt looks at, nearest first, so a hole beside the player is found first.
    this.beamOffsets = [];
    for (let dz = -14; dz <= 14; dz += 1) {
      for (let dx = -14; dx <= 14; dx += 1) {
        const d2 = dx * dx + dz * dz;
        if (d2 <= 196) this.beamOffsets.push([dx, dz, d2]);
      }
    }
    this.beamOffsets.sort((a, b) => a[2] - b[2]);
    this.up = new THREE.Vector3(0, 1, 0);
    this.rayOrigin = new THREE.Vector3();
    this.horizon = new THREE.Color();
    this.top = new THREE.Color();
    this.lightColor = new THREE.Color();
  }

  /** How many obelisks burn: the sky answers each one. */
  setActivated(count) {
    this.activated = count;
    this.heatMultiplier = SUN.escalateHeat ** count;
    this.cycleScale = SUN.escalateCycle ** count;
    this.nightShare = SUN.nightShare + (SUN.minNightShare - SUN.nightShare) * (count / OBELISKS);
  }

  /** Start a run at the same hour every time. */
  reset() {
    this.time = 0.12;
    this.flash = 0;
    this.setActivated(0);
  }

  /** The sun's angle this frame, as a fraction of the whole day. */
  advance(dt) {
    const dayLength = SUN.daySeconds * this.cycleScale;
    this.time = (this.time + dt / dayLength) % 1;
  }

  /** Push the sun forward a little, for the flash an obelisk's lighting gives the sky. */
  pushForward(amount = 0.05) {
    this.time = (this.time + amount) % 1;
    this.flash = 1;
  }

  /** Where the sun stands, as a unit vector from the world toward it. */
  compute() {
    const dayFrac = 1 - this.nightShare;
    let angle;
    if (this.time < dayFrac) {
      angle = (this.time / dayFrac) * Math.PI;
      this.night = false;
    } else {
      angle = Math.PI + ((this.time - dayFrac) / this.nightShare) * Math.PI;
      this.night = true;
    }
    const s = Math.sin(angle);
    this.dir.set(Math.cos(angle), s * Math.cos(SUN.tilt), s * Math.sin(SUN.tilt)).normalize();
    this.elevation = this.dir.y;
    this.angle = angle;
    this.dayFrac = dayFrac;
    return this.dir;
  }

  /** 0 at sunrise, 1 at sunset, for the HUD's dial. */
  dayProgress() {
    return this.night ? 1 : Math.min(1, Math.max(0, this.angle / Math.PI));
  }

  /** A point on the dial's arc for a day fraction u: sunrise 0, noon 0.5, sunset 1. */
  static arcPoint(u, out = new THREE.Vector3()) {
    const a = Math.min(1, Math.max(0, u)) * Math.PI;
    return out.set(Math.cos(a), Math.sin(a), 0);
  }

  /** Whether rock stands between this eye and the sun. The one source of truth for heat. */
  occlusion(eye) {
    this.compute();
    if (this.night) return { lit: false, night: true, blockId: 0, distance: Infinity };
    const hit = this.voxels.shadeRay(eye, this.dir, SUN.rayMax);
    if (hit === null) return { lit: true, night: false, blockId: 0, distance: Infinity };
    return { lit: false, night: false, blockId: hit.id, distance: hit.dist };
  }

  /** Advance the clock and carry the sky, the light rig, the disc and the shafts with it. */
  update(dt, playerPos, camera) {
    this.advance(dt);
    this.compute();
    this.flash = Math.max(0, this.flash - dt * 1.6);

    const day = !this.night;
    const height = Math.max(0, Math.min(1, this.elevation * 1.9));
    const dusk = Math.max(0, 1 - Math.abs(this.elevation) * 5.5);

    // Sky: night to dusk to noon, with the horizon warming as the sun nears it.
    if (day) {
      this.top.copy(DUSK_TOP).lerp(DAY_TOP, height);
      this.horizon.copy(DUSK_HORIZON).lerp(DAY_HORIZON, height);
    } else {
      this.top.copy(NIGHT_TOP);
      this.horizon.copy(NIGHT_HORIZON);
    }
    this.skyUniforms.topColor.value.copy(this.top);
    this.skyUniforms.horizonColor.value.copy(this.horizon);
    this.skyUniforms.sunDir.value.copy(this.dir);
    this.sky.material.uniforms.glowColor.value.copy(DUSK_HORIZON).lerp(new THREE.Color(0xffe9b0), height);
    this.sky.position.copy(camera.position);

    if (this.scene.fog) this.scene.fog.color.copy(this.horizon).lerp(new THREE.Color(LOOK.haze), day ? 0.35 : 0.05);

    // The light: warm and strong in the day, a cold moon at night. It rides the player, so its
    // tight shadow camera always has the ground under the feet in it.
    this.lightColor.copy(dusk > 0.5 ? DUSK_LIGHT : NOON_LIGHT).lerp(DAY_HORIZON, dusk * 0.4);
    if (day) {
      this.light.color.copy(this.lightColor);
      this.light.intensity = 1.05 + height * 1.15;
      this.light.position.copy(playerPos).addScaledVector(this.dir, SUN.orbit);
    } else {
      this.light.color.copy(MOON_LIGHT);
      this.light.intensity = 0.32;
      this.light.position.set(playerPos.x + 24, playerPos.y + 60, playerPos.z - 30);
    }
    this.light.target.position.copy(playerPos);
    this.light.target.updateMatrixWorld();
    this.hemi.intensity = day ? 0.34 + height * 0.26 : 0.18;
    this.hemi.color.copy(this.top).lerp(new THREE.Color(0xffffff), 0.35);

    // The disc and its halo stand where the sun is, far behind the mesa.
    const discDist = 240;
    this.disc.position.copy(camera.position).addScaledVector(this.dir, discDist);
    this.halo.position.copy(this.disc.position);
    const discScale = this.night ? 0.6 : 0.75 + dusk * 0.9;
    this.disc.scale.setScalar(discScale);
    this.halo.scale.setScalar(discScale * (0.9 + this.flash * 0.6));
    this.disc.visible = this.elevation > -0.25;
    this.halo.visible = this.disc.visible;
    this.disc.material.opacity = this.night ? 0.5 : 0.95;
    this.halo.material.opacity = (this.night ? 0.08 : 0.16 + dusk * 0.18) + this.flash * 0.1;

    this.updateBeams(dt, playerPos);
  }

  /** Take the sky apart with the run that made it. */
  dispose() {
    this.scene.remove(this.light);
    this.scene.remove(this.light.target);
    this.scene.remove(this.hemi);
    this.scene.remove(this.sky);
    this.scene.remove(this.disc);
    this.scene.remove(this.halo);
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.disc.geometry.dispose();
    this.disc.material.dispose();
    this.halo.geometry.dispose();
    this.halo.material.dispose();
    for (const beam of this.beams) {
      this.scene.remove(beam);
      beam.material.dispose();
    }
    this.beams = [];
  }

  /**
   * Find holes in the shade roofs near the player and stand a golden shaft in each: sunlit ground
   * with rock overhead close by is a hole in a roof, and a hole is where the light gets in.
   */
  updateBeams(dt, playerPos) {
    this.beamTimer -= dt;
    if (this.beamTimer > 0) return;
    this.beamTimer = 0.3;
    this.beamTurn += 1;
    if (this.night) {
      for (const beam of this.beams) beam.visible = false;
      return;
    }
    const day = Math.max(0, Math.min(1, this.elevation * 2.4));
    const found = [];
    const px = Math.floor(playerPos.x);
    const py = Math.floor(playerPos.y);
    const pz = Math.floor(playerPos.z);
    for (const [dx, dz, d2] of this.beamOffsets) {
      if (found.length >= this.beams.length) break;
      const x = px + dx;
      const z = pz + dz;
      // the ground near the player's own level, then a quick look for a roof close above it
      let groundY = -1;
      for (let y = Math.min(this.voxels.height - 1, py + 4); y >= Math.max(0, py - 9); y -= 1) {
        if (isOpaque(this.voxels.get(x, y, z))) {
          groundY = y;
          break;
        }
      }
      if (groundY < 0 || isOpaque(this.voxels.get(x, groundY + 1, z))) continue;
      // A hole: the column is open to the sky, and a roof stands beside it, one to six up either way.
      let open = true;
      for (let y = groundY + 1; y <= groundY + 8 && open; y += 1) {
        if (isOpaque(this.voxels.get(x, y, z))) open = false;
      }
      if (!open) continue;
      // ...and a deck stands around it at one height: rock across most of the five-by-five above,
      // which a terrace lip beside an open column never manages.
      let roofed = false;
      for (let dy = 2; dy <= 6 && !roofed; dy += 1) {
        let under = 0;
        for (let rz = -2; rz <= 2; rz += 1) {
          for (let rx = -2; rx <= 2; rx += 1) {
            if (rx === 0 && rz === 0) continue;
            if (isOpaque(this.voxels.get(x + rx, groundY + dy, z + rz))) under += 1;
          }
        }
        if (under >= 9) roofed = true;
      }
      if (!roofed) continue;
      found.push({ x, y: groundY, z, near: Math.sqrt(d2) });
    }
    for (let i = 0; i < this.beams.length; i += 1) {
      const beam = this.beams[i];
      const spot = found[i];
      if (spot === undefined) {
        beam.visible = false;
        continue;
      }
      const length = 9;
      beam.position.set(spot.x + 0.5, spot.y + 1.2, spot.z + 0.5).addScaledVector(this.dir, length / 2);
      beam.quaternion.setFromUnitVectors(this.up, this.dir);
      beam.scale.set(1, length, 1);
      // Fade in with distance: a shaft you are standing in should not fill the lens.
      const fade = Math.min(1, Math.max(0, (spot.near - 2.5) / 3.5));
      beam.material.opacity = fade * Math.max(0, 1 - spot.near / 19) * 0.26 * day * (1 + this.flash * 0.6);
      beam.visible = beam.material.opacity > 0.004;
    }
  }
}
