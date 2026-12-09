// 高精度多材质程序化建模引擎：8 合 1 物理表面标签 + 自动烘焙缝隙 AO 与凸棱掉漆磨损 + 精雕矮人/异虫/载具/全 17 件武器
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeGlowMaterial } from './world.js';
import { MAT } from './materials.js';
import { loft, placeGlove, visor } from './character-mesh.js';

// 工业/道具/武器/矮人表面物理材质 ID（与 world.js metal 着色器严格对应）
export const S_PAINT   = 0; // 工业烤漆装甲（带凸棱掉漆露钢银边）
export const S_STEEL   = 1; // 精工拉丝枪钢（高金属度+线性拉丝）
export const S_BRASS   = 2; // 锻造黄铜/黄金镶件
export const S_GRIP    = 3; // 战术防滑橡胶/皮革（菱形滚花法线）
export const S_WOOD    = 4; // 胡桃木纹/矮人编织大胡子（纤维纹路）
export const S_HAZARD  = 5; // 工业 45° 黄黑警戒斜纹涂装
export const S_CRYSTAL = 6; // 通透棱镜晶体（高折光边缘）
export const S_SKIN    = 7; // 矮人皮肤/哑光织物

// 异星生物表面材质 ID（与 world.js organic 着色器严格对应）
export const O_CHITIN = 0; // 硬质虹彩几丁质甲壳
export const O_FLESH  = 1; // 湿润脉动生物荧光弱点肉囊
export const O_BONE   = 2; // 骨质獠牙/利爪/骨刺

const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

// 给单个或一组几何体打上精确物理表面材质 ID
export function M(surfId, target) {
  if (!target) return target;
  if (Array.isArray(target)) {
    for (const g of target) M(surfId, g);
    return target;
  }
  const attr = target.attributes.aSurf;
  if (attr) {
    for (let i = 0; i < attr.count; i++) attr.setX(i, surfId);
    attr.needsUpdate = true;
  }
  return target;
}

// 统一预处理：转非索引 + 焊点多面体微扰 + 逐面立体明暗 + 写入 aSurf(matId, wear)
function prep(geo, color, glow = 0, jitter = 0, shadeAmt = 0.08, surfId = S_PAINT) {
  if (geo.index) geo = geo.toNonIndexed();
  geo.deleteAttribute('uv');
  const pos = geo.attributes.position;
  const n = pos.count;
  if (jitter > 0) {
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const kx = Math.round(x * 500), ky = Math.round(y * 500), kz = Math.round(z * 500);
      const jx = (hash3(kx, ky, kz) - 0.5) * 2 * jitter;
      const jy = (hash3(kx + 19, ky - 37, kz + 53) - 0.5) * 2 * jitter;
      const jz = (hash3(kx - 41, ky + 71, kz - 17) - 0.5) * 2 * jitter;
      pos.setXYZ(i, x + jx, y + jy, z + jz);
    }
    pos.needsUpdate = true;
  }
  const c = new Float32Array(n * 3);
  const g = new Float32Array(n).fill(glow);
  const surf = new Float32Array(n * 2);
  _c.set(color);
  for (let i = 0; i < n; i += 3) {
    _v0.fromBufferAttribute(pos, i);
    _v1.fromBufferAttribute(pos, i + 1);
    _v2.fromBufferAttribute(pos, i + 2);
    _a.subVectors(_v1, _v0);
    _b.subVectors(_v2, _v0);
    _a.cross(_b);
    const l = _a.length() || 1;
    const ny = _a.y / l;
    const fVar = (hash3(Math.round((_v0.x + _v1.x + _v2.x) * 90), Math.round((_v0.y + _v1.y + _v2.y) * 90), Math.round((_v0.z + _v1.z + _v2.z) * 90)) - 0.5) * shadeAmt * 0.55;
    const mul = glow > 0.4 ? 1.0 + ny * 0.04 : 1.0 + ny * shadeAmt + fVar;
    const r = Math.min(1, Math.max(0, _c.r * mul));
    const gr = Math.min(1, Math.max(0, _c.g * mul));
    const bl = Math.min(1, Math.max(0, _c.b * mul));
    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      const o = idx * 3;
      c[o] = r; c[o + 1] = gr; c[o + 2] = bl;
      surf[idx * 2] = surfId;
      surf[idx * 2 + 1] = 0.54;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  geo.setAttribute('aGlow', new THREE.BufferAttribute(g, 1));
  geo.setAttribute('aSurf', new THREE.BufferAttribute(surf, 2));
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return geo;
}

// 几何自动烘焙器：计算合并网格每个顶点的凸棱曲率（触发掉漆金属银边）与凹缝遮蔽（触发深邃接缝 AO 阴影），零运行时 GPU 开销！
function bakePolyWear(geo) {
  if (!geo) return geo;
  const pos = geo.attributes.position;
  const surf = geo.attributes.aSurf;
  if (!pos || !surf) return geo;
  const n = pos.count;
  let minX = 1e9, minY = 1e9, minZ = 1e9, maxX = -1e9, maxY = -1e9, maxZ = -1e9;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
  const spanY = Math.max(0.05, maxY - minY);
  const rad = Math.max(0.05, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5);
  const quant = 220 / Math.max(0.25, rad);

  // 1. 按空间焊点统计平滑法线 + 邻接边平均指向向量 + 统计平均三角形面积（区分窄倒角棱与宽平面）
  const vMap = new Map();
  const faceN = new Float32Array(n); // 存每个三角形法线（n/3 组 × 3）
  const triAreas = new Float32Array(n / 3);
  const keys = new Array(n);
  let areaSum = 0;
  for (let i = 0; i < n; i += 3) {
    const x0 = pos.getX(i), y0 = pos.getY(i), z0 = pos.getZ(i);
    const x1 = pos.getX(i + 1), y1 = pos.getY(i + 1), z1 = pos.getZ(i + 1);
    const x2 = pos.getX(i + 2), y2 = pos.getY(i + 2), z2 = pos.getZ(i + 2);
    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
    const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    const area = l * 0.5;
    triAreas[i / 3] = area;
    areaSum += area;
    nx /= l; ny /= l; nz /= l;
    faceN[i] = nx; faceN[i + 1] = ny; faceN[i + 2] = nz;

    const verts = [[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]];
    for (let k = 0; k < 3; k++) {
      const [vx0, vy0, vz0] = verts[k];
      const [va, vya, vza] = verts[(k + 1) % 3];
      const [vb, vyb, vzb] = verts[(k + 2) % 3];
      const key = `${Math.round(vx0 * quant)}_${Math.round(vy0 * quant)}_${Math.round(vz0 * quant)}`;
      keys[i + k] = key;
      let acc = vMap.get(key);
      if (!acc) {
        acc = { nx: 0, ny: 0, nz: 0, dx: 0, dy: 0, dz: 0, cnt: 0 };
        vMap.set(key, acc);
      }
      acc.nx += nx; acc.ny += ny; acc.nz += nz;
      acc.dx += (va - vx0) + (vb - vx0);
      acc.dy += (vya - vy0) + (vyb - vy0);
      acc.dz += (vza - vz0) + (vzb - vz0);
      acc.cnt++;
    }
  }
  const avgArea = areaSum / Math.max(1, n / 3);

  // 2. 宽大平面只保留干净的接缝 AO；只有真正窄倒角凸棱才推高到 0.80..0.96 触发金属棱光！
  for (let i = 0; i < n; i += 3) {
    const fnx = faceN[i], fny = faceN[i + 1], fnz = faceN[i + 2];
    const isBevelStrip = triAreas[i / 3] < avgArea * 0.72;
    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      const acc = vMap.get(keys[idx]);
      const nl = Math.hypot(acc.nx, acc.ny, acc.nz) || 1;
      const snx = acc.nx / nl, sny = acc.ny / nl, snz = acc.nz / nl;
      const dl = Math.hypot(acc.dx, acc.dy, acc.dz) || 1;
      const convDot = (acc.dx * snx + acc.dy * sny + acc.dz * snz) / dl;
      const sharp = Math.max(0, 1 - Math.max(0, fnx * snx + fny * sny + fnz * snz));
      let val = 0.56;
      if (convDot < -0.10 && isBevelStrip) {
        // 仅限窄倒角棱面 -> 触发精致金属棱边微光
        val = 0.74 + Math.min(0.24, sharp * 0.72 + Math.abs(convDot) * 0.16);
      } else if (convDot > 0.05) {
        // 凹缝/内角 -> 深邃接缝 AO 阴影
        val = 0.42 - Math.min(0.34, sharp * 0.60 + convDot * 0.34);
      }
      const px = pos.getX(idx), py = pos.getY(idx), pz = pos.getZ(idx);
      const yFrac = (py - minY) / spanY;
      const rFrac = Math.min(1, Math.hypot(px - cx, py - cy, pz - cz) / rad);
      const hemi = (yFrac - 0.38) * 0.11 + fny * 0.08 + (rFrac - 0.52) * 0.08;
      const cap = isBevelStrip ? 0.98 : 0.72;
      surf.setY(idx, Math.min(cap, Math.max(0.06, val + hemi)));
    }
  }
  surf.needsUpdate = true;
  return geo;
}

function place(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  geo.applyMatrix4(_m);
  return geo;
}

// 45° 倒角八棱装甲块
export function CB(w, h, d, bevel, color, glow = 0, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, surf = S_PAINT) {
  const b = Math.min(bevel, Math.min(w, h, d) * 0.28);
  const hw = Math.max(0.002, w * 0.5 - b);
  const hh = Math.max(0.002, h * 0.5 - b);
  const c = Math.min(b * 0.9, Math.min(hw, hh) * 0.55);
  const sh = new THREE.Shape();
  sh.moveTo(-hw + c, -hh);
  sh.lineTo(hw - c, -hh);
  sh.lineTo(hw, -hh + c);
  sh.lineTo(hw, hh - c);
  sh.lineTo(hw - c, hh);
  sh.lineTo(-hw + c, hh);
  sh.lineTo(-hw, hh - c);
  sh.lineTo(-hw, -hh + c);
  sh.closePath();
  const depth = Math.max(0.002, d - b * 2);
  const geo = new THREE.ExtrudeGeometry(sh, {
    depth,
    bevelEnabled: b > 0.001,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  return place(prep(geo, color, glow, 0, 0.08, surf), x, y, z, rx, ry, rz);
}

// 2D 多边形轮廓带 45° 倒角挤出
export function PROF(pts, depth, bevel, color, glow = 0, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, surf = S_PAINT) {
  const sh = new THREE.Shape();
  sh.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
  sh.closePath();
  const b = Math.min(bevel, depth * 0.35);
  const d0 = Math.max(0.002, depth - b * 2);
  const geo = new THREE.ExtrudeGeometry(sh, {
    depth: d0,
    bevelEnabled: b > 0.0005,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -d0 * 0.5);
  return place(prep(geo, color, glow, 0, 0.08, surf), x, y, z, rx, ry, rz);
}

// 多面体车削回转体
export function LTH(pts, seg, color, glow = 0, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, jitter = 0, surf = S_PAINT) {
  const v2 = pts.map(([r, py]) => new THREE.Vector2(Math.max(0.0001, r), py));
  const geo = new THREE.LatheGeometry(v2, seg);
  return place(prep(geo, color, glow, jitter, 0.08, surf), x, y, z, rx, ry, rz);
}

export const B = (w, h, d, color, glow, x, y, z, rx, ry, rz, surf = S_PAINT) =>
  CB(w, h, d, Math.min(w, h, d) * 0.14, color, glow, x, y, z, rx, ry, rz, surf);
export const CY = (rt, rb, h, seg, color, glow, x, y, z, rx, ry, rz, surf = S_STEEL) =>
  place(prep(new THREE.CylinderGeometry(rt, rb, h, Math.max(6, seg)), color, glow, 0, 0.08, surf), x, y, z, rx, ry, rz);
export const SP = (r, detail, color, glow, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, jitter = 0, surf = S_PAINT) =>
  place(prep(new THREE.IcosahedronGeometry(r, detail), color, glow, jitter, 0.08, surf), x, y, z, rx, ry, rz, sx, sy, sz);
export const CN = (r, h, seg, color, glow, x, y, z, rx, ry, rz, surf = S_STEEL) =>
  place(prep(new THREE.ConeGeometry(r, h, Math.max(5, seg)), color, glow, 0, 0.08, surf), x, y, z, rx, ry, rz);
export const TR = (r, tube, color, glow, x, y, z, rx, ry, rz, seg = 12, surf = S_STEEL) =>
  place(prep(new THREE.TorusGeometry(r, tube, 6, seg), color, glow, 0, 0.08, surf), x, y, z, rx, ry, rz);

export function SEG(ax, ay, az, bx, by, bz, th, color, glow = 0, th2 = th * 0.72, seg = 6, surf = S_STEEL) {
  _d.set(bx - ax, by - ay, bz - az);
  const len = _d.length() || 0.001;
  _d.normalize();
  const geo = prep(new THREE.CylinderGeometry(th2 * 0.56, th * 0.56, len, seg), color, glow, 0, 0.08, surf);
  _q.setFromUnitVectors(_y, _d);
  _m.compose(_p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _q, _s.set(1, 1, 1));
  geo.applyMatrix4(_m);
  return geo;
}

// 异虫/矮人弧形倒角拱甲片（平滑穹顶轮廓）
function CARAPACE(w, h, d, color, glow, x, y, z, rx = 0, ry = 0, rz = 0, surf = O_CHITIN) {
  const hw = w * 0.5;
  const pts = [
    [-hw, -h * 0.32],
    [-hw * 0.72, h * 0.34],
    [-hw * 0.3, h * 0.62],
    [0, h * 0.72],
    [hw * 0.3, h * 0.62],
    [hw * 0.72, h * 0.34],
    [hw, -h * 0.32],
    [hw * 0.76, -h * 0.52],
    [0, -h * 0.06],
    [-hw * 0.76, -h * 0.52],
  ];
  return PROF(pts, d, Math.min(w, h, d) * 0.14, color, glow, x, y, z, rx, ry, rz, surf);
}

export const merge = (list) => {
  const flat = list.flat().filter(Boolean);
  if (!flat.length) return null;
  const merged = mergeGeometries(flat, false);
  return bakePolyWear(merged);
};

// ---------- 高精度三段装甲节肢蛛腿（股节背甲 + 倒刺膝冠 + 弧弯胫节 + 骨质利爪） ----------
function legPair(color, colorJoint, zs, reach = 1, thick = 0.095, y0 = 0.6, clawColor = 0xe9dcc0) {
  const A = [], Bq = [];
  zs.forEach((z, i) => {
    const zFan = (i - (zs.length - 1) * 0.5) * -0.22 * reach;
    for (const side of [-1, 1]) {
      const cx = side * (0.34 + 0.1 * reach), cy = y0 + 0.08;
      const kx = side * (0.64 + 0.38 * reach), ky = y0 + 0.50 * reach, kz = z + zFan * 0.52;
      const mx = side * (0.90 + 0.48 * reach), my = y0 * 0.42, mz = z + zFan * 0.88;
      const fx = side * (0.98 + 0.52 * reach), fz = z + zFan * 1.08;
      const midFX = (cx + kx) * 0.5, midFY = (cy + ky) * 0.5 + thick * 0.42, midFZ = (z + kz) * 0.5;
      const parts = [
        SP(thick * 0.88, 1, colorJoint, 0, side * 0.28, y0, z, 1, 1, 1, 0, 0, 0, 0, O_CHITIN),
        SEG(side * 0.24, y0, z, cx, cy, z, thick * 1.32, colorJoint, 0, thick * 1.12, 6, O_CHITIN),
        SEG(cx, cy, z, kx, ky, kz, thick * 1.28, color, 0, thick * 0.98, 6, O_CHITIN),
        // 股节背侧锯齿甲片（彻底告别光棍腿！）
        CB(thick * 1.3, thick * 0.72, thick * 2.4, thick * 0.16, colorJoint, 0, midFX, midFY, midFZ, 0.25, side * 0.35, -side * 0.45, O_CHITIN),
        // 重装棱角膝甲 + 双尖膝刺
        SP(thick * 1.02, 1, colorJoint, 0, kx, ky, kz, 1.18, 1.05, 1.28, 0, 0, 0, 0.01, O_CHITIN),
        CN(thick * 0.46, thick * 2.1, 5, clawColor, 0, kx + side * thick * 0.3, ky + thick * 1.0, kz, 0, 0, -side * 0.36, O_BONE),
        SEG(kx, ky, kz, mx, my, mz, thick * 0.98, color, 0, thick * 0.62, 6, O_CHITIN),
        // 胫节倒刺
        CN(thick * 0.3, thick * 1.1, 5, clawColor, 0, (kx + mx) * 0.5 + side * thick * 0.25, (ky + my) * 0.5, (kz + mz) * 0.5, 0, 0, -side * 0.75, O_BONE),
        SP(thick * 0.66, 1, colorJoint, 0, mx, my, mz, 1, 1, 1, 0, 0, 0, 0, O_CHITIN),
        // 骨质弯钩利爪
        SEG(mx, my, mz, fx, 0.02, fz, thick * 0.62, clawColor, 0, thick * 0.14, 6, O_BONE),
      ];
      ((i + (side > 0 ? 1 : 0)) % 2 === 0 ? A : Bq).push(...parts);
    }
  });
  return [merge(A), merge(Bq)];
}

// 凶猛多排弯曲獠牙 / 巨颚（外大颚 + 内尖牙 + 颚甲）
function mandibles(color, y, z, w, len, r, inner = true) {
  const arr = [];
  for (const s of [-1, 1]) {
    const mx = s * (w + len * 0.25), my = y - r * 0.16, mz = z + len * 0.56;
    const tx = s * (w * 0.34), ty = y - r * 0.52, tz = z + len * 1.12;
    arr.push(
      SP(r * 1.18, 1, 0x26141a, 0, s * w, y, z, 1, 1, 1, 0, 0, 0, 0, O_CHITIN),
      SEG(s * w, y, z, mx, my, mz, r * 2.15, color, 0, r * 1.38, 6, O_BONE),
      SEG(mx, my, mz, tx, ty, tz, r * 1.38, color, 0, r * 0.18, 5, O_BONE)
    );
    if (inner) {
      arr.push(
        SEG(s * w * 0.55, y - r * 0.42, z + len * 0.08, s * w * 0.30, y - r * 0.82, z + len * 0.68, r * 1.28, color, 0, r * 0.18, 5, O_BONE),
        SEG(s * w * 0.24, y + r * 0.12, z + len * 0.16, s * w * 0.16, y - r * 0.42, z + len * 0.52, r * 0.92, color, 0, r * 0.14, 5, O_BONE)
      );
    }
  }
  return arr;
}

const BONE = 0xefe3c8;

// ---------- 10 种高面数虹彩几丁质异虫 ----------
function buildSwarmer() {
  const body = merge([
    SP(0.42, 2, 0x6b3228, 0, 0, 0.48, -0.14, 0.96, 0.72, 1.42, 0, 0, 0, 0.03, O_CHITIN),
    CARAPACE(0.72, 0.26, 0.64, 0x3b1a15, 0, 0, 0.68, -0.12, 0.16, 0, 0, O_CHITIN),
    CARAPACE(0.58, 0.22, 0.44, 0x2e130f, 0, 0, 0.64, -0.52, 0.08, 0, 0, O_CHITIN),
    SP(0.28, 2, 0xb86a42, 0.22, 0, 0.48, 0.48, 1.08, 0.88, 1.12, 0, 0, 0, 0.02, O_FLESH),
    CARAPACE(0.54, 0.16, 0.36, 0x3b1a15, 0, 0, 0.66, 0.46, 0.28, 0, 0, O_CHITIN),
    SP(0.16, 1, 0xffe0b0, 0.95, 0, 0.43, 0.72, 1.2, 0.55, 0.6, 0, 0, 0, 0, O_FLESH),
    CN(0.07, 0.28, 5, BONE, 0, 0, 0.88, -0.22, -0.35, 0, 0, O_BONE),
    ...mandibles(BONE, 0.42, 0.66, 0.11, 0.34, 0.045, false),
  ]);
  const [A, Bq] = legPair(0x52251d, 0x321410, [0.28, 0.0, -0.28], 0.74, 0.068, 0.46);
  return {
    body, legsA: A, legsB: Bq, scale: 0.56,
    hits: [{ x: 0, y: 0.28, z: 0.05, r: 0.38 }, { x: 0, y: 0.3, z: 0.34, r: 0.24, weak: 1.8 }],
    pivotY: 0.26,
  };
}

function buildGrunt(slasher) {
  const c1 = slasher ? 0x3b141c : 0x452d3e;
  const c2 = slasher ? 0x5c1c28 : 0x5e4152;
  const c3 = slasher ? 0xa8363c : 0x9c5e5a;
  const ridge = slasher ? 0x1e090d : 0x241621;
  const parts = [
    SP(0.5, 2, c1, 0, 0, 0.62, -0.52, 1.18, 0.86, 1.54, 0, 0, 0, 0.035, O_CHITIN),
    CARAPACE(1.10, 0.36, 0.62, ridge, 0, 0, 0.98, 0.16, 0.20, 0, 0, O_CHITIN),
    CARAPACE(1.00, 0.34, 0.58, ridge, 0, 0, 0.96, -0.34, 0.10, 0, 0, O_CHITIN),
    CARAPACE(0.84, 0.28, 0.48, ridge, 0, 0, 0.88, -0.82, -0.08, 0, 0, O_CHITIN),
    SP(0.44, 2, c2, 0, 0, 0.62, 0.18, 1.24, 0.9, 1.14, 0, 0, 0, 0.025, O_CHITIN),
    CB(0.20, 0.36, 0.76, 0.04, ridge, 0, 0.58, 0.72, -0.1, 0, 0.12, -0.32, O_CHITIN),
    CB(0.20, 0.36, 0.76, 0.04, ridge, 0, -0.58, 0.72, -0.1, 0, -0.12, 0.32, O_CHITIN),
    // 凶恶眉甲 + 血口弱点 + 双排弯牙
    SP(0.34, 2, c3, 0.24, 0, 0.58, 0.74, 1.24, 0.88, 1.06, 0, 0, 0, 0.02, O_FLESH),
    CARAPACE(0.78, 0.24, 0.50, ridge, 0, 0, 0.84, 0.74, 0.34, 0, 0, O_CHITIN),
    SP(0.22, 1, 0xffc6a8, 0.85, 0, 0.48, 0.98, 1.16, 0.62, 0.56, 0, 0, 0, 0, O_FLESH),
    ...mandibles(BONE, 0.48, 0.9, 0.2, 0.48, 0.072, true),
    CN(0.085, 0.42, 5, slasher ? BONE : ridge, 0, 0, 1.22, 0.02, -0.25, 0, 0, slasher ? O_BONE : O_CHITIN),
    CN(0.08, 0.38, 5, slasher ? BONE : ridge, 0, 0, 1.18, -0.45, -0.35, 0, 0, slasher ? O_BONE : O_CHITIN),
    CN(0.07, 0.32, 5, slasher ? BONE : ridge, 0, 0, 1.06, -0.88, -0.45, 0, 0, slasher ? O_BONE : O_CHITIN),
    CN(0.06, 0.3, 5, BONE, 0, 0.38, 1.06, -0.22, -0.2, 0, -0.42, O_BONE),
    CN(0.06, 0.3, 5, BONE, 0, -0.38, 1.06, -0.22, -0.2, 0, 0.42, O_BONE),
  ];
  if (slasher) {
    parts.push(
      CARAPACE(1.14, 0.14, 0.16, 0xe8423a, 0.72, 0, 1.10, 0.22, 0.2, 0, 0, O_FLESH),
      CARAPACE(1.04, 0.14, 0.16, 0xe8423a, 0.72, 0, 1.08, -0.3, 0.1, 0, 0, O_FLESH)
    );
    for (const s of [-1, 1]) {
      parts.push(
        SEG(s * 0.42, 0.72, 0.45, s * 0.95, 1.46, 0.88, 0.22, c2, 0, 0.16, 6, O_CHITIN),
        SP(0.16, 1, ridge, 0, s * 0.95, 1.46, 0.88, 1, 1, 1, 0, 0, 0, 0, O_CHITIN),
        SEG(s * 0.95, 1.46, 0.88, s * 0.74, 0.68, 1.66, 0.18, BONE, 0, 0.12, 6, O_BONE),
        PROF([[0, 0], [0.16, 0.12], [0.06, 0.78], [-0.08, 0.4]], 0.06, 0.015, BONE, 0.15, s * 0.7, 0.5, 1.78, 2.3, 0, s * 0.12, O_BONE)
      );
    }
  }
  const body = merge(parts);
  const [A, Bq] = legPair(slasher ? 0x341118 : 0x362330, slasher ? 0x631e2b : 0x4f3546, [0.36, 0.0, -0.4], slasher ? 1.1 : 1.0, 0.095, 0.58);
  const sc = slasher ? 1.12 : 1;
  return {
    body, legsA: A, legsB: Bq, scale: sc,
    hits: [
      { x: 0, y: 0.6 * sc, z: -0.15 * sc, r: 0.74 * sc },
      { x: 0, y: 0.58 * sc, z: 0.74 * sc, r: 0.42 * sc, weak: 2.0 },
    ],
    pivotY: 0.58 * sc,
  };
}

function buildExploder() {
  const body = merge([
    SP(0.64, 2, 0xd66424, 0.95, 0, 0.84, -0.34, 1.16, 1.12, 1.3, 0, 0, 0, 0.045, O_FLESH),
    SP(0.3, 1, 0xffe066, 1.7, 0.4, 1.24, -0.38, 1.1, 1.0, 1.1, 0, 0, 0, 0.02, O_FLESH),
    SP(0.26, 1, 0xffe066, 1.7, -0.36, 1.28, -0.14, 1.0, 1.1, 1.0, 0, 0, 0, 0.02, O_FLESH),
    SP(0.24, 1, 0xffaa33, 1.55, 0, 1.4, -0.58, 1, 1, 1, 0, 0, 0, 0, O_FLESH),
    SP(0.2, 1, 0xffe880, 1.75, 0.25, 0.96, -0.88, 1, 1, 1, 0, 0, 0, 0, O_FLESH),
    CARAPACE(0.92, 0.28, 0.52, 0x2b1610, 0, 0, 0.76, 0.14, 0.26, 0, 0, O_CHITIN),
    SP(0.32, 2, 0x45241b, 0, 0, 0.58, 0.26, 1.12, 0.94, 1.02, 0, 0, 0, 0.02, O_CHITIN),
    SP(0.26, 2, 0xa85838, 0.45, 0, 0.54, 0.66, 1.14, 0.94, 1.12, 0, 0, 0, 0, O_FLESH),
    ...mandibles(BONE, 0.46, 0.8, 0.13, 0.34, 0.055),
  ]);
  const [A, Bq] = legPair(0x3a1e16, 0x6b3220, [0.3, -0.02, -0.36], 0.94, 0.082, 0.54);
  return {
    body, legsA: A, legsB: Bq, scale: 0.9,
    hits: [{ x: 0, y: 0.74, z: -0.25, r: 0.72 }, { x: 0, y: 0.54, z: 0.62, r: 0.34, weak: 2.2 }],
    pivotY: 0.54,
  };
}

function buildSpitter() {
  const body = merge([
    SP(0.48, 2, 0x2a4a28, 0, 0, 0.62, -0.42, 1.18, 0.88, 1.4, 0, 0, 0, 0.03, O_CHITIN),
    CARAPACE(0.94, 0.3, 0.56, 0x1e361c, 0, 0, 0.88, 0.14, 0.18, 0, 0, O_CHITIN),
    SP(0.4, 2, 0x99e048, 1.1, 0, 1.1, -0.44, 1.1, 0.96, 1.12, 0, 0, 0, 0.03, O_FLESH),
    SP(0.21, 1, 0xc8ff6a, 1.5, 0.3, 1.26, -0.52, 1, 1, 1, 0, 0, 0, 0, O_FLESH),
    SP(0.21, 1, 0xc8ff6a, 1.5, -0.3, 1.26, -0.52, 1, 1, 1, 0, 0, 0, 0, O_FLESH),
    SP(0.38, 2, 0x3b5e36, 0, 0, 0.62, 0.2, 1.16, 0.92, 1.08, 0, 0, 0, 0, O_CHITIN),
    SEG(0, 0.72, 0.28, 0, 1.32, 0.72, 0.34, 0x426b3b, 0, 0.24, 8, O_CHITIN),
    SP(0.32, 2, 0x62994e, 0.32, 0, 1.42, 0.86, 1.16, 0.96, 1.22, 0, 0, 0, 0.02, O_FLESH),
    LTH([[0.18, 0], [0.15, 0.16], [0.09, 0.34], [0.12, 0.42]], 8, 0x99e048, 1.05, 0, 1.38, 1.12, Math.PI / 2, 0, 0, 0, O_FLESH),
    ...mandibles(BONE, 1.3, 1.08, 0.15, 0.34, 0.055),
  ]);
  const [A, Bq] = legPair(0x21381f, 0x3b5e36, [0.34, 0.0, -0.4], 1.06, 0.092, 0.58);
  return {
    body, legsA: A, legsB: Bq, scale: 1.05,
    hits: [{ x: 0, y: 0.68, z: -0.1, r: 0.74 }, { x: 0, y: 1.4, z: 0.86, r: 0.42, weak: 2.0 }],
    pivotY: 0.58,
  };
}

function buildWebSpitter() {
  const body = merge([
    SP(0.44, 2, 0x2c1e42, 0, 0, 0.58, -0.44, 1.16, 0.78, 1.44, 0, 0, 0, 0.025, O_CHITIN),
    SP(0.3, 2, 0xb866ff, 1.25, 0, 0.88, -0.7, 1.12, 0.76, 1.12, 0, 0, 0, 0.02, O_FLESH),
    CARAPACE(0.86, 0.24, 0.54, 0x1e132e, 0, 0, 0.84, 0.12, 0.18, 0, 0, O_CHITIN),
    CARAPACE(0.78, 0.12, 0.18, 0xc880ff, 0.98, 0, 0.94, 0.16, 0.18, 0, 0, O_FLESH),
    SP(0.36, 2, 0x3f285e, 0, 0, 0.58, 0.18, 1.12, 0.82, 1.06, 0, 0, 0, 0, O_CHITIN),
    SP(0.28, 2, 0x613d87, 0.35, 0, 0.68, 0.74, 1.22, 0.86, 1.12, 0, 0, 0, 0, O_CHITIN),
    SP(0.065, 1, 0xff80ff, 2.3, 0.14, 0.76, 0.96, 1, 1, 1, 0, 0, 0, 0, O_FLESH),
    SP(0.065, 1, 0xff80ff, 2.3, -0.14, 0.76, 0.96, 1, 1, 1, 0, 0, 0, 0, O_FLESH),
    SP(0.052, 1, 0xff80ff, 2.3, 0.06, 0.82, 1.0, 1, 1, 1, 0, 0, 0, 0, O_FLESH),
    SP(0.052, 1, 0xff80ff, 2.3, -0.06, 0.82, 1.0, 1, 1, 1, 0, 0, 0, 0, O_FLESH),
    ...mandibles(0xe5d4ff, 0.58, 0.92, 0.15, 0.36, 0.052),
  ]);
  const [A, Bq] = legPair(0x211532, 0x5c3a80, [0.34, 0.05, -0.25, -0.52], 1.14, 0.068, 0.55, 0xc880ff);
  return {
    body, legsA: A, legsB: Bq, scale: 0.94,
    hits: [{ x: 0, y: 0.58, z: -0.12, r: 0.65 }, { x: 0, y: 0.68, z: 0.76, r: 0.38, weak: 2.2 }],
    pivotY: 0.55,
  };
}

function buildWarden() {
  const c1 = 0x4c2e4d, c2 = 0x6b4569, dk = 0x2a162c;
  const body = merge([
    SP(0.58, 2, c1, 0, 0, 0.88, -0.45, 1.2, 0.95, 1.4, 0, 0, 0, 0.03, O_CHITIN),
    CARAPACE(1.26, 0.38, 0.74, dk, 0, 0, 1.24, 0.25, 0.22, 0, 0, O_CHITIN),
    SP(0.54, 2, 0xff6ad5, 1.95, 0, 1.58, -0.25, 1.04, 1.2, 1.06, 0, 0, 0, 0.03, O_FLESH),
    TR(0.64, 0.055, 0xffa6eb, 1.55, 0, 1.58, -0.25, Math.PI / 2, 0, 0, 14, O_FLESH),
    TR(0.6, 0.045, dk, 0, 0, 1.58, -0.25, 0.5, 0.4, 0, 14, O_CHITIN),
    TR(0.6, 0.045, dk, 0, 0, 1.58, -0.25, -0.5, -0.4, 0, 14, O_CHITIN),
    SP(0.44, 2, c2, 0, 0, 0.84, 0.32, 1.18, 0.92, 1.08, 0, 0, 0, 0, O_CHITIN),
    SP(0.34, 2, 0xa86ea0, 0.3, 0, 0.82, 0.92, 1.15, 0.9, 1.1, 0, 0, 0, 0, O_FLESH),
    CARAPACE(0.72, 0.22, 0.48, dk, 0, 0, 1.06, 0.9, 0.3, 0, 0, O_CHITIN),
    ...mandibles(BONE, 0.72, 1.1, 0.18, 0.44, 0.068),
    CN(0.12, 0.65, 6, dk, 0, 0.55, 1.4, -0.25, 0, 0, -0.42, O_CHITIN),
    CN(0.12, 0.65, 6, dk, 0, -0.55, 1.4, -0.25, 0, 0, 0.42, O_CHITIN),
  ]);
  const [A, Bq] = legPair(dk, c2, [0.36, -0.05, -0.46], 1.26, 0.1, 0.82);
  return {
    body, legsA: A, legsB: Bq, scale: 1.15,
    hits: [
      { x: 0, y: 0.85, z: -0.1, r: 0.92, armor: 0.75 },
      { x: 0, y: 1.58, z: -0.25, r: 0.66, weak: 2.5 },
    ],
    pivotY: 0.82,
  };
}

function buildPraetorian() {
  const c1 = 0x3f4f3a, c2 = 0x56694c, arm = 0xc9b892, dk = 0x232b20;
  const body = merge([
    SP(0.76, 2, c1, 0, 0, 0.98, -0.48, 1.32, 1.0, 1.5, 0, 0, 0, 0.04, O_CHITIN),
    // 翠绿脉动发光尾部弱点腺体
    SP(0.58, 2, 0xa8f244, 1.75, 0, 1.24, -1.18, 1.26, 0.88, 1.1, 0, 0, 0, 0.04, O_FLESH),
    SP(0.34, 1, 0xd8ff7a, 1.95, 0, 1.36, -1.52, 1.0, 0.74, 0.74, 0, 0, 0, 0, O_FLESH),
    // 叠瓦重甲背壳 + 背脊骨刺
    CARAPACE(1.82, 0.58, 0.98, arm, 0, 0, 1.66, -0.35, 0.16, 0, 0, O_CHITIN),
    CARAPACE(1.62, 0.54, 0.90, arm, 0, 0, 1.64, 0.42, 0.22, 0, 0, O_CHITIN),
    CARAPACE(1.28, 0.48, 0.74, dk, 0, 0, 1.44, 1.04, 0.34, 0, 0, O_CHITIN),
    CN(0.16, 0.62, 5, BONE, 0, 0.52, 1.96, 0.1, -0.2, 0, -0.32, O_BONE),
    CN(0.16, 0.62, 5, BONE, 0, -0.52, 1.96, 0.1, -0.2, 0, 0.32, O_BONE),
    CB(0.24, 0.7, 1.38, 0.06, arm, 0, 0.98, 1.2, 0.08, 0, 0.06, -0.28, O_CHITIN),
    CB(0.24, 0.7, 1.38, 0.06, arm, 0, -0.98, 1.2, 0.08, 0, -0.06, 0.28, O_CHITIN),
    SP(0.62, 2, c2, 0, 0, 0.96, 0.4, 1.32, 1.02, 1.14, 0, 0, 0, 0.03, O_CHITIN),
    SP(0.48, 2, dk, 0, 0, 0.82, 1.14, 1.35, 0.96, 1.2, 0, 0, 0, 0.025, O_CHITIN),
    SP(0.28, 1, 0xa8f244, 1.1, 0, 0.68, 1.54, 1.1, 0.5, 0.5, 0, 0, 0, 0, O_FLESH),
    ...mandibles(BONE, 0.68, 1.48, 0.34, 0.82, 0.12),
    SEG(0.64, 0.98, 0.64, 1.44, 1.7, 1.18, 0.34, dk, 0, 0.26, 7, O_CHITIN),
    SP(0.24, 1, arm, 0, 1.44, 1.7, 1.18, 1, 1, 1, 0, 0, 0, 0, O_CHITIN),
    SEG(1.44, 1.7, 1.18, 1.58, 0.16, 1.74, 0.28, arm, 0, 0.12, 7, O_BONE),
    SEG(-0.64, 0.98, 0.64, -1.44, 1.7, 1.18, 0.34, dk, 0, 0.26, 7, O_CHITIN),
    SP(0.24, 1, arm, 0, -1.44, 1.7, 1.18, 1, 1, 1, 0, 0, 0, 0, O_CHITIN),
    SEG(-1.44, 1.7, 1.18, -1.58, 0.16, 1.74, 0.28, arm, 0, 0.12, 7, O_BONE),
  ]);
  const [A, Bq] = legPair(0x3a4735, dk, [0.34, -0.15, -0.62], 1.5, 0.155, 0.92, arm);
  return {
    body, legsA: A, legsB: Bq, scale: 1,
    hits: [
      { x: 0, y: 1.05, z: -0.1, r: 1.26, armor: 0.42 },
      { x: 0, y: 0.9, z: 1.15, r: 0.74, armor: 0.42 },
      { x: 0, y: 1.28, z: -1.25, r: 0.82, weak: 2.6 },
    ],
    pivotY: 0.92,
  };
}

function buildMactera() {
  const body = merge([
    SP(0.44, 2, 0x2f3e59, 0, 0, 0.08, 0, 0.96, 0.86, 1.58, 0, 0, 0, 0.025, O_CHITIN),
    CARAPACE(0.78, 0.24, 0.98, 0x1d2738, 0, 0, 0.44, -0.05, 0.12, 0, 0, O_CHITIN),
    SP(0.34, 2, 0x4f6d96, 0.18, 0, 0.14, 0.78, 1.05, 0.96, 1.12, 0, 0, 0, 0, O_CHITIN),
    SP(0.36, 2, 0xffc84a, 1.75, 0, -0.26, 0.1, 0.92, 0.86, 1.16, 0, 0, 0, 0.025, O_FLESH),
    LTH([[0.15, 0], [0.11, 0.26], [0.02, 0.62]], 7, 0x9ab8e0, 0.25, 0, 0.06, 0.95, Math.PI / 2, 0, 0, 0, O_BONE),
    ...mandibles(BONE, -0.02, 0.96, 0.18, 0.38, 0.055, false),
    SEG(0, 0.04, -0.62, 0, -0.14, -1.44, 0.2, 0x222f45, 0, 0.1, 6, O_CHITIN),
    SP(0.22, 1, 0xff9a3a, 1.2, 0, -0.16, -1.58, 1, 1, 1.5, 0, 0, 0, 0, O_FLESH),
  ]);
  const wing = (s) =>
    merge([
      SEG(s * 0.28, 0.22, 0.08, s * 1.52, 0.36, -0.16, 0.07, 0x222f45, 0, 0.035, 6, O_CHITIN),
      SEG(s * 0.4, 0.2, 0.02, s * 1.25, 0.1, -0.42, 0.04, 0x222f45, 0, 0.02, 5, O_CHITIN),
      PROF([[0, 0], [s * 1.45, 0.16], [s * 1.9, -0.12], [s * 1.1, -0.52], [s * 0.12, -0.35]], 0.035, 0.008, 0x9cc4f0, 0.36, s * 0.24, 0.18, 0.02, Math.PI / 2, 0, 0, O_FLESH),
    ]);
  return {
    body, legsA: wing(-1), legsB: wing(1), scale: 1, flying: true,
    hits: [
      { x: 0, y: 0.08, z: 0, r: 0.75 },
      { x: 0, y: -0.26, z: 0.15, r: 0.46, weak: 2.2 },
      { x: 0, y: 0.14, z: 0.85, r: 0.38, weak: 2.0 },
    ],
    pivotY: 0.16,
  };
}

// 无畏巨虫重塑：黑曜石暗岩龙鳞叠甲 + 炽热熔金裂纹 + 凶恶角盔重颚（告别圆球粉红头！）
function buildDreadnought() {
  const c1 = 0x281620, c2 = 0x3f202c, arm = 0xb8864b, dk = 0x180e14;
  const body = merge([
    SP(1.12, 2, c1, 0, 0, 1.95, -0.95, 1.54, 1.3, 1.84, 0, 0, 0, 0.08, O_CHITIN),
    // 4 层王冠黑曜岩与青铜叠瓦重甲 + 熔岩炽裂条纹
    CARAPACE(3.0, 0.92, 1.48, arm, 0.04, 0, 3.16, -0.85, 0.18, 0, 0, O_CHITIN),
    CARAPACE(2.65, 0.86, 1.38, dk, 0, 0, 3.08, 0.42, 0.24, 0, 0, O_CHITIN),
    CARAPACE(2.05, 0.76, 1.16, arm, 0.04, 0, 2.82, 1.52, 0.36, 0, 0, O_CHITIN),
    CARAPACE(2.7, 0.18, 0.22, 0xff7a22, 1.6, 0, 3.35, -0.2, 0.2, 0, 0, O_FLESH),
    CARAPACE(2.3, 0.18, 0.22, 0xff7a22, 1.6, 0, 3.24, 0.95, 0.28, 0, 0, O_FLESH),
    CB(0.46, 1.28, 2.65, 0.1, dk, 0, 1.64, 2.15, 0.0, 0, 0.08, -0.25, O_CHITIN),
    CB(0.46, 1.28, 2.65, 0.1, dk, 0, -1.64, 2.15, 0.0, 0, -0.08, 0.25, O_CHITIN),
    // 多面骨质龙脊尖刺王冠
    CN(0.28, 1.28, 6, BONE, 0, 1.36, 3.74, 0.35, -0.2, 0, -0.36, O_BONE),
    CN(0.28, 1.28, 6, BONE, 0, -1.36, 3.74, 0.35, -0.2, 0, 0.36, O_BONE),
    CN(0.25, 1.12, 6, BONE, 0, 1.22, 3.64, -0.78, -0.35, 0, -0.32, O_BONE),
    CN(0.25, 1.12, 6, BONE, 0, -1.22, 3.64, -0.78, -0.35, 0, 0.32, O_BONE),
    CN(0.22, 1.05, 6, BONE, 0, 0, 3.82, 0.9, -0.15, 0, 0, O_BONE),
    // 背部熔金三连弱点囊泡（湿润荧光生物脉络）
    SP(0.72, 2, 0xffaa30, 1.95, 0.72, 2.75, -2.18, 1.06, 0.96, 1.12, 0, 0, 0, 0.05, O_FLESH),
    SP(0.72, 2, 0xffaa30, 1.95, -0.72, 2.75, -2.18, 1.06, 0.96, 1.12, 0, 0, 0, 0.05, O_FLESH),
    SP(0.66, 2, 0xffe066, 2.2, 0, 3.3, -1.55, 1.16, 1.02, 1.12, 0, 0, 0, 0.05, O_FLESH),
    // 凶恶装甲龙首（黑曜重额甲 + 熔岩血口 + 六重恐怖骨质巨颚）
    SP(0.95, 2, c2, 0, 0, 1.82, 0.65, 1.54, 1.22, 1.34, 0, 0, 0, 0.06, O_CHITIN),
    CARAPACE(1.75, 0.66, 1.28, dk, 0, 0, 2.02, 2.05, 0.42, 0, 0, O_CHITIN),
    CN(0.24, 0.92, 6, BONE, 0, 0.68, 2.35, 2.3, 0.45, 0, -0.28, O_BONE),
    CN(0.24, 0.92, 6, BONE, 0, -0.68, 2.35, 2.3, 0.45, 0, 0.28, O_BONE),
    SP(0.62, 2, 0x5c1f24, 0.18, 0, 1.48, 2.02, 1.38, 0.94, 1.28, 0, 0, 0, 0.04, O_FLESH),
    SP(0.48, 1, 0xff7824, 1.65, 0, 1.28, 2.76, 1.26, 0.56, 0.6, 0, 0, 0, 0, O_FLESH),
    ...mandibles(BONE, 1.22, 2.85, 0.72, 1.70, 0.26, true),
    // 前排破岩重甲巨螯足（带锯齿护甲与骨质尖刺）
    SEG(0.95, 1.95, 0.95, 2.38, 3.08, 1.85, 0.58, dk, 0, 0.46, 8, O_CHITIN),
    CARAPACE(0.86, 0.36, 1.15, arm, 0, 1.75, 2.68, 1.4, -0.5, 0.4, -0.6, O_CHITIN),
    SP(0.46, 1, arm, 0, 2.38, 3.08, 1.85, 1, 1, 1, 0, 0, 0, 0.03, O_CHITIN),
    CN(0.26, 0.95, 6, BONE, 0, 2.55, 3.72, 1.95, 0.1, 0, -0.35, O_BONE),
    SEG(2.38, 3.08, 1.85, 2.62, 0.16, 2.78, 0.48, arm, 0, 0.22, 8, O_CHITIN),
    SEG(-0.95, 1.95, 0.95, -2.38, 3.08, 1.85, 0.58, dk, 0, 0.46, 8, O_CHITIN),
    CARAPACE(0.86, 0.36, 1.15, arm, 0, -1.75, 2.68, 1.4, -0.5, -0.4, 0.6, O_CHITIN),
    SP(0.46, 1, arm, 0, -2.38, 3.08, 1.85, 1, 1, 1, 0, 0, 0, 0.03, O_CHITIN),
    CN(0.26, 0.95, 6, BONE, 0, -2.55, 3.72, 1.95, 0.1, 0, 0.35, O_BONE),
    SEG(-2.38, 3.08, 1.85, -2.62, 0.16, 2.78, 0.48, arm, 0, 0.22, 8, O_CHITIN),
  ]);
  const [A, Bq] = legPair(0x26141e, c2, [0.55, -0.28, -1.15], 2.38, 0.32, 1.75, arm);
  return {
    body, legsA: A, legsB: Bq, scale: 1,
    hits: [
      { x: 0, y: 1.95, z: -0.25, r: 2.32, armor: 0.35 },
      { x: 0, y: 1.6, z: 2.05, r: 1.25, armor: 0.35 },
      { x: 0, y: 2.88, z: -1.88, r: 1.4, weak: 2.6 },
    ],
    pivotY: 1.75,
  };
}

function buildOppressor() {
  const c1 = 0x262d38, c2 = 0x3a4352, shield = 0x4c586b, dk = 0x171c24;
  const body = merge([
    SP(0.86, 2, c1, 0, 0, 1.06, -0.45, 1.44, 1.06, 1.54, 0, 0, 0, 0.04, O_CHITIN),
    // 尾部深藏的翠绿发光弱点腺体（只能绕后或冰冻/爆破打击！）
    SP(0.54, 2, 0x76ff48, 2.05, 0, 1.18, -1.48, 1.22, 0.92, 0.96, 0, 0, 0, 0.04, O_FLESH),
    SP(0.32, 1, 0xd4ff80, 2.25, 0, 1.24, -1.82, 0.92, 0.72, 0.72, 0, 0, 0, 0, O_FLESH),
    // 不可破坏超厚钛钢色重盾背甲 + 侧翼装甲裙板
    CARAPACE(2.16, 0.68, 1.14, shield, 0.04, 0, 1.82, -0.25, 0.14, 0, 0, O_CHITIN),
    CARAPACE(2.02, 0.66, 1.08, dk, 0, 0, 1.84, 0.56, 0.24, 0, 0, O_CHITIN),
    CARAPACE(1.74, 0.62, 0.96, shield, 0.04, 0, 1.62, 1.26, 0.40, 0, 0, O_CHITIN),
    CB(0.36, 0.88, 1.62, 0.08, shield, 0, 1.16, 1.22, 0.26, 0, 0.1, -0.22, O_CHITIN),
    CB(0.36, 0.88, 1.62, 0.08, shield, 0, -1.16, 1.22, 0.26, 0, -0.1, 0.22, O_CHITIN),
    // 正面厚重冲城推土盾头甲 + 粗壮骨角
    CB(1.48, 0.86, 0.66, 0.12, shield, 0.04, 0, 1.08, 1.48, 0.22, 0, 0, O_CHITIN),
    CN(0.22, 0.86, 6, BONE, 0, 0.62, 1.64, 1.68, 0.52, 0, -0.28, O_BONE),
    CN(0.22, 0.86, 6, BONE, 0, -0.62, 1.64, 1.68, 0.52, 0, 0.28, O_BONE),
    CN(0.18, 0.72, 6, BONE, 0, 0.66, 2.18, 0.25, -0.22, 0, -0.36, O_BONE),
    CN(0.18, 0.72, 6, BONE, 0, -0.66, 2.18, 0.25, -0.22, 0, 0.36, O_BONE),
    SP(0.56, 2, c2, 0, 0, 0.96, 0.56, 1.38, 1.0, 1.16, 0, 0, 0, 0.03, O_CHITIN),
    ...mandibles(BONE, 0.66, 1.72, 0.42, 0.84, 0.14),
    // 破岩重装前爪盾臂
    SEG(0.76, 1.05, 0.82, 1.56, 1.78, 1.32, 0.42, dk, 0, 0.34, 7, O_CHITIN),
    CARAPACE(0.68, 0.32, 0.96, shield, 0, 1.52, 1.44, 1.44, 0.2, 0.3, -0.55, O_CHITIN),
    SEG(1.56, 1.78, 1.32, 1.68, 0.18, 1.92, 0.36, shield, 0, 0.18, 7, O_BONE),
    SEG(-0.76, 1.05, 0.82, -1.56, 1.78, 1.32, 0.42, dk, 0, 0.34, 7, O_CHITIN),
    CARAPACE(0.68, 0.32, 0.96, shield, 0, -1.52, 1.44, 1.44, 0.2, -0.3, 0.55, O_CHITIN),
    SEG(-1.56, 1.78, 1.32, -1.68, 0.18, 1.92, 0.36, shield, 0, 0.18, 7, O_BONE),
  ]);
  const [A, Bq] = legPair(dk, c2, [0.42, -0.15, -0.68], 1.66, 0.19, 1.02, shield);
  return {
    body, legsA: A, legsB: Bq, scale: 1.08,
    hits: [
      { x: 0, y: 1.10, z: 1.35, r: 0.98, armor: 0.0 },
      { x: 0, y: 1.18, z: 0.05, r: 1.42, armor: 0.0 },
      { x: 0, y: 1.20, z: -1.52, r: 0.90, weak: 1.85 },
    ],
    pivotY: 1.02,
  };
}

// 熔岩巨爆虫 / 稀有 24K 黄金巨爆虫（高耸巨型岩壳 + 6 颗剧烈脉动的发光爆炸囊泡！）
function buildDetonator(golden = false) {
  const c1 = golden ? 0x6b4b12 : 0x261a1a;
  const c2 = golden ? 0xb8841e : 0x3e2420;
  const arm = golden ? 0xf2be38 : 0x4e2d24;
  const dk = golden ? 0x422d0a : 0x160e0e;
  const pustA = golden ? 0xffe466 : 0xff7a1a;
  const pustB = golden ? 0xfff6a8 : 0xffd24a;
  const body = merge([
    SP(1.08, 2, c1, 0, 0, 1.72, -0.58, 1.44, 1.24, 1.56, 0, 0, 0, 0.07, O_CHITIN),
    SP(0.88, 2, c2, 0, 0, 1.62, 0.72, 1.36, 1.14, 1.24, 0, 0, 0, 0.05, O_CHITIN),
    CARAPACE(2.45, 0.76, 1.32, arm, golden ? 0.12 : 0.04, 0, 2.66, -0.42, 0.16, 0, 0, O_CHITIN),
    CARAPACE(2.08, 0.68, 1.14, dk, 0, 0, 2.52, 0.72, 0.28, 0, 0, O_CHITIN),
    // 6 颗巨大的高能发光易爆囊泡（核心视觉辨识度 + 2.5 倍高回报弱点！）
    SP(0.76, 2, pustA, 2.15, 0.96, 2.74, -0.35, 1.08, 1.04, 1.12, 0, 0, 0, 0.05, O_FLESH),
    SP(0.76, 2, pustA, 2.15, -0.96, 2.74, -0.35, 1.08, 1.04, 1.12, 0, 0, 0, 0.05, O_FLESH),
    SP(0.84, 2, pustB, 2.45, 0, 3.16, -0.92, 1.14, 1.08, 1.14, 0, 0, 0, 0.05, O_FLESH),
    SP(0.58, 2, pustA, 2.05, 0.72, 2.38, -1.56, 1.04, 0.96, 1.06, 0, 0, 0, 0.04, O_FLESH),
    SP(0.58, 2, pustA, 2.05, -0.72, 2.38, -1.56, 1.04, 0.96, 1.06, 0, 0, 0, 0.04, O_FLESH),
    SP(0.56, 2, pustB, 2.35, 0, 2.68, 0.52, 1.05, 0.92, 1.05, 0, 0, 0, 0.04, O_FLESH),
    // 炽裂熔岩巨首与口器
    SP(0.56, 2, dk, 0, 0, 1.44, 1.72, 1.28, 0.96, 1.16, 0, 0, 0, 0.04, O_CHITIN),
    SP(0.42, 1, pustB, 2.2, 0, 1.26, 2.26, 1.2, 0.56, 0.62, 0, 0, 0, 0, O_FLESH),
    ...mandibles(golden ? 0xffe484 : BONE, 1.22, 2.32, 0.58, 1.38, 0.22, true),
    // 前排破岩重击巨肢
    SEG(0.86, 1.68, 0.85, 2.04, 2.68, 1.56, 0.48, dk, 0, 0.38, 7, O_CHITIN),
    SP(0.36, 1, pustA, 1.85, 2.04, 2.68, 1.56, 1, 1, 1, 0, 0, 0, 0.03, O_FLESH),
    SEG(2.04, 2.68, 1.56, 2.24, 0.16, 2.28, 0.40, arm, 0, 0.18, 7, O_CHITIN),
    SEG(-0.86, 1.68, 0.85, -2.04, 2.68, 1.56, 0.48, dk, 0, 0.38, 7, O_CHITIN),
    SP(0.36, 1, pustA, 1.85, -2.04, 2.68, 1.56, 1, 1, 1, 0, 0, 0, 0.03, O_FLESH),
    SEG(-2.04, 2.68, 1.56, -2.24, 0.16, 2.28, 0.40, arm, 0, 0.18, 7, O_CHITIN),
  ]);
  const [A, Bq] = legPair(dk, arm, [0.45, -0.25, -0.95], 2.06, 0.26, 1.55, pustA);
  return {
    body, legsA: A, legsB: Bq, scale: 1,
    hits: [
      { x: 0, y: 1.62, z: -0.1, r: 1.72, armor: 0.72 },
      { x: 0, y: 3.12, z: -0.88, r: 0.96, weak: 2.5 },
      { x: 0.98, y: 2.74, z: -0.35, r: 0.84, weak: 2.5 },
      { x: -0.98, y: 2.74, z: -0.35, r: 0.84, weak: 2.5 },
    ],
    pivotY: 1.55,
  };
}

// 洞顶捕食触手（倒悬于黑暗穹顶的猩红捕食囊 + 发光裂口 + 倒刺抓捕瓣！）
function buildLeech() {
  const c1 = 0x4e1420, c2 = 0x7c1f2e, dk = 0x260a10;
  const body = merge([
    // 贴附穹顶的肌肉吸盘基座
    LTH([[0.92, 0.02], [0.84, -0.18], [0.64, -0.44], [0.46, -0.76], [0.22, -0.92]], 10, c1, 0.08, 0, 0, 0, 0, 0, 0, 0.05, O_CHITIN),
    // 垂挂的脉动猩红发光口囊核心
    SP(0.42, 2, 0xff2e44, 2.35, 0, -0.66, 0, 1.02, 1.15, 1.02, 0, 0, 0, 0.03, O_FLESH),
    TR(0.56, 0.085, c2, 0.25, 0, -0.32, 0, Math.PI / 2, 0, 0, 12, O_CHITIN),
    // 4 片围绕囊体的暗红角质护瓣
    ...[0, 1, 2, 3].map((i) => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      return CN(0.20, 0.68, 6, dk, 0, Math.cos(a) * 0.56, -0.38, Math.sin(a) * 0.56, Math.PI + Math.sin(a) * 0.42, a, -Math.cos(a) * 0.42, O_CHITIN);
    }),
  ]);
  const pincer = (phase) => merge([0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2 + phase;
    return CN(0.11, 0.54, 5, 0xff7a7a, 0.85, Math.cos(a) * 0.30, -0.82, Math.sin(a) * 0.30, Math.PI + Math.sin(a) * 0.35, a, -Math.cos(a) * 0.35, O_BONE);
  }));
  return {
    body, legsA: pincer(0), legsB: pincer(Math.PI / 3), scale: 1,
    hits: [
      { x: 0, y: -0.58, z: 0, r: 0.86, weak: 2.0 },
    ],
    pivotY: -0.52,
  };
}

export function buildEnemyModels() {
  return {
    swarmer: buildSwarmer(),
    grunt: buildGrunt(false),
    slasher: buildGrunt(true),
    exploder: buildExploder(),
    spitter: buildSpitter(),
    webspitter: buildWebSpitter(),
    warden: buildWarden(),
    praetorian: buildPraetorian(),
    mactera: buildMactera(),
    dreadnought: buildDreadnought(),
    oppressor: buildOppressor(),
    detonator: buildDetonator(false),
    gold_detonator: buildDetonator(true),
    leech: buildLeech(),
  };
}

// ---------- 战利品甲虫（5 节叠片圆润体节 + 复眼触须口器 + 关节短足 + 背部半嵌硝晶/黄金矿块） ----------
export function buildLootbug(golden = false) {
  const base = golden ? 0xd49218 : 0x6f7585;
  const plate = golden ? 0xf6c238 : 0x565c6b;
  const belly = golden ? 0xeaa824 : 0xa5abb8;
  const gemA = golden ? 0xfff0a8 : 0xe84a40;
  const gemB = golden ? 0xf7be2e : 0xf7c948;
  const gGlow = golden ? 0.55 : 0.62;
  const surfMain = golden ? S_BRASS : S_SKIN;
  const surfPlate = golden ? S_BRASS : S_PAINT;
  const surfAnt = golden ? S_BRASS : S_SKIN;
  const parts = [
    // 丰满多节躯干（黄金版零自发光底噪，让 S_BRASS 呈现真实深古铜阴影到炽亮 24K 金镜面反射！）
    SP(0.28, 2, belly, 0, 0, 0.27, 0.64, 1.04, 0.78, 0.94, 0, 0, 0, 0.014, surfMain),
    SP(0.43, 2, base, 0, 0, 0.35, 0.22, 1.16, 0.88, 1.18, 0, 0, 0, 0.022, surfMain),
    SP(0.44, 2, base, 0, 0, 0.36, -0.14, 1.18, 0.90, 1.16, 0, 0, 0, 0.022, surfMain),
    SP(0.37, 2, base, 0, 0, 0.30, -0.48, 1.06, 0.78, 1.08, 0, 0, 0, 0.020, surfMain),
    // 5 片层叠圆弧背甲片
    CARAPACE(0.62, 0.16, 0.24, plate, 0, 0, 0.54, 0.44, 0.22, 0, 0, surfPlate),
    CARAPACE(0.80, 0.19, 0.28, plate, 0, 0, 0.61, 0.18, 0.08, 0, 0, surfPlate),
    CARAPACE(0.82, 0.20, 0.28, plate, 0, 0, 0.62, -0.10, -0.02, 0, 0, surfPlate),
    CARAPACE(0.72, 0.18, 0.26, plate, 0, 0, 0.56, -0.36, -0.14, 0, 0, surfPlate),
    CARAPACE(0.50, 0.14, 0.22, plate, 0, 0, 0.46, -0.58, -0.26, 0, 0, surfPlate),
    // 呆萌复眼、双节触须与啃矿小螯
    ...[-1, 1].flatMap((s) => [
      SP(0.068, 1, 0x12151e, 0, s * 0.14, 0.36, 0.85, 1, 1, 0.85, 0, 0, 0, 0, S_CRYSTAL),
      SP(0.022, 1, 0xd8f4ff, 1.4, s * 0.155, 0.385, 0.90, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
      SEG(s * 0.10, 0.41, 0.74, s * 0.20, 0.56, 0.86, 0.036, belly, 0, 0.024, 6, surfAnt),
      SEG(s * 0.20, 0.56, 0.86, s * 0.28, 0.66, 0.94, 0.024, belly, 0, 0.016, 6, surfAnt),
      SP(0.028, 1, gemB, golden ? 0.35 : 0.85, s * 0.28, 0.67, 0.94, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
      SEG(s * 0.09, 0.20, 0.82, s * 0.04, 0.15, 0.94, 0.034, golden ? 0x6b4b12 : 0x3b3f4a, 0, 0.016, 5, golden ? S_BRASS : S_GRIP),
    ]),
    // 背部缝隙半嵌的璀璨硝晶与纯金原矿块
    LTH([[0.09, 0], [0.08, 0.12], [0.01, 0.22]], 6, gemA, gGlow, 0.22, 0.64, 0.14, 0.22, 0.3, -0.28, 0, S_CRYSTAL),
    LTH([[0.07, 0], [0.06, 0.09], [0.01, 0.16]], 6, gemA, gGlow, 0.28, 0.61, 0.06, 0.12, 0.9, -0.45, 0, S_CRYSTAL),
    LTH([[0.09, 0], [0.08, 0.11], [0.01, 0.20]], 6, gemB, 0.05, -0.20, 0.65, -0.16, -0.18, 0.5, 0.32, 0, S_BRASS),
    LTH([[0.08, 0], [0.07, 0.10], [0.01, 0.18]], 6, gemA, gGlow, 0.08, 0.60, -0.42, -0.26, 0.2, -0.15, 0, S_CRYSTAL),
    LTH([[0.065, 0], [0.055, 0.08], [0.01, 0.14]], 6, gemB, 0.05, -0.12, 0.62, 0.28, 0.24, 1.1, 0.22, 0, S_BRASS),
  ];
  // 4 对双节短爪足
  for (const z of [0.38, 0.10, -0.18, -0.46]) {
    for (const s of [-1, 1]) {
      parts.push(
        SEG(s * 0.34, 0.22, z, s * 0.45, 0.14, z + 0.03, 0.105, 0x454a56, 0, 0.075, 6, S_GRIP),
        SEG(s * 0.45, 0.14, z + 0.03, s * 0.50, 0.02, z + 0.06, 0.075, 0x353944, 0, 0.048, 6, S_GRIP)
      );
    }
  }
  return merge(parts);
}

// ---------- BOSCO 单人无人机（黄黑警戒条 + 拉丝钢涵道 + 黄铜轴心 + 光学晶体独眼） ----------
export function buildBosco() {
  const YL = 0xc98c20, GM = 0x383f4d, DK = 0x1e222b, ST = 0x9aa2b0, AU = 0xd9a838;
  const body = merge([
    CB(0.7, 0.48, 0.64, 0.08, YL, 0.04, 0, 0, 0, 0, 0, 0, S_PAINT),
    CB(0.76, 0.14, 0.56, 0.04, GM, 0, 0, 0.27, -0.02, 0, 0, 0, S_STEEL),
    CB(0.74, 0.08, 0.28, 0.02, YL, 0, 0, -0.12, 0, 0, 0, 0, S_HAZARD),
    CB(0.56, 0.13, 0.56, 0.04, DK, 0, 0, -0.27, 0, 0, 0, 0, S_GRIP),
    SEG(0.32, 0.06, 0, 0.5, 0.08, 0, 0.13, ST, 0, 0.11, 6, S_STEEL),
    SEG(-0.32, 0.06, 0, -0.5, 0.08, 0, 0.13, ST, 0, 0.11, 6, S_STEEL),
    LTH([[0.12, -0.11], [0.16, -0.08], [0.15, 0.09], [0.12, 0.13]], 10, GM, 0, 0.48, 0.05, 0, 0, 0, 0, 0, S_STEEL),
    LTH([[0.12, -0.11], [0.16, -0.08], [0.15, 0.09], [0.12, 0.13]], 10, GM, 0, -0.48, 0.05, 0, 0, 0, 0, 0, S_STEEL),
    TR(0.25, 0.028, DK, 0, 0.48, 0.2, 0, Math.PI / 2, 0, 0, 14, S_STEEL),
    TR(0.25, 0.028, DK, 0, -0.48, 0.2, 0, Math.PI / 2, 0, 0, 14, S_STEEL),
    LTH([[0.23, 0], [0.24, 0.08], [0.2, 0.16], [0.17, 0.2]], 12, DK, 0, 0, 0.02, 0.27, Math.PI / 2, 0, 0, 0, S_STEEL),
    TR(0.19, 0.026, AU, 0.08, 0, 0.02, 0.44, 0, 0, 0, 14, S_BRASS),
    SP(0.15, 2, 0x62f0ff, 2.2, 0, 0.02, 0.42, 1, 1, 0.52, 0, 0, 0, 0, S_CRYSTAL),
    CB(0.46, 0.07, 0.2, 0.02, YL, 0, 0, 0.23, 0.36, 0.2, 0, 0, S_PAINT),
    TR(0.158, 0.013, ST, 0, 0, 0.02, 0.482, 0, 0, 0, 12, S_STEEL),
    ...[-1, 1].flatMap((side) => [
      CB(0.105, 0.145, 0.036, 0.015, DK, 0, side * 0.252, 0.024, 0.314, 0, 0, 0, S_STEEL),
      CB(0.058, 0.018, 0.019, 0.004, 0xffb562, 0.65, side * 0.252, 0.036, 0.338, 0, 0, 0, S_CRYSTAL),
      SEG(side * 0.35, 0.22, -0.16, side * 0.46, 0.12, -0.13, 0.045, AU, 0, 0.034, 6, S_BRASS),
      CB(0.13, 0.056, 0.16, 0.012, ST, 0, side * 0.21, 0.341, -0.13, 0, 0, 0, S_STEEL),
    ]),
    LTH([[0.055, 0], [0.055, 0.14], [0.036, 0.16], [0.036, 0.46], [0.048, 0.5]], 8, ST, 0, 0.26, -0.24, 0.06, Math.PI / 2, 0, 0, 0, S_STEEL),
    LTH([[0.055, 0], [0.055, 0.14], [0.036, 0.16], [0.036, 0.46], [0.048, 0.5]], 8, ST, 0, -0.26, -0.24, 0.06, Math.PI / 2, 0, 0, 0, S_STEEL),
    CB(0.15, 0.15, 0.32, 0.03, DK, 0, 0.26, -0.22, 0.06, 0, 0, 0, S_STEEL),
    CB(0.15, 0.15, 0.32, 0.03, DK, 0, -0.26, -0.22, 0.06, 0, 0, 0, S_STEEL),
    CB(0.5, 0.28, 0.14, 0.03, DK, 0, 0, 0, -0.35, 0, 0, 0, S_GRIP),
    CB(0.36, 0.06, 0.06, 0.015, 0xff8a3c, 1.5, 0, 0.06, -0.42, 0, 0, 0, S_CRYSTAL),
    SEG(-0.18, 0.3, -0.1, -0.22, 0.65, -0.12, 0.03, ST, 0, 0.014, 6, S_STEEL),
    SP(0.055, 1, 0x7dffb0, 2.3, -0.22, 0.66, -0.12, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
  ]);
  const rotor = () =>
    merge([
      CB(0.46, 0.022, 0.068, 0.008, 0xbfe8ff, 0.35, 0, 0, 0, 0.15, 0, 0, S_STEEL),
      CB(0.068, 0.022, 0.46, 0.008, 0xbfe8ff, 0.35, 0, 0, 0, 0, 0, 0.15, S_STEEL),
      CY(0.055, 0.065, 0.07, 8, AU, 0, 0, -0.02, 0, 0, 0, 0, S_BRASS),
    ]);
  return { body, rotorL: rotor(), rotorR: rotor() };
}

// ---------- 空降舱 / 撤离舱（重工业烤漆 + 黄黑警戒装甲箍 + 锻钢螺旋钻 + 铜质喷管） ----------
export function buildDropPod() {
  const YL = 0xa8822e, DK = 0x242830, GM = 0x454b57, ST = 0x8d95a3, AU = 0xc99632;
  const parts = [
    LTH([
      [2.15, 0.35], [2.48, 0.72], [2.48, 2.85], [2.36, 3.05],
      [2.28, 5.1], [2.08, 5.45], [1.72, 6.08], [1.1, 6.25], [0.01, 6.25],
    ], 16, YL, 0, 0, 0, 0, 0, 0, 0, 0, S_PAINT),
    // 警戒斜纹防撞箍 + 重钢加强箍
    LTH([[2.56, 0.76], [2.62, 0.92], [2.62, 1.24], [2.56, 1.38]], 16, YL, 0, 0, 0, 0, 0, 0, 0, 0, S_HAZARD),
    LTH([[2.44, 2.84], [2.52, 2.98], [2.52, 3.16], [2.44, 3.28]], 16, DK, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
    LTH([[2.22, 5.05], [2.32, 5.2], [2.32, 5.48], [2.2, 5.6]], 16, YL, 0, 0, 0, 0, 0, 0, 0, 0, S_HAZARD),
    LTH([[0.01, -2.05], [0.85, -1.25], [1.55, -0.45], [2.15, 0.35]], 12, ST, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
    ...[0, 1, 2, 3, 4, 5].map((i) => {
      const a = (i / 6) * Math.PI * 2;
      const y = -1.25 + (i % 3) * 0.55;
      const rad = 0.85 + (i % 3) * 0.48;
      return CB(0.75, 0.16, 0.24, 0.04, DK, 0, Math.cos(a) * rad, y, Math.sin(a) * rad, 0.35, -a, 0.3, S_STEEL);
    }),
    CB(2.04, 3.05, 0.42, 0.08, DK, 0, 0, 2.15, 2.26, 0, 0, 0, S_STEEL),
    CB(1.58, 2.58, 0.18, 0.04, 0x53636c, 0, 0, 2.15, 2.38, 0, 0, 0, S_STEEL),
    CB(1.98, 0.26, 0.48, 0.06, DK, 0, 0, 3.72, 2.36, 0, 0, 0, S_STEEL),
    CB(1.52, 0.08, 0.07, 0.016, 0x86ffbc, 1.05, 0, 3.72, 2.62, 0, 0, 0, S_CRYSTAL),
    // 门板内嵌观察窗与两侧导向灯，斜坡前方留空。
    ...[-1, 1].flatMap((side) => [
      CB(0.73, 2.36, 0.13, 0.032, 0x8e7139, 0, side * 0.39, 2.15, 2.49, 0, 0, 0, S_PAINT),
      CB(0.53, 0.47, 0.085, 0.044, DK, 0, side * 0.39, 2.78, 2.565, 0, 0, 0, S_STEEL),
      CB(0.37, 0.29, 0.05, 0.025, 0x67d8ff, 0.70, side * 0.39, 2.78, 2.615, 0, 0, 0, S_CRYSTAL),
      CB(0.21, 2.55, 0.18, 0.047, GM, 0, side * 0.96, 2.18, 2.51, 0, 0, 0, S_STEEL),
      CB(0.067, 1.45, 0.06, 0.014, 0x86ffbc, 0.9, side * 0.96, 2.31, 2.625, 0, 0, 0, S_CRYSTAL),
      ...[1.04, 3.32].map((y) => CY(0.066, 0.066, 0.05, 6, ST, 0, side * 0.96, y, 2.63, Math.PI / 2, 0, 0, S_STEEL)),
    ]),
    CB(1.25, 0.18, 0.13, 0.034, YL, 0, 0, 1.02, 2.57, 0, 0, 0, S_HAZARD),
    CB(1.9, 0.18, 2.7, 0.04, GM, 0, 0, 0.48, 3.45, 0.32, 0, 0, S_STEEL),
    ...[0, 1, 2, 3].map((i) => CB(1.62, 0.05, 0.16, 0.015, 0xffd24a, 0.9, 0, 0.78 - i * 0.19, 2.68 + i * 0.56, 0.32, 0, 0, S_HAZARD)),
    SEG(0.9, 1.2, 2.38, 0.9, 0.38, 4.6, 0.11, YL, 0, 0.09, 6, S_PAINT),
    SEG(-0.9, 1.2, 2.38, -0.9, 0.38, 4.6, 0.11, YL, 0, 0.09, 6, S_PAINT),
    SEG(0.9, 0.75, 3.1, 0.9, 0.42, 3.1, 0.07, DK, 0, 0.07, 6, S_STEEL),
    SEG(-0.9, 0.75, 3.1, -0.9, 0.42, 3.1, 0.07, DK, 0, 0.07, 6, S_STEEL),
    ...[0, 1, 2, 3].flatMap((i) => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const px = Math.cos(a) * 1.56, pz = Math.sin(a) * 1.56;
      return [
        LTH([[0.42, 0], [0.58, 0.38], [0.64, 0.95], [0.46, 1.18]], 10, AU, 0, px, 5.38, pz, 0, 0, 0, 0, S_BRASS),
        SP(0.28, 1, 0x58e6ff, 1.4, px, 5.45, pz, 1, 0.4, 1, 0, 0, 0, 0, S_CRYSTAL),
      ];
    }),
    ...[0, 1, 2, 3].flatMap((i) => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const cs = Math.cos(a), sn = Math.sin(a);
      return [
        SEG(cs * 2.15, 2.75, sn * 2.15, cs * 3.18, 0.16, sn * 3.18, 0.36, GM, 0, 0.26, 8, S_STEEL),
        SP(0.26, 1, DK, 0, cs * 2.2, 2.75, sn * 2.2, 1, 1, 1, 0, 0, 0, 0, S_STEEL),
        SEG(cs * 2.28, 1.12, sn * 2.28, cs * 2.96, 0.78, sn * 2.96, 0.2, ST, 0, 0.18, 6, S_BRASS),
        LTH([[0.6, 0], [0.56, 0.14], [0.38, 0.26]], 8, DK, 0, cs * 3.2, 0.0, sn * 3.2, 0, 0, 0, 0, S_GRIP),
      ];
    }),
    CB(0.32, 4.4, 0.32, 0.07, DK, 0, 2.46, 3.0, 0, 0, 0, 0, S_STEEL),
    CB(0.32, 4.4, 0.32, 0.07, DK, 0, -2.46, 3.0, 0, 0, 0, 0, S_STEEL),
    CB(0.32, 4.4, 0.32, 0.07, DK, 0, 0, 3.0, -2.46, 0, 0, 0, S_STEEL),
    SP(0.24, 1, 0xff5a3a, 2.4, 1.9, 5.68, 1.5, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    SP(0.24, 1, 0xff5a3a, 2.4, -1.9, 5.68, 1.5, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    SP(0.26, 1, 0x7dffb0, 2.4, 0, 6.45, 0, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
  ];
  return merge(parts);
}

// ---------- 矿骡 M.U.L.E.（精工重装版：双侧投矿舱门与黄铜拉手 + 液压活塞关节腿 + 顶笼与尾排） ----------
export function buildMule() {
  const YL = 0xb88b2e, DK = 0x242830, GM = 0x454b57, ST = 0x9aa4b4, AU = 0xdba632;
  const body = merge([
    CB(1.12, 0.5, 1.58, 0.1, YL, 0, 0, 0.92, 0, 0, 0, 0, S_PAINT),
    CB(0.98, 0.48, 1.16, 0.1, GM, 0, 0, 1.34, -0.08, 0, 0, 0, S_STEEL),
    CB(0.82, 0.18, 0.92, 0.05, YL, 0, 0, 1.62, -0.08, 0, 0, 0, S_PAINT),
    CB(1.16, 0.14, 1.62, 0.03, YL, 0, 0, 0.72, 0, 0, 0, 0, S_HAZARD),
    CB(0.64, 0.09, 0.74, 0.025, DK, 0, 0, 1.72, -0.08, 0, 0, 0, S_STEEL),
    CB(0.52, 0.05, 0.56, 0.022, YL, 0, 0, 1.785, -0.08, 0, 0, 0, S_PAINT),
    CB(0.21, 0.074, 0.09, 0.012, ST, 0, 0, 1.81, 0.18, 0, 0, 0, S_STEEL),
    // 双侧矿石投料舱门框 + 散热格栅 + 黄铜扣环 + 侧舷状态灯条
    ...[-1, 1].flatMap((side) => [
      CB(0.115, 0.34, 0.72, 0.03, GM, 0, side * 0.565, 1.15, -0.26, 0, 0, 0, S_STEEL),
      ...[-0.48, -0.34, -0.20, -0.06].map((z) => CB(0.045, 0.24, 0.062, 0.008, ST, 0, side * 0.632, 1.15, z, 0, 0, 0, S_STEEL)),
      // 侧舷投料仓把手与护栏
      SEG(side * 0.62, 0.86, 0.34, side * 0.62, 1.10, 0.34, 0.045, AU, 0.08, 0.045, 6, S_BRASS),
      SEG(side * 0.62, 0.86, -0.22, side * 0.62, 1.10, -0.22, 0.045, AU, 0.08, 0.045, 6, S_BRASS),
      CB(0.05, 0.05, 0.30, 0.009, 0x6dfbd0, 1.0, side * 0.61, 1.32, -0.66, 0, 0, 0, S_CRYSTAL),
      // 后部双排气烟囱管
      LTH([[0.068, 0], [0.062, 0.36], [0.076, 0.42]], 8, ST, 0, side * 0.28, 1.24, -0.74, -0.22, 0, 0, 0, S_STEEL),
    ]),
    CB(1.18, 0.24, 0.64, 0.04, DK, 0, 0, 0.98, 0.06, 0, 0, 0, S_STEEL),
    CB(1.23, 0.12, 0.46, 0.025, 0x58e6ff, 1.5, 0, 0.98, 0.06, 0, 0, 0, S_CRYSTAL),
    // 前探照灯装甲鼻壳 + 防撞杠 + 黄铜灯环
    CB(0.76, 0.38, 0.46, 0.08, DK, 0, 0, 0.94, 0.88, 0, 0, 0, S_STEEL),
    CB(0.92, 0.10, 0.14, 0.025, YL, 0, 0, 0.72, 1.04, 0, 0, 0, S_HAZARD),
    LTH([[0.18, 0], [0.22, 0.12], [0.16, 0.22]], 12, AU, 0.08, 0, 0.98, 0.98, Math.PI / 2, 0, 0, 0, S_BRASS),
    TR(0.18, 0.022, ST, 0, 0, 0.98, 1.18, 0, 0, 0, 12, S_STEEL),
    SP(0.15, 2, 0xfff0c0, 2.3, 0, 0.98, 1.15, 1.05, 0.92, 0.48, 0, 0, 0, 0, S_CRYSTAL),
    // 车尾防撞尾板 + 双尾灯
    CB(0.64, 0.28, 0.24, 0.05, DK, 0, 0, 0.92, -0.82, 0, 0, 0, S_STEEL),
    SP(0.095, 1, 0xff4a3a, 2.3, 0.18, 0.94, -0.95, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    SP(0.095, 1, 0xff4a3a, 2.3, -0.18, 0.94, -0.95, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    // 顶部信号天线 + 防护灯笼 + 货架围栏
    SEG(0.32, 1.58, -0.45, 0.32, 2.42, -0.45, 0.075, ST, 0, 0.05, 6, S_STEEL),
    TR(0.14, 0.018, AU, 0.1, 0.32, 2.44, -0.45, Math.PI / 2, 0, 0, 10, S_BRASS),
    SP(0.12, 1, 0x7dffb0, 2.6, 0.32, 2.46, -0.45, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    SEG(-0.44, 1.66, 0.32, 0.44, 1.66, 0.32, 0.06, DK, 0, 0.06, 6, S_STEEL),
    SEG(-0.44, 1.66, -0.46, 0.44, 1.66, -0.46, 0.06, DK, 0, 0.06, 6, S_STEEL),
    SEG(-0.44, 1.66, 0.32, -0.44, 1.66, -0.46, 0.05, DK, 0, 0.05, 6, S_STEEL),
    SEG(0.44, 1.66, 0.32, 0.44, 1.66, -0.46, 0.05, DK, 0, 0.05, 6, S_STEEL),
    // 货架立柱
    ...[-0.44, 0.44].flatMap((x) => [-0.46, 0.32].map((z) => SEG(x, 1.54, z, x, 1.68, z, 0.045, AU, 0, 0.045, 6, S_BRASS))),
  ]);
  const makeLeg = (sx, sz) => [
    SP(0.15, 1, DK, 0, sx * 0.44, 0.84, sz * 0.5, 1, 1, 1, 0, 0, 0, 0, S_STEEL),
    SEG(sx * 0.44, 0.84, sz * 0.5, sx * 0.8, 1.02, sz * 0.74, 0.18, GM, 0, 0.14, 7, S_STEEL),
    // 膝关节液压拉杆 + 护膝盖板
    SEG(sx * 0.50, 0.70, sz * 0.54, sx * 0.78, 0.84, sz * 0.72, 0.075, AU, 0.06, 0.065, 6, S_BRASS),
    SP(0.14, 1, YL, 0, sx * 0.8, 1.02, sz * 0.74, 1.15, 1.0, 1.15, 0, 0, 0, 0, S_BRASS),
    SEG(sx * 0.8, 1.02, sz * 0.74, sx * 0.84, 0.14, sz * 0.8, 0.15, ST, 0, 0.11, 7, S_STEEL),
    // 小腿护套与三瓣防滑足垫
    SEG(sx * 0.82, 0.62, sz * 0.77, sx * 0.84, 0.24, sz * 0.8, 0.18, GM, 0, 0.16, 6, S_PAINT),
    LTH([[0.24, 0], [0.20, 0.09], [0.12, 0.16]], 8, DK, 0, sx * 0.84, 0, sz * 0.8, 0, 0, 0, 0, S_GRIP),
  ];
  const legsA = merge([...makeLeg(1, 1), ...makeLeg(-1, -1)]);
  const legsB = merge([...makeLeg(-1, 1), ...makeLeg(1, -1)]);
  return { body, legs: legsA, legsA, legsB };
}

// ---------- 补给仓（螺旋钢钻刃 + 铆钉加强肋 + 顶部通信碟与护笼信标 + 四组高精弹药补给架） ----------
export function buildResupply() {
  const GR = 0x357a4e, DK = 0x242830, GM = 0x454d5c, ST = 0x9aa4b4, AU = 0xdba632;
  const body = merge([
    LTH([[0.01, -0.82], [0.68, -0.3], [1.06, 0.42], [1.14, 0.65], [1.02, 2.72], [0.84, 3.16], [0.46, 3.3], [0.01, 3.3]], 14, GR, 0, 0, 0, 0, 0, 0, 0, 0, S_PAINT),
    LTH([[1.22, 0.52], [1.26, 0.68], [1.22, 0.84]], 14, GR, 0, 0, 0, 0, 0, 0, 0, 0, S_HAZARD),
    LTH([[1.1, 2.65], [1.14, 2.8], [1.08, 2.94]], 14, DK, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
    LTH([[0.01, -0.88], [0.95, 0.32], [1.04, 0.45]], 12, ST, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
    // 底部 6 枚螺旋钻地切削刃
    ...[0, 1, 2, 3, 4, 5].map((i) => {
      const a = (i / 6) * Math.PI * 2;
      const y = -0.44 + (i % 2) * 0.34;
      const rad = 0.52 + (i % 2) * 0.30;
      return CB(0.46, 0.10, 0.16, 0.025, DK, 0, Math.cos(a) * rad, y, Math.sin(a) * rad, 0.35, -a, 0.32, S_STEEL);
    }),
    // 顶部信号护笼、通信环与翠绿高能信标
    LTH([[0.38, 3.26], [0.42, 3.34], [0.24, 3.40]], 10, GM, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
    TR(0.28, 0.028, AU, 0.12, 0, 3.48, 0, Math.PI / 2, 0, 0, 12, S_BRASS),
    ...[0, 1, 2, 3].map((i) => {
      const a = (i * Math.PI) / 2;
      return SEG(Math.cos(a) * 0.28, 3.34, Math.sin(a) * 0.28, Math.cos(a) * 0.24, 3.64, Math.sin(a) * 0.24, 0.036, ST, 0, 0.03, 5, S_STEEL);
    }),
    TR(0.24, 0.026, DK, 0, 0, 3.64, 0, Math.PI / 2, 0, 0, 10, S_STEEL),
    SP(0.18, 2, 0x7dffb0, 2.6, 0, 3.50, 0, 1, 1.15, 1, 0, 0, 0, 0, S_CRYSTAL),
    // 4 根垂直装甲防撞骨架肋 + 黄铜铆钉
    ...[0, 1, 2, 3].flatMap((i) => {
      const a = (i * Math.PI) / 2;
      const cs = Math.cos(a), sn = Math.sin(a);
      return [
        CB(0.20, 2.34, 0.20, 0.04, DK, 0, cs * 1.08, 1.68, sn * 1.08, 0, -a, 0, S_STEEL),
        CB(0.14, 0.26, 0.24, 0.02, AU, 0, cs * 1.14, 1.04, sn * 1.14, 0, -a, 0, S_BRASS),
        CB(0.14, 0.26, 0.24, 0.02, AU, 0, cs * 1.14, 2.34, sn * 1.14, 0, -a, 0, S_BRASS),
      ];
    }),
  ]);
  // 4 组独立抽拉式弹药/医疗补给架
  const racks = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const sn = Math.sin(a), cs = Math.cos(a);
    const tx = cs, tz = -sn;
    racks.push(
      merge([
        // 主托盘与侧翼装甲框
        CB(0.68, 0.64, 0.44, 0.06, 0x424a59, 0, sn * 1.10, 1.56, cs * 1.10, 0, a, 0, S_STEEL),
        CB(0.60, 0.54, 0.46, 0.05, 0xc29332, 0, sn * 1.15, 1.56, cs * 1.15, 0, a, 0, S_BRASS),
        // 双列弹药盒与顶置医疗包
        CB(0.22, 0.24, 0.48, 0.03, 0x4d6b3c, 0, sn * 1.19 + tx * 0.14, 1.64, cs * 1.19 + tz * 0.14, 0, a, 0, S_PAINT),
        CB(0.22, 0.24, 0.48, 0.03, 0x4d6b3c, 0, sn * 1.19 - tx * 0.14, 1.64, cs * 1.19 - tz * 0.14, 0, a, 0, S_PAINT),
        // 荧光金/绿双状态指示灯条
        CB(0.46, 0.10, 0.50, 0.02, 0xffe066, 1.55, sn * 1.19, 1.72, cs * 1.19, 0, a, 0, S_CRYSTAL),
        CB(0.42, 0.08, 0.50, 0.02, 0x7dffb0, 1.65, sn * 1.19, 1.40, cs * 1.19, 0, a, 0, S_CRYSTAL),
        // 前伸钢制抽拉握把
        SEG(sn * 1.44 - tx * 0.18, 1.28, cs * 1.44 - tz * 0.18, sn * 1.44 + tx * 0.18, 1.28, cs * 1.44 + tz * 0.18, 0.045, ST, 0, 0.045, 6, S_STEEL),
      ])
    );
  }
  return { body, racks };
}

// ---------- LMG Mk II 重装哨戒炮台（液压加固三脚架 + 双管冷却护套与制退器 + 激光瞄准舱 + 黄铜弹链箱） ----------
export function buildSentry() {
  const GM = 0x465063, DK = 0x242a34, ST = 0xa8b4c4, AU = 0xdba632, BL = 0x4fc3ff;
  const legDirs = [
    [0.68, 0.40],
    [-0.68, 0.40],
    [0, -0.76],
  ];
  const baseParts = [
    // 中央液压升降柱 + 警戒斜纹防撞箍 + 旋转轴承座
    LTH([[0.22, 0.36], [0.26, 0.52], [0.20, 0.86], [0.22, 0.98], [0.16, 1.04]], 12, DK, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
    LTH([[0.28, 0.48], [0.30, 0.56], [0.28, 0.64]], 12, AU, 0, 0, 0, 0, 0, 0, 0, 0, S_HAZARD),
    TR(0.20, 0.032, AU, 0.1, 0, 0.92, 0, Math.PI / 2, 0, 0, 12, S_BRASS),
    // 底座电源电池盒
    CB(0.32, 0.22, 0.32, 0.04, GM, 0, 0, 0.34, 0, 0, Math.PI / 4, 0, S_PAINT),
  ];
  for (const [lx, lz] of legDirs) {
    baseParts.push(
      // 主支撑腿 + 下段液压加强斜撑 + 抓地防滑钢靴
      SEG(lx * 0.18, 0.86, lz * 0.18, lx, 0.06, lz, 0.125, GM, 0, 0.092, 7, S_STEEL),
      SEG(lx * 0.24, 0.38, lz * 0.24, lx * 0.72, 0.28, lz * 0.72, 0.068, AU, 0.05, 0.058, 6, S_BRASS),
      SP(0.085, 1, DK, 0, lx * 0.20, 0.84, lz * 0.20, 1, 1, 1, 0, 0, 0, 0, S_STEEL),
      LTH([[0.21, 0], [0.18, 0.09], [0.11, 0.14]], 8, DK, 0, lx, 0, lz, 0, 0, 0, 0, S_GRIP),
      CY(0.05, 0.08, 0.08, 6, ST, 0, lx * 1.06, 0.04, lz * 1.06, 0, 0, 0, S_STEEL)
    );
  }
  const base = merge(baseParts);

  const head = merge([
    // 主装甲炮箱与双侧斜切护盾板
    CB(0.60, 0.44, 0.86, 0.08, GM, 0, 0, 0.02, -0.02, 0, 0, 0, S_PAINT),
    CB(0.68, 0.22, 0.54, 0.04, DK, 0, 0, -0.04, 0.04, 0, 0, 0, S_STEEL),
    // 顶部全息弹药状态光条与装甲护翼
    CB(0.62, 0.10, 0.48, 0.03, BL, 1.15, 0, 0.26, -0.04, 0, 0, 0, S_CRYSTAL),
    CB(0.10, 0.16, 0.56, 0.02, GM, 0, 0.30, 0.22, -0.04, 0, 0, 0, S_STEEL),
    CB(0.10, 0.16, 0.56, 0.02, GM, 0, -0.30, 0.22, -0.04, 0, 0, 0, S_STEEL),
    // 双联重机枪管 + 散热护套箍 + 枪口制退器
    ...[-1, 1].flatMap((s) => [
      LTH([[0.072, 0], [0.072, 0.36], [0.054, 0.40], [0.054, 0.96], [0.076, 1.04], [0.068, 1.12]], 10, ST, 0, s * 0.105, 0.03, 0.24, Math.PI / 2, 0, 0, 0, S_STEEL),
      TR(0.078, 0.016, DK, 0, s * 0.105, 0.03, 0.62, 0, 0, 0, 10, S_STEEL),
      TR(0.076, 0.016, AU, 0.08, s * 0.105, 0.03, 0.92, 0, 0, 0, 10, S_BRASS),
    ]),
    // 前置双管夹具块
    CB(0.36, 0.22, 0.34, 0.04, DK, 0, 0, 0.03, 0.54, 0, 0, 0, S_STEEL),
    CB(0.34, 0.08, 0.18, 0.02, AU, 0, 0, 0.15, 0.54, 0, 0, 0, S_HAZARD),
    // 侧挂光学激光索敌舱（黄铜镜头框 + 高亮电蓝晶眼）
    CB(0.18, 0.20, 0.32, 0.04, DK, 0, 0.34, 0.10, 0.18, 0, 0, 0, S_STEEL),
    TR(0.085, 0.018, AU, 0.1, 0.34, 0.10, 0.34, 0, 0, 0, 12, S_BRASS),
    SP(0.072, 1, 0x62f0ff, 2.7, 0.34, 0.10, 0.33, 1, 1, 0.55, 0, 0, 0, 0, S_CRYSTAL),
    // 后置黄铜弹链弹鼓 + 输弹槽 + 散热尾片
    CB(0.46, 0.38, 0.42, 0.06, AU, 0, 0, -0.02, -0.52, 0, 0, 0, S_BRASS),
    CY(0.18, 0.18, 0.48, 10, 0xa87a24, 0, 0, -0.06, -0.56, 0, 0, Math.PI / 2, S_BRASS),
    CB(0.50, 0.08, 0.24, 0.02, DK, 0, 0, -0.02, -0.52, 0, 0, 0, S_STEEL),
    SEG(-0.22, -0.04, -0.36, -0.26, -0.04, -0.08, 0.055, AU, 0.1, 0.055, 6, S_BRASS),
  ]);
  return { base, head };
}

// ---------- 异虫卵（半透明琥珀卵壳 + 内部实心发光胚胎核 + 有机肉质底萼 + 6条螺旋缠绕荧光血管脉络） ----------
export function buildEgg() {
  const parts = [
    // 内部隐约可见的脉动发光胚胎实心核（透过半透明琥珀卵壳清晰浮现！）
    SP(0.24, 1, 0xff7b28, 1.45, 0, 0.06, 0, 0.72, 1.05, 0.72, 0, 0, 0, 0.015, S_SKIN),
    SP(0.14, 1, 0xffe670, 1.75, 0, 0.24, 0, 0.85, 0.85, 0.85, 0, 0, 0, 0, S_SKIN),
    // 外层半透明高反光琥珀生物卵壳（S_CRYSTAL 真半透明折射材质）
    SP(0.50, 2, 0xe89c1c, 0.42, 0, 0.02, 0, 0.86, 1.20, 0.86, 0, 0, 0, 0.024, S_CRYSTAL),
    // 顶部半透明折射卵冠
    SP(0.22, 2, 0xffc848, 0.65, 0, 0.44, 0, 0.92, 0.60, 0.92, 0, 0, 0, 0.015, S_CRYSTAL),
    // 底部有机质肉托底座
    LTH([[0.36, -0.58], [0.46, -0.46], [0.42, -0.30], [0.30, -0.24]], 10, 0x8a244e, 0.24, 0, 0, 0, 0, 0, 0, 0.025, S_SKIN),
  ];
  // 6 条由底至顶螺旋包裹的有机荧光血管脉络 + 底萼爪瓣
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2;
    const pts = [];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      const y = -0.46 + t * 0.94;
      const ang = a0 + t * 0.92;
      const env = Math.sin(t * Math.PI * 0.88 + 0.18);
      const rad = 0.24 + env * 0.22;
      pts.push([Math.cos(ang) * rad, y, Math.sin(ang) * rad]);
    }
    for (let s = 0; s < pts.length - 1; s++) {
      const pA = pts[s], pB = pts[s + 1];
      parts.push(SEG(pA[0], pA[1], pA[2], pB[0], pB[1], pB[2], 0.068 - s * 0.008, 0xd43878, 0.48, 0.056 - s * 0.008, 6, S_SKIN));
    }
    // 脉络交汇处发光生物节点
    parts.push(SP(0.062, 1, 0xff78b4, 0.95, pts[2][0] * 1.04, pts[2][1], pts[2][2] * 1.04, 1, 1, 1, 0, 0, 0, 0, S_SKIN));
  }
  return merge(parts);
}

// ---------- 耀晶核（真半透明六棱电蓝主晶核 + 内部悬浮实心晶芯 + 5根放射半透明副晶尖 + 粗犷深青母岩嵌块） ----------
export function buildAquarq() {
  const parts = [
    // 内部实心高亮电蓝晶芯（透过半透明主晶壳清晰透射！）
    LTH([[0.01, -0.44], [0.19, 0], [0.01, 0.46]], 6, 0x8ef8ff, 1.45, 0, 0, 0, 0, Math.PI / 6, 0, 0, S_SKIN),
    // 主双尖六棱半透明耀晶宝石（深电蓝吸色 + 玻璃镜面反光）
    LTH([[0.01, -0.72], [0.34, -0.30], [0.42, 0.02], [0.34, 0.34], [0.01, 0.74]], 6, 0x16b8ff, 0.55, 0, 0, 0, 0, 0, 0, 0, S_CRYSTAL),
  ];
  // 5 根自然结晶生长角半透明副晶尖
  const shards = [
    [0.24, 0.14, 0.18, 0.46, 0.15, 0.48, 0.3, -0.58],
    [-0.24, -0.06, -0.18, 0.42, 0.14, -0.42, 1.2, 0.65],
    [-0.18, 0.20, 0.22, 0.36, 0.12, 0.62, 2.1, 0.45],
    [0.20, -0.18, -0.20, 0.34, 0.11, -0.56, 3.3, -0.48],
    [0.04, -0.22, 0.24, 0.30, 0.10, 0.75, 4.4, -0.15],
  ];
  for (const [x, y, z, h, r, rx, ry, rz] of shards) {
    parts.push(LTH([[0.01, -h * 0.35], [r, h * 0.15], [r * 0.72, h * 0.55], [0.01, h]], 6, 0x2ed4ff, 0.68, x, y, z, rx, ry, rz, 0, S_CRYSTAL));
  }
  // 4 块天然咬合在晶核腰部的深青母岩残块（真实现挖宝石原矿感）
  const rocks = [
    [0.32, -0.12, 0.10, 0.24, 0.18, 0.20, 0.2, 0.4, 0.1],
    [-0.30, -0.08, 0.14, 0.22, 0.17, 0.22, -0.3, 1.1, 0.2],
    [0.06, -0.16, -0.30, 0.25, 0.18, 0.19, 0.1, 2.2, -0.3],
    [-0.12, 0.08, -0.26, 0.18, 0.14, 0.18, 0.4, 3.0, 0.2],
  ];
  for (const [x, y, z, sx, sy, sz, rx, ry, rz] of rocks) {
    parts.push(SP(1.0, 1, 0x22344a, 0.04, x, y, z, sx, sy, sz, rx, ry, rz, 0.04, S_GRIP));
  }
  return merge(parts);
}

// ---------- 异星菊石化石（不规则风化沉积母岩板 + 14 节真实螺线肋纹菊石壳！） ----------
export function buildFossil() {
  const parts = [
    // 不规则层叠沉积岩板（告别僵硬长方板）
    LTH([[0.50, -0.10], [0.46, 0.0], [0.38, 0.04]], 7, 0x564c3d, 0, 0, 0, -0.06, Math.PI / 2, 0.2, 0, 0.04, S_GRIP),
    SP(0.38, 1, 0x4b4235, 0, 0.16, -0.08, -0.09, 1.12, 0.88, 0.28, 0, 0, 0.4, 0.04, S_GRIP),
    SP(0.34, 1, 0x625746, 0, -0.18, 0.06, -0.09, 1.05, 0.92, 0.26, 0, 0, -0.3, 0.04, S_GRIP),
    // 菊石中心发光脐核
    SP(0.08, 1, 0xfff2d6, 0.85, 0.02, 0.01, 0.04, 1, 1, 0.8, 0, 0, 0, 0, S_CRYSTAL),
  ];
  // 14 节阿基米德螺线气室 + 节间骨质肋环
  const nSeg = 14;
  let prevX = 0.02, prevY = 0.01;
  for (let i = 1; i <= nSeg; i++) {
    const t = i / nSeg;
    const ang = t * Math.PI * 3.1;
    const rad = 0.05 + t * 0.30;
    const x = Math.cos(ang) * rad;
    const y = Math.sin(ang) * rad;
    const th = 0.045 + t * 0.105;
    const col = i % 2 === 0 ? 0xe5d5b6 : 0xd3c09d;
    parts.push(
      SEG(prevX, prevY, 0.04, x, y, 0.04, th * 0.95, col, 0.45, th, 7, S_WOOD),
      // 每节外凸的骨质肋环，塑造标志性古生物化石纹路
      TR(th * 0.56, 0.016, 0xf2e6cc, 0.58, x, y, 0.045, 0, ang, Math.PI / 2, 8, S_WOOD)
    );
    prevX = x;
    prevY = y;
  }
  return merge(parts);
}

// ==================== 程序化植物/真菌有机雕塑引擎（平滑曲面法线 + 波浪菌盖 + 放射菌褶 + S型棱纹菌柄 + 羽状蕨叶 + 双曲花瓣） ====================
function botanicalMesh(positions, indices, colors, glows, surfId, tr = null) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glows, 1));
  g.setIndex(indices);
  if (tr) {
    _e.set(tr.rx || 0, tr.ry || 0, tr.rz || 0);
    _q.setFromEuler(_e);
    _m.compose(_p.set(tr.x || 0, tr.y || 0, tr.z || 0), _q, _s.set(tr.sx || 1, tr.sy || 1, tr.sz || 1));
    g.applyMatrix4(_m);
  }
  g.computeVertexNormals();
  const ng = g.toNonIndexed();
  g.dispose();
  const n = ng.attributes.position.count;
  const surf = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    surf[i * 2] = surfId;
    surf[i * 2 + 1] = 0.56;
  }
  ng.setAttribute('aSurf', new THREE.BufferAttribute(surf, 2));
  return ng;
}

const _cA = new THREE.Color(), _cB = new THREE.Color(), _cC = new THREE.Color(), _cS = new THREE.Color();

// S 型弯曲/扭转/纵向棱槽有机菌柄、藤蔓与树根（连续平行传输标架，绝不扭结）
function CURVED_TUBE(pts, radii, {
  segs = 8, steps = 7, flutes = 0, fluteAmp = 0.09,
  colBase = 0x5c4f3d, colTip = 0x9ab58a, glowBase = 0, glowTip = 0.08,
  surf = S_WOOD, capTop = false, capBot = false,
} = {}) {
  const vecs = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(vecs);
  const pos = [], col = [], glw = [], idx = [];
  _cA.set(colBase); _cB.set(colTip);
  const prevT = new THREE.Vector3();
  const norm = new THREE.Vector3();
  const binorm = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const rotQ = new THREE.Quaternion();

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const p = curve.getPoint(t);
    curve.getTangent(t, tang).normalize();
    if (s === 0) {
      const ref = Math.abs(tang.y) < 0.92 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      norm.crossVectors(tang, ref).normalize();
      binorm.crossVectors(tang, norm).normalize();
    } else {
      rotQ.setFromUnitVectors(prevT, tang);
      norm.applyQuaternion(rotQ).normalize();
      binorm.crossVectors(tang, norm).normalize();
    }
    prevT.copy(tang);

    // 按控制点分段线性插值半径
    const rf = t * (radii.length - 1);
    const ri = Math.min(radii.length - 2, Math.floor(rf));
    const baseR = radii[ri] + (radii[ri + 1] - radii[ri]) * (rf - ri);
    const cr = _cA.r + (_cB.r - _cA.r) * t;
    const cg = _cA.g + (_cB.g - _cA.g) * t;
    const cb = _cA.b + (_cB.b - _cA.b) * t;
    const gl = glowBase + (glowTip - glowBase) * t;

    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const fl = flutes > 0 ? 1 + fluteAmp * Math.cos(a * flutes + t * 1.4) : 1;
      const r = baseR * fl;
      const ca = Math.cos(a), sa = Math.sin(a);
      pos.push(
        p.x + (norm.x * ca + binorm.x * sa) * r,
        p.y + (norm.y * ca + binorm.y * sa) * r,
        p.z + (norm.z * ca + binorm.z * sa) * r
      );
      const shade = flutes > 0 ? 0.90 + 0.14 * Math.cos(a * flutes + t * 1.4) : 1.0;
      col.push(Math.min(1, cr * shade), Math.min(1, cg * shade), Math.min(1, cb * shade));
      glw.push(gl);
    }
  }
  const stride = segs + 1;
  for (let s = 0; s < steps; s++) {
    for (let j = 0; j < segs; j++) {
      const a = s * stride + j, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  if (capBot) {
    const ci = pos.length / 3;
    const p0 = curve.getPoint(0);
    pos.push(p0.x, p0.y, p0.z); col.push(_cA.r, _cA.g, _cA.b); glw.push(glowBase);
    for (let j = 0; j < segs; j++) idx.push(ci, j, j + 1);
  }
  if (capTop) {
    const ci = pos.length / 3;
    const p1 = curve.getPoint(1);
    const off = steps * stride;
    pos.push(p1.x, p1.y, p1.z); col.push(_cB.r, _cB.g, _cB.b); glw.push(glowTip);
    for (let j = 0; j < segs; j++) idx.push(ci, off + j + 1, off + j);
  }
  return botanicalMesh(pos, idx, col, glw, surf);
}

// 波浪荷叶边有机蘑菇穹伞（带自然穹顶脐凸、外翻卷边厚度、3段自然色渐变与有机荧光斑点）
function ORGANIC_CAP({
  x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0,
  r = 0.52, h = 0.28, segs = 18,
  waveN = 5, waveAmp = 0.12, waveY = 0.065, umbo = 0.14, phase = 0,
  colCrown = 0x1b5944, colMid = 0x35a874, colRim = 0x8ef5ba, colSpot = 0xc8ffdc,
  glowCrown = 0.08, glowRim = 0.45, surf = S_SKIN,
} = {}) {
  // 7 圈纵剖面（从伞顶中心 -> 穹肩 -> 舒展伞翼 -> 波浪卷边 -> 内折肉唇）
  const prof = [
    [0.015, 1.00 + umbo],
    [0.24,  0.92 + umbo * 0.35],
    [0.54,  0.72],
    [0.82,  0.42],
    [1.00,  0.10],
    [1.03, -0.02],
    [0.86, -0.07],
  ];
  const pos = [], col = [], glw = [], idx = [];
  _cA.set(colCrown); _cB.set(colMid); _cC.set(colRim);
  if (colSpot !== null) _cS.set(colSpot);

  for (let ri = 0; ri < prof.length; ri++) {
    const u = ri / (prof.length - 1);
    const [pr, py] = prof[ri];
    // 越靠近外缘波浪起伏越明显，中心保持圆润穹顶
    const wMask = Math.pow(Math.min(1, pr), 1.65);
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const w = (Math.sin(a * waveN + phase) + 0.42 * Math.cos(a * (waveN - 2) - phase * 1.4)) * waveAmp * wMask;
      const asym = 1 + 0.05 * Math.cos(a + phase * 0.7);
      const rad = r * pr * (1 + w) * asym;
      const dy = (Math.sin(a * waveN + phase) + 0.38 * Math.cos(a * (waveN - 2) - phase)) * waveY * r * wMask;
      pos.push(Math.cos(a) * rad, py * h + dy, Math.sin(a) * rad);

      // 3 段植物色彩渐变（深润伞顶 -> 饱满伞身 -> 透光嫩缘）
      const tCol = Math.min(1, pr);
      let cr, cg, cb;
      if (tCol < 0.55) {
        const k = tCol / 0.55;
        cr = _cA.r + (_cB.r - _cA.r) * k; cg = _cA.g + (_cB.g - _cA.g) * k; cb = _cA.b + (_cB.b - _cA.b) * k;
      } else {
        const k = (tCol - 0.55) / 0.45;
        cr = _cB.r + (_cC.r - _cB.r) * k; cg = _cB.g + (_cC.g - _cB.g) * k; cb = _cB.b + (_cC.b - _cB.b) * k;
      }
      let gl = glowCrown + (glowRim - glowCrown) * Math.pow(tCol, 1.3);
      // 上表面自然有机荧光斑点（平滑顶点融色，告别生硬贴球！）
      if (colSpot !== null && ri >= 1 && ri <= 3) {
        const sp = Math.sin(a * (waveN + 2) + ri * 2.3 + phase) * Math.cos(a * 3 - ri * 1.7);
        if (sp > 0.52) {
          const sk = Math.min(1, (sp - 0.52) * 2.2);
          cr += (_cS.r - cr) * sk * 0.72;
          cg += (_cS.g - cg) * sk * 0.72;
          cb += (_cS.b - cb) * sk * 0.72;
          gl += sk * 0.55;
        }
      }
      // 内折暗唇稍暗衬托菌褶发光
      if (ri === prof.length - 1) { cr *= 0.72; cg *= 0.72; cb *= 0.72; }
      col.push(cr, cg, cb);
      glw.push(gl);
    }
  }
  const stride = segs + 1;
  for (let ri = 0; ri < prof.length - 1; ri++) {
    for (let j = 0; j < segs; j++) {
      const a = ri * stride + j, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  return botanicalMesh(pos, idx, col, glw, surf, { x, y, z, rx, ry, rz });
}

// 伞底放射状实体菌褶片（逐片独立雕刻的弧形发光薄褶，从下仰视细节拉满！）
function RADIAL_GILLS({
  x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0,
  rIn = 0.08, rOut = 0.46, hArch = 0.09, count = 16,
  waveN = 5, waveAmp = 0.11, waveY = 0.055, phase = 0,
  colIn = 0xd8fff0, colOut = 0x52c494, glowIn = 1.15, glowOut = 0.35, surf = S_CRYSTAL,
} = {}) {
  const pos = [], col = [], glw = [], idx = [];
  _cA.set(colIn); _cB.set(colOut);
  const rSteps = 3;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + phase * 0.3;
    const cs = Math.cos(a), sn = Math.sin(a);
    const w = (Math.sin(a * waveN + phase) + 0.42 * Math.cos(a * (waveN - 2) - phase * 1.4)) * waveAmp;
    const dyRim = (Math.sin(a * waveN + phase) + 0.38 * Math.cos(a * (waveN - 2) - phase)) * waveY * rOut;
    const rMax = rOut * (1 + w * 0.85) * 0.90;
    const baseIdx = pos.length / 3;
    for (let s = 0; s <= rSteps; s++) {
      const t = s / rSteps;
      const rr = rIn + (rMax - rIn) * t;
      // 上缘紧贴伞底穹腔，下缘呈优雅弓形垂弧
      const yTop = hArch * (1 - t * t) * 0.85 + dyRim * t * t;
      const yBot = -hArch * 0.58 * Math.sin(t * Math.PI * 0.88 + 0.12) + dyRim * t * t - 0.015;
      const cr = _cA.r + (_cB.r - _cA.r) * t;
      const cg = _cA.g + (_cB.g - _cA.g) * t;
      const cb = _cA.b + (_cB.b - _cA.b) * t;
      const gl = glowIn + (glowOut - glowIn) * t;
      pos.push(cs * rr, yTop, sn * rr);
      col.push(cr * 0.72, cg * 0.72, cb * 0.72);
      glw.push(gl * 0.7);
      pos.push(cs * rr, yBot, sn * rr);
      col.push(cr, cg, cb);
      glw.push(gl);
    }
    for (let s = 0; s < rSteps; s++) {
      const p0 = baseIdx + s * 2, p1 = p0 + 1, p2 = p0 + 2, p3 = p0 + 3;
      idx.push(p0, p2, p1, p1, p2, p3);
    }
  }
  return botanicalMesh(pos, idx, col, glw, surf, { x, y, z, rx, ry, rz });
}

// 蘑菇菌柄荷叶边菌环裙（Annulus Veil Skirt）
function VEIL_SKIRT({ x = 0, y = 0, z = 0, rx = 0, rz = 0, rTop = 0.08, rBot = 0.16, h = 0.12, segs = 14, waveN = 7, col = 0xc8ebd2, glow = 0.25, surf = S_SKIN } = {}) {
  const pos = [], cols = [], glw = [], idx = [];
  _cA.set(col);
  for (let ri = 0; ri <= 2; ri++) {
    const t = ri / 2;
    const rad0 = rTop + (rBot - rTop) * Math.pow(t, 0.8);
    const yy = -h * t;
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const w = 1 + 0.18 * t * Math.sin(a * waveN);
      const rad = rad0 * w;
      pos.push(Math.cos(a) * rad, yy + 0.02 * t * Math.cos(a * waveN), Math.sin(a) * rad);
      const sh = 0.85 + 0.20 * t;
      cols.push(Math.min(1, _cA.r * sh), Math.min(1, _cA.g * sh), Math.min(1, _cA.b * sh));
      glw.push(glow * (0.6 + 0.6 * t));
    }
  }
  const st = segs + 1;
  for (let ri = 0; ri < 2; ri++) {
    for (let j = 0; j < segs; j++) {
      const a = ri * st + j, b = a + 1, c = a + st, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  return botanicalMesh(pos, idx, cols, glw, surf, { x, y, z, rx, rz });
}

// 有机褶皱喇叭鸡油菌 / 荧光杯菇（外部纵向楞纹 + 波浪翻卷杯口 + 深口发光孢子杯腔）
function GOBLET_MUSHROOM({
  x = 0, y = 0, z = 0, rx = 0, rz = 0, h = 0.82, rBase = 0.13, rTop = 0.44,
  segs = 18, waveN = 6, phase = 0,
  colBase = 0x5c4a26, colExt = 0xd99e2e, colRim = 0xffe478, colInner = 0xfff0a8,
  glowRim = 0.35, glowInner = 1.05,
} = {}) {
  const prof = [
    [rBase * 1.15, 0.00, 0],
    [rBase * 0.82, 0.32, 0],
    [rBase * 1.08, 0.56, 0.2],
    [rTop * 0.68,  0.78, 0.55],
    [rTop * 0.96,  0.96, 0.85],
    [rTop * 1.04,  1.02, 1.00], // 波浪杯唇外缘
    [rTop * 0.84,  0.96, 0.88], // 杯口内折
    [rTop * 0.46,  0.72, 0.40], // 发光杯壁
    [0.02,         0.56, 0.00], // 发光杯心
  ];
  const pos = [], col = [], glw = [], idx = [];
  _cA.set(colBase); _cB.set(colExt); _cC.set(colRim); _cS.set(colInner);
  for (let ri = 0; ri < prof.length; ri++) {
    const [pr, py, wMask] = prof[ri];
    const isInner = ri >= 6;
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const rib = !isInner ? 1 + 0.075 * Math.cos(a * 12 + phase) * (0.35 + 0.65 * wMask) : 1;
      const wave = (Math.sin(a * waveN + phase) + 0.4 * Math.cos(a * (waveN - 2) - phase)) * 0.12 * wMask;
      const rad = pr * rib * (1 + wave);
      const dy = (Math.sin(a * waveN + phase) * 0.065) * h * wMask;
      const leanX = Math.sin(py * Math.PI * 0.8) * 0.06 * Math.cos(phase);
      const leanZ = Math.sin(py * Math.PI * 0.8) * 0.06 * Math.sin(phase);
      pos.push(Math.cos(a) * rad + leanX, py * h + dy, Math.sin(a) * rad + leanZ);

      let cr, cg, cb, gl;
      if (!isInner) {
        const k = ri / 5;
        if (k < 0.55) {
          const t = k / 0.55;
          cr = _cA.r + (_cB.r - _cA.r) * t; cg = _cA.g + (_cB.g - _cA.g) * t; cb = _cA.b + (_cB.b - _cA.b) * t;
        } else {
          const t = (k - 0.55) / 0.45;
          cr = _cB.r + (_cC.r - _cB.r) * t; cg = _cB.g + (_cC.g - _cB.g) * t; cb = _cB.b + (_cC.b - _cB.b) * t;
        }
        const ribSh = 0.88 + 0.16 * Math.cos(a * 12 + phase);
        cr *= ribSh; cg *= ribSh; cb *= ribSh;
        gl = glowRim * Math.pow(k, 1.8);
      } else {
        const t = (ri - 6) / 2;
        cr = _cC.r + (_cS.r - _cC.r) * t; cg = _cC.g + (_cS.g - _cC.g) * t; cb = _cC.b + (_cS.b - _cC.b) * t;
        gl = glowRim + (glowInner - glowRim) * t;
      }
      col.push(Math.min(1, cr), Math.min(1, cg), Math.min(1, cb));
      glw.push(gl);
    }
  }
  const st = segs + 1;
  for (let ri = 0; ri < prof.length - 1; ri++) {
    for (let j = 0; j < segs; j++) {
      const a = ri * st + j, b = a + 1, c = a + st, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  return botanicalMesh(pos, idx, col, glw, S_SKIN, { x, y, z, rx, rz });
}

// 3D 双曲雕塑花瓣 / 肉质叶 / 花萼瓣（横向杯状内凹 + 纵向优美反卷 + 凸起中脉叶脊 + 自然根尖渐变）
function CURVED_PETAL({
  x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0,
  len = 0.44, maxW = 0.16, arch = 0.12, curl = -0.10, cup = 0.042, midrib = 0.014,
  lSegs = 6, wSegs = 4,
  colBase = 0xffd978, colMid = 0xf0e0be, colTip = 0xfff8e6,
  glowBase = 0.35, glowTip = 0.12, surf = S_SKIN,
} = {}) {
  const pos = [], col = [], glw = [], idx = [];
  _cA.set(colBase); _cB.set(colMid); _cC.set(colTip);
  for (let i = 0; i <= lSegs; i++) {
    const u = i / lSegs; // 0=根部 -> 1=瓣尖
    // 优美叶瓣轮廓宽度函数（基部窄 -> 中前部丰满 -> 尖端纤细收尖）
    const wEnv = Math.sin(Math.pow(u, 0.72) * Math.PI) * (1 - 0.12 * u);
    const yCenter = u * len;
    const zCurve = Math.sin(u * Math.PI * 0.85) * arch + Math.pow(u, 2.6) * curl;
    let cr, cg, cb;
    if (u < 0.42) {
      const t = u / 0.42;
      cr = _cA.r + (_cB.r - _cA.r) * t; cg = _cA.g + (_cB.g - _cA.g) * t; cb = _cA.b + (_cB.b - _cA.b) * t;
    } else {
      const t = (u - 0.42) / 0.58;
      cr = _cB.r + (_cC.r - _cB.r) * t; cg = _cB.g + (_cC.g - _cB.g) * t; cb = _cB.b + (_cC.b - _cB.b) * t;
    }
    const gl = glowBase + (glowTip - glowBase) * u;
    for (let j = 0; j <= wSegs; j++) {
      const v = (j / wSegs) * 2 - 1; // -1..+1
      const px = v * maxW * wEnv;
      const cupZ = (v * v) * cup * wEnv - (1 - Math.abs(v)) * midrib * (1 - u * 0.6);
      pos.push(px, yCenter, zCurve + cupZ);
      const edgeSh = 0.90 + 0.12 * Math.abs(v);
      col.push(Math.min(1, cr * edgeSh), Math.min(1, cg * edgeSh), Math.min(1, cb * edgeSh));
      glw.push(gl);
    }
  }
  const st = wSegs + 1;
  for (let i = 0; i < lSegs; i++) {
    for (let j = 0; j < wSegs; j++) {
      const a = i * st + j, b = a + 1, c = a + st, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  return botanicalMesh(pos, idx, col, glw, surf, { x, y, z, rx, ry, rz });
}

// 真羽状拱垂洞穴蕨叶（优雅弯曲叶轴 + 成对微翘小羽片，彻底告别硬纸板菱形！）
function FERN_FROND({
  x = 0, y = 0, z = 0, yaw = 0, tilt = 0.35, len = 0.92, maxW = 0.24, arch = 0.34,
  pairs = 6, colBase = 0x1c4a22, colMid = 0x357c34, colTip = 0x7be058, glowTip = 0.28, surf = S_SKIN,
} = {}) {
  const pos = [], col = [], glw = [], idx = [];
  _cA.set(colBase); _cB.set(colMid); _cC.set(colTip);
  const sampleAxis = (u) => {
    const f = u * len;
    const h = Math.sin(u * Math.PI * 0.78) * arch + u * len * Math.sin(tilt) * 0.55 - u * u * len * 0.18;
    const zOff = f * Math.cos(tilt * 0.5);
    return [0, h, zOff];
  };
  // 1) 中央纤细叶轴（带立体三角脊）
  const aSteps = pairs + 2;
  for (let i = 0; i <= aSteps; i++) {
    const u = i / aSteps;
    const [ax, ay, az] = sampleAxis(u);
    const rw = 0.016 * (1 - u * 0.72);
    const cr = _cA.r + (_cB.r - _cA.r) * u;
    const cg = _cA.g + (_cB.g - _cA.g) * u;
    const cb = _cA.b + (_cB.b - _cA.b) * u;
    pos.push(ax - rw, ay, az, ax + rw, ay, az, ax, ay + rw * 1.1, az);
    for (let k = 0; k < 3; k++) { col.push(cr * 0.85, cg * 0.85, cb * 0.85); glw.push(glowTip * u * 0.4); }
  }
  for (let i = 0; i < aSteps; i++) {
    const o = i * 3, n = o + 3;
    idx.push(o, n, o + 2, o + 2, n, n + 2, o + 2, n + 2, o + 1, o + 1, n + 2, n + 1);
  }
  // 2) 左右成对自然展开的弧形小羽片（Pinnae）
  for (let p = 0; p < pairs; p++) {
    const u = 0.14 + (p / pairs) * 0.76;
    const [ax, ay, az] = sampleAxis(u);
    const [ax2, ay2, az2] = sampleAxis(Math.min(1, u + 0.06));
    const tx = ax2 - ax, ty = ay2 - ay, tz = az2 - az;
    const tl = Math.hypot(tx, ty, tz) || 1;
    const fz = tz / tl, fy = ty / tl;
    const env = Math.sin(Math.pow(u, 0.75) * Math.PI);
    const pLen = maxW * (0.35 + 0.78 * env);
    const pW = pLen * 0.28;
    const cr = _cA.r + (_cC.r - _cA.r) * u;
    const cg = _cA.g + (_cC.g - _cA.g) * u;
    const cb = _cA.b + (_cC.b - _cA.b) * u;
    const gl = glowTip * Math.pow(u, 1.4);

    for (const side of [-1, 1]) {
      const b = pos.length / 3;
      const sx = side;
      // 羽片向斜前上方舒展并略微下垂卷尖
      const mX = ax + sx * pLen * 0.52, mY = ay + pLen * 0.16 + fy * pLen * 0.14, mZ = az + fz * pLen * 0.24;
      const tX = ax + sx * pLen,        tY = ay + pLen * 0.04 + fy * pLen * 0.20, tZ = az + fz * pLen * 0.46;
      pos.push(
        ax, ay, az,
        mX, mY + pW * 0.25, mZ - pW * 0.75,
        mX, mY + pW * 0.35, mZ + pW * 0.85,
        tX, tY, tZ
      );
      col.push(
        cr * 0.72, cg * 0.72, cb * 0.72,
        cr * 0.96, cg * 0.96, cb * 0.96,
        cr * 1.05, cg * 1.05, cb * 1.05,
        Math.min(1, _cC.r * 1.08), Math.min(1, _cC.g * 1.08), Math.min(1, _cC.b * 1.08)
      );
      glw.push(gl * 0.3, gl * 0.7, gl * 0.8, gl * 1.15);
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  return botanicalMesh(pos, idx, col, glw, surf, { x, y, z, ry: yaw });
}

// 悬吊棱瓣发光植物灯笼苞（绿色杯状花萼 + 7 棱饱满半透明荧光灯笼壳 + 内部实心发光花蜜核 + 垂丝露珠）
function LANTERN_POD({ x = 0, y = 0, z = 0, r = 0.20, h = 0.36, colCalyx = 0x2b572e, colPod = 0x58eca8, colCore = 0xe8ff96, glowPod = 0.55, glowCore = 1.45 } = {}) {
  const parts = [];
  // 内部实心发光花蜜孢子核（透过半透明棱瓣灯笼壳发光！）
  parts.push(SP(r * 0.48, 1, colCore, glowCore, x, y - h * 0.48, z, 0.95, 1.25, 0.95, 0, 0, 0, 0, S_SKIN));
  // 5 片抱裹灯笼顶部的翠绿弧曲花萼
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    parts.push(CURVED_PETAL({
      x: x + Math.cos(a) * r * 0.25, y: y + 0.02, z: z + Math.sin(a) * r * 0.25,
      rx: Math.PI - 0.52, ry: -a + Math.PI / 2, rz: 0,
      len: h * 0.52, maxW: r * 0.48, arch: 0.06, curl: 0.05, cup: 0.03,
      lSegs: 4, wSegs: 2, colBase: 0x204224, colMid: colCalyx, colTip: 0x5aa656, glowBase: 0.04, glowTip: 0.16, surf: S_SKIN,
    }));
  }
  // 7 棱鼓腹半透明灯笼主体（S_CRYSTAL 由 crystalMat 呈现真实半透明与玻璃露水反光！）
  const segs = 14, rings = 6;
  const prof = [[0.22, 0.0], [0.76, -0.22], [1.04, -0.48], [0.88, -0.76], [0.46, -0.94], [0.06, -1.04]];
  const pos = [], col = [], glw = [], idx = [];
  _cA.set(colPod); _cB.set(colCore);
  for (let ri = 0; ri < prof.length; ri++) {
    const [pr, py] = prof[ri];
    const t = ri / (prof.length - 1);
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const rib = 1 + 0.14 * Math.cos(a * 7);
      const rad = r * pr * rib;
      pos.push(Math.cos(a) * rad, py * h, Math.sin(a) * rad);
      const sh = 0.85 + 0.20 * Math.cos(a * 7);
      col.push(
        Math.min(1, (_cA.r + (_cB.r - _cA.r) * t * 0.45) * sh),
        Math.min(1, (_cA.g + (_cB.g - _cA.g) * t * 0.45) * sh),
        Math.min(1, (_cA.b + (_cB.b - _cA.b) * t * 0.45) * sh)
      );
      glw.push(glowPod * (0.65 + 0.55 * t));
    }
  }
  const st = segs + 1;
  for (let ri = 0; ri < prof.length - 1; ri++) {
    for (let j = 0; j < segs; j++) {
      const a = ri * st + j, b = a + 1, c = a + st, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  parts.push(botanicalMesh(pos, idx, col, glw, S_CRYSTAL, { x, y, z }));
  // 底部 3 根垂挂发光花蕊露珠丝
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const dl = h * (0.45 + i * 0.16);
    parts.push(
      CURVED_TUBE(
        [[x + Math.cos(a) * r * 0.20, y - h * 0.92, z + Math.sin(a) * r * 0.20],
         [x + Math.cos(a) * r * 0.34, y - h - dl * 0.5, z + Math.sin(a) * r * 0.34],
         [x + Math.cos(a) * r * 0.16, y - h - dl, z + Math.sin(a) * r * 0.16]],
        [0.015, 0.008], { segs: 5, steps: 4, colBase: colPod, colTip: colCore, glowBase: 0.4, glowTip: 1.2, surf: S_SKIN }
      ),
      SP(0.028, 1, colCore, 1.5, x + Math.cos(a) * r * 0.16, y - h - dl, z + Math.sin(a) * r * 0.16, 1, 1.35, 1, 0, 0, 0, 0, S_SKIN)
    );
  }
  return parts;
}

// ---------- 支线收集物：幽光菌盖（Boolo Cap） / 岩壁圣花（Apoca Bloom） / 异星化石 ----------
export function buildSecondary(kind) {
  if (kind === 'boolo') {
    // 幽光菌盖：苔藓菌丝根座 + 3株 S型棱纹紫茎 + 荷叶边菌裙 + 波浪半透明紫晶伞盖 + 16片雕刻发光放射菌褶 + 伴生幼菇与小蕨叶！
    const parts = [
      LTH([[0.46, 0], [0.40, 0.08], [0.26, 0.15], [0.01, 0.18]], 10, 0x2d2842, 0.04, 0, 0, 0, 0, 0, 0, 0.035, S_GRIP),
    ];
    // 盘绕根座的纤细紫青菌丝根
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.3;
      parts.push(CURVED_TUBE(
        [[Math.cos(a) * 0.08, 0.15, Math.sin(a) * 0.08], [Math.cos(a + 0.2) * 0.28, 0.09, Math.sin(a + 0.2) * 0.28], [Math.cos(a - 0.1) * 0.46, 0.01, Math.sin(a - 0.1) * 0.46]],
        [0.036, 0.014], { segs: 6, steps: 4, colBase: 0x4d3f6b, colTip: 0x352c4d, surf: S_WOOD }
      ));
    }
    const caps = [
      { pts: [[0.0, 0.06, 0.0], [-0.07, 0.34, 0.05], [0.05, 0.64, -0.04], [0.09, 0.90, -0.05]], r: 0.45, h: 0.26, rx: 0.10, rz: -0.12, ph: 0.2, gills: 16 },
      { pts: [[0.18, 0.06, 0.12], [0.34, 0.26, 0.20], [0.44, 0.46, 0.24], [0.48, 0.60, 0.22]], r: 0.30, h: 0.18, rx: 0.18, rz: -0.26, ph: 1.7, gills: 12 },
      { pts: [[-0.16, 0.06, -0.10], [-0.30, 0.22, -0.18], [-0.38, 0.38, -0.22], [-0.40, 0.50, -0.20]], r: 0.25, h: 0.15, rx: -0.16, rz: 0.24, ph: 3.1, gills: 10 },
    ];
    for (const c of caps) {
      const tip = c.pts[c.pts.length - 1];
      const sk = c.pts[c.pts.length - 2];
      parts.push(
        CURVED_TUBE(c.pts, [c.r * 0.26, c.r * 0.17, c.r * 0.13, c.r * 0.15], {
          segs: 8, steps: 7, flutes: 6, fluteAmp: 0.09, colBase: 0x48386b, colTip: 0xa288d8, glowBase: 0.04, glowTip: 0.22, surf: S_WOOD,
        }),
        VEIL_SKIRT({ x: sk[0], y: sk[1] + 0.03, z: sk[2], rx: c.rx * 0.6, rz: c.rz * 0.6, rTop: c.r * 0.15, rBot: c.r * 0.32, h: c.r * 0.26, col: 0xc2a8ff, glow: 0.32 }),
        // 伞下实体雕刻发光放射菌褶（S_SKIN 由 floraMat 渲染，透过半透明紫晶伞盖绽放幽紫层次！）
        RADIAL_GILLS({
          x: tip[0], y: tip[1], z: tip[2], rx: c.rx, rz: c.rz,
          rIn: c.r * 0.14, rOut: c.r * 0.96, hArch: c.h * 0.42, count: c.gills, waveN: 6, phase: c.ph,
          colIn: 0xf0e0ff, colOut: 0x9b6eff, glowIn: 1.25, glowOut: 0.45, surf: S_SKIN,
        }),
        // 波浪荷叶边半透明紫晶伞盖（S_CRYSTAL 由 crystalMat 呈现真半透明折射 + 玻璃露水反光！）
        ORGANIC_CAP({
          x: tip[0], y: tip[1], z: tip[2], rx: c.rx, rz: c.rz,
          r: c.r, h: c.h, segs: 20, waveN: 6, waveAmp: 0.12, waveY: 0.07, umbo: 0.16, phase: c.ph,
          colCrown: 0x4f1fd4, colMid: 0x8648ff, colRim: 0xc69eff, colSpot: 0xf4e4ff,
          glowCrown: 0.22, glowRim: 0.55, surf: S_CRYSTAL,
        })
      );
    }
    // 2 株萌芽小幼菇 + 2 片环绕微蕨
    parts.push(
      CURVED_TUBE([[0.22, 0.05, -0.22], [0.28, 0.18, -0.26], [0.30, 0.28, -0.24]], [0.04, 0.025], { segs: 6, steps: 4, colBase: 0x4d3c70, colTip: 0x9e84d4, surf: S_WOOD }),
      ORGANIC_CAP({ x: 0.30, y: 0.28, z: -0.24, r: 0.10, h: 0.09, segs: 12, waveN: 5, colCrown: 0x5624d8, colMid: 0x8e54ff, colRim: 0xd0b0ff, glowRim: 0.5, surf: S_CRYSTAL }),
      FERN_FROND({ x: -0.18, y: 0.08, z: 0.22, yaw: 2.3, tilt: 0.25, len: 0.42, maxW: 0.12, arch: 0.14, pairs: 4, colBase: 0x263a48, colMid: 0x42667a, colTip: 0x86b8d8, glowTip: 0.25 })
    );
    return merge(parts);
  }
  if (kind === 'bloom') {
    // 岩壁圣花：弯曲木质花茎 + 4片弧垂带脉翠叶 + 6片反卷花萼 + 双层 14 片3D双曲雕花瓣 + 12根优雅弧曲金光花蕊！
    const parts = [
      // 弯曲攀岩木质花茎与杯状花托
      CURVED_TUBE([[0, -0.05, -0.26], [0.03, -0.02, -0.10], [0, 0, 0.04]], [0.085, 0.068, 0.125], {
        segs: 9, steps: 5, flutes: 5, colBase: 0x2d4e29, colTip: 0x4c7e42, surf: S_WOOD, capBot: true,
      }),
      // 中央饱满金蕊花盘（带微小花药凹凸）
      SP(0.11, 2, 0xf2b82c, 1.05, 0, 0, 0.09, 1.0, 1.0, 0.62, 0, 0, 0, 0.012, S_SKIN),
    ];
    // 4 片优雅向外拱曲的深绿带脉叶片（围绕底座衬托圣花）
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      parts.push(CURVED_PETAL({
        x: Math.cos(a) * 0.07, y: Math.sin(a) * 0.07, z: -0.03,
        rx: -0.22 * Math.sin(a), ry: 0.22 * Math.cos(a), rz: a - Math.PI / 2,
        len: 0.42, maxW: 0.13, arch: 0.06, curl: -0.14, cup: 0.03, midrib: 0.018,
        lSegs: 5, wSegs: 4, colBase: 0x204722, colMid: 0x356e32, colTip: 0x5ca34e, glowBase: 0.02, glowTip: 0.08, surf: S_SKIN,
      }));
    }
    // 6 片反卷翠绿外花萼
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      parts.push(CURVED_PETAL({
        x: Math.cos(a) * 0.08, y: Math.sin(a) * 0.08, z: 0.02,
        rx: -0.15 * Math.sin(a), ry: 0.15 * Math.cos(a), rz: a - Math.PI / 2,
        len: 0.28, maxW: 0.065, arch: 0.05, curl: -0.09, cup: 0.02,
        lSegs: 4, wSegs: 2, colBase: 0x2a5c28, colMid: 0x44853c, colTip: 0x6cb056, glowBase: 0.02, glowTip: 0.06, surf: S_SKIN,
      }));
    }
    // 外圈 7 片舒展大弧曲象牙花瓣（横向杯状内凹 + 瓣尖优雅向外微反卷 + 金暖基部渐变）
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      parts.push(CURVED_PETAL({
        x: Math.cos(a) * 0.08, y: Math.sin(a) * 0.08, z: 0.05,
        rx: -0.28 * Math.sin(a), ry: 0.28 * Math.cos(a), rz: a - Math.PI / 2,
        len: 0.48, maxW: 0.155, arch: 0.14, curl: -0.12, cup: 0.052, midrib: 0.015,
        lSegs: 6, wSegs: 4, colBase: 0xffd268, colMid: 0xf0e2c2, colTip: 0xfffaf0,
        glowBase: 0.36, glowTip: 0.12, surf: S_SKIN,
      }));
    }
    // 内圈 7 片错落微合半杯状柔光花瓣
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.PI / 7;
      parts.push(CURVED_PETAL({
        x: Math.cos(a) * 0.06, y: Math.sin(a) * 0.06, z: 0.08,
        rx: -0.56 * Math.sin(a), ry: 0.56 * Math.cos(a), rz: a - Math.PI / 2,
        len: 0.36, maxW: 0.118, arch: 0.14, curl: -0.06, cup: 0.056, midrib: 0.012,
        lSegs: 6, wSegs: 4, colBase: 0xffe07d, colMid: 0xf7ecd2, colTip: 0xfffcf2,
        glowBase: 0.44, glowTip: 0.18, surf: S_SKIN,
      }));
    }
    // 10 根优雅外弯的金光花蕊丝 + 发光花粉药珠
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.15;
      const cs = Math.cos(a), sn = Math.sin(a);
      const rMid = 0.08 + (i % 2) * 0.025;
      const rTip = 0.145 + (i % 2) * 0.04;
      const zTip = 0.25 + (i % 2) * 0.05;
      parts.push(
        CURVED_TUBE(
          [[cs * 0.03, sn * 0.03, 0.09], [cs * rMid, sn * rMid, 0.19], [cs * rTip, sn * rTip, zTip]],
          [0.014, 0.009, 0.006], { segs: 5, steps: 4, colBase: 0xd9921c, colTip: 0xffe472, glowBase: 0.15, glowTip: 0.75, surf: S_BRASS }
        ),
        SP(0.026, 1, 0xfff098, 1.45, cs * rTip, sn * rTip, zTip, 1.15, 0.85, 1.25, 0, 0, a, 0, S_SKIN)
      );
    }
    return merge(parts);
  }
  return buildFossil();
}

// ---------- 5 大群系多面体地貌道具（每群系 2 套确定性精雕变体：主地标群 + 伴生微生态） ----------
export function buildDeco(kind, variant = 0) {
  const parts = [];
  if (kind === 'crystal') {
    if (variant === 0) {
      // 变体 0：电光晶簇主群（多级板岩基座 + 1根高耸六棱斜切主晶柱 + 6根黄金角放射副晶 + 发光晶核缝）
      parts.push(
        LTH([[0.82, 0], [0.76, 0.14], [0.62, 0.28], [0.36, 0.34], [0.01, 0.36]], 7, 0x2a3554, 0.04, 0, 0, 0, 0, 0.2, 0, 0.05, S_GRIP),
        SP(0.52, 1, 0x354369, 0.05, 0.24, 0.12, -0.18, 1.18, 0.48, 1.04, 0, 0.6, 0, 0.06, S_GRIP),
        SP(0.46, 1, 0x26314d, 0.04, -0.28, 0.10, 0.22, 1.12, 0.44, 1.16, 0, 1.4, 0, 0.05, S_GRIP),
        // 主六棱电光晶塔（克制自发光，由 crystalMat 呈现真半透明深润宝石与锐利玻璃反光！）
        LTH([[0.27, 0], [0.25, 0.95], [0.22, 1.62], [0.15, 2.02], [0.01, 2.38]], 6, 0xffffff, 0.34, 0.02, 0.12, -0.02, 0.08, 0.3, -0.06, 0, S_CRYSTAL),
        // 环绕主晶柱基部的导电晶棱领
        TR(0.28, 0.045, 0xffffff, 0.68, 0.02, 0.36, -0.02, Math.PI / 2, 0.12, 0, 6, S_CRYSTAL)
      );
      const spires = [
        [0.34, 0.16, 1.68, 0.17, 0.26, 0.4, -0.34, 0.38],
        [-0.36, 0.18, 1.52, 0.16, 0.22, 1.5, 0.38, 0.32],
        [0.14, -0.34, 1.36, 0.15, -0.36, 2.6, -0.18, 0.42],
        [-0.24, -0.28, 1.18, 0.14, -0.32, 3.8, 0.32, 0.36],
        [0.42, -0.16, 0.88, 0.11, -0.24, 4.9, -0.48, 0.48],
        [-0.44, -0.04, 0.82, 0.10, 0.12, 5.7, 0.50, 0.46],
      ];
      for (const [ax, az, h, r, rx, ry, rz, gl] of spires) {
        parts.push(
          LTH([[r * 1.1, 0], [r * 0.96, h * 0.52], [r * 0.72, h * 0.78], [0.01, h]], 6, 0xffffff, gl, ax, 0.08, az, rx, ry, rz, 0, S_CRYSTAL)
        );
      }
    } else {
      // 变体 1：双子电弧晶碑（层叠板岩基盘 + 双斜插棱晶石碑 + 能量晶芽）
      parts.push(
        LTH([[0.74, 0], [0.68, 0.14], [0.48, 0.28], [0.01, 0.32]], 6, 0x283352, 0.04, 0, 0, 0, 0, 0.5, 0, 0.05, S_GRIP),
        CB(0.88, 0.22, 0.64, 0.06, 0x35446b, 0.04, 0, 0.11, 0, 0, 0.35, 0.06, S_GRIP),
        LTH([[0.22, 0], [0.24, 0.78], [0.18, 1.45], [0.01, 1.92]], 6, 0xffffff, 0.42, -0.18, 0.12, 0.06, 0.12, 0.2, 0.28, 0, S_CRYSTAL),
        LTH([[0.19, 0], [0.20, 0.68], [0.14, 1.24], [0.01, 1.62]], 6, 0xffffff, 0.36, 0.22, 0.12, -0.08, -0.14, 1.1, -0.32, 0, S_CRYSTAL),
        LTH([[0.13, 0], [0.11, 0.58], [0.01, 0.96]], 6, 0xffffff, 0.54, 0.04, 0.14, 0.26, 0.38, 0.6, -0.08, 0, S_CRYSTAL),
        LTH([[0.12, 0], [0.10, 0.52], [0.01, 0.84]], 6, 0xffffff, 0.54, -0.06, 0.14, -0.26, -0.36, 1.8, 0.12, 0, S_CRYSTAL),
        SP(0.16, 1, 0xffffff, 0.95, 0, 0.42, 0, 1.15, 0.7, 1.15, 0, 0, 0, 0, S_CRYSTAL)
      );
    }
  } else if (kind === 'ice') {
    if (variant === 0) {
      // 变体 0：极地玄冰晶簇（蓬松积雪台座 + 冰川蓝岩托 + 7根风蚀冰刃尖柱）
      parts.push(
        LTH([[0.86, 0], [0.80, 0.14], [0.64, 0.28], [0.32, 0.34], [0.01, 0.36]], 8, 0xc0def2, 0.04, 0, 0, 0, 0, 0, 0, 0.05, S_SKIN),
        LTH([[0.58, 0.16], [0.52, 0.30], [0.34, 0.42], [0.01, 0.46]], 6, 0x3a82ba, 0.18, 0.04, 0, -0.04, 0, 0.4, 0, 0.04, S_CRYSTAL),
        LTH([[0.24, 0], [0.21, 0.85], [0.13, 1.56], [0.01, 2.28]], 5, 0xffffff, 0.24, 0, 0.18, 0, 0.08, 0.2, -0.10, 0, S_CRYSTAL)
      );
      const blades = [
        [0.32, 0.14, 1.72, 0.16, 0.24, 0.8, -0.38],
        [-0.30, 0.20, 1.54, 0.15, 0.30, 1.9, 0.34],
        [0.16, -0.32, 1.38, 0.14, -0.36, 3.1, -0.22],
        [-0.26, -0.22, 1.16, 0.13, -0.28, 4.3, 0.40],
        [0.44, -0.12, 0.92, 0.11, -0.16, 5.2, -0.54],
        [-0.42, -0.02, 0.86, 0.10, 0.08, 0.3, 0.52],
      ];
      for (const [ax, az, h, r, rx, ry, rz] of blades) {
        parts.push(LTH([[r * 1.12, 0], [r * 0.84, h * 0.48], [r * 0.44, h * 0.80], [0.01, h]], 5, 0xffffff, 0.22, ax, 0.12, az, rx, ry, rz, 0, S_CRYSTAL));
      }
    } else {
      // 变体 1：风蚀冰鳍霜花（流线冰川脊刃 + 六瓣霜晶玫瑰簇）
      parts.push(
        LTH([[0.76, 0], [0.68, 0.14], [0.46, 0.26], [0.01, 0.30]], 8, 0xbad9ee, 0.04, 0, 0, 0, 0, 0, 0, 0.05, S_SKIN),
        PROF([[-0.48, 0], [-0.24, 0.72], [0.18, 1.56], [0.32, 1.12], [0.46, 0.24], [0.36, 0]], 0.22, 0.05, 0xffffff, 0.26, 0, 0.14, 0, 0, 0.25, 0, S_CRYSTAL),
        PROF([[-0.34, 0], [-0.14, 0.58], [0.16, 1.14], [0.28, 0.72], [0.34, 0]], 0.18, 0.04, 0xffffff, 0.28, -0.12, 0.12, 0.22, 0.18, 1.45, -0.12, S_CRYSTAL),
        PROF([[-0.28, 0], [-0.08, 0.46], [0.14, 0.88], [0.24, 0.48], [0.28, 0]], 0.15, 0.035, 0xffffff, 0.32, 0.18, 0.10, -0.22, -0.15, -1.1, 0.14, S_CRYSTAL)
      );
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        parts.push(LTH([[0.09, 0], [0.07, 0.32], [0.01, 0.56]], 5, 0xffffff, 0.38, Math.cos(a) * 0.36, 0.16, Math.sin(a) * 0.36, Math.sin(a) * 0.58, a, -Math.cos(a) * 0.58, 0, S_CRYSTAL));
      }
    }
  } else if (kind === 'mushroom') {
    if (variant === 0) {
      // 变体 0：荧光森林巨伞菇群（苔藓腐殖土与盘绕菌丝根 + 3株S型棱纹弯茎 + 荷叶边菌裙 + 波浪渐变荧光伞盖 + 实体雕刻放射菌褶 + 伴生幼菇与羽状蕨叶！）
      parts.push(
        LTH([[0.82, 0], [0.74, 0.11], [0.56, 0.20], [0.28, 0.25], [0.01, 0.27]], 10, 0x263b1f, 0.02, 0, 0, 0, 0, 0, 0, 0.045, S_GRIP)
      );
      // 紧抓苔藓丘的盘根菌丝
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.2;
        parts.push(CURVED_TUBE(
          [[Math.cos(a) * 0.14, 0.22, Math.sin(a) * 0.14], [Math.cos(a + 0.25) * 0.46, 0.14, Math.sin(a + 0.25) * 0.46], [Math.cos(a - 0.15) * 0.78, 0.01, Math.sin(a - 0.15) * 0.78]],
          [0.055, 0.032, 0.015], { segs: 6, steps: 4, colBase: 0x4e5938, colTip: 0x2e3f24, surf: S_WOOD }
        ));
      }
      const shrooms = [
        { pts: [[0.0, 0.12, 0.0], [-0.12, 0.56, 0.08], [0.06, 1.04, -0.05], [0.12, 1.44, -0.08]], r: 0.62, h: 0.34, rx: 0.10, rz: -0.12, ph: 0.3, gills: 14 },
        { pts: [[0.28, 0.10, 0.16], [0.46, 0.44, 0.26], [0.58, 0.76, 0.32], [0.62, 0.98, 0.30]], r: 0.42, h: 0.24, rx: 0.16, rz: -0.24, ph: 1.9, gills: 12 },
        { pts: [[-0.24, 0.10, 0.14], [-0.42, 0.36, 0.22], [-0.52, 0.62, 0.26], [-0.54, 0.80, 0.22]], r: 0.35, h: 0.21, rx: -0.14, rz: 0.22, ph: 3.4, gills: 10 },
      ];
      for (const s of shrooms) {
        const tip = s.pts[s.pts.length - 1];
        const sk = s.pts[s.pts.length - 2];
        parts.push(
          CURVED_TUBE(s.pts, [s.r * 0.28, s.r * 0.19, s.r * 0.15, s.r * 0.17], {
            segs: 8, steps: 6, flutes: 6, fluteAmp: 0.10, colBase: 0x5c523c, colTip: 0xb6cfb0, glowBase: 0.02, glowTip: 0.14, surf: S_WOOD,
          }),
          VEIL_SKIRT({ x: sk[0], y: sk[1] + 0.04, z: sk[2], rx: s.rx * 0.6, rz: s.rz * 0.6, rTop: s.r * 0.16, rBot: s.r * 0.34, h: s.r * 0.26, col: 0xd0ecd6, glow: 0.22 }),
          RADIAL_GILLS({
            x: tip[0], y: tip[1], z: tip[2], rx: s.rx, rz: s.rz,
            rIn: s.r * 0.15, rOut: s.r * 0.96, hArch: s.h * 0.42, count: s.gills, waveN: 5, phase: s.ph,
            colIn: 0xd6fff0, colOut: 0x4ed49c, glowIn: 1.10, glowOut: 0.36, surf: S_CRYSTAL,
          }),
          ORGANIC_CAP({
            x: tip[0], y: tip[1], z: tip[2], rx: s.rx, rz: s.rz,
            r: s.r, h: s.h, segs: 16, waveN: 5, waveAmp: 0.16, waveY: 0.095, umbo: 0.18, phase: s.ph,
            colCrown: 0x0d3c34, colMid: 0x1c8b68, colRim: 0x7ef2ba, colSpot: 0xd4ffe6,
            glowCrown: 0.04, glowRim: 0.44, surf: S_SKIN,
          })
        );
      }
      // 3 株共生小幼菇 + 3 片环绕舒展羽状蕨叶（完整森林微生态！）
      const pins = [[-0.14, -0.36, 0.38, 0.16, 0.2, 0.18], [0.24, -0.32, 0.30, 0.13, -0.22, -0.15], [0.06, 0.40, 0.26, 0.11, 0.18, -0.12]];
      for (const [px, pz, ph, pr, prx, prz] of pins) {
        parts.push(
          CURVED_TUBE([[px * 0.7, 0.08, pz * 0.7], [px, ph * 0.55, pz], [px * 1.15, ph, pz * 1.15]], [pr * 0.28, pr * 0.18], {
            segs: 6, steps: 4, colBase: 0x625a44, colTip: 0xb6d2b4, surf: S_WOOD,
          }),
          ORGANIC_CAP({ x: px * 1.15, y: ph, z: pz * 1.15, rx: prx, rz: prz, r: pr, h: pr * 0.65, segs: 10, waveN: 4, colCrown: 0x1a5c4a, colMid: 0x36ba86, colRim: 0x9cf7c8, glowRim: 0.45, surf: S_SKIN })
        );
      }
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.65;
        parts.push(FERN_FROND({
          x: Math.cos(a) * 0.34, y: 0.10, z: Math.sin(a) * 0.34, yaw: a, tilt: 0.28,
          len: 0.72, maxW: 0.19, arch: 0.24, pairs: 5, colBase: 0x1a4220, colMid: 0x2f6e30, colTip: 0x72cc52, glowTip: 0.18,
        }));
      }
    } else {
      // 变体 1：沼泽褶皱鸡油杯菇与羽状蕨丛（3株纵向楞纹波浪杯口鸡油菌 + 5片真羽状多小叶拱垂蕨叶 + 2枚卷曲蕨芽！）
      parts.push(
        LTH([[0.74, 0], [0.66, 0.12], [0.46, 0.22], [0.01, 0.26]], 10, 0x273c1f, 0.02, 0, 0, 0, 0, 0, 0, 0.045, S_GRIP)
      );
      const cups = [
        { x: 0.0, z: 0.0, h: 0.92, r: 0.48, rx: 0.07, rz: -0.05, ph: 0.4 },
        { x: 0.36, z: 0.22, h: 0.64, r: 0.33, rx: 0.20, rz: -0.22, ph: 2.1 },
        { x: -0.34, z: -0.18, h: 0.56, r: 0.29, rx: -0.18, rz: 0.24, ph: 4.0 },
      ];
      for (const c of cups) {
        parts.push(
          GOBLET_MUSHROOM({
            x: c.x, y: 0.10, z: c.z, rx: c.rx, rz: c.rz, h: c.h, rBase: c.r * 0.28, rTop: c.r, segs: 16, waveN: 6, phase: c.ph,
            colBase: 0x5c4420, colExt: 0xd49628, colRim: 0xffdf68, colInner: 0xfff2a8, glowRim: 0.32, glowInner: 0.95,
          }),
          // 杯心吐出的 3 根发光孢子触须
          ...[0, 1, 2].map((k) => {
            const a = (k / 3) * Math.PI * 2 + c.ph;
            return CURVED_TUBE(
              [[c.x, 0.10 + c.h * 0.62, c.z], [c.x + Math.cos(a) * c.r * 0.22, 0.10 + c.h * 0.92, c.z + Math.sin(a) * c.r * 0.22], [c.x + Math.cos(a) * c.r * 0.34, 0.10 + c.h * 1.12, c.z + Math.sin(a) * c.r * 0.34]],
              [0.018, 0.008], { segs: 5, steps: 3, colBase: 0xffd24a, colTip: 0xfff5b8, glowBase: 0.5, glowTip: 1.35, surf: S_SKIN }
            );
          })
        );
      }
      // 5 片真实羽状多小叶拱垂洞穴蕨叶（零硬纸板！）
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.35;
        parts.push(FERN_FROND({
          x: Math.cos(a) * 0.26, y: 0.12, z: Math.sin(a) * 0.26, yaw: a, tilt: 0.34 + (i % 2) * 0.12,
          len: 0.96 - (i % 2) * 0.14, maxW: 0.24, arch: 0.34, pairs: 6,
          colBase: 0x1a4620, colMid: 0x327832, colTip: 0x7ee058, glowTip: 0.24,
        }));
      }
      // 2 根嫩绿卷曲新生蕨芽（Fiddlehead）
      for (const s of [-1, 1]) {
        parts.push(CURVED_TUBE(
          [[s * 0.18, 0.12, -s * 0.24], [s * 0.28, 0.44, -s * 0.30], [s * 0.36, 0.56, -s * 0.28], [s * 0.30, 0.50, -s * 0.24]],
          [0.032, 0.024, 0.018, 0.014], { segs: 6, steps: 6, colBase: 0x2d6428, colTip: 0x9cf068, glowBase: 0.04, glowTip: 0.35, surf: S_SKIN, capTop: true }
        ));
      }
    }
  } else if (kind === 'magma') {
    if (variant === 0) {
      // 变体 0：六棱玄武熔岩柱阵（巨人之路式阶梯六棱柱 + 中央炽热裂口熔浆池 + 发光岩浆缝）
      parts.push(
        LTH([[0.86, 0], [0.80, 0.18], [0.62, 0.30], [0.01, 0.34]], 7, 0x261617, 0, 0, 0, 0, 0, 0, 0, 0.05, S_GRIP),
        // 中央炽热熔浆核池
        SP(0.42, 2, 0xffffff, 2.2, 0, 0.38, 0, 1.15, 0.48, 1.10, 0, 0, 0, 0.04, S_CRYSTAL)
      );
      const cols = [
        [-0.36, 0.22, 1.38, 0.24, 0.14, 0.2, 0.18],
        [0.36, -0.20, 1.18, 0.22, -0.16, 0.8, -0.20],
        [0.24, 0.34, 0.94, 0.20, 0.20, 1.4, -0.14],
        [-0.28, -0.34, 0.86, 0.19, -0.18, 2.2, 0.16],
        [0.48, 0.10, 0.62, 0.17, 0.08, 2.9, -0.24],
        [-0.48, -0.06, 0.58, 0.16, -0.06, 3.6, 0.22],
      ];
      for (const [cx, cz, h, r, rx, ry, rz] of cols) {
        parts.push(
          LTH([[r * 1.15, 0], [r, h * 0.84], [r * 0.82, h * 0.96], [0.01, h]], 6, 0x2e1a1a, 0, cx, 0.08, cz, rx, ry, rz, 0.02, S_GRIP),
          // 柱身底部受热发红的余烬环
          TR(r * 0.92, 0.036, 0xffffff, 1.85, cx, 0.24, cz, Math.PI / 2, 0, 0, 6, S_CRYSTAL)
        );
      }
    } else {
      // 变体 1：火山灰烬烟囱簇（焦黑锯齿火山尖塔 + 炽热熔岩喉道 + 裂隙余烬）
      parts.push(
        LTH([[0.76, 0], [0.68, 0.22], [0.48, 0.68], [0.34, 1.18], [0.22, 1.42], [0.14, 1.34], [0.16, 0.95]], 7, 0x2a1818, 0, 0, 0, 0, 0.06, 0.2, -0.05, 0.04, S_GRIP),
        SP(0.20, 1, 0xffffff, 2.35, 0, 1.32, 0, 1.0, 0.55, 1.0, 0, 0, 0, 0, S_CRYSTAL),
        LTH([[0.36, 0], [0.28, 0.42], [0.16, 0.86], [0.01, 1.08]], 6, 0x331d1c, 0, 0.36, 0.04, 0.22, 0.18, 0.5, -0.26, 0.03, S_GRIP),
        LTH([[0.32, 0], [0.24, 0.36], [0.12, 0.72], [0.01, 0.92]], 6, 0x331d1c, 0, -0.34, 0.04, -0.20, -0.20, 1.4, 0.28, 0.03, S_GRIP),
        SEG(-0.24, 0.26, 0.28, -0.14, 0.96, 0.16, 0.11, 0xffffff, 1.95, 0.05, 6, S_CRYSTAL),
        SEG(0.26, 0.24, -0.22, 0.16, 0.86, -0.12, 0.10, 0xffffff, 1.85, 0.05, 6, S_CRYSTAL)
      );
    }
  } else {
    // 盐坑（salt）
    if (variant === 0) {
      // 变体 0：玫瑰盐晶方解簇（沉积红陶阶梯基座 + 7座错落六棱/立方形岩盐晶塔 + 玫瑰盐霜领）
      parts.push(
        LTH([[0.86, 0], [0.80, 0.14], [0.68, 0.24], [0.48, 0.30], [0.01, 0.34]], 8, 0x733228, 0, 0, 0, 0, 0, 0.2, 0, 0.05, S_GRIP),
        LTH([[0.66, 0.12], [0.58, 0.22], [0.42, 0.28]], 8, 0xa85848, 0.05, 0.12, 0, -0.10, 0, 0.7, 0, 0.04, S_GRIP),
        TR(0.46, 0.055, 0xffffff, 0.42, 0, 0.26, 0, Math.PI / 2, 0, 0, 8, S_CRYSTAL)
      );
      const salts = [
        [0.0, 0.0, 1.54, 0.28, 0.05, 0.3, -0.07, 6],
        [0.34, 0.18, 1.24, 0.22, 0.18, 0.9, -0.24, 4],
        [-0.32, 0.22, 1.08, 0.21, 0.20, 1.6, 0.26, 4],
        [0.18, -0.34, 0.96, 0.19, -0.24, 2.3, -0.16, 6],
        [-0.28, -0.26, 0.86, 0.18, -0.22, 3.1, 0.24, 4],
        [0.44, -0.14, 0.70, 0.15, -0.16, 3.8, -0.34, 6],
        [-0.42, 0.02, 0.62, 0.14, 0.08, 4.6, 0.36, 4],
      ];
      for (const [sx, sz, h, r, rx, ry, rz, seg] of salts) {
        parts.push(
          LTH([[r * 1.10, 0], [r, h * 0.56], [r * 0.90, h * 0.78], [r * 0.66, h * 0.92], [0.01, h]], seg, 0xffffff, 0.20, sx, 0.12, sz, rx, ry, rz, 0, S_CRYSTAL)
        );
      }
    } else {
      // 变体 1：沉积盐笋石柱群（红陶与盐霜层叠石笋 + 顶冠通透盐晶簇）
      parts.push(
        LTH([[0.74, 0], [0.68, 0.14], [0.48, 0.24], [0.01, 0.28]], 7, 0x6e2f26, 0, 0, 0, 0, 0, 0, 0, 0.04, S_GRIP),
        LTH([[0.36, 0], [0.32, 0.38], [0.35, 0.44], [0.26, 0.84], [0.29, 0.90], [0.18, 1.32], [0.01, 1.62]], 7, 0x994a3c, 0.04, 0, 0.08, 0, 0.04, 0.2, -0.04, 0.02, S_GRIP),
        TR(0.32, 0.042, 0xffffff, 0.22, 0, 0.44, 0, Math.PI / 2, 0, 0, 7, S_CRYSTAL),
        TR(0.26, 0.038, 0xffffff, 0.24, 0, 0.90, 0, Math.PI / 2, 0, 0, 7, S_CRYSTAL),
        LTH([[0.16, 0], [0.14, 0.34], [0.01, 0.54]], 6, 0xffffff, 0.28, 0.02, 1.32, 0, 0.12, 0.4, -0.1, 0, S_CRYSTAL),
        LTH([[0.24, 0], [0.20, 0.46], [0.14, 0.82], [0.01, 1.06]], 7, 0x8e4235, 0.04, 0.36, 0.06, 0.18, 0.12, 1.1, -0.16, 0.02, S_GRIP),
        LTH([[0.12, 0], [0.10, 0.26], [0.01, 0.42]], 6, 0xffffff, 0.28, 0.38, 0.82, 0.20, 0.22, 0.6, -0.25, 0, S_CRYSTAL),
        LTH([[0.20, 0], [0.16, 0.40], [0.01, 0.76]], 7, 0x8a3f33, 0.04, -0.32, 0.06, -0.22, -0.10, 2.4, 0.18, 0.02, S_GRIP)
      );
    }
  }
  return merge(parts);
}

export function buildCeilDeco(kind, variant = 0) {
  const parts = [];
  if (kind === 'mushroom') {
    if (variant === 0) {
      // 变体 0：菌沼悬垂荧光灯笼藤（盘结苔藓吊座 + 3股 S型盘绕藤蔓与小卷叶 + 3只棱瓣半透明发光花灯笼！）
      parts.push(
        LTH([[0.58, 0], [0.50, -0.11], [0.30, -0.20], [0.01, -0.24]], 10, 0x263f20, 0.02, 0, 0, 0, 0, 0, 0, 0.04, S_GRIP)
      );
      const vines = [
        { pts: [[0, -0.06, 0], [0.16, -0.68, 0.10], [-0.12, -1.42, -0.06], [0.04, -2.08, 0.04]], r: 0.21, h: 0.38 },
        { pts: [[0.26, -0.06, 0.16], [0.42, -0.58, 0.28], [0.24, -1.12, 0.14], [0.34, -1.52, 0.22]], r: 0.16, h: 0.30 },
        { pts: [[-0.24, -0.06, -0.14], [-0.38, -0.48, -0.24], [-0.22, -0.92, -0.10], [-0.30, -1.26, -0.18]], r: 0.15, h: 0.28 },
      ];
      for (let vi = 0; vi < vines.length; vi++) {
        const v = vines[vi];
        const tip = v.pts[v.pts.length - 1];
        const mid = v.pts[1];
        parts.push(
          CURVED_TUBE(v.pts, [0.056, 0.036, 0.026, 0.020], {
            segs: 6, steps: 8, flutes: 4, fluteAmp: 0.12, colBase: 0x314f2a, colTip: 0x629656, glowBase: 0.02, glowTip: 0.14, surf: S_WOOD,
          }),
          // 藤蔓中段伸展出的两片细长小藤叶
          CURVED_PETAL({
            x: mid[0], y: mid[1], z: mid[2], rx: 1.9, ry: vi * 2.1, rz: 0.4,
            len: 0.32, maxW: 0.085, arch: 0.06, curl: -0.08, lSegs: 4, wSegs: 2,
            colBase: 0x264c24, colMid: 0x42803c, colTip: 0x76c45c, glowTip: 0.14, surf: S_SKIN,
          }),
          CURVED_PETAL({
            x: v.pts[2][0], y: v.pts[2][1], z: v.pts[2][2], rx: 2.0, ry: vi * 2.1 + 2.6, rz: -0.4,
            len: 0.26, maxW: 0.072, arch: 0.05, curl: -0.06, lSegs: 4, wSegs: 2,
            colBase: 0x264c24, colMid: 0x42803c, colTip: 0x76c45c, glowTip: 0.14, surf: S_SKIN,
          }),
          ...LANTERN_POD({ x: tip[0], y: tip[1], z: tip[2], r: v.r, h: v.h, colPod: 0x4be6a0, colCore: 0xe2ff94, glowPod: 0.48, glowCore: 1.35 })
        );
      }
      // 吊座外缘 3 片倒垂小蕨叶装饰
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5;
        parts.push(CURVED_PETAL({
          x: Math.cos(a) * 0.32, y: -0.10, z: Math.sin(a) * 0.32,
          rx: Math.PI - 0.55, ry: -a + Math.PI / 2, rz: 0,
          len: 0.46, maxW: 0.11, arch: 0.08, curl: 0.06, lSegs: 5, wSegs: 2,
          colBase: 0x1e3c1b, colMid: 0x35692e, colTip: 0x62a84c, surf: S_SKIN,
        }));
      }
    } else {
      // 变体 1：倒挂森林荧光菌铃吊灯（盘根木质吊座 + 3股弯曲枝干 + 波浪翻边倒挂半透明荧光菌铃 + 垂丝花蕊！）
      parts.push(
        LTH([[0.60, 0], [0.52, -0.14], [0.28, -0.28], [0.01, -0.34]], 10, 0x2a4224, 0.02, 0, 0, 0, 0, 0, 0, 0.04, S_GRIP)
      );
      const bells = [
        { pts: [[0, -0.10, 0], [0.10, -0.64, -0.08], [-0.04, -1.24, 0.04]], r: 0.36, h: 0.34, ph: 0.5 },
        { pts: [[-0.24, -0.10, 0.16], [-0.36, -0.48, 0.24], [-0.28, -0.88, 0.20]], r: 0.24, h: 0.24, ph: 2.2 },
        { pts: [[0.24, -0.10, -0.16], [0.34, -0.42, -0.22], [0.26, -0.76, -0.16]], r: 0.21, h: 0.21, ph: 4.1 },
      ];
      for (const b of bells) {
        const tip = b.pts[b.pts.length - 1];
        parts.push(
          CURVED_TUBE(b.pts, [0.065, 0.040, 0.030], {
            segs: 6, steps: 6, flutes: 5, colBase: 0x38522e, colTip: 0x6c9c5e, surf: S_WOOD,
          }),
          // 倒挂波浪荷叶边半透明菌铃罩 + 内置发光菌褶与垂丝
          ORGANIC_CAP({
            x: tip[0], y: tip[1] - b.h * 0.72, z: tip[2],
            r: b.r, h: b.h, segs: 16, waveN: 6, waveAmp: 0.14, waveY: 0.08, umbo: 0.22, phase: b.ph,
            colCrown: 0x22684c, colMid: 0x48d492, colRim: 0xa6ffd0, colSpot: 0xe6ffba,
            glowCrown: 0.20, glowRim: 0.58, surf: S_CRYSTAL,
          }),
          RADIAL_GILLS({
            x: tip[0], y: tip[1] - b.h * 0.72, z: tip[2],
            rIn: b.r * 0.14, rOut: b.r * 0.90, hArch: b.h * 0.45, count: 10, waveN: 6, phase: b.ph,
            colIn: 0xf0ffa8, colOut: 0x76f0a8, glowIn: 1.30, glowOut: 0.45, surf: S_SKIN,
          }),
          SP(b.r * 0.24, 1, 0xf2ff98, 1.45, tip[0], tip[1] - b.h * 0.85, tip[2], 0.9, 1.25, 0.9, 0, 0, 0, 0, S_SKIN)
        );
      }
    }
    return merge(parts);
  }
  if (kind === 'magma') {
    // 熔火悬岩钟乳（焦黑岩盘 + 多叉熔岩钟乳 + 滴落炽热岩浆泪滴）
    const scale = variant === 0 ? 1.0 : 0.84;
    parts.push(
      LTH([[0.64 * scale, 0], [0.56 * scale, -0.16], [0.36 * scale, -0.28], [0.01, -0.32]], 7, 0x2d1919, 0, 0, 0, 0, 0, 0, 0, 0.04, S_GRIP),
      LTH([[0.01, -2.18 * scale], [0.15, -1.35 * scale], [0.26, -0.52 * scale], [0.36, 0]], 6, 0x361e1d, 0, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP),
      LTH([[0.01, -1.48 * scale], [0.12, -0.82 * scale], [0.22, 0]], 6, 0x361e1d, 0, 0.36, 0, 0.20, 0.12, 0.5, 0.08, 0.02, S_GRIP),
      LTH([[0.01, -1.24 * scale], [0.10, -0.66 * scale], [0.19, 0]], 6, 0x361e1d, 0, -0.30, 0, -0.22, -0.10, 1.4, -0.12, 0.02, S_GRIP),
      LTH([[0.01, -0.28], [0.11, -0.14], [0.13, 0.02], [0.04, 0.16]], 7, 0xffffff, 2.35, 0, -2.12 * scale, 0, 0, 0, 0, 0, S_CRYSTAL),
      LTH([[0.01, -0.20], [0.08, -0.09], [0.09, 0.02], [0.03, 0.12]], 7, 0xffffff, 2.15, 0.40, -1.44 * scale, 0.22, 0, 0, 0, 0, S_CRYSTAL),
      TR(0.24, 0.038, 0xffffff, 1.75, 0, -0.62 * scale, 0, Math.PI / 2, 0, 0, 6, S_CRYSTAL)
    );
    return merge(parts);
  }
  // 晶簇洞穴 / 冰封岩层 / 盐坑：变体 0 为五叉长锥钟乳幕；变体 1 为截然不同的放射晶灯/冰川弧翼/层叠钟形盐笋！
  const glow = kind === 'crystal' ? 0.30 : kind === 'ice' ? 0.22 : 0.16;
  const seg = kind === 'ice' ? 5 : 6;
  const surf = S_CRYSTAL;
  const baseCol = kind === 'crystal' ? 0x2c3858 : kind === 'ice' ? 0x76b0d8 : 0x7a362b;
  const baseGlow = kind === 'ice' ? 0.12 : 0.04;
  parts.push(LTH([[0.66, 0], [0.58, -0.14], [0.38, -0.26], [0.01, -0.30]], 7, baseCol, baseGlow, 0, 0, 0, 0, 0.3, 0, 0.04, S_GRIP));
  if (variant === 1) {
    if (kind === 'crystal') {
      // 晶簇洞穴变体 B：倒挂放射电光水晶枝形吊灯（6根外张半透明斜晶 + 发光晶核球）
      parts.push(SP(0.24, 1, 0xffffff, 0.85, 0, -0.44, 0, 1.15, 0.85, 1.15, 0, 0, 0, 0, S_CRYSTAL));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const cs = Math.cos(a), sn = Math.sin(a);
        const len = i % 2 === 0 ? 1.52 : 1.08;
        parts.push(LTH([[0.01, -len], [0.12, -len * 0.52], [0.16, -0.08]], 6, 0xffffff, 0.36, cs * 0.22, -0.18, sn * 0.22, -sn * 0.42, a, cs * 0.42, 0, S_CRYSTAL));
      }
    } else if (kind === 'ice') {
      // 冰封岩层变体 B：双交叉弧形半透明冰川冰幔（流线锯齿冰翼垂幕）
      parts.push(
        PROF([[-0.62, 0], [-0.46, -0.82], [-0.14, -1.68], [0.12, -1.24], [0.42, -1.48], [0.60, -0.58], [0.52, 0]], 0.16, 0.04, 0xffffff, 0.24, 0, -0.06, 0, 0, 0.2, 0, S_CRYSTAL),
        PROF([[-0.48, 0], [-0.28, -0.96], [0.08, -1.42], [0.36, -0.78], [0.46, 0]], 0.14, 0.035, 0xffffff, 0.28, 0, -0.06, 0, 0, 1.75, 0, S_CRYSTAL)
      );
    } else {
      // 盐坑变体 B：层叠钟形方解石盐霜悬笋（带 3 道白色盐霜沉积裙环）
      parts.push(
        LTH([[0.48, -0.04], [0.42, -0.38], [0.46, -0.46], [0.32, -0.92], [0.35, -1.00], [0.18, -1.52], [0.01, -1.88]], 8, 0x994b3c, 0.05, 0, 0, 0, 0, 0, 0, 0.02, S_GRIP),
        TR(0.44, 0.052, 0xffffff, 0.22, 0, -0.46, 0, Math.PI / 2, 0, 0, 8, S_CRYSTAL),
        TR(0.33, 0.046, 0xffffff, 0.24, 0, -1.00, 0, Math.PI / 2, 0, 0, 8, S_CRYSTAL),
        LTH([[0.01, -0.52], [0.10, -0.22], [0.14, 0]], 6, 0xffffff, 0.28, 0, -1.42, 0, 0, 0, 0, 0, S_CRYSTAL)
      );
    }
    return merge(parts);
  }
  parts.push(
    LTH([[0.01, -2.28], [0.14, -1.42], [0.25, -0.62], [0.34, -0.05]], seg, 0xffffff, glow * 0.78, 0, 0, 0, 0, 0.2, 0, 0, surf),
    LTH([[0.01, -1.58], [0.11, -0.92], [0.21, -0.06]], seg, 0xffffff, glow, 0.34, 0, 0.20, 0.14, 0.5, 0.08, 0, surf),
    LTH([[0.01, -1.34], [0.10, -0.76], [0.18, -0.06]], seg, 0xffffff, glow, -0.32, 0, -0.18, -0.12, 0.2, -0.14, 0, surf),
    LTH([[0.01, -1.04], [0.08, -0.56], [0.14, -0.06]], seg, 0xffffff, glow * 1.15, -0.22, 0, 0.30, 0.16, 1.1, 0.12, 0, surf),
    LTH([[0.01, -0.92], [0.07, -0.48], [0.13, -0.06]], seg, 0xffffff, glow * 1.15, 0.24, 0, -0.28, -0.16, 2.2, -0.10, 0, surf)
  );
  if (kind === 'crystal' || kind === 'ice') {
    parts.push(SP(0.08, 1, 0xffffff, 0.92, 0, -2.22, 0, 0.85, 1.6, 0.85, 0, 0, 0, 0, S_CRYSTAL));
  }
  return merge(parts);
}

// ---------- 5 大群系高精交互环境灾害（可射击引爆） ----------
export function buildHazard(kind) {
  if (kind === 'lava') {
    // 熔岩喷口：锯齿玄武火山口 + 6条放射岩浆裂隙 + 沸腾熔浆池 + 浮岩焦渣 + 喷口热浪冠
    const parts = [
      LTH([[1.08, 0], [0.96, 0.22], [0.76, 0.52], [0.58, 0.76], [0.46, 0.80], [0.36, 0.62]], 10, 0x2d1b1b, 0, 0, 0, 0, 0, 0, 0, 0.04, S_GRIP),
      LTH([[0.42, 0.58], [0.46, 0.72], [0.34, 0.80], [0.01, 0.84]], 10, 0xff6214, 2.35, 0, 0, 0, 0, 0, 0, 0, S_CRYSTAL),
      SP(0.28, 2, 0xffdc52, 2.7, 0, 0.78, 0, 1.24, 0.42, 1.24, 0, 0, 0, 0.02, S_CRYSTAL),
      TR(0.49, 0.046, 0xff8224, 2.0, 0, 0.76, 0, Math.PI / 2, 0, 0, 10, S_CRYSTAL),
    ];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const cs = Math.cos(a), sn = Math.sin(a);
      // 火山口锯齿护岩瓣
      parts.push(
        LTH([[0.22, 0], [0.17, 0.44], [0.08, 0.78], [0.01, 0.96]], 5, 0x3b2322, 0, cs * 0.58, 0.06, sn * 0.58, sn * 0.22, a, -cs * 0.22, 0.02, S_GRIP),
        // 顺坡流淌的发光熔岩裂隙脉
        SEG(cs * 0.46, 0.72, sn * 0.46, cs * 0.96, 0.14, sn * 0.96, 0.085, 0xff6e18, 2.15, 0.045, 5, S_CRYSTAL)
      );
    }
    return merge(parts);
  }
  if (kind === 'cryo') {
    // 寒霜冰芽：六棱冰岩底座 + 内部实心发光冰核 + 半透明折射冰晶球与6片冰晶护爪
    const parts = [
      LTH([[0.86, 0], [0.76, 0.18], [0.60, 0.34], [0.46, 0.40]], 8, 0x325878, 0.05, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP),
      TR(0.54, 0.065, 0xc2e6fa, 0.12, 0, 0.34, 0, Math.PI / 2, 0, 0, 8, S_SKIN),
      // 内部实心发光寒霜核（透过半透明冰球清晰可见！）
      SP(0.26, 1, 0x98f2ff, 1.35, 0, 0.74, 0, 1.0, 1.15, 1.0, 0, 0, 0, 0, S_SKIN),
      // 外层真半透明高反光冰晶外壳与寒霜环
      SP(0.50, 2, 0x3ec8ff, 0.42, 0, 0.72, 0, 1.04, 1.18, 1.04, 0, 0, 0, 0.035, S_CRYSTAL),
      TR(0.56, 0.038, 0x72e6ff, 0.72, 0, 0.74, 0, Math.PI / 2, 0.22, 0, 12, S_CRYSTAL),
    ];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const cs = Math.cos(a), sn = Math.sin(a);
      parts.push(
        LTH([[0.15, 0], [0.12, 0.46], [0.06, 0.84], [0.01, 1.08]], 5, 0x56d4ff, 0.38, cs * 0.44, 0.24, sn * 0.44, sn * 0.42, a, -cs * 0.42, 0, S_CRYSTAL)
      );
    }
    return merge(parts);
  }
  if (kind === 'spore') {
    // 毒雾孢囊：盘根错节扭曲肉根 + 6片3D曲卷肋纹花萼护爪 + 真半透明湿润绿毒膜囊（透视内部3枚脉动深绿毒孢核！） + 火山口毒泡与触须
    const parts = [
      // 粗壮纵肋苔藓肉茎基座
      CURVED_TUBE([[0, 0, 0], [0.02, 0.24, -0.02], [0, 0.50, 0]], [0.54, 0.30, 0.34], {
        segs: 10, steps: 5, flutes: 6, fluteAmp: 0.14, colBase: 0x26381e, colTip: 0x42642a, surf: S_WOOD,
      }),
      // 内部实心脉动毒核团（透过半透明绿毒囊清晰可见！）
      SP(0.28, 2, 0x9ef532, 1.25, 0, 0.84, 0, 1.0, 0.92, 1.0, 0, 0, 0, 0.03, S_SKIN),
      SP(0.16, 1, 0x3b6618, 0.35, 0.16, 0.72, 0.12, 1.1, 0.85, 1.0, 0, 0, 0, 0.02, S_SKIN),
      SP(0.15, 1, 0xdcff60, 1.55, -0.14, 0.92, -0.10, 0.95, 1.1, 0.95, 0, 0, 0, 0.02, S_SKIN),
      // 外层 8 棱纵肋半透明湿润毒膜囊（S_CRYSTAL 真半透明折射 + 粘液镜面反光！）
      SP(0.54, 2, 0x4eb81c, 0.34, 0, 0.84, 0, 1.14, 0.98, 1.14, 0, 0, 0, 0.042, S_CRYSTAL),
      // 顶部破裂喷毒火山口唇环 + 发光毒雾喉口
      TR(0.22, 0.062, 0x3f6420, 0.12, 0, 1.32, 0, Math.PI / 2, 0, 0, 12, S_SKIN),
      SP(0.18, 1, 0xd8ff58, 1.55, 0, 1.30, 0, 1.0, 0.52, 1.0, 0, 0, 0, 0, S_SKIN),
    ];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const cs = Math.cos(a), sn = Math.sin(a);
      // 6 条盘曲抓地粗根 + 6 片3D双曲肋纹抱裹花萼爪 + 表面喷孔毒泡 + 顶部摇曳感觉触须
      parts.push(
        CURVED_TUBE(
          [[cs * 0.24, 0.28, sn * 0.24], [cs * 0.52, 0.16, sn * 0.52], [cs * 0.82, 0.02, sn * 0.82]],
          [0.12, 0.085, 0.042], { segs: 6, steps: 4, flutes: 4, colBase: 0x3c5828, colTip: 0x223218, surf: S_WOOD, capTop: true }
        ),
        CURVED_PETAL({
          x: cs * 0.30, y: 0.42, z: sn * 0.30,
          rx: 0.28, ry: -a + Math.PI / 2, rz: 0,
          len: 0.68, maxW: 0.17, arch: -0.14, curl: 0.14, cup: 0.055, midrib: 0.022,
          lSegs: 5, wSegs: 4, colBase: 0x28401e, colMid: 0x456e2c, colTip: 0x76b83e, glowBase: 0.02, glowTip: 0.18, surf: S_SKIN,
        }),
        // 孢囊侧面隆起的半透明荧光毒泡 + 内芯
        SP(0.11 + (i % 2) * 0.03, 1, 0xc2ff44, 1.25, cs * 0.48, 0.82 + (i % 2) * 0.20, sn * 0.48, 1.0, 0.88, 1.0, 0, 0, 0, 0, S_SKIN),
        CURVED_TUBE(
          [[cs * 0.18, 1.32, sn * 0.18], [cs * 0.28, 1.54, sn * 0.28], [cs * 0.38, 1.62, sn * 0.38]],
          [0.022, 0.012, 0.006], { segs: 5, steps: 3, colBase: 0x4b7426, colTip: 0xd4ff58, glowBase: 0.1, glowTip: 1.0, surf: S_SKIN }
        )
      );
    }
    return merge(parts);
  }
  if (kind === 'shock') {
    // 电弧晶柱：裂纹板岩基座 + 内部实心电核 + 真半透明主棱镜电晶塔 + 3根浮空半透明导电晶翼 + 高压电弧环
    const parts = [
      LTH([[0.76, 0], [0.68, 0.18], [0.50, 0.32], [0.01, 0.36]], 7, 0x263654, 0.06, 0, 0, 0, 0, 0, 0, 0.05, S_GRIP),
      // 内部导电芯轴（透过半透明蓝色棱晶柱可见）
      LTH([[0.10, 0.22], [0.08, 1.15], [0.02, 1.65]], 6, 0x8ef8ff, 1.55, 0, 0.12, 0, 0, 0, 0, 0, S_SKIN),
      LTH([[0.32, 0], [0.28, 0.72], [0.22, 1.42], [0.14, 1.78], [0.01, 2.08]], 6, 0x1ca8ff, 0.48, 0, 0.12, 0, 0, 0, 0, 0, S_CRYSTAL),
      TR(0.48, 0.036, 0x6cecff, 1.35, 0, 0.92, 0, Math.PI / 2 + 0.32, 0.24, 0, 14, S_CRYSTAL),
      TR(0.42, 0.032, 0x9ef6ff, 1.35, 0, 1.24, 0, Math.PI / 2 - 0.36, -0.28, 0, 14, S_CRYSTAL),
      SP(0.14, 1, 0xb8f8ff, 1.65, 0, 2.04, 0, 0.8, 1.4, 0.8, 0, 0, 0, 0, S_SKIN),
    ];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      const cs = Math.cos(a), sn = Math.sin(a);
      parts.push(
        // 底座板岩护角 + 倾斜半透明导电副晶翼
        LTH([[0.18, 0], [0.14, 0.32], [0.01, 0.56]], 6, 0x32466d, 0.08, cs * 0.52, 0.06, sn * 0.52, sn * 0.34, a, -cs * 0.34, 0, S_GRIP),
        LTH([[0.09, 0], [0.11, 0.46], [0.08, 0.86], [0.01, 1.14]], 6, 0x3ec8ff, 0.58, cs * 0.46, 0.52, sn * 0.46, sn * 0.18, a, -cs * 0.18, 0, S_CRYSTAL),
        SP(0.075, 1, 0xbcf8ff, 1.55, cs * 0.44, 0.98, sn * 0.44, 1, 1, 1, 0, 0, 0, 0, S_SKIN)
      );
    }
    return merge(parts);
  }
  // 炽热盐棘（salt）：阶梯红陶裂丘 + 发光熔盐晶核环 + 7根真半透明玫瑰琥珀盐晶尖刺
  const parts = [
    LTH([[0.86, 0], [0.78, 0.16], [0.60, 0.30], [0.01, 0.38]], 8, 0x6b2d24, 0, 0, 0, 0, 0, 0, 0, 0.05, S_GRIP),
    TR(0.52, 0.052, 0xf27848, 0.58, 0, 0.28, 0, Math.PI / 2, 0, 0, 10, S_CRYSTAL),
    LTH([[0.32, 0], [0.28, 0.44], [0.24, 0.88], [0.14, 1.32], [0.01, 1.68]], 6, 0xf29668, 0.42, 0, 0.12, 0, 0.04, 0.2, -0.04, 0, S_CRYSTAL),
    SP(0.11, 1, 0xff6e24, 1.45, 0, 1.60, 0, 0.78, 1.5, 0.78, 0, 0, 0, 0, S_SKIN),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.2;
    const cs = Math.cos(a), sn = Math.sin(a);
    const h = i % 2 === 0 ? 1.22 : 0.88;
    const r = i % 2 === 0 ? 0.18 : 0.14;
    parts.push(
      LTH([[r * 1.12, 0], [r * 0.96, h * 0.42], [r * 0.72, h * 0.74], [0.01, h]], 6, i % 2 === 0 ? 0xe87648 : 0xf2b098, 0.38, cs * 0.38, 0.10, sn * 0.38, sn * 0.48, a, -cs * 0.48, 0, S_CRYSTAL),
      LTH([[0.16, 0], [0.12, 0.24], [0.01, 0.40]], 6, 0x8a3d30, 0, cs * 0.62, 0.04, sn * 0.62, sn * 0.35, a, -cs * 0.35, 0, S_GRIP)
    );
  }
  return merge(parts);
}

// ---------- 五大群系活体生态地表植被层（10 款独立植物/真菌微生态：蕨丛、架菌、电须草、晶扇地衣、余烬珊瑚菌、灰蕨、红盐龙舌兰、岩壁冰铃花、苔原霜苔） ----------
export function buildFlora(biomeId, variant = 0) {
  const parts = [];
  if (biomeId === 'fungus') {
    if (variant === 0) {
      // 菌沼生态 A：羽状洞穴蕨丛 + 3株共生荧光微伞菇 + 苔藓腐殖土垫
      parts.push(LTH([[0.52, 0], [0.46, 0.08], [0.28, 0.14], [0.01, 0.16]], 8, 0x22381c, 0, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.2;
        parts.push(FERN_FROND({
          x: Math.cos(a) * 0.14, y: 0.06, z: Math.sin(a) * 0.14, yaw: a, tilt: 0.30 + (i % 2) * 0.16,
          len: 0.78 - (i % 2) * 0.14, maxW: 0.21, arch: 0.28, pairs: 5,
          colBase: 0x163d1b, colMid: 0x2d742e, colTip: 0x76e056, glowTip: 0.22,
        }));
      }
      const pins = [[0.10, 0.08, 0.38, 0.15, 0.12, -0.14], [-0.14, 0.10, 0.28, 0.11, -0.15, 0.16], [0.02, -0.16, 0.22, 0.09, 0.18, 0.08]];
      for (const [px, pz, ph, pr, rx, rz] of pins) {
        parts.push(
          CURVED_TUBE([[px * 0.6, 0.06, pz * 0.6], [px, ph * 0.55, pz], [px * 1.15, ph, pz * 1.15]], [pr * 0.26, pr * 0.16], {
            segs: 5, steps: 4, colBase: 0x5c5540, colTip: 0xb6d6b8, surf: S_WOOD,
          }),
          ORGANIC_CAP({ x: px * 1.15, y: ph, z: pz * 1.15, rx, rz, r: pr, h: pr * 0.68, segs: 12, waveN: 5, colCrown: 0x185646, colMid: 0x34bc88, colRim: 0x9cf8cc, glowRim: 0.50, surf: S_SKIN })
        );
      }
    } else {
      // 菌沼生态 B：风化苔藓朽木桩 + 6片水平阶梯层叠荧光灵芝架菌 + 斑点马勃孢子球 + 卷曲蕨芽
      parts.push(
        LTH([[0.50, 0], [0.44, 0.08], [0.28, 0.16], [0.01, 0.18]], 8, 0x24381c, 0, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP),
        CURVED_TUBE([[0, 0.04, 0], [0.04, 0.28, -0.02], [-0.04, 0.56, 0.03]], [0.22, 0.16, 0.12], {
          segs: 8, steps: 5, flutes: 6, fluteAmp: 0.14, colBase: 0x33281d, colTip: 0x4b3f2b, surf: S_WOOD, capTop: true,
        })
      );
      // 6 片水平舒展、阶梯层叠的波浪扇形荧光灵芝架菌（贴生朽木桩四周！）
      const shelves = [
        [0.10, 0.18, 0.06, 0.26, 0.15, 0.12, -0.08],
        [-0.10, 0.26, 0.08, 0.24, 2.2, -0.10, 0.12],
        [0.08, 0.34, -0.08, 0.22, 4.1, 0.12, 0.10],
        [-0.08, 0.42, -0.06, 0.20, 5.5, -0.10, -0.10],
        [0.06, 0.48, 0.06, 0.18, 1.1, 0.08, -0.12],
        [-0.02, 0.54, 0.02, 0.16, 3.2, -0.08, 0.08],
      ];
      for (const [sx, sy, sz, sr, ph, rx, rz] of shelves) {
        parts.push(ORGANIC_CAP({
          x: sx, y: sy, z: sz, rx, rz, r: sr, h: sr * 0.24, segs: 12, waveN: 5, waveAmp: 0.16, waveY: 0.04, umbo: 0.04, phase: ph,
          colCrown: 0x2a5422, colMid: 0x56b23e, colRim: 0xc4ff68, colSpot: 0xe6ff98, glowCrown: 0.04, glowRim: 0.48, surf: S_SKIN,
        }));
      }
      // 3 颗斑点发光马勃孢子球 + 2 根嫩绿卷曲蕨芽
      for (const [bx, bz, br] of [[0.30, -0.16, 0.11], [-0.28, 0.20, 0.095], [0.22, 0.24, 0.08]]) {
        parts.push(SP(br, 1, 0x8ae84a, 0.42, bx, br * 0.72 + 0.04, bz, 1.08, 0.86, 1.08, 0, 0, 0, 0.012, S_SKIN));
      }
      parts.push(
        CURVED_TUBE([[-0.22, 0.08, -0.22], [-0.32, 0.36, -0.26], [-0.36, 0.48, -0.20], [-0.28, 0.42, -0.16]], [0.026, 0.018, 0.012], {
          segs: 5, steps: 5, colBase: 0x265422, colTip: 0x9ef564, glowTip: 0.38, surf: S_SKIN, capTop: true,
        })
      );
    }
  } else if (biomeId === 'crystal') {
    if (variant === 0) {
      // 晶簇洞穴生态 A：电光蓝须洞穴草丛（9 根优雅弧弯的靛蓝->发光电青晶尖草叶）
      parts.push(LTH([[0.36, 0], [0.30, 0.07], [0.16, 0.12], [0.01, 0.14]], 7, 0x222c4a, 0, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP));
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + (i % 2) * 0.18;
        const h = 0.62 + (i % 3) * 0.24;
        const d = 0.26 + (i % 3) * 0.14;
        parts.push(
          CURVED_TUBE(
            [[Math.cos(a) * 0.06, 0.06, Math.sin(a) * 0.06], [Math.cos(a) * d * 0.65, h * 0.68, Math.sin(a) * d * 0.65], [Math.cos(a) * d * 1.15, h, Math.sin(a) * d * 1.15]],
            [0.028, 0.018, 0.006], { segs: 5, steps: 5, colBase: 0x1e305e, colTip: 0x62e8ff, glowBase: 0.04, glowTip: 0.72, surf: S_SKIN, capTop: true }
          )
        );
      }
    } else {
      // 晶簇洞穴生态 B：半透明电蓝扇叶矿衣 + 发光紫青孢丝
      parts.push(LTH([[0.42, 0], [0.34, 0.08], [0.18, 0.14], [0.01, 0.16]], 7, 0x252e4f, 0, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        parts.push(CURVED_PETAL({
          x: Math.cos(a) * 0.10, y: 0.08, z: Math.sin(a) * 0.10,
          rx: 0.55 + (i % 2) * 0.22, ry: -a + Math.PI / 2, rz: 0,
          len: 0.52 - (i % 2) * 0.10, maxW: 0.24, arch: 0.09, curl: -0.06, cup: 0.04,
          lSegs: 5, wSegs: 4, colBase: 0x2c2e78, colMid: 0x5c68e0, colTip: 0x6eeeff, glowBase: 0.10, glowTip: 0.58, surf: S_CRYSTAL,
        }));
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.8;
        parts.push(
          CURVED_TUBE([[0, 0.10, 0], [Math.cos(a) * 0.14, 0.38, Math.sin(a) * 0.14], [Math.cos(a) * 0.24, 0.58, Math.sin(a) * 0.24]], [0.016, 0.008], {
            segs: 5, steps: 4, colBase: 0x4e42a8, colTip: 0xc298ff, glowTip: 0.95, surf: S_SKIN,
          }),
          SP(0.034, 1, 0x9ef6ff, 1.35, Math.cos(a) * 0.24, 0.59, Math.sin(a) * 0.24, 1, 1, 1, 0, 0, 0, 0, S_SKIN)
        );
      }
    }
  } else if (biomeId === 'magma') {
    if (variant === 0) {
      // 熔火核心生态 A：炽热余烬鹿角珊瑚菌（蜿蜒分叉炭黑有机珊瑚枝干 + 纤细圆润炽橙余烬芽尖！）
      parts.push(LTH([[0.44, 0], [0.38, 0.09], [0.22, 0.16], [0.01, 0.18]], 8, 0x221212, 0, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP));
      const antlers = [
        [[0, 0.06, 0], [0.08, 0.30, 0.04], [-0.04, 0.56, 0.10], [0.10, 0.82, 0.08]],
        [[0.08, 0.30, 0.04], [0.24, 0.46, 0.12], [0.34, 0.66, 0.06], [0.28, 0.78, 0.02]],
        [[0, 0.06, 0], [-0.14, 0.28, 0.10], [-0.28, 0.48, 0.20], [-0.22, 0.68, 0.26]],
        [[-0.14, 0.28, 0.10], [-0.22, 0.44, -0.06], [-0.32, 0.60, -0.14], [-0.28, 0.72, -0.10]],
        [[0, 0.06, 0], [0.06, 0.26, -0.14], [0.20, 0.44, -0.26], [0.16, 0.62, -0.32]],
        [[0.06, 0.26, -0.14], [-0.06, 0.42, -0.22], [-0.02, 0.58, -0.30]],
      ];
      for (const pts of antlers) {
        const tip = pts[pts.length - 1];
        parts.push(
          CURVED_TUBE(pts, [0.056, 0.036, 0.022, 0.014], {
            segs: 6, steps: 6, flutes: 4, fluteAmp: 0.12, colBase: 0x201010, colTip: 0xff5a12, glowBase: 0, glowTip: 0.95, surf: S_SKIN, capTop: true,
          }),
          SP(0.030, 1, 0xffb838, 1.55, tip[0], tip[1], tip[2], 1, 1.15, 1, 0, 0, 0, 0, S_SKIN)
        );
      }
    } else {
      // 熔火核心生态 B：焦黑嗜热灰蕨（5片卷曲黑曜石蕨叶 + 炽热橙红叶脉尖）
      parts.push(LTH([[0.40, 0], [0.34, 0.08], [0.18, 0.14], [0.01, 0.16]], 7, 0x221313, 0, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.4;
        parts.push(FERN_FROND({
          x: Math.cos(a) * 0.10, y: 0.08, z: Math.sin(a) * 0.10, yaw: a, tilt: 0.42,
          len: 0.72 - (i % 2) * 0.12, maxW: 0.17, arch: 0.24, pairs: 5,
          colBase: 0x221516, colMid: 0x5c2418, colTip: 0xff7824, glowTip: 0.85,
        }));
      }
    }
  } else if (biomeId === 'salt') {
    if (variant === 0) {
      // 盐坑生态 A：猩红洞穴盐龙舌兰（10片厚实肉质暗红/灰绿弧曲肉叶 + 尖端晶盐白刺）
      parts.push(LTH([[0.44, 0], [0.38, 0.08], [0.22, 0.14], [0.01, 0.16]], 8, 0x662c24, 0, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP));
      for (let i = 0; i < 10; i++) {
        const inner = i >= 5;
        const a = ((i % 5) / 5) * Math.PI * 2 + (inner ? Math.PI / 5 : 0);
        parts.push(CURVED_PETAL({
          x: Math.cos(a) * (inner ? 0.08 : 0.14), y: inner ? 0.12 : 0.08, z: Math.sin(a) * (inner ? 0.08 : 0.14),
          rx: inner ? 0.45 : 0.88, ry: -a + Math.PI / 2, rz: 0,
          len: inner ? 0.48 : 0.64, maxW: inner ? 0.13 : 0.16, arch: 0.08, curl: -0.07, cup: 0.048, midrib: 0.022,
          lSegs: 5, wSegs: 4, colBase: 0x521d24, colMid: 0x8f383a, colTip: 0xf4dad0, glowBase: 0, glowTip: 0.16, surf: S_SKIN,
        }));
      }
    } else {
      // 盐坑生态 B：风化岩盐枯棘灌木（分叉苍劲红岩荒漠灌木枝条 + 枝头玫瑰肉质小叶簇与结霜盐晶芽！）
      parts.push(LTH([[0.42, 0], [0.36, 0.08], [0.18, 0.14], [0.01, 0.16]], 7, 0x6b3026, 0, 0, 0, 0, 0, 0, 0, 0.03, S_GRIP));
      const twigs = [
        [[0, 0.06, 0], [0.12, 0.28, 0.06], [0.28, 0.52, 0.14], [0.38, 0.66, 0.10]],
        [[0.12, 0.28, 0.06], [0.02, 0.46, 0.22], [-0.04, 0.64, 0.30]],
        [[0, 0.06, 0], [-0.14, 0.26, 0.08], [-0.30, 0.44, 0.18], [-0.36, 0.58, 0.14]],
        [[0, 0.06, 0], [0.06, 0.24, -0.14], [0.18, 0.44, -0.28], [0.12, 0.62, -0.34]],
        [[0, 0.06, 0], [-0.10, 0.22, -0.12], [-0.24, 0.40, -0.24]],
      ];
      for (let ti = 0; ti < twigs.length; ti++) {
        const pts = twigs[ti];
        const tip = pts[pts.length - 1];
        const mid = pts[Math.min(2, pts.length - 1)];
        parts.push(
          CURVED_TUBE(pts, [0.044, 0.028, 0.018, 0.010], {
            segs: 5, steps: 5, flutes: 4, colBase: 0x4a201a, colTip: 0x924a3a, surf: S_WOOD, capTop: true,
          })
        );
        // 枝梢与中段生长 3 片细巧弯曲玫瑰旱叶 + 晶盐霜芽
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2 + ti * 1.1;
          parts.push(CURVED_PETAL({
            x: tip[0], y: tip[1] - 0.02, z: tip[2],
            rx: 0.72, ry: a, rz: 0, len: 0.18, maxW: 0.055, arch: 0.03, curl: -0.02, lSegs: 3, wSegs: 2,
            colBase: 0x803230, colMid: 0xc26e66, colTip: 0xf6dfd8, glowTip: 0.15, surf: S_SKIN,
          }));
        }
        parts.push(LTH([[0.035, 0], [0.028, 0.06], [0.004, 0.11]], 5, 0xf8e8e0, 0.22, mid[0], mid[1], mid[2], 0.3, ti, -0.2, 0, S_CRYSTAL));
      }
    }
  } else {
    // 冰封岩层（glacial）
    if (variant === 0) {
      // 冰封生态 A：极地垂铃霜花（3株优雅弧垂冰蓝花茎 + 倒挂半透明冰晶花铃 + 暖金青花蕊！）
      parts.push(LTH([[0.42, 0], [0.36, 0.08], [0.22, 0.14], [0.01, 0.16]], 8, 0x9ec8e4, 0.04, 0, 0, 0, 0, 0, 0, 0.03, S_SKIN));
      const stems = [
        { a: 0.2, h: 0.86, r: 0.28, br: 0.15 },
        { a: 2.3, h: 0.66, r: 0.24, br: 0.12 },
        { a: 4.5, h: 0.58, r: 0.22, br: 0.11 },
      ];
      for (const s of stems) {
        const cs = Math.cos(s.a), sn = Math.sin(s.a);
        const tipX = cs * s.r * 1.15, tipY = s.h * 0.80, tipZ = sn * s.r * 1.15;
        parts.push(
          CURVED_TUBE([[cs * 0.05, 0.08, sn * 0.05], [cs * s.r * 0.45, s.h, sn * s.r * 0.45], [tipX, tipY, tipZ]], [0.028, 0.018, 0.012], {
            segs: 5, steps: 5, colBase: 0x2e587e, colTip: 0x7ec8f0, surf: S_WOOD,
          }),
          // 倒挂半透明冰晶钟铃花 + 内置暖金青花蕊
          ORGANIC_CAP({
            x: tipX, y: tipY - s.br * 0.9, z: tipZ, r: s.br, h: s.br * 1.1, segs: 12, waveN: 5, waveAmp: 0.12,
            colCrown: 0x2c98e8, colMid: 0x72dcff, colRim: 0xdaf8ff, glowCrown: 0.2, glowRim: 0.55, surf: S_CRYSTAL,
          }),
          SP(s.br * 0.34, 1, 0xffe484, 1.35, tipX, tipY - s.br * 0.95, tipZ, 0.85, 1.25, 0.85, 0, 0, 0, 0, S_SKIN)
        );
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.7;
        parts.push(CURVED_PETAL({
          x: Math.cos(a) * 0.10, y: 0.08, z: Math.sin(a) * 0.10,
          rx: 0.78, ry: -a + Math.PI / 2, rz: 0,
          len: 0.38, maxW: 0.09, arch: 0.06, curl: -0.05, lSegs: 4, wSegs: 2,
          colBase: 0x2a567a, colMid: 0x5a9ec8, colTip: 0xb8e8ff, glowTip: 0.16, surf: S_SKIN,
        }));
      }
    } else {
      // 冰封生态 B：寒带银蓝霜苔蕨丛（5片覆霜冰蓝蕨叶 + 3只微型半透明冰杯地衣）
      parts.push(LTH([[0.46, 0], [0.40, 0.08], [0.24, 0.14], [0.01, 0.16]], 8, 0x98c4e0, 0.04, 0, 0, 0, 0, 0, 0, 0.03, S_SKIN));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        parts.push(FERN_FROND({
          x: Math.cos(a) * 0.12, y: 0.08, z: Math.sin(a) * 0.12, yaw: a, tilt: 0.34,
          len: 0.68 - (i % 2) * 0.10, maxW: 0.18, arch: 0.22, pairs: 5,
          colBase: 0x264c72, colMid: 0x5292c4, colTip: 0xbef0ff, glowTip: 0.25,
        }));
      }
      for (const [cx, cz, ch] of [[0.14, 0.10, 0.30], [-0.14, -0.08, 0.24], [0.04, -0.16, 0.20]]) {
        parts.push(GOBLET_MUSHROOM({
          x: cx, y: 0.08, z: cz, h: ch, rBase: 0.04, rTop: ch * 0.45, segs: 12, waveN: 5,
          colBase: 0x305e86, colExt: 0x62b4e2, colRim: 0xc8f4ff, colInner: 0xe6fbff, glowRim: 0.35, glowInner: 0.85,
        }));
      }
    }
  }
  return merge(parts);
}

// ---------- 精工重装矮人护手与武器机械组件库（零悬空、真实咬合握把 + 亮读形枪钢色板） ----------
const GM = 0x566175, GM2 = 0x707d94, DK = 0x2f3644, ST = 0xb8c4d4, WD = 0x855228, AU = 0xdba632;

function wearable(sections, color, surface = S_SKIN, sides = 18, exponent = 0.9, sculpt = null) {
  return prep(loft(sections, sides, exponent, sculpt), color, 0, 0, 0.015, surface);
}

function armGrip(pose, gx, gy, gz, sleeveColor = 0x4c5362, hand = 'right') {
  const side = hand === 'right' ? 1 : -1;
  const upright = pose === 'pistol' || pose === 'shaft';
  const wrist = upright
    ? [gx + side * 0.054, gy - 0.013, gz + 0.071]
    : [gx + side * 0.040, gy - 0.046, gz + 0.064];
  const [x, y, z] = wrist;
  const reach = upright ? 0.28 : 0.35;
  // The sleeve sits underneath the glove at the cuff. Its ellipse rotates
  // continuously through the forearm and elbow toward the camera edge.
  const sleeve = wearable([
    [x + side * 0.139, y - 0.222, z + reach + 0.115, 0.073, 0.072],
    [x + side * 0.102, y - 0.174, z + reach + 0.058, 0.080, 0.073],
    [x + side * 0.078, y - 0.134, z + reach + 0.012, 0.073, 0.064],
    [x + side * 0.062, y - 0.101, z + reach - 0.044, 0.075, 0.069],
    [x + side * 0.046, y - 0.069, z + reach - 0.108, 0.067, 0.056],
    [x + side * 0.020, y - 0.029, z + 0.090, 0.047, 0.041],
    [x + side * 0.009, y - 0.016, z + 0.051, 0.039, 0.033],
    [x + side * 0.005, y - 0.010, z + 0.036, 0.034, 0.028],
    [x + side * 0.004, y - 0.008, z + 0.029, 0.037, 0.030],
    [x, y, z + 0.006, 0.034, 0.027],
    [x, y, z - 0.012, 0.028, 0.023],
  ], new THREE.Color(sleeveColor).lerp(new THREE.Color(0x51555b), 0.23), S_SKIN, 20, 0.85, (point, theta, row) => {
    const crease = row === 2 ? 0.0035 * Math.sin(theta * 2) : row === 6 ? 0.0018 * Math.sin(theta * 3) : 0;
    point.y += crease;
  });
  const sleevePosition = sleeve.getAttribute('position');
  const sleeveColors = sleeve.getAttribute('color');
  const seamColor = new THREE.Color(0x383d44);
  for (let i = 0; i < sleevePosition.count; i++) {
    const coverage = 1 - THREE.MathUtils.smoothstep(sleevePosition.getZ(i) - z, 0.025, 0.053);
    if (coverage > 0) sleeveColors.setXYZ(i,
      THREE.MathUtils.lerp(sleeveColors.getX(i), seamColor.r, coverage),
      THREE.MathUtils.lerp(sleeveColors.getY(i), seamColor.g, coverage),
      THREE.MathUtils.lerp(sleeveColors.getZ(i), seamColor.b, coverage));
  }
  const rotation = upright ? [-0.16, -side * 0.19, side * Math.PI / 2] :
    [0.11, side * (pose === 'cradle' ? 0.47 : 0.31), side * 0.10];
  return [sleeve, prep(placeGlove(pose, side, wrist, rotation), 0x414751, 0, 0, 0.012, S_GRIP)];
}

// 辅助：人体工学战术握把 + 完整扳机护圈 + 弯曲钢扳机
function pistolGrip(x, y, z, gripCol = DK, guardCol = GM2) {
  return [
    SEG(x, y + 0.045, z - 0.012, x, y - 0.072, z + 0.028, 0.068, gripCol, 0, 0.076, 8, S_GRIP),
    CB(0.064, 0.024, 0.088, 0.006, GM2, 0, x, y - 0.082, z + 0.032, 0.28, 0, 0, S_STEEL),
    // 扳机护圈（前柱 + 底梁 + 钢制弧形扳机）
    SEG(x, y + 0.042, z - 0.082, x, y - 0.022, z - 0.074, 0.018, guardCol, 0, 0.018, 6, S_STEEL),
    SEG(x, y - 0.022, z - 0.074, x, y - 0.022, z - 0.010, 0.018, guardCol, 0, 0.018, 6, S_STEEL),
    SEG(x, y + 0.036, z - 0.052, x, y - 0.004, z - 0.040, 0.014, ST, 0.05, 0.012, 5, S_STEEL),
  ];
}

// 辅助：立体镂空人体工学枪托（彻底告别平板木块！含贴腮台、斜支撑骨、钢加固片、厚防滑托底）
function ergoStock(zFront, yTop, len, surf, col, buttCol = DK) {
  const zBack = zFront + len;
  return [
    // 握持颈过渡段 + 顶部立体斜切贴腮台
    CB(0.066, 0.062, 0.08, 0.014, col, 0, 0, yTop - 0.012, zFront + 0.03, 0.14, 0, 0, surf),
    PROF([[0, 0.034], [len, 0.024], [len, -0.032], [0, -0.024]], 0.056, 0.012, col, 0, 0, yTop, zFront, 0, -Math.PI / 2, 0, surf),
    // 贴腮加厚护垫（凸起双倒角）
    CB(0.068, 0.034, len * 0.52, 0.01, buttCol, 0, 0, yTop + 0.030, zFront + len * 0.56, 0, 0, 0, S_GRIP),
    // 下斜支撑大梁（与上梁之间形成战术背带镂空三角！）
    SEG(0, yTop - 0.046, zFront + 0.02, 0, yTop - 0.108, zBack - 0.016, 0.044, col, 0, 0.048, 8, surf),
    // 尾部垂直支撑梁 + 两侧钢制加固板 + 铆钉
    CB(0.058, 0.132, 0.044, 0.012, col, 0, 0, yTop - 0.044, zBack - 0.022, 0, 0, 0, surf),
    CB(0.068, 0.052, 0.058, 0.008, GM2, 0, 0, yTop - 0.01, zFront + 0.04, 0, 0, 0, S_STEEL),
    // 缓冲防滑橡胶/黄铜托底垫
    CB(0.068, 0.144, 0.026, 0.008, buttCol, 0, 0, yTop - 0.044, zBack + 0.008, 0, 0, 0, buttCol === AU ? S_BRASS : S_GRIP),
    // 侧面背带环
    TR(0.018, 0.005, ST, 0, -0.036, yTop - 0.088, zBack - 0.036, 0, Math.PI / 2, 0, 10, S_STEEL),
  ];
}

// 辅助：精密黄铜工业压力表盘
function pressureGauge(x, y, z, side = -1) {
  return [
    LTH([[0.032, 0], [0.035, 0.018], [0.028, 0.024]], 10, AU, 0.12, x, y, z, 0, 0, side < 0 ? Math.PI / 2 : -Math.PI / 2, 0, S_BRASS),
    SP(0.024, 1, 0xfff0c0, 1.5, x + side * 0.020, y, z, 0.32, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    CB(0.008, 0.024, 0.006, 0.001, 0xc82820, 0.4, x + side * 0.027, y + 0.006, z, 0.5, 0, 0, S_PAINT),
  ];
}

// 辅助：全息反射瞄具（带装甲护翼 + 夹具螺栓 + 发光准星镜片）
function holoSight(y, z, reticleCol = 0x58e6ff) {
  return [
    CB(0.064, 0.022, 0.11, 0.006, GM2, 0, 0, y, z, 0, 0, 0, S_STEEL),
    CB(0.014, 0.056, 0.088, 0.004, GM, 0, -0.028, y + 0.034, z, 0, 0, 0, S_STEEL),
    CB(0.014, 0.056, 0.088, 0.004, GM, 0, 0.028, y + 0.034, z, 0, 0, 0, S_STEEL),
    CB(0.066, 0.014, 0.082, 0.004, GM2, 0, 0, y + 0.062, z, 0, 0, 0, S_STEEL),
    CB(0.042, 0.040, 0.012, 0.003, reticleCol, 2.2, 0, y + 0.036, z - 0.018, 0, 0, 0, S_CRYSTAL),
    CY(0.008, 0.008, 0.072, 6, AU, 0.1, 0, y, z + 0.025, 0, 0, Math.PI / 2, S_BRASS),
    CY(0.008, 0.008, 0.072, 6, AU, 0.1, 0, y, z - 0.025, 0, 0, Math.PI / 2, S_BRASS),
  ];
}

// 辅助：皮卡汀尼导轨（亮钢齿 + 暗钢底轨）
function rail(z0, z1, y, w = 0.036) {
  const arr = [CB(w, 0.012, Math.abs(z1 - z0), 0.003, GM, 0, 0, y, (z0 + z1) * 0.5, 0, 0, 0, S_STEEL)];
  const steps = Math.max(3, Math.floor(Math.abs(z1 - z0) / 0.032));
  for (let i = 0; i < steps; i++) {
    const z = z0 + ((i + 0.5) / steps) * (z1 - z0);
    arr.push(CB(w * 1.14, 0.014, 0.014, 0.003, ST, 0.03, 0, y + 0.007, z, 0, 0, 0, S_STEEL));
  }
  return arr;
}

// 辅助：顶面/侧面六角螺栓阵列
function rivets(xs, y, zs, r = 0.008) {
  const arr = [];
  for (const x of xs) for (const z of zs) arr.push(CY(r, r, 0.012, 6, AU, 0.08, x, y, z, 0, 0, 0, S_BRASS));
  return arr;
}
function sideBolts(xAbs, ys, zs, r = 0.008) {
  const arr = [];
  for (const s of [-1, 1]) {
    for (const y of ys) for (const z of zs) {
      arr.push(CY(r, r, 0.014, 6, AU, 0.1, s * xAbs, y, z, 0, 0, Math.PI / 2, S_BRASS));
    }
  }
  return arr;
}

// ---------- 全 19 套多材质高精度第一人称武器/工具视图模型（枪口朝 -Z，零悬空、独立工业轮廓） ----------
export function buildViewModels() {
  const V = {};

  // 1. 矮人精工十字镐（严格零缝隙实心插接 + 双侧钢护条 + 血槽弧形主刃 + 齿背宽凿 + 黄铜十字铭文箍 + 实握护手）
  // 镐柄沿 -0.40 rad 前倾，中心在 (0, 0.02, -0.22)：顶端点在 (0, 0.351, -0.360)，握把中心在 (0, -0.145, -0.150)
  const pkTilt = -0.40;
  const pkS = Math.sin(-pkTilt), pkC = Math.cos(-pkTilt);
  const pkPt = (s) => [0, 0.02 + s * pkC, -0.22 - s * pkS];
  const [, hx, hz] = pkPt(0.36); // 镐头套筒精确落点 (0, 0.351, -0.360)
  const [, gx, gz] = pkPt(-0.18); // 皮革握把精确落点 (0, -0.145, -0.150)
  const [, tx, tz] = pkPt(0.42); // 顶部冠帽精确落点
  V.pickaxe = merge([
    // 车削胡桃木主柄（贯穿进入镐头座并顶到冠帽，彻底杜绝脱节！）
    LTH([[0.036, -0.40], [0.031, -0.26], [0.034, -0.10], [0.028, 0.24], [0.038, 0.41]], 10, WD, 0, 0, 0.02, -0.22, pkTilt, 0, 0, 0, S_WOOD),
    // 缠皮滚花握把 + 双道黄铜束环 + 锤尾尖锥配重
    LTH([[0.041, -0.30], [0.044, -0.20], [0.041, -0.10]], 10, DK, 0, 0, 0.02, -0.22, pkTilt, 0, 0, 0, S_GRIP),
    LTH([[0.046, -0.11], [0.046, -0.075]], 10, AU, 0.16, 0, 0.02, -0.22, pkTilt, 0, 0, 0, S_BRASS),
    LTH([[0.046, -0.32], [0.046, -0.29]], 10, AU, 0.16, 0, 0.02, -0.22, pkTilt, 0, 0, 0, S_BRASS),
    LTH([[0.012, -0.47], [0.054, -0.40], [0.044, -0.33]], 8, AU, 0.22, 0, 0.02, -0.22, pkTilt, 0, 0, 0, S_BRASS),
    // 前后钢制加固护条（Langets）顺木柄向下铆接固定镐头
    CB(0.028, 0.22, 0.016, 0.004, GM2, 0, 0, 0.23, -0.34, pkTilt, 0, 0, S_STEEL),
    CB(0.028, 0.22, 0.016, 0.004, GM2, 0, 0, 0.25, -0.28, pkTilt, 0, 0, S_STEEL),
    // 锻钢多面镐头中心座 + 黄铜铭文箍 + 顶部锻钢冠帽 + 6 颗铆钉
    CB(0.145, 0.155, 0.145, 0.032, GM, 0, 0, hx, hz, pkTilt, 0, 0, S_STEEL),
    CB(0.166, 0.056, 0.166, 0.014, AU, 0.24, 0, hx, hz, pkTilt, 0, 0, S_BRASS),
    LTH([[0.055, 0], [0.062, 0.026], [0.024, 0.058]], 8, AU, 0.2, 0, tx, tz, pkTilt, 0, 0, 0, S_BRASS),
    ...[-0.04, 0.04].flatMap((ox) => [
      SP(0.012, 1, AU, 0.15, ox, hx + 0.046, hz - 0.070, 1, 1, 1, 0, 0, 0, 0, S_BRASS),
      SP(0.012, 1, AU, 0.15, ox, hx - 0.046, hz - 0.070, 1, 1, 1, 0, 0, 0, 0, S_BRASS),
    ]),
    // 右侧弧弯血槽尖镐主刃 + 加强钢脊
    PROF([[0, 0.052], [0.16, 0.058], [0.34, 0.018], [0.49, -0.056], [0.32, -0.048], [0.15, -0.038], [0, -0.048]], 0.066, 0.016, ST, 0.06, 0.04, hx, hz, 0, 0, 0, S_STEEL),
    PROF([[0.04, 0.020], [0.35, -0.008], [0.32, -0.026], [0.04, -0.018]], 0.074, 0.005, GM, 0, 0.04, hx, hz, 0, 0, 0, S_STEEL),
    // 左侧宽凿双阶斧背刃 + 锯齿背脊
    PROF([[0, 0.052], [-0.16, 0.078], [-0.36, 0.060], [-0.40, -0.058], [-0.18, -0.066], [0, -0.048]], 0.054, 0.014, ST, 0.06, -0.04, hx, hz, 0, 0, 0, S_STEEL),
    PROF([[-0.05, 0.022], [-0.28, 0.026], [-0.28, -0.022], [-0.05, -0.018]], 0.064, 0.005, GM, 0, -0.04, hx, hz, 0, 0, 0, S_STEEL),
    // 晶蓝符文动力芯
    CB(0.054, 0.104, 0.072, 0.012, 0x58e6ff, 1.8, 0, hx, hz - 0.052, pkTilt, 0, 0, S_CRYSTAL),
    ...armGrip('shaft', 0, gx, gz, 0x8a6428, 'right'),
  ]);

  // 2. CRSPR 火焰喷射器（亮钢侧甲 + 螺栓百叶 + 双压力表 + 双燃料罐 + 铜管 + 穿孔火罩 + 真实双握）
  V.flamethrower = merge([
    CB(0.152, 0.168, 0.54, 0.032, GM, 0, 0, 0, -0.1, 0, 0, 0, S_STEEL),
    CB(0.168, 0.088, 0.42, 0.016, GM2, 0, 0, -0.01, -0.1, 0, 0, 0, S_STEEL),
    ...sideBolts(0.086, [-0.03, 0.03], [-0.26, -0.14, -0.02, 0.08]),
    PROF([[-0.078, 0], [0.078, 0], [0.062, 0.058], [-0.062, 0.058]], 0.32, 0.014, 0xd96e20, 0.08, 0, 0.078, -0.08, 0, 0, 0, S_PAINT),
    CB(0.122, 0.024, 0.15, 0.006, 0xd96e20, 0, 0, 0.136, -0.12, 0, 0, 0, S_HAZARD),
    ...[-0.22, -0.16, -0.10, -0.04, 0.02].map((z) => CB(0.172, 0.034, 0.016, 0.004, DK, 0, 0, 0.042, z, 0, 0, 0, S_STEEL)),
    ...pressureGauge(-0.086, 0.055, -0.02, -1),
    ...rail(-0.22, 0.04, 0.148, 0.038),
    LTH([[0.058, 0], [0.054, 0.24], [0.042, 0.28], [0.040, 0.44], [0.068, 0.52], [0.056, 0.56]], 12, ST, 0.04, 0, 0.015, -0.32, -Math.PI / 2, 0, 0, 0, S_STEEL),
    TR(0.064, 0.016, GM2, 0, 0, 0.015, -0.42, 0, 0, 0, 14, S_STEEL),
    TR(0.060, 0.016, GM2, 0, 0, 0.015, -0.54, 0, 0, 0, 14, S_STEEL),
    TR(0.056, 0.016, AU, 0.12, 0, 0.015, -0.66, 0, 0, 0, 14, S_BRASS),
    LTH([[0.01, -0.21], [0.08, -0.17], [0.088, -0.11], [0.088, 0.12], [0.08, 0.18], [0.01, 0.21]], 12, 0xc95e1a, 0.10, 0, -0.145, -0.12, Math.PI / 2, 0, 0, 0, S_PAINT),
    TR(0.09, 0.013, ST, 0, 0, -0.145, -0.20, 0, 0, 0, 12, S_STEEL),
    TR(0.09, 0.013, ST, 0, 0, -0.145, -0.04, 0, 0, 0, 12, S_STEEL),
    CB(0.182, 0.034, 0.22, 0.008, 0xffc850, 1.7, 0, -0.115, -0.12, 0, 0, 0, S_CRYSTAL),
    SEG(0.088, -0.1, -0.18, 0.094, 0.04, -0.24, 0.034, AU, 0.1, 0.034, 6, S_BRASS),
    SEG(0.094, 0.04, -0.24, 0.074, 0.04, -0.66, 0.030, AU, 0.1, 0.028, 6, S_BRASS),
    SEG(0, -0.05, -0.68, 0, -0.01, -0.82, 0.024, ST, 0, 0.018, 6, S_STEEL),
    SP(0.034, 1, 0xffe066, 3.0, 0, 0.01, -0.85, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    ...pistolGrip(0, -0.11, 0.08),
    ...armGrip('pistol', 0, -0.12, 0.09, 0xc86420, 'right'),
    ...armGrip('cradle', 0, -0.18, -0.22, 0xc86420, 'left'),
  ]);

  // 3. 急冻射线枪（分段肋骨钢机匣 + 防滚架液氮顶罐 + 阀门手轮 + 5 环冰晶散热器 + 三爪低温喷嘴）
  V.cryocannon = merge([
    CB(0.158, 0.175, 0.54, 0.034, GM, 0, 0, 0, -0.08, 0, 0, 0, S_STEEL),
    CB(0.174, 0.086, 0.42, 0.016, GM2, 0, 0, -0.01, -0.08, 0, 0, 0, S_STEEL),
    ...[-0.24, -0.14, -0.04, 0.06].map((z) => CB(0.180, 0.148, 0.024, 0.006, ST, 0, 0, 0, z, 0, 0, 0, S_STEEL)),
    ...sideBolts(0.090, [-0.04, 0.04], [-0.20, -0.08, 0.04]),
    PROF([[-0.082, 0], [0.082, 0], [0.058, 0.068], [-0.058, 0.068]], 0.34, 0.014, 0x72d4f0, 0.65, 0, 0.086, -0.06, 0, 0, 0, S_CRYSTAL),
    // 顶部液氮罐钢制防撞拱架
    ...[-0.18, -0.06, 0.06].map((z) => TR(0.084, 0.012, GM2, 0, 0, 0.082, z, 0, 0, 0, 10, S_STEEL)),
    CB(0.172, 0.032, 0.15, 0.008, 0xc88a20, 0, 0, -0.01, 0.07, 0, 0, 0, S_HAZARD),
    ...pressureGauge(0.092, 0.052, -0.02, 1),
    // 左侧黄铜液氮调节手轮
    TR(0.038, 0.009, AU, 0.14, -0.104, 0.028, 0.01, 0, Math.PI / 2, 0, 10, S_BRASS),
    CY(0.012, 0.012, 0.032, 6, ST, 0, -0.092, 0.028, 0.01, 0, 0, Math.PI / 2, S_STEEL),
    // 阶梯枪钢喷管 + 5 环散热片 + 三爪聚焦冰爪
    LTH([[0.068, 0], [0.064, 0.34], [0.084, 0.42], [0.094, 0.50], [0.072, 0.54]], 12, ST, 0.08, 0, 0.02, -0.34, -Math.PI / 2, 0, 0, 0, S_STEEL),
    ...[0, 1, 2, 3, 4].map((i) => TR(0.086 - i * 0.002, 0.015, i % 2 === 0 ? 0x8ef2ff : ST, i % 2 === 0 ? 1.5 : 0.05, 0, 0.02, -0.38 - i * 0.095, 0, 0, 0, 14, i % 2 === 0 ? S_CRYSTAL : S_STEEL)),
    ...[0, 1, 2].map((i) => {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      return SEG(Math.cos(a) * 0.072, 0.02 + Math.sin(a) * 0.072, -0.78, Math.cos(a) * 0.048, 0.02 + Math.sin(a) * 0.048, -0.92, 0.024, ST, 0.05, 0.012, 5, S_STEEL);
    }),
    LTH([[0.01, -0.19], [0.08, -0.15], [0.088, 0.12], [0.01, 0.19]], 12, 0x56c8f5, 1.05, 0, -0.145, -0.14, Math.PI / 2, 0, 0, 0, S_CRYSTAL),
    TR(0.09, 0.013, AU, 0.12, 0, -0.145, -0.20, 0, 0, 0, 12, S_BRASS),
    TR(0.09, 0.013, AU, 0.12, 0, -0.145, -0.06, 0, 0, 0, 12, S_BRASS),
    SEG(-0.094, -0.11, -0.18, -0.094, 0.05, -0.58, 0.028, 0x9ef4ff, 0.9, 0.024, 6, S_CRYSTAL),
    ...pistolGrip(0, -0.11, 0.09),
    ...armGrip('pistol', 0, -0.12, 0.10, 0xc86420, 'right'),
    ...armGrip('cradle', 0, -0.18, -0.24, 0xc86420, 'left'),
  ]);

  // 4. 强化动力钻机（彻底重做：左右独立斜甲重型液压钻机舱 + 侧排气管 + 顶部仪表桥 + 8 齿螺旋碳化钨钻头 + 双握把）
  const drillBit = () =>
    merge([
      LTH([[0.004, -0.46], [0.048, -0.34], [0.088, -0.17], [0.118, 0.0], [0.114, 0.05]], 10, ST, 0.08, 0, 0, 0, Math.PI / 2, 0, 0, 0, S_STEEL),
      TR(0.118, 0.016, GM, 0, 0, 0, -0.02, 0, 0, 0, 12, S_STEEL),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const a = (i / 8) * Math.PI * 2 * 1.5;
        const z = -0.05 - i * 0.052;
        const rad = 0.108 - i * 0.012;
        return CB(rad * 1.38, 0.022, 0.044, 0.005, 0xff9a28, 0.65, Math.cos(a) * rad * 0.46, Math.sin(a) * rad * 0.46, z, 0.38, 0.38, a, S_BRASS);
      }),
    ]);
  V.drills = {
    body: merge([
      // 左右独立重型斜切动力舱 + 中央钢铁连接桥（告别大橘砖！）
      ...[-1, 1].flatMap((s) => [
        CB(0.185, 0.185, 0.36, 0.036, 0xc9741c, 0.05, s * 0.145, 0.09, -0.10, 0, 0, 0, S_PAINT),
        PROF([[-0.082, 0], [0.082, 0], [0.058, 0.052], [-0.058, 0.052]], 0.28, 0.012, GM2, 0, s * 0.145, 0.182, -0.10, 0, 0, 0, S_STEEL),
        // 前齿轮传动座环 + 螺栓
        LTH([[0.122, -0.07], [0.132, 0.0], [0.118, 0.07]], 12, GM, 0, s * 0.145, 0.09, -0.27, Math.PI / 2, 0, 0, 0, S_STEEL),
        TR(0.130, 0.012, AU, 0.12, s * 0.145, 0.09, -0.24, 0, 0, 0, 12, S_BRASS),
        // 外侧双根黄铜液压杆 + 散热排气管
        SEG(s * 0.248, 0.05, 0.04, s * 0.248, 0.05, -0.26, 0.036, AU, 0.1, 0.036, 6, S_BRASS),
        SEG(s * 0.248, 0.13, 0.04, s * 0.248, 0.13, -0.22, 0.030, ST, 0.04, 0.028, 6, S_STEEL),
        // 侧向排气百叶
        ...[-0.18, -0.12, -0.06, 0.0].map((z) => CB(0.022, 0.052, 0.016, 0.004, DK, 0, s * 0.242, 0.09, z, 0, 0, 0, S_STEEL)),
        // 底部独立重型操舵握把
        ...pistolGrip(s * 0.145, -0.02, 0.02),
      ]),
      // 中央连接钢梁 + 黄黑警戒防撞顶杠 + 蓝晶热量遥测屏 + 双黄铜压力表
      CB(0.22, 0.105, 0.26, 0.022, GM, 0, 0, 0.08, -0.10, 0, 0, 0, S_STEEL),
      CB(0.42, 0.042, 0.11, 0.01, DK, 0, 0, 0.242, -0.14, 0, 0, 0, S_HAZARD),
      CB(0.18, 0.036, 0.085, 0.008, 0x58e6ff, 1.75, 0, 0.165, -0.01, -0.45, 0, 0, S_CRYSTAL),
      ...rivets([-0.18, -0.11, 0.11, 0.18], 0.236, [-0.20, -0.02]),
      ...armGrip('pistol', 0.145, -0.03, 0.03, 0xc86420, 'right'),
      ...armGrip('pistol', -0.145, -0.03, 0.03, 0xc86420, 'left'),
    ]),
    spinL: drillBit(),
    spinR: drillBit(),
    spinOffset: [0.145, 0.09, -0.35],
  };

  // 5. C4 炸药包（彻底重做：双联侧装高爆块 + 钢角防撞护框 + 倒计时屏幕 + 铜引爆线 + 提手 + 折叠天线）
  V.satchel = merge([
    // 主防爆箱 + 四角钢制防撞护角
    CB(0.32, 0.175, 0.27, 0.032, 0x45542d, 0, 0, 0, -0.20, 0, 0, 0, S_PAINT),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => CB(0.068, 0.195, 0.068, 0.012, GM2, 0, sx * 0.145, 0, -0.20 + sz * 0.115, 0, 0, 0, S_STEEL))),
    // 两侧绑扎副装药块 + 黑色战术绑带
    ...[-1, 1].flatMap((s) => [
      CB(0.068, 0.108, 0.18, 0.016, 0x6b5c34, 0, s * 0.182, -0.008, -0.20, 0, 0, 0, S_PAINT),
      CB(0.076, 0.118, 0.026, 0.004, DK, 0, s * 0.182, -0.008, -0.25, 0, 0, 0, S_GRIP),
      CB(0.076, 0.118, 0.026, 0.004, DK, 0, s * 0.182, -0.008, -0.15, 0, 0, 0, S_GRIP),
    ]),
    // 黄黑警戒腰带 + 顶部加强钢框 + 4 颗黄铜锁扣
    CB(0.355, 0.040, 0.305, 0.008, 0xd99a20, 0, 0, -0.056, -0.20, 0, 0, 0, S_HAZARD),
    CB(0.345, 0.036, 0.295, 0.008, GM, 0, 0, 0.062, -0.20, 0, 0, 0, S_STEEL),
    ...rivets([-0.14, 0.14], 0.088, [-0.31, -0.09], 0.01),
    // 顶部起爆控制模块 + 数字倒计时屏 + 红灯穹顶 + 铜质绕线 + 提手 + 鞭状天线
    CB(0.185, 0.068, 0.155, 0.016, GM2, 0, 0, 0.115, -0.20, 0, 0, 0, S_STEEL),
    CB(0.115, 0.032, 0.068, 0.006, 0xffd24a, 1.9, -0.02, 0.152, -0.16, -0.22, 0, 0, S_CRYSTAL),
    LTH([[0.046, 0], [0.044, 0.022], [0.032, 0.032]], 10, AU, 0.15, 0.048, 0.148, -0.23, 0, 0, 0, 0, S_BRASS),
    SP(0.036, 1, 0xff3b30, 3.2, 0.048, 0.188, -0.23, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    // 铜导线从主控接入两侧装药
    SEG(0.08, 0.11, -0.20, 0.175, 0.05, -0.20, 0.016, AU, 0.1, 0.016, 6, S_BRASS),
    SEG(-0.08, 0.11, -0.20, -0.175, 0.05, -0.20, 0.016, AU, 0.1, 0.016, 6, S_BRASS),
    // 前部粗壮钢提手
    SEG(-0.11, 0.08, -0.34, -0.11, 0.08, -0.39, 0.022, ST, 0, 0.022, 6, S_STEEL),
    SEG(0.11, 0.08, -0.34, 0.11, 0.08, -0.39, 0.022, ST, 0, 0.022, 6, S_STEEL),
    SEG(-0.11, 0.08, -0.39, 0.11, 0.08, -0.39, 0.026, DK, 0, 0.026, 6, S_GRIP),
    // 分节通信天线
    LTH([[0.016, 0], [0.012, 0.11], [0.006, 0.23]], 8, ST, 0, 0.11, 0.12, -0.24, -0.12, 0, -0.08, 0, S_STEEL),
    SP(0.014, 1, 0xff5a3a, 2.2, 0.126, 0.348, -0.268, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    ...armGrip('hold', 0.09, -0.09, -0.16, 0xc86420, 'right'),
    ...armGrip('cradle', -0.09, -0.09, -0.24, 0xc86420, 'left'),
  ]);

  // 6. 「断路器」自动霰弹枪（穿孔散热护筒 + 亮钢立体机匣 + 5 发黄铜底红弹壳 + 立体胡桃木镂空枪托 + 握把扳机）
  V.shotgun = merge([
    LTH([[0.036, 0], [0.034, 0.56], [0.044, 0.62], [0.039, 0.72]], 12, GM2, 0.02, 0, 0.044, -0.12, -Math.PI / 2, 0, 0, 0, S_STEEL),
    // 穿孔枪管散热套筒
    ...[-0.24, -0.31, -0.38, -0.45, -0.52].map((z) => TR(0.044, 0.009, ST, 0, 0, 0.044, z, 0, 0, 0, 10, S_STEEL)),
    LTH([[0.028, 0], [0.028, 0.54], [0.034, 0.59]], 10, GM, 0, 0, -0.012, -0.12, -Math.PI / 2, 0, 0, 0, S_STEEL),
    TR(0.045, 0.010, AU, 0.14, 0, 0.044, -0.60, 0, 0, 0, 12, S_BRASS),
    // 多层立体亮钢机匣 + 抛壳窗 + 螺栓
    CB(0.098, 0.138, 0.36, 0.024, GM, 0, 0, 0, -0.02, 0, 0, 0, S_STEEL),
    CB(0.108, 0.068, 0.28, 0.012, GM2, 0, 0, 0.01, -0.02, 0, 0, 0, S_STEEL),
    CB(0.018, 0.034, 0.092, 0.004, ST, 0.05, 0.054, 0.032, -0.06, 0, 0, 0, S_STEEL),
    ...sideBolts(0.056, [-0.025, 0.025], [-0.14, -0.02, 0.08]),
    PROF([[-0.050, 0], [0.050, 0], [0.036, 0.038], [-0.036, 0.038]], 0.25, 0.008, 0x3896cc, 0.35, 0, 0.068, -0.02, 0, 0, 0, S_PAINT),
    ...rail(-0.18, 0.08, 0.106, 0.036),
    // 左侧 5 发可辨识红弹壳 + 黄铜底缘 + 弹架
    CB(0.022, 0.042, 0.20, 0.004, DK, 0, -0.054, -0.018, -0.06, 0, 0, 0, S_GRIP),
    ...[0, 1, 2, 3, 4].flatMap((i) => [
      LTH([[0.014, 0], [0.015, 0.052]], 8, 0xc93b32, 0.08, -0.060, -0.032, 0.01 - i * 0.036, 0, 0, 0, 0, S_PAINT),
      LTH([[0.015, 0.052], [0.016, 0.072]], 8, AU, 0.14, -0.060, -0.032, 0.01 - i * 0.036, 0, 0, 0, 0, S_BRASS),
    ]),
    // 立体人体工学胡桃木枪托（告别平板！）
    ...ergoStock(0.15, 0.01, 0.28, S_WOOD, WD, DK),
    // 肋条滚花泵动橙色护木
    CB(0.090, 0.076, 0.22, 0.020, 0xc45a1c, 0, 0, -0.048, -0.32, 0, 0, 0, S_GRIP),
    ...[-0.39, -0.35, -0.31, -0.27, -0.23].map((z) => CB(0.096, 0.058, 0.014, 0.003, DK, 0, 0, -0.048, z, 0, 0, 0, S_GRIP)),
    CB(0.024, 0.044, 0.024, 0.005, 0x7dffb0, 2.1, 0, 0.092, -0.76, 0, 0, 0, S_CRYSTAL),
    ...pistolGrip(0, -0.09, 0.11),
    ...armGrip('pistol', 0, -0.10, 0.12, 0x9e2f28, 'right'),
    ...armGrip('cradle', 0, -0.08, -0.32, 0x9e2f28, 'left'),
  ]);

  // 7. 「深核」40mm 榴弹发射器（彻底增强：通风护筒 + 梯形测距标尺 + 6 巢镂空转轮 + 立体红漆枪托 + 垂直前握把）
  V.launcher = merge([
    LTH([[0.076, 0], [0.072, 0.48], [0.096, 0.54], [0.098, 0.63], [0.078, 0.66]], 14, GM2, 0.02, 0, 0.036, -0.14, -Math.PI / 2, 0, 0, 0, S_STEEL),
    // 炮管加强筋护筒 + 蓝晶充能环 + 黄铜锁紧箍
    ...[-0.26, -0.34, -0.42, -0.50].map((z) => TR(0.082, 0.012, ST, 0, 0, 0.036, z, 0, 0, 0, 12, S_STEEL)),
    TR(0.092, 0.016, 0x4fc3ff, 1.35, 0, 0.036, -0.56, 0, 0, 0, 14, S_CRYSTAL),
    TR(0.088, 0.016, AU, 0.14, 0, 0.036, -0.22, 0, 0, 0, 14, S_BRASS),
    // 顶部可翻折榴弹抛物线梯形标尺
    CB(0.014, 0.10, 0.024, 0.004, ST, 0, -0.034, 0.155, -0.26, 0, 0, 0, S_STEEL),
    CB(0.014, 0.10, 0.024, 0.004, ST, 0, 0.034, 0.155, -0.26, 0, 0, 0, S_STEEL),
    ...[0.125, 0.155, 0.185].map((y) => CB(0.068, 0.010, 0.012, 0.002, 0xffd24a, 1.6, 0, y, -0.26, 0, 0, 0, S_CRYSTAL)),
    // 6 巢带槽转轮弹巢 + 6 发可见 40mm 榴弹（黄铜弹底 + 红头）+ 上下连接钢桥
    CY(0.118, 0.118, 0.20, 12, GM, 0, 0, -0.045, -0.06, Math.PI / 2, 0, 0, S_STEEL),
    TR(0.122, 0.012, AU, 0.12, 0, -0.045, -0.15, 0, 0, 0, 12, S_BRASS),
    TR(0.122, 0.012, AU, 0.12, 0, -0.045, 0.03, 0, 0, 0, 12, S_BRASS),
    ...[0, 1, 2, 3, 4, 5].flatMap((i) => {
      const a = (i / 6) * Math.PI * 2;
      const cx = Math.cos(a) * 0.076, cy = -0.045 + Math.sin(a) * 0.076;
      return [
        CY(0.026, 0.026, 0.218, 8, AU, 0.14, cx, cy, -0.06, Math.PI / 2, 0, 0, S_BRASS),
        SP(0.024, 1, 0xd43828, 0.25, cx, cy, -0.168, 1, 1, 0.8, 0, 0, 0, 0, S_PAINT),
      ];
    }),
    // 红漆厚重后机匣 + 警戒条 + 顶部导轨 + 立体枪托 + 垂直前握把
    CB(0.122, 0.138, 0.22, 0.026, 0x9e2f28, 0, 0, 0.01, 0.13, 0, 0, 0, S_PAINT),
    CB(0.132, 0.032, 0.16, 0.008, 0xd99a20, 0, 0, 0.02, 0.13, 0, 0, 0, S_HAZARD),
    ...rail(0.02, 0.22, 0.088, 0.042),
    ...ergoStock(0.23, 0.01, 0.26, S_PAINT, 0x9e2f28, DK),
    // 垂直前握把
    SEG(0, -0.04, -0.38, 0, -0.155, -0.36, 0.056, DK, 0, 0.062, 8, S_GRIP),
    ...pistolGrip(0, -0.10, 0.12),
    ...armGrip('pistol', 0, -0.11, 0.13, 0x9e2f28, 'right'),
    ...armGrip('pistol', 0, -0.13, -0.37, 0x9e2f28, 'left'),
  ]);

  // 8. LMG 哨戒炮台部署器（彻底重构独立轮廓：硬核工业全息战术蓝图平板 + 立体微缩炮台投影 + 折叠支臂 + 天线！）
  V.sentry = merge([
    // 倾斜面对玩家的硬核重装工业平板外壳 + 四角防撞橡胶护角 + 黄黑警戒边框
    CB(0.32, 0.24, 0.072, 0.018, GM, 0, 0, 0.02, -0.22, -0.32, 0, 0, S_STEEL),
    CB(0.34, 0.036, 0.082, 0.008, 0xd99a20, 0, 0, -0.088, -0.185, -0.32, 0, 0, S_HAZARD),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => CB(0.058, 0.058, 0.088, 0.014, DK, 0, sx * 0.152, 0.02 + sy * 0.108, -0.22 - sy * 0.034, -0.32, 0, 0, S_GRIP))),
    // 工业猩红加固侧框 + 黄铜旋钮与拨码开关
    CB(0.038, 0.18, 0.082, 0.008, 0x9e2f28, 0, -0.168, 0.02, -0.22, -0.32, 0, 0, S_PAINT),
    CB(0.038, 0.18, 0.082, 0.008, 0x9e2f28, 0, 0.168, 0.02, -0.22, -0.32, 0, 0, S_PAINT),
    CY(0.018, 0.018, 0.028, 8, AU, 0.14, 0.125, -0.045, -0.175, Math.PI / 2 - 0.32, 0, 0, S_BRASS),
    CY(0.014, 0.014, 0.026, 8, AU, 0.14, 0.075, -0.045, -0.175, Math.PI / 2 - 0.32, 0, 0, S_BRASS),
    // 内嵌发光青色战术蓝图屏幕 + 立体微缩炮台全息轮廓（屏幕前侧清晰可见！）
    CB(0.24, 0.155, 0.016, 0.004, 0x2aa8e8, 1.55, 0, 0.045, -0.185, -0.32, 0, 0, S_CRYSTAL),
    CB(0.072, 0.042, 0.032, 0.006, 0x9ef8ff, 2.3, 0, 0.068, -0.165, -0.32, 0, 0, S_CRYSTAL),
    SEG(-0.018, 0.072, -0.155, -0.018, 0.082, -0.105, 0.012, 0xc8fbff, 2.4, 0.010, 6, S_CRYSTAL),
    SEG(0.018, 0.072, -0.155, 0.018, 0.082, -0.105, 0.012, 0xc8fbff, 2.4, 0.010, 6, S_CRYSTAL),
    // 背面/前向折叠微缩双联炮台基座 + 电池包 + 可伸缩通讯天线
    CB(0.18, 0.11, 0.14, 0.022, GM2, 0, 0, 0.02, -0.31, 0, 0, 0, S_STEEL),
    LTH([[0.026, 0], [0.024, 0.22], [0.030, 0.25]], 8, ST, 0.04, 0.038, 0.04, -0.36, -Math.PI / 2, 0, 0, 0, S_STEEL),
    LTH([[0.026, 0], [0.024, 0.22], [0.030, 0.25]], 8, ST, 0.04, -0.038, 0.04, -0.36, -Math.PI / 2, 0, 0, 0, S_STEEL),
    LTH([[0.014, 0], [0.010, 0.14], [0.006, 0.24]], 8, ST, 0, -0.13, 0.13, -0.26, -0.2, 0, 0.1, 0, S_STEEL),
    SP(0.015, 1, 0x62f0ff, 2.6, -0.154, 0.362, -0.305, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    ...armGrip('hold', 0.08, -0.08, -0.15, 0x9e2f28, 'right'),
    ...armGrip('hold', -0.08, -0.08, -0.17, 0x9e2f28, 'left'),
  ]);

  // 9. 塑钢平台枪（彻底重做：带钢骨防撞框架的多肋明黄加压泡沫罐 + 液位玻璃管 + 压力表 + 喇叭泡沫喷嘴）
  V.platformgun = merge([
    // 钢骨主架 + 侧面螺栓加固板
    CB(0.152, 0.158, 0.42, 0.028, GM, 0, 0, -0.01, -0.06, 0, 0, 0, S_STEEL),
    CB(0.168, 0.072, 0.34, 0.014, GM2, 0, 0, -0.01, -0.06, 0, 0, 0, S_STEEL),
    ...sideBolts(0.086, [-0.025, 0.025], [-0.20, -0.08, 0.04]),
    // 前置巨型多肋塑钢泡沫加压罐 + 黄铜双端盖 + 三道钢箍 + 透明液位视窗
    LTH([[0.088, -0.18], [0.125, -0.14], [0.132, 0.12], [0.095, 0.18]], 12, 0xd4a432, 0.16, 0, 0.02, -0.38, Math.PI / 2, 0, 0, 0, S_PAINT),
    TR(0.135, 0.014, AU, 0.12, 0, 0.02, -0.48, 0, 0, 0, 12, S_BRASS),
    TR(0.135, 0.014, GM2, 0, 0, 0.02, -0.38, 0, 0, 0, 12, S_STEEL),
    TR(0.135, 0.014, AU, 0.12, 0, 0.02, -0.28, 0, 0, 0, 12, S_BRASS),
    // 顶部警戒护梁 + 双侧钢防撞笼杆 + 蓝色充压模块
    CB(0.24, 0.032, 0.24, 0.008, DK, 0, 0, 0.152, -0.38, 0, 0, 0, S_HAZARD),
    SEG(-0.14, 0.02, -0.20, -0.14, 0.02, -0.54, 0.024, ST, 0, 0.024, 6, S_STEEL),
    SEG(0.14, 0.02, -0.20, 0.14, 0.02, -0.54, 0.024, ST, 0, 0.024, 6, S_STEEL),
    CB(0.124, 0.056, 0.18, 0.014, 0x4fc3ff, 0.95, 0, 0.098, -0.06, 0, 0, 0, S_CRYSTAL),
    ...pressureGauge(-0.088, 0.045, 0.01, -1),
    // 铜导压管 + 宽口径多肋泡沫喷嘴 + 发光奶酪泡沫喷头
    SEG(0.09, 0.04, -0.10, 0.11, 0.08, -0.34, 0.026, AU, 0.1, 0.026, 6, S_BRASS),
    LTH([[0.086, 0], [0.068, 0.08], [0.076, 0.16], [0.108, 0.22], [0.092, 0.25]], 12, ST, 0.05, 0, 0.02, -0.54, -Math.PI / 2, 0, 0, 0, S_STEEL),
    SP(0.068, 1, 0xffe484, 1.5, 0, 0.02, -0.76, 1.15, 0.95, 0.65, 0, 0, 0, 0, S_CRYSTAL),
    ...pistolGrip(0, -0.11, 0.06),
    SEG(0, -0.08, -0.34, 0, -0.17, -0.34, 0.052, DK, 0, 0.056, 8, S_GRIP),
    ...armGrip('pistol', 0, -0.12, 0.07, 0x9e2f28, 'right'),
    ...armGrip('pistol', 0, -0.15, -0.34, 0x9e2f28, 'left'),
  ]);

  // 10. 「铅暴」六管转管机枪（亮钢六管 + 立体螺栓军绿机匣 + 7 节黄铜弹链 + 警戒弹箱 + 链锯提把 + 双实握）
  const barrels = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    barrels.push(LTH([[0.019, -0.38], [0.019, 0.32], [0.025, 0.38]], 8, ST, 0.04, Math.cos(a) * 0.058, Math.sin(a) * 0.058, 0, -Math.PI / 2, 0, 0, 0, S_STEEL));
  }
  barrels.push(
    LTH([[0.098, 0.26], [0.106, 0.30], [0.098, 0.34]], 12, GM, 0, 0, 0, 0, -Math.PI / 2, 0, 0, 0, S_STEEL),
    LTH([[0.098, -0.02], [0.106, 0.02], [0.098, 0.06]], 12, GM2, 0, 0, 0, 0, -Math.PI / 2, 0, 0, 0, S_STEEL),
    LTH([[0.098, -0.28], [0.106, -0.24], [0.098, -0.20]], 12, AU, 0.10, 0, 0, 0, -Math.PI / 2, 0, 0, 0, S_BRASS),
    TR(0.094, 0.016, 0xff9a3c, 1.1, 0, 0, -0.26, 0, 0, 0, 14, S_CRYSTAL)
  );
  V.minigun = {
    body: merge([
      CB(0.215, 0.21, 0.44, 0.042, GM, 0, 0, -0.03, 0.04, 0, 0, 0, S_STEEL),
      CB(0.232, 0.108, 0.34, 0.018, GM2, 0, 0, -0.03, 0.04, 0, 0, 0, S_STEEL),
      ...sideBolts(0.118, [-0.06, 0.01], [-0.10, 0.04, 0.16]),
      PROF([[-0.102, 0], [0.102, 0], [0.074, 0.044], [-0.074, 0.044]], 0.30, 0.012, 0x3a5938, 0.04, 0, 0.075, 0.04, 0, 0, 0, S_PAINT),
      CB(0.022, 0.018, 0.22, 0.004, 0x7ddc6a, 1.5, -0.088, 0.094, 0.04, 0, 0, 0, S_CRYSTAL),
      CB(0.022, 0.018, 0.22, 0.004, 0x7ddc6a, 1.5, 0.088, 0.094, 0.04, 0, 0, 0, S_CRYSTAL),
      ...rail(-0.10, 0.16, 0.124, 0.05),
      ...rivets([-0.08, 0.08], 0.116, [-0.06, 0.04, 0.14], 0.008),
      // 侧面军绿重装弹箱 + 警戒防撞条 + 7 节黄铜弹链
      CB(0.158, 0.215, 0.25, 0.032, 0x334b2e, 0, -0.188, -0.08, 0.02, 0, 0, 0, S_PAINT),
      CB(0.166, 0.042, 0.26, 0.008, 0xd99a20, 0, -0.188, -0.145, 0.02, 0, 0, 0, S_HAZARD),
      ...[0, 1, 2, 3, 4, 5, 6].map((i) => CY(0.011, 0.011, 0.102, 6, AU, 0.18, -0.118, -0.025 + i * 0.011, -0.07 + i * 0.022, 0, 0, Math.PI / 2, S_BRASS)),
      // 前置链锯提把 + 前下承重握把 + 后部重型握把（彻底避开左侧弹箱，零穿模）
      SEG(-0.15, 0.01, -0.24, -0.15, 0.155, -0.24, 0.044, GM2, 0, 0.044, 6, S_STEEL),
      SEG(0.15, 0.01, -0.24, 0.15, 0.155, -0.24, 0.044, GM2, 0, 0.044, 6, S_STEEL),
      SEG(-0.15, 0.155, -0.24, 0.15, 0.155, -0.24, 0.052, DK, 0, 0.052, 8, S_GRIP),
      CB(0.095, 0.048, 0.14, 0.012, DK, 0, 0.02, -0.145, -0.24, 0, 0, 0, S_GRIP),
      ...pistolGrip(0, -0.15, 0.16),
      ...armGrip('pistol', 0, -0.16, 0.17, 0x355233, 'right'),
      ...armGrip('cradle', 0.02, -0.155, -0.24, 0x355233, 'left'),
    ]),
    spin: merge(barrels),
    spinZ: -0.46,
  };

  // 11. 「飓风」制导火箭炮（彻底重构 DRG 标志性 3×3 九联蜂窝多管火箭巢 + 侧挂激光制导舱 + 反射瞄具！）
  const rocketPod = [];
  for (let r = -1; r <= 1; r++) {
    for (let c = -1; c <= 1; c++) {
      const rx = c * 0.068, ry = 0.035 + r * 0.064;
      rocketPod.push(
        LTH([[0.028, 0], [0.028, 0.56], [0.031, 0.59]], 8, ST, 0.02, rx, ry, -0.08, -Math.PI / 2, 0, 0, 0, S_STEEL),
        // 管口微露的制导微型火箭黄铜弹头 + 猩红弹尖
        LTH([[0.021, 0], [0.019, 0.04], [0.004, 0.082]], 6, AU, 0.18, rx, ry, -0.62, -Math.PI / 2, 0, 0, 0, S_BRASS),
        SP(0.010, 1, 0xff4a3a, 1.4, rx, ry, -0.695, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL)
      );
    }
  }
  V.cannon = merge([
    ...rocketPod,
    // 重型军绿八棱蜂窝装甲外罩 + 前部警戒防爆围箍 + 侧面散热孔与螺栓
    CB(0.245, 0.235, 0.44, 0.036, 0x365030, 0, 0, 0.035, -0.28, 0, 0, 0, S_PAINT),
    CB(0.258, 0.248, 0.11, 0.024, 0xd99a20, 0, 0, 0.035, -0.54, 0, 0, 0, S_HAZARD),
    CB(0.225, 0.215, 0.26, 0.032, GM, 0, 0, 0.025, 0.06, 0, 0, 0, S_STEEL),
    ...sideBolts(0.128, [-0.03, 0.09], [-0.42, -0.28, -0.14]),
    // 右侧激光制导指示器吊舱 + 发光绿镜 + 黄铜测距轮
    CB(0.072, 0.096, 0.28, 0.016, GM2, 0, 0.158, 0.02, -0.32, 0, 0, 0, S_STEEL),
    LTH([[0.026, 0], [0.028, 0.05]], 8, AU, 0.15, 0.158, 0.02, -0.46, -Math.PI / 2, 0, 0, 0, S_BRASS),
    SP(0.022, 1, 0x7dff6a, 2.6, 0.158, 0.02, -0.51, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    // 顶部导轨 + 全息反射瞄具 + 尾焰泄压罩 + 双握把
    ...rail(-0.46, 0.10, 0.162, 0.054),
    ...holoSight(0.175, -0.16, 0x7ddc6a),
    LTH([[0.115, 0], [0.095, 0.10], [0.105, 0.13]], 10, GM2, 0, 0, 0.025, 0.18, Math.PI / 2, 0, 0, 0, S_STEEL),
    ...pistolGrip(0, -0.13, 0.08),
    SEG(0, -0.08, -0.36, 0, -0.19, -0.36, 0.056, DK, 0, 0.060, 8, S_GRIP),
    ...armGrip('pistol', 0, -0.14, 0.09, 0x355233, 'right'),
    ...armGrip('pistol', 0, -0.17, -0.36, 0x355233, 'left'),
  ]);

  // 12. 护盾发生器（彻底重构：精密六角工业力场发生盘 + 6 枚放射状黄铜发射鳍 + 3 爪钢笼 + 晶核 + 6 颗能量灯）
  V.shieldgen = merge([
    // 三层台阶六角重钢军绿底盘 + 底部警戒防震环
    LTH([[0.145, -0.058], [0.168, -0.028], [0.172, 0.018], [0.148, 0.055], [0.105, 0.072]], 6, GM, 0, 0, 0, -0.22, 0, 0, 0, 0, S_STEEL),
    LTH([[0.158, -0.048], [0.164, -0.024]], 6, 0xd99a20, 0, 0, 0, -0.22, 0, 0, 0, 0, S_HAZARD),
    LTH([[0.132, 0.048], [0.138, 0.064], [0.098, 0.078]], 6, 0x3a5938, 0.04, 0, 0, -0.22, 0, 0, 0, 0, S_PAINT),
    // 6 枚放射状黄铜力场发射鳍 + 6 颗外圈翠绿状态晶灯
    ...[0, 1, 2, 3, 4, 5].flatMap((i) => {
      const a = (i / 6) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      return [
        CB(0.036, 0.062, 0.068, 0.008, AU, 0.16, ca * 0.168, 0.012, -0.22 + sa * 0.168, 0, -a + Math.PI / 2, 0, S_BRASS),
        SP(0.018, 1, 0x7dff7a, 2.2, ca * 0.148, 0.056, -0.22 + sa * 0.148, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
      ];
    }),
    // 发光能量环 + 中央切面翠绿晶体核心 + 3 道弧形钢制防撞笼条 + 顶部压帽
    TR(0.118, 0.018, 0x7ddc6a, 1.8, 0, 0.048, -0.22, Math.PI / 2, 0, 0, 14, S_CRYSTAL),
    SP(0.082, 2, 0xa8ff99, 2.2, 0, 0.078, -0.22, 1, 0.72, 1, 0, 0, 0, 0, S_CRYSTAL),
    ...[0, 1, 2].map((i) => {
      const a = (i / 3) * Math.PI * 2;
      return SEG(Math.cos(a) * 0.118, 0.058, -0.22 + Math.sin(a) * 0.118, Math.cos(a) * 0.036, 0.132, -0.22 + Math.sin(a) * 0.036, 0.022, ST, 0.04, 0.018, 6, S_STEEL);
    }),
    LTH([[0.044, 0], [0.048, 0.016], [0.028, 0.028]], 6, AU, 0.18, 0, 0.125, -0.22, 0, 0, 0, 0, S_BRASS),
    ...armGrip('hold', 0.02, -0.068, -0.20, 0x355233, 'right'),
  ]);

  // 13. 滑索发射器（彻底重构：外露大号电动钢索卷筒 + 齿轮 + 双导轮 + 双导轨槽 + 倒刺绿晶滑索锚钉鱼叉！）
  V.zipline = merge([
    // 军绿与亮钢双层工业机匣 + 警戒护边 + 螺栓
    CB(0.135, 0.135, 0.44, 0.026, GM, 0, 0, 0, -0.10, 0, 0, 0, S_STEEL),
    PROF([[-0.072, 0], [0.072, 0], [0.052, 0.052], [-0.052, 0.052]], 0.28, 0.012, 0x3d6338, 0.04, 0, 0.068, -0.10, 0, 0, 0, S_PAINT),
    CB(0.145, 0.032, 0.18, 0.008, 0xd99a20, 0, 0, -0.02, -0.12, 0, 0, 0, S_HAZARD),
    ...sideBolts(0.072, [-0.03, 0.03], [-0.24, -0.10, 0.04]),
    // 右侧外露大型电动钢索绞盘（实心钢轴芯 + 黄铜双法兰 + 钢索缠绕层 + 端盖螺栓）
    CY(0.060, 0.060, 0.106, 14, GM, 0, 0.105, -0.04, -0.08, 0, 0, Math.PI / 2, S_STEEL),
    CY(0.022, 0.022, 0.128, 8, AU, 0.18, 0.105, -0.04, -0.08, 0, 0, Math.PI / 2, S_BRASS),
    LTH([[0.088, -0.058], [0.088, -0.042], [0.064, -0.040], [0.064, 0.040], [0.088, 0.042], [0.088, 0.058]], 14, AU, 0.16, 0.105, -0.04, -0.08, 0, 0, Math.PI / 2, 0, S_BRASS),
    ...[-0.028, -0.014, 0, 0.014, 0.028].map((ox) => TR(0.068, 0.009, ST, 0.03, 0.105 + ox, -0.04, -0.08, 0, Math.PI / 2, 0, 14, S_STEEL)),
    ...pressureGauge(-0.072, 0.035, -0.06, -1),
    // 前置双平行钢制鱼叉导轨 + 前双黄铜滑轮 + 上膛的倒刺绿光锚钉鱼叉！
    SEG(-0.048, 0.022, -0.30, -0.048, 0.022, -0.68, 0.026, ST, 0.04, 0.024, 6, S_STEEL),
    SEG(0.048, 0.022, -0.30, 0.048, 0.022, -0.68, 0.026, ST, 0.04, 0.024, 6, S_STEEL),
    CB(0.132, 0.038, 0.042, 0.008, GM2, 0, 0, 0.022, -0.64, 0, 0, 0, S_STEEL),
    CY(0.032, 0.032, 0.028, 10, AU, 0.14, 0, -0.028, -0.58, 0, 0, Math.PI / 2, S_BRASS),
    // 上膛锚钉鱼叉（亮钢箭头 + 4 倒刺 + 绿晶锁定环 + 拉紧钢缆）
    LTH([[0.028, 0], [0.022, 0.16], [0.048, 0.22], [0.004, 0.36]], 6, ST, 0.08, 0, 0.022, -0.54, -Math.PI / 2, 0, 0, 0, S_STEEL),
    ...[0, 1, 2, 3].map((i) => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      return SEG(0, 0.022, -0.76, Math.cos(a) * 0.078, 0.022 + Math.sin(a) * 0.078, -0.66, 0.020, 0x7ddc6a, 0.9, 0.012, 5, S_CRYSTAL);
    }),
    SEG(0.105, -0.01, -0.14, 0, -0.028, -0.58, 0.012, ST, 0.05, 0.012, 5, S_STEEL),
    ...rail(-0.26, 0.04, 0.125, 0.042),
    ...pistolGrip(0, -0.10, 0.06),
    SEG(0, -0.07, -0.30, 0, -0.155, -0.30, 0.048, DK, 0, 0.052, 8, S_GRIP),
    ...armGrip('pistol', 0, -0.11, 0.07, 0x355233, 'right'),
    ...armGrip('pistol', 0, -0.14, -0.30, 0x355233, 'left'),
  ]);

  // 14. 「深核」GK2 突击步枪（穿孔散热护木 + 制退器 + 立体镂空战术枪托 + 全息准镜 + 弹窗斜弹匣 + 双实握）
  V.rifle = merge([
    LTH([[0.026, 0], [0.024, 0.54], [0.032, 0.58]], 10, GM2, 0.02, 0, 0.036, -0.22, -Math.PI / 2, 0, 0, 0, S_STEEL),
    // 精密多室枪口制退器
    CB(0.052, 0.052, 0.115, 0.012, ST, 0.04, 0, 0.036, -0.85, 0, 0, 0, S_STEEL),
    ...[-0.82, -0.86, -0.89].map((z) => CB(0.058, 0.022, 0.014, 0.002, DK, 0, 0, 0.036, z, 0, 0, 0, S_STEEL)),
    // 导气管 + 穿孔战术护木
    LTH([[0.014, 0], [0.014, 0.38]], 8, ST, 0, 0, 0.064, -0.26, -Math.PI / 2, 0, 0, 0, S_STEEL),
    CB(0.088, 0.092, 0.30, 0.020, GM2, 0, 0, 0.018, -0.44, 0, 0, 0, S_STEEL),
    ...[-0.54, -0.48, -0.42, -0.36].map((z) => CB(0.096, 0.026, 0.020, 0.004, DK, 0, 0, 0.024, z, 0, 0, 0, S_STEEL)),
    // 多层亮钢机匣 + 沙金烤漆斜盖 + 黄铜抛壳窗/拉机柄 + 螺栓
    CB(0.094, 0.132, 0.44, 0.022, GM, 0, 0, 0, -0.04, 0, 0, 0, S_STEEL),
    CB(0.104, 0.062, 0.34, 0.010, GM2, 0, 0, -0.01, -0.04, 0, 0, 0, S_STEEL),
    ...sideBolts(0.054, [-0.028, 0.022], [-0.20, -0.06, 0.08]),
    PROF([[-0.048, 0], [0.048, 0], [0.034, 0.042], [-0.034, 0.042]], 0.38, 0.010, 0xd4a234, 0.10, 0, 0.066, -0.08, 0, 0, 0, S_PAINT),
    CB(0.018, 0.030, 0.078, 0.004, AU, 0.14, 0.052, 0.036, -0.02, 0, 0, 0, S_BRASS),
    SEG(0.052, 0.042, -0.14, 0.088, 0.042, -0.14, 0.018, ST, 0.05, 0.022, 6, S_STEEL),
    ...rail(-0.56, 0.12, 0.108, 0.034),
    ...holoSight(0.122, -0.05, 0x58e6ff),
    // 斜插弧形弹匣（带黄铜子弹观察窗）
    CB(0.056, 0.175, 0.086, 0.012, DK, 0, 0, -0.13, -0.18, -0.22, 0, 0, S_GRIP),
    CB(0.062, 0.095, 0.022, 0.004, AU, 0.14, 0, -0.13, -0.18, -0.22, 0, 0, S_BRASS),
    // 立体镂空人体工学战术枪托（彻底告别平板！）
    ...ergoStock(0.18, 0.015, 0.28, S_PAINT, 0x2a4f7c, DK),
    ...pistolGrip(0, -0.10, 0.09),
    ...armGrip('pistol', 0, -0.11, 0.10, 0x255a96, 'right'),
    ...armGrip('cradle', 0, -0.04, -0.42, 0x255a96, 'left'),
  ]);

  // 15. 「拼装」双管霰弹枪（立体雕花胡桃木枪托 + 黄铜托底板 + 双外露击锤 + 折管闭锁杆 + 双扳机 + 双联重管）
  V.boomstick = merge([
    // 左右双联蓝钢重管 + 中央通长肋条 + 前准星 + 双黄铜枪管箍
    LTH([[0.038, 0], [0.035, 0.48], [0.042, 0.54]], 12, GM2, 0.02, 0.040, 0.034, -0.14, -Math.PI / 2, 0, 0, 0, S_STEEL),
    LTH([[0.038, 0], [0.035, 0.48], [0.042, 0.54]], 12, GM2, 0.02, -0.040, 0.034, -0.14, -Math.PI / 2, 0, 0, 0, S_STEEL),
    CB(0.028, 0.022, 0.48, 0.004, ST, 0.04, 0, 0.064, -0.40, 0, 0, 0, S_STEEL),
    SP(0.012, 1, AU, 0.35, 0, 0.082, -0.64, 1, 1, 1, 0, 0, 0, 0, S_BRASS),
    CB(0.162, 0.032, 0.072, 0.008, AU, 0.18, 0, 0.034, -0.56, 0, 0, 0, S_BRASS),
    CB(0.160, 0.028, 0.054, 0.006, AU, 0.16, 0, 0.034, -0.28, 0, 0, 0, S_BRASS),
    // 雕花锻造黄铜 & 亮钢折管机匣 + 顶部开启闭锁杆 + 双外露弧形击锤！
    CB(0.158, 0.096, 0.21, 0.024, GM2, 0, 0, 0.0, -0.08, 0, 0, 0, S_STEEL),
    CB(0.166, 0.046, 0.15, 0.010, AU, 0.20, 0, 0.022, -0.08, 0, 0, 0, S_BRASS),
    ...sideBolts(0.085, [-0.02, 0.02], [-0.14, -0.04]),
    // 双外露击锤 + 顶折管拨杆
    ...[-0.048, 0.048].map((ox) => SEG(ox, 0.038, 0.01, ox, 0.088, 0.045, 0.022, ST, 0.06, 0.018, 6, S_STEEL)),
    SEG(0, 0.054, -0.04, 0.018, 0.072, 0.06, 0.018, AU, 0.16, 0.016, 6, S_BRASS),
    // 双扳机护圈（黄铜）+ 双扳机
    SEG(0, -0.04, -0.06, 0, -0.088, -0.03, 0.018, AU, 0.14, 0.018, 6, S_BRASS),
    SEG(0, -0.088, -0.03, 0, -0.082, 0.06, 0.018, AU, 0.14, 0.018, 6, S_BRASS),
    SEG(0, -0.035, -0.02, 0, -0.072, -0.01, 0.012, ST, 0, 0.010, 5, S_STEEL),
    SEG(0, -0.035, 0.01, 0, -0.072, 0.02, 0.012, ST, 0, 0.010, 5, S_STEEL),
    // 立体雕纹胡桃木托（带黄铜托底板，彻底告别平板！）+ 肋纹胡桃木前护木
    ...ergoStock(0.05, 0.0, 0.28, S_WOOD, WD, AU),
    CB(0.138, 0.066, 0.22, 0.018, WD, 0, 0, -0.018, -0.34, 0, 0, 0, S_WOOD),
    ...[-0.41, -0.37, -0.33, -0.29, -0.25].map((z) => CB(0.146, 0.042, 0.012, 0.003, DK, 0, 0, -0.018, z, 0, 0, 0, S_GRIP)),
    ...armGrip('pistol', 0, -0.035, 0.07, 0x255a96, 'right'),
    ...armGrip('cradle', 0, -0.055, -0.34, 0x255a96, 'left'),
  ]);

  // 16. 抓钩枪（彻底重构：高速气动绞盘机身 + 外露双法兰钢缆卷筒 + 压缩气瓶 + 四爪折叠锯齿钢钩 + 动能蓝晶锥！）
  V.grapple = merge([
    // 侦察蓝与亮钢多层流线气动机身 + 螺栓
    CB(0.112, 0.132, 0.42, 0.026, GM, 0, 0, 0.01, -0.10, 0, 0, 0, S_STEEL),
    PROF([[-0.062, 0], [0.062, 0], [0.044, 0.048], [-0.044, 0.048]], 0.30, 0.012, 0x245e9e, 0.05, 0, 0.072, -0.10, 0, 0, 0, S_PAINT),
    CB(0.074, 0.024, 0.24, 0.006, 0x58e6ff, 1.6, 0, 0.122, -0.10, 0, 0, 0, S_CRYSTAL),
    ...sideBolts(0.060, [-0.02, 0.04], [-0.24, -0.10, 0.04]),
    // 外露高扭矩侧装绞盘卷筒（实心钢轴芯 + 黄铜法兰 + 缠绕钢索 + 压力表）
    CY(0.052, 0.052, 0.096, 14, GM, 0, -0.088, -0.02, -0.10, 0, 0, Math.PI / 2, S_STEEL),
    CY(0.020, 0.020, 0.118, 8, AU, 0.18, -0.088, -0.02, -0.10, 0, 0, Math.PI / 2, S_BRASS),
    LTH([[0.076, -0.052], [0.076, -0.038], [0.054, -0.036], [0.054, 0.036], [0.076, 0.038], [0.076, 0.052]], 14, AU, 0.18, -0.088, -0.02, -0.10, 0, 0, Math.PI / 2, 0, S_BRASS),
    ...[-0.022, -0.008, 0.008, 0.022].map((ox) => TR(0.058, 0.008, ST, 0.04, -0.088 + ox, -0.02, -0.10, 0, Math.PI / 2, 0, 12, S_STEEL)),
    ...pressureGauge(0.060, 0.036, -0.06, 1),
    // 底部压缩气瓶 + 铜气管 + 钢箍
    LTH([[0.01, -0.14], [0.046, -0.11], [0.048, 0.11], [0.01, 0.14]], 10, ST, 0.04, 0, -0.092, -0.18, Math.PI / 2, 0, 0, 0, S_STEEL),
    TR(0.052, 0.009, 0x245e9e, 0, 0, -0.092, -0.24, 0, 0, 0, 10, S_PAINT),
    TR(0.052, 0.009, 0x245e9e, 0, 0, -0.092, -0.12, 0, 0, 0, 10, S_PAINT),
    SEG(0.048, -0.08, -0.22, 0.068, 0.01, -0.28, 0.020, AU, 0.12, 0.020, 6, S_BRASS),
    // 喇叭形发射爪座 + 四爪二节折叠钢钩 + 蓝晶黄铜穿岩尖锥
    LTH([[0.052, 0], [0.066, 0.08], [0.056, 0.11]], 10, GM2, 0, 0, 0.024, -0.30, -Math.PI / 2, 0, 0, 0, S_STEEL),
    ...[0, 1, 2, 3].flatMap((i) => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const ca = Math.cos(a), sa = Math.sin(a);
      return [
        SEG(ca * 0.036, 0.024 + sa * 0.036, -0.38, ca * 0.135, 0.024 + sa * 0.135, -0.50, 0.032, ST, 0.05, 0.022, 6, S_STEEL),
        SEG(ca * 0.135, 0.024 + sa * 0.135, -0.50, ca * 0.095, 0.024 + sa * 0.095, -0.59, 0.022, AU, 0.18, 0.008, 5, S_BRASS),
      ];
    }),
    LTH([[0.048, 0], [0.034, 0.12], [0.004, 0.24]], 6, AU, 0.25, 0, 0.024, -0.38, -Math.PI / 2, 0, 0, 0, S_BRASS),
    TR(0.052, 0.010, 0x58e6ff, 2.0, 0, 0.024, -0.42, 0, 0, 0, 12, S_CRYSTAL),
    ...pistolGrip(0, -0.09, 0.04),
    ...armGrip('pistol', 0, -0.10, 0.05, 0x255a96, 'right'),
  ]);

  // 17. 高能照明弹枪（彻底重构：重型折管黄铜粗炮管 + 穿孔散热罩 + 侧挂 3 发发光备用照明弹 + 折叠机械瞄具 + 护圈握把！）
  V.flaregun = merge([
    // 重装安全橙与亮钢分体机匣 + 折管黄铜铰链 + 顶锁拨杆 + 警戒饰条
    CB(0.098, 0.128, 0.28, 0.022, 0xc9741c, 0.06, 0, 0, -0.06, 0, 0, 0, S_PAINT),
    CB(0.108, 0.056, 0.20, 0.010, GM2, 0, 0, -0.024, -0.06, 0, 0, 0, S_STEEL),
    CB(0.112, 0.026, 0.12, 0.006, 0xd99a20, 0, 0, 0.042, -0.04, 0, 0, 0, S_HAZARD),
    CY(0.024, 0.024, 0.118, 10, AU, 0.16, 0, -0.032, -0.20, 0, 0, Math.PI / 2, S_BRASS),
    SEG(0, 0.068, 0.02, 0, 0.092, 0.08, 0.022, ST, 0.05, 0.018, 6, S_STEEL),
    // 左侧 3 发备用高能照明弹挂架（发光弹头 + 黄铜弹底）
    CB(0.020, 0.048, 0.15, 0.004, DK, 0, -0.056, 0.0, -0.07, 0, 0, 0, S_GRIP),
    ...[0, 1, 2].flatMap((i) => [
      LTH([[0.016, 0], [0.016, 0.052]], 8, 0x9ee8ff, 1.4, -0.066, -0.028, -0.01 - i * 0.042, 0, 0, 0, 0, S_CRYSTAL),
      LTH([[0.017, 0.052], [0.018, 0.074]], 8, AU, 0.16, -0.066, -0.028, -0.01 - i * 0.042, 0, 0, 0, 0, S_BRASS),
    ]),
    // 厚重八棱黄铜主炮管 + 3 道散热钢箍 + 喇叭防火口 + 膛内待发强光照明弹头 + 折叠瞄具
    LTH([[0.048, 0], [0.045, 0.24], [0.060, 0.30], [0.064, 0.35], [0.052, 0.37]], 10, AU, 0.16, 0, 0.028, -0.18, -Math.PI / 2, 0, 0, 0, S_BRASS),
    ...[-0.25, -0.33, -0.41].map((z) => TR(0.052, 0.010, GM2, 0, 0, 0.028, z, 0, 0, 0, 10, S_STEEL)),
    SP(0.036, 1, 0xd8f4ff, 2.6, 0, 0.028, -0.54, 1, 1, 0.8, 0, 0, 0, 0, S_CRYSTAL),
    CB(0.048, 0.048, 0.014, 0.004, ST, 0.04, 0, 0.095, -0.16, 0, 0, 0, S_STEEL),
    CB(0.016, 0.034, 0.026, 0.004, ST, 0.04, 0, 0.096, -0.48, 0, 0, 0, S_STEEL),
    SP(0.010, 1, 0x7dffb0, 2.2, 0, 0.116, -0.48, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    ...pistolGrip(0, -0.09, 0.02),
    ...armGrip('pistol', 0, -0.10, 0.03, 0x255a96, 'right'),
  ]);

  // 18. 破片手雷（彻底重构：10 棱菠萝破片分节雷体 + 中央钢带 + 黄铜引信颈 + 弯曲保险握片 + 拉环 + 紧握护手！）
  V.grenade = merge([
    LTH([[0.042, -0.088], [0.076, -0.058], [0.086, 0.0], [0.076, 0.058], [0.044, 0.088]], 10, 0x455830, 0, 0, 0, -0.16, 0, 0, 0, 0, S_PAINT),
    // 3 道破片刻槽箍环 + 纵向 5 根加强筋
    TR(0.085, 0.010, GM2, 0, 0, 0.0, -0.16, Math.PI / 2, 0, 0, 12, S_STEEL),
    TR(0.076, 0.008, DK, 0, 0, 0.044, -0.16, Math.PI / 2, 0, 0, 12, S_STEEL),
    TR(0.076, 0.008, DK, 0, 0, -0.044, -0.16, Math.PI / 2, 0, 0, 12, S_STEEL),
    ...[0, 1, 2, 3, 4].map((i) => TR(0.082, 0.007, 0x354424, 0, 0, 0, -0.16, 0, (i / 5) * Math.PI, 0, 12, S_PAINT)),
    // 黄铜引信螺纹颈 + 保险握片（Spoon Lever）+ 黄铜拉环 + 顶部闪烁红灯
    LTH([[0.040, 0], [0.036, 0.036], [0.044, 0.046]], 10, AU, 0.16, 0, 0.086, -0.16, 0, 0, 0, 0, S_BRASS),
    SP(0.028, 1, 0xff4a3a, 3.0, 0, 0.138, -0.16, 1, 0.8, 1, 0, 0, 0, 0, S_CRYSTAL),
    SEG(0.032, 0.122, -0.16, 0.098, 0.092, -0.16, 0.022, ST, 0.05, 0.020, 6, S_STEEL),
    SEG(0.098, 0.092, -0.16, 0.106, -0.038, -0.16, 0.020, ST, 0.05, 0.018, 6, S_STEEL),
    TR(0.032, 0.006, AU, 0.22, -0.056, 0.108, -0.16, 0, 0, 0.3, 12, S_BRASS),
    // 矮人右手直接包紧手雷下半部（零悬空！）
    ...armGrip('hold', 0.01, -0.032, -0.145, 0x4c5362, 'right'),
  ]);

  // 19. 高能照明弹（彻底重构：八棱重装甲防撞护笼化学荧光棒 + 双钢防震端帽 + 4 柱护笼 + 挂钩 + 拉环 + 紧握护手！）
  V.flare = merge([
    // 内部高亮六棱荧光晶体灯芯
    LTH([[0.024, -0.105], [0.028, 0.0], [0.024, 0.105]], 6, 0xff6b3a, 2.1, 0, 0, -0.18, Math.PI / 2, 0, 0, 0, S_CRYSTAL),
    // 前后八棱重钢防撞端帽 + 黄黑警戒饰环 + 黄铜击发底帽
    LTH([[0.036, 0], [0.040, 0.036], [0.032, 0.052]], 8, GM2, 0.02, 0, 0, -0.28, -Math.PI / 2, 0, 0, 0, S_STEEL),
    LTH([[0.036, 0], [0.040, 0.036], [0.034, 0.052]], 8, GM2, 0.02, 0, 0, -0.08, Math.PI / 2, 0, 0, 0, S_STEEL),
    TR(0.039, 0.008, 0xd99a20, 0, 0, 0, -0.105, 0, 0, 0, 10, S_HAZARD),
    LTH([[0.028, 0], [0.028, 0.022], [0.020, 0.028]], 8, AU, 0.18, 0, 0, -0.03, Math.PI / 2, 0, 0, 0, S_BRASS),
    TR(0.022, 0.005, AU, 0.2, 0, 0.01, -0.002, 0, Math.PI / 2, 0, 10, S_BRASS),
    // 4 根纵向钢制防碎保护笼条 + 中央透明加固环 + 侧背夹
    ...[0, 1, 2, 3].map((i) => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const ca = Math.cos(a) * 0.036, sa = Math.sin(a) * 0.036;
      return SEG(ca, sa, -0.08, ca, sa, -0.28, 0.010, ST, 0.05, 0.010, 5, S_STEEL);
    }),
    TR(0.037, 0.007, GM, 0, 0, 0, -0.18, 0, 0, 0, 10, S_STEEL),
    CB(0.012, 0.018, 0.14, 0.003, ST, 0.04, 0.042, 0, -0.16, 0, 0, 0, S_STEEL),
    // 矮人右手紧握照明弹后握段（零悬空、完整露出高亮护笼晶芯！）
    ...armGrip('hold', 0.01, -0.028, -0.108, 0x4c5362, 'right'),
  ]);
  return V;
}

// ---------- 15 款精工多面体手雷、部署装置与投射物 ----------
export function buildProjectiles() {
  const seg6 = [0, 1, 2, 3, 4, 5];
  return {
    // 1. 破片手雷：菠萝刻槽弹壳 + 双钢箍 + 保险握片 + 黄铜拉环 + 红色闪光引信
    grenade: merge([
      LTH([[0.06, -0.15], [0.13, -0.10], [0.145, 0.0], [0.125, 0.10], [0.07, 0.14]], 10, 0x485a30, 0, 0, 0, 0, 0, 0, 0, 0, S_PAINT),
      TR(0.142, 0.018, DK, 0, 0, 0.02, 0, Math.PI / 2, 0, 0, 12, S_STEEL),
      TR(0.132, 0.016, DK, 0, 0, -0.06, 0, Math.PI / 2, 0, 0, 12, S_STEEL),
      CY(0.048, 0.056, 0.07, 8, GM2, 0, 0, 0.15, 0, 0, 0, 0, S_STEEL),
      CB(0.028, 0.16, 0.044, 0.006, ST, 0, 0.12, 0.08, 0, 0, 0, -0.22, S_STEEL),
      TR(0.044, 0.010, AU, 0.1, -0.075, 0.17, 0, 0, Math.PI / 2, 0, 10, S_BRASS),
      SP(0.044, 1, 0xff4a3a, 3.0, 0, 0.20, 0, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    ]),
    // 2. 高爆火箭弹/榴弹：铜质引信鼻锥 + 钢制弹体 + 警戒环 + 4片十字尾翼 + 炽热喷口
    rocket: merge([
      LTH([[0.058, -0.24], [0.082, -0.14], [0.082, 0.16], [0.062, 0.28], [0.004, 0.44]], 10, GM, 0, 0, 0, 0, Math.PI / 2, 0, 0, 0, S_STEEL),
      LTH([[0.064, 0.26], [0.044, 0.36], [0.004, 0.45]], 10, AU, 0.1, 0, 0, 0, Math.PI / 2, 0, 0, 0, S_BRASS),
      TR(0.084, 0.014, AU, 0, 0, 0, 0.06, 0, 0, 0, 10, S_HAZARD),
      ...[0, 1, 2, 3].map((i) => {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        return PROF([[0, 0], [0.09, -0.06], [0.09, 0.07], [0, 0.12]], 0.018, 0.004, DK, 0, Math.cos(a) * 0.068, Math.sin(a) * 0.068, -0.18, 0, Math.PI / 2, a, S_STEEL);
      }),
      SP(0.072, 1, 0xffe066, 3.2, 0, 0, -0.27, 1, 1, 1.35, 0, 0, 0, 0, S_CRYSTAL),
    ]),
    // 3. 穿刺冰矛：真半透明多棱寒冰主枪刃 + 冰晶护翼 + 尾随霜刺
    icespear: merge([
      LTH([[0.004, -0.36], [0.062, -0.16], [0.098, 0.08], [0.068, 0.30], [0.004, 0.56]], 6, 0x3ec8ff, 0.42, 0, 0, 0, Math.PI / 2, 0, 0, 0, S_CRYSTAL),
      ...[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return LTH([[0.042, 0], [0.028, 0.14], [0.004, 0.26]], 5, 0x7ae2ff, 0.48, Math.cos(a) * 0.06, Math.sin(a) * 0.06, -0.08, Math.PI / 2 + Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25, 0, S_CRYSTAL);
      }),
      TR(0.09, 0.018, 0x9ef2ff, 0.58, 0, 0, 0.04, 0, 0, 0, 6, S_CRYSTAL),
    ]),
    // 4. 异虫酸液球：湿润半透绿酸主毒核 + 4颗伴生飞溅酸液泡
    acid: merge([
      SP(0.20, 2, 0x4ec418, 0.58, 0, 0, 0, 1.05, 0.94, 1.12, 0, 0, 0, 0.032, S_CRYSTAL),
      SP(0.11, 1, 0x9ef038, 0.85, 0.12, 0.08, 0.06, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
      SP(0.085, 1, 0x86e02c, 0.78, -0.14, -0.05, 0.09, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
      SP(0.075, 1, 0xbcf852, 0.92, 0.04, -0.12, -0.12, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
      SP(0.065, 1, 0x6ed422, 0.72, -0.08, 0.13, -0.08, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    ]),
    // 5. 异虫蛛网球：深紫粘液核 + 双正交丝网能量环 + 粘丝滴
    web: merge([
      SP(0.17, 2, 0x8a34d8, 0.65, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0.02, S_CRYSTAL),
      TR(0.24, 0.024, 0xd87aff, 0.85, 0, 0, 0, Math.PI / 2, 0.35, 0, 14, S_CRYSTAL),
      TR(0.22, 0.020, 0xb85cff, 0.80, 0, 0, 0, 0.35, 0.55, 0, 14, S_CRYSTAL),
      SP(0.06, 1, 0xe8a8ff, 1.05, 0.19, 0.08, 0.08, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
      SP(0.055, 1, 0xe8a8ff, 1.05, -0.18, -0.09, -0.06, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    ]),
    // 6. 凝固汽油团：炽橙熔核 + 多瓣翻涌火球 + 飞溅火星滴
    fire: merge([
      SP(0.24, 2, 0xe6480c, 0.82, 0, 0, 0, 1.08, 0.92, 1.12, 0, 0, 0, 0.04, S_CRYSTAL),
      SP(0.14, 1, 0xffaa24, 1.15, 0.10, 0.08, 0.08, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
      SP(0.11, 1, 0xff7818, 0.96, -0.14, -0.06, 0.10, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
      SP(0.085, 1, 0xffd24a, 1.25, -0.06, 0.14, -0.12, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
    ]),
    // 7. 高能照明弹（DRG 标志性六棱护笼荧光棒：双端枪钢六角端盖 + 3根护栏钢骨 + 高亮晶芯）
    flare: merge([
      LTH([[0.044, -0.13], [0.048, 0], [0.044, 0.13]], 6, 0xffffff, 3.6, 0, 0, 0, Math.PI / 2, 0, 0, 0, S_CRYSTAL),
      LTH([[0.058, -0.17], [0.060, -0.11], [0.050, -0.10]], 6, GM, 0, 0, 0, 0, Math.PI / 2, 0, 0, 0, S_STEEL),
      LTH([[0.050, 0.10], [0.060, 0.11], [0.058, 0.17]], 6, GM, 0, 0, 0, 0, Math.PI / 2, 0, 0, 0, S_STEEL),
      ...[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return SEG(Math.cos(a) * 0.054, Math.sin(a) * 0.054, -0.13, Math.cos(a) * 0.054, Math.sin(a) * 0.054, 0.13, 0.014, DK, 0, 0.014, 5, S_STEEL);
      }),
    ]),
    // 8. 钻机手冲击飞斧（双面大胡子动能战斧 + 铆钉斧套 + 防滑战术握柄 + 尾环 + 电蓝等离子刃缘）
    axe: merge([
      // 倒角钢柄与橡胶缠柄 + 尾锤
      CB(0.046, 0.44, 0.036, 0.008, GM2, 0, 0, -0.02, 0, 0, 0, 0, S_STEEL),
      CB(0.054, 0.18, 0.044, 0.010, DK, 0, 0, -0.14, 0, 0, 0, 0, S_GRIP),
      CB(0.064, 0.042, 0.052, 0.008, AU, 0.1, 0, -0.24, 0, 0, 0, 0, S_BRASS),
      TR(0.032, 0.008, ST, 0, 0, -0.27, 0, 0, 0, 0, 10, S_STEEL),
      // 铆钉重钢斧颈套
      CB(0.092, 0.14, 0.062, 0.012, GM, 0, 0, 0.14, 0, 0, 0, 0, S_STEEL),
      CB(0.072, 0.06, 0.072, 0.008, AU, 0, 0, 0.14, 0, 0, 0, 0, S_HAZARD),
      // 双翼胡须战斧刃体 + 发光等离子刃口
      ...[-1, 1].flatMap((s) => [
        PROF([[s * 0.04, 0.08], [s * 0.19, 0.02], [s * 0.22, 0.16], [s * 0.17, 0.26], [s * 0.04, 0.20]], 0.032, 0.008, ST, 0.12, 0, 0, 0, 0, 0, 0, S_STEEL),
        PROF([[s * 0.175, 0.01], [s * 0.235, 0.06], [s * 0.248, 0.16], [s * 0.198, 0.27], [s * 0.165, 0.25], [s * 0.208, 0.15]], 0.020, 0.005, 0x8ef2ff, 1.75, 0, 0, 0, 0, 0, 0, S_CRYSTAL),
      ]),
      // 斧顶穿刺尖钉
      CN(0.036, 0.10, 6, ST, 0.1, 0, 0.26, 0, 0, 0, 0, S_STEEL),
    ]),
    // 9. 工程师全息诱饵雷：六角投射基盘 + 4片折翼天线 + 黄铜灯环 + 蓝光核心与双全息环
    lure: merge([
      LTH([[0.17, -0.06], [0.19, 0.0], [0.15, 0.05], [0.09, 0.07]], 8, GM, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
      TR(0.14, 0.018, AU, 0.1, 0, 0.05, 0, Math.PI / 2, 0, 0, 12, S_BRASS),
      SP(0.11, 2, 0x62eeff, 2.8, 0, 0.11, 0, 1, 0.9, 1, 0, 0, 0, 0, S_CRYSTAL),
      TR(0.22, 0.020, 0x58e6ff, 2.3, 0, 0.12, 0, Math.PI / 2, 0.22, 0, 14, S_CRYSTAL),
      TR(0.17, 0.016, 0xb8f8ff, 2.4, 0, 0.17, 0, Math.PI / 2, -0.25, 0, 14, S_CRYSTAL),
      ...[0, 1, 2, 3].map((i) => {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        return CB(0.044, 0.12, 0.08, 0.008, DK, 0, Math.cos(a) * 0.16, 0.04, Math.sin(a) * 0.16, 0, -a, 0.35, S_PAINT);
      }),
    ]),
    // 10. 侦察兵 IFG 减速立场雷：三翼工业力场罐 + 铜质感应双环 + 金光重力核
    ifg: merge([
      LTH([[0.09, -0.14], [0.11, -0.08], [0.11, 0.08], [0.09, 0.14]], 8, GM, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
      SP(0.105, 2, 0xffe266, 2.9, 0, 0, 0, 1, 1.1, 1, 0, 0, 0, 0, S_CRYSTAL),
      TR(0.19, 0.020, 0xffd24a, 2.4, 0, 0, 0, 0.35, 0, 0, 14, S_CRYSTAL),
      TR(0.19, 0.018, AU, 0.6, 0, 0, 0, -0.35, Math.PI / 2, 0, 14, S_BRASS),
      ...[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return CB(0.036, 0.20, 0.08, 0.006, 0x315d80, 0, Math.cos(a) * 0.13, 0, Math.sin(a) * 0.13, 0, -a, 0, S_PAINT);
      }),
    ]),
    // 11. 枪手护盾发生器核心：六角重装护盾盘 + 6个防撞护耳 + 翠绿电磁线圈 + 高亮等离子发生穹顶
    shield: merge([
      LTH([[0.21, -0.06], [0.23, 0.0], [0.19, 0.06], [0.12, 0.09]], 6, 0x3b5842, 0, 0, 0, 0, 0, 0, 0, 0, S_PAINT),
      TR(0.19, 0.022, AU, 0.12, 0, 0.04, 0, Math.PI / 2, 0, 0, 12, S_BRASS),
      SP(0.13, 2, 0x7eff82, 2.8, 0, 0.11, 0, 1.05, 0.85, 1.05, 0, 0, 0, 0, S_CRYSTAL),
      TR(0.23, 0.020, 0x7dff98, 2.35, 0, 0.10, 0, Math.PI / 2, 0, 0, 14, S_CRYSTAL),
      ...seg6.map((i) => {
        const a = (i / 6) * Math.PI * 2;
        return CB(0.065, 0.075, 0.075, 0.012, DK, 0, Math.cos(a) * 0.21, 0.01, Math.sin(a) * 0.21, 0, -a, 0, S_STEEL);
      }),
    ]),
    // 12. 塑钢泡沫平台弹：带黄铜压环的发泡弹壳 + 蜂窝膨胀黄奶酪泡沫帽
    platform: merge([
      LTH([[0.17, -0.08], [0.19, -0.02], [0.16, 0.02]], 10, GM, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
      TR(0.185, 0.020, AU, 0.08, 0, -0.02, 0, Math.PI / 2, 0, 0, 12, S_BRASS),
      SP(0.19, 2, 0xf2c444, 1.15, 0, 0.04, 0, 1.18, 0.56, 1.18, 0, 0, 0, 0.024, S_PAINT),
      SP(0.085, 1, 0xffe478, 1.5, 0.10, 0.08, 0.07, 1, 0.72, 1, 0, 0, 0, 0, S_PAINT),
      SP(0.075, 1, 0xffe478, 1.5, -0.11, 0.07, -0.06, 1, 0.72, 1, 0, 0, 0, 0, S_PAINT),
    ]),
    // 13. C4 炸药包（部署态）：双军绿炸药砖 + 钢绑带 + 黄黑警示牌 + 黄铜框引爆模块 + 红灯与短天线
    satchel: merge([
      CB(0.36, 0.16, 0.28, 0.032, 0x45562e, 0, 0, 0, 0, 0, 0, 0, S_PAINT),
      CB(0.38, 0.06, 0.30, 0.012, AU, 0, 0, -0.055, 0, 0, 0, 0, S_HAZARD),
      // 两条重钢捆扎束带
      CB(0.042, 0.185, 0.31, 0.008, DK, 0, -0.10, 0, 0, 0, 0, 0, S_STEEL),
      CB(0.042, 0.185, 0.31, 0.008, DK, 0, 0.10, 0, 0, 0, 0, 0, S_STEEL),
      // 中央黄铜框起爆器 + 闪烁高能红灯 + 短天线
      CB(0.15, 0.065, 0.15, 0.014, GM2, 0, 0, 0.10, 0, 0, 0, 0, S_STEEL),
      TR(0.068, 0.014, AU, 0.12, 0, 0.135, 0, Math.PI / 2, 0, 0, 10, S_BRASS),
      SP(0.058, 1, 0xff3b30, 3.6, 0, 0.145, 0, 1, 0.85, 1, 0, 0, 0, 0, S_CRYSTAL),
      SEG(0.12, 0.08, -0.09, 0.14, 0.24, -0.10, 0.018, ST, 0, 0.010, 5, S_STEEL),
    ]),
    // 14. 滑索锚钉：倒刺重钢岩钉鱼叉 + 双折翼锁爪 + 钢索挂环 + 绿光锁定环
    zipanchor: merge([
      LTH([[0.075, -0.06], [0.068, 0.08], [0.044, 0.20], [0.004, 0.34]], 6, ST, 0.15, 0, 0, 0, -Math.PI / 2, 0, 0, 0, S_STEEL),
      TR(0.082, 0.020, 0x7dff8a, 2.2, 0, 0, -0.06, 0, 0, 0, 10, S_CRYSTAL),
      TR(0.064, 0.016, AU, 0.1, 0, 0, 0.10, 0, Math.PI / 2, 0, 10, S_BRASS),
      ...[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return PROF([[0, 0], [0.11, -0.09], [0.07, -0.01], [0, 0.08]], 0.022, 0.005, GM, 0, Math.cos(a) * 0.05, Math.sin(a) * 0.05, -0.14, 0, Math.PI / 2, a, S_STEEL);
      }),
    ]),
    // 15. 集束子母弹：六角破片子雷 + 警戒环 + 4片微型稳定翼 + 橙亮高爆核
    bomblet: merge([
      LTH([[0.085, -0.09], [0.115, 0.0], [0.085, 0.09]], 6, 0x454e5e, 0, 0, 0, 0, 0, 0, 0, 0, S_STEEL),
      TR(0.114, 0.016, AU, 0, 0, 0, 0, Math.PI / 2, 0, 0, 10, S_HAZARD),
      SP(0.072, 1, 0xff9a28, 2.8, 0, 0.09, 0, 1, 0.72, 1, 0, 0, 0, 0, S_CRYSTAL),
      SP(0.064, 1, 0xffaa3a, 2.6, 0, -0.09, 0, 1, 0.72, 1, 0, 0, 0, 0, S_CRYSTAL),
      ...[0, 1, 2, 3].map((i) => {
        const a = (i * Math.PI) / 2;
        return CB(0.024, 0.09, 0.06, 0.005, DK, 0, Math.cos(a) * 0.11, 0, Math.sin(a) * 0.11, 0, -a, 0, S_STEEL);
      }),
    ]),
  };
}

// ---------- 四职业精雕重甲矮人角色（告别乐高方块！流线车削胸甲 + 弧形叠片肩甲 + 五股编织大胡子 + 金属环 + 真实护膝重靴） ----------
const dwarfProfiles = {
  driller:  { coat: 0xa65928, trim: 0x34312d, lens: 0xe4a257, skin: 0xb77951, beard: 0x573522, build: 1.06, helm: 1.06, beardDrop: 0.094 },
  engineer: { coat: 0x873f36, trim: 0x303842, lens: 0x9dcbd5, skin: 0xc08c64, beard: 0x7d442e, build: 0.98, helm: 1.01, beardDrop: 0.048 },
  gunner:   { coat: 0x3d5842, trim: 0x303730, lens: 0xa5ca9a, skin: 0xa66e50, beard: 0x39312e, build: 1.14, helm: 1.07, beardDrop: 0.078 },
  scout:    { coat: 0x315d80, trim: 0x293744, lens: 0x7cc1d0, skin: 0xc99670, beard: 0x795133, build: 0.90, helm: 0.96, beardDrop: 0.027 },
};

function dwarfHand(pose, side, wrist, rotation, scale = 1.20) {
  return prep(placeGlove(pose, side, wrist, rotation, scale), 0x454941, 0, 0, 0.01, S_GRIP);
}

export function buildDwarf(clsId = 'driller') {
  const profile = dwarfProfiles[clsId] || dwarfProfiles.driller;
  const { coat, trim, lens, skin, beard, build, helm, beardDrop } = profile;

  // Broad chest, narrower waist, higher armpits. The surface continues under the shoulder joints.
  const torso = [
    [0,0.48,0.01,0.140,0.095], [0,0.53,0.01,0.235,0.152],
    [0,0.63,0.01,0.226,0.149], [0,0.75,0.01,0.248,0.170],
    [0,0.89,0.012,0.305,0.196], [0,0.98,0.018,0.315,0.180],
    [0,1.05,0.025,0.274,0.149], [0,1.105,0.024,0.198,0.116],
    [0,1.15,0.008,0.116,0.091], [0,1.19,0,0.107,0.087],
  ].map(([x, y, z, w, d]) => [x, y, z, w * build, d]);
  const coatMesh = wearable(torso, coat, S_SKIN, 26, 0.74, (p, theta) => {
    p.z -= Math.max(0, Math.sin(theta)) * 0.020 * Math.exp(-Math.pow((p.y - 0.93) / 0.12, 2));
  });
  const clothColor = coatMesh.getAttribute('color');
  const clothPos = coatMesh.getAttribute('position');
  const accent = new THREE.Color(trim);
  for (let i = 0; i < clothPos.count; i++) {
    const x = clothPos.getX(i), y = clothPos.getY(i), z = clothPos.getZ(i);
    const straps = Math.abs(Math.abs(x) - (0.103 + 0.16 * (y - 0.77)));
    const harness = (1 - THREE.MathUtils.smoothstep(straps, 0.030, 0.075))
      * THREE.MathUtils.smoothstep(y, 0.66, 0.79)
      * (1 - THREE.MathUtils.smoothstep(z, -0.11, 0));
    const belt = 1 - THREE.MathUtils.smoothstep(y, 0.59, 0.68);
    const neck = THREE.MathUtils.smoothstep(y, 1.065, 1.15);
    const tint = Math.max(belt * 0.92, harness * 0.65, neck * 0.78);
    clothColor.setXYZ(i,
      THREE.MathUtils.lerp(clothColor.getX(i), accent.r, tint),
      THREE.MathUtils.lerp(clothColor.getY(i), accent.g, tint),
      THREE.MathUtils.lerp(clothColor.getZ(i), accent.b, tint));
  }

  const head = wearable([
    [0,1.145,-0.032,0.080,0.061], [0,1.18,-0.048,0.104,0.101],
    [0,1.222,-0.052,0.132,0.127], [0,1.266,-0.044,0.150,0.144],
    [0,1.296,-0.035,0.160,0.154], [0,1.324,-0.026,0.169,0.156],
    [0,1.354,-0.015,0.174,0.159], [0,1.396,0.003,0.174,0.159],
    [0,1.458,0.010,0.155,0.140], [0,1.508,0.017,0.082,0.092],
  ], skin, S_SKIN, 32, 0.88, (p, theta) => {
    const front = Math.max(0, Math.sin(theta));
    const bridge = Math.exp(-Math.pow((p.y - 1.310) / 0.043, 2) - Math.pow(p.x / 0.048, 2));
    const cheek = Math.exp(-Math.pow((p.y - 1.28) / 0.056, 2) - Math.pow((Math.abs(p.x) - 0.087) / 0.036, 2));
    p.z -= front * (0.056 * bridge + 0.016 * cheek);
  });
  const whiskers = wearable([
    [-0.022,1.10-beardDrop,-0.133,0.026,0.018], [-0.015,1.137-beardDrop*0.7,-0.151,0.076,0.049],
    [0,1.158-beardDrop*0.46,-0.157,0.105,0.070], [0,1.194,-0.130,0.130,0.092],
    [0,1.229,-0.112,0.143,0.107], [0,1.262,-0.099,0.143,0.091], [0,1.282,-0.091,0.140,0.064],
  ], beard, S_WOOD, 28, 0.88, (p, theta) => {
    const front = Math.max(0, Math.sin(theta));
    p.z -= front * (0.006 * Math.cos(p.x * 118 + p.y * 25) + 0.007 * Math.sin(p.x * 64 - p.y * 30));
    const contour = Math.abs(Math.cos(theta));
    const lower = 1 - THREE.MathUtils.smoothstep(p.y, 1.10, 1.19);
    const square = clsId === 'gunner' || clsId === 'engineer';
    if (square) p.x *= 1 + lower * (clsId === 'gunner' ? 0.65 : 0.40);
    p.y += (square ? 0.018 : 0.043) * contour + 0.006 * Math.sin(theta * 5);
  });

  const helmet = [
    [0,1.389,0.028,0.173,0.172], [0,1.420,0.020,0.195,0.188],
    [0,1.457,0.024,0.201,0.200], [0,1.506,0.028,0.196,0.185],
    [0,1.554,0.032,0.168,0.163], [0,1.593,0.037,0.112,0.120],
    [0,1.611,0.039,0.046,0.052],
  ].map(([x,y,z,w,d]) => [x, y + (y - 1.42) * (helm - 1), z, w * helm, d * helm]);
  const glassZ = -0.218 * helm;
  const visorArch = clsId === 'scout' ? 0.024 : clsId === 'driller' ? 0.004 : 0.014;
  const bodyParts = [
    coatMesh, head, whiskers,
    wearable(helmet, coat, S_PAINT, 28, 0.82, (p, theta) => {
      const front = Math.max(0, Math.sin(theta));
      const side = Math.abs(Math.cos(theta));
      p.y -= (1 - front) * Math.max(0, 1.47 - p.y) * 0.98;
      if (clsId === 'driller') {
        p.z -= 0.033 * front * Math.exp(-Math.pow((p.y - 1.438) / 0.029, 2));
      } else if (clsId === 'gunner') {
        p.y -= 0.043 * side * Math.exp(-Math.pow((p.y - 1.37) / 0.074, 2));
        p.x *= 1 + 0.075 * side;
      } else if (clsId === 'scout') {
        p.z += 0.058 * THREE.MathUtils.smoothstep(p.y, 1.415, 1.62);
        p.y += 0.038 * front * (1 - THREE.MathUtils.smoothstep(p.y, 1.43, 1.54));
      }
    }),
    prep(visor(0.186 * helm, 1.391, glassZ, 0.057, visorArch), trim, 0, 0, 0.02, S_GRIP),
    prep(visor(0.163 * helm, 1.393, glassZ - 0.010, 0.037, visorArch), 0x263744, 0.09, 0, 0.015, S_PAINT),
    prep(visor(0.140 * helm, 1.409, glassZ - 0.015, 0.006, visorArch), lens, 0.40, 0, 0.008, S_CRYSTAL),
    // A shaped pack follows the shoulder blades.
    wearable([
      [0,0.67,0.166,0.095,0.052], [0,0.725,0.213,0.160,0.088],
      [0,0.94,0.235,0.185,0.120], [0,1.04,0.202,0.148,0.108], [0,1.075,0.173,0.095,0.058],
    ], trim, S_PAINT, 20, 0.58),
  ];
  if (clsId === 'engineer') {
    bodyParts.push(prep(visor(0.014, 1.391, glassZ - 0.023, 0.048, 0), trim, 0, 0, 0.01, S_GRIP));
  }

  const makeLeg = (side) => {
    const x = side * 0.149;
    const sides = 24;
    const leg = wearable([
      [x+side*0.025,-0.555,0,0.101,0.087],
      [x+side*0.025,-0.532,0,0.109,0.095],
      [x+side*0.024,-0.504,0,0.105,0.090],
      [x+side*0.023,-0.464,0,0.089,0.076],
      [x+side*0.023,-0.411,0,0.080,0.078],
      [x+side*0.024,-0.384,0,0.089,0.086],
      [x+side*0.026,-0.350,0,0.087,0.093],
      [x+side*0.023,-0.264,0,0.105,0.101],
      [x+side*0.015,-0.171,0,0.111,0.102],
      [x+side*0.009,-0.074,0,0.118,0.108],
      [x,-0.010,0,0.114,0.096], [x,0.040,0,0.078,0.074],
    ], trim, S_SKIN, sides, 0.79, (p, theta, row) => {
      const toe = [0.132,0.139,0.121,0.067,0.013][row] || 0;
      p.z -= Math.max(0, Math.sin(theta)) * toe;
    });
    const color = leg.getAttribute('color');
    const surface = leg.getAttribute('aSurf');
    const rubber = new THREE.Color(0x2a2e31), leather = new THREE.Color(0x41403b);
    // Each section interval owns a full strip of triangles, including at the cuff seam.
    const stripSize = sides * 6;
    for (let i = 0; i < 5 * stripSize; i++) {
      const tint = i < stripSize ? rubber : leather;
      color.setXYZ(i, tint.r, tint.g, tint.b);
      surface.setX(i, S_GRIP);
    }
    return bakePolyWear(leg);
  };

  const armParts = [
    wearable([
      [-0.118,0.061,0.015,0.046,0.051], [-0.064,0.032,0.013,0.074,0.073],
      [0.011,-0.010,-0.015,0.084,0.081],
      [0.036,-0.078,-0.060,0.078,0.078], [0.049,-0.158,-0.112,0.060,0.065],
      [0.035,-0.187,-0.173,0.065,0.063], [0.012,-0.217,-0.225,0.052,0.049],
      [0.007,-0.228,-0.282,0.040,0.036], [0.006,-0.225,-0.306,0.034,0.030],
    ], coat, S_SKIN, 20),
    dwarfHand('pistol', 1, [0.006,-0.225,-0.290], [0.06,0.06,Math.PI/2]),
    ...pistolGrip(-0.054,-0.214,-0.357,trim,trim),
  ];
  if (clsId === 'driller') {
    armParts.push(
      CB(0.16, 0.16, 0.44, 0.03, GM, 0, -0.04, -0.18, -0.44, 0, 0, 0, S_STEEL),
      CB(0.15, 0.09, 0.26, 0.02, 0xd96e20, 0.12, -0.04, -0.08, -0.42, 0, 0, 0, S_HAZARD),
      LTH([[0.05, 0], [0.045, 0.38], [0.07, 0.46]], 8, ST, 0.04, -0.04, -0.16, -0.64, -Math.PI / 2, 0, 0, 0, S_STEEL),
      SP(0.042, 1, 0xffe066, 3.2, -0.04, -0.16, -1.12, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL)
    );
  } else if (clsId === 'engineer') {
    armParts.push(
      CB(0.12, 0.14, 0.42, 0.025, GM, 0, -0.04, -0.18, -0.44, 0, 0, 0, S_STEEL),
      CB(0.12, 0.05, 0.22, 0.01, 0x4fc3ff, 1.0, -0.04, -0.1, -0.44, 0, 0, 0, S_CRYSTAL),
      LTH([[0.036, 0], [0.036, 0.54], [0.046, 0.6]], 8, DK, 0, -0.04, -0.15, -0.6, -Math.PI / 2, 0, 0, 0, S_STEEL),
      CB(0.09, 0.08, 0.16, 0.018, WD, 0, -0.04, -0.22, -0.68, 0, 0, 0, S_WOOD)
    );
  } else if (clsId === 'gunner') {
    armParts.push(
      CB(0.22, 0.22, 0.42, 0.04, 0x324d30, 0.04, -0.05, -0.2, -0.42, 0, 0, 0, S_PAINT),
      CB(0.14, 0.16, 0.18, 0.025, 0xd99a20, 0, -0.16, -0.24, -0.44, 0, 0, 0, S_HAZARD),
      ...[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2;
        return CY(0.018, 0.018, 0.68, 6, ST, 0.04, -0.05 + Math.cos(a) * 0.055, -0.2 + Math.sin(a) * 0.055, -0.92, Math.PI / 2, 0, 0, S_STEEL);
      }),
      TR(0.088, 0.016, 0xff9a3c, 1.1, -0.05, -0.2, -1.12, 0, 0, 0, 10, S_CRYSTAL)
    );
  } else {
    armParts.push(
      CB(0.1, 0.14, 0.48, 0.02, GM, 0, -0.04, -0.18, -0.46, 0, 0, 0, S_STEEL),
      CB(0.1, 0.05, 0.28, 0.01, 0xd4a234, 0.18, -0.04, -0.1, -0.44, 0, 0, 0, S_PAINT),
      CB(0.05, 0.06, 0.09, 0.01, 0x58e6ff, 1.8, -0.04, -0.04, -0.44, 0, 0, 0, S_CRYSTAL),
      LTH([[0.028, 0], [0.025, 0.52]], 8, DK, 0, -0.04, -0.16, -0.68, -Math.PI / 2, 0, 0, 0, S_STEEL)
    );
  }


  const supportArm = merge([
    wearable([
      [-0.226,1.014,0.017,0.046,0.051], [-0.285,0.984,0.011,0.074,0.074],
      [-0.347,0.926,-0.034,0.082,0.079],
      [-0.358,0.835,-0.107,0.077,0.074], [-0.317,0.737,-0.212,0.065,0.066],
      [-0.223,0.689,-0.282,0.065,0.062], [-0.105,0.679,-0.351,0.052,0.051],
      [0.051,0.676,-0.410,0.043,0.039], [0.175,0.666,-0.451,0.034,0.032],
    ], coat, S_SKIN, 20),
    dwarfHand('cradle', -1, [0.162,0.668,-0.446], [0.17,-1.07,0.02]),
  ]);
  const relaxedArm = merge([
    wearable([
      [-0.226,1.014,0.017,0.046,0.051], [-0.285,0.984,0.011,0.074,0.074],
      [-0.345,0.907,-0.008,0.081,0.079],
      [-0.375,0.801,-0.015,0.076,0.073], [-0.389,0.700,-0.015,0.066,0.063],
      [-0.386,0.602,-0.027,0.052,0.048], [-0.382,0.516,-0.048,0.038,0.036],
    ], coat, S_SKIN, 20),
    dwarfHand('hold', -1, [-0.382,0.528,-0.044], [-Math.PI/2,-0.102,0]),
  ]);
  const saluteParts = [
    wearable([
      [-0.037,0.012,0.013,0.067,0.074], [0.020,0.052,0.005,0.085,0.082],
      [0.082,0.133,-0.016,0.069,0.071], [0.107,0.220,-0.037,0.069,0.064],
      [0.107,0.305,-0.049,0.053,0.048], [0.089,0.401,-0.036,0.036,0.035],
    ], coat, S_SKIN, 20),
    dwarfHand('shaft', 1, [0.089,0.383,-0.033], [0.16,-0.25,Math.PI/2], 1.05),
    LTH([[0.032, 0], [0.028, 0.58]], 8, WD, 0, 0, 0.34, -0.08, 0, 0, 0, 0, S_WOOD),
    CB(0.12, 0.12, 0.12, 0.022, AU, 0.25, 0, 0.88, -0.08, 0, 0, 0, S_BRASS),
    PROF([[0, 0.042], [0.28, 0.03], [0.44, -0.036], [0, -0.042]], 0.054, 0.012, ST, 0.08, 0.02, 0.88, -0.08, 0, 0, 0, S_STEEL),
    PROF([[0, 0.042], [-0.26, 0.06], [-0.36, -0.045], [0, -0.042]], 0.048, 0.01, ST, 0.08, -0.02, 0.88, -0.08, 0, 0, 0, S_STEEL),
    SP(0.05, 1, 0x58e6ff, 2.2, 0, 0.88, -0.14, 1, 1, 1, 0, 0, 0, 0, S_CRYSTAL),
  ];


  return {
    body: merge(bodyParts),
    legL: makeLeg(-1),
    legR: makeLeg(1),
    armR: merge(armParts),
    supportArm,
    relaxedArm,
    saluteArm: merge(saluteParts),
    color: coat,
    visor: lens,
  };
}

export function splitCrystalGeo(geo) {
  if (!geo || !geo.attributes.aSurf) return { opaque: geo, crystal: null };
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position;
  const norm = g.attributes.normal;
  const col = g.attributes.color;
  const glw = g.attributes.aGlow;
  const surf = g.attributes.aSurf;
  const n = pos.count;
  const opIdx = [];
  const crIdx = [];
  for (let i = 0; i < n; i += 3) {
    const sid = surf.getX(i);
    if (sid >= S_CRYSTAL - 0.5 && sid <= S_CRYSTAL + 0.5) crIdx.push(i);
    else opIdx.push(i);
  }
  if (!crIdx.length) return { opaque: g, crystal: null };
  if (!opIdx.length) return { opaque: null, crystal: g };
  const buildSub = (tris) => {
    const cnt = tris.length * 3;
    const p = new Float32Array(cnt * 3);
    const nm = norm ? new Float32Array(cnt * 3) : null;
    const c = new Float32Array(cnt * 3);
    const gl = new Float32Array(cnt);
    const sf = new Float32Array(cnt * 2);
    let dst = 0;
    for (let t = 0; t < tris.length; t++) {
      const src = tris[t];
      for (let k = 0; k < 3; k++, dst++) {
        const s = src + k;
        p[dst * 3] = pos.getX(s); p[dst * 3 + 1] = pos.getY(s); p[dst * 3 + 2] = pos.getZ(s);
        if (nm) { nm[dst * 3] = norm.getX(s); nm[dst * 3 + 1] = norm.getY(s); nm[dst * 3 + 2] = norm.getZ(s); }
        c[dst * 3] = col.getX(s); c[dst * 3 + 1] = col.getY(s); c[dst * 3 + 2] = col.getZ(s);
        gl[dst] = glw.getX(s);
        sf[dst * 2] = surf.getX(s); sf[dst * 2 + 1] = surf.getY(s);
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(p, 3));
    if (nm) out.setAttribute('normal', new THREE.BufferAttribute(nm, 3));
    else out.computeVertexNormals();
    out.setAttribute('color', new THREE.BufferAttribute(c, 3));
    out.setAttribute('aGlow', new THREE.BufferAttribute(gl, 1));
    out.setAttribute('aSurf', new THREE.BufferAttribute(sf, 2));
    return out;
  };
  return { opaque: buildSub(opIdx), crystal: buildSub(crIdx) };
}

export function makeCrystalMesh(geo, opaqueMat, crystalMat, { castShadow = true, receiveShadow = true } = {}) {
  const { opaque, crystal } = splitCrystalGeo(geo);
  if (!crystal) {
    const m = new THREE.Mesh(opaque, opaqueMat);
    m.castShadow = castShadow;
    m.receiveShadow = receiveShadow;
    return m;
  }
  if (!opaque) {
    const m = new THREE.Mesh(crystal, crystalMat);
    m.castShadow = false;
    m.receiveShadow = receiveShadow;
    m.renderOrder = 2;
    return m;
  }
  const grp = new THREE.Group();
  const om = new THREE.Mesh(opaque, opaqueMat);
  om.castShadow = castShadow;
  om.receiveShadow = receiveShadow;
  const cm = new THREE.Mesh(crystal, crystalMat);
  cm.castShadow = false;
  cm.receiveShadow = receiveShadow;
  cm.renderOrder = 2;
  grp.add(om, cm);
  return grp;
}

export function glowMat(params) {
  return makeGlowMaterial(params);
}

// ---------- 12 种原版级实体 3D 凸出矿脉 / 晶粒 / 碎石簇（1:1 对照原版各材质实机截图精准雕塑！） ----------
export function buildOreOutcrop(matId) {
  const parts = [];
  if (matId === MAT.GOLD) {
    // 黄金（对照原版：紧密簇拥的小颗多面体 24K 琥珀金块壳层，深古铜暗缝 + 锐利纯金属小切面，零大块方块感！）
    const nuggets = [
      [0.00, 0.14, 0.00, 0.19, 0xd89012, 1.15, 0.82, 1.05, 0.2, 0.4],
      [0.24, 0.11, 0.14, 0.16, 0xedb024, 1.10, 0.88, 0.95, -0.3, 1.1],
      [-0.23, 0.12, 0.15, 0.17, 0xb8720a, 1.20, 0.78, 1.02, 0.4, 2.0],
      [0.18, 0.10, -0.22, 0.15, 0xf6c436, 1.05, 0.92, 1.12, -0.2, 2.9],
      [-0.20, 0.09, -0.20, 0.16, 0xc9820e, 1.15, 0.80, 0.96, 0.3, 3.8],
      [0.04, 0.22, -0.06, 0.14, 0xffd044, 1.08, 0.85, 1.05, -0.4, 0.8],
      [-0.08, 0.19, 0.12, 0.13, 0xdf9916, 1.12, 0.82, 0.98, 0.2, 1.9],
      [0.36, 0.06, -0.04, 0.13, 0x9e5e06, 1.15, 0.75, 1.10, -0.3, 2.4],
      [-0.35, 0.06, -0.02, 0.14, 0xe4a21c, 1.10, 0.78, 1.02, 0.4, 4.2],
      [0.02, 0.06, 0.34, 0.13, 0xc27a0c, 1.22, 0.74, 0.94, 0.2, 5.1],
      [-0.04, 0.06, -0.35, 0.12, 0xf2ba2e, 1.08, 0.76, 1.14, -0.2, 1.5],
      [0.24, 0.07, 0.28, 0.11, 0xaa6808, 1.10, 0.80, 1.00, 0.3, 3.2],
      [-0.25, 0.07, -0.29, 0.11, 0xf8c83c, 1.05, 0.84, 1.08, -0.4, 4.7],
      [0.14, 0.18, 0.12, 0.11, 0x7c4404, 1.12, 0.78, 1.05, 0.1, 0.3],
    ];
    for (const [x, y, z, r, col, sx, sy, sz, rx, ry] of nuggets) {
      parts.push(SP(r, 0, col, 0.0, x, y, z, sx, sy, sz, rx, ry, rx * 0.6, 0.015, S_BRASS));
    }
  } else if (matId === MAT.NITRA) {
    // 硝晶（对照原版：100% 不透明紧凑猩红三角锥鳞片厚架，深黑红凹缝 + 密集锐利三角红鳞，零粉白半透塑料感！）
    parts.push(
      CB(0.68, 0.22, 0.46, 0.035, 0x3b0503, 0.04, 0.0, 0.02, 0.0, 0.06, 0.2, -0.05, S_PAINT)
    );
    const scales = [
      [0.00, 0.06, 0.00, 0.16, 0.34, 0xd41c08, 0.22, 0.3, -0.18],
      [0.20, 0.05, 0.10, 0.14, 0.30, 0xe82a0e, 0.36, 1.1, -0.32],
      [-0.20, 0.05, 0.11, 0.15, 0.31, 0xb81406, 0.30, 2.2, 0.34],
      [0.17, 0.04, -0.14, 0.14, 0.28, 0xf03414, -0.34, 3.3, -0.26],
      [-0.18, 0.04, -0.13, 0.14, 0.29, 0x9c0e04, -0.32, 4.4, 0.30],
      [0.06, 0.12, 0.06, 0.12, 0.28, 0xff4218, 0.18, 0.9, -0.22],
      [-0.08, 0.12, -0.04, 0.12, 0.27, 0xcc1808, -0.24, 2.7, 0.22],
      [0.34, 0.02, 0.00, 0.13, 0.25, 0xc21606, 0.44, 0.5, -0.45],
      [-0.34, 0.02, 0.02, 0.13, 0.25, 0xdc220a, 0.40, 3.5, 0.46],
      [0.02, 0.03, 0.24, 0.12, 0.24, 0xa81205, 0.48, 1.6, 0.14],
      [-0.02, 0.03, -0.24, 0.12, 0.24, 0xe4260c, -0.48, 4.8, -0.16],
      [0.28, 0.03, 0.18, 0.11, 0.22, 0x8a0c04, 0.46, 0.8, -0.38],
      [-0.28, 0.03, -0.17, 0.11, 0.22, 0xd8200a, -0.42, 3.9, 0.36],
      [0.12, 0.06, 0.19, 0.10, 0.22, 0xf43a16, 0.38, 1.9, -0.20],
      [-0.12, 0.06, -0.18, 0.10, 0.21, 0xc61808, -0.36, 5.1, 0.24],
    ];
    for (const [x, y, z, rad, h, col, rx, ry, rz] of scales) {
      parts.push(LTH([[rad, -0.06], [rad * 0.78, h * 0.42], [0.006, h]], 3, col, 0.12, x, y, z, rx, ry, rz, 0, S_PAINT));
    }
  } else if (matId === MAT.MORKITE) {
    // 墨晶（对照原版 Morkite.jpg：漆黑岩底密密麻麻嵌满小颗深墨青/祖母绿抛光多面体方晶，黑青强烈反差！）
    parts.push(
      CB(0.72, 0.16, 0.48, 0.025, 0x020608, 0.0, 0.0, 0.0, 0.05, 0.15, -0.04, S_GRIP)
    );
    const cubes = [
      [0.00, 0.12, 0.00, 0.16, 0x095256, 0.28, 0.4, -0.20],
      [0.19, 0.10, 0.10, 0.14, 0x0f7474, -0.32, 1.2, 0.28],
      [-0.19, 0.11, 0.11, 0.14, 0x053a3e, 0.36, 2.1, -0.30],
      [0.16, 0.09, -0.14, 0.13, 0x168e8c, -0.26, 3.0, 0.34],
      [-0.17, 0.10, -0.13, 0.13, 0x07484c, 0.30, 4.2, -0.26],
      [0.08, 0.18, -0.05, 0.11, 0x20a8a4, -0.40, 0.9, 0.22],
      [-0.08, 0.17, 0.06, 0.11, 0x0a5e60, 0.34, 2.6, -0.24],
      [0.32, 0.07, -0.02, 0.12, 0x043034, 0.42, 1.5, -0.38],
      [-0.32, 0.07, 0.03, 0.12, 0x127c7c, -0.38, 3.7, 0.40],
      [0.02, 0.08, 0.23, 0.11, 0x084e52, 0.44, 0.6, 0.18],
      [-0.03, 0.08, -0.23, 0.11, 0x199694, -0.42, 4.9, -0.20],
      [0.25, 0.07, 0.18, 0.10, 0x04282c, 0.32, 2.3, -0.32],
      [-0.25, 0.07, -0.17, 0.10, 0x0c686a, -0.30, 5.4, 0.28],
      [0.13, 0.13, 0.15, 0.095, 0x26b4b0, 0.26, 1.8, 0.34],
      [-0.13, 0.13, -0.15, 0.095, 0x063c40, -0.28, 3.4, -0.36],
    ];
    for (const [x, y, z, sz, col, rx, ry, rz] of cubes) {
      parts.push(CB(sz, sz * 1.18, sz * 0.92, 0.012, col, 0.14, x, y, z, rx, ry, rz, S_PAINT));
    }
  } else if (matId === MAT.REDSUGAR) {
    // 红糖晶（对照原版：紧凑厚重向外探出的多面体朱红发光糖晶块柱，热橙红发光内核，告别细粉红针刺！）
    parts.push(
      // 炽热橙红发光糖晶内核
      CB(0.24, 0.56, 0.22, 0.03, 0xff7824, 1.35, 0.0, 0.28, 0.0, 0.10, 0.3, -0.08, S_SKIN),
      // 紧凑粗犷的多面体朱红发光结晶柱体（外层鲜红剔透棱块）
      LTH([[0.28, -0.14], [0.26, 0.36], [0.20, 0.68], [0.06, 0.88]], 6, 0xd81808, 0.58, 0.0, 0.02, 0.0, 0.12, 0.2, -0.10, 0.02, S_CRYSTAL),
      LTH([[0.20, -0.10], [0.18, 0.32], [0.12, 0.58], [0.03, 0.72]], 5, 0xf2280e, 0.64, 0.18, 0.02, 0.08, 0.26, 1.1, -0.28, 0.02, S_CRYSTAL),
      LTH([[0.19, -0.10], [0.17, 0.28], [0.10, 0.52], [0.03, 0.66]], 5, 0xc41206, 0.54, -0.18, 0.02, -0.06, -0.24, 2.3, 0.26, 0.02, S_CRYSTAL),
      SP(0.20, 0, 0xff3612, 0.68, 0.06, 0.24, -0.15, 1.15, 1.35, 0.95, 0.3, 0.8, -0.2, 0.02, S_CRYSTAL),
      SP(0.17, 0, 0xe01c0a, 0.60, -0.12, 0.18, 0.16, 1.05, 1.25, 1.10, -0.25, 1.9, 0.3, 0.02, S_CRYSTAL)
    );
  } else if (matId === MAT.CROPPA) {
    // 翠矿（1:1 严格还原原版 Croppa vein.jpg：浓郁斑驳翠绿凸脊 + 满身向外扎出的漆黑紫黑尖刺三角棘！）
    parts.push(
      CB(0.64, 0.32, 0.44, 0.045, 0x297c2c, 0.08, 0.0, 0.09, 0.0, 0.08, 0.2, -0.06, S_PAINT),
      CB(0.46, 0.28, 0.34, 0.040, 0x4aa838, 0.10, 0.14, 0.16, 0.06, -0.16, 0.8, 0.14, S_PAINT),
      CB(0.42, 0.26, 0.32, 0.038, 0x1c5c20, 0.06, -0.16, 0.14, -0.06, 0.18, 1.9, -0.16, S_PAINT)
    );
    // 11 根原版标志性“黑紫/紫红反光三角尖刺”四射扎出翠绿矿脊！
    const spikes = [
      [0.02, 0.18, 0.02, 0.13, 0.62, 0x1d0926, 0.12, 0.3, -0.14],
      [0.20, 0.15, 0.10, 0.11, 0.52, 0x6e1880, 0.48, 1.1, -0.52],
      [-0.22, 0.15, 0.08, 0.12, 0.54, 0x14061b, 0.44, 2.3, 0.54],
      [0.14, 0.13, -0.16, 0.11, 0.48, 0x8a1e9c, -0.52, 3.4, -0.34],
      [-0.16, 0.13, -0.14, 0.10, 0.46, 0x1a0822, -0.48, 4.6, 0.42],
      [0.32, 0.09, -0.04, 0.10, 0.42, 0x761a88, 0.62, 0.7, -0.68],
      [-0.32, 0.09, 0.02, 0.10, 0.44, 0x16061e, 0.58, 3.1, 0.64],
      [0.04, 0.11, 0.22, 0.095, 0.38, 0x9422a6, 0.68, 1.7, 0.18],
      [-0.06, 0.11, -0.22, 0.095, 0.38, 0x220a2c, -0.66, 4.9, -0.22],
      [0.12, 0.22, -0.02, 0.09, 0.44, 0x821c94, -0.24, 2.0, -0.28],
      [-0.12, 0.20, 0.06, 0.085, 0.40, 0x120518, 0.26, 3.8, 0.30],
    ];
    for (const [x, y, z, rad, h, col, rx, ry, rz] of spikes) {
      parts.push(LTH([[rad, -0.06], [rad * 0.62, h * 0.46], [0.005, h]], 3, col, 0.08, x, y, z, rx, ry, rz, 0, S_PAINT));
    }
  } else if (matId === MAT.MAGNITE) {
    // 赤铁（1:1 严格还原原版 Magnite.jpg：粗犷高耸深红褐铁岩柱 + 满身嵌出深墨绿/黑曜青八面体金属晶粒！）
    parts.push(
      LTH([[0.34, -0.16], [0.32, 0.28], [0.24, 0.64], [0.16, 0.90], [0.04, 1.02]], 6, 0x321309, 0.0, 0.0, 0.0, 0.0, 0.10, 0.2, -0.08, 0.03, S_GRIP),
      LTH([[0.22, -0.12], [0.20, 0.24], [0.14, 0.52], [0.03, 0.64]], 5, 0x441a0c, 0.0, 0.20, 0.0, 0.10, 0.28, 1.3, -0.26, 0.025, S_GRIP),
      LTH([[0.21, -0.12], [0.19, 0.22], [0.13, 0.48], [0.03, 0.60]], 5, 0x260d06, 0.0, -0.20, 0.0, -0.08, -0.24, 2.5, 0.24, 0.025, S_GRIP)
    );
    // 13 颗嵌于深红褐岩柱表面的深墨青八面体光滑矿粒（使用深绿光泽 S_PAINT 杜绝发白灰！）
    const studs = [
      [0.24, 0.22, 0.14], [-0.24, 0.28, 0.12], [0.12, 0.44, -0.20], [-0.16, 0.52, -0.14],
      [0.20, 0.66, 0.08], [-0.14, 0.72, 0.12], [0.02, 0.88, -0.08], [0.16, 0.14, -0.22],
      [-0.22, 0.16, -0.18], [0.00, 0.34, 0.26], [-0.04, 0.60, 0.20], [0.28, 0.38, -0.04],
      [-0.26, 0.44, 0.04],
    ];
    for (let i = 0; i < studs.length; i++) {
      const [sx, sy, sz] = studs[i];
      parts.push(SP(0.078 + (i % 3) * 0.014, 0, i % 2 ? 0x082e29 : 0x114942, 0.06, sx, sy, sz, 1.05, 0.95, 1.05, i * 0.7, i * 1.1, 0.4, 0.008, S_PAINT));
    }
  } else if (matId === MAT.ENOR) {
    // 紫珍珠（对照原版 Enor Pearl markings.jpg：紧致浅灰白珍珠环壳 + 深黑多面体圆核，比例 1:1！）
    const pearls = [
      [0.00, 0.08, 0.00, 0.125], [0.26, 0.05, 0.14, 0.095], [-0.24, 0.06, 0.16, 0.105],
      [0.18, 0.05, -0.22, 0.090], [-0.19, 0.05, -0.19, 0.098], [0.06, 0.05, 0.30, 0.082],
      [-0.34, 0.04, -0.04, 0.085], [0.34, 0.04, -0.06, 0.080], [0.00, 0.04, -0.32, 0.084],
    ];
    for (const [px, py, pz, r] of pearls) {
      parts.push(
        SP(r, 1, 0xcac6d4, 0.08, px, py, pz, 1.04, 0.68, 1.04, 0, 0, 0, 0.008, S_PAINT),
        SP(r * 0.76, 0, 0x0e141c, 0.02, px, py + r * 0.28, pz, 1.0, 0.85, 1.0, px * 4, pz * 4, 0, 0.006, S_PAINT)
      );
    }
  } else if (matId === MAT.JADIZ) {
    // 黄玉（对照原版 Jadiz markings.jpg：从岩壁清晰探出的多颗锐利荧光翠绿小多面体尖晶，告别圆角肥皂块！）
    const flecks = [
      [0.00, 0.09, 0.00, 0.095, 0x62f504], [0.28, 0.07, 0.14, 0.080, 0x82ff16],
      [-0.26, 0.08, 0.16, 0.085, 0x4ee000], [0.20, 0.06, -0.24, 0.075, 0x78fa10],
      [-0.22, 0.07, -0.20, 0.082, 0x5ae804], [0.04, 0.06, 0.34, 0.072, 0x90ff24],
      [-0.38, 0.06, -0.02, 0.075, 0x52e202], [0.36, 0.06, -0.06, 0.070, 0x74f80e],
      [-0.04, 0.06, -0.34, 0.078, 0x64f208], [0.14, 0.08, 0.24, 0.068, 0x8cff20],
    ];
    for (let i = 0; i < flecks.length; i++) {
      const [fx, fy, fz, r, col] = flecks[i];
      parts.push(SP(r, 0, col, 0.56, fx, fy, fz, 1.2, 1.45, 0.85, i * 0.6, i * 1.3, -i * 0.4, 0.006, S_PAINT));
    }
  } else if (matId === MAT.BITTER) {
    // 苦晶（对照原版 Bittergem markings.jpg：锐利高饱和洋红/电光粉小多面体碎晶粒，绝不泛白成糖果块！）
    const gems = [
      [0.00, 0.10, 0.00, 0.105, 0xd818f0], [0.28, 0.07, 0.14, 0.088, 0xf22cff],
      [-0.26, 0.08, 0.16, 0.092, 0xc010d8], [0.20, 0.06, -0.24, 0.082, 0xe822f8],
      [-0.22, 0.07, -0.20, 0.088, 0xd016e8], [0.04, 0.06, 0.34, 0.078, 0xff3ef4],
      [-0.38, 0.06, -0.02, 0.080, 0xb80ed0], [0.36, 0.06, -0.06, 0.075, 0xec28ff],
      [-0.04, 0.07, -0.34, 0.082, 0xda1cf2],
    ];
    for (let i = 0; i < gems.length; i++) {
      const [gx, gy, gz, r, col] = gems[i];
      parts.push(SP(r, 0, col, 0.58, gx, gy, gz, 1.25, 1.45, 0.90, i * 0.7, i * 1.4, -i * 0.4, 0.008, S_PAINT));
    }
  } else if (matId === MAT.AQUARQ_ROCK) {
    // 耀晶脉岩（对照原版 Aquarq markings.jpg：清晰探出岩面的电光钴蓝锐利棱晶碎粒！）
    const studs = [
      [0.00, 0.09, 0.00, 0.095, 0x0e6ef5], [0.30, 0.07, 0.14, 0.082, 0x229cff],
      [-0.28, 0.08, 0.18, 0.085, 0x0a56d8], [0.22, 0.06, -0.26, 0.078, 0x1a88ff],
      [-0.24, 0.07, -0.22, 0.082, 0x1066ea], [0.04, 0.06, 0.36, 0.074, 0x36b2ff],
      [-0.38, 0.06, -0.04, 0.076, 0x0c5ee0], [0.38, 0.06, -0.06, 0.072, 0x2094ff],
    ];
    for (let i = 0; i < studs.length; i++) {
      const [ax, ay, az, r, col] = studs[i];
      parts.push(SP(r, 0, col, 0.62, ax, ay, az, 1.2, 1.4, 0.88, i * 0.5, i * 1.2, -i * 0.4, 0.006, S_PAINT));
    }
  } else if (matId === MAT.ORGANIC) {
    // 异虫卵有机质（对照原版 Alien Egg markings.jpg：深暗酒红不规则肉瘤 + 盘绕弯曲肉须 + 琥珀孢泡，零方盒感！）
    parts.push(
      SP(0.28, 1, 0x4e131e, 0.04, 0.0, 0.08, 0.0, 1.25, 0.58, 1.05, 0.2, 0.5, -0.1, 0.02, S_SKIN),
      SP(0.20, 1, 0x661a28, 0.04, 0.18, 0.07, 0.12, 1.15, 0.62, 0.92, -0.3, 1.4, 0.2, 0.02, S_SKIN),
      SP(0.18, 1, 0x420f18, 0.04, -0.18, 0.06, -0.10, 1.10, 0.55, 1.15, 0.3, 2.3, -0.2, 0.02, S_SKIN),
      SEG(0.0, 0.05, 0.0, 0.22, 0.28, 0.14, 0.058, 0x6c1d2b, 0.04, 0.032, 6, S_SKIN),
      SEG(0.22, 0.28, 0.14, 0.42, 0.34, 0.28, 0.032, 0x521420, 0.04, 0.012, 5, S_SKIN),
      SEG(0.0, 0.05, 0.0, -0.24, 0.30, -0.12, 0.055, 0x581622, 0.04, 0.028, 6, S_SKIN),
      SEG(-0.24, 0.30, -0.12, -0.44, 0.26, -0.24, 0.028, 0x440f19, 0.04, 0.010, 5, S_SKIN),
      SEG(0.08, 0.06, -0.10, 0.28, 0.26, -0.32, 0.048, 0x762130, 0.04, 0.015, 5, S_SKIN),
      SEG(-0.12, 0.06, 0.12, -0.32, 0.28, 0.30, 0.048, 0x601926, 0.04, 0.015, 5, S_SKIN),
      SP(0.085, 1, 0xc85814, 0.35, 0.18, 0.14, 0.12, 1.05, 0.85, 1.05, 0, 0, 0, 0.008, S_PAINT),
      SP(0.072, 1, 0xd8681c, 0.38, -0.18, 0.12, -0.14, 1.0, 0.88, 1.0, 0, 0, 0, 0.008, S_PAINT),
      SP(0.065, 1, 0xb84c10, 0.32, 0.04, 0.14, -0.22, 1.0, 0.85, 1.0, 0, 0, 0, 0.008, S_PAINT)
    );
  } else {
    // 压实土（对照原版 Compacted Dirt.png：从棕色硬土壁面探出的大量深褐棱角碎石砾与浅色卵石！）
    const rocks = [
      [0.00, 0.08, 0.00, 0.16, 0x2c2319], [0.28, 0.06, 0.14, 0.13, 0x3b2f21],
      [-0.26, 0.07, 0.16, 0.14, 0x241d15], [0.20, 0.05, -0.24, 0.12, 0x4a3b29],
      [-0.22, 0.06, -0.20, 0.13, 0x2b2218], [0.06, 0.06, 0.34, 0.11, 0x9e9176],
      [-0.36, 0.05, -0.02, 0.12, 0x34291d], [0.36, 0.05, -0.06, 0.11, 0x261e16],
      [-0.04, 0.06, -0.34, 0.12, 0x8e8268], [0.14, 0.09, 0.20, 0.10, 0x3e3123],
    ];
    for (let i = 0; i < rocks.length; i++) {
      const [rx, ry, rz, rad, col] = rocks[i];
      parts.push(SP(rad, 0, col, 0.0, rx, ry, rz, 1.15, 0.72, 0.95, i * 0.7, i * 1.1, i * 0.4, 0.01, S_GRIP));
    }
  }
  return merge(parts);
}
