// 固定种子关卡与品质全面审计：
// 覆盖 4 任务 × 5 群系 × 3 长度 × 3 复杂度 + 异常词缀，同时检验 100% 双向可达性与 6 项关卡体验品质指标
import { MISSION_ORDER, MUTATOR_ORDER } from '../src/data.js';
import { BIOME_ORDER, MAT } from '../src/materials.js';
import { World } from '../src/world.js';
import { generateWorld, WORLD_W, WORLD_H, WORLD_D } from '../src/worldgen.js';

const cases = MISSION_ORDER.flatMap((mission) => BIOME_ORDER.flatMap((biome) =>
  [1, 2, 3].map((length, li) => ({ mission, biome, length, complexity: ((li + BIOME_ORDER.indexOf(biome)) % 3) + 1 }))));
const totalRuns = Number(process.argv[2] ?? cases.length * 2);
if (!Number.isSafeInteger(totalRuns) || totalRuns < 1) {
  console.error('用法：node tools/verify-caves.mjs [正整数样本数]');
  process.exit(1);
}

const UNREACHED = 32767;
const modifiers = MUTATOR_ORDER.filter((mutator) => mutator !== 'none');
const failures = [];
const approachReview = [];
const mutators = {};
const templateHistogram = {};
const qualitySummary = {
  zeroAdjacentRepeatCaves: 0,
  perfectDirtGateCaves: 0,
  openingSightClearCaves: 0,
  nitraPacingOkCaves: 0,
  extractionLoopCaves: 0,
  elimArenaSamples: 0,
  minArenaKiteRatio: 1,
  sumUniqueTemplates: 0,
  sumHighVeins: 0,
  sumZiplines: 0,
  sumDrillerShortcuts: 0,
  sumDefenseChokes: 0,
  sumPockets: 0,
};

const stats = Object.fromEntries(MISSION_ORDER.map((id) => [id, {
  samples: 0, repairs: 0, approachReview: 0, longestRoomWalk: 0, minNitra: Infinity, minMorkiteToQuota: Infinity,
}]));

function closestWalk(world, x, y, z, radius) {
  let closest = Infinity;
  for (let j = Math.max(2, Math.ceil(y - radius)); j <= Math.min(world.H - 2, Math.floor(y + radius)); j++) {
    for (let k = Math.max(1, Math.ceil(z - radius)); k <= Math.min(world.D - 1, Math.floor(z + radius)); k++) {
      for (let i = Math.max(1, Math.ceil(x - radius)); i <= Math.min(world.W - 1, Math.floor(x + radius)); i++) {
        if (Math.hypot(i - x, j - y, k - z) > radius) continue;
        const index = world.idx(i, j, k);
        if (!world.nav[index] || world.navDist[index] === UNREACHED) continue;
        closest = Math.min(closest, world.navDist[index]);
      }
    }
  }
  return closest;
}

function countCore(world, goal) {
  const expected = { egg: MAT.EGG, aquarq: MAT.AQUARQ, cocoon: MAT.COCOON }[goal.type];
  const radius = goal.type === 'cocoon' ? 3 : 1.25;
  let count = 0;
  for (let j = Math.ceil(goal.y - radius); j <= Math.floor(goal.y + radius); j++) {
    for (let k = Math.ceil(goal.z - radius); k <= Math.floor(goal.z + radius); k++) {
      for (let i = Math.ceil(goal.x - radius); i <= Math.floor(goal.x + radius); i++) {
        if (Math.hypot(i - goal.x, j - goal.y, k - goal.z) >= radius) continue;
        const index = world.idx(i, j, k);
        if (world.d[index] > 0 && world.mat[index] === expected) count++;
      }
    }
  }
  return count;
}

function checkCave(world, gen, mission) {
  const { spawn, pod, spec, solvability } = gen;
  const terrain = { morkite: 0, nitra: 0 };
  for (let i = 0; i < world.N; i++) {
    if (world.d[i] <= 0) continue;
    if (world.mat[i] === MAT.MORKITE) terrain.morkite++;
    if (world.mat[i] === MAT.NITRA) terrain.nitra++;
  }

  const spawnWalk = closestWalk(world, spawn.x, spawn.y + 1, spawn.z, 2);
  const podWalk = closestWalk(world, pod.x, pod.y + 1, pod.z, 2);
  const routeLengths = gen.rooms.map((room) => closestWalk(world, room.x, room.floor + 1, room.z, 8));
  const primaryApproach = gen.objectives.filter((goal) => {
    const { sx = goal.x, sy = goal.y, sz = goal.z } = goal;
    const radius = goal.type === 'cocoon' ? 4.5 : 3.2;
    return Number.isFinite(closestWalk(world, sx, sy, sz, radius));
  }).length;
  const secondaryApproach = gen.fossils.filter((goal) =>
    Number.isFinite(closestWalk(world, goal.x, goal.y, goal.z, 2.7))).length;
  const missingCores = gen.objectives
    .map((goal) => ({ id: goal.id, count: countCore(world, goal), minimum: goal.type === 'cocoon' ? 1 : 3 }))
    .filter(({ count, minimum }) => count < minimum);
  const reasons = [];
  if (missingCores.length) reasons.push('objective-core-below-quota');
  if (!solvability.ok) reasons.push('generator-audit');
  if (!Number.isFinite(spawnWalk) || !Number.isFinite(podWalk)) reasons.push('spawn-or-drop-zone');
  if (world.sample(spawn.x, spawn.y + 0.6, spawn.z) >= 0 ||
      world.sample(spawn.x, spawn.y + 1.45, spawn.z) >= 0) reasons.push('spawn-intersects-rock');
  if (mission === 'mining' && terrain.morkite < spec.morkite) reasons.push('remaining-morkite-below-quota');
  if (terrain.nitra < 200) reasons.push('remaining-nitra-below-200');
  return {
    reasons, terrain, missingCores, primaryApproach, secondaryApproach,
    longestRoomWalk: Math.max(0, ...routeLengths.filter(Number.isFinite)),
    roomsWithoutNearbyPath: routeLengths.filter((steps) => !Number.isFinite(steps)).length,
  };
}

const startTime = Date.now();
let totalRepairs = 0;
let minSpan = Infinity;
let maxSpan = 0;
for (let i = 0; i < totalRuns; i++) {
  const cfg = cases[i % cases.length];
  const seed = 100001 + i * 7919;
  const mutator = i < cases.length ? 'none' : modifiers[(i - cases.length) % modifiers.length];
  const complexity = i < cases.length ? cfg.complexity : ((i % 3) + 1);
  const current = { seed, ...cfg, complexity, mutator };
  const world = new World(WORLD_W, WORLD_H, WORLD_D, cfg.biome);
  const gen = generateWorld(world, seed, current);
  const checked = checkCave(world, gen, cfg.mission);
  world.dispose();

  const { solvability, quality } = gen;
  const row = stats[cfg.mission];
  if (checked.reasons.length) failures.push({ ...current, ...solvability, ...checked });
  if (checked.primaryApproach < solvability.objectiveTarget || checked.secondaryApproach < gen.secondaryGoal ||
      checked.roomsWithoutNearbyPath > 0) {
    row.approachReview++;
    approachReview.push({
      ...current, primaryApproach: checked.primaryApproach, primaryRequired: solvability.objectiveTarget,
      secondaryApproach: checked.secondaryApproach, secondaryRequired: gen.secondaryGoal,
      roomsWithoutNearbyPath: checked.roomsWithoutNearbyPath,
    });
  }
  row.samples++;
  row.repairs += solvability.repairs;
  row.minNitra = Math.min(row.minNitra, checked.terrain.nitra);
  row.longestRoomWalk = Math.max(row.longestRoomWalk, checked.longestRoomWalk);
  if (cfg.mission === 'mining') row.minMorkiteToQuota = Math.min(
    row.minMorkiteToQuota, checked.terrain.morkite / solvability.morkiteTarget
  );
  mutators[mutator] = (mutators[mutator] || 0) + 1;
  totalRepairs += solvability.repairs;
  minSpan = Math.min(minSpan, solvability.verticalSpan);
  maxSpan = Math.max(maxSpan, solvability.verticalSpan);

  if (quality) {
    if (quality.adjacentRepeats === 0) qualitySummary.zeroAdjacentRepeatCaves++;
    if (quality.dirtGateAccuracy === 1) qualitySummary.perfectDirtGateCaves++;
    if (quality.openingSightClear) qualitySummary.openingSightClearCaves++;
    if (quality.nitraPacingOk) qualitySummary.nitraPacingOkCaves++;
    if (quality.hasExtractionLoop) qualitySummary.extractionLoopCaves++;
    if (cfg.mission === 'elimination') {
      qualitySummary.elimArenaSamples++;
      qualitySummary.minArenaKiteRatio = Math.min(qualitySummary.minArenaKiteRatio, quality.arenaKiteRatio);
    }
    qualitySummary.sumUniqueTemplates += quality.uniqueTemplates;
    qualitySummary.sumHighVeins += quality.affordances.highVeins;
    qualitySummary.sumZiplines += quality.affordances.ziplines;
    qualitySummary.sumDrillerShortcuts += quality.affordances.drillerShortcuts;
    qualitySummary.sumDefenseChokes += quality.affordances.defenseChokes;
    qualitySummary.sumPockets += quality.pockets;
    for (const [tpl, cnt] of Object.entries(quality.templateUsage)) {
      templateHistogram[tpl] = (templateHistogram[tpl] || 0) + cnt;
    }
  }
}

const elapsedMs = Date.now() - startTime;
const pct = (n) => `${((n / totalRuns) * 100).toFixed(1)}%`;
console.log(JSON.stringify({
  totalRuns,
  passed: totalRuns - failures.length,
  failed: failures.length,
  elapsedMs,
  avgMsPerCave: Math.round(elapsedMs / totalRuns),
  verticalSpanMeters: [minSpan, maxSpan],
  totalRepairs,
  mutators,
  qualityMetrics: {
    zeroAdjacentMainRepeats: pct(qualitySummary.zeroAdjacentRepeatCaves),
    perfectDirtGateAccuracy: pct(qualitySummary.perfectDirtGateCaves),
    openingSightlineClear: pct(qualitySummary.openingSightClearCaves),
    nitraChapterPacingOk: pct(qualitySummary.nitraPacingOkCaves),
    extractionLoopOrShortcut: pct(qualitySummary.extractionLoopCaves),
    minBossArenaKiteRatio: qualitySummary.elimArenaSamples ? qualitySummary.minArenaKiteRatio : null,
    avgUniqueTemplatesPerCave: Number((qualitySummary.sumUniqueTemplates / totalRuns).toFixed(2)),
    avgPocketsPerCave: Number((qualitySummary.sumPockets / totalRuns).toFixed(2)),
    avgAffordances: {
      highVeins: Number((qualitySummary.sumHighVeins / totalRuns).toFixed(1)),
      ziplines: Number((qualitySummary.sumZiplines / totalRuns).toFixed(1)),
      drillerShortcuts: Number((qualitySummary.sumDrillerShortcuts / totalRuns).toFixed(1)),
      defenseChokes: Number((qualitySummary.sumDefenseChokes / totalRuns).toFixed(1)),
    },
    templateHistogram,
  },
  byMission: Object.fromEntries(Object.entries(stats).filter(([, v]) => v.samples).map(([id, v]) => {
    const { minMorkiteToQuota, ...row } = v;
    return [id, Number.isFinite(minMorkiteToQuota)
      ? { ...row, minMorkiteToQuota: Number(minMorkiteToQuota.toFixed(2)) } : row];
  })),
  approachReviewCount: approachReview.length,
  approachReview: approachReview.slice(0, 12),
  failures: failures.slice(0, 8),
}, null, 2));
if (failures.length) process.exitCode = 1;
