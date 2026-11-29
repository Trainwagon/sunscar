// voxelEngine.js — the world as data and as meshes. Blocks live in one flat byte array; each 16x16
// column is merged into two or three BufferGeometries with only its exposed faces, rebuilt only when
// a block in it changes. Reads, writes, the mining ray and the sun's shade ray all live here.
import * as THREE from 'three';
import { AIR, BASALT, BLOCKS, COOL_MOSS, SANDSTONE, SUN_GLASS, WORLD } from './config.js';
import { hash2, hash3 } from './random.js';

/** The six faces: corner offsets (counter-clockwise seen from outside), the normal, and its light. */
const FACES = [
  { n: [1, 0, 0], shade: 0.86, corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { n: [-1, 0, 0], shade: 0.82, corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], shade: 1.0, corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], shade: 0.55, corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], shade: 0.92, corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], shade: 0.78, corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

/** Whether a block id blocks sight and light: everything but air and Sun-Glass. */
export function isOpaque(id) {
  return id !== AIR && BLOCKS[id] !== undefined && !BLOCKS[id].lightPass;
}

/** A block's own colour, banded by depth for the sandstone strata and jittered per cell. */
function tint(id, x, y, z, out) {
  if (id === SANDSTONE) {
    const band = 0.5 + 0.5 * Math.sin(y * 0.82 + hash2(x, z, 17) * 3.4);
    const warm = 0.76 + band * 0.38 + (hash3(x, y, z, 5) - 0.5) * 0.08;
    out[0] = 0.94 * warm;
    out[1] = 0.6 * warm * (0.9 + band * 0.16);
    out[2] = 0.4 * warm * (0.78 + band * 0.26);
  } else if (id === BASALT) {
    const streak = hash2(x * 3 + z, z * 3 - x, 11);
    const v = 0.85 + streak * 0.35;
    out[0] = 0.17 * v;
    out[1] = 0.19 * v;
    out[2] = 0.26 * v;
  } else if (id === SUN_GLASS) {
    out[0] = 1.0;
    out[1] = 0.72;
    out[2] = 0.3;
  } else if (id === COOL_MOSS) {
    const glow = 0.85 + hash3(x, y, z, 23) * 0.3;
    out[0] = 0.26 * glow;
    out[1] = 0.98 * glow;
    out[2] = 0.84 * glow;
  } else {
    out[0] = 1;
    out[1] = 0;
    out[2] = 1;
  }
  return out;
}

/** One chunk's growing geometry: positions, normals and colours, pushed a face at a time. */
class FaceBuilder {
  constructor() {
    this.pos = [];
    this.norm = [];
    this.col = [];
    this.rgb = [0, 0, 0];
  }

  /** Add a face of block `id` at (x,y,z) with the corner set `face`. */
  push(id, x, y, z, face) {
    const shade = face.shade;
    tint(id, x, y, z, this.rgb);
    const cols = this.col;
    const [r, g, b] = this.rgb;
    const c = face.corners;
    const nx = face.n[0];
    const ny = face.n[1];
    const nz = face.n[2];
    const p = this.pos;
    // Two triangles, six corners, each with the same normal and colour.
    for (const k of [0, 1, 2, 0, 2, 3]) {
      p.push(x + c[k][0], y + c[k][1], z + c[k][2]);
      this.norm.push(nx, ny, nz);
      cols.push(r * shade, g * shade, b * shade);
    }
  }

  build() {
    if (this.pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * The world: block storage, one mesh set per 16x16 column, edits that mark columns dirty, and the
 * two rays the game runs — the player's reach and the sun's shade test.
 */
export class VoxelWorld {
  constructor(data, scene, seed = data.seed) {
    this.width = data.width;
    this.depth = data.depth;
    this.height = data.height;
    this.blocks = data.blocks;
    this.seed = seed;
    this.scene = scene;
    this.chunk = WORLD.chunk;
    this.columnsX = Math.ceil(this.width / this.chunk);
    this.columnsZ = Math.ceil(this.depth / this.chunk);
    this.columns = new Map();
    this.dirty = new Set();
    this.group = new THREE.Group();
    this.group.name = 'mesa';
    scene.add(this.group);

    this.solidMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.glassMaterial = new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
      // Sun-Glass holds light: it glows amber from either face, so a pane overhead reads even in shade.
      emissive: new THREE.Color(0x7a3d06),
      emissiveIntensity: 1,
    });
    // Moss is unlit on purpose: it glows its own cool teal however dark its pocket is.
    this.mossMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });

    this.edits = []; // every change, so a scene can be replayed from the seed and the edits
    for (let cz = 0; cz < this.columnsZ; cz += 1) {
      for (let cx = 0; cx < this.columnsX; cx += 1) this.dirty.add(`${cx},${cz}`);
    }
    this.buildAll();
  }

  index(x, y, z) {
    return x + this.width * (z + this.depth * y);
  }

  inside(x, y, z) {
    return x >= 0 && x < this.width && y >= 0 && y < this.height && z >= 0 && z < this.depth;
  }

  get(x, y, z) {
    if (y < 0) return BASALT;
    if (x < 0 || x >= this.width || z < 0 || z >= this.depth || y >= this.height) return AIR;
    return this.blocks[this.index(x, y, z)];
  }

  /** Write a block. The column it sits in, and the columns its faces touch, are rebuilt. */
  set(x, y, z, id, record = true) {
    if (!this.inside(x, y, z)) return false;
    const i = this.index(x, y, z);
    if (this.blocks[i] === id) return false;
    this.blocks[i] = id;
    if (record) this.edits.push([x, y, z, id]);
    const cx = Math.floor(x / this.chunk);
    const cz = Math.floor(z / this.chunk);
    this.dirty.add(`${cx},${cz}`);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = Math.floor((x + dx) / this.chunk);
      const nz = Math.floor((z + dz) / this.chunk);
      if (nx >= 0 && nx < this.columnsX && nz >= 0 && nz < this.columnsZ) this.dirty.add(`${nx},${nz}`);
    }
    return true;
  }

  buildAll() {
    for (const key of [...this.dirty]) this.buildColumn(key);
    this.dirty.clear();
  }

  /** Rebuild a few dirty columns, so an edit never costs a frame. */
  flush(maxColumns = 2) {
    let n = 0;
    for (const key of this.dirty) {
      this.buildColumn(key);
      this.dirty.delete(key);
      n += 1;
      if (n >= maxColumns) break;
    }
  }

  buildColumn(key) {
    const [cx, cz] = key.split(',').map(Number);
    const x0 = cx * this.chunk;
    const z0 = cz * this.chunk;
    const x1 = Math.min(this.width, x0 + this.chunk);
    const z1 = Math.min(this.depth, z0 + this.chunk);
    const solid = new FaceBuilder();
    const glass = new FaceBuilder();
    const moss = new FaceBuilder();
    for (let y = 0; y < this.height; y += 1) {
      for (let z = z0; z < z1; z += 1) {
        for (let x = x0; x < x1; x += 1) {
          const id = this.get(x, y, z);
          if (id === AIR) continue;
          const builder = id === SUN_GLASS ? glass : id === COOL_MOSS ? moss : solid;
          const opaque = isOpaque(id);
          for (let f = 0; f < 6; f += 1) {
            const face = FACES[f];
            const neighbor = this.get(x + face.n[0], y + face.n[1], z + face.n[2]);
            let show;
            if (id === SUN_GLASS) show = neighbor === AIR;
            else if (opaque) show = !isOpaque(neighbor);
            else show = neighbor === AIR;
            if (show) builder.push(id, x, y, z, face);
          }
        }
      }
    }
    const entry = this.columns.get(key) ?? { solid: null, glass: null, moss: null };
    const parts = [
      ['solid', solid, this.solidMaterial, true],
      ['glass', glass, this.glassMaterial, false],
      ['moss', moss, this.mossMaterial, true],
    ];
    for (const [slot, builder, material, shadows] of parts) {
      const geometry = builder.build();
      if (entry[slot] !== null) {
        this.group.remove(entry[slot]);
        entry[slot].geometry.dispose();
        entry[slot] = null;
      }
      if (geometry !== null) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = shadows;
        mesh.receiveShadow = slot !== 'moss';
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        this.group.add(mesh);
        entry[slot] = mesh;
      }
    }
    this.columns.set(key, entry);
  }

  /** Let the whole mesa go: every column's geometry, the shared materials, the group. */
  dispose() {
    this.scene.remove(this.group);
    for (const entry of this.columns.values()) {
      for (const slot of ['solid', 'glass', 'moss']) {
        if (entry[slot] !== null) entry[slot].geometry.dispose();
      }
    }
    this.columns.clear();
    this.solidMaterial.dispose();
    this.glassMaterial.dispose();
    this.mossMaterial.dispose();
  }

  /**
   * March a ray through the voxels. `accept` says whether a block stops it (default: every block but
   * air). Returns the block hit with the normal of the face the ray entered it through, or null.
   */
  raycast(origin, direction, maxDist, accept = (id) => id !== AIR) {
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);
    const dx = direction.x;
    const dy = direction.y;
    const dz = direction.z;
    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
    const invX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const invY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    const invZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    let tMaxX = stepX === 0 ? Infinity : (stepX > 0 ? x + 1 - origin.x : origin.x - x) * invX;
    let tMaxY = stepY === 0 ? Infinity : (stepY > 0 ? y + 1 - origin.y : origin.y - y) * invY;
    let tMaxZ = stepZ === 0 ? Infinity : (stepZ > 0 ? z + 1 - origin.z : origin.z - z) * invZ;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let dist = 0;
    for (let guard = 0; guard < 512; guard += 1) {
      if (dist > maxDist) return null;
      if (this.inside(x, y, z)) {
        const id = this.get(x, y, z);
        if (accept(id)) return { x, y, z, id, nx, ny, nz, dist };
      }
      if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
        x += stepX;
        dist = tMaxX;
        tMaxX += invX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY <= tMaxZ) {
        y += stepY;
        dist = tMaxY;
        tMaxY += invY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        z += stepZ;
        dist = tMaxZ;
        tMaxZ += invZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
    return null;
  }

  /** The first block that blocks sunlight from `origin` along `dir`, or null for open sky. */
  shadeRay(origin, dir, maxDist) {
    return this.raycast(origin, dir, maxDist, (id) => isOpaque(id));
  }

  /** Count the blocks of one id near a point, in a cube of radius `r`: Cool-Moss's aura. */
  countNear(x, y, z, r, id) {
    let n = 0;
    const x0 = Math.floor(x) - r;
    const x1 = Math.floor(x) + r;
    const y0 = Math.floor(y) - r;
    const y1 = Math.floor(y) + r;
    const z0 = Math.floor(z) - r;
    const z1 = Math.floor(z) + r;
    for (let yy = y0; yy <= y1; yy += 1) {
      for (let zz = z0; zz <= z1; zz += 1) {
        for (let xx = x0; xx <= x1; xx += 1) {
          if (this.get(xx, yy, zz) === id) n += 1;
        }
      }
    }
    return n;
  }

  /** The block under a point, and the empty cell above it, for placing something on the ground. */
  groundBelow(x, y, z) {
    for (let yy = Math.min(this.height - 1, Math.floor(y)); yy >= 0; yy -= 1) {
      const id = this.get(Math.floor(x), yy, Math.floor(z));
      if (id !== AIR) return { y: yy, id };
    }
    return null;
  }
}
