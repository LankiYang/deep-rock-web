// 体素密度场地形：SDF + Marching Cubes 分块网格 + 挖掘/回填 + 射线 + 导航流场
import * as THREE from 'three';
import { edgeTable, triTable } from 'three/examples/jsm/objects/MarchingCubes.js';
import { MAT, MAT_INFO, BIOMES } from './materials.js';
import { clamp, distToSegment } from './util.js';

export const CH = 16; // 分块边长（体素）
const MAXD = 90;

// 12 条边对应的两个角点（相对坐标），顺序与 three 的 triTable 约定一致
const EA = [0, 1, 2, 0, 4, 5, 6, 4, 0, 1, 3, 2];
const EB = [1, 3, 3, 2, 5, 7, 7, 6, 4, 5, 7, 6];
// 角点 0..7 的偏移（x,y,z）
const COFF = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
];
// 角点索引 → cubeindex 位
const CBIT = [1, 2, 8, 4, 16, 32, 128, 64];

// 顶点色 + 自发光（aGlow）材质：地形、敌人、道具共用
export function makeGlowMaterial(params = {}) {
  const { lightScale = 1, glowScale = 1, ...rest } = params;
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.7,
    metalness: 0.1,
    ...rest,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLightScale = { value: lightScale };
    shader.uniforms.uGlowScale = { value: glowScale };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;\nuniform float uLightScale;\nuniform float uGlowScale;')
      .replace(
        '#include <opaque_fragment>',
        // 头灯贴近表面时衰减没有下限，必然过曝：这里对高光做软压缩（峰值约限制在 1.1 以内）
        'vec3 drgLit = outgoingLight * uLightScale;\n' +
        'float drgPeak = max(drgLit.r, max(drgLit.g, drgLit.b));\n' +
        'float drgOver = max(0.0, drgPeak - 0.7);\n' +
        'drgLit *= 1.0 / (1.0 + drgOver * 0.9);\n' +
        'drgLit = mix(drgLit, vec3(dot(drgLit, vec3(0.3333))), clamp(drgOver * 0.4, 0.0, 0.65));\n' +
        'outgoingLight = drgLit + vColor.rgb * vGlow * uGlowScale;\n#include <opaque_fragment>'
      );
  };
  return m;
}

export class World {
  constructor(W, H, D, biomeId = 'crystal') {
    this.W = W;
    this.H = H;
    this.D = D;
    this.sx = W + 1;
    this.sz = D + 1;
    this.sy = H + 1;
    this.syStride = this.sx * this.sz;
    this.N = this.sx * this.sy * this.sz;
    this.d = new Float32Array(this.N); // >0 实体，<0 空气（近似有符号距离，单位≈米）
    this.mat = new Uint8Array(this.N);
    this.nav = new Uint8Array(this.N); // 1 = 可站立节点
    this.navDist = new Int16Array(this.N).fill(32767);
    this.queue = new Int32Array(this.N);
    this.setBiome(biomeId);

    this.cx = Math.ceil(W / CH);
    this.cy = Math.ceil(H / CH);
    this.cz = Math.ceil(D / CH);
    this.group = new THREE.Group();
    this.chunkMeshes = new Array(this.cx * this.cy * this.cz).fill(null);
    this.dirty = new Set();
    this.navDirty = []; // [i0,j0,k0,i1,j1,k1]
    this.noise = null;
    this.material = World.makeMaterial();
    this.hit = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, dist: 0, mat: 0 };
    this._n = { x: 0, y: 0, z: 0 };

    // mesher 暂存
    this._cap = 1 << 16;
    this._pos = new Float32Array(this._cap * 3);
    this._col = new Uint8Array(this._cap * 3);
    this._glow = new Uint8Array(this._cap);
    this._ev = new Float32Array(12 * 3);
    this._ec = new Float32Array(12 * 3);
    this._eg = new Float32Array(12);
    this._nb = new Int32Array(24);
  }

  setBiome(biomeId) {
    this.biome = BIOMES[biomeId] || BIOMES.crystal;
    this.biomeId = this.biome.id;
  }

  static makeMaterial() {
    return makeGlowMaterial({ roughness: 0.9, metalness: 0.06, glowScale: 0.62 });
  }

  idx(i, j, k) {
    return i + this.sx * (k + this.sz * j);
  }

  inb(i, j, k) {
    return i >= 0 && j >= 0 && k >= 0 && i <= this.W && j <= this.H && k <= this.D;
  }

  // ---------- 采样 ----------
  sample(x, y, z) {
    const sx = this.sx, sz = this.sz;
    if (x < 0 || y < 0 || z < 0 || x >= this.W || y >= this.H || z >= this.D) return 3;
    const i = x | 0, j = y | 0, k = z | 0;
    const fx = x - i, fy = y - j, fz = z - k;
    const b = i + sx * (k + sz * j);
    const d = this.d;
    const b1 = b + 1, bz = b + sx, by = b + this.syStride;
    const c00 = d[b] + (d[b1] - d[b]) * fx;
    const c10 = d[bz] + (d[bz + 1] - d[bz]) * fx;
    const c01 = d[by] + (d[by + 1] - d[by]) * fx;
    const c11 = d[by + sx] + (d[by + sx + 1] - d[by + sx]) * fx;
    const c0 = c00 + (c10 - c00) * fz;
    const c1 = c01 + (c11 - c01) * fz;
    return c0 + (c1 - c0) * fy;
  }

  // 梯度（指向实体内部）
  grad(x, y, z, out) {
    const h = 0.45;
    out.x = this.sample(x + h, y, z) - this.sample(x - h, y, z);
    out.y = this.sample(x, y + h, z) - this.sample(x, y - h, z);
    out.z = this.sample(x, y, z + h) - this.sample(x, y, z - h);
    return out;
  }

  // 表面法线（指向空气）
  normal(x, y, z, out) {
    this.grad(x, y, z, out);
    const l = Math.hypot(out.x, out.y, out.z) || 1;
    out.x = -out.x / l;
    out.y = -out.y / l;
    out.z = -out.z / l;
    return out;
  }

  matAt(x, y, z) {
    const i = Math.round(x), j = Math.round(y), k = Math.round(z);
    if (!this.inb(i, j, k)) return MAT.BEDROCK;
    return this.mat[this.idx(i, j, k)];
  }

  // 球体追踪射线
  raycast(ox, oy, oz, dx, dy, dz, maxDist = 60) {
    const hit = this.hit;
    hit.hit = false;
    let t = 0;
    let prev = 0;
    for (let it = 0; it < 128; it++) {
      const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      const s = this.sample(x, y, z);
      if (s > 0) {
        // 二分细化
        let lo = prev, hi = t;
        for (let b = 0; b < 6; b++) {
          const mid = (lo + hi) * 0.5;
          if (this.sample(ox + dx * mid, oy + dy * mid, oz + dz * mid) > 0) hi = mid;
          else lo = mid;
        }
        const hx = ox + dx * hi, hy = oy + dy * hi, hz = oz + dz * hi;
        hit.hit = true;
        hit.x = hx; hit.y = hy; hit.z = hz;
        hit.dist = hi;
        this.normal(hx, hy, hz, this._n);
        hit.nx = this._n.x; hit.ny = this._n.y; hit.nz = this._n.z;
        hit.mat = this.matAt(hx - hit.nx * 0.6, hy - hit.ny * 0.6, hz - hit.nz * 0.6);
        return hit;
      }
      prev = t;
      t += clamp(-s * 0.85, 0.06, 2.0);
      if (t > maxDist) break;
    }
    hit.dist = maxDist;
    return hit;
  }

  // 视线是否通畅
  los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.01) return true;
    return !this.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.3).hit;
  }

  // 向下找地面，返回地面 y（找不到返回 null）
  groundBelow(x, y, z, maxDrop = 6) {
    let t = 0;
    const step = 0.15;
    while (t < maxDrop) {
      if (this.sample(x, y - t, z) > 0) return y - t;
      t += step;
    }
    return null;
  }

  // ---------- 生成期操作（不标记脏块） ----------
  genCarveEllipsoid(cx, cy, cz, rx, ry, rz, floorY = null) {
    const i0 = Math.max(1, Math.floor(cx - rx - 1)), i1 = Math.min(this.W - 1, Math.ceil(cx + rx + 1));
    const j0 = Math.max(1, Math.floor(cy - ry - 1)), j1 = Math.min(this.H - 1, Math.ceil(cy + ry + 1));
    const k0 = Math.max(1, Math.floor(cz - rz - 1)), k1 = Math.min(this.D - 1, Math.ceil(cz + rz + 1));
    const mr = Math.min(rx, ry, rz);
    const d = this.d;
    for (let j = j0; j <= j1; j++) {
      const py = (j - cy) / ry;
      for (let k = k0; k <= k1; k++) {
        const pz = (k - cz) / rz;
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const px = (i - cx) / rx;
          let sd = (Math.sqrt(px * px + py * py + pz * pz) - 1) * mr;
          if (floorY !== null) sd = Math.max(sd, floorY - j);
          if (sd < d[b]) d[b] = sd;
        }
      }
    }
  }

  genCarveCapsule(ax, ay, az, bx, by, bz, r) {
    const i0 = Math.max(1, Math.floor(Math.min(ax, bx) - r - 1)), i1 = Math.min(this.W - 1, Math.ceil(Math.max(ax, bx) + r + 1));
    const j0 = Math.max(1, Math.floor(Math.min(ay, by) - r - 1)), j1 = Math.min(this.H - 1, Math.ceil(Math.max(ay, by) + r + 1));
    const k0 = Math.max(1, Math.floor(Math.min(az, bz) - r - 1)), k1 = Math.min(this.D - 1, Math.ceil(Math.max(az, bz) + r + 1));
    const d = this.d;
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const sd = distToSegment(i, j, k, ax, ay, az, bx, by, bz) - r;
          if (sd < d[b]) d[b] = sd;
        }
      }
    }
  }

  genAddEllipsoid(cx, cy, cz, rx, ry, rz, matId, onlyIfAir = false) {
    const i0 = Math.max(1, Math.floor(cx - rx - 1)), i1 = Math.min(this.W - 1, Math.ceil(cx + rx + 1));
    const j0 = Math.max(1, Math.floor(cy - ry - 1)), j1 = Math.min(this.H - 1, Math.ceil(cy + ry + 1));
    const k0 = Math.max(1, Math.floor(cz - rz - 1)), k1 = Math.min(this.D - 1, Math.ceil(cz + rz + 1));
    const mr = Math.min(rx, ry, rz);
    const d = this.d, mat = this.mat;
    for (let j = j0; j <= j1; j++) {
      const py = (j - cy) / ry;
      for (let k = k0; k <= k1; k++) {
        const pz = (k - cz) / rz;
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const px = (i - cx) / rx;
          const solid = (1 - Math.sqrt(px * px + py * py + pz * pz)) * mr;
          if (solid > d[b] && (!onlyIfAir || d[b] < 0)) {
            d[b] = solid;
            if (solid > 0) mat[b] = matId;
          }
        }
      }
    }
  }

  // ---------- 运行期：挖掘 ----------
  _markDirty(i0, j0, k0, i1, j1, k1) {
    const c0x = Math.max(0, (i0 - 1) >> 4), c1x = Math.min(this.cx - 1, (i1 + 1) >> 4);
    const c0y = Math.max(0, (j0 - 1) >> 4), c1y = Math.min(this.cy - 1, (j1 + 1) >> 4);
    const c0z = Math.max(0, (k0 - 1) >> 4), c1z = Math.min(this.cz - 1, (k1 + 1) >> 4);
    for (let cy = c0y; cy <= c1y; cy++)
      for (let cz = c0z; cz <= c1z; cz++)
        for (let cx = c0x; cx <= c1x; cx++) this.dirty.add(cx + this.cx * (cz + this.cz * cy));
  }

  // 挖球形。power: 工具功率（1=十字镐）。返回各材质被挖穿的采样数
  digSphere(cx, cy, cz, r, power = 1, out = null) {
    const res = out || {};
    const i0 = Math.max(1, Math.floor(cx - r - 1)), i1 = Math.min(this.W - 1, Math.ceil(cx + r + 1));
    const j0 = Math.max(1, Math.floor(cy - r - 1)), j1 = Math.min(this.H - 1, Math.ceil(cy + r + 1));
    const k0 = Math.max(1, Math.floor(cz - r - 1)), k1 = Math.min(this.D - 1, Math.ceil(cz + r + 1));
    const d = this.d, mat = this.mat;
    let changed = false;
    for (let j = j0; j <= j1; j++) {
      const dy = j - cy;
      for (let k = k0; k <= k1; k++) {
        const dz = k - cz;
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const dx = i - cx;
          const sd = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
          const m = mat[b];
          const off = Math.max(0, MAT_INFO[m].hard - power) * 0.45;
          const nd = sd + off;
          if (nd < d[b]) {
            if (d[b] > 0 && nd <= 0) {
              res[m] = (res[m] || 0) + 1;
              mat[b] = MAT.AIR;
            }
            d[b] = nd;
            changed = true;
          }
        }
      }
    }
    if (changed) {
      this._markDirty(i0, j0, k0, i1, j1, k1);
      this.navDirty.push([i0 - 1, j0 - 3, k0 - 1, i1 + 1, j1 + 2, k1 + 1]);
    }
    return res;
  }

  // 回填实体（工程平台、钻出的落石等）。shape(x,y,z) 返回 <0 表示在实体内
  addSolid(i0, j0, k0, i1, j1, k1, shape, matId) {
    const d = this.d, mat = this.mat;
    i0 = Math.max(1, i0); j0 = Math.max(1, j0); k0 = Math.max(1, k0);
    i1 = Math.min(this.W - 1, i1); j1 = Math.min(this.H - 1, j1); k1 = Math.min(this.D - 1, k1);
    let changed = false;
    for (let j = j0; j <= j1; j++)
      for (let k = k0; k <= k1; k++) {
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          const s = shape(i, j, k);
          if (s === undefined) continue;
          const solid = -s;
          if (solid > d[b]) {
            d[b] = solid;
            if (solid > 0) mat[b] = matId;
            changed = true;
          }
        }
      }
    if (changed) {
      this._markDirty(i0, j0, k0, i1, j1, k1);
      this.navDirty.push([i0 - 1, j0 - 3, k0 - 1, i1 + 1, j1 + 2, k1 + 1]);
    }
    return changed;
  }

  // 圆柱平台（水平圆盘）
  addPlatform(cx, cy, cz, radius = 2.6, thickness = 0.55) {
    const i0 = Math.floor(cx - radius - 1), i1 = Math.ceil(cx + radius + 1);
    const j0 = Math.floor(cy - thickness - 1), j1 = Math.ceil(cy + thickness + 1);
    const k0 = Math.floor(cz - radius - 1), k1 = Math.ceil(cz + radius + 1);
    return this.addSolid(i0, j0, k0, i1, j1, k1, (i, j, k) => {
      const dx = i - cx, dz = k - cz, dy = j - cy;
      const rr = Math.sqrt(dx * dx + dz * dz) - radius;
      const hh = Math.abs(dy) - thickness;
      // 圆角盒 sdf
      const ax = Math.max(rr, 0), ay = Math.max(hh, 0);
      return Math.min(Math.max(rr, hh), 0) + Math.sqrt(ax * ax + ay * ay);
    }, MAT.PLATFORM);
  }

  // ---------- 导航 ----------
  recomputeNav(i0, j0, k0, i1, j1, k1) {
    i0 = Math.max(1, i0); j0 = Math.max(2, j0); k0 = Math.max(1, k0);
    i1 = Math.min(this.W - 1, i1); j1 = Math.min(this.H - 2, j1); k1 = Math.min(this.D - 1, k1);
    const d = this.d, nav = this.nav, sy = this.syStride, sx = this.sx;
    for (let j = j0; j <= j1; j++)
      for (let k = k0; k <= k1; k++) {
        let b = this.idx(i0, j, k);
        for (let i = i0; i <= i1; i++, b++) {
          nav[b] = d[b] < -0.3 && d[b + sy] < -0.1 && (d[b - sy] > 0 || d[b - 2 * sy] > 0) ? 1 : 0;
        }
      }
  }

  rebuildNavAll() {
    this.recomputeNav(1, 2, 1, this.W - 1, this.H - 2, this.D - 1);
  }

  flushNavDirty() {
    const list = this.navDirty;
    if (!list.length) return;
    for (let n = 0; n < list.length; n++) {
      const r = list[n];
      this.recomputeNav(r[0], r[1], r[2], r[3], r[4], r[5]);
    }
    list.length = 0;
  }

  // 找最近的可站立节点，返回索引或 -1
  findNode(x, y, z, rx = 2, ry = 2) {
    const ci = Math.round(x), cj = Math.round(y), ck = Math.round(z);
    let best = -1, bd = 1e9;
    for (let j = cj + ry; j >= cj - ry - 2; j--) {
      if (j < 2 || j > this.H - 2) continue;
      for (let k = ck - rx; k <= ck + rx; k++) {
        if (k < 1 || k > this.D - 1) continue;
        for (let i = ci - rx; i <= ci + rx; i++) {
          if (i < 1 || i > this.W - 1) continue;
          const b = this.idx(i, j, k);
          if (!this.nav[b]) continue;
          const dd = (i - x) * (i - x) + (k - z) * (k - z) + (j - y) * (j - y) * 0.5;
          if (dd < bd) {
            bd = dd;
            best = b;
          }
        }
      }
    }
    return best;
  }

  // 收集 cur 的邻居候选（写入 this._nb），返回数量
  _neighbors(cur) {
    const sx = this.sx, sz = this.sz, sy = this.syStride;
    const nav = this.nav, d = this.d, nb = this._nb;
    const i = cur % sx;
    const t = (cur - i) / sx;
    const k = t % sz;
    const j = (t - k) / sz;
    let n = 0;
    const W = this.W, D = this.D;
    for (let q = 0; q < 4; q++) {
      const dx = q === 0 ? 1 : q === 1 ? -1 : 0;
      const dz = q === 2 ? 1 : q === 3 ? -1 : 0;
      const ni = i + dx, nk = k + dz;
      if (ni < 1 || nk < 1 || ni > W - 1 || nk > D - 1) continue;
      const base = ni + sx * (nk + sz * j);
      if (nav[base]) {
        nb[n++] = base;
      } else if (d[base] < 0 && nav[base + sy]) {
        nb[n++] = base + sy; // 上台阶
      } else {
        for (let m = 1; m <= 4; m++) {
          const b2 = base - m * sy;
          if (j - m < 2 || d[b2] >= 0) break;
          if (nav[b2]) {
            nb[n++] = b2;
            break;
          }
        }
      }
    }
    // 垂直下落
    for (let m = 1; m <= 4; m++) {
      const b2 = cur - m * sy;
      if (j - m < 2 || d[b2] >= 0) break;
      if (nav[b2]) {
        nb[n++] = b2;
        break;
      }
    }
    return n;
  }

  // 以玩家为中心重算流场
  updateFlow(px, py, pz) {
    const dist = this.navDist, q = this.queue;
    dist.fill(32767);
    const start = this.findNode(px, py, pz, 3, 2);
    if (start < 0) return -1;
    let head = 0, tail = 0;
    dist[start] = 0;
    q[tail++] = start;
    while (head < tail) {
      const cur = q[head++];
      const cd = dist[cur];
      if (cd >= MAXD) continue;
      const n = this._neighbors(cur);
      for (let a = 0; a < n; a++) {
        const b = this._nb[a];
        if (dist[b] === 32767) {
          dist[b] = cd + 1;
          q[tail++] = b;
        }
      }
    }
    return start;
  }

  // 流场下一步节点；无路返回 -1
  nextNode(cur) {
    const dist = this.navDist;
    if (cur < 0 || dist[cur] === 32767) return -1;
    const n = this._neighbors(cur);
    let best = -1, bd = dist[cur];
    for (let a = 0; a < n; a++) {
      const b = this._nb[a];
      if (dist[b] < bd) {
        bd = dist[b];
        best = b;
      }
    }
    return best;
  }

  nodePos(b, out) {
    const sx = this.sx, sz = this.sz;
    const i = b % sx;
    const t = (b - i) / sx;
    const k = t % sz;
    out.x = i;
    out.z = k;
    out.y = (t - k) / sz;
    return out;
  }

  navDistAt(x, y, z) {
    const i = Math.round(x), j = Math.round(y), k = Math.round(z);
    if (!this.inb(i, j, k)) return 32767;
    return this.navDist[this.idx(i, j, k)];
  }

  // ---------- 网格 ----------
  _grow() {
    this._cap *= 2;
    const p = new Float32Array(this._cap * 3);
    p.set(this._pos);
    this._pos = p;
    const c = new Uint8Array(this._cap * 3);
    c.set(this._col);
    this._col = c;
    const g = new Uint8Array(this._cap);
    g.set(this._glow);
    this._glow = g;
  }

  meshChunk(cx, cy, cz) {
    const sx = this.sx, sz = this.sz, sy = this.syStride;
    const d = this.d, mat = this.mat;
    const i0 = cx * CH, j0 = cy * CH, k0 = cz * CH;
    const i1 = Math.min(i0 + CH, this.W), j1 = Math.min(j0 + CH, this.H), k1 = Math.min(k0 + CH, this.D);
    const ev = this._ev, ec = this._ec, eg = this._eg;
    const biome = this.biome;
    const noise = this.noise;
    let n = 0;
    const cd = new Float32Array(8);
    const cm = new Uint8Array(8);
    const cornerBase = new Int32Array(8);
    for (let c = 0; c < 8; c++) cornerBase[c] = COFF[c][0] + sx * COFF[c][2] + sy * COFF[c][1];
    const A = biome.rockA, B = biome.rockB, Cc = biome.rockC;

    for (let k = k0; k < k1; k++) {
      for (let j = j0; j < j1; j++) {
        let base = this.idx(i0, j, k);
        for (let i = i0; i < i1; i++, base++) {
          let ci = 0;
          for (let c = 0; c < 8; c++) {
            const v = d[base + cornerBase[c]];
            cd[c] = v;
            if (v < 0) ci |= CBIT[c];
          }
          if (ci === 0 || ci === 255) continue;
          const bits = edgeTable[ci];
          for (let c = 0; c < 8; c++) cm[c] = mat[base + cornerBase[c]];
          for (let e = 0; e < 12; e++) {
            if (!(bits & (1 << e))) continue;
            const a = EA[e], b = EB[e];
            const da = cd[a], db = cd[b];
            let t = da / (da - db);
            if (!(t >= 0 && t <= 1)) t = 0.5;
            const ca = COFF[a], cb = COFF[b];
            const x = i + ca[0] + (cb[0] - ca[0]) * t;
            const y = j + ca[1] + (cb[1] - ca[1]) * t;
            const z = k + ca[2] + (cb[2] - ca[2]) * t;
            ev[e * 3] = x;
            ev[e * 3 + 1] = y;
            ev[e * 3 + 2] = z;
            const solid = da > 0 ? a : b;
            const m = cm[solid];
            const info = MAT_INFO[m];
            let r, g, bl;
            if (m === MAT.ROCK) {
              const n1 = noise.noise3(x * 0.07, y * 0.07, z * 0.07) * 0.5 + 0.5;
              const n2 = noise.noise3(x * 0.31 + 40, y * 0.31, z * 0.31) * 0.5 + 0.5;
              const n3 = noise.noise3(x * 0.9, y * 0.9 + 11, z * 0.9) * 0.5 + 0.5;
              const tt = clamp(n1 * 1.25 - 0.12, 0, 1);
              r = A[0] + (B[0] - A[0]) * tt;
              g = A[1] + (B[1] - A[1]) * tt;
              bl = A[2] + (B[2] - A[2]) * tt;
              const hi = n2 * n2 * 0.55;
              r += (Cc[0] - r) * hi;
              g += (Cc[1] - g) * hi;
              bl += (Cc[2] - bl) * hi;
              const sh = 0.8 + 0.32 * n3;
              r *= sh; g *= sh; bl *= sh;
            } else {
              const sh = 0.86 + 0.28 * (noise.noise3(x * 0.8, y * 0.8, z * 0.8) * 0.5 + 0.5);
              r = info.color[0] * sh;
              g = info.color[1] * sh;
              bl = info.color[2] * sh;
            }
            ec[e * 3] = r;
            ec[e * 3 + 1] = g;
            ec[e * 3 + 2] = bl;
            eg[e] = info.glow;
          }
          // 实体方向（指向 d 增大）
          const gx = cd[1] + cd[3] + cd[5] + cd[7] - cd[0] - cd[2] - cd[4] - cd[6];
          const gy = cd[2] + cd[3] + cd[6] + cd[7] - cd[0] - cd[1] - cd[4] - cd[5];
          const gz = cd[4] + cd[5] + cd[6] + cd[7] - cd[0] - cd[1] - cd[2] - cd[3];
          const ti = ci << 4;
          for (let q = 0; triTable[ti + q] !== -1; q += 3) {
            let a = triTable[ti + q], b = triTable[ti + q + 1], c = triTable[ti + q + 2];
            const ax = ev[a * 3], ay = ev[a * 3 + 1], az = ev[a * 3 + 2];
            const ux = ev[b * 3] - ax, uy = ev[b * 3 + 1] - ay, uz = ev[b * 3 + 2] - az;
            const vx = ev[c * 3] - ax, vy = ev[c * 3 + 1] - ay, vz = ev[c * 3 + 2] - az;
            const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
            // 法线应指向空气（-梯度方向）
            if (nx * gx + ny * gy + nz * gz > 0) {
              const tmp = b;
              b = c;
              c = tmp;
            }
            if (n + 3 > this._cap) this._grow();
            const P = this._pos, C8 = this._col, G8 = this._glow;
            const o = n * 3;
            P[o] = ax; P[o + 1] = ay; P[o + 2] = az;
            P[o + 3] = ev[b * 3]; P[o + 4] = ev[b * 3 + 1]; P[o + 5] = ev[b * 3 + 2];
            P[o + 6] = ev[c * 3]; P[o + 7] = ev[c * 3 + 1]; P[o + 8] = ev[c * 3 + 2];
            for (let v = 0; v < 3; v++) {
              const e = v === 0 ? a : v === 1 ? b : c;
              C8[o + v * 3] = clamp(ec[e * 3] * 255, 0, 255);
              C8[o + v * 3 + 1] = clamp(ec[e * 3 + 1] * 255, 0, 255);
              C8[o + v * 3 + 2] = clamp(ec[e * 3 + 2] * 255, 0, 255);
              G8[n + v] = clamp(eg[e] * 127, 0, 255);
            }
            n += 3;
          }
        }
      }
    }
    if (n === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this._pos.slice(0, n * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this._col.slice(0, n * 3), 3, true));
    geo.setAttribute('aGlow', new THREE.BufferAttribute(this._glow.slice(0, n), 1, true));
    const center = new THREE.Vector3(i0 + CH * 0.5, j0 + CH * 0.5, k0 + CH * 0.5);
    geo.boundingSphere = new THREE.Sphere(center, CH * 0.9 + 1);
    geo.boundingBox = new THREE.Box3(
      new THREE.Vector3(i0, j0, k0),
      new THREE.Vector3(i0 + CH, j0 + CH, k0 + CH)
    );
    return geo;
  }

  rebuildChunk(cIdx) {
    const cx = cIdx % this.cx;
    const t = (cIdx - cx) / this.cx;
    const cz = t % this.cz;
    const cy = (t - cz) / this.cz;
    const old = this.chunkMeshes[cIdx];
    const geo = this.meshChunk(cx, cy, cz);
    if (!geo) {
      if (old) {
        this.group.remove(old);
        old.geometry.dispose();
        this.chunkMeshes[cIdx] = null;
      }
      return;
    }
    if (old) {
      old.geometry.dispose();
      old.geometry = geo;
    } else {
      const mesh = new THREE.Mesh(geo, this.material);
      mesh.matrixAutoUpdate = false;
      this.chunkMeshes[cIdx] = mesh;
      this.group.add(mesh);
    }
  }

  // 全量构建（异步分帧，支持进度回调）
  async buildAll(onProgress) {
    const total = this.cx * this.cy * this.cz;
    let done = 0;
    let last = performance.now();
    for (let c = 0; c < total; c++) {
      this.rebuildChunk(c);
      done++;
      if (performance.now() - last > 30) {
        if (onProgress) onProgress(done / total);
        await new Promise((r) => setTimeout(r, 0));
        last = performance.now();
      }
    }
    this.dirty.clear();
    if (onProgress) onProgress(1);
  }

  // 每帧重建脏块
  updateDirty(budget = 6) {
    if (this.dirty.size === 0) return 0;
    let n = 0;
    for (const c of this.dirty) {
      this.rebuildChunk(c);
      this.dirty.delete(c);
      if (++n >= budget) break;
    }
    return n;
  }

  dispose() {
    for (const m of this.chunkMeshes) if (m) m.geometry.dispose();
    this.group.clear();
    this.chunkMeshes.fill(null);
    this.material.dispose();
  }
}
