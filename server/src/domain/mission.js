// 任务记录领域模型：结算上报的字段约束与派生统计。
// 任务记录既是审计日志，也是排行榜的数据源，因此要幂等（客户端生成 recordId）。

import { ValidationError } from './errors.js';

export const MISSION_TYPES = Object.freeze(['mining', 'egg', 'elimination', 'aquarq']);
export const BIOMES = Object.freeze(['crystal', 'fungus', 'magma', 'salt', 'glacial']);
export const RECORD_ID_RE = /^[a-z0-9-]{8,64}$/i;

const int = (v, min, max, fallback = 0) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export function normalizeMissionRecord(raw, { playerId, now }) {
  if (!raw || typeof raw !== 'object') throw new ValidationError('任务记录必须是对象');
  const id = String(raw.id ?? '').trim();
  if (!RECORD_ID_RE.test(id)) throw new ValidationError('任务记录缺少合法的 id（8-64 位字母数字或短横线）', { id: raw.id ?? null });
  if (!MISSION_TYPES.includes(raw.type)) throw new ValidationError(`未知任务类型 ${raw.type}`);
  if (!BIOMES.includes(raw.biome)) throw new ValidationError(`未知群系 ${raw.biome}`, { biome: raw.biome ?? null });

  return {
    id,
    playerId,
    type: raw.type,
    biome: raw.biome,
    hazard: int(raw.hazard, 1, 5, 1),
    length: int(raw.length, 1, 3, 1),
    success: raw.success !== false,
    classId: ['driller', 'engineer', 'gunner', 'scout'].includes(raw.classId) ? raw.classId : null,
    credits: int(raw.credits, 0, 1e9),
    xp: int(raw.xp, 0, 1e9),
    kills: int(raw.kills, 0, 1e9),
    mined: int(raw.mined, 0, 1e9),
    fossils: int(raw.fossils, 0, 99),
    durationSec: int(raw.durationSec, 0, 86400),
    playedAt: Number.isFinite(Date.parse(raw.playedAt)) ? new Date(raw.playedAt).toISOString() : now,
    createdAt: now,
  };
}

/** 汇总某个玩家的任务统计（排行榜与个人档案共用）。 */
export function aggregateMissions(rows) {
  const out = { missions: 0, successes: 0, kills: 0, mined: 0, credits: 0, playtimeSec: 0 };
  for (const r of rows) {
    out.missions++;
    if (r.success) out.successes++;
    out.kills += r.kills;
    out.mined += r.mined;
    out.credits += r.credits;
    out.playtimeSec += r.durationSec;
  }
  out.successRate = out.missions ? out.successes / out.missions : 0;
  return out;
}
