// 程序化低多边形模型：敌人 / 道具 / 武器视图 / 装饰
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeGlowMaterial } from './world.js';
import { MAT, MAT_INFO } from './materials.js';

MAT.POD = 18;
MAT_INFO[MAT.POD] = { name: '空降舱', color: [0.62, 0.44, 0.08], glow: 0, hard: 99 };

const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _x = new THREE.Vector3(1, 0, 0);
const _d = new THREE.Vector3();

function prep(geo, color, glow = 0) {
  if (geo.index) geo = geo.toNonIndexed();
  geo.deleteAttribute('uv');
  const n = geo.attributes.position.count;
  const c = new Float32Array(n * 3);
  const g = new Float32Array(n).fill(glow);
  _c.set(color);
  for (let i = 0; i < n; i++) {
    c[i * 3] = _c.r;
    c[i * 3 + 1] = _c.g;
    c[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  geo.setAttribute('aGlow', new THREE.BufferAttribute(g, 1));
  return geo;
}

function place(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  geo.applyMatrix4(_m);
  return geo;
}

// 基础形体（均已带顶点色，可直接 merge）
export const B = (w, h, d, color, glow, x, y, z, rx, ry, rz) => place(prep(new THREE.BoxGeometry(w, h, d), color, glow), x, y, z, rx, ry, rz);
export const CY = (rt, rb, h, seg, color, glow, x, y, z, rx, ry, rz) => place(prep(new THREE.CylinderGeometry(rt, rb, h, seg), color, glow), x, y, z, rx, ry, rz);
export const SP = (r, detail, color, glow, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) =>
  place(prep(new THREE.IcosahedronGeometry(r, detail), color, glow), x, y, z, rx, ry, rz, sx, sy, sz);
export const CN = (r, h, seg, color, glow, x, y, z, rx, ry, rz) => place(prep(new THREE.ConeGeometry(r, h, seg), color, glow), x, y, z, rx, ry, rz);
export const TR = (r, tube, color, glow, x, y, z, rx, ry, rz) => place(prep(new THREE.TorusGeometry(r, tube, 5, 10), color, glow), x, y, z, rx, ry, rz);

// 两点之间的方条
export function SEG(ax, ay, az, bx, by, bz, th, color, glow = 0, th2 = th) {
  const geo = prep(new THREE.BoxGeometry(1, 1, 1), color, glow);
  _d.set(bx - ax, by - ay, bz - az);
  const len = _d.length();
  _d.normalize();
  _q.setFromUnitVectors(_x, _d);
  _m.compose(_p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _q, _s.set(len, th, th2));
  geo.applyMatrix4(_m);
  return geo;
}

export const merge = (list) => mergeGeometries(list.filter(Boolean), false);

// ---------- 敌人 ----------
function legPair(color, zs, reach = 1, thick = 0.09, y0 = 0.6) {
  // 返回 A / B 两组腿（交替三角步态）
  const A = [], Bq = [];
  zs.forEach((z, i) => {
    for (const side of [-1, 1]) {
      const kx = side * (0.55 + 0.3 * reach), ky = y0 + 0.32 * reach;
      const fx = side * (0.8 + 0.35 * reach);
      const parts = [
        SEG(side * 0.3, y0, z, kx, ky, z + 0.05, thick, color),
        SEG(kx, ky, z + 0.05, fx, 0.0, z + 0.12, thick * 0.85, color),
      ];
      ((i + (side > 0 ? 1 : 0)) % 2 === 0 ? A : Bq).push(...parts);
    }
  });
  return [merge(A), merge(Bq)];
}

function mandibles(color, y, z, w, len, r) {
  return [
    CN(r, len, 5, color, 0, w, y, z + len * 0.4, Math.PI / 2, 0, -0.28),
    CN(r, len, 5, color, 0, -w, y, z + len * 0.4, Math.PI / 2, 0, 0.28),
  ];
}

const BONE = 0xe9dcc0;

function buildSwarmer() {
  const body = merge([
    SP(0.42, 0, 0x8a4a3a, 0, 0, 0.5, -0.1, 0.95, 0.75, 1.35),
    SP(0.26, 0, 0xd08a5a, 0.25, 0, 0.5, 0.5, 1, 1, 1.1),
    ...mandibles(BONE, 0.45, 0.62, 0.1, 0.24, 0.045),
  ]);
  const [A, Bq] = legPair(0x6a3528, [0.3, 0.0, -0.3], 0.75, 0.07, 0.5);
  return { body, legsA: A, legsB: Bq, scale: 0.55, hits: [{ x: 0, y: 0.28, z: 0.05, r: 0.36 }, { x: 0, y: 0.3, z: 0.32, r: 0.22, weak: 1.6 }], pivotY: 0.28 };
}

function buildGrunt(slasher) {
  const c1 = slasher ? 0x6a2430 : 0x5b3a5e;
  const c2 = slasher ? 0x8f3040 : 0x7d4a70;
  const c3 = slasher ? 0xc04a4a : 0xa55f7c;
  const parts = [
    SP(0.5, 1, c1, 0, 0, 0.62, -0.45, 1.15, 0.9, 1.5),
    SP(0.4, 1, c2, 0, 0, 0.6, 0.18, 1.2, 0.95, 1.1),
    SP(0.3, 1, c3, 0.22, 0, 0.6, 0.7, 1.25, 1.0, 1.1),
    ...mandibles(BONE, 0.5, 0.86, 0.16, 0.36, 0.07),
    CN(0.1, 0.34, 4, 0x2e1c33, 0, 0, 1.02, -0.6, 0, 0, 0),
    CN(0.09, 0.3, 4, 0x2e1c33, 0, 0, 0.98, -0.95, -0.3, 0, 0),
  ];
  if (slasher) {
    for (const s of [-1, 1]) {
      parts.push(SEG(s * 0.4, 0.75, 0.5, s * 0.85, 1.35, 0.95, 0.13, c2));
      parts.push(SEG(s * 0.85, 1.35, 0.95, s * 0.7, 0.55, 1.75, 0.1, BONE));
      parts.push(CN(0.09, 0.5, 4, BONE, 0, s * 0.68, 0.3, 1.95, 2.6, 0, 0));
    }
  }
  const body = merge(parts);
  const [A, Bq] = legPair(slasher ? 0x4a1820 : 0x3f2a44, [0.35, 0.0, -0.4]);
  const sc = slasher ? 1.12 : 1;
  return {
    body, legsA: A, legsB: Bq, scale: sc,
    hits: [
      { x: 0, y: 0.6 * sc, z: -0.15 * sc, r: 0.72 * sc },
      { x: 0, y: 0.62 * sc, z: 0.72 * sc, r: 0.4 * sc, weak: 2 },
    ],
    pivotY: 0.6 * sc,
  };
}

function buildExploder() {
  const body = merge([
    SP(0.62, 1, 0xc9743a, 0.45, 0, 0.78, -0.3, 1.1, 1.1, 1.25),
    SP(0.3, 0, 0x6a3a2a, 0, 0, 0.6, 0.2, 1.1, 1, 1),
    SP(0.22, 0, 0x9a5a3a, 0.2, 0, 0.55, 0.58, 1, 1, 1.1),
    ...mandibles(BONE, 0.48, 0.72, 0.11, 0.26, 0.05),
    SP(0.2, 0, 0xd9b25a, 0.7, 0.35, 1.2, -0.35),
    SP(0.16, 0, 0xd9b25a, 0.7, -0.3, 1.25, -0.1),
  ]);
  const [A, Bq] = legPair(0x4a2a20, [0.3, 0.0, -0.35], 0.9, 0.08, 0.55);
  return {
    body, legsA: A, legsB: Bq, scale: 0.9,
    hits: [{ x: 0, y: 0.7, z: -0.2, r: 0.7 }, { x: 0, y: 0.5, z: 0.55, r: 0.3, weak: 2 }],
    pivotY: 0.55,
  };
}

function buildSpitter() {
  const body = merge([
    SP(0.46, 1, 0x3f6a3a, 0, 0, 0.62, -0.42, 1.15, 0.9, 1.35),
    SP(0.36, 1, 0x8fbf5a, 0.45, 0, 1.05, -0.4, 1.05, 1, 1.05),
    SP(0.36, 1, 0x4f7a45, 0, 0, 0.62, 0.2, 1.15, 0.95, 1.05),
    SEG(0, 0.72, 0.3, 0, 1.28, 0.66, 0.2, 0x5f8a50),
    SP(0.28, 1, 0x6fae5a, 0.2, 0, 1.38, 0.82, 1.1, 1, 1.2),
    CN(0.14, 0.3, 6, 0x2a3a22, 0, 0, 1.36, 1.2, Math.PI / 2, 0, 0),
    ...mandibles(BONE, 1.3, 1.05, 0.13, 0.26, 0.05),
  ]);
  const [A, Bq] = legPair(0x2f4a2c, [0.32, 0.0, -0.4], 1.05, 0.09, 0.6);
  return {
    body, legsA: A, legsB: Bq, scale: 1.05,
    hits: [{ x: 0, y: 0.65, z: -0.1, r: 0.72 }, { x: 0, y: 1.42, z: 0.85, r: 0.4, weak: 2 }],
    pivotY: 0.6,
  };
}

function buildPraetorian() {
  const c1 = 0xcbb894, c2 = 0xbfa67e, c3 = 0xe4d6b4;
  const body = merge([
    SP(0.7, 1, c1, 0, 0, 0.95, -0.55, 1.3, 1.0, 1.5),
    SP(0.45, 1, 0xb8c85a, 1.5, 0, 1.32, -1.05, 1.25, 0.8, 1.05),
    B(1.5, 0.14, 1.0, c3, 0, 0, 1.62, -0.3, 0.16, 0, 0),
    B(1.2, 0.14, 0.8, c3, 0, 0, 1.55, 0.55, 0.2, 0, 0),
    SP(0.56, 1, c2, 0, 0, 0.95, 0.35, 1.3, 1.0, 1.1),
    SP(0.42, 1, c3, 0.18, 0, 0.82, 1.08, 1.35, 1.0, 1.2),
    ...mandibles(BONE, 0.7, 1.4, 0.3, 0.7, 0.11),
    SEG(0.6, 0.95, 0.6, 1.35, 1.6, 1.15, 0.24, c2),
    SEG(1.35, 1.6, 1.15, 1.5, 0.15, 1.65, 0.2, c3),
    SEG(-0.6, 0.95, 0.6, -1.35, 1.6, 1.15, 0.24, c2),
    SEG(-1.35, 1.6, 1.15, -1.5, 0.15, 1.65, 0.2, c3),
  ]);
  const [A, Bq] = legPair(0x8f7a58, [0.3, -0.15, -0.6], 1.45, 0.15, 0.9);
  return {
    body, legsA: A, legsB: Bq, scale: 1,
    hits: [
      { x: 0, y: 1.0, z: -0.2, r: 1.25, armor: 0.45 },
      { x: 0, y: 0.9, z: 1.1, r: 0.7, armor: 0.45 },
      { x: 0, y: 1.35, z: -1.15, r: 0.72, weak: 2.6 },
    ],
    pivotY: 0.9,
  };
}

function buildMactera() {
  const body = merge([
    SP(0.42, 1, 0x4a5a7a, 0, 0, 0, 0, 0.9, 0.8, 1.6),
    SP(0.3, 1, 0x7a9ac0, 0.2, 0, 0.1, 0.8, 1, 1, 1.1),
    CN(0.12, 0.55, 5, 0x9ab8e0, 0, 0, 0.0, 1.2, Math.PI / 2, 0, 0),
    SEG(0, 0, -0.6, 0, -0.1, -1.4, 0.14, 0x3a4a66),
    SP(0.18, 0, 0xd9803f, 0.7, 0, -0.1, -1.55, 1, 1, 1.5),
    SP(0.12, 0, 0xd9803f, 0.7, 0.2, -0.25, -0.2),
    SP(0.12, 0, 0xd9803f, 0.7, -0.2, -0.25, -0.2),
  ]);
  const wing = (s) => merge([B(1.35, 0.05, 0.62, 0x8fb0e0, 0.12, s * 0.85, 0.08, -0.1, 0, 0, s * 0.25), B(0.9, 0.04, 0.4, 0x6f90c0, 0.1, s * 1.5, 0.2, -0.3, 0, 0, s * 0.4)]);
  return {
    body, legsA: wing(-1), legsB: wing(1), scale: 1, flying: true,
    hits: [{ x: 0, y: 0, z: 0, r: 0.75 }, { x: 0, y: 0.1, z: 0.85, r: 0.4, weak: 2 }],
    pivotY: 0,
  };
}

function buildDreadnought() {
  const c1 = 0x4a3040, c2 = 0x6a4050, c3 = 0x9a5a60, pl = 0x8a6a50;
  const body = merge([
    SP(1.0, 1, c1, 0, 0, 1.9, -1.0, 1.5, 1.3, 1.8),
    B(2.4, 0.3, 1.5, pl, 0, 0, 3.15, -0.9, 0.2, 0, 0),
    B(2.0, 0.3, 1.3, pl, 0, 0, 3.05, 0.35, 0.25, 0, 0),
    B(1.4, 0.26, 1.0, pl, 0, 0, 2.75, 1.4, 0.3, 0, 0),
    SP(0.55, 1, 0xd99a4a, 1.7, 0.65, 2.85, -2.0, 1, 1, 1),
    SP(0.55, 1, 0xd99a4a, 1.7, -0.65, 2.85, -2.0, 1, 1, 1),
    SP(0.5, 1, 0xd4ac5a, 1.7, 0, 3.3, -1.3, 1, 1, 1),
    SP(0.86, 1, c2, 0, 0, 1.8, 0.6, 1.5, 1.2, 1.3),
    SP(0.72, 1, c3, 0.2, 0, 1.5, 1.95, 1.4, 1.1, 1.3),
    CN(0.24, 1.3, 5, BONE, 0, 0.6, 1.15, 3.1, Math.PI / 2, 0, -0.25),
    CN(0.24, 1.3, 5, BONE, 0, -0.6, 1.15, 3.1, Math.PI / 2, 0, 0.25),
    SEG(0.9, 1.9, 0.9, 2.2, 2.9, 1.8, 0.42, c2),
    SEG(2.2, 2.9, 1.8, 2.5, 0.2, 2.6, 0.36, pl),
    SEG(-0.9, 1.9, 0.9, -2.2, 2.9, 1.8, 0.42, c2),
    SEG(-2.2, 2.9, 1.8, -2.5, 0.2, 2.6, 0.36, pl),
  ]);
  const [A, Bq] = legPair(0x3a2432, [0.5, -0.3, -1.1], 2.3, 0.3, 1.7);
  return {
    body, legsA: A, legsB: Bq, scale: 1,
    hits: [
      { x: 0, y: 1.9, z: -0.3, r: 2.3, armor: 0.5 },
      { x: 0, y: 1.6, z: 2.0, r: 1.2, armor: 0.5 },
      { x: 0, y: 2.9, z: -1.7, r: 1.25, weak: 2.6 },
    ],
    pivotY: 1.7,
  };
}

export function buildEnemyModels() {
  return {
    swarmer: buildSwarmer(),
    grunt: buildGrunt(false),
    slasher: buildGrunt(true),
    exploder: buildExploder(),
    spitter: buildSpitter(),
    praetorian: buildPraetorian(),
    mactera: buildMactera(),
    dreadnought: buildDreadnought(),
  };
}

// ---------- 道具 ----------
export function buildDropPod() {
  return merge([
    CY(2.0, 2.3, 4.6, 10, 0x9a8448, 0, 0, 2.6, 0),
    CY(2.36, 2.36, 0.45, 10, 0x2a2d34, 0, 0, 1.0, 0),
    CY(2.1, 2.1, 0.4, 10, 0x2a2d34, 0, 0, 4.7, 0),
    CN(2.0, 2.3, 10, 0x8a8f98, 0, 0, -0.85, 0, Math.PI, 0, 0),
    CY(1.2, 2.0, 0.3, 10, 0x555a66, 0, 0, 0.35, 0),
    CN(1.3, 1.0, 6, 0x6a707a, 0, 0, -0.2, 0, Math.PI, 0, 0.5),
    B(1.5, 2.5, 0.25, 0x15171c, 0, 0, 2.5, 2.2),
    B(1.3, 2.3, 0.12, 0xd9bc7a, 1.3, 0, 2.5, 2.3),
    CY(0.5, 0.7, 0.9, 6, 0x555a66, 0, 1.2, 5.3, 1.2),
    CY(0.5, 0.7, 0.9, 6, 0x555a66, 0, -1.2, 5.3, 1.2),
    CY(0.5, 0.7, 0.9, 6, 0x555a66, 0, 1.2, 5.3, -1.2),
    CY(0.5, 0.7, 0.9, 6, 0x555a66, 0, -1.2, 5.3, -1.2),
    SP(0.2, 0, 0xc8604a, 2.2, 1.9, 5.0, 1.4),
    SP(0.2, 0, 0xc8604a, 2.2, -1.9, 5.0, 1.4),
    SP(0.2, 0, 0x7fc4d6, 2.2, 0, 5.15, 2.0),
    B(0.25, 3.6, 0.25, 0x2a2d34, 0, 2.25, 2.5, 0),
    B(0.25, 3.6, 0.25, 0x2a2d34, 0, -2.25, 2.5, 0),
  ]);
}

export function buildMule() {
  const body = merge([
    B(1.0, 0.6, 1.5, 0xa08a4e, 0, 0, 0.95, 0),
    B(0.92, 0.5, 0.95, 0x3a3d44, 0, 0, 1.45, -0.25),
    B(0.8, 0.12, 0.8, 0x7fc4d6, 0.5, 0, 1.72, -0.25),
    B(1.02, 0.1, 0.5, 0x7fc4d6, 0.7, 0, 1.0, 0.3),
    B(0.5, 0.42, 0.5, 0x2a2d34, 0, 0, 0.98, 0.95),
    SP(0.13, 0, 0xff5a3a, 2.4, 0, 1.02, 1.22),
    CY(0.05, 0.05, 0.7, 5, 0x8a8f98, 0, 0.35, 1.75, -0.6),
    SP(0.08, 0, 0xffe066, 2.4, 0.35, 2.12, -0.6),
  ]);
  const legs = [];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      legs.push(B(0.2, 0.7, 0.2, 0x555a66, 0, sx * 0.45, 0.42, sz * 0.55));
      legs.push(B(0.34, 0.12, 0.34, 0x2a2d34, 0, sx * 0.45, 0.06, sz * 0.55));
    }
  return { body, legs: merge(legs) };
}

export function buildResupply() {
  const parts = [
    CY(1.1, 1.3, 2.4, 8, 0x4a9a5a, 0, 0, 1.7, 0),
    CY(1.36, 1.36, 0.3, 8, 0x2a2d34, 0, 0, 0.7, 0),
    CN(1.15, 1.4, 8, 0x8a8f98, 0, 0, -0.2, 0, Math.PI, 0, 0),
    CY(0.8, 1.1, 0.35, 8, 0x3a3d44, 0, 0, 3.05, 0),
    SP(0.16, 0, 0x7dffb0, 2.4, 0, 3.35, 0),
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    parts.push(B(0.55, 0.55, 0.3, 0x9a8448, 0, Math.sin(a) * 1.15, 1.6, Math.cos(a) * 1.15, 0, a, 0));
    parts.push(B(0.4, 0.12, 0.32, 0xffe066, 0.9, Math.sin(a) * 1.17, 1.6, Math.cos(a) * 1.17, 0, a, 0));
  }
  return merge(parts);
}

export function buildSentry() {
  const base = merge([
    SEG(0, 0.75, 0, 0.55, 0.0, 0.35, 0.08, 0x555a66),
    SEG(0, 0.75, 0, -0.55, 0.0, 0.35, 0.08, 0x555a66),
    SEG(0, 0.75, 0, 0, 0.0, -0.6, 0.08, 0x555a66),
    CY(0.1, 0.14, 0.3, 6, 0x2a2d34, 0, 0, 0.8, 0),
    B(0.4, 0.2, 0.4, 0x3a3d44, 0, 0, 0.5, 0),
  ]);
  const head = merge([
    B(0.5, 0.4, 0.7, 0x3a3d44, 0, 0, 0, 0),
    CY(0.07, 0.07, 0.85, 6, 0x8a8f98, 0, 0, 0, 0.7, Math.PI / 2, 0, 0),
    B(0.52, 0.12, 0.3, 0x6fa8c8, 0.8, 0, 0.22, 0),
    SP(0.08, 0, 0x7fc4d6, 2.6, 0.2, 0.12, 0.36),
    B(0.36, 0.3, 0.3, 0x9a8448, 0, 0, -0.02, -0.4),
  ]);
  return { base, head };
}

export function buildEgg() {
  return merge([
    SP(0.5, 1, 0xf2d24a, 0.9, 0, 0, 0, 0.85, 1.15, 0.85),
    TR(0.44, 0.06, 0xe0568a, 0.7, 0, 0.12, 0, Math.PI / 2, 0, 0),
    TR(0.47, 0.06, 0xe0568a, 0.7, 0, -0.1, 0, Math.PI / 2, 0, 0),
    TR(0.36, 0.06, 0xe0568a, 0.7, 0, 0.32, 0, Math.PI / 2, 0, 0),
  ]);
}

export function buildFossil() {
  return merge([
    TR(0.3, 0.08, 0xcbb89a, 0.35, 0, 0, 0, 0, 0, 0),
    TR(0.17, 0.07, 0xd8c8aa, 0.35, 0.03, 0.02, 0, 0, 0, 0),
    SP(0.07, 0, 0xe8dcc0, 0.5, 0.03, 0.02, 0),
    B(0.7, 0.06, 0.5, 0x8a7a62, 0, 0, 0, -0.06),
  ]);
}

// ---------- 装饰 ----------
export function buildDeco(kind) {
  const parts = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  if (kind === 'crystal' || kind === 'ice') {
    const n = kind === 'ice' ? 4 : 5;
    for (let i = 0; i < n; i++) {
      const h = rnd(0.6, 1.7), r = rnd(0.1, 0.24);
      parts.push(CN(r, h, kind === 'ice' ? 4 : 5, 0xffffff, 0.42, rnd(-0.3, 0.3), h * 0.45, rnd(-0.3, 0.3), rnd(-0.45, 0.45), rnd(0, 6), rnd(-0.45, 0.45)));
    }
    parts.push(SP(0.42, 0, 0xdddddd, 0.15, 0, 0.05, 0, 1.2, 0.5, 1.2));
  } else if (kind === 'mushroom') {
    for (let i = 0; i < 3; i++) {
      const x = rnd(-0.4, 0.4), z = rnd(-0.4, 0.4), h = rnd(0.35, 1.0), r = rnd(0.2, 0.42);
      parts.push(CY(0.05, 0.08, h, 5, 0xcccccc, 0.15, x, h / 2, z));
      parts.push(SP(r, 1, 0xffffff, 0.75, x, h, z, 1, 0.5, 1));
      parts.push(SP(r * 0.3, 0, 0xffffff, 1.6, x + r * 0.4, h + r * 0.3, z));
    }
  } else if (kind === 'magma') {
    parts.push(SP(0.5, 0, 0x554040, 0, 0, 0.15, 0, 1.3, 0.7, 1.2));
    parts.push(SP(0.3, 0, 0xffffff, 1.5, 0.1, 0.38, 0.05, 1.1, 0.5, 1));
    parts.push(CN(0.14, 0.6, 4, 0xffffff, 1.2, -0.3, 0.35, 0.2, 0.3, 0, 0.4));
    parts.push(CN(0.1, 0.45, 4, 0xffffff, 1.2, 0.35, 0.3, -0.25, -0.3, 0, -0.3));
  } else {
    // salt
    for (let i = 0; i < 5; i++) {
      const s = rnd(0.18, 0.45);
      parts.push(B(s, s, s, 0xffffff, 0.4, rnd(-0.4, 0.4), s * 0.4, rnd(-0.4, 0.4), rnd(-0.5, 0.5), rnd(0, 3), rnd(-0.5, 0.5)));
    }
  }
  return merge(parts);
}

// ---------- 武器视图模型（枪口朝 -z） ----------
function glove() {
  return [B(0.09, 0.09, 0.34, 0x7a5230, 0, 0.03, -0.14, 0.2, 0.35, 0, 0), B(0.11, 0.05, 0.1, 0x3a3d44, 0, 0.03, -0.03, 0.06, 0.35, 0, 0)];
}
const GM = 0x3a3f4a, DK = 0x22252b, ST = 0x8a8f98, WD = 0x8a5a2a;

export function buildViewModels() {
  const V = {};
  V.pickaxe = merge([
    CY(0.024, 0.03, 0.72, 6, WD, 0, 0, 0.02, -0.12, 0.5, 0, 0),
    B(0.46, 0.07, 0.07, ST, 0, 0, 0.34, -0.42, 0, 0, 0),
    CN(0.05, 0.2, 4, ST, 0, 0.3, 0.34, -0.42, 0, 0, -Math.PI / 2),
    CN(0.05, 0.2, 4, ST, 0, -0.3, 0.34, -0.42, 0, 0, Math.PI / 2),
    ...glove(),
  ]);
  V.flamethrower = merge([
    B(0.1, 0.14, 0.5, GM, 0, 0, 0, -0.1),
    CY(0.035, 0.05, 0.36, 8, ST, 0, 0, 0.01, -0.5, Math.PI / 2, 0, 0),
    CY(0.075, 0.075, 0.32, 8, 0xd9823f, 0.35, 0, -0.13, -0.08, Math.PI / 2, 0, 0),
    CY(0.02, 0.02, 0.3, 5, DK, 0, 0.07, 0.03, -0.3, Math.PI / 2, 0, 0),
    SP(0.028, 0, 0xd9a04a, 3.2, 0, 0.01, -0.7),
    B(0.11, 0.04, 0.2, 0xd9823f, 0.6, 0, 0.09, -0.05),
    ...glove(),
  ]);
  V.cryocannon = merge([
    B(0.11, 0.15, 0.46, GM, 0, 0, 0, -0.1),
    CY(0.06, 0.075, 0.32, 8, 0xa9c8d8, 0.4, 0, 0.01, -0.48, Math.PI / 2, 0, 0),
    CY(0.08, 0.08, 0.3, 8, 0x6fa8c8, 0.5, 0, -0.14, -0.06, Math.PI / 2, 0, 0),
    TR(0.085, 0.015, 0x6fa8c8, 1.6, 0, 0.01, -0.4, 0, 0, 0),
    TR(0.085, 0.015, 0x6fa8c8, 1.6, 0, 0.01, -0.5, 0, 0, 0),
    ...glove(),
  ]);
  const drillCone = (s) => [
    CN(0.1, 0.42, 8, ST, 0, s * 0.12, 0, -0.5, -Math.PI / 2, 0, 0),
    CY(0.1, 0.1, 0.06, 8, DK, 0, s * 0.12, 0, -0.3, Math.PI / 2, 0, 0),
    TR(0.1, 0.018, 0xd9823f, 0.8, s * 0.12, 0, -0.36, 0, 0, 0),
  ];
  V.drills = merge([B(0.38, 0.18, 0.3, 0xd9823f, 0.15, 0, 0, -0.12), ...drillCone(-1), ...drillCone(1), B(0.3, 0.05, 0.12, DK, 0, 0, 0.11, -0.12), ...glove()]);
  V.satchel = merge([
    B(0.3, 0.2, 0.26, 0x5a6a3a, 0, 0, 0, -0.2),
    B(0.31, 0.04, 0.27, DK, 0, 0, 0.05, -0.2),
    SP(0.03, 0, 0xc8504a, 3.4, 0, 0.12, -0.2),
    CY(0.02, 0.02, 0.16, 5, ST, 0, 0.1, 0.14, -0.2),
    ...glove(),
  ]);
  V.shotgun = merge([
    CY(0.03, 0.03, 0.62, 6, DK, 0, 0, 0.035, -0.42, Math.PI / 2, 0, 0),
    CY(0.026, 0.026, 0.5, 6, GM, 0, 0, -0.02, -0.36, Math.PI / 2, 0, 0),
    B(0.07, 0.12, 0.3, GM, 0, 0, 0, -0.02),
    B(0.075, 0.05, 0.16, 0x6fa8c8, 0.5, 0, 0.07, 0.0),
    B(0.06, 0.11, 0.26, WD, 0, 0, -0.04, 0.22, 0.12, 0, 0),
    B(0.06, 0.07, 0.14, WD, 0, 0, -0.06, -0.2, 0, 0, 0),
    ...glove(),
  ]);
  V.launcher = merge([
    CY(0.07, 0.07, 0.5, 8, GM, 0, 0, 0.03, -0.38, Math.PI / 2, 0, 0),
    CY(0.08, 0.08, 0.05, 8, DK, 0, 0, 0.03, -0.63, Math.PI / 2, 0, 0),
    CY(0.1, 0.1, 0.17, 8, 0x4a4f5a, 0, 0, -0.05, -0.06, Math.PI / 2, 0, 0),
    B(0.08, 0.1, 0.3, GM, 0, 0, 0, 0.12),
    B(0.09, 0.04, 0.2, 0x6fa8c8, 0.5, 0, 0.09, 0.12),
    ...glove(),
  ]);
  V.sentry = merge([
    B(0.2, 0.16, 0.3, GM, 0, 0, 0, -0.18),
    CY(0.04, 0.04, 0.3, 6, ST, 0, 0, 0.02, -0.42, Math.PI / 2, 0, 0),
    B(0.22, 0.05, 0.1, 0x6fa8c8, 0.8, 0, 0.1, -0.18),
    ...glove(),
  ]);
  V.platformgun = merge([
    B(0.12, 0.14, 0.34, GM, 0, 0, 0, -0.1),
    B(0.34, 0.07, 0.3, 0x6fa8c8, 0.4, 0, 0.01, -0.4),
    CY(0.06, 0.06, 0.2, 6, 0xa9c8d8, 0.9, 0, 0.01, -0.58, Math.PI / 2, 0, 0),
    B(0.14, 0.06, 0.14, DK, 0, 0, 0.11, -0.1),
    ...glove(),
  ]);
  const barrels = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    barrels.push(CY(0.017, 0.017, 0.62, 5, ST, 0, Math.cos(a) * 0.048, Math.sin(a) * 0.048, 0, Math.PI / 2, 0, 0));
  }
  barrels.push(CY(0.085, 0.085, 0.05, 8, DK, 0, 0, 0, -0.52, Math.PI / 2, 0, 0));
  barrels.push(CY(0.085, 0.085, 0.05, 8, DK, 0, 0, 0, -0.25, Math.PI / 2, 0, 0));
  V.minigun = {
    body: merge([
      B(0.17, 0.19, 0.36, GM, 0, 0, -0.02, 0.02),
      B(0.18, 0.05, 0.2, 0x7fae6a, 0.5, 0, 0.1, 0.02),
      B(0.3, 0.05, 0.06, DK, 0, 0, 0.12, -0.3),
      B(0.05, 0.16, 0.06, DK, 0, 0.13, 0.02, -0.3),
      B(0.05, 0.16, 0.06, DK, 0, -0.13, 0.02, -0.3),
      ...glove(),
    ]),
    spin: merge(barrels),
    spinZ: -0.45,
  };
  V.cannon = merge([
    CY(0.075, 0.09, 0.72, 8, DK, 0, 0, 0.03, -0.46, Math.PI / 2, 0, 0),
    CY(0.1, 0.1, 0.08, 8, ST, 0, 0, 0.03, -0.8, Math.PI / 2, 0, 0),
    B(0.15, 0.17, 0.4, 0x4a5a3a, 0, 0, 0, 0.02),
    B(0.16, 0.05, 0.22, 0x7fae6a, 0.5, 0, 0.11, 0.02),
    ...glove(),
  ]);
  V.shieldgen = merge([
    CY(0.17, 0.17, 0.05, 10, GM, 0, 0, 0, -0.2, Math.PI / 2, 0, 0),
    SP(0.08, 1, 0x7fae6a, 2.6, 0, 0, -0.25),
    TR(0.12, 0.015, 0x7fae6a, 2.0, 0, 0, -0.24, 0, 0, 0),
    B(0.07, 0.1, 0.2, DK, 0, 0, 0, 0.0),
    ...glove(),
  ]);
  V.zipline = merge([
    B(0.08, 0.12, 0.34, GM, 0, 0, 0, -0.08),
    CY(0.02, 0.02, 0.4, 6, ST, 0, 0, 0.02, -0.42, Math.PI / 2, 0, 0),
    CN(0.05, 0.14, 4, 0x7fae6a, 0.6, 0, 0.02, -0.66, -Math.PI / 2, 0, 0),
    CY(0.07, 0.07, 0.06, 8, 0x7fae6a, 0.4, 0, -0.1, -0.1, 0, 0, Math.PI / 2),
    ...glove(),
  ]);
  V.rifle = merge([
    CY(0.018, 0.018, 0.56, 6, DK, 0, 0, 0.03, -0.5, Math.PI / 2, 0, 0),
    B(0.06, 0.11, 0.42, GM, 0, 0, 0, -0.08),
    CY(0.026, 0.026, 0.18, 6, DK, 0, 0, 0.1, -0.1, Math.PI / 2, 0, 0),
    B(0.065, 0.04, 0.2, 0xd9b85a, 0.5, 0, 0.065, -0.12),
    B(0.05, 0.1, 0.24, DK, 0, 0, -0.03, 0.22, 0.1, 0, 0),
    B(0.05, 0.14, 0.06, DK, 0, 0, -0.1, -0.14, 0.2, 0, 0),
    ...glove(),
  ]);
  V.boomstick = merge([
    CY(0.03, 0.03, 0.44, 6, DK, 0, 0.032, 0.03, -0.36, Math.PI / 2, 0, 0),
    CY(0.03, 0.03, 0.44, 6, DK, 0, -0.032, 0.03, -0.36, Math.PI / 2, 0, 0),
    B(0.13, 0.07, 0.14, GM, 0, 0, 0.0, -0.1),
    B(0.07, 0.11, 0.26, WD, 0, 0, -0.04, 0.14, 0.2, 0, 0),
    ...glove(),
  ]);
  V.grapple = merge([
    B(0.07, 0.1, 0.4, GM, 0, 0, 0, -0.1),
    B(0.44, 0.025, 0.035, ST, 0, 0, 0.05, -0.3),
    CN(0.04, 0.16, 4, 0xd9b85a, 0.7, 0, 0.03, -0.44, -Math.PI / 2, 0, 0),
    CY(0.05, 0.05, 0.1, 8, 0xd9b85a, 0.3, 0, -0.08, -0.05, 0, 0, Math.PI / 2),
    ...glove(),
  ]);
  V.flaregun = merge([
    B(0.06, 0.1, 0.2, 0xd9823f, 0.2, 0, 0, -0.06),
    CY(0.032, 0.036, 0.22, 6, 0xd9a04a, 0.6, 0, 0.02, -0.26, Math.PI / 2, 0, 0),
    B(0.06, 0.12, 0.07, DK, 0, 0, -0.08, 0.02, 0.2, 0, 0),
    ...glove(),
  ]);
  V.grenade = merge([SP(0.07, 0, 0x5a6a3a, 0, 0, 0, -0.2), SP(0.03, 0, 0xc8504a, 3, 0, 0.08, -0.2), ...glove()]);
  V.flare = merge([CY(0.025, 0.025, 0.22, 6, 0xff5a3a, 0.6, 0, 0, -0.2, Math.PI / 2, 0, 0), ...glove()]);
  return V;
}

// 投射物
export function buildProjectiles() {
  return {
    grenade: merge([SP(0.13, 0, 0x5a6a3a, 0, 0, 0, 0), SP(0.05, 0, 0xc8504a, 3, 0, 0.12, 0)]),
    rocket: merge([CY(0.07, 0.07, 0.4, 6, 0x3a3f4a, 0, 0, 0, 0, Math.PI / 2, 0, 0), CN(0.07, 0.18, 6, 0xd9823f, 0.8, 0, 0, 0.28, Math.PI / 2, 0, 0), SP(0.06, 0, 0xd9bc7a, 3, 0, 0, -0.24)]),
    acid: merge([SP(0.2, 0, 0x9fc45a, 2.2, 0, 0, 0), SP(0.12, 0, 0xd8ff8a, 3, 0.08, 0.05, 0.06)]),
    fire: merge([SP(0.26, 0, 0xd9803f, 2.6, 0, 0, 0), SP(0.15, 0, 0xffe066, 3, 0.1, 0.06, 0.08)]),
    flare: merge([SP(0.09, 0, 0xffffff, 4, 0, 0, 0)]),
    axe: merge([B(0.05, 0.34, 0.03, ST, 0, 0, 0, 0), B(0.24, 0.14, 0.03, 0xa9c8d8, 0.5, 0, 0.18, 0)]),
    lure: merge([SP(0.14, 0, 0x7fc4d6, 3, 0, 0, 0), TR(0.2, 0.02, 0x7fc4d6, 2, 0, 0, 0, Math.PI / 2, 0, 0)]),
    ifg: merge([SP(0.12, 0, 0xffe066, 3, 0, 0, 0), TR(0.18, 0.02, 0xffe066, 2, 0, 0, 0)]),
    shield: merge([SP(0.14, 0, 0x7fae6a, 3, 0, 0, 0)]),
    platform: merge([CY(0.16, 0.16, 0.05, 8, 0x6fa8c8, 1.5, 0, 0, 0)]),
    satchel: merge([B(0.3, 0.2, 0.26, 0x5a6a3a, 0, 0, 0, 0), SP(0.05, 0, 0xc8504a, 3.5, 0, 0.13, 0)]),
    zipanchor: merge([CN(0.07, 0.24, 5, 0x7fae6a, 0.8, 0, 0, 0, -Math.PI / 2, 0, 0)]),
    bomblet: merge([SP(0.09, 0, 0xd9a04a, 2.5, 0, 0, 0)]),
  };
}

export function glowMat(params) {
  return makeGlowMaterial(params);
}
