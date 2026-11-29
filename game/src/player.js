// player.js — the body under the camera: pointer-locked look, WASD movement that answers on the frame
// it is asked, an AABB that slides along the voxel grid and steps up one block, coyote time, a walk
// bob, and the heat the sun works on it. The shade test is the voxel ray, never the shadow map.
import * as THREE from 'three';
import { AIR, BASALT, COOL_MOSS, PLAYER, SUN, WORLD } from './config.js';

const EPS = 1e-3;

export class Player {
  constructor(world) {
    this.world = world;
    this.camera = new THREE.PerspectiveCamera(PLAYER.fov, 1, 0.05, 400);
    this.pos = new THREE.Vector3(0, 0, 0); // feet, at the body's centre
    this.vel = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.coyote = 0;
    this.heat = 0;
    this.heatRate = 0;
    this.inShade = false;
    this.shadeBlock = AIR;
    this.mossAura = 0;
    this.moving = false;
    this.bobPhase = 0;
    this.bobOffset = 0;
    this.hazard = null; // 'sunstroke' | 'canyon' | null
    this.eyeVec = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.wish = new THREE.Vector3();
    this.spawnPoint = new THREE.Vector3();
    this.spawnYaw = 0;
  }

  /** Put the body on the spawn tile and clear its state. */
  spawn(spawn) {
    this.pos.set(spawn.x, spawn.y + EPS, spawn.z);
    this.vel.set(0, 0, 0);
    this.yaw = spawn.yaw ?? 0;
    this.pitch = 0;
    this.heat = 0;
    this.heatRate = 0;
    this.hazard = null;
    this.onGround = true;
    this.coyote = 0;
    this.bobPhase = 0;
    this.bobOffset = 0;
    this.spawnPoint.set(spawn.x, spawn.y, spawn.z);
    this.spawnYaw = this.yaw;
    this.syncCamera();
  }

  /** Mouse look: pixels to radians, pitch clamped short of straight up and down. */
  look(dx, dy, sensitivity = 0.0022) {
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const limit = Math.PI / 2 - 0.02;
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
  }

  /** Where the eye is: the body's centre, plus eye height, plus the walk bob. */
  eye(out = this.eyeVec) {
    return out.set(this.pos.x, this.pos.y + PLAYER.eye + this.bobOffset, this.pos.z);
  }

  /** The direction the camera looks, as a unit vector. */
  lookDir(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  /** Whether the body's box at `pos` overlaps any solid block. */
  collides(pos) {
    const r = PLAYER.radius;
    const x0 = Math.floor(pos.x - r + EPS);
    const x1 = Math.floor(pos.x + r - EPS);
    const y0 = Math.floor(pos.y + EPS);
    const y1 = Math.floor(pos.y + PLAYER.height - EPS);
    const z0 = Math.floor(pos.z - r + EPS);
    const z1 = Math.floor(pos.z + r - EPS);
    for (let y = y0; y <= y1; y += 1) {
      for (let z = z0; z <= z1; z += 1) {
        for (let x = x0; x <= x1; x += 1) {
          if (this.world.get(x, y, z) !== AIR) return true;
        }
      }
    }
    return false;
  }

  /** Slide out of a vertical overlap: used when falling in, so feet land on the block's top. */
  settleVertical(direction) {
    let moved = 0;
    while (this.collides(this.pos) && moved < 2.2) {
      this.pos.y += direction * 0.05;
      moved += 0.05;
    }
    return moved > 0;
  }

  /**
   * One step of the body: the wish direction from the keys, gravity, the jump, three axis moves with
   * a step-up, then the heat the sun works on it.
   */
  update(dt, input, sun) {
    const wish = this.wish.set(0, 0, 0);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    if (input.forward) wish.add({ x: -sin, y: 0, z: -cos });
    if (input.back) wish.add({ x: sin, y: 0, z: cos });
    if (input.right) wish.add({ x: cos, y: 0, z: -sin });
    if (input.left) wish.add({ x: -cos, y: 0, z: sin });
    if (wish.lengthSq() > 0) wish.normalize();
    const speed = input.sprint && wish.lengthSq() > 0 ? PLAYER.sprint : PLAYER.walk;
    const control = 1 - Math.exp(-dt * 22);
    this.vel.x += (wish.x * speed - this.vel.x) * control;
    this.vel.z += (wish.z * speed - this.vel.z) * control;
    this.moving = wish.lengthSq() > 0 && this.onGround;

    if (input.jump && (this.onGround || this.coyote > 0)) {
      this.vel.y = PLAYER.jump;
      this.onGround = false;
      this.coyote = 0;
    }
    this.vel.y -= PLAYER.gravity * dt;
    if (this.vel.y < -58) this.vel.y = -58;

    // X and Z: move, then either step up a block or stay against the wall.
    for (const axis of ['x', 'z']) {
      const before = this.pos[axis];
      this.pos[axis] += this.vel[axis] * dt;
      if (this.collides(this.pos)) {
        let stepped = false;
        if (this.onGround) {
          const lift = PLAYER.stepUp + 0.05;
          this.pos.y += lift;
          if (!this.collides(this.pos)) stepped = true;
          else this.pos.y -= lift;
        }
        if (!stepped) {
          this.pos[axis] = before;
          this.vel[axis] = 0;
        }
      }
    }

    // Y: fall and land, or rise and bump.
    const wasGround = this.onGround;
    this.pos.y += this.vel.y * dt;
    this.onGround = false;
    if (this.collides(this.pos)) {
      const falling = this.vel.y <= 0;
      this.settleVertical(falling ? 1 : -1);
      if (falling) this.onGround = true;
      this.vel.y = 0;
    }
    if (this.onGround) this.coyote = PLAYER.coyote;
    else this.coyote = Math.max(0, this.coyote - dt);
    if (!this.onGround && wasGround && this.vel.y <= 0.01) this.coyote = PLAYER.coyote;

    // Head height: the bob runs only while the feet are doing the walking.
    if (this.moving) {
      this.bobPhase += dt * PLAYER.bobSpeed * (speed / PLAYER.walk);
      this.bobOffset = Math.sin(this.bobPhase) * PLAYER.bobAmount;
    } else {
      this.bobOffset += (0 - this.bobOffset) * Math.min(1, dt * 9);
      this.bobPhase = 0;
    }

    this.updateHeat(dt, sun);
    this.syncCamera();
  }

  /** The sun's work on this body: gain in the light, lose it in shade, more in basalt's, most by moss. */
  updateHeat(dt, sun) {
    const eye = this.eye();
    const shade = sun.occlusion(eye);
    this.inShade = shade.lit === false;
    this.shadeBlock = shade.blockId;
    this.mossAura = this.world.countNear(this.pos.x, this.pos.y + 0.9, this.pos.z, WORLD.mossRadius, COOL_MOSS);

    let rate;
    if (shade.night) rate = SUN.heatNight;
    else if (shade.lit) rate = SUN.heatSun * sun.heatMultiplier;
    else rate = shade.blockId === BASALT ? SUN.heatBasaltShade : SUN.heatShade;
    if (this.mossAura > 0) rate = Math.min(rate, SUN.heatMoss);
    this.heatRate = rate;
    if (this.hazard === null) {
      this.heat = Math.max(0, Math.min(100, this.heat + rate * dt));
      if (this.heat >= 100) this.hazard = 'sunstroke';
      if (this.pos.y < WORLD.failDepth) this.hazard = 'canyon';
    }
  }

  /** Put the camera where the body and the look angles say it is. */
  syncCamera() {
    this.camera.position.set(this.pos.x, this.pos.y + PLAYER.eye + this.bobOffset, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
