// 存档领域模型：版本、默认值、合并与校验。
// 这里是唯一"知道存档长什么样"的地方；接口层只做传输，存储层只负责存取。
// 前端 src/save.js 的默认值必须与此保持一致（见 server/test/fixtures/save-shape.json）。

import { ValidationError } from './errors.js';

export const SAVE_SCHEMA_VERSION = 1;
export const CLASS_IDS = Object.freeze(['driller', 'engineer', 'gunner', 'scout']);
export const MINERAL_IDS = Object.freeze(['croppa', 'enor', 'jadiz', 'magnite']);

const clampNum = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export function defaultSave() {
  const classes = {};
  for (const id of CLASS_IDS) classes[id] = { level: 1, xp: 0 };
  return {
    version: SAVE_SCHEMA_VERSION,
    credits: 0,
    minerals: Object.fromEntries(MINERAL_IDS.map((k) => [k, 0])),
    classes,
    upgrades: {},
    stats: { missions: 0, successes: 0, kills: 0, time: 0, mined: 0, bestHazard: 0 },
    seen: {},
    tips: {},
    settings: { sens: 1.0, vol: 0.7, music: 0.5, fov: 80, quality: 'med', invertY: false, shake: 1 },
    last: { cls: 'driller', mission: 'mining', biome: 'crystal', length: 2, hazard: 2 },
  };
}

/**
 * 规范化：补齐缺省字段、裁剪非法数值、丢弃未知键。
 * 目的：客户端版本落后/超前都不会污染服务端数据，也不会让读取方崩掉。
 */
export function normalizeSave(input) {
  const def = defaultSave();
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('存档必须是对象');
  }
  if (input.version != null && input.version !== SAVE_SCHEMA_VERSION) {
    throw new ValidationError(`不支持的存档版本 ${input.version}`, { supported: SAVE_SCHEMA_VERSION });
  }
  const out = { ...def };

  out.credits = Math.round(clampNum(input.credits, 0, 1e12, 0));

  if (input.minerals && typeof input.minerals === 'object') {
    for (const k of MINERAL_IDS) out.minerals[k] = Math.round(clampNum(input.minerals[k], 0, 1e9, 0));
  }

  if (input.classes && typeof input.classes === 'object') {
    for (const id of CLASS_IDS) {
      const c = input.classes[id];
      if (!c || typeof c !== 'object') continue;
      out.classes[id] = {
        level: Math.round(clampNum(c.level, 1, 999, 1)),
        xp: Math.round(clampNum(c.xp, 0, 1e9, 0)),
      };
    }
  }

  if (input.upgrades && typeof input.upgrades === 'object') {
    for (const [k, v] of Object.entries(input.upgrades)) {
      if (!/^[a-z0-9_]{1,32}$/.test(k)) continue;
      const n = Math.round(clampNum(v, 0, 99, 0));
      if (n > 0) out.upgrades[k] = n;
    }
  }

  if (input.stats && typeof input.stats === 'object') {
    out.stats = {
      missions: Math.round(clampNum(input.stats.missions, 0, 1e9, 0)),
      successes: Math.round(clampNum(input.stats.successes, 0, 1e9, 0)),
      kills: Math.round(clampNum(input.stats.kills, 0, 1e9, 0)),
      time: clampNum(input.stats.time, 0, 1e9, 0),
      mined: Math.round(clampNum(input.stats.mined, 0, 1e9, 0)),
      bestHazard: Math.round(clampNum(input.stats.bestHazard, 0, 5, 0)),
    };
    // 成功数不可能超过总任务数
    if (out.stats.successes > out.stats.missions) out.stats.successes = out.stats.missions;
  }

  for (const key of ['seen', 'tips']) {
    if (input[key] && typeof input[key] === 'object') {
      for (const [k, v] of Object.entries(input[key])) {
        if (!/^[a-z0-9_-]{1,40}$/i.test(k)) continue;
        out[key][k] = !!v;
      }
    }
  }

  if (input.settings && typeof input.settings === 'object') {
    const s = input.settings;
    out.settings = {
      sens: clampNum(s.sens, 0.2, 3, def.settings.sens),
      vol: clampNum(s.vol, 0, 1, def.settings.vol),
      music: clampNum(s.music, 0, 1, def.settings.music),
      fov: Math.round(clampNum(s.fov, 60, 110, def.settings.fov)),
      quality: ['low', 'med', 'high'].includes(s.quality) ? s.quality : def.settings.quality,
      invertY: !!s.invertY,
      shake: clampNum(s.shake, 0, 2, def.settings.shake),
    };
  }

  if (input.last && typeof input.last === 'object') {
    const l = input.last;
    out.last = {
      cls: CLASS_IDS.includes(l.cls) ? l.cls : def.last.cls,
      mission: ['mining', 'egg', 'elimination', 'aquarq'].includes(l.mission) ? l.mission : def.last.mission,
      biome: ['crystal', 'fungus', 'magma', 'salt', 'glacial'].includes(l.biome) ? l.biome : def.last.biome,
      length: Math.round(clampNum(l.length, 1, 3, def.last.length)),
      hazard: Math.round(clampNum(l.hazard, 1, 5, def.last.hazard)),
    };
  }

  return out;
}

/**
 * 冲突合并：以服务端为基线，按"进度只增不减"的单调规则合并客户端结果。
 * 用于两端都离线改过存档的场景（客户端推送时带上 baseRevision，服务端发现已前进）。
 * 规则：金币/矿物/统计取较大值、职业经验取较大值、升级取较大等级、设置以客户端为准。
 */
export function mergeSaves(serverSave, clientSave) {
  const a = normalizeSave(serverSave);
  const b = normalizeSave(clientSave);
  const out = { ...a };

  out.credits = Math.max(a.credits, b.credits);
  for (const k of MINERAL_IDS) out.minerals[k] = Math.max(a.minerals[k], b.minerals[k]);

  for (const id of CLASS_IDS) {
    const ca = a.classes[id];
    const cb = b.classes[id];
    out.classes[id] = cb.level > ca.level || (cb.level === ca.level && cb.xp > ca.xp) ? { ...cb } : { ...ca };
  }

  for (const [k, v] of Object.entries(b.upgrades)) out.upgrades[k] = Math.max(out.upgrades[k] || 0, v);

  for (const k of Object.keys(out.stats)) {
    out.stats[k] = k === 'time' ? Math.max(a.stats.time, b.stats.time) : Math.max(a.stats[k], b.stats[k]);
  }
  if (out.stats.successes > out.stats.missions) out.stats.successes = out.stats.missions;

  out.seen = { ...a.seen, ...b.seen };
  out.tips = { ...a.tips, ...b.tips };
  out.settings = { ...b.settings };
  out.last = { ...b.last };
  return out;
}

/** 存档摘要：列表页/排行榜不需要传完整存档。 */
export function summarizeSave(save) {
  const s = normalizeSave(save);
  let level = 0;
  for (const id of CLASS_IDS) level += s.classes[id].level;
  return {
    credits: s.credits,
    minerals: s.minerals,
    totalLevel: level,
    missions: s.stats.missions,
    successes: s.stats.successes,
    bestHazard: s.stats.bestHazard,
  };
}
