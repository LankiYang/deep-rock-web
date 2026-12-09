// 六层结构化洞穴程序生成：
// L1 任务拓扑与洞穴复杂度(1~3) -> L2 12种参数化CSG房间模板 -> L3 五大群系宏观地质雕刻
// -> L4 出生第一眼黄金构图/揭示台入口/章节压实土门控 -> L5 四职业高光槽位+严格双向步行可达
// -> L6 聚落式地标布景、分段硝晶/墨晶经济曲线与撤离回环
import { RNG, Simplex, clamp } from './util.js';
import { MAT } from './materials.js';

export const WORLD_W = 120;
export const WORLD_H = 72;
export const WORLD_D = 120;

const LEN = {
  1: { name: '短', morkite: 110, eggs: 3, bosses: 1, aquarqs: 4, secondary: 3, veins: 0.85, swarm: 0.85, time: 1.0, routeScale: 0.72, targetMin: [4, 6], paceLabel: '约 4–6 分钟' },
  2: { name: '中', morkite: 170, eggs: 5, bosses: 2, aquarqs: 6, secondary: 5, veins: 1.08, swarm: 1.0, time: 1.25, routeScale: 0.88, targetMin: [6, 9], paceLabel: '约 6–9 分钟' },
  3: { name: '长', morkite: 240, eggs: 7, bosses: 3, aquarqs: 8, secondary: 6, veins: 1.30, swarm: 1.18, time: 1.5, routeScale: 1.0, targetMin: [9, 13], paceLabel: '约 9–13 分钟' },
};
export function lengthSpec(len) {
  return LEN[len] || LEN[2];
}

const COMP = {
  1: { level: 1, name: '简明', pips: '◆', vertMul: 0.72, sideAdd: 0, pocketCount: 1, loopChance: 0.28, chasmMax: 1, highVeinFrac: 0.18, desc: '视野通透、落差平缓，主脉清晰易读' },
  2: { level: 2, name: '标准', pips: '◆◆', vertMul: 1.0, sideAdd: 1, pocketCount: 1, loopChance: 0.48, chasmMax: 3, highVeinFrac: 0.30, desc: '双层错台、侧翼宝藏窟与跨谷滑索窗口' },
  3: { level: 3, name: '复杂', pips: '◆◆◆', vertMul: 1.24, sideAdd: 2, pocketCount: 2, loopChance: 0.68, chasmMax: 4, highVeinFrac: 0.42, desc: '深渊裂谷、多环立体交错与悬挑岩棚' },
};
export function complexitySpec(comp) {
  return COMP[comp] || COMP[2];
}

export const ROOM_TEMPLATES = {
  landing_bay: { id: 'landing_bay', name: '着陆迎宾厅' },
  canyon_bridge: { id: 'canyon_bridge', name: '天然石桥峡谷' },
  terraced_bowl: { id: 'terraced_bowl', name: '阶梯台地厅' },
  pillar_arena: { id: 'pillar_arena', name: '环形石柱竞技场' },
  spiral_sinkhole: { id: 'spiral_sinkhole', name: '螺旋深井厅' },
  twin_arch: { id: 'twin_arch', name: '双拱门通厅' },
  cathedral_vault: { id: 'cathedral_vault', name: '穹顶大教堂' },
  overhang_shelf: { id: 'overhang_shelf', name: '双层悬棚洞' },
  rift_trench: { id: 'rift_trench', name: '裂谷沟壑厅' },
  organic_hive: { id: 'organic_hive', name: '多室虫巢囊' },
  balcony_overlook: { id: 'balcony_overlook', name: '悬崖观景露台' },
  treasure_grotto: { id: 'treasure_grotto', name: '隐秘宝藏窟' },
};

// 五大群系对主脉/普通厅的模板偏好权重（确保不同群系有截然不同的空间骨架）
const BIOME_TEMPLATE_WEIGHTS = {
  crystal: {
    cathedral_vault: 3.0,
    canyon_bridge: 2.6,
    twin_arch: 2.3,
    terraced_bowl: 1.4,
    spiral_sinkhole: 1.3,
    overhang_shelf: 0.8,
    rift_trench: 0.9,
    organic_hive: 0.4,
  },
  salt: {
    terraced_bowl: 3.4,
    canyon_bridge: 2.4,
    twin_arch: 2.0,
    spiral_sinkhole: 1.5,
    overhang_shelf: 1.2,
    rift_trench: 1.1,
    cathedral_vault: 1.0,
    organic_hive: 0.4,
  },
  magma: {
    rift_trench: 3.6,
    canyon_bridge: 2.8,
    twin_arch: 1.8,
    overhang_shelf: 1.3,
    spiral_sinkhole: 1.2,
    terraced_bowl: 0.9,
    cathedral_vault: 1.1,
    organic_hive: 0.5,
  },
  fungus: {
    overhang_shelf: 3.4,
    organic_hive: 2.8,
    terraced_bowl: 1.6,
    twin_arch: 1.5,
    canyon_bridge: 1.3,
    rift_trench: 0.7,
    spiral_sinkhole: 0.8,
    cathedral_vault: 0.7,
  },
  glacial: {
    rift_trench: 2.8,
    spiral_sinkhole: 2.5,
    twin_arch: 2.5,
    canyon_bridge: 2.0,
    cathedral_vault: 1.5,
    terraced_bowl: 1.2,
    overhang_shelf: 0.9,
    organic_hive: 0.3,
  },
};

// ---------- 工具：带严格实际坡度保证的立体盘山缓坡隧道 ----------
function buildWalkableWaypoints(p0, p1, W, H, D, rng, maxSlope = 0.40, lateralBias = 0) {
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
  const horiz = Math.hypot(dx, dz);
  const absDy = Math.abs(dy);
  let pts = [{ x: p0.x, y: p0.y, z: p0.z }];

  if (horiz >= 1 && absDy / horiz <= maxSlope) {
    const perpX = -dz / horiz, perpZ = dx / horiz;
    const bend = rng ? rng.range(-4.5, 4.5) : 0;
    pts.push({
      x: clamp((p0.x + p1.x) * 0.5 + perpX * bend, 12, W - 12),
      y: clamp((p0.y + p1.y) * 0.5, 9, H - 10),
      z: clamp((p0.z + p1.z) * 0.5 + perpZ * bend, 12, D - 12),
    });
    pts.push({ x: p1.x, y: p1.y, z: p1.z });
  } else {
    const cx = W * 0.5, cz = D * 0.5;
    const needHoriz = absDy / maxSlope + 10;
    const segs = clamp(Math.ceil(needHoriz / 14), 2, 6);
    const dirX = horiz > 0.5 ? dx / horiz : 1;
    const dirZ = horiz > 0.5 ? dz / horiz : 0;
    const perpX = -dirZ, perpZ = dirX;
    const mx = (p0.x + p1.x) * 0.5, mz = (p0.z + p1.z) * 0.5;
    const toCenterDot = (cx - mx) * perpX + (cz - mz) * perpZ;
    const side0 = lateralBias !== 0 ? Math.sign(lateralBias) : (toCenterDot >= 0 ? 1 : -1);
    const perSegHoriz = needHoriz / segs;
    const straightStep = horiz / segs;
    const lateralNeed = Math.sqrt(Math.max(49, perSegHoriz * perSegHoriz - straightStep * straightStep));
    const swing = clamp(lateralNeed * 0.62, 8.5, 22);

    for (let s = 1; s < segs; s++) {
      const t = s / segs;
      const sign = s % 2 === 1 ? side0 : -side0;
      const bx = p0.x + dx * t;
      const bz = p0.z + dz * t;
      let wx = bx + perpX * swing * sign;
      let wz = bz + perpZ * swing * sign;
      if (wx < 13 || wx > W - 13 || wz < 13 || wz > D - 13) {
        wx = bx + (cx - bx) * 0.48;
        wz = bz + (cz - bz) * 0.48;
      }
      pts.push({
        x: clamp(wx, 12, W - 12),
        y: clamp(p0.y + dy * t, 9, H - 10),
        z: clamp(wz, 12, D - 12),
      });
    }
    pts.push({ x: p1.x, y: p1.y, z: p1.z });
  }

  // 二次坡度校验：若仍有任意折线段因贴界变陡（> maxSlope * 1.15），向地图中心插入安全弯道拉长水平距离
  for (let round = 0; round < 3; round++) {
    let changed = false;
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const sh = Math.hypot(b.x - a.x, b.z - a.z);
      const sdy = Math.abs(b.y - a.y);
      if (sdy > 1.5 && (sh < 1 || sdy / sh > maxSlope * 1.15)) {
        const need = sdy / maxSlope * 0.6;
        const midX = (a.x + b.x) * 0.5, midZ = (a.z + b.z) * 0.5;
        let vx = W * 0.5 - midX, vz = D * 0.5 - midZ;
        const vl = Math.hypot(vx, vz);
        if (vl < 2) { vx = -(b.z - a.z); vz = b.x - a.x; }
        const nvl = Math.hypot(vx, vz) || 1;
        const shift = clamp(need, 9, 22);
        next.push({
          x: clamp(midX + (vx / nvl) * shift, 12, W - 12),
          y: clamp((a.y + b.y) * 0.5, 9, H - 10),
          z: clamp(midZ + (vz / nvl) * shift, 12, D - 12),
        });
        changed = true;
      }
      next.push(b);
    }
    pts = next;
    if (!changed) break;
  }
  return pts;
}

// 压缩-释放变截面矿道：入口略宽漏斗 -> 中段微收窄(压缩感) -> 出口张开成揭示拱(释放感)
function carvePolylineTunnel(world, pts, baseR, withBridge = false, shaped = false) {
  const nSeg = pts.length - 1;
  const segRadius = (idx) => {
    if (!shaped || nSeg < 2) return [baseR, baseR];
    const t0 = idx / nSeg;
    const t1 = (idx + 1) / nSeg;
    const profile = (t) => {
      if (t <= 0.15) return baseR * 1.14;
      if (t >= 0.85) return baseR * 1.22;
      // 中段轻微收窄，但保证半径不低于 2.55m，绝不卡人
      return Math.max(2.55, baseR * 0.88);
    };
    return [profile(t0), profile(t1)];
  };

  if (withBridge) {
    for (let i = 0; i < nSeg; i++) {
      const a = pts[i], b = pts[i + 1];
      const [r0, r1] = segRadius(i);
      if (shaped) world.genCarveShapedTunnel(a.x, a.y, a.z, b.x, b.y, b.z, r0, r1, true, true);
      else world.genCarveTunnel(a.x, a.y, a.z, b.x, b.y, b.z, r0, true, true);
    }
  }
  for (let i = 0; i < nSeg; i++) {
    const a = pts[i], b = pts[i + 1];
    const [r0, r1] = segRadius(i);
    if (shaped) world.genCarveShapedTunnel(a.x, a.y, a.z, b.x, b.y, b.z, r0, r1, false, false);
    else world.genCarveTunnel(a.x, a.y, a.z, b.x, b.y, b.z, r0, false, false);
  }
}

function pointToSegDist2D(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az;
  const l2 = vx * vx + vz * vz;
  if (l2 < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

function angleDist(a, b) {
  let d = a - b;
  while (d < -Math.PI) d += Math.PI * 2;
  while (d > Math.PI) d -= Math.PI * 2;
  return Math.abs(d);
}

// =========================================================================
// 主生成器：六层结构化洞穴生成管线
// =========================================================================
export function generateWorld(world, seed, opts = {}) {
  const rng = new RNG(seed);
  const noise = new Simplex((seed * 7919 + 13) | 0);
  world.noise = noise;
  const { W, H, D } = world;
  const biome = world.biome;
  const d = world.d, mat = world.mat;
  const spec = lengthSpec(opts.length || 2);
  const comp = complexitySpec(opts.complexity || 2);
  const mission = opts.mission || 'mining';
  const mutator = opts.mutator || 'none';
  d.fill(3);
  mat.fill(MAT.ROCK);

  // =========================================================================
  // L1：分任务宏观拓扑 + 洞穴复杂度(1~3) + 风险-回报宝藏袋 + 撤离回环
  // =========================================================================
  const rooms = [];
  const edges = [];
  const chasmPairs = [];
  const snowZones = [];

  // 群系宏观体量比例调整（晶洞更高挑，菌沼更低矮宽阔）
  const biomeRxMul = biome.id === 'fungus' ? 1.08 : biome.id === 'crystal' ? 0.98 : 1.0;
  const biomeRyMul = biome.id === 'crystal' ? 1.14 : biome.id === 'fungus' ? 0.88 : biome.id === 'glacial' ? 1.06 : 1.0;

  const pushRoom = (x, y, z, rx, ry, rz, role = 'chamber') => {
    const sRx = clamp(rx * (role === 'start' || role === 'arena' ? 1.0 : biomeRxMul), 5.8, 18.2);
    const sRz = clamp(rz * (role === 'start' || role === 'arena' ? 1.0 : biomeRxMul), 5.8, 18.2);
    const sRy = clamp(ry * (role === 'start' ? 1.0 : biomeRyMul), 4.8, 14.2);
    const cx = clamp(x, 14 + sRx * 0.62, W - 14 - sRx * 0.62);
    const cz = clamp(z, 14 + sRz * 0.62, D - 14 - sRz * 0.62);
    const cy = clamp(y, 12 + sRy * 0.56, H - 12 - sRy * 0.56);
    const r = {
      x: cx, y: cy, z: cz, rx: sRx, ry: sRy, rz: sRz,
      floor: clamp(cy - sRy * 0.45, 8.5, H - 15),
      id: rooms.length,
      role,
      template: null,
      yaw: rng.range(0, Math.PI * 2),
      mirror: rng.chance(0.5) ? 1 : -1,
      depth: 0,
      pillars: [],
      landmark: null,
      entryAngles: [],
    };
    rooms.push(r);
    return r;
  };

  const overlaps = (x, y, z, rx, rz, minGap = 3.0) => {
    for (const r of rooms) {
      const dist = Math.hypot(r.x - x, r.z - z);
      if (dist < (Math.max(r.rx, r.rz) + Math.max(rx, rz)) * 0.72 + minGap && Math.abs(r.y - y) < 11) {
        return true;
      }
    }
    return false;
  };

  const hasEdge = (a, b) => edges.some((e) => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a));
  const dist3 = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * 1.4, a.z - b.z);

  const len = clamp(opts.length || 2, 1, 3);
  const rs = spec.routeScale || 0.88;

  if (mission === 'mining') {
    // 采矿远征：高位着陆室 → 章节式深潜主脉 → 侧支矿厅/露台/宝藏窟 → 终末大教堂宝库 + 撤离回环
    // 按 短/中/长 严格控制主脉厅数(4/5/6)与盘山半径，彻底杜绝短图比中图更长的倒挂问题！
    const spineCount = opts.rooms ? Math.max(4, Math.min(8, Math.round(opts.rooms * 0.6))) : (3 + len);
    const ang0 = rng.range(0, Math.PI * 2);
    const dir = rng.chance(0.5) ? 1 : -1;
    const cx0 = W * 0.5, cz0 = D * 0.5;
    const yStart = len === 1 ? 49 : 53;
    const yDrop = clamp((17 + 6 * len) * comp.vertMul, 15, 36);
    const arcSpan = Math.PI * (1.28 + 0.36 * len);
    for (let s = 0; s < spineCount; s++) {
      const t = s / Math.max(1, spineCount - 1);
      const ang = ang0 + dir * (t * arcSpan + rng.range(-0.14, 0.14));
      const rad = (s === 0 ? rng.range(24, 32) : s === spineCount - 1 ? rng.range(10, 18) : rng.range(22, 34)) * rs;
      const rx = s === spineCount - 1 ? rng.range(12.6, 14.4) : s === 0 ? rng.range(9.8, 11.2) : rng.range(8.4, 11.4);
      const rz = s === spineCount - 1 ? rng.range(12.6, 14.4) : s === 0 ? rng.range(9.8, 11.2) : rng.range(8.4, 11.4);
      const ry = s === spineCount - 1 ? rng.range(8.8, 10.4) : s === 0 ? rng.range(6.4, 7.5) : rng.range(6.0, 8.4);
      const y = yStart - t * yDrop + rng.range(-1.8, 1.8);
      const role = s === 0 ? 'start' : s === spineCount - 1 ? 'vault' : 'spine';
      pushRoom(cx0 + Math.cos(ang) * rad, y, cz0 + Math.sin(ang) * rad, rx, ry, rz, role);
      if (s > 0) edges.push([s - 1, s, 'main']);
    }
    // 撤离回环：让终末宝库（或倒数第二主厅）与中前段形成一条非原路返回通道，避免无聊跑马拉松
    const vaultIdx = spineCount - 1;
    const backTarget = Math.min(2, Math.max(1, Math.floor(spineCount * 0.34)));
    if (vaultIdx - backTarget >= 2) {
      edges.push([vaultIdx, backTarget, 'loop']);
    }

    // 侧翼高台与矿脉支洞（短图 1~2 侧洞紧凑干练，长图 3~5 侧洞层次丰富）
    const sideTarget = len + Math.min(comp.sideAdd, len === 1 ? 1 : 2);
    let tries = 0;
    while (rooms.length < spineCount + sideTarget && tries++ < 340) {
      const parentIdx = rng.int(1, spineCount - 1);
      const pr = rooms[parentIdx];
      const ang = rng.range(0, Math.PI * 2);
      const dist = rng.range(17, 26) * (0.84 + 0.16 * rs);
      const rx = rng.range(6.8, 9.6), rz = rng.range(6.8, 9.6), ry = rng.range(5.2, 7.4);
      const nx = clamp(pr.x + Math.cos(ang) * dist, 15 + rx * 0.5, W - 15 - rx * 0.5);
      const nz = clamp(pr.z + Math.sin(ang) * dist, 15 + rz * 0.5, D - 15 - rz * 0.5);
      const ny = clamp(pr.y + rng.range(-6.5, 7.5) * comp.vertMul, 14 + ry * 0.5, H - 14 - ry * 0.5);
      if (overlaps(nx, ny, nz, rx, rz, 2.5)) continue;
      const nr = pushRoom(nx, ny, nz, rx, ry, rz, ny > pr.y + 3.6 ? 'balcony' : 'alcove');
      edges.push([parentIdx, nr.id, 'branch']);
      if (Math.abs(nr.y - pr.y) >= 6.0 && Math.hypot(nr.x - pr.x, nr.z - pr.z) < 26) {
        chasmPairs.push([parentIdx, nr.id]);
      }
    }
  } else if (mission === 'aquarq') {
    // 定点采集：中央巨型多层环廊露天坑 + 精准匹配目标数的辐射晶核洞龛（4 / 6 / 8 个）
    const pitR = len === 1 ? 15.6 : 17.2;
    const pit = pushRoom(W * 0.5, 34.5, D * 0.5, pitR, 12.6, pitR, 'start');
    pit.floor = 23.0;
    const spokes = 2 + len * 2;
    const baseAng = rng.range(0, Math.PI * 2);
    for (let s = 0; s < spokes; s++) {
      const ang = baseAng + (s / spokes) * Math.PI * 2 + rng.range(-0.14, 0.14);
      const upper = s % 2 === 1;
      const dist = rng.range(22, 33) * (0.82 + 0.18 * rs);
      const rx = rng.range(7.4, 10.6), rz = rng.range(7.4, 10.6), ry = rng.range(5.4, 7.6);
      const y = upper ? rng.range(39, 46 + (comp.level - 1) * 1.6) : rng.range(23, 29);
      const r = pushRoom(W * 0.5 + Math.cos(ang) * dist, y, D * 0.5 + Math.sin(ang) * dist, rx, ry, rz, upper ? 'balcony' : 'alcove');
      edges.push([0, r.id, upper ? 'rim' : 'main']);
      if (upper) chasmPairs.push([0, r.id]);
    }
    // 精选 2~4 条外环捷径，去除冗余面条式隧道绕路
    for (let s = 1; s < rooms.length; s++) {
      const nxt = s === rooms.length - 1 ? 1 : s + 1;
      if (s % 2 === 1 || rng.chance(comp.loopChance * 0.35)) edges.push([s, nxt, 'loop']);
    }
  } else if (mission === 'elimination') {
    // 歼灭行动：高位空降厅 → 立体中枢 → 环形石柱无畏竞技场(压实土门控隔离) + 精准补给支洞
    const startZ = D * (0.5 - 0.24 * rs);
    pushRoom(W * 0.5 + rng.range(-12, 12) * rs, len === 1 ? 49 : 53, startZ, 10.2, 6.8, 10.2, 'start');
    pushRoom(W * 0.5 + rng.range(-6, 6), 38, D * 0.5, 12.2, 8.6, 12.2, 'hub');
    edges.push([0, 1, 'main']);
    const bossN = spec.bosses;
    const baseAng = rng.range(0, Math.PI * 2);
    for (let q = 0; q < bossN; q++) {
      const ang = baseAng + (q / Math.max(1, bossN)) * Math.PI * 1.45 + 0.35;
      const dist = rng.range(25, 34) * (0.82 + 0.18 * rs);
      const y = rng.range(24, 33);
      const arena = pushRoom(W * 0.5 + Math.cos(ang) * dist, y, D * 0.5 + Math.sin(ang) * dist, 14.8, 9.2, 14.8, 'arena');
      edges.push([1, arena.id, 'main']);
    }
    const supplyN = len === 1 ? (1 + Math.min(1, comp.sideAdd)) : (2 + comp.sideAdd);
    let tries = 0;
    while (rooms.length < 2 + bossN + supplyN && tries++ < 300) {
      const rx = rng.range(7.2, 9.8), rz = rng.range(7.2, 9.8), ry = rng.range(5.4, 7.2);
      const spread = 32 * (0.78 + 0.22 * rs);
      const x = clamp(W * 0.5 + rng.range(-spread, spread), 18, W - 18);
      const z = clamp(D * 0.5 + rng.range(-spread, spread), 18, D - 18);
      const y = rng.range(23, 47);
      if (overlaps(x, y, z, rx, rz, 3.0)) continue;
      const r = pushRoom(x, y, z, rx, ry, rz, 'alcove');
      let best = 1, bd = 1e9;
      for (let i = 0; i < r.id; i++) {
        const dd = dist3(rooms[i], r);
        if (dd < bd) { bd = dd; best = i; }
      }
      edges.push([best, r.id, 'branch']);
    }
    if (rooms.length >= 4) {
      const a = 2, b = rooms.length - 1;
      if (a !== b && !hasEdge(a, b)) edges.push([a, b, 'loop']);
    }
  } else {
    // 虫蛋狩猎：高位着陆室 → 中央中枢 → 与虫蛋配额精准匹配的有机虫巢囊（4 / 6 / 8 个，告别大量空洞绕路）
    const startZ = D * (0.5 - 0.24 * rs);
    pushRoom(W * 0.5 + rng.range(-12, 12) * rs, len === 1 ? 50 : 54, startZ, 10.2, 6.8, 10.2, 'start');
    pushRoom(W * 0.5 + rng.range(-5, 5), 37, D * 0.52, 13.0, 9.4, 13.0, 'hub');
    edges.push([0, 1, 'main']);
    const nests = 2 + len * 2;
    const baseAng = rng.range(0, Math.PI * 2);
    for (let s = 0; s < nests; s++) {
      const ang = baseAng + (s / nests) * Math.PI * 2 + rng.range(-0.16, 0.16);
      const high = s % 3 === 0;
      const dist = rng.range(22, 34) * (0.80 + 0.20 * rs);
      const rx = rng.range(7.8, 10.8), rz = rng.range(7.8, 10.8), ry = rng.range(5.6, 8.0);
      const y = high ? rng.range(41, 49) : rng.range(22, 32);
      const r = pushRoom(W * 0.5 + Math.cos(ang) * dist, y, D * 0.5 + Math.sin(ang) * dist, rx, ry, rz, high ? 'balcony' : 'nest');
      edges.push([1, r.id, 'main']);
      if (high) chasmPairs.push([1, r.id]);
    }
    for (let s = 2; s < rooms.length; s++) {
      const nxt = s === rooms.length - 1 ? 2 : s + 1;
      if (s % 2 === 0 || rng.chance(comp.loopChance * 0.32)) edges.push([s, nxt, 'loop']);
    }
  }

  // 风险-回报侧翼「隐秘宝藏窟（Treasure Pocket）」：短图 1 个、中长图按复杂度 1~2 个
  const wantPockets = len === 1 ? 1 : comp.pocketCount;
  const pocketParents = rooms.filter((r) => r.id > 0 && r.role !== 'arena');
  let pocketAdded = 0;
  let pocketTries = 0;
  while (pocketAdded < wantPockets && pocketParents.length && pocketTries++ < 220) {
    const pr = rng.pick(pocketParents);
    const ang = rng.range(0, Math.PI * 2);
    const dist = rng.range(15, 22);
    const rx = rng.range(6.2, 7.4), rz = rng.range(6.2, 7.4), ry = rng.range(6.0, 7.6);
    const nx = clamp(pr.x + Math.cos(ang) * dist, 15 + rx * 0.6, W - 15 - rx * 0.6);
    const nz = clamp(pr.z + Math.sin(ang) * dist, 15 + rz * 0.6, D - 15 - rz * 0.6);
    const ny = clamp(pr.y + rng.range(-4.0, 4.0), 14 + ry * 0.5, H - 14 - ry * 0.5);
    if (overlaps(nx, ny, nz, rx, rz, 2.0)) continue;
    const pk = pushRoom(nx, ny, nz, rx, ry, rz, 'pocket');
    edges.push([pr.id, pk.id, 'branch']);
    pocketAdded++;
  }

  // 额外补最多 2 条环形捷径（保持洞穴路网精炼可读，避免隧道过多导致迷路）
  let extraLoops = 0;
  const maxExtraLoops = len === 1 ? 1 : 2;
  for (let a = 1; a < rooms.length && extraLoops < maxExtraLoops; a++) {
    for (let b = a + 2; b < rooms.length && extraLoops < maxExtraLoops; b++) {
      if (hasEdge(a, b)) continue;
      if (rooms[a].role === 'pocket' || rooms[b].role === 'pocket') continue;
      if (dist3(rooms[a], rooms[b]) < 34 && rng.chance(comp.loopChance * 0.45)) {
        edges.push([a, b, 'loop']);
        extraLoops++;
      }
    }
  }

  // 至少保证每张图存在一条非树回环边，杜绝纯死胡同单线跑撤离
  const loopEdgeCount = () => edges.filter((e) => e[2] === 'loop').length;
  if (loopEdgeCount() === 0 && rooms.length >= 4) {
    let bestPair = null, bestD = 1e9;
    for (let a = 1; a < rooms.length; a++) {
      for (let b = a + 2; b < rooms.length; b++) {
        if (hasEdge(a, b)) continue;
        const dd = dist3(rooms[a], rooms[b]);
        if (dd < bestD) { bestD = dd; bestPair = [a, b]; }
      }
    }
    if (bestPair) edges.push([bestPair[0], bestPair[1], 'loop']);
  }

  const start = rooms[0];

  // 计算房间图邻接表与图深度（章节号 depth）
  const adj = Array.from({ length: rooms.length }, () => []);
  for (const [a, b, kind] of edges) {
    adj[a].push({ to: b, kind });
    adj[b].push({ to: a, kind });
    const angAB = Math.atan2(rooms[b].z - rooms[a].z, rooms[b].x - rooms[a].x);
    rooms[a].entryAngles.push(angAB);
    rooms[b].entryAngles.push(angAB + Math.PI);
  }
  const graphDepth = new Int32Array(rooms.length).fill(999);
  graphDepth[0] = 0;
  const gq = [0];
  for (let hi = 0; hi < gq.length; hi++) {
    const u = gq[hi];
    for (const nb of adj[u]) {
      if (graphDepth[nb.to] > graphDepth[u] + 1) {
        graphDepth[nb.to] = graphDepth[u] + 1;
        gq.push(nb.to);
      }
    }
  }
  let maxDepth = 1;
  for (let i = 0; i < rooms.length; i++) {
    rooms[i].depth = graphDepth[i] >= 999 ? 1 : graphDepth[i];
    if (rooms[i].depth > maxDepth) maxDepth = rooms[i].depth;
  }

  // 确定出生厅主视线方向（正对第一个连接的主通道房间）
  const firstNeighborEdge = adj[0].find((e) => e.kind === 'main') || adj[0][0];
  const primaryExitRoom = firstNeighborEdge ? rooms[firstNeighborEdge.to] : rooms[Math.min(1, rooms.length - 1)];
  const exitDx0 = primaryExitRoom.x - start.x;
  const exitDz0 = primaryExitRoom.z - start.z;
  const exitLen0 = Math.hypot(exitDx0, exitDz0) || 1;
  const exitDirX = exitDx0 / exitLen0;
  const exitDirZ = exitDz0 / exitLen0;
  start.yaw = Math.atan2(exitDirZ, exitDirX);

  // 让主脉房间默认朝向“进入 -> 出口”自然流动方向，使石桥峡谷、双拱厅与裂谷沟壑顺着探索路线展开！
  for (const r of rooms) {
    if (r === start) continue;
    const parentNb = adj[r.id].find((e) => rooms[e.to].depth < r.depth) || adj[r.id][0];
    const childNb = adj[r.id].find((e) => rooms[e.to].depth > r.depth && e.kind === 'main');
    if (parentNb && childNb) {
      const pR = rooms[parentNb.to], cR = rooms[childNb.to];
      r.yaw = Math.atan2(cR.z - pR.z, cR.x - pR.x);
    } else if (parentNb) {
      const pR = rooms[parentNb.to];
      r.yaw = Math.atan2(r.z - pR.z, r.x - pR.x);
    }
  }

  // =========================================================================
  // L2：为每个房间分配 12 种参数化 CSG 模板（群系权重 + 同局相邻主厅零重复！）
  // =========================================================================
  const weights = BIOME_TEMPLATE_WEIGHTS[biome.id] || BIOME_TEMPLATE_WEIGHTS.crystal;
  const templateUsage = {};

  const pickWeightedTemplate = (room, pool) => {
    const neighborTemplates = new Set(adj[room.id].map((nb) => rooms[nb.to].template).filter(Boolean));
    let candidates = pool.filter((t) => !neighborTemplates.has(t));
    if (!candidates.length) candidates = pool.slice();
    // 强烈偏好本局尚未出现过的模板，最大化空间新鲜感
    const scores = candidates.map((t) => {
      const baseW = weights[t] || 1.0;
      const usedCount = templateUsage[t] || 0;
      const novelBonus = usedCount === 0 ? 2.4 : 1 / (1 + usedCount * 1.15);
      return Math.max(0.08, baseW * novelBonus);
    });
    const total = scores.reduce((a, b) => a + b, 0);
    let pick = rng.next() * total;
    for (let i = 0; i < candidates.length; i++) {
      pick -= scores[i];
      if (pick <= 0) return candidates[i];
    }
    return candidates[0];
  };

  // 第一遍先锁定固定角色模板（start/arena/vault/balcony/pocket），第二遍再按邻接去重给 spine/hub/nest/alcove 选模板 -> 相邻主厅 100% 零重复！
  for (const r of rooms) {
    if (r.role === 'start') {
      r.template = mission === 'aquarq' ? (rng.chance(0.55) ? 'terraced_bowl' : 'spiral_sinkhole') : 'landing_bay';
    } else if (r.role === 'arena') {
      r.template = 'pillar_arena';
    } else if (r.role === 'vault') {
      r.template = 'cathedral_vault';
    } else if (r.role === 'balcony') {
      r.template = 'balcony_overlook';
    } else if (r.role === 'pocket') {
      r.template = 'treasure_grotto';
    }
    if (r.template) templateUsage[r.template] = (templateUsage[r.template] || 0) + 1;
  }
  for (const r of rooms) {
    if (r.template) continue;
    let tpl;
    if (r.role === 'nest') {
      tpl = pickWeightedTemplate(r, ['organic_hive', 'overhang_shelf', 'terraced_bowl', 'twin_arch', 'rift_trench', 'canyon_bridge']);
    } else if (r.role === 'hub') {
      tpl = pickWeightedTemplate(r, ['terraced_bowl', 'twin_arch', 'canyon_bridge', 'overhang_shelf', 'cathedral_vault', 'spiral_sinkhole']);
    } else if (r.role === 'spine') {
      tpl = pickWeightedTemplate(r, ['canyon_bridge', 'terraced_bowl', 'spiral_sinkhole', 'twin_arch', 'overhang_shelf', 'rift_trench', 'cathedral_vault']);
    } else {
      tpl = pickWeightedTemplate(r, ['canyon_bridge', 'terraced_bowl', 'twin_arch', 'overhang_shelf', 'rift_trench', 'organic_hive', 'spiral_sinkhole']);
    }
    r.template = tpl;
    templateUsage[tpl] = (templateUsage[tpl] || 0) + 1;
  }

  // ---------- 12 种参数化 CSG 房间雕刻器 ----------
  const carveRoomTemplate = (r) => {
    const cs = Math.cos(r.yaw), sn = Math.sin(r.yaw);
    const toWorld = (lx, lz) => [r.x + lx * cs - lz * sn, r.z + lx * sn + lz * cs];
    const m = r.mirror;

    switch (r.template) {
      case 'landing_bay': {
        // 01 着陆迎宾厅：宽阔平坦圆形着陆坪 + 后翼微抬天然观景阶 + 高挑迎宾穹顶
        world.genCarveEllipsoid(r.x, r.y, r.z, r.rx, r.ry, r.rz, r.floor);
        world.genCarveEllipsoid(r.x, r.y + r.ry * 0.48, r.z, r.rx * 0.82, r.ry * 0.96, r.rz * 0.82, null);
        // 在背向主出口的一侧叠加微微抬高的天然岩阶（绝不遮挡出口视线！）
        world.genAddDisk(r.x, r.floor + 0.85, r.z, r.rx * 0.96, r.rz * 0.96, 0.85, r.yaw, MAT.ROCK, [Math.PI, 0.92], 0.56);
        // 朝向主出口方向的迎宾拱廊预开阔
        const [ox, oz] = toWorld(r.rx * 0.55, 0);
        world.genCarveOrientedEllipsoid(ox, r.floor + 3.4, oz, r.rx * 0.55, 4.4, 4.8, r.yaw, r.floor);
        r.landmark = { x: r.x, y: r.floor + 1.5, z: r.z, kind: 'landing', label: '空降着陆坪' };
        break;
      }

      case 'canyon_bridge': {
        // 02 天然石桥峡谷：狭长纵深峡槽 + 中段横跨峡谷的厚重天然弧形石桥 + 桥下矿带与侧坡通路
        const longR = clamp(r.rx * 1.24, 9.5, 16.5);
        const wideR = clamp(r.rz * 0.84, 7.2, 12.2);
        const gorgeFloor = Math.max(7.2, r.floor - 2.35);
        world.genCarveOrientedEllipsoid(r.x, r.y - 0.6, r.z, longR, r.ry * 1.12, wideR, r.yaw, gorgeFloor);
        world.genCarveOrientedEllipsoid(r.x, r.y + r.ry * 0.52, r.z, longR * 0.84, r.ry * 0.95, wideR * 0.78, r.yaw, null);
        // 两端抬高桥头露台（齐平 r.floor）
        for (const side of [-1, 1]) {
          const [ex, ez] = toWorld(side * longR * 0.66, 0);
          world.genAddDisk(ex, r.floor - 0.9, ez, longR * 0.42, wideR * 0.92, 1.05, r.yaw, MAT.ROCK);
        }
        // 横跨峡谷中央的天然石桥（带平顶宽阔桥面，宽约 4.6m）
        const [baX, baZ] = toWorld(-longR * 0.58, 0);
        const [bbX, bbZ] = toWorld(longR * 0.58, 0);
        const [bmX, bmZ] = toWorld(0, 0);
        world.genAddCapsule(baX, r.floor - 0.55, baZ, bmX, r.floor + 0.15, bmZ, 2.35, MAT.ROCK, false, r.floor + 0.35);
        world.genAddCapsule(bmX, r.floor + 0.15, bmZ, bbX, r.floor - 0.55, bbZ, 2.35, MAT.ROCK, false, r.floor + 0.35);
        // 桥下净空穿洞，确保桥下也能清晰通行与观景
        const [uaX, uaZ] = toWorld(0, -wideR * 0.72);
        const [ubX, ubZ] = toWorld(0, wideR * 0.72);
        world.genCarveCapsule(uaX, gorgeFloor + 1.0, uaZ, ubX, gorgeFloor + 1.0, ubZ, 1.85);
        // 一侧缓坡连接峡底与桥头，绝不困人
        const [raX, raZ] = toWorld(-longR * 0.42, wideR * 0.52 * m);
        const [rbX, rbZ] = toWorld(longR * 0.35, wideR * 0.52 * m);
        world.genCarveTunnel(raX, gorgeFloor + 1.6, raZ, rbX, r.floor + 1.8, rbZ, 2.5, true, false);
        r.landmark = { x: bmX, y: r.floor + 0.6, z: bmZ, kind: 'bridge', label: '天然石桥' };
        break;
      }

      case 'terraced_bowl': {
        // 03 阶梯台地厅：宽阔圆形/椭圆剧场 + 2~3 层同心半月沉积台地 + 天然连接缓坡
        world.genCarveEllipsoid(r.x, r.y, r.z, r.rx * 1.06, r.ry * 1.08, r.rz * 1.06, r.floor);
        world.genCarveEllipsoid(r.x, r.y + r.ry * 0.50, r.z, r.rx * 0.85, r.ry * 0.96, r.rz * 0.85, null);
        const tiers = r.rx >= 12 ? 3 : 2;
        for (let t = 0; t < tiers; t++) {
          const stepH = 2.1 + t * 2.1;
          const aCenter = r.yaw + m * (0.75 + t * 1.55);
          const halfSpan = t === 0 ? 1.18 : 0.92;
          const inner = 0.48 + t * 0.14;
          if (r.floor + stepH < r.y + r.ry * 0.65) {
            world.genAddDisk(r.x, r.floor + stepH - 0.85, r.z, r.rx * 1.05, r.rz * 1.05, 0.9, 0, MAT.ROCK, [aCenter, halfSpan], inner);
            // 从低一层通往该台地的天然缓坡
            const rampA0 = aCenter - halfSpan * 1.15 * m;
            const rampA1 = aCenter - halfSpan * 0.55 * m;
            const rr = Math.min(r.rx, r.rz) * (inner + 0.18);
            const p0 = { x: r.x + Math.cos(rampA0) * rr, y: r.floor + Math.max(0, stepH - 2.1) + 1.65, z: r.z + Math.sin(rampA0) * rr };
            const p1 = { x: r.x + Math.cos(rampA1) * rr, y: r.floor + stepH + 1.65, z: r.z + Math.sin(rampA1) * rr };
            carvePolylineTunnel(world, [p0, p1], 2.55, true, false);
          }
        }
        r.landmark = { x: r.x, y: r.floor + 2.4, z: r.z, kind: 'terrace', label: '阶梯台地' };
        break;
      }

      case 'pillar_arena': {
        // 04 环形石柱竞技场（Boss战专属）：5m+ 宽无障碍外圈风筝跑道 + 内环 3~4 根对称遮蔽石柱 + 高位狙击壁龛
        const aRx = Math.max(14.8, r.rx);
        const aRz = Math.max(14.8, r.rz);
        r.rx = aRx; r.rz = aRz;
        world.genCarveEllipsoid(r.x, r.y, r.z, aRx, r.ry * 1.08, aRz, r.floor);
        world.genCarveEllipsoid(r.x, r.y + r.ry * 0.52, r.z, aRx * 0.84, r.ry * 1.02, aRz * 0.84, null);
        // 3~4 根石柱严格落在内环 0.42 R 上，并主动避开所有隧道入口方向，保证外圈 0.62~0.96 R 宽敞风筝跑道！
        const pCount = 3 + (rng.chance(0.45) ? 1 : 0);
        let bestPhase = 0, bestClear = -1;
        for (let tryA = 0; tryA < 12; tryA++) {
          const ph = (tryA / 12) * Math.PI * 2;
          let minSep = 99;
          for (let q = 0; q < pCount; q++) {
            const pa = ph + (q / pCount) * Math.PI * 2;
            for (const ea of r.entryAngles) minSep = Math.min(minSep, angleDist(pa, ea));
          }
          if (minSep > bestClear) { bestClear = minSep; bestPhase = ph; }
        }
        for (let q = 0; q < pCount; q++) {
          const ang = bestPhase + (q / pCount) * Math.PI * 2;
          const distR = aRx * 0.42;
          const px = r.x + Math.cos(ang) * distR;
          const pz = r.z + Math.sin(ang) * distR;
          const pr = rng.range(1.35, 1.75);
          world.genAddCapsule(px, r.floor - 1.0, pz, px, r.y + r.ry * 1.25, pz, pr, MAT.ROCK);
          r.pillars.push({ x: px, z: pz, r: pr });
        }
        // 高位狙击壁龛（方便侦察兵抓钩/工程平台点射 Boss 弱点）
        const perchAng = bestPhase + Math.PI / pCount;
        const px2 = r.x + Math.cos(perchAng) * (aRx * 0.88);
        const pz2 = r.z + Math.sin(perchAng) * (aRz * 0.88);
        world.genCarveEllipsoid(px2, r.floor + 5.2, pz2, 4.4, 3.4, 4.4, r.floor + 3.4);
        r.landmark = { x: r.x, y: r.floor + 2.5, z: r.z, kind: 'pillars', label: '石柱竞技场' };
        break;
      }

      case 'spiral_sinkhole': {
        // 05 螺旋深井厅：高耸垂直竖井 + 贴壁盘旋而上的天然石栈道 + 井底矿池
        const sRy = clamp(r.ry * 1.28, 7.6, 13.8);
        r.ry = sRy;
        world.genCarveEllipsoid(r.x, r.y, r.z, r.rx * 0.96, sRy, r.rz * 0.96, r.floor);
        world.genCarveEllipsoid(r.x, r.y + sRy * 0.56, r.z, r.rx * 0.80, sRy * 0.95, r.rz * 0.80, null);
        // 贴壁螺旋石栈道
        const spiralPts = [];
        const steps = 14;
        const rad = Math.min(r.rx, r.rz) * 0.84;
        const climbH = Math.min(sRy * 1.12, H - 14 - r.floor);
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const ang = r.yaw + m * t * Math.PI * 1.95;
          spiralPts.push({
            x: clamp(r.x + Math.cos(ang) * rad, 11, W - 11),
            y: clamp(r.floor + 1.85 + t * climbH, 9, H - 10),
            z: clamp(r.z + Math.sin(ang) * rad, 11, D - 11),
          });
        }
        carvePolylineTunnel(world, spiralPts, 2.75, true, false);
        if (biome.id === 'glacial') {
          snowZones.push({ x: r.x, y: r.floor, z: r.z, r: Math.min(r.rx, r.rz) * 0.72 });
        }
        r.landmark = { x: r.x, y: r.floor + sRy * 0.5, z: r.z, kind: 'sinkhole', label: '螺旋深井' };
        break;
      }

      case 'twin_arch': {
        // 06 双拱门通厅：前后两座洞室由厚重天然巨石拱门分隔，形成纵深画框与黄金炮台咽喉
        const sep = clamp(r.rx * 0.46, 4.4, 6.2);
        const subRx = clamp(r.rx * 0.76, 6.4, 10.5);
        const subRz = clamp(r.rz * 0.94, 7.2, 11.8);
        const [ax, az] = toWorld(-sep, 0);
        const [bx, bz] = toWorld(sep, 0);
        world.genCarveOrientedEllipsoid(ax, r.y, az, subRx, r.ry * 1.04, subRz, r.yaw, r.floor);
        world.genCarveOrientedEllipsoid(bx, r.y + 0.5, bz, subRx, r.ry * 1.08, subRz, r.yaw, r.floor);
        world.genCarveOrientedEllipsoid(r.x, r.y + r.ry * 0.5, r.z, r.rx * 0.95, r.ry * 0.9, subRz * 0.76, r.yaw, null);
        // 中央双翼巨石拱门（拱顶与两翼粗柱，中央留 6.5m 宽大拱道）
        const archHalfW = Math.max(3.6, subRz * 0.54);
        const [lBaseX, lBaseZ] = toWorld(0, -archHalfW);
        const [rBaseX, rBaseZ] = toWorld(0, archHalfW);
        const crownY = Math.min(H - 9, r.floor + r.ry * 1.05);
        world.genAddCapsule(lBaseX, r.floor - 1, lBaseZ, r.x, crownY, r.z, 1.85, MAT.ROCK);
        world.genAddCapsule(rBaseX, r.floor - 1, rBaseZ, r.x, crownY, r.z, 1.85, MAT.ROCK);
        r.pillars.push({ x: lBaseX, z: lBaseZ, r: 1.9 }, { x: rBaseX, z: rBaseZ, r: 1.9 });
        // 确保拱门中央通道净空宽敞
        world.genCarveTunnel(ax, r.floor + 2.2, az, bx, r.floor + 2.2, bz, 3.2, true, false);
        r.landmark = { x: r.x, y: crownY - 1.0, z: r.z, kind: 'arch', label: '双拱门' };
        break;
      }

      case 'cathedral_vault': {
        // 07 穹顶大教堂（终末宝库专属）：高耸哥特尖拱穹顶 + 中央晶塔/石笋祭坛 + 宽阔环厅走道
        const cRy = clamp(r.ry * 1.38, 9.2, 14.5);
        r.ry = cRy;
        world.genCarveEllipsoid(r.x, r.y, r.z, r.rx * 1.04, cRy * 0.88, r.rz * 1.04, r.floor);
        world.genCarveEllipsoid(r.x, r.y + cRy * 0.56, r.z, r.rx * 0.72, cRy * 0.92, r.rz * 0.72, null);
        world.genCarveEllipsoid(r.x, r.y + cRy * 0.98, r.z, r.rx * 0.42, cRy * 0.62, r.rz * 0.42, null);
        // 中央巨型地标晶塔/祭坛柱（四周保留 >= 6m 环厅走道）
        const spireR = clamp(Math.min(r.rx, r.rz) * 0.17, 1.5, 2.3);
        world.genAddCapsule(r.x, r.floor - 1, r.z, r.x, r.floor + cRy * 0.92, r.z, spireR, MAT.ROCK);
        world.genAddEllipsoid(r.x, r.floor + 0.5, r.z, spireR * 1.65, 1.6, spireR * 1.65, MAT.ROCK);
        r.pillars.push({ x: r.x, z: r.z, r: spireR * 1.6 });
        // 四向侧壁高矿壁龛（打造大教堂侧廊节奏）
        for (let q = 0; q < 4; q++) {
          const a = r.yaw + (q / 4) * Math.PI * 2;
          const ax = r.x + Math.cos(a) * r.rx * 0.86;
          const az = r.z + Math.sin(a) * r.rz * 0.86;
          world.genCarveEllipsoid(ax, r.floor + 3.8, az, 3.8, 4.4, 3.8, r.floor + 0.6);
        }
        r.landmark = { x: r.x, y: r.floor + cRy * 0.62, z: r.z, kind: 'cathedral', label: '穹顶圣殿祭坛' };
        break;
      }

      case 'overhang_shelf': {
        // 08 双层悬棚洞：宽阔底层厅 + 半圆悬挑二层岩棚（上下净空充足） + 侧翼天然石坡连接两层
        const oRy = Math.max(7.2, r.ry * 1.08);
        r.ry = oRy;
        world.genCarveEllipsoid(r.x, r.y + 0.6, r.z, r.rx * 1.08, oRy, r.rz * 1.08, r.floor);
        world.genCarveEllipsoid(r.x, r.y + oRy * 0.58, r.z, r.rx * 0.90, oRy * 0.88, r.rz * 0.90, null);
        // 悬挑二层岩棚放在侧方（避开主隧道入口方向）
        const shelfAngle = r.yaw + Math.PI * 0.5 * m;
        const shelfY = r.floor + 4.3;
        world.genAddDisk(r.x, shelfY, r.z, r.rx * 1.04, r.rz * 1.04, 0.68, 0, MAT.ROCK, [shelfAngle, 1.28], 0.16);
        // 保证二层棚顶上方有充足站立净空
        const [sx, sz] = [r.x + Math.cos(shelfAngle) * r.rx * 0.45, r.z + Math.sin(shelfAngle) * r.rz * 0.45];
        world.genCarveEllipsoid(sx, shelfY + 3.2, sz, r.rx * 0.72, 3.4, r.rz * 0.72, shelfY + 0.65);
        // 沿棚边雕刻缓坡，步行可从一楼顺畅登上二楼悬棚
        const rampA0 = shelfAngle - 1.55 * m;
        const rampA1 = shelfAngle - 0.85 * m;
        const rr = Math.min(r.rx, r.rz) * 0.72;
        const p0 = { x: r.x + Math.cos(rampA0) * rr, y: r.floor + 1.9, z: r.z + Math.sin(rampA0) * rr };
        const p1 = { x: r.x + Math.cos(rampA1) * rr, y: shelfY + 2.35, z: r.z + Math.sin(rampA1) * rr };
        carvePolylineTunnel(world, [p0, p1], 2.5, true, false);
        r.landmark = { x: sx, y: shelfY + 0.8, z: sz, kind: 'shelf', label: '双层悬挑岩棚' };
        break;
      }

      case 'rift_trench': {
        // 09 裂谷沟壑厅（熔火/冰川灵魂地形）：狭长 V 型地裂 + 低洼沟底 + 两侧崖边走道 + 天然石梁跨桥
        const longR = clamp(r.rx * 1.28, 9.8, 16.6);
        const wideR = clamp(r.rz * 0.86, 7.4, 12.2);
        const trenchFloor = Math.max(7.2, r.floor - 2.3);
        world.genCarveOrientedEllipsoid(r.x, r.y, r.z, longR, r.ry * 1.15, wideR, r.yaw, r.floor);
        world.genCarveOrientedEllipsoid(r.x, r.y + r.ry * 0.56, r.z, longR * 0.90, r.ry * 0.98, wideR * 0.62, r.yaw, null);
        // 沿长轴劈开中央窄地裂沟壑
        const [taX, taZ] = toWorld(-longR * 0.68, 0);
        const [tbX, tbZ] = toWorld(longR * 0.68, 0);
        world.genCarveOrientedEllipsoid(r.x, r.floor - 0.6, r.z, longR * 0.74, 3.0, Math.max(2.3, wideR * 0.30), r.yaw, trenchFloor);
        // 跨裂谷中央天然岩梁过道（确保跨谷步行顺畅，同时保留前后两段深沟！）
        const [caX, caZ] = toWorld(0, -wideR * 0.62);
        const [cbX, cbZ] = toWorld(0, wideR * 0.62);
        world.genAddCapsule(caX, r.floor - 0.55, caZ, cbX, r.floor - 0.55, cbZ, 2.15, MAT.ROCK, false, r.floor + 0.15);
        // 沟底一端缓坡回升至主平面
        world.genCarveTunnel(taX, trenchFloor + 1.5, taZ, r.x - cs * longR * 0.25, r.floor + 1.8, r.z - sn * longR * 0.25, 2.35, true, false);
        if (biome.id === 'glacial') {
          snowZones.push({ x: r.x, y: trenchFloor, z: r.z, r: longR * 0.55 });
        }
        r.landmark = { x: r.x, y: r.floor + 0.5, z: r.z, kind: 'rift', label: '地裂峡谷' };
        break;
      }

      case 'organic_hive': {
        // 10 多室虫巢囊（虫蛋狩猎/菌沼专属）：3~4 个交叠球囊 + 扭曲生物岩肋
        world.genCarveEllipsoid(r.x, r.y, r.z, r.rx * 0.82, r.ry * 0.95, r.rz * 0.82, r.floor);
        const lobes = 3 + (rng.chance(0.45) ? 1 : 0);
        for (let q = 0; q < lobes; q++) {
          const a = r.yaw + (q / lobes) * Math.PI * 2 + rng.range(-0.25, 0.25);
          const off = r.rx * rng.range(0.42, 0.58);
          const lx = r.x + Math.cos(a) * off;
          const lz = r.z + Math.sin(a) * off;
          const ly = r.y + rng.range(-0.8, 1.4);
          const lFloor = clamp(r.floor + rng.range(-0.5, 0.9), 8.2, H - 15);
          world.genCarveEllipsoid(lx, ly, lz, r.rx * 0.62, r.ry * 0.88, r.rz * 0.62, lFloor);
          // 球囊交界拱肋
          const ribA = a + Math.PI / lobes;
          const rx1 = r.x + Math.cos(ribA) * r.rx * 0.68;
          const rz1 = r.z + Math.sin(ribA) * r.rz * 0.68;
          world.genAddCapsule(rx1, r.floor - 0.8, rz1, r.x + Math.cos(ribA) * r.rx * 0.25, r.y + r.ry * 0.95, r.z + Math.sin(ribA) * r.rz * 0.25, 1.15, MAT.ROCK);
        }
        r.landmark = { x: r.x, y: r.floor + 2.0, z: r.z, kind: 'hive', label: '异虫巢囊' };
        break;
      }

      case 'balcony_overlook': {
        // 11 悬崖观景露台：高位半开放岩龛 + 朝向主厅的宽阔观景窗
        world.genCarveEllipsoid(r.x, r.y, r.z, r.rx, r.ry, r.rz, r.floor);
        world.genCarveEllipsoid(r.x, r.y + r.ry * 0.42, r.z, r.rx * 0.80, r.ry * 0.86, r.rz * 0.80, null);
        // 朝向父厅的观景敞口
        const parentNb = adj[r.id].find((e) => rooms[e.to].y < r.y - 2) || adj[r.id][0];
        if (parentNb) {
          const pr = rooms[parentNb.to];
          const ang = Math.atan2(pr.z - r.z, pr.x - r.x);
          const wx = r.x + Math.cos(ang) * r.rx * 0.72;
          const wz = r.z + Math.sin(ang) * r.rz * 0.72;
          world.genCarveEllipsoid(wx, r.floor + 2.8, wz, 3.8, 3.4, 3.8, r.floor);
        }
        r.landmark = { x: r.x, y: r.floor + 1.2, z: r.z, kind: 'balcony', label: '悬崖观景台' };
        break;
      }

      case 'treasure_grotto':
      default: {
        // 12 隐秘宝藏窟：紧凑高穹宝窟 + 中央稀矿晶座 + 环绕凹槽
        const gRy = Math.max(6.8, r.ry * 1.18);
        r.ry = gRy;
        world.genCarveEllipsoid(r.x, r.y, r.z, r.rx, gRy, r.rz, r.floor - 0.6);
        world.genCarveEllipsoid(r.x, r.y + gRy * 0.52, r.z, r.rx * 0.72, gRy * 0.90, r.rz * 0.72, null);
        // 中央宝藏岩台
        world.genAddDisk(r.x, r.floor + 0.1, r.z, 2.4, 2.4, 0.9, 0, MAT.ROCK);
        r.landmark = { x: r.x, y: r.floor + 1.4, z: r.z, kind: 'grotto', label: '隐秘宝藏窟' };
        break;
      }
    }
  };

  for (const r of rooms) carveRoomTemplate(r);

  // 定点采集：围绕中央巨型深井雕刻盘旋石栈道（从井底 y=23 缓坡盘升至 y=45）
  if (mission === 'aquarq') {
    const pit = rooms[0];
    const spiralPts = [];
    const steps = 16;
    const rad = pit.rx * 0.88;
    const a0 = rng.range(0, Math.PI * 2);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const ang = a0 + t * Math.PI * 2.2;
      spiralPts.push({
        x: pit.x + Math.cos(ang) * rad,
        y: pit.floor + 2.0 + t * 21.5,
        z: pit.z + Math.sin(ang) * rad,
      });
    }
    carvePolylineTunnel(world, spiralPts, 3.0, true, false);
  }

  // =========================================================================
  // L3：五大群系宏观地质雕刻（绝不只是换贴图！）
  // =========================================================================
  for (const r of rooms) {
    if (r === start || r.role === 'arena' || r.role === 'pocket') continue;
    if (Math.max(r.rx, r.rz) < 8.6) continue;

    if (biome.id === 'crystal') {
      // 晶簇洞穴：斜插贯穿大厅的巨型斜晶岩梁（避开房间正中与入口，塑造震撼大教堂剪影）
      const beams = r.rx >= 11 ? 2 : 1;
      for (let q = 0; q < beams; q++) {
        const a = r.yaw + 0.9 + q * Math.PI + rng.range(-0.3, 0.3);
        const ax = r.x + Math.cos(a) * r.rx * 0.74;
        const az = r.z + Math.sin(a) * r.rz * 0.74;
        const bx = r.x + Math.cos(a + 1.35) * r.rx * 0.56;
        const bz = r.z + Math.sin(a + 1.35) * r.rz * 0.56;
        world.genAddCapsule(ax, r.floor - 0.5, az, bx, Math.min(H - 8, r.floor + r.ry * 1.25), bz, 1.25, MAT.ROCK);
      }
    } else if (biome.id === 'salt') {
      // 盐坑：贯通天地的粗大垂直沉积盐柱
      const cols = r.template === 'terraced_bowl' ? 2 : 1;
      for (let q = 0; q < cols; q++) {
        const a = r.yaw + 1.15 + q * Math.PI * 0.95;
        const px = r.x + Math.cos(a) * r.rx * 0.52;
        const pz = r.z + Math.sin(a) * r.rz * 0.52;
        const pr = rng.range(1.45, 2.05);
        world.genAddCapsule(px, r.floor - 1.2, pz, px, Math.min(H - 8, r.y + r.ry * 1.25), pz, pr, MAT.ROCK);
        r.pillars.push({ x: px, z: pz, r: pr });
      }
    } else if (biome.id === 'magma') {
      // 熔火核心：侧翼炙热裂隙凹槽 + 穹顶嶙峋玄武岩钟乳
      const a = r.yaw + Math.PI * 0.5 * r.mirror;
      const fx = r.x + Math.cos(a) * r.rx * 0.42;
      const fz = r.z + Math.sin(a) * r.rz * 0.42;
      world.genCarveOrientedEllipsoid(fx, r.floor - 0.4, fz, r.rx * 0.55, 2.1, 2.1, r.yaw, Math.max(7.4, r.floor - 1.65));
    } else if (biome.id === 'fungus') {
      // 菌沼：潮湿孢子洼地 + 蘑菇伞盖状低岩棚
      const a = r.yaw - Math.PI * 0.5 * r.mirror;
      const wx = r.x + Math.cos(a) * r.rx * 0.46;
      const wz = r.z + Math.sin(a) * r.rz * 0.46;
      world.genCarveEllipsoid(wx, r.floor + 0.1, wz, 3.6, 1.8, 3.6, Math.max(7.6, r.floor - 1.15));
    } else if (biome.id === 'glacial') {
      // 冰封岩层：优雅冰蚀拱肋 + 深坑底部厚积雪缓冲垫
      const a = r.yaw + Math.PI * 0.5;
      const ax = r.x + Math.cos(a) * r.rx * 0.72, az = r.z + Math.sin(a) * r.rz * 0.72;
      const bx = r.x - Math.cos(a) * r.rx * 0.72, bz = r.z - Math.sin(a) * r.rz * 0.72;
      const topY = Math.min(H - 8, r.floor + r.ry * 1.18);
      world.genAddCapsule(ax, r.floor + 2.2, az, r.x, topY, r.z, 1.25, MAT.ROCK);
      world.genAddCapsule(bx, r.floor + 2.2, bz, r.x, topY, r.z, 1.25, MAT.ROCK);
      if (r.depth >= 2 && r.floor < 30) {
        snowZones.push({ x: r.x, y: r.floor, z: r.z, r: Math.min(r.rx, r.rz) * 0.65 });
      }
    }
  }

  // =========================================================================
  // L4：揭示台入口(Reveal Entry)、变截面呼吸隧道与垂直观景天井
  // =========================================================================
  const tunnels = [];
  for (const [a, b, kind] of edges) {
    const A = rooms[a], B = rooms[b];
    const abDx = B.x - A.x, abDz = B.z - A.z;
    const abLen = Math.hypot(abDx, abDz) || 1;
    const abUx = abDx / abLen, abUz = abDz / abLen;
    // 若端点是大教堂宝库(中央有通天祭坛晶塔)，隧道起止点落在宽阔环厅走道(0.54R)，绝不劈断中央通天巨柱！
    const p0 = A.template === 'cathedral_vault'
      ? { x: A.x + abUx * (A.rx * 0.54), y: A.floor + 2.15, z: A.z + abUz * (A.rz * 0.54) }
      : { x: A.x, y: A.floor + 2.15, z: A.z };
    let p1 = B.template === 'cathedral_vault'
      ? { x: B.x - abUx * (B.rx * 0.54), y: B.floor + 2.15, z: B.z - abUz * (B.rz * 0.54) }
      : { x: B.x, y: B.floor + 2.15, z: B.z };
    let revealRamp = null;

    // 揭示台机制：主脉隧道进入大型洞室(rx>=9.2)时，优先从高出地面 1.8~2.4m 的洞壁观景台切入，再沿壁平缓旋降至厅底！
    const useReveal = kind === 'main' && B !== start && B.rx >= 9.2 && B.ry >= 6.4 && B.floor + 5.2 < H - 10;
    if (useReveal) {
      const a0 = Math.atan2(A.z - B.z, A.x - B.x);
      const ledgeLift = clamp(1.8 + rng.range(0, 0.65), 1.7, Math.min(2.45, B.ry * 0.36));
      const ledgePt = {
        x: clamp(B.x + Math.cos(a0) * (B.rx * 0.74), 12, W - 12),
        y: clamp(B.floor + 2.0 + ledgeLift, 9.5, H - 10),
        z: clamp(B.z + Math.sin(a0) * (B.rz * 0.74), 12, D - 12),
      };
      // 厅内观景坡道：沿洞壁展开 ~10m 水平弧线，实际坡度 ~0.22，丝滑抗噪零卡顿！
      const a1 = a0 + 0.56 * B.mirror;
      const a2 = a0 + 1.12 * B.mirror;
      const midRamp = {
        x: clamp(B.x + Math.cos(a1) * (B.rx * 0.72), 12, W - 12),
        y: clamp(B.floor + 2.0 + ledgeLift * 0.5, 9.5, H - 10),
        z: clamp(B.z + Math.sin(a1) * (B.rz * 0.72), 12, D - 12),
      };
      const landPt = {
        x: clamp(B.x + Math.cos(a2) * (B.rx * 0.56), 12, W - 12),
        y: B.floor + 2.0,
        z: clamp(B.z + Math.sin(a2) * (B.rz * 0.56), 12, D - 12),
      };
      p1 = ledgePt;
      revealRamp = [ledgePt, midRamp, landPt];
    }

    const pts = buildWalkableWaypoints(p0, p1, W, H, D, rng, kind === 'main' ? 0.33 : 0.36);
    const rad = kind === 'main' ? rng.range(3.05, 3.55) : rng.range(2.65, 3.15);
    carvePolylineTunnel(world, pts, rad, true, kind === 'main');
    if (revealRamp) {
      carvePolylineTunnel(world, revealRamp, 2.85, true, false);
    }
    const mid = pts[Math.floor(pts.length / 2)];
    tunnels.push({ a, b, kind, pts, p0, mid, p2: p1, r: rad, revealLedge: revealRamp ? revealRamp[0] : null });
  }

  // 垂直观景天井 / 跨谷视觉窗口（不替代步行缓坡，只增加立体通透感与滑索/抓钩乐趣）
  let chasmCount = 0;
  for (const [a, b] of chasmPairs.slice(0, comp.chasmMax)) {
    const A = rooms[a], B = rooms[b];
    const hi = A.y > B.y ? A : B;
    const lo = A.y > B.y ? B : A;
    const ang = Math.atan2(lo.z - hi.z, lo.x - hi.x);
    const wx = hi.x + Math.cos(ang) * hi.rx * 0.65;
    const wz = hi.z + Math.sin(ang) * hi.rz * 0.65;
    world.genCarveCapsule(wx, hi.floor + 2.4, wz, lo.x, lo.floor + 4.5, lo.z, 2.55);
    chasmCount++;
  }

  // 空降舱竖井与落点确定（出生第一眼黄金构图：空降舱在后、玩家在前、正对主出口！）
  const podDist = mission === 'aquarq' ? 0 : 2.2;
  const spawnDist = mission === 'aquarq' ? 4.4 : 2.5;
  const pod = {
    x: clamp(start.x - exitDirX * podDist, 13, W - 13),
    y: start.floor,
    z: clamp(start.z - exitDirZ * podDist, 13, D - 13),
  };
  const spawn = {
    x: clamp(start.x + exitDirX * spawnDist, 13, W - 13),
    y: start.floor,
    z: clamp(start.z + exitDirZ * spawnDist, 13, D - 13),
  };
  const spawnYaw = Math.atan2(-exitDirX, -exitDirZ);

  // 空降舱竖井精准开在 pod 正上方
  world.genCarveCapsule(pod.x, start.floor + 3.0, pod.z, pod.x, H - 4.5, pod.z, 3.05);

  // ---------- 5. 分形褶皱 + 五大群系差异化表面地质噪声 ----------
  const isSalt = biome.id === 'salt';
  const isMagma = biome.id === 'magma';
  const isFungus = biome.id === 'fungus';
  const isGlacial = biome.id === 'glacial';
  const isCrystal = biome.id === 'crystal';
  const amp = isGlacial ? 0.66 : isSalt ? 0.92 : isMagma ? 1.06 : isFungus ? 0.96 : 0.98;

  for (let j = 0; j <= H; j++) {
    const strataStep = isSalt
      ? Math.sin(j * 0.88) * 0.30 + Math.sin(j * 0.31) * 0.14
      : isMagma
        ? Math.sin(j * 0.48) * 0.16
        : isCrystal
          ? Math.sin(j * 0.42) * 0.12
          : Math.sin(j * 0.34) * 0.08;
    for (let k = 0; k <= D; k++) {
      let b = world.idx(0, j, k);
      for (let i = 0; i <= W; i++, b++) {
        const f1 = noise.fbm(i * 0.085, j * 0.085, k * 0.085, 3);
        const ridge = 1.0 - Math.abs(noise.noise3(i * 0.17 + 19, j * 0.14, k * 0.17 - 7)) * 2.0;
        const fine = noise.noise3(i * 0.34, j * 0.34, k * 0.34);
        let n;
        if (isMagma) {
          // 熔火核心：尖锐锯齿脊噪（Ridged Multifractal）
          n = f1 * 0.96 + ridge * 0.58 - Math.abs(fine) * 0.18 + strataStep;
        } else if (isSalt) {
          // 盐坑：水平沉积阶梯量化（Terrace Quantization），只在岩面附近强化台阶感
          const nearSurf = Math.abs(d[b]) < 1.6 ? 1.0 : 0.35;
          n = f1 * 0.98 + ridge * 0.24 + fine * 0.18 + strataStep * (1.0 + 0.55 * nearSurf);
        } else if (isGlacial) {
          // 冰封岩层：冰蚀平滑大面
          n = f1 * 0.92 + ridge * 0.22 + fine * 0.09 + strataStep;
        } else if (isFungus) {
          // 菌沼：圆润膨大有机菌壁
          n = f1 * 1.24 + ridge * 0.18 + fine * 0.20 + strataStep;
        } else {
          // 晶簇洞穴：冷峻板岩棱脊
          n = f1 * 1.04 + ridge * 0.40 + fine * 0.22 + strataStep;
        }
        d[b] = clamp(d[b] + n * amp, -3, 3);
      }
    }
  }

  // ---------- 6. 关键房间地面整平（自动绕开已注册石柱/祭坛，绝不削断石柱！） ----------
  const flattenRoomFloor = (room, frac = 0.72) => {
    const R = Math.min(room.rx, room.rz) * frac;
    const i0 = Math.max(5, Math.floor(room.x - R - 1)), i1 = Math.min(W - 5, Math.ceil(room.x + R + 1));
    const j0 = Math.max(5, Math.floor(room.floor - 4)), j1 = Math.min(H - 5, Math.ceil(room.floor + 5.8));
    const k0 = Math.max(5, Math.floor(room.z - R - 1)), k1 = Math.min(D - 5, Math.ceil(room.z + R + 1));
    const pillars = room.pillars || [];
    for (let j = j0; j <= j1; j++)
      for (let k = k0; k <= k1; k++)
        for (let i = i0; i <= i1; i++) {
          const rr = Math.hypot(i - room.x, k - room.z);
          if (rr > R) continue;
          let inPillar = false;
          for (let pi = 0; pi < pillars.length; pi++) {
            const p = pillars[pi];
            if (Math.hypot(i - p.x, k - p.z) < p.r + 0.75) { inPillar = true; break; }
          }
          if (inPillar) continue;
          const b = world.idx(i, j, k);
          if (mat[b] === MAT.BEDROCK) continue;
          const target = j <= room.floor ? clamp(room.floor - j + 0.35, 0.35, 3) : -clamp(j - room.floor + 0.35, 0.35, 3);
          const w = clamp((R - rr) / 2.4, 0, 1);
          d[b] = d[b] * (1 - w) + target * w;
        }
  };
  flattenRoomFloor(start, 0.80);
  for (const r of rooms) {
    if (r.role === 'arena') flattenRoomFloor(r, 0.88);
    else if (r.role === 'vault') flattenRoomFloor(r, 0.72);
  }

  // 保障出生第一眼视线（从 spawn 朝向 exitDir 前方 8.5m 绝对无岩刺遮挡）
  world.genCarveCapsule(
    spawn.x + exitDirX * 1.2, start.floor + 1.8, spawn.z + exitDirZ * 1.2,
    spawn.x + exitDirX * 9.0, start.floor + 2.3, spawn.z + exitDirZ * 9.0,
    2.4
  );

  // ---------- 7. 边界基岩 ----------
  for (let j = 0; j <= H; j++)
    for (let k = 0; k <= D; k++) {
      let b = world.idx(0, j, k);
      for (let i = 0; i <= W; i++, b++) {
        const bd = Math.min(i - 4, W - 4 - i, j - 4, H - 4 - j, k - 4, D - 4 - k);
        if (bd < 0) {
          if (-bd + 0.6 > d[b]) {
            d[b] = Math.min(3, -bd + 0.6);
            mat[b] = MAT.BEDROCK;
          }
        } else if (bd < 2.5 && mat[b] === MAT.ROCK && d[b] > 0) {
          mat[b] = MAT.HARD;
        }
      }
    }

  // ---------- 8. 轨道 A：严格对称双向步行可达校验 + 自动补刻缓坡（100% 不卡死底线） ----------
  const findRoomReachedNode = (r) => {
    const nd = world.findNode(r.x, r.floor + 1.0, r.z, 5, 4);
    if (nd >= 0 && world.navDist[nd] !== 32767) return nd;
    for (const frac of [0.35, 0.58, 0.75]) {
      for (let q = 0; q < 12; q++) {
        const a = (q / 12) * Math.PI * 2;
        const sx = r.x + Math.cos(a) * Math.min(8.5, r.rx * frac);
        const sz = r.z + Math.sin(a) * Math.min(8.5, r.rz * frac);
        const nd2 = world.findNode(sx, r.floor + 1.0, sz, 3, 3);
        if (nd2 >= 0 && world.navDist[nd2] !== 32767) return nd2;
      }
    }
    return -1;
  };
  const isRoomReachable = (r) => findRoomReachedNode(r) >= 0;

  let repairs = 0;
  const _np = { x: 0, y: 0, z: 0 };
  const runRepairPasses = (maxPasses, treatDirtAsOpen) => {
    world.rebuildNavAll();
    let res = world.computeWalkableBFS(spawn.x, start.floor + 1, spawn.z, { maxSteps: 740, treatDirtAsOpen });
    for (let pass = 0; pass < maxPasses; pass++) {
      const unreached = rooms.filter((r) => r !== start && !isRoomReachable(r));
      if (!unreached.length) break;
      const reached = rooms.filter((r) => r === start || isRoomReachable(r));
      for (const r of unreached) {
        const ranked = reached
          .map((okR) => {
            const h = Math.hypot(r.x - okR.x, r.z - okR.z);
            const dy = Math.abs(r.floor - okR.floor);
            const slopePen = dy / Math.max(4, h) > 0.45 ? 55 : 0;
            return { okR, score: h + dy * 3.6 + slopePen };
          })
          .sort((a, b) => a.score - b.score);
        const target = ranked[Math.min(pass, ranked.length - 1)].okR;
        const rGy = world.groundBelow(r.x, r.floor + 4, r.z, 8);
        const rFloor = rGy !== null ? rGy : r.floor;
        const tNode = findRoomReachedNode(target);
        let tx = target.x, ty = target.floor, tz = target.z;
        if (tNode >= 0) {
          world.nodePos(tNode, _np);
          tx = _np.x; ty = _np.y - 0.5; tz = _np.z;
        }
        const rad = 3.4;
        const fOff = rad * 0.54;
        const p0 = { x: r.x, y: rFloor + fOff + 0.15, z: r.z };
        const p1 = { x: tx, y: ty + fOff + 0.15, z: tz };
        const pts = buildWalkableWaypoints(p0, p1, W, H, D, rng, 0.30, pass % 2 === 0 ? 1 : -1);
        carvePolylineTunnel(world, pts, rad, true, false);
        flattenRoomFloor(r, 0.48);
        repairs++;
      }
      flattenRoomFloor(start, 0.80);
      world.rebuildNavAll();
      res = world.computeWalkableBFS(spawn.x, start.floor + 1, spawn.z, { maxSteps: 740, treatDirtAsOpen });
    }
    return res;
  };

  const bfs = runRepairPasses(7, false);
  const startNode = bfs.start;

  // =========================================================================
  // L4（续）：规则化压实土章节门控（Deterministic Dirt Gates — 路标 + 节奏气闸）
  // =========================================================================
  const dirtPlugs = [];
  const pickGatePoint = (t) => {
    // 沿隧道折线逐段采样，精选真正“藏在狭窄岩壁颈部内”的点（两侧与顶壁为实心岩、远离两端大厅内部），避免压实土在开阔洞厅内凸成悬空土球！
    const pts = t.pts;
    const A = rooms[t.a], B = rooms[t.b];
    const probeR = t.r + 1.25;
    let best = null, bestScore = -1e9;
    for (let i = 0; i < pts.length - 1; i++) {
      const pA = pts[i], pB = pts[i + 1];
      const segDx = pB.x - pA.x, segDy = pB.y - pA.y, segDz = pB.z - pA.z;
      const segH = Math.hypot(segDx, segDz) || 1;
      const perpX = -segDz / segH, perpZ = segDx / segH;
      const slope = Math.abs(segDy) / segH;
      for (const f of [0.25, 0.5, 0.75]) {
        const pt = { x: pA.x + segDx * f, y: pA.y + segDy * f, z: pA.z + segDz * f };
        const ds = Math.hypot(pt.x - start.x, pt.z - start.z);
        if (ds < 11.5) continue;
        // 衡量点位脱离两端大厅开阔区的余量（>0 表示已钻入两厅之间的实体岩墙隧道内）
        const clearA = Math.hypot(pt.x - A.x, pt.z - A.z) - Math.max(A.rx, A.rz) * 0.92;
        const clearB = Math.hypot(pt.x - B.x, pt.z - B.z) - Math.max(B.rx, B.rz) * 0.92;
        const minClear = Math.min(clearA, clearB);
        // 检测隧道左右两壁与顶部是否为实体岩墙包覆
        let walls = 0;
        if (world.sample(pt.x + perpX * probeR, pt.y + 0.4, pt.z + perpZ * probeR) > 0) walls++;
        if (world.sample(pt.x - perpX * probeR, pt.y + 0.4, pt.z - perpZ * probeR) > 0) walls++;
        if (world.sample(pt.x, pt.y + probeR * 0.92, pt.z) > 0) walls++;
        if (walls < 2 && minClear < -1.0) continue;
        const score = walls * 12 + clamp(minClear, -6, 8) * 3.2 - slope * 8;
        if (score > bestScore) { bestScore = score; best = pt; }
      }
    }
    return best;
  };

  let gateTargets = [];
  if (mission === 'mining') {
    // 采矿模式：严格卡在主脉(main)的章节颈部（短图 2 道气闸流畅推进，中长图 3 道气闸清晰分幕）
    const mainTunnels = tunnels
      .filter((t) => t.kind === 'main')
      .sort((u, v) => Math.max(rooms[u.a].depth, rooms[u.b].depth) - Math.max(rooms[v.a].depth, rooms[v.b].depth));
    if (mainTunnels.length >= 4) {
      gateTargets = [mainTunnels[0], mainTunnels[Math.floor(mainTunnels.length * 0.5)], mainTunnels[mainTunnels.length - 1]];
    } else if (mainTunnels.length === 3) {
      gateTargets = [mainTunnels[0], mainTunnels[2]];
    } else {
      gateTargets = mainTunnels.slice(0, 2);
    }
  } else if (mission === 'elimination') {
    // 歼灭模式：严格卡在通往每个 Boss 竞技场的入口颈部，建立清晰的高危提示气闸！
    gateTargets = tunnels.filter((t) => t.kind === 'main' && (rooms[t.a].role === 'arena' || rooms[t.b].role === 'arena'));
  } else {
    // 虫蛋/定点采集：卡在通往外围主巢/矿窟的 2~3 条主要辐射主脉（绝不卡回环路）
    const spokeMains = tunnels.filter((t) => t.kind === 'main' && rooms[t.b].role !== 'hub');
    const step = Math.max(1, Math.floor(spokeMains.length / 3));
    for (let i = 0; i < spokeMains.length && gateTargets.length < 3; i += step) {
      gateTargets.push(spokeMains[i]);
    }
  }

  for (let gi = 0; gi < gateTargets.length; gi++) {
    const t = gateTargets[gi];
    const gp = pickGatePoint(t);
    if (!gp) continue;
    if (dirtPlugs.some((dp) => Math.hypot(dp.x - gp.x, dp.y - gp.y, dp.z - gp.z) < 9)) continue;
    const pr = clamp(t.r + 0.65, 2.9, 3.55);
    // 压实土球体抬高 0.45m，确保底部的岩石通道地板保持完好，挖穿即平坦步行
    world.genAddEllipsoid(gp.x, gp.y + 0.45, gp.z, pr, pr, pr, MAT.DIRT, true);
    dirtPlugs.push({
      x: gp.x,
      y: gp.y + 0.2,
      z: gp.z,
      r: pr,
      cleared: false,
      fromRoom: t.a,
      toRoom: t.b,
      chapter: gi + 1,
      kind: t.kind,
      isBossGate: rooms[t.a].role === 'arena' || rooms[t.b].role === 'arena',
      isVaultGate: rooms[t.a].role === 'vault' || rooms[t.b].role === 'vault',
    });
  }

  runRepairPasses(3, true);
  // 复核并保证出生第一眼视线（spawn 前方 9m 仅清空中上部空气，绝不破坏脚下步行地板）
  {
    const sy0 = start.floor + 2.35;
    world.genCarveCapsule(
      spawn.x + exitDirX * 1.4, sy0, spawn.z + exitDirZ * 1.4,
      spawn.x + exitDirX * 9.2, sy0 + 0.35, spawn.z + exitDirZ * 9.2,
      1.85
    );
  }
  const reachableRooms = rooms.filter((r) => r === start || isRoomReachable(r));
  const safeRooms = reachableRooms.length > 1 ? reachableRooms : rooms;
  const nonStartSafe = safeRooms.filter((r) => r !== start);
  const poolRooms = nonStartSafe.length ? nonStartSafe : safeRooms;

  // =========================================================================
  // L6（经济曲线）：按图深度分段配额的低墙 / 高墙矿脉生成
  // =========================================================================
  function wallSpot(room, minH = 0.9, maxH = 3.4, aimDir = null, aimCone = Math.PI) {
    for (let t = 0; t < 36; t++) {
      let ang;
      if (aimDir) {
        const baseA = Math.atan2(aimDir.z, aimDir.x);
        ang = baseA + rng.range(-aimCone, aimCone);
      } else {
        ang = rng.range(0, Math.PI * 2);
      }
      const y = room.floor + rng.range(minH, maxH);
      const dx = Math.cos(ang), dz = Math.sin(ang);
      const h = world.raycast(room.x, y, room.z, dx, 0, dz, 34);
      if (!h.hit || h.dist < 2.8) continue;
      if (h.y < room.floor + 0.45) continue;
      if (h.mat === MAT.BEDROCK || h.mat === MAT.DIRT) continue;
      if (h.ny < -0.78) continue;
      return { x: h.x, y: h.y, z: h.z, nx: h.nx, ny: h.ny, nz: h.nz };
    }
    return null;
  }

  // 各矿种专属 3D 浮雕凸起形态（1:1 对照原版每一种矿脉的真实形态与尺度！）
  const VEIN_PROFILE = {
    [MAT.GOLD]:     { su: 1.56, sv: 0.72, depthIn: 0.62, out: 0.74, freq: 0.76, outcrops: 15, os: [0.84, 1.18], gap: 0.48 },
    [MAT.NITRA]:    { su: 1.66, sv: 0.68, depthIn: 0.62, out: 0.96, freq: 0.84, outcrops: 18, os: [0.94, 1.34], gap: 0.44 },
    [MAT.MORKITE]:  { su: 1.54, sv: 0.68, depthIn: 0.62, out: 0.72, freq: 0.86, outcrops: 16, os: [0.88, 1.22], gap: 0.46 },
    [MAT.REDSUGAR]: { su: 0.68, sv: 0.82, depthIn: 0.50, out: 1.24, freq: 1.02, outcrops: 6,  os: [0.92, 1.32], gap: 0.60 },
    [MAT.CROPPA]:   { su: 1.38, sv: 0.74, depthIn: 0.62, out: 0.90, freq: 0.92, outcrops: 11, os: [0.88, 1.26], gap: 0.56 },
    [MAT.MAGNITE]:  { su: 0.74, sv: 1.34, depthIn: 0.62, out: 1.06, freq: 1.05, outcrops: 9,  os: [0.94, 1.34], gap: 0.62 },
    [MAT.ENOR]:     { su: 1.08, sv: 1.08, depthIn: 0.74, out: 0.42, freq: 0.90, outcrops: 9,  os: [0.86, 1.22], gap: 0.58 },
    [MAT.JADIZ]:    { su: 1.08, sv: 1.08, depthIn: 0.74, out: 0.42, freq: 0.95, outcrops: 9,  os: [0.86, 1.22], gap: 0.58 },
    [MAT.BITTER]:   { su: 1.04, sv: 1.04, depthIn: 0.74, out: 0.44, freq: 0.96, outcrops: 9,  os: [0.88, 1.24], gap: 0.58 },
  };
  const oreOutcrops = [];

  function placeVein(matId, room, r, minCount = 8, high = false, aimDir = null, aimCone = Math.PI) {
    const minH = high ? 4.2 : 0.98;
    const maxH = high ? Math.max(5.2, Math.min(8.6, room.ry * 0.96)) : 3.3;
    const prof = VEIN_PROFILE[matId] || { su: 1.25, sv: 0.95, depthIn: 0.66, out: 0.84, freq: 0.78, outcrops: 9, os: [0.85, 1.3], gap: 0.60 };
    for (let t = 0; t < 20; t++) {
      const s = wallSpot(room, minH, maxH, aimDir, aimCone);
      if (!s) continue;
      // 避开出生点、空降舱与狭窄通道喉口，保证外凸 3D 矿架永不卡死通道可达性！
      const allowExtrude =
        Math.hypot(s.x - spawn.x, s.z - spawn.z) > 4.4 &&
        Math.hypot(s.x - pod.x, s.z - pod.z) > 5.4 &&
        world.sample(s.x + s.nx * 2.4, s.y, s.z + s.nz * 2.4) < -0.45 &&
        world.sample(s.x + s.nx * 3.2, s.y, s.z + s.nz * 3.2) < -0.35;

      // 沿岩壁法线构建局部切空间 (t1=水平切向, t2=纵向切向, N=朝向空气外法线)
      const nx = s.nx, ny = s.ny, nz = s.nz;
      let t1x, t1y, t1z;
      if (Math.abs(ny) < 0.86) {
        const l = Math.hypot(nz, nx) || 1;
        t1x = nz / l; t1y = 0; t1z = -nx / l;
      } else {
        t1x = 1; t1y = 0; t1z = 0;
      }
      const t2x = ny * t1z - nz * t1y;
      const t2y = nz * t1x - nx * t1z;
      const t2z = nx * t1y - ny * t1x;
      // 为矿脉带轻微天然地质倾角
      const tilt = (matId === MAT.NITRA ? rng.range(-0.20, 0.20) : rng.range(-0.52, 0.52));
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const ux = t1x * ct + t2x * st, uy = t1y * ct + t2y * st, uz = t1z * ct + t2z * st;
      const vx = -t1x * st + t2x * ct, vy = -t1y * st + t2y * ct, vz = -t1z * st + t2z * ct;

      const maxR = Math.ceil(r * Math.max(prof.su, prof.sv) + prof.out + 1.5);
      const i0 = Math.max(5, Math.floor(s.x - maxR)), i1 = Math.min(W - 5, Math.ceil(s.x + maxR));
      const j0 = Math.max(5, Math.floor(s.y - maxR)), j1 = Math.min(H - 5, Math.ceil(s.y + maxR));
      const k0 = Math.max(5, Math.floor(s.z - maxR)), k1 = Math.min(D - 5, Math.ceil(s.z + maxR));

      const rockMarks = [];
      const extrudeMarks = [];
      const frontPts = [];
      const backPts = [];
      for (let j = j0; j <= j1; j++) {
        const dy = j - s.y;
        for (let k = k0; k <= k1; k++) {
          const dz = k - s.z;
          for (let i = i0; i <= i1; i++) {
            const dx = i - s.x;
            const u = dx * ux + dy * uy + dz * uz;
            const v = dx * vx + dy * vy + dz * vz;
            const w = dx * nx + dy * ny + dz * nz; // >0 表示向洞穴空气侧凸出
            const lump = 0.74 + 0.50 * (noise.noise3(i * prof.freq, j * prof.freq, k * prof.freq) * 0.5 + 0.5);
            const rad = Math.hypot(u / (r * prof.su), v / (r * prof.sv));
            if (rad >= lump) continue;
            const b = world.idx(i, j, k);
            const curM = mat[b];
            if (curM === MAT.BEDROCK || curM === MAT.DIRT) continue;
            const edgeFactor = clamp(1 - rad / lump, 0, 1);
            const ridge = 0.62 + 0.65 * (noise.noise3(i * 0.95 + 17, j * 0.95 - 9, k * 0.95 + 5) * 0.5 + 0.5);
            // 锐利阶梯台面外推（0.28 次幂形成明确陡边矿台，而非软塌塌圆鼓包！）
            const stepped = Math.floor(ridge * 3.0) * 0.16 + ridge * 0.64;
            const outH = allowExtrude ? prof.out * Math.pow(edgeFactor, 0.28) * stepped : 0.08;
            const inDepth = r * prof.depthIn * (0.42 + 0.58 * edgeFactor);

            if (d[b] > 0.02 && curM === MAT.ROCK) {
              // 1) 仅对真正凸起的矿脉内核覆写底岩材质，彻底消除周边“平面刷色晕边”；
              // 2) 防止岩壁矿脉顺势涂平渗入水平地面形成“贴地摊平金滩”：地面表层体素只允许作为立体凸起矿座内核，禁止贴地摊开！
              const isFlatFloorTop = j <= room.floor + 0.55 && j + 1 < H && d[b + world.syStride] < -0.20;
              if (isFlatFloorTop && edgeFactor < 0.58) continue;
              if (edgeFactor > 0.22 && w >= -inDepth && w <= outH + 0.5) {
                rockMarks.push([b, outH - w]);
                if (w > -0.75 && edgeFactor > 0.26) backPts.push([i, j, k, outH]);
              }
            } else if (allowExtrude && edgeFactor > 0.12 && d[b] <= 0.02 && d[b] > -(prof.out + 1.25) && w > -0.35 && w <= outH) {
              // 严禁任何外推矿体侵占既有可步行 nav 脚底或头顶 2m 净空，数学保证 100% 永不堵路！
              const sy = world.syStride;
              if (world.nav[b] || (j > 1 && world.nav[b - sy]) || (j > 2 && world.nav[b - 2 * sy])) continue;
              // 真正把 SDF 表面向空气侧外推成厚重 3D 立体矿架 / 晶柱，形成非共面陡崖台面！
              const pushD = clamp((outH - w) * 1.02 + 0.42, 0.28, 1.55);
              extrudeMarks.push([b, pushD]);
              if (edgeFactor > 0.18) frontPts.push([i, j, k, outH]);
            }
          }
        }
      }
      if (rockMarks.length + extrudeMarks.length < minCount || rockMarks.length < Math.max(3, Math.floor(minCount * 0.4))) continue;

      for (const [b, bulge] of rockMarks) {
        mat[b] = matId;
        if (bulge > 0 && d[b] < bulge + 0.42) d[b] = Math.min(2.3, Math.max(d[b], bulge + 0.42));
      }
      for (const [b, pushD] of extrudeMarks) {
        d[b] = Math.max(d[b], pushD);
        mat[b] = matId;
      }

      // 沿真正凸起的矿脉前沿面紧密拼装互锁 3D 金属阶板 / 晶棱簇（零孤立散点、挖掘同步碎裂！）
      const poolPts = frontPts.length >= 4 ? frontPts : frontPts.concat(backPts);
      if (allowExtrude && poolPts.length > 0) {
        const wantO = prof.outcrops;
        const gap = prof.gap || 0.60;
        const picked = [];
        for (let oi = 0; oi < wantO * 6 && picked.length < wantO; oi++) {
          const sp = poolPts[Math.floor(rng.next() * poolPts.length)];
          const px = sp[0] + rng.range(-0.28, 0.28);
          const py = sp[1] + rng.range(-0.28, 0.28);
          const pz = sp[2] + rng.range(-0.28, 0.28);
          if (picked.some((q) => Math.hypot(q.x - px, q.y - py, q.z - pz) < gap)) continue;
          // 从空气侧朝岩壁发射射线，深嵌贴合凸起矿脉真实外表面（零悬空、无缝咬合！）
          const rh = world.raycast(px + nx * 1.75, py + ny * 1.75, pz + nz * 1.75, -nx, -ny, -nz, 3.0);
          if (!rh.hit) continue;
          const item = {
            x: rh.x - rh.nx * 0.02,
            y: rh.y - rh.ny * 0.02,
            z: rh.z - rh.nz * 0.02,
            ax: rh.x - rh.nx * 0.42,
            ay: rh.y - rh.ny * 0.42,
            az: rh.z - rh.nz * 0.42,
            nx: rh.nx,
            ny: rh.ny,
            nz: rh.nz,
            mat: matId,
            s: rng.range(prof.os[0], prof.os[1]),
            rot: rng.range(0, Math.PI * 2),
          };
          picked.push(item);
          oreOutcrops.push(item);
        }
      }

      return { x: s.x, y: s.y, z: s.z, nx: s.nx, ny: s.ny, nz: s.nz, count: rockMarks.length + extrudeMarks.length, high, roomId: room.id, depth: room.depth };
    }
    return null;
  }

  function placeVeinFromPool(matId, roomPool, r, minCount = 8, high = false) {
    const src = roomPool.length ? roomPool : safeRooms;
    for (let t = 0; t < 36; t++) {
      const room = rng.pick(src);
      const v = placeVein(matId, room, r, minCount, high);
      if (v) return v;
    }
    return null;
  }

  const veins = [];
  const addVeinsFromPool = (matId, roomPool, n, r, minCount, highFrac = comp.highVeinFrac) => {
    const cnt = Math.max(1, Math.round(n));
    let sum = 0;
    for (let q = 0; q < cnt; q++) {
      const wantHigh = highFrac > 0 && rng.chance(highFrac);
      let v = placeVeinFromPool(matId, roomPool, r * rng.range(0.92, 1.24), minCount, wantHigh);
      if (!v && wantHigh) v = placeVeinFromPool(matId, roomPool, r * rng.range(0.92, 1.24), minCount, false);
      if (v) {
        veins.push({ ...v, mat: matId });
        sum += v.count;
      }
    }
    return sum;
  };

  // 按深度划分前 / 中 / 深三段房间池
  const earlyRooms = safeRooms.filter((r) => r.depth <= 1);
  const midRooms = safeRooms.filter((r) => r.depth >= 2 && r.depth < maxDepth && r.role !== 'vault');
  const deepRooms = safeRooms.filter((r) => r.role === 'vault' || r.depth >= Math.max(2, maxDepth - 1));
  const pocketRooms = safeRooms.filter((r) => r.role === 'pocket');

  // 出生第一眼黄金构图矿脉：直接放在出生厅主出口视角(±45°锥内)的岩壁上，下舱即见发光矿脉！
  const sightAim = { x: exitDirX, z: exitDirZ };
  const pushSightStartVein = (matId, r, minC, cone = 0.85) => {
    let v = placeVein(matId, start, r, minC, false, sightAim, cone);
    if (!v) v = placeVein(matId, start, r, minC, false);
    if (v) {
      veins.push({ ...v, mat: matId });
      return v.count;
    }
    return 0;
  };

  let morkiteSum = 0;
  if (mission === 'mining') {
    // 墨晶递进经济曲线：前段 ~18% -> 中段 ~36% -> 深层与终末大教堂宝库 ~46%
    const totalMorkVeins = Math.max(11, Math.round(15 * spec.veins));
    const earlyN = Math.max(1, Math.round(totalMorkVeins * 0.15));
    const midN = Math.max(4, Math.round(totalMorkVeins * 0.35));
    const deepN = Math.max(6, totalMorkVeins - earlyN - midN);

    morkiteSum += pushSightStartVein(MAT.MORKITE, 2.4, 10, 0.72);
    if (earlyN > 1) morkiteSum += addVeinsFromPool(MAT.MORKITE, earlyRooms, earlyN - 1, 2.25, 10, comp.highVeinFrac * 0.6);
    morkiteSum += addVeinsFromPool(MAT.MORKITE, midRooms.length ? midRooms : poolRooms, midN, 2.4, 11, comp.highVeinFrac);

    const vault = rooms.find((r) => r.role === 'vault') || poolRooms[poolRooms.length - 1];
    for (let q = 0; q < 4; q++) {
      const vv = placeVein(MAT.MORKITE, vault, 2.6, 10, q >= 2);
      if (vv) { veins.push({ ...vv, mat: MAT.MORKITE }); morkiteSum += vv.count; }
    }
    morkiteSum += addVeinsFromPool(MAT.MORKITE, deepRooms.length ? deepRooms : poolRooms, Math.max(2, deepN - 4), 2.5, 11, comp.highVeinFrac);

    // 强保底：确保所有可达房间墨晶总产量 >= 目标 × 1.75，绝不卡死
    let guard = 0;
    while (morkiteSum < spec.morkite * 1.75 && guard++ < 48) {
      const v = placeVeinFromPool(MAT.MORKITE, deepRooms.length ? deepRooms : poolRooms, 2.55, 6, false);
      if (v) { veins.push({ ...v, mat: MAT.MORKITE }); morkiteSum += v.count; }
    }
  }

  // 硝晶章节节奏配额：前段(depth<=1)保底 >= 90，中段(depth 2)保底 >= 90，深段保底 >= 90 -> 每推 1~2 厅稳定可叫补给仓！
  let nitraSum = 0;
  let nitraEarlyMid = 0;
  const nitraBonus = mutator === 'rich' ? 1.32 : 1.0;

  const addNitraTracked = (pool, targetVoxels, highFrac) => {
    let added = 0, tries = 0;
    while (added < targetVoxels && tries++ < 18) {
      const wantHigh = tries > 2 && rng.chance(highFrac);
      let v = placeVeinFromPool(MAT.NITRA, pool, rng.range(2.15, 2.45), 8, wantHigh);
      if (!v && wantHigh) v = placeVeinFromPool(MAT.NITRA, pool, 2.25, 6, false);
      if (v) {
        veins.push({ ...v, mat: MAT.NITRA });
        added += v.count;
        nitraSum += v.count;
        if (v.depth <= 2) nitraEarlyMid += v.count;
      }
    }
  };

  const snv = pushSightStartVein(MAT.NITRA, 2.25, 8, 1.15);
  nitraSum += snv;
  nitraEarlyMid += snv;
  addNitraTracked(earlyRooms, Math.round(92 * nitraBonus) - snv, comp.highVeinFrac * 0.7);
  addNitraTracked(midRooms.length ? midRooms : poolRooms, Math.round(96 * nitraBonus), comp.highVeinFrac);
  addNitraTracked(deepRooms.length ? deepRooms : poolRooms, Math.round(96 * nitraBonus), comp.highVeinFrac);
  // 强保底总硝晶 >= 280
  let nitraGuard = 0;
  while (nitraSum < 280 && nitraGuard++ < 30) {
    const v = placeVeinFromPool(MAT.NITRA, safeRooms, 2.35, 6, false);
    if (v) {
      veins.push({ ...v, mat: MAT.NITRA });
      nitraSum += v.count;
      if (v.depth <= 2) nitraEarlyMid += v.count;
    }
  }

  // 黄金、红糖、升级矿与宝藏窟高回报奖励
  pushSightStartVein(MAT.GOLD, 2.0, 7, 1.4);
  const goldN = Math.round((mutator === 'goldrush' ? 18 : 10) * spec.veins);
  addVeinsFromPool(MAT.GOLD, safeRooms, goldN, 2.05, 8, comp.highVeinFrac);
  addVeinsFromPool(MAT.REDSUGAR, safeRooms, Math.round(8 * spec.veins), 1.28, 3, 0.28);
  const craft = rng.shuffle([MAT.CROPPA, MAT.ENOR, MAT.JADIZ, MAT.MAGNITE]).slice(0, mutator === 'rich' ? 4 : 3);
  for (const m of craft) addVeinsFromPool(m, safeRooms, Math.round((mutator === 'rich' ? 5 : 3) * spec.veins), 1.88, 6, comp.highVeinFrac);

  // 给每个隐秘宝藏窟(treasure_grotto)注入专属高回报矿脉（黄金 + 苦晶/升级矿）
  for (const pk of pocketRooms) {
    const gv = placeVein(MAT.GOLD, pk, 2.35, 8, false);
    if (gv) veins.push({ ...gv, mat: MAT.GOLD });
    const rareMat = rng.chance(0.55) ? MAT.BITTER : rng.pick(craft);
    const rv = placeVein(rareMat, pk, 1.85, 5, false);
    if (rv) veins.push({ ...rv, mat: rareMat });
  }
  if (!pocketRooms.length && rng.chance(mutator === 'rich' ? 0.9 : 0.65)) {
    addVeinsFromPool(MAT.BITTER, safeRooms, 1, 1.35, 3, 0.2);
  }

  for (const dp of dirtPlugs) {
    // 为每一处压实土堵口双面镶嵌原版标志性 3D 凸出深褐碎石砾与浅色卵石（挖穿压实土瞬间同步碎裂！）
    let added = 0;
    for (let oi = 0; oi < 54 && added < 14; oi++) {
      const a1 = rng.range(0, Math.PI * 2), a2 = rng.range(-0.72, 0.72);
      const dx = Math.cos(a1) * Math.cos(a2), dy = Math.sin(a2), dz = Math.sin(a1) * Math.cos(a2);
      const sx = dp.x + dx * (dp.r + 1.8), sy = dp.y + dy * (dp.r + 1.2), sz = dp.z + dz * (dp.r + 1.8);
      const rh = world.raycast(sx, sy, sz, -dx, -dy, -dz, dp.r + 2.4);
      if (!rh.hit || rh.mat !== MAT.DIRT) continue;
      oreOutcrops.push({
        x: rh.x - rh.nx * 0.05, y: rh.y - rh.ny * 0.05, z: rh.z - rh.nz * 0.05,
        ax: rh.x - rh.nx * 0.40, ay: rh.y - rh.ny * 0.40, az: rh.z - rh.nz * 0.40,
        nx: rh.nx, ny: rh.ny, nz: rh.nz,
        mat: MAT.DIRT, s: rng.range(0.82, 1.28), rot: rng.range(0, Math.PI * 2),
      });
      added++;
    }
  }

  // =========================================================================
  // 任务目标（100% 数量与可达性保底）
  // =========================================================================
  const objectives = [];
  const farRooms = poolRooms.slice().sort((a, b) => dist3(start, b) - dist3(start, a));
  const objectiveTarget = mission === 'egg' ? spec.eggs : mission === 'aquarq' ? spec.aquarqs : mission === 'elimination' ? spec.bosses : 0;

  const embedAtSpot = (type, s, coreMat, shellMat) => {
    const cx = s.x - s.nx * 0.95, cy = s.y - s.ny * 0.95, cz = s.z - s.nz * 0.95;
    const r = 2.6;
    let coreCount = 0;
    for (let j = Math.floor(cy - r); j <= Math.ceil(cy + r); j++)
      for (let k = Math.floor(cz - r); k <= Math.ceil(cz + r); k++)
        for (let i = Math.floor(cx - r); i <= Math.ceil(cx + r); i++) {
          if (i < 5 || j < 5 || k < 5 || i > W - 5 || j > H - 5 || k > D - 5) continue;
          const b = world.idx(i, j, k);
          if (mat[b] === MAT.BEDROCK) continue;
          const dd = Math.hypot(i - cx, j - cy, k - cz);
          // 核心囊袋保证实体包裹（模拟原版壁面隆起的有机蛋囊/耀晶簇，杜绝薄岩墙核心不足 3 格！）
          if (dd < 1.25) {
            if (d[b] <= 0.15) d[b] = 1.25 - dd + 0.35;
            mat[b] = coreMat;
            coreCount++;
          } else if (d[b] > 0 && dd < r * (0.78 + 0.38 * (noise.noise3(i * 0.5, j * 0.5, k * 0.5) * 0.5 + 0.5))) {
            mat[b] = shellMat;
          }
        }
    if (coreCount < 3) {
      const ci = clamp(Math.round(cx), 5, W - 5);
      const cj = clamp(Math.round(cy), 5, H - 5);
      const ck = clamp(Math.round(cz), 5, D - 5);
      for (const [di, dj, dk] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
        const b = world.idx(ci + di, cj + dj, ck + dk);
        if (mat[b] !== MAT.BEDROCK) {
          d[b] = Math.max(d[b], 0.9);
          mat[b] = coreMat;
        }
      }
    }
    objectives.push({ type, x: cx, y: cy, z: cz, sx: s.x, sy: s.y, sz: s.z, nx: s.nx, ny: s.ny, nz: s.nz, done: false, id: objectives.length });
    // 为耀晶脉岩 / 异虫卵有机质表面补充原版标志性 3D 凸出晶粒 / 肉质触须（挖开即碎！）
    const outMat = shellMat === MAT.AQUARQ_ROCK ? MAT.AQUARQ_ROCK : shellMat === MAT.ORGANIC ? MAT.ORGANIC : null;
    if (outMat !== null) {
      for (let oi = 0; oi < 14; oi++) {
        const a1 = rng.range(0, Math.PI * 2), a2 = rng.range(-0.9, 0.9);
        const dx = Math.cos(a1) * Math.cos(a2), dy = Math.sin(a2), dz = Math.sin(a1) * Math.cos(a2);
        const px = s.x + dx * 2.1, py = s.y + dy * 1.8, pz = s.z + dz * 2.1;
        const rh = world.raycast(px + s.nx * 2.0, py + s.ny * 2.0, pz + s.nz * 2.0, -s.nx, -s.ny, -s.nz, 3.6);
        if (!rh.hit || rh.mat !== shellMat) continue;
        oreOutcrops.push({
          x: rh.x - rh.nx * 0.04, y: rh.y - rh.ny * 0.04, z: rh.z - rh.nz * 0.04,
          ax: rh.x - rh.nx * 0.42, ay: rh.y - rh.ny * 0.42, az: rh.z - rh.nz * 0.42,
          nx: rh.nx, ny: rh.ny, nz: rh.nz,
          mat: outMat, s: rng.range(0.85, 1.25), rot: rng.range(0, Math.PI * 2),
        });
      }
    }
  };

  const embedCrystalOrEgg = (type, n, coreMat, shellMat) => {
    const used = [];
    // 虫蛋优先分布于有机虫巢囊房间，耀晶优先分布于辐射洞龛/观景台
    const preferred = poolRooms.filter((r) => (type === 'egg' ? r.role === 'nest' || r.template === 'organic_hive' : r.role === 'alcove' || r.role === 'balcony'));
    const primaryPool = preferred.length ? preferred : poolRooms;
    let guard = 0;
    while (objectives.length < n && guard++ < n * 40) {
      let room = null;
      const srcPool = guard < n * 20 ? primaryPool : poolRooms;
      for (let t = 0; t < 24; t++) {
        const cand = rng.pick(srcPool);
        if (used.filter((u) => u === cand).length >= (guard > n * 18 ? 4 : 2)) continue;
        room = cand;
        break;
      }
      if (!room) room = rng.pick(safeRooms);
      const s = wallSpot(room, 0.85, 2.5);
      if (!s) continue;
      // 优先确保主目标墙面附近存在步行可达落脚点（高墙矿仍留给工程/侦察，但主任务目标杜绝无工具难以够到）
      if (guard < n * 34) {
        const nd = world.findNode(s.x + s.nx * 1.25, s.y - 0.8, s.z + s.nz * 1.25, 2, 2);
        if (nd < 0 || world.navDist[nd] === 32767) continue;
      }
      if (objectives.some((o) => Math.hypot(o.x - s.x, o.y - s.y, o.z - s.z) < 5.5)) continue;
      used.push(room);
      embedAtSpot(type, s, coreMat, shellMat);
    }
    let fallbackRoomIdx = 0;
    while (objectives.length < n && fallbackRoomIdx < safeRooms.length * 10) {
      const room = safeRooms[fallbackRoomIdx % safeRooms.length];
      const ang = (fallbackRoomIdx * 1.17) % (Math.PI * 2);
      const h = world.raycast(room.x, room.floor + 1.5, room.z, Math.cos(ang), 0, Math.sin(ang), 34);
      fallbackRoomIdx++;
      if (!h.hit || h.mat === MAT.BEDROCK) continue;
      if (fallbackRoomIdx < safeRooms.length * 6) {
        const nd = world.findNode(h.x + h.nx * 1.25, h.y - 0.8, h.z + h.nz * 1.25, 2, 2);
        if (nd < 0 || world.navDist[nd] === 32767) continue;
      }
      if (objectives.some((o) => Math.hypot(o.x - h.x, o.y - h.y, o.z - h.z) < 3.2)) continue;
      embedAtSpot(type, { x: h.x, y: h.y, z: h.z, nx: h.nx, ny: h.ny, nz: h.nz }, coreMat, shellMat);
    }
  };

  if (mission === 'egg') {
    embedCrystalOrEgg('egg', spec.eggs, MAT.EGG, MAT.ORGANIC);
  } else if (mission === 'aquarq') {
    embedCrystalOrEgg('aquarq', spec.aquarqs, MAT.AQUARQ, MAT.AQUARQ_ROCK);
  } else if (mission === 'elimination') {
    const arenas = rooms.filter((r) => r.role === 'arena');
    const bossPool = arenas.length ? arenas : farRooms;
    for (let q = 0; q < spec.bosses; q++) {
      const room = bossPool[q % bossPool.length] || rng.pick(poolRooms);
      const cx = room.x + rng.range(-1.2, 1.2), cz = room.z + rng.range(-1.2, 1.2);
      const cy = room.floor + 2.6;
      world.genAddEllipsoid(cx, cy, cz, 2.4, 3.1, 2.4, MAT.COCOON);
      objectives.push({ type: 'cocoon', x: cx, y: cy, z: cz, room, done: false, id: objectives.length, hp: 1 });
    }
    runRepairPasses(2, true);
    // 复刻虫茧实体，防止修复通道恰好穿过竞技场中心时误削虫茧核心体素
    for (const o of objectives) {
      if (o.type === 'cocoon') world.genAddEllipsoid(o.x, o.y, o.z, 2.4, 3.1, 2.4, MAT.COCOON);
    }
  }

  // ---------- 副目标（配额与长度对齐 3/5/6，冗余 +2，顺路即可完成） ----------
  const secondaryType = rng.pick(['fossil', 'boolo', 'bloom']);
  const fossils = [];
  const secondaryGoal = spec.secondary || (3 + (opts.length || 2));
  const secondarySpawnTarget = secondaryGoal + 2;
  let fGuard = 0;
  while (fossils.length < secondarySpawnTarget && fGuard++ < 140) {
    const room = rng.pick(poolRooms);
    if (secondaryType === 'boolo') {
      const ang = rng.range(0, Math.PI * 2), rr = Math.sqrt(rng.next()) * 0.78;
      const x = room.x + Math.cos(ang) * room.rx * rr, z = room.z + Math.sin(ang) * room.rz * rr;
      const gy = world.groundBelow(x, room.floor + 3.2, z, 6);
      if (gy === null || world.sample(x, gy + 0.6, z) > -0.3) continue;
      if (fossils.some((f) => Math.hypot(f.x - x, f.z - z) < 3.5)) continue;
      fossils.push({ x, y: gy, z, nx: 0, ny: 1, nz: 0, taken: false, kind: 'boolo', floor: true });
    } else {
      const s = wallSpot(room, 0.85, 3.8);
      if (s && !fossils.some((f) => Math.hypot(f.x - s.x, f.y - s.y, f.z - s.z) < 3.5)) {
        fossils.push({ x: s.x + s.nx * 0.14, y: s.y, z: s.z + s.nz * 0.14, nx: s.nx, ny: s.ny, nz: s.nz, taken: false, kind: secondaryType, floor: false });
      }
    }
  }
  for (let q = 0; fossils.length < secondaryGoal + 1 && q < safeRooms.length * 4; q++) {
    const room = safeRooms[q % safeRooms.length];
    const ang = q * 1.618;
    const x = room.x + Math.cos(ang) * 3.5, z = room.z + Math.sin(ang) * 3.5;
    const gy = world.groundBelow(x, room.floor + 3.2, z, 6);
    if (gy !== null) fossils.push({ x, y: gy, z, nx: 0, ny: 1, nz: 0, taken: false, kind: secondaryType, floor: true });
  }

  // =========================================================================
  // L5（轨道 B）：四职业高光交互槽位（affordanceSlots）显式语义标注
  // =========================================================================
  const affordanceSlots = {
    highVeins: [],
    ziplines: [],
    drillerShortcuts: [],
    defenseChokes: [],
  };

  // 1) 高墙富矿位（工程打平台 + 侦察抓钩）
  for (const v of veins) {
    if (v.high) {
      affordanceSlots.highVeins.push({ kind: 'high_vein', x: v.x, y: v.y, z: v.z, nx: v.nx, ny: v.ny, nz: v.nz, roomId: v.roomId, mat: v.mat, used: false });
    }
  }

  // 2) 跨谷滑索位（枪手滑索：跨石桥峡谷、跨裂谷、跨定点深井、悬崖观景台 <-> 主厅）
  const tryAddZiplineSlot = (ax, ay, az, bx, by, bz, roomId) => {
    const dist = Math.hypot(bx - ax, by - ay, bz - az);
    const horiz = Math.hypot(bx - ax, bz - az);
    if (dist < 10 || dist > 28 || horiz < 7) return false;
    if (Math.abs(by - ay) / horiz > 0.72) return false; // DRG 滑索最大仰角约 36°
    if (!world.los(ax, ay + 1.1, az, bx, by + 1.1, bz)) return false;
    affordanceSlots.ziplines.push({ kind: 'zipline_span', ax, ay, az, bx, by, bz, roomId, used: false });
    return true;
  };

  for (const [a, b] of chasmPairs) {
    const A = rooms[a], B = rooms[b];
    const hi = A.y > B.y ? A : B;
    const lo = A.y > B.y ? B : A;
    const ang = Math.atan2(lo.z - hi.z, lo.x - hi.x);
    const ax = hi.x + Math.cos(ang) * hi.rx * 0.55;
    const az = hi.z + Math.sin(ang) * hi.rz * 0.55;
    const ay = world.groundBelow(ax, hi.floor + 3.5, az, 6);
    const bx = lo.x - Math.cos(ang) * lo.rx * 0.35;
    const bz = lo.z - Math.sin(ang) * lo.rz * 0.35;
    const by = world.groundBelow(bx, lo.floor + 3.5, bz, 6);
    if (ay !== null && by !== null) tryAddZiplineSlot(ax, ay + 0.9, az, bx, by + 0.9, bz, lo.id);
  }
  for (const r of rooms) {
    if (r.template === 'canyon_bridge' || r.template === 'rift_trench' || r.template === 'overhang_shelf') {
      const cs = Math.cos(r.yaw), sn = Math.sin(r.yaw);
      const ax = r.x - cs * r.rx * 0.75, az = r.z - sn * r.rx * 0.75;
      const bx = r.x + cs * r.rx * 0.75, bz = r.z + sn * r.rx * 0.75;
      const ay = world.groundBelow(ax, r.floor + 4.5, az, 7);
      const by = world.groundBelow(bx, r.floor + 4.5, bz, 7);
      if (ay !== null && by !== null) tryAddZiplineSlot(ax, ay + 1.0, az, bx, by + 1.0, bz, r.id);
    }
  }

  // 3) 钻机薄岩捷径（沿两间非直连房间的 3D 连线逐段采样，精准检测 3.5~14m 厚实心岩隔墙！）
  for (let a = 0; a < rooms.length; a++) {
    for (let b = a + 1; b < rooms.length; b++) {
      if (hasEdge(a, b)) continue;
      const A = rooms[a], B = rooms[b];
      const horiz = Math.hypot(B.x - A.x, B.z - A.z);
      const dy = Math.abs(B.floor - A.floor);
      if (horiz < 12 || horiz > 42 || dy / horiz > 0.48) continue;
      const steps = Math.ceil(horiz * 2);
      let lastAirA = -1, firstAirB = -1;
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const sx = A.x + (B.x - A.x) * t;
        const sy = (A.floor + 1.55) + (B.floor - A.floor) * t;
        const sz = A.z + (B.z - A.z) * t;
        const val = world.sample(sx, sy, sz);
        if (val < -0.15) {
          if (t < 0.45) lastAirA = s;
          else if (firstAirB < 0 && t > 0.55) firstAirB = s;
        }
      }
      if (lastAirA < 0 || firstAirB < 0 || firstAirB <= lastAirA + 2) continue;
      // 确认中间这一段主要是实心岩石（而非基岩或早已经打通的空腔）
      let solidHits = 0, bedrockHits = 0;
      const spanSteps = firstAirB - lastAirA;
      for (let s = lastAirA + 1; s < firstAirB; s++) {
        const t = s / steps;
        const sx = A.x + (B.x - A.x) * t;
        const sy = (A.floor + 1.55) + (B.floor - A.floor) * t;
        const sz = A.z + (B.z - A.z) * t;
        if (world.sample(sx, sy, sz) > 0) {
          solidHits++;
          if (world.matAt(sx, sy, sz) === MAT.BEDROCK) bedrockHits++;
        }
      }
      if (bedrockHits > 0 || solidHits / Math.max(1, spanSteps - 1) < 0.72) continue;
      const tA = lastAirA / steps, tB = firstAirB / steps;
      const ax = A.x + (B.x - A.x) * tA, ay = (A.floor + 1.55) + (B.floor - A.floor) * tA, az = A.z + (B.z - A.z) * tA;
      const bx = A.x + (B.x - A.x) * tB, by = (A.floor + 1.55) + (B.floor - A.floor) * tB, bz = A.z + (B.z - A.z) * tB;
      const wallThick = Math.hypot(bx - ax, by - ay, bz - az);
      if (wallThick >= 3.5 && wallThick <= 14.5) {
        affordanceSlots.drillerShortcuts.push({
          kind: 'driller_shortcut',
          ax, ay, az, bx, by, bz,
          wallThick: Number(wallThick.toFixed(1)),
          fromRoom: A.id, toRoom: B.id,
          used: false,
        });
      }
    }
  }

  // 4) 炮台与护盾战术高点（揭示台入口 / 双拱门咽喉 / 竞技场边沿）
  for (const t of tunnels) {
    if (t.revealLedge) {
      const targetR = rooms[t.b];
      const gy = world.groundBelow(t.revealLedge.x, t.revealLedge.y + 1.5, t.revealLedge.z, 5);
      if (gy !== null) {
        affordanceSlots.defenseChokes.push({
          kind: 'defense_choke',
          x: t.revealLedge.x, y: gy, z: t.revealLedge.z,
          lookX: targetR.x, lookY: targetR.floor + 1.2, lookZ: targetR.z,
          roomId: targetR.id,
          used: false,
        });
      }
    }
  }
  for (const r of rooms) {
    if (r.template === 'twin_arch' || r.role === 'arena') {
      const a = r.entryAngles[0] ?? r.yaw;
      const cx = r.x + Math.cos(a) * r.rx * 0.58;
      const cz = r.z + Math.sin(a) * r.rz * 0.58;
      const gy = world.groundBelow(cx, r.floor + 3.2, cz, 5);
      if (gy !== null) {
        affordanceSlots.defenseChokes.push({
          kind: 'defense_choke',
          x: cx, y: gy, z: cz,
          lookX: r.x, lookY: r.floor + 1.2, lookZ: r.z,
          roomId: r.id,
          used: false,
        });
      }
    }
  }

  // =========================================================================
  // L6：聚落式自然布景、主道净空灾害部署与战利品甲虫
  // =========================================================================
  const mainTunnelSegs = [];
  for (const t of tunnels) {
    if (t.kind === 'main' || t.kind === 'rim') {
      for (let i = 0; i < t.pts.length - 1; i++) mainTunnelSegs.push([t.pts[i], t.pts[i + 1]]);
    }
  }
  const distToMainWalkway = (x, z) => {
    let best = Math.hypot(x - pod.x, z - pod.z);
    best = Math.min(best, Math.hypot(x - spawn.x, z - spawn.z));
    for (let i = 0; i < mainTunnelSegs.length; i++) {
      const [pA, pB] = mainTunnelSegs[i];
      const dd = pointToSegDist2D(x, z, pA.x, pA.z, pB.x, pB.z);
      if (dd < best) best = dd;
    }
    return best;
  };

  // 聚落式地面装饰（1 株巨型主簇 + 3~4 株伴生小簇，沿岩壁根部/地标边缘生长，严格校验四向实心落脚避免裂谷悬空！）
  const hasFirmFooting = (x, y, z, rad = 0.52) => (
    world.sample(x, y - 0.25, z) > 0.12 &&
    world.sample(x + rad, y - 0.42, z) > 0 &&
    world.sample(x - rad, y - 0.42, z) > 0 &&
    world.sample(x, y - 0.42, z + rad) > 0 &&
    world.sample(x, y - 0.42, z - rad) > 0
  );
  const decos = [];
  for (const r of rooms) {
    const clusterCount = clamp(Math.round(2 + r.rx * 0.22), 2, 5);
    for (let c = 0; c < clusterCount; c++) {
      const ang = (c / clusterCount) * Math.PI * 2 + rng.range(-0.45, 0.45);
      // 尽量贴着厅壁外围 0.64~0.90 R 或宝藏窟/祭坛基座聚集
      const rr = r.role === 'pocket' ? rng.range(0.35, 0.78) : rng.range(0.64, 0.90);
      const hx = r.x + Math.cos(ang) * r.rx * rr;
      const hz = r.z + Math.sin(ang) * r.rz * rr;
      if (r === start && Math.hypot(hx - pod.x, hz - pod.z) < 5.6) continue;
      if (r === start && Math.hypot(hx - spawn.x, hz - spawn.z) < 5.2) continue;
      const hgy = world.groundBelow(hx, r.floor + 4.5, hz, 7);
      if (hgy === null || world.sample(hx, hgy + 0.6, hz) > -0.3 || !hasFirmFooting(hx, hgy, hz, 0.62)) continue;
      const mainKind = rng.chance(0.55) ? 0 : 1;
      decos.push({ x: hx, y: hgy, z: hz, s: rng.range(1.28, 1.88), rot: rng.range(0, 6.28), kind: mainKind, glow: true });
      const pups = rng.int(2, 4);
      for (let p = 0; p < pups; p++) {
        const pa = rng.range(0, Math.PI * 2);
        const pd = rng.range(1.0, 2.8);
        const px = hx + Math.cos(pa) * pd, pz = hz + Math.sin(pa) * pd;
        if (r === start && Math.hypot(px - spawn.x, pz - spawn.z) < 4.4) continue;
        const pgy = world.groundBelow(px, hgy + 2.2, pz, 4.5);
        if (pgy === null || world.sample(px, pgy + 0.55, pz) > -0.3 || !hasFirmFooting(px, pgy, pz, 0.48)) continue;
        decos.push({ x: px, y: pgy, z: pz, s: rng.range(0.48, 1.02), rot: rng.range(0, 6.28), kind: rng.chance(0.7) ? mainKind : 1 - mainKind, glow: rng.chance(0.62) });
      }
    }
  }

  // 生态地表活体植被层（沿岩壁根部、地标周边与肥沃缓坡丛生，全 5 群系拥有各自独特异星植物群落！）
  const flora = [];
  const floraPerRoom = biome.id === 'fungus' ? 11 : 7;
  for (const r of rooms) {
    const wantF = clamp(Math.round(floraPerRoom * (0.75 + r.rx * 0.035)), 5, 16);
    for (let q = 0; q < wantF; q++) {
      const ang = (q / wantF) * Math.PI * 2 + rng.range(-0.42, 0.42);
      const rr = r.role === 'pocket' ? rng.range(0.28, 0.82) : rng.range(0.46, 0.92);
      const fx = r.x + Math.cos(ang) * r.rx * rr;
      const fz = r.z + Math.sin(ang) * r.rz * rr;
      if (r === start && Math.hypot(fx - pod.x, fz - pod.z) < 4.8) continue;
      if (r === start && Math.hypot(fx - spawn.x, fz - spawn.z) < 3.6) continue;
      const fgy = world.groundBelow(fx, r.floor + 4.2, fz, 6.8);
      if (fgy === null || world.sample(fx, fgy + 0.45, fz) > -0.25 || !hasFirmFooting(fx, fgy, fz, 0.36)) continue;
      flora.push({
        x: fx, y: fgy, z: fz,
        s: rng.range(0.68, 1.38) * (biome.id === 'fungus' ? 1.12 : 0.96),
        rot: rng.range(0, 6.28),
        kind: rng.chance(0.55) ? 0 : 1,
        tint: rng.range(0.86, 1.10),
      });
    }
  }

  const wallDecos = [];
  for (const r of rooms) {
    const n = r.role === 'vault' || r.role === 'pocket' ? rng.int(4, 6) : rng.int(2, 4);
    for (let q = 0; q < n; q++) {
      const s = wallSpot(r, 0.7, 5.2);
      if (s) wallDecos.push({ x: s.x, y: s.y, z: s.z, nx: s.nx, ny: s.ny, nz: s.nz, s: rng.range(0.58, 1.38), kind: rng.chance(0.5) ? 0 : 1, glow: true });
    }
  }

  const ceilDecos = [];
  for (const r of rooms) {
    const n = Math.round(4 + r.rx * 0.75);
    for (let q = 0; q < n; q++) {
      const ang = rng.range(0, Math.PI * 2), rr = Math.sqrt(rng.next()) * 0.85;
      const x = r.x + Math.cos(ang) * r.rx * rr, z = r.z + Math.sin(ang) * r.rz * rr;
      if (r === start && Math.hypot(x - pod.x, z - pod.z) < 4.5) continue;
      const h = world.raycast(x, r.floor + 2.4, z, 0, 1, 0, 24);
      if (!h.hit || h.dist < 3.5) continue;
      ceilDecos.push({ x: h.x, y: h.y, z: h.z, s: rng.range(0.75, 2.0), rot: rng.range(0, 6.28), kind: rng.chance(0.45) ? 0 : 1 });
    }
  }

  // 环境灾害：避开主通道 3.2m 净空，集中于宝藏窟守门、裂谷沟底与厅壁侧翼，制造战术走位选择！
  const hazards = [];
  const hazKind = biome.id === 'magma' ? 'lava' : biome.id === 'glacial' ? 'cryo' : biome.id === 'fungus' ? 'spore' : biome.id === 'crystal' ? 'shock' : 'salt';
  for (const r of rooms) {
    if (r === start) continue;
    const wantN = r.role === 'pocket' ? 2 : r.template === 'rift_trench' ? 2 : rng.int(1, 2);
    let placed = 0;
    for (let tries = 0; tries < 18 && placed < wantN; tries++) {
      let x, z, scanTop = r.floor + 3.2;
      if (r.template === 'rift_trench') {
        // 优先落在裂谷沟底两侧（非中央岩梁）
        const cs = Math.cos(r.yaw), sn = Math.sin(r.yaw);
        const along = (placed === 0 ? -1 : 1) * rng.range(3.2, r.rx * 0.52);
        const lat = rng.range(-1.4, 1.4);
        x = r.x + along * cs - lat * sn;
        z = r.z + along * sn + lat * cs;
        scanTop = r.floor + 1.2;
      } else {
        const ang = rng.range(0, Math.PI * 2);
        const rr = r.role === 'arena' ? rng.range(0.22, 0.36) : rng.range(0.45, 0.78);
        x = r.x + Math.cos(ang) * r.rx * rr;
        z = r.z + Math.sin(ang) * r.rz * rr;
      }
      if (distToMainWalkway(x, z) < 3.2) continue;
      if (hazards.some((hz) => Math.hypot(hz.x - x, hz.z - z) < 3.8)) continue;
      const gy = world.groundBelow(x, scanTop, z, 6.5);
      if (gy === null || world.sample(x, gy + 0.9, z) > -0.3) continue;
      hazards.push({ x, y: gy, z, kind: hazKind, phase: rng.range(0, 6.28), roomId: r.id });
      placed++;
    }
  }

  const lootbugs = [];
  const lbCount = mutator === 'goldrush' ? 9 : 6;
  for (let q = 0; q < lbCount; q++) {
    const r = q === 0 ? start : (q === 1 && pocketRooms.length ? pocketRooms[0] : rng.pick(poolRooms));
    const ang = rng.range(0, Math.PI * 2), rr = q === 0 ? rng.range(0.48, 0.72) : rng.range(0.18, 0.65);
    const x = r.x + Math.cos(ang) * r.rx * rr, z = r.z + Math.sin(ang) * r.rz * rr;
    const gy = world.groundBelow(x, r.floor + 3.2, z, 5.5);
    if (gy === null || world.sample(x, gy + 0.6, z) > -0.25) continue;
    const isPocket = r.role === 'pocket';
    lootbugs.push({ x, y: gy, z, rot: rng.range(0, 6.28), golden: isPocket ? rng.chance(0.55) : mutator === 'goldrush' ? rng.chance(0.42) : rng.chance(0.16) });
  }

  // 洞顶捕食触手（蛰伏于非出生厅的高穹顶暗处，1~3 只，考验抬头照明与团队营救！）
  const leeches = [];
  const wantLeeches = clamp(1 + Math.floor((opts.length || 1) * 0.7 + ((opts.hazard || 2) >= 3 ? 1 : 0)), 1, 3);
  const leechRooms = rooms.filter((r) => r !== start && r.ry >= 5.2);
  for (let tries = 0; tries < 24 && leeches.length < wantLeeches && leechRooms.length; tries++) {
    const r = rng.pick(leechRooms);
    const ang = rng.range(0, Math.PI * 2);
    const rr = rng.range(0.12, 0.56);
    const lx = r.x + Math.cos(ang) * r.rx * rr;
    const lz = r.z + Math.sin(ang) * r.rz * rr;
    if (leeches.some((lc) => Math.hypot(lc.x - lx, lc.z - lz) < 9.5)) continue;
    const gy = world.groundBelow(lx, r.floor + 3.2, lz, 6);
    if (gy === null) continue;
    const ch = world.raycast(lx, gy + 1.5, lz, 0, 1, 0, 18);
    if (!ch.hit || ch.dist < 5.4 || ch.dist > 14.5) continue;
    leeches.push({ x: ch.x, y: ch.y + 0.06, z: ch.z, floorY: gy, roomId: r.id });
  }

  // ---------- 14. 精确落位出生点 / 空降舱 + 最终可完成性与六项品质体检 ----------
  const gy = world.groundBelow(spawn.x, start.floor + 3.2, spawn.z, 6);
  if (gy !== null) spawn.y = gy;
  const pgy = world.groundBelow(pod.x, start.floor + 3.2, pod.z, 6);
  if (pgy !== null) pod.y = pgy;

  world.rebuildNavAll();
  const finalBfs = world.computeWalkableBFS(pod.x, pod.y + 1, pod.z, { maxSteps: 660, treatDirtAsOpen: true });
  const finalReachable = rooms.filter((r) => r === start || isRoomReachable(r)).length;
  const minY = Math.min(...rooms.map((r) => r.floor));
  const maxY = Math.max(...rooms.map((r) => r.floor + r.ry));

  // 计算 6 项关卡体验品质指标
  // 1) 相邻主厅零模板重复
  let adjacentRepeats = 0;
  for (const [a, b, kind] of edges) {
    if (kind === 'main' && rooms[a].role !== 'arena' && rooms[b].role !== 'arena' && rooms[a].template === rooms[b].template) {
      adjacentRepeats++;
    }
  }
  // 2) 压实土门控准确度（全在主脉且远离出生点）
  const validDirtGates = dirtPlugs.filter((dp) => dp.kind === 'main' && Math.hypot(dp.x - start.x, dp.z - start.z) >= 11).length;
  // 3) 出生第一眼视线畅通度（向前 8m 无遮挡）
  const sightHit = world.raycast(spawn.x, spawn.y + 1.28, spawn.z, exitDirX, 0.04, exitDirZ, 12);
  const openingSightClear = !sightHit.hit || sightHit.dist >= 7.5;
  // 4) 硝晶分段经济达标（前中段 >= 80，总量 >= 260）
  const nitraPacingOk = nitraEarlyMid >= 80 && nitraSum >= 260;
  // 5) Boss 竞技场外圈风筝跑道通畅率（0.66~0.84 R 环上 12 个采样点均可站立）
  const arenas = rooms.filter((r) => r.role === 'arena');
  let arenaKiteRatio = 1;
  if (arenas.length) {
    let okSamples = 0, totalSamples = 0;
    for (const ar of arenas) {
      for (let q = 0; q < 12; q++) {
        const a = (q / 12) * Math.PI * 2;
        const sx = ar.x + Math.cos(a) * ar.rx * 0.74;
        const sz = ar.z + Math.sin(a) * ar.rz * 0.74;
        totalSamples++;
        if (world.findNode(sx, ar.floor + 1.0, sz, 2, 2) >= 0) okSamples++;
      }
    }
    arenaKiteRatio = Number((okSamples / Math.max(1, totalSamples)).toFixed(2));
  }
  // 6) 撤离回环或钻机捷径保障
  const hasExtractionLoop = loopEdgeCount() > 0 || affordanceSlots.drillerShortcuts.length > 0;

  const quality = {
    uniqueTemplates: Object.keys(templateUsage).length,
    templateUsage,
    adjacentRepeats,
    dirtGateAccuracy: dirtPlugs.length ? Number((validDirtGates / dirtPlugs.length).toFixed(2)) : 1,
    openingSightClear,
    openingSightDist: sightHit.hit ? Number(sightHit.dist.toFixed(1)) : 12,
    nitraEarlyMid,
    nitraPacingOk,
    arenaKiteRatio,
    hasExtractionLoop,
    loopEdges: loopEdgeCount(),
    pockets: pocketRooms.length,
    affordances: {
      highVeins: affordanceSlots.highVeins.length,
      ziplines: affordanceSlots.ziplines.length,
      drillerShortcuts: affordanceSlots.drillerShortcuts.length,
      defenseChokes: affordanceSlots.defenseChokes.length,
    },
  };

  const solvability = {
    ok:
      finalBfs.start >= 0 &&
      finalReachable === rooms.length &&
      (mission !== 'mining' || morkiteSum >= spec.morkite * 1.4) &&
      nitraSum >= 200 &&
      objectives.length >= objectiveTarget &&
      fossils.length >= secondaryGoal,
    reachableRooms: finalReachable,
    totalRooms: rooms.length,
    repairs,
    chasmCount,
    dirtPlugs: dirtPlugs.length,
    morkiteVoxels: morkiteSum,
    morkiteTarget: mission === 'mining' ? spec.morkite : 0,
    nitraVoxels: nitraSum,
    objectiveCount: objectives.length,
    objectiveTarget,
    secondaryCount: fossils.length,
    secondaryGoal,
    verticalSpan: Math.round((maxY - minY) * 10) / 10,
  };

  return {
    seed,
    rooms,
    start,
    tunnels,
    dirtPlugs,
    veins,
    oreOutcrops,
    objectives,
    fossils,
    secondaryGoal,
    secondaryType,
    decos,
    flora,
    wallDecos,
    ceilDecos,
    hazards,
    lootbugs,
    leeches,
    spawn,
    spawnYaw,
    pod,
    spec,
    complexity: comp.level,
    complexityDef: comp,
    affordanceSlots,
    snowZones,
    startNode,
    mutator,
    quality,
    solvability,
  };
}
