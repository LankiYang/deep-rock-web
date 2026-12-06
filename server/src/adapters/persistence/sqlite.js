// SQLite 适配器：默认持久化实现，零外部依赖（node:sqlite）。
// 为多实例共享同一份数据做了这些设置：
//   journal_mode=WAL    读写不互斥，多进程可并发读、串行写
//   busy_timeout        写锁竞争时等待而不是立刻 SQLITE_BUSY
//   synchronous=NORMAL  WAL 下的性能/安全平衡点
//   foreign_keys=ON     级联删除由数据库保证

import path from 'node:path';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { ConflictError, DependencyError } from '../../domain/errors.js';
import { migrate, pendingMigrations } from '../db/migrations.js';

export function createSqliteDatabase({ file, logger = null, autoMigrate = true }) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  let db;
  try {
    db = new DatabaseSync(file);
  } catch (err) {
    throw new DependencyError('sqlite', err.message);
  }
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');

  if (autoMigrate) migrate(db, { logger });

  return {
    db,
    file,
    ping() {
      const row = db.prepare('SELECT 1 AS ok').get();
      return row && row.ok === 1;
    },
    version() {
      const row = db.prepare('SELECT id FROM schema_migrations ORDER BY id DESC LIMIT 1').get();
      return row ? row.id : null;
    },
    pending() {
      return pendingMigrations(db);
    },
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const out = fn();
        db.exec('COMMIT');
        return out;
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          /* ignore */
        }
        throw err;
      }
    },
    close() {
      try {
        db.close();
      } catch {
        /* ignore */
      }
    },
    raw: db,
  };
}

export function createSqliteRepositories(sqlite) {
  const db = sqlite.raw;

  const players = {
    async findByHandle(handle) {
      return mapPlayer(db.prepare('SELECT * FROM players WHERE handle = ?').get(handle));
    },
    async findById(id) {
      return mapPlayer(db.prepare('SELECT * FROM players WHERE id = ?').get(id));
    },
    async create(input) {
      try {
        db.prepare(
          `INSERT INTO players (id, handle, password_hash, role, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(input.id, input.handle, input.passwordHash, input.role, input.status, input.createdAt, input.createdAt);
      } catch (err) {
        if (String(err.message).includes('UNIQUE')) {
          throw new ConflictError('该账号已被占用', { handle: input.handle });
        }
        throw err;
      }
      return this.findById(input.id);
    },
    async update(id, patch) {
      const fields = [];
      const values = [];
      if (patch.status) {
        fields.push('status = ?');
        values.push(patch.status);
      }
      if (patch.role) {
        fields.push('role = ?');
        values.push(patch.role);
      }
      if (!fields.length) return this.findById(id);
      fields.push('updated_at = ?');
      values.push(new Date().toISOString(), id);
      db.prepare(`UPDATE players SET ${fields.join(', ')} WHERE id = ?`).run(...values);
      return this.findById(id);
    },
    async count() {
      return db.prepare('SELECT COUNT(*) AS n FROM players').get().n;
    },
  };

  const saves = {
    async get(playerId) {
      const row = db.prepare('SELECT revision, payload, updated_at FROM saves WHERE player_id = ?').get(playerId);
      if (!row) return null;
      return { revision: row.revision, payload: JSON.parse(row.payload), updatedAt: row.updated_at };
    },
    async insert(playerId, payload, now) {
      try {
        db.prepare('INSERT INTO saves (player_id, revision, payload, updated_at) VALUES (?, 1, ?, ?)').run(
          playerId,
          JSON.stringify(payload),
          now
        );
      } catch (err) {
        if (String(err.message).includes('UNIQUE') || String(err.message).includes('PRIMARY')) {
          throw new ConflictError('存档已存在');
        }
        throw err;
      }
      return { revision: 1 };
    },
    async updateIfRevision(playerId, expected, payload, now) {
      const res = db
        .prepare('UPDATE saves SET revision = revision + 1, payload = ?, updated_at = ? WHERE player_id = ? AND revision = ?')
        .run(JSON.stringify(payload), now, playerId, expected);
      if (res.changes === 0) return null;
      return { revision: expected + 1 };
    },
    async remove(playerId) {
      return db.prepare('DELETE FROM saves WHERE player_id = ?').run(playerId).changes > 0;
    },
  };

  const missions = {
    async insertManyIgnoreDup(records) {
      if (!records.length) return 0;
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO missions
         (id, player_id, type, biome, hazard, "length", success, class_id, credits, xp, kills, mined, fossils, duration_sec, played_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      return sqlite.transaction(() => {
        let n = 0;
        for (const r of records) {
          const res = stmt.run(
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
          n += res.changes;
        }
        return n;
      });
    },
    async listByPlayer(playerId, limit) {
      return db
        .prepare('SELECT * FROM missions WHERE player_id = ? ORDER BY played_at DESC LIMIT ?')
        .all(playerId, limit)
        .map(mapMission);
    },
    async topBy(metric, limit) {
      // 白名单映射：metric 来自枚举，SQL 片段不可拼接用户输入
      const COLUMN = {
        credits: 'SUM(m.credits)',
        missions: 'COUNT(*)',
        kills: 'SUM(m.kills)',
        mined: 'SUM(m.mined)',
        hazard: 'MAX(m.hazard)',
      };
      const expr = COLUMN[metric] || COLUMN.credits;
      const rows = db
        .prepare(
          `SELECT m.player_id AS playerId, p.handle AS handle, ${expr} AS value
             FROM missions m JOIN players p ON p.id = m.player_id
            GROUP BY m.player_id, p.handle
            ORDER BY value DESC, p.handle ASC
            LIMIT ?`
        )
        .all(limit);
      return rows.map((r) => ({ playerId: r.playerId, handle: r.handle, value: Number(r.value) || 0 }));
    },
    async total() {
      return db.prepare('SELECT COUNT(*) AS n FROM missions').get().n;
    },
  };

  return { players, saves, missions };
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
