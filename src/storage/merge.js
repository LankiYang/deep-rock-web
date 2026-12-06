// 前端合并规则：必须与 server/src/domain/save.js 的 mergeSaves 保持一致。
// 为什么前端也要有：多设备离线各玩各的，联网后冲突要能"取双方较大进度"，
// 而不是简单丢弃一端。服务端是最终权威，这里只是乐观合并。

const CLASS_IDS = ['driller', 'engineer', 'gunner', 'scout'];
const MINERAL_IDS = ['croppa', 'enor', 'jadiz', 'magnite'];

export function mergeSaves(server, client) {
  const a = server || {};
  const b = client || {};
  const out = { ...a };

  out.credits = Math.max(a.credits || 0, b.credits || 0);
  out.minerals = { ...(a.minerals || {}) };
  for (const k of MINERAL_IDS) out.minerals[k] = Math.max(a.minerals?.[k] || 0, b.minerals?.[k] || 0);

  out.classes = { ...(a.classes || {}) };
  for (const id of CLASS_IDS) {
    const ca = a.classes?.[id] || { level: 1, xp: 0 };
    const cb = b.classes?.[id] || { level: 1, xp: 0 };
    out.classes[id] = cb.level > ca.level || (cb.level === ca.level && cb.xp > ca.xp) ? { ...cb } : { ...ca };
  }

  out.upgrades = { ...(a.upgrades || {}) };
  for (const [k, v] of Object.entries(b.upgrades || {})) out.upgrades[k] = Math.max(out.upgrades[k] || 0, v);

  out.stats = { ...(a.stats || {}) };
  for (const [k, v] of Object.entries(b.stats || {})) {
    out.stats[k] = k === 'time' ? Math.max(out.stats.time || 0, v) : Math.max(out.stats[k] || 0, v);
  }
  if ((out.stats.successes || 0) > (out.stats.missions || 0)) out.stats.successes = out.stats.missions || 0;

  out.seen = { ...(a.seen || {}), ...(b.seen || {}) };
  out.tips = { ...(a.tips || {}), ...(b.tips || {}) };
  out.settings = { ...(b.settings || a.settings || {}) };
  out.last = { ...(b.last || a.last || {}) };
  out.version = 1;
  return out;
}
