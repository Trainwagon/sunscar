// obelisk.js — the five obelisks: a teal shard on its basalt pedestal, a slow pulse, a lantern halo,
// and, once lit, a beam that stands in the sky. An obelisk is the goal and the price: lighting one
// pushes the sun higher.
import * as THREE from 'three';
import { LOOK } from './config.js';

/** A soft round glow, drawn once into a canvas texture so the halos cost no image file. */
function haloTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(190,255,244,0.95)');
  gradient.addColorStop(0.35, 'rgba(80,240,214,0.45)');
  gradient.addColorStop(1, 'rgba(40,220,190,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export class ObeliskField {
  constructor(scene, sites) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'obelisks';
    scene.add(this.group);
    this.texture = haloTexture();
    this.shardGeometry = new THREE.CylinderGeometry(0.12, 0.46, 3.6, 4, 1);
    this.shellGeometry = new THREE.CylinderGeometry(0.3, 0.7, 3.9, 4, 1);
    this.beamGeometry = new THREE.CylinderGeometry(0.26, 0.32, 42, 8, 1, true);
    this.ringGeometry = new THREE.TorusGeometry(1.15, 0.05, 6, 24);
    this.obelisks = sites.map((site, index) => this.makeObelisk(site, index));
    this.litCount = 0;
    this.time = 0;
  }

  makeObelisk(site, index) {
    const group = new THREE.Group();
    group.position.set(site.x, site.floorY + 3, site.z);

    const shard = new THREE.Mesh(
      this.shardGeometry,
      new THREE.MeshBasicMaterial({ color: 0x1d7f74 }),
    );
    shard.position.y = 1.6;
    shard.rotation.y = Math.PI / 4;
    group.add(shard);

    const shell = new THREE.Mesh(
      this.shellGeometry,
      new THREE.MeshBasicMaterial({
        color: LOOK.obeliskColor,
        transparent: true,
        opacity: 0.12,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    shell.position.y = 1.7;
    shell.rotation.y = Math.PI / 4;
    group.add(shell);

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.texture,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.position.y = 1.8;
    halo.scale.setScalar(4.2);
    group.add(halo);

    const ring = new THREE.Mesh(
      this.ringGeometry,
      new THREE.MeshBasicMaterial({ color: 0x2c9c8e, transparent: true, opacity: 0.5, depthWrite: false }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.06;
    group.add(ring);

    const beam = new THREE.Mesh(
      this.beamGeometry,
      new THREE.MeshBasicMaterial({
        color: LOOK.obeliskColor,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    beam.position.y = 25;
    beam.visible = false;
    group.add(beam);

    this.group.add(group);
    return { site, group, shard, shell, halo, ring, beam, index, lit: false, pulse: index * 1.37 };
  }

  /** The obelisk a body within `radius` of `pos` could light, if any. */
  nearest(pos, radius = 3) {
    let best = null;
    let bestDist = radius;
    for (const obelisk of this.obelisks) {
      if (obelisk.lit) continue;
      const dx = obelisk.site.x - pos.x;
      const dz = obelisk.site.z - pos.z;
      const dy = obelisk.site.floorY + 1 - pos.y;
      const dist = Math.hypot(dx, dz);
      if (dist < bestDist && Math.abs(dy) < 3.2) {
        best = obelisk;
        bestDist = dist;
      }
    }
    return best;
  }

  /** Light one: the beam stands, the halo swells, and the sky is told about it. */
  activate(obelisk) {
    if (!obelisk || obelisk.lit) return false;
    obelisk.lit = true;
    obelisk.beam.visible = true;
    this.litCount += 1;
    obelisk.shard.material.color.setHex(0x49e6cf);
    return true;
  }

  reset() {
    this.litCount = 0;
    for (const obelisk of this.obelisks) {
      obelisk.lit = false;
      obelisk.beam.visible = false;
      obelisk.beam.material.opacity = 0;
      obelisk.shard.material.color.setHex(0x1d7f74);
    }
  }

  /** The pulse: a slow bob, a turning shell, a halo that breathes. Lit ones burn brighter. */
  update(dt) {
    this.time += dt;
    for (const obelisk of this.obelisks) {
      const t = this.time * 0.9 + obelisk.pulse;
      const lift = Math.sin(t) * 0.09;
      obelisk.shard.position.y = 1.6 + lift;
      obelisk.shell.position.y = 1.7 + lift;
      obelisk.shell.rotation.y += dt * (obelisk.lit ? 0.9 : 0.25);
      obelisk.halo.position.y = 1.8 + lift;
      const breathe = 0.5 + 0.5 * Math.sin(t * 0.9);
      obelisk.halo.material.opacity = obelisk.lit ? 0.34 + breathe * 0.18 : 0.1 + breathe * 0.06;
      obelisk.halo.scale.setScalar((obelisk.lit ? 4.6 : 2.8) + breathe * 0.35);
      obelisk.shell.material.opacity = obelisk.lit ? 0.3 + breathe * 0.12 : 0.06;
      obelisk.ring.rotation.z += dt * (obelisk.lit ? 1.4 : 0.35);
      obelisk.ring.material.opacity = obelisk.lit ? 0.8 : 0.35;
      obelisk.ring.material.color.setHex(obelisk.lit ? 0x6effe0 : 0x2c9c8e);
      if (obelisk.lit) obelisk.beam.material.opacity = 0.13 + breathe * 0.06;
    }
  }

  dispose() {
    this.scene.remove(this.group);
    for (const obelisk of this.obelisks) {
      for (const part of [obelisk.shard, obelisk.shell, obelisk.beam, obelisk.ring]) {
        part.geometry.dispose();
        part.material.dispose();
      }
      obelisk.halo.material.dispose();
    }
    this.texture.dispose();
  }
}
