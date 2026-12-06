// 洞穴程序生成：房间 + 隧道 + 矿脉 + 任务目标 + 装饰
import { RNG, Simplex, clamp } from './util.js';
import { MAT } from './materials.js';

export const WORLD_W = 120;
export const WORLD_H = 72;
export const WORLD_D = 120;

const LEN = {
  1: { name: '短', morkite: 150, eggs: 4, bosses: 1, veins: 0.8, swarm: 0.8, time: 1.0 },
  2: { name: '中', morkite: 220, eggs: 6, bosses: 2, veins: 1.0, swarm: 1.0, time: 1.3 },
  3: { name: '长', morkite: 300, eggs: 8, bosses: 3, veins: 1.2, swarm: 1.2, time: 1.6 },
};
export function lengthSpec(len) {
  return LEN[len] || LEN[2];
}

export function generateWorld(world, seed, opts) {
  const rng = new RNG(seed);
  const noise = new Simplex((seed * 7919 + 13) | 0);
  world.noise = noise;
  const { W, H, D } = world;
  const biome = world.biome;
  const d = world.d, mat = world.mat;
  const spec = lengthSpec(opts.length || 2);
  d.fill(3);
  mat.fill(MAT.ROCK);

  // ---------- 房间 ----------
  const rooms = [];
  const targetRooms = opts.rooms || 12;
  let tries = 0;
  while (rooms.length < targetRooms && tries < 900) {
    tries++;
    const rx = rng.range(7, 12.5), rz = rng.range(7, 12.5), ry = rng.range(4.6, 7.2);
    const x = rng.range(15 + rx, W - 15 - rx), z = rng.range(15 + rz, D - 15 - rz);
    const y = rng.range(13 + ry, H - 13 - ry);
    let ok = true;
    for (const r of rooms) {
      const dist = Math.hypot(r.x - x, r.z - z);
      if (dist < (Math.max(r.rx, r.rz) + Math.max(rx, rz)) * 0.8 + 2.5 && Math.abs(r.y - y) < 10) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    rooms.push({ x, y, z, rx, ry, rz, floor: y - ry * 0.45, id: rooms.length });
  }
  // 起始房间：最高的那间（空降舱从上方钻下来）
  rooms.sort((a, b) => b.y - a.y);
  const start = rooms[0];

  for (const r of rooms) {
    world.genCarveEllipsoid(r.x, r.y, r.z, r.rx, r.ry, r.rz, r.floor);
    // 顶部再开一个穹顶，让房间更有体积感
    world.genCarveEllipsoid(r.x + rng.range(-2, 2), r.y + r.ry * 0.35, r.z + rng.range(-2, 2), r.rx * 0.7, r.ry * 0.8, r.rz * 0.7, null);
  }

  // ---------- 隧道（最小生成树 + 环路） ----------
  const edges = [];
  const inTree = new Set([0]);
  const dist3 = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * 1.5, a.z - b.z);
  while (inTree.size < rooms.length) {
    let best = null, bd = 1e9;
    for (const a of inTree)
      for (let b = 0; b < rooms.length; b++) {
        if (inTree.has(b)) continue;
        const dd = dist3(rooms[a], rooms[b]);
        if (dd < bd) {
          bd = dd;
          best = [a, b];
        }
      }
    edges.push(best);
    inTree.add(best[1]);
  }
  const hasEdge = (a, b) => edges.some((e) => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a));
  for (let a = 0; a < rooms.length; a++)
    for (let b = a + 1; b < rooms.length; b++) {
      if (hasEdge(a, b)) continue;
      if (dist3(rooms[a], rooms[b]) < 42 && rng.chance(0.22)) edges.push([a, b]);
    }
  const tunnels = [];
  for (const [a, b] of edges) {
    const A = rooms[a], B = rooms[b];
    const p0 = { x: A.x, y: A.floor + 2.2, z: A.z };
    const p2 = { x: B.x, y: B.floor + 2.2, z: B.z };
    const mid = {
      x: (p0.x + p2.x) / 2 + rng.range(-7, 7),
      y: (p0.y + p2.y) / 2 + rng.range(-2, 3),
      z: (p0.z + p2.z) / 2 + rng.range(-7, 7),
    };
    mid.x = clamp(mid.x, 12, W - 12);
    mid.z = clamp(mid.z, 12, D - 12);
    mid.y = clamp(mid.y, 10, H - 10);
    const r = rng.range(2.5, 3.3);
    world.genCarveCapsule(p0.x, p0.y, p0.z, mid.x, mid.y, mid.z, r);
    world.genCarveCapsule(mid.x, mid.y, mid.z, p2.x, p2.y, p2.z, r);
    tunnels.push({ p0, mid, p2, r });
  }

  // 空降舱竖井：从起始房间顶部直通地表
  world.genCarveCapsule(start.x, start.floor + 3, start.z, start.x, H - 4.5, start.z, 2.7);

  // ---------- 石柱 ----------
  for (const r of rooms) {
    if (Math.max(r.rx, r.rz) < 8.5) continue;
    if (r === start) continue; // 起始房间保持开阔，空降舱/撤离舱要落在这里
    const n = rng.int(0, 2);
    for (let q = 0; q < n; q++) {
      const ang = rng.range(0, Math.PI * 2), rr = rng.range(0.25, 0.6);
      const px = r.x + Math.cos(ang) * r.rx * rr, pz = r.z + Math.sin(ang) * r.rz * rr;
      const pr = rng.range(1.1, 2.0);
      world.genAddEllipsoid(px, r.y, pz, pr, r.ry * 1.3, pr, MAT.ROCK);
    }
  }

  // ---------- 噪声扰动 ----------
  const sx = world.sx, sz = world.sz, syS = world.syStride;
  const amp = biome.id === 'glacial' ? 0.7 : 1.0;
  for (let j = 0; j <= H; j++)
    for (let k = 0; k <= D; k++) {
      let b = world.idx(0, j, k);
      for (let i = 0; i <= W; i++, b++) {
        const n = noise.fbm(i * 0.085, j * 0.085, k * 0.085, 3) * 1.25 + noise.noise3(i * 0.33, j * 0.33, k * 0.33) * 0.28;
        d[b] = clamp(d[b] + n * amp, -3, 3);
      }
    }

  // ---------- 起始房间整平 ----------
  // 噪声扰动会把地面弄得起伏不平，空降舱/撤离舱落点必须平整可达：
  // 在起始房间中心区域把地面压平到 floor，并清空上方空间（边缘平滑过渡）。
  // 连通性修复会在地板上开洞，所以修复后还要再整平一次。
  const flattenStart = () => {
    const R = Math.min(start.rx, start.rz) * 0.8;
    const i0 = Math.max(5, Math.floor(start.x - R - 1)), i1 = Math.min(W - 5, Math.ceil(start.x + R + 1));
    const j0 = Math.max(5, Math.floor(start.floor - 4)), j1 = Math.min(H - 5, Math.ceil(start.floor + 6));
    const k0 = Math.max(5, Math.floor(start.z - R - 1)), k1 = Math.min(D - 5, Math.ceil(start.z + R + 1));
    for (let j = j0; j <= j1; j++)
      for (let k = k0; k <= k1; k++)
        for (let i = i0; i <= i1; i++) {
          const rr = Math.hypot(i - start.x, k - start.z);
          if (rr > R) continue;
          const b = world.idx(i, j, k);
          if (mat[b] === MAT.BEDROCK) continue;
          const target = j <= start.floor ? clamp(start.floor - j + 0.35, 0.35, 3) : -clamp(j - start.floor + 0.35, 0.35, 3);
          const w = clamp((R - rr) / 2.5, 0, 1);
          d[b] = d[b] * (1 - w) + target * w;
        }
  };
  flattenStart();

  // ---------- 边界基岩 ----------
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

  world.rebuildNavAll();

  // ---------- 连通性保证 ----------
  const startNode = world.findNode(start.x, start.floor + 1, start.z, 4, 3);
  world.updateFlow(start.x, start.floor + 1, start.z);
  for (let pass = 0; pass < 6; pass++) {
    let fixed = false;
    for (const r of rooms) {
      if (r === start) continue;
      const nd = world.findNode(r.x, r.floor + 1, r.z, 4, 3);
      if (nd >= 0 && world.navDist[nd] !== 32767) continue;
      world.genCarveCapsule(r.x, r.floor + 2, r.z, start.x, start.floor + 3.2, start.z, 2.7);
      fixed = true;
    }
    if (!fixed) break;
    flattenStart();
    world.rebuildNavAll();
    world.updateFlow(start.x, start.floor + 1, start.z);
  }
  flattenStart();
  world.rebuildNavAll();
  world.updateFlow(start.x, start.floor + 1, start.z);

  // ---------- 工具：在岩壁上找点 ----------
  const tmp = { x: 0, y: 0, z: 0 };
  function wallSpot(room, minH = 1.2, maxH = 4.5) {
    for (let t = 0; t < 20; t++) {
      const ang = rng.range(0, Math.PI * 2);
      const y = room.floor + rng.range(minH, maxH);
      const dx = Math.cos(ang), dz = Math.sin(ang);
      const h = world.raycast(room.x, y, room.z, dx, 0, dz, 30);
      if (!h.hit || h.dist < 3) continue;
      if (h.y < room.floor + 0.6) continue;
      return { x: h.x, y: h.y, z: h.z, nx: h.nx, ny: h.ny, nz: h.nz };
    }
    return null;
  }

  function placeVein(matId, room, r, minCount = 8) {
    for (let t = 0; t < 12; t++) {
      const s = wallSpot(room);
      if (!s) continue;
      const cx = s.x - s.nx * (r * 0.55), cy = s.y - s.ny * (r * 0.55), cz = s.z - s.nz * (r * 0.55);
      let count = 0;
      const i0 = Math.floor(cx - r - 1), i1 = Math.ceil(cx + r + 1);
      const j0 = Math.floor(cy - r - 1), j1 = Math.ceil(cy + r + 1);
      const k0 = Math.floor(cz - r - 1), k1 = Math.ceil(cz + r + 1);
      const marks = [];
      for (let j = j0; j <= j1; j++)
        for (let k = k0; k <= k1; k++)
          for (let i = i0; i <= i1; i++) {
            if (i < 5 || j < 5 || k < 5 || i > W - 5 || j > H - 5 || k > D - 5) continue;
            const b = world.idx(i, j, k);
            if (d[b] <= 0.05 || mat[b] !== MAT.ROCK) continue;
            const dd = Math.hypot(i - cx, j - cy, k - cz);
            const lump = 0.72 + 0.5 * (noise.noise3(i * 0.45, j * 0.45, k * 0.45) * 0.5 + 0.5);
            if (dd < r * lump) marks.push(b);
          }
      if (marks.length < minCount) continue;
      for (const b of marks) {
        mat[b] = matId;
        count++;
      }
      return { x: cx, y: cy, z: cz, count };
    }
    return null;
  }

  function placeVeinAny(matId, r, minCount = 8, exclude = null) {
    for (let t = 0; t < 30; t++) {
      const room = rng.pick(rooms);
      if (room === exclude) continue;
      const v = placeVein(matId, room, r, minCount);
      if (v) return v;
    }
    return null;
  }

  const veins = [];
  const addVeins = (matId, n, r, minCount) => {
    const cnt = Math.max(1, Math.round(n * spec.veins));
    for (let q = 0; q < cnt; q++) {
      const v = placeVeinAny(matId, r * rng.range(0.85, 1.25), minCount);
      if (v) veins.push({ ...v, mat: matId });
    }
  };

  const mission = opts.mission || 'mining';
  if (mission === 'mining') addVeins(MAT.MORKITE, 15, 2.3, 14);
  addVeins(MAT.NITRA, 11, 2.1, 10);
  addVeins(MAT.GOLD, 8, 1.9, 8);
  addVeins(MAT.REDSUGAR, 6, 1.15, 3);
  // 制作矿物：每次任务随机 3 种
  const craft = rng.shuffle([MAT.CROPPA, MAT.ENOR, MAT.JADIZ, MAT.MAGNITE]).slice(0, 3);
  for (const m of craft) addVeins(m, 3, 1.7, 6);
  if (rng.chance(0.6)) addVeins(MAT.BITTER, 1, 1.1, 3);

  // 压实土堵点
  for (let q = 0; q < 3; q++) {
    const t = rng.pick(tunnels);
    if (!t) break;
    world.genAddEllipsoid(t.mid.x, t.mid.y, t.mid.z, t.r + 1.2, t.r + 1.2, t.r + 1.2, MAT.DIRT);
  }
  world.rebuildNavAll();

  // ---------- 任务目标 ----------
  const objectives = [];
  const farRooms = rooms.filter((r) => r !== start).sort((a, b) => dist3(start, b) - dist3(start, a));
  const midRooms = rooms.filter((r) => r !== start);

  if (mission === 'egg') {
    const n = spec.eggs;
    const used = [];
    for (let q = 0; q < n; q++) {
      let room = null;
      for (let t = 0; t < 40; t++) {
        const cand = rng.pick(midRooms);
        if (used.filter((u) => u === cand).length >= 2) continue;
        room = cand;
        break;
      }
      if (!room) room = rng.pick(midRooms);
      used.push(room);
      const s = wallSpot(room, 1.2, 4);
      if (!s) continue;
      const cx = s.x - s.nx * 1.1, cy = s.y - s.ny * 1.1, cz = s.z - s.nz * 1.1;
      const r = 2.5;
      for (let j = Math.floor(cy - r); j <= Math.ceil(cy + r); j++)
        for (let k = Math.floor(cz - r); k <= Math.ceil(cz + r); k++)
          for (let i = Math.floor(cx - r); i <= Math.ceil(cx + r); i++) {
            if (!world.inb(i, j, k)) continue;
            const b = world.idx(i, j, k);
            if (d[b] <= 0 || mat[b] !== MAT.ROCK) continue;
            const dd = Math.hypot(i - cx, j - cy, k - cz);
            if (dd < 1.15) mat[b] = MAT.EGG;
            else if (dd < r * (0.75 + 0.4 * (noise.noise3(i * 0.5, j * 0.5, k * 0.5) * 0.5 + 0.5))) mat[b] = MAT.ORGANIC;
          }
      objectives.push({ type: 'egg', x: cx, y: cy, z: cz, nx: s.nx, ny: s.ny, nz: s.nz, done: false, id: objectives.length });
    }
  } else if (mission === 'elimination') {
    const n = spec.bosses;
    for (let q = 0; q < n; q++) {
      const room = farRooms[q % Math.max(1, farRooms.length)] || rng.pick(midRooms);
      // 扩出竞技场
      world.genCarveEllipsoid(room.x, room.y + 1.5, room.z, 15, 8, 15, room.floor);
      const cx = room.x + rng.range(-2, 2), cz = room.z + rng.range(-2, 2);
      const cy = room.floor + 2.6;
      world.genAddEllipsoid(cx, cy, cz, 2.5, 3.2, 2.5, MAT.COCOON);
      objectives.push({ type: 'cocoon', x: cx, y: cy, z: cz, room, done: false, id: objectives.length, hp: 1 });
    }
  }

  // 副目标：化石（嵌在墙上的小物件）
  const fossils = [];
  const nf = 3 + (opts.length || 2);
  for (let q = 0; q < nf; q++) {
    const room = rng.pick(midRooms);
    const s = wallSpot(room, 0.8, 4);
    if (s) fossils.push({ x: s.x + s.nx * 0.12, y: s.y, z: s.z + s.nz * 0.12, nx: s.nx, ny: s.ny, nz: s.nz, taken: false });
  }

  // ---------- 装饰（发光晶簇 / 菌类等） ----------
  const decos = [];
  const decoRoom = (room, count) => {
    for (let q = 0; q < count; q++) {
      const ang = rng.range(0, Math.PI * 2), rr = Math.sqrt(rng.next()) * 0.92;
      const x = room.x + Math.cos(ang) * room.rx * rr, z = room.z + Math.sin(ang) * room.rz * rr;
      const gy = world.groundBelow(x, room.floor + 3.5, z, 5);
      if (gy === null) continue;
      if (world.sample(x, gy + 0.6, z) > -0.3) continue;
      decos.push({ x, y: gy, z, s: rng.range(0.5, 1.5), rot: rng.range(0, 6.28), kind: rng.chance(0.5) ? 0 : 1, glow: rng.chance(0.5) });
    }
  };
  for (const r of rooms) decoRoom(r, Math.round(4 + r.rx * 0.9));

  // 墙面晶簇
  const wallDecos = [];
  for (const r of rooms) {
    const n = rng.int(1, 3);
    for (let q = 0; q < n; q++) {
      const s = wallSpot(r, 0.5, 4);
      if (s) wallDecos.push({ x: s.x, y: s.y, z: s.z, nx: s.nx, ny: s.ny, nz: s.nz, s: rng.range(0.5, 1.2), kind: rng.chance(0.5) ? 0 : 1, glow: true });
    }
  }

  // 出生点
  const spawn = { x: start.x + 3.6, y: start.floor, z: start.z + 3.6 };
  const gy = world.groundBelow(spawn.x, start.floor + 3, spawn.z, 6);
  if (gy !== null) spawn.y = gy;
  const pod = { x: start.x, y: start.floor, z: start.z };
  const pgy = world.groundBelow(pod.x, start.floor + 3, pod.z, 6);
  if (pgy !== null) pod.y = pgy;

  world.rebuildNavAll();

  return {
    seed,
    rooms,
    start,
    tunnels,
    veins,
    objectives,
    fossils,
    decos,
    wallDecos,
    spawn,
    pod,
    spec,
    startNode,
  };
}
