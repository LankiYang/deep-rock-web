// 内存仓储：单元测试、本地演示、以及"无持久化"的临时部署。
// 与 SQLite 适配器实现同一批端口，因此可以整体替换而不改应用层。

import { ConflictError, NotFoundError } from '../../domain/errors.js';

export function createMemoryRepositories() {
  const players = new Map(); // id -> record
  const byHandle = new Map(); // handle -> id
  const saves = new Map(); // playerId -> {revision, payload, updatedAt}
  const missions = []; // 记录数组

  const playersRepo = {
    async findByHandle(handle) {
      const id = byHandle.get(handle);
      return id ? clonePlayer(players.get(id)) : null;
    },
    async findById(id) {
      const p = players.get(id);
      return p ? clonePlayer(p) : null;
    },
    async create(input) {
      if (byHandle.has(input.handle)) throw new ConflictError('该账号已被占用', { handle: input.handle });
      const record = { ...input, updatedAt: input.createdAt };
      players.set(record.id, record);
      byHandle.set(record.handle, record.id);
      return clonePlayer(record);
    },
    async update(id, patch) {
      const p = players.get(id);
      if (!p) throw new NotFoundError('账号不存在');
      Object.assign(p, patch);
      return clonePlayer(p);
    },
    async count() {
      return players.size;
    },
  };

  const savesRepo = {
    async get(playerId) {
      const s = saves.get(playerId);
      return s ? { revision: s.revision, payload: structuredClone(s.payload), updatedAt: s.updatedAt } : null;
    },
    async insert(playerId, payload, now) {
      if (saves.has(playerId)) throw new ConflictError('存档已存在');
      saves.set(playerId, { revision: 1, payload: structuredClone(payload), updatedAt: now });
      return { revision: 1 };
    },
    async updateIfRevision(playerId, expected, payload, now) {
      const s = saves.get(playerId);
      if (!s || s.revision !== expected) return null;
      s.revision += 1;
      s.payload = structuredClone(payload);
      s.updatedAt = now;
      return { revision: s.revision };
    },
    async remove(playerId) {
      return saves.delete(playerId);
    },
  };

  const missionsRepo = {
    async insertManyIgnoreDup(records) {
      const seen = new Set(missions.map((m) => m.id));
      let n = 0;
      for (const r of records) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        missions.push(structuredClone(r));
        n++;
      }
      return n;
    },
    async listByPlayer(playerId, limit) {
      return missions.filter((m) => m.playerId === playerId).slice(-limit).reverse().map((m) => ({ ...m }));
    },
    async topBy(metric, limit) {
      const agg = new Map();
      for (const m of missions) {
        const a = agg.get(m.playerId) || { playerId: m.playerId, missions: 0, kills: 0, mined: 0, credits: 0, hazard: 0 };
        a.missions++;
        a.kills += m.kills;
        a.mined += m.mined;
        a.credits += m.credits;
        a.hazard = Math.max(a.hazard, m.hazard);
        agg.set(m.playerId, a);
      }
      const rows = [...agg.values()].map((a) => ({
        playerId: a.playerId,
        handle: players.get(a.playerId)?.handle ?? 'unknown',
        value: a[metric] ?? 0,
      }));
      rows.sort((x, y) => y.value - x.value);
      return rows.slice(0, limit);
    },
    async total() {
      return missions.length;
    },
  };

  return { players: playersRepo, saves: savesRepo, missions: missionsRepo };
}

function clonePlayer(p) {
  return { ...p };
}
