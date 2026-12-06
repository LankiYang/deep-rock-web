// Postgres 适配器：与 SQLite 适配器同契约，供生产环境替换使用。
// 刻意不直接 import 'pg'——通过注入 { query, transaction } 保持依赖倒置：
//   生产：createPgRepositories(pool)  // pool.query / pool.connect
//   测试：传入任意实现了 query(sql, params) 的对象
// 这样换驱动（pg / postgres.js / 连接池中间件）不需要改仓储代码。

import { ConflictError } from '../../domain/errors.js';

export function createPgRepositories({ query, transaction }) {
  const q = (sql, params) => query(sql, params);

  const players = {
    async findByHandle(handle) {
      const { rows } = await q('SELECT * FROM players WHERE handle = $1', [handle]);
      return mapPlayer(rows[0]);
    },
    async findById(id) {
      const { rows } = await q('SELECT * FROM players WHERE id = $1', [id]);
      return mapPlayer(rows[0]);
    },
    async create(input) {
      try {
        const { rows } = await q(
          `INSERT INTO players (id, handle, password_hash, role, status, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING *`,
          [input.id, input.handle, input.passwordHash, input.role, input.status, input.createdAt]
        );
        return mapPlayer(rows[0]);
      } catch (err) {
        if (err && err.code === '23505') throw new ConflictError('该账号已被占用', { handle: input.handle });
        throw err;
      }
    },
    async update(id, patch) {
      const { rows } = await q(
        `UPDATE players SET
           status = COALESCE($2, status),
           role   = COALESCE($3, role),
           updated_at = $4
         WHERE id = $1 RETURNING *`,
        [id, patch.status ?? null, patch.role ?? null, new Date().toISOString()]
      );
      return mapPlayer(rows[0]);
    },
    async count() {
      const { rows } = await q('SELECT COUNT(*)::int AS n FROM players');
      return rows[0].n;
    },
  };

  const saves = {
    async get(playerId) {
      const { rows } = await q('SELECT revision, payload, updated_at FROM saves WHERE player_id = $1', [playerId]);
      if (!rows[0]) return null;
      return { revision: rows[0].revision, payload: rows[0].payload, updatedAt: rows[0].updated_at };
    },
    async insert(playerId, payload, now) {
      try {
        await q('INSERT INTO saves (player_id, revision, payload, updated_at) VALUES ($1, 1, $2::jsonb, $3)', [
          playerId,
          JSON.stringify(payload),
          now,
        ]);
      } catch (err) {
        if (err && err.code === '23505') throw new ConflictError('存档已存在');
        throw err;
      }
      return { revision: 1 };
    },
    async updateIfRevision(playerId, expected, payload, now) {
      const { rows } = await q(
        `UPDATE saves SET revision = revision + 1, payload = $3::jsonb, updated_at = $4
          WHERE player_id = $1 AND revision = $2
          RETURNING revision`,
        [playerId, expected, JSON.stringify(payload), now]
      );
      if (!rows[0]) return null;
      return { revision: rows[0].revision };
    },
    async remove(playerId) {
      const { rowCount } = await q('DELETE FROM saves WHERE player_id = $1', [playerId]);
      return rowCount > 0;
    },
  };

  const missions = {
    async insertManyIgnoreDup(records) {
      if (!records.length) return 0;
      // 单语句批量插入 + ON CONFLICT DO NOTHING：一次往返，天然幂等
      const values = [];
      const params = [];
      records.forEach((r, i) => {
        const b = i * 16;
        values.push(
          `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11},$${b + 12},$${b + 13},$${b + 14},$${b + 15},$${b + 16})`
        );
        params.push(
          r.id,
          r.playerId,
          r.type,
          r.biome,
          r.hazard,
          r.length,
          r.success ? 1 : 0,
          r.classId,
          r.credits,
          r.xp,
          r.kills,
          r.mined,
          r.fossils,
          r.durationSec,
          r.playedAt,
          r.createdAt
        );
      });
      const { rowCount } = await q(
        `INSERT INTO missions
         (id, player_id, type, biome, hazard, "length", success, class_id, credits, xp, kills, mined, fossils, duration_sec, played_at, created_at)
         VALUES ${values.join(',')}
         ON CONFLICT (id) DO NOTHING`,
        params
      );
      return rowCount;
    },
    async listByPlayer(playerId, limit) {
      const { rows } = await q('SELECT * FROM missions WHERE player_id = $1 ORDER BY played_at DESC LIMIT $2', [
        playerId,
        limit,
      ]);
      return rows.map(mapMission);
    },
    async topBy(metric, limit) {
      const COLUMN = {
        credits: 'SUM(m.credits)',
        missions: 'COUNT(*)',
        kills: 'SUM(m.kills)',
        mined: 'SUM(m.mined)',
        hazard: 'MAX(m.hazard)',
      };
      const expr = COLUMN[metric] || COLUMN.credits;
      const { rows } = await q(
        `SELECT m.player_id AS "playerId", p.handle AS handle, ${expr} AS value
           FROM missions m JOIN players p ON p.id = m.player_id
          GROUP BY m.player_id, p.handle
          ORDER BY value DESC, p.handle ASC
          LIMIT $1`,
        [limit]
      );
      return rows.map((r) => ({ playerId: r.playerId, handle: r.handle, value: Number(r.value) || 0 }));
    },
    async total() {
      const { rows } = await q('SELECT COUNT(*)::int AS n FROM missions');
      return rows[0].n;
    },
  };

  return { players, saves, missions, transaction };
}

function mapPlayer(row) {
  if (!row) return null;
  return {
    id: row.id,
    handle: row.handle,
    passwordHash: row.password_hash,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMission(row) {
  return {
    id: row.id,
    playerId: row.player_id,
    type: row.type,
    biome: row.biome,
    hazard: row.hazard,
    length: row.length,
    success: !!row.success,
    classId: row.class_id,
    credits: row.credits,
    xp: row.xp,
    kills: row.kills,
    mined: row.mined,
    fossils: row.fossils,
    durationSec: row.duration_sec,
    playedAt: row.played_at,
    createdAt: row.created_at,
  };
}
