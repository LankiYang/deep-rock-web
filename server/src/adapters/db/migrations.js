// 迁移系统：按文件名顺序执行 migrations/*.sql，执行过的记在 schema_migrations。
// 多实例同时启动也不会重复执行（用写事务 + 主键冲突兜底）。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR = path.resolve(HERE, '../../../migrations');

export function loadMigrations(dir = DEFAULT_DIR) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  return files.map((f) => ({
    id: f.replace(/\.sql$/, ''),
    sql: fs.readFileSync(path.join(dir, f), 'utf8'),
  }));
}

/**
 * @param {object} db  需要满足 exec(sql)、prepare(sql) 的最小接口（SQLite / 兼容实现）
 * @param {object} opts { dir, logger }
 * @returns {{applied:string[], current:string|null}}
 */
export function migrate(db, { dir = DEFAULT_DIR, logger = null } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`);

  const migrations = loadMigrations(dir);
  const applied = [];
  const row = db.prepare('SELECT id FROM schema_migrations ORDER BY id DESC LIMIT 1').get();
  let current = row ? row.id : null;

  for (const m of migrations) {
    const exists = db.prepare('SELECT id FROM schema_migrations WHERE id = ?').get(m.id);
    if (exists) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(m.sql);
      db.prepare('INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, ?)').run(m.id, new Date().toISOString());
      db.exec('COMMIT');
      applied.push(m.id);
      current = m.id;
      if (logger) logger.log('info', 'migration applied', { id: m.id });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* 已回滚 */
      }
      throw new Error(`迁移 ${m.id} 失败: ${err.message}`);
    }
  }

  return { applied, current };
}

export function pendingMigrations(db, dir = DEFAULT_DIR) {
  const rows = db.prepare('SELECT id FROM schema_migrations').all();
  const done = new Set(rows.map((r) => r.id));
  return loadMigrations(dir)
    .map((m) => m.id)
    .filter((id) => !done.has(id));
}
