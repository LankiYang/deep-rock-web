// 存档存储端口（前端侧）。
// 游戏只依赖 SaveStore 契约，不关心是 localStorage、云端还是内存：
//   load()  -> save 对象（同步读，保证首帧就能用）
//   write(save) -> void（本地先落地，云端异步跟上）
//   reset() -> save
//   subscribe(fn) -> 取消订阅
// 云同步是"附加能力"：由 CloudSync 包装一个 SaveStore，而不是替换它。

const KEY = 'drg-web-save-v1';

export function defaultSave() {
  const cls = {};
  for (const id of ['driller', 'engineer', 'gunner', 'scout']) cls[id] = { level: 1, xp: 0 };
  return {
    version: 1,
    credits: 0,
    minerals: { croppa: 0, enor: 0, jadiz: 0, magnite: 0 },
    classes: cls,
    upgrades: {},
    stats: { missions: 0, successes: 0, kills: 0, time: 0, mined: 0, bestHazard: 0 },
    seen: {},
    tips: {},
    settings: { sens: 1.0, vol: 0.7, music: 0.5, fov: 80, quality: 'med', invertY: false, shake: 1, touch: 'auto' },
    last: { cls: 'driller', mission: 'mining', biome: 'crystal', length: 2, hazard: 2 },
  };
}

/** 合并：补齐缺省字段，保证旧存档也能直接进游戏 */
export function mergeDefaults(s) {
  const def = defaultSave();
  if (!s || typeof s !== 'object' || s.version !== 1) return def;
  const out = { ...def, ...s };
  out.minerals = { ...def.minerals, ...(s.minerals || {}) };
  out.stats = { ...def.stats, ...(s.stats || {}) };
  out.settings = { ...def.settings, ...(s.settings || {}) };
  out.last = { ...def.last, ...(s.last || {}) };
  out.classes = { ...def.classes, ...(s.classes || {}) };
  out.upgrades = { ...(s.upgrades || {}) };
  out.seen = { ...(s.seen || {}) };
  out.tips = { ...(s.tips || {}) };
  return out;
}

/** 本地存储端口：默认实现，行为与旧版 save.js 完全一致 */
export function createLocalStore({ storage = safeStorage(), key = KEY, onError = null } = {}) {
  const listeners = new Set();
  let last = null;

  const notify = () => {
    for (const fn of listeners) {
      try {
        fn(last);
      } catch (err) {
        if (onError) onError(err);
      }
    }
  };

  return {
    kind: 'local',
    load() {
      try {
        const raw = storage.getItem(key);
        last = raw ? mergeDefaults(JSON.parse(raw)) : defaultSave();
      } catch {
        last = defaultSave();
      }
      return last;
    },
    write(save) {
      last = save;
      try {
        storage.setItem(key, JSON.stringify(save));
      } catch {
        /* 隐私模式/配额满：内存里仍然有效 */
      }
      notify();
    },
    reset() {
      try {
        storage.removeItem(key);
      } catch {
        /* ignore */
      }
      last = defaultSave();
      notify();
      return last;
    },
    get current() {
      return last;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** 内存实现：测试与"浏览器禁用存储"时使用 */
export function createMemoryStore({ onError = null } = {}) {
  const map = new Map();
  return createLocalStore({
    storage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    },
    onError,
  });
}

function safeStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
}

export { KEY as SAVE_KEY };
