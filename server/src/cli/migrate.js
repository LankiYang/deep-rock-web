// 迁移 CLI：生产发布时把迁移从"启动自动执行"改为"发布流水线单独执行"，
// 避免多实例同时启动时争抢 DDL 锁。
//   node src/cli/migrate.js           执行全部待执行迁移
//   node src/cli/migrate.js --status  只查看状态，不改库
//   node src/cli/migrate.js --dry-run 打印将执行哪些迁移

import { loadConfig } from '../bootstrap/config.js';
import { createLogger } from '../adapters/system/index.js';
import { createSqliteDatabase } from '../adapters/persistence/sqlite.js';
import { pendingMigrations } from '../adapters/db/migrations.js';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const statusOnly = args.has('--status');

const config = loadConfig(process.env);
const logger = createLogger({ level: config.logLevel, base: { service: 'migrate' } });

if (config.db.driver !== 'sqlite') {
  logger.log('error', '此 CLI 仅支持 sqlite；postgres 请使用你们的迁移工具（如 node-pg-migrate）');
  process.exit(2);
}

const db = createSqliteDatabase({ file: config.db.file, logger, autoMigrate: false });
const pending = pendingMigrations(db.raw);

logger.log('info', 'migration status', { file: config.db.file, current: db.version(), pending });

if (statusOnly || dryRun) {
  process.exit(0);
}

if (!pending.length) {
  logger.log('info', 'nothing to migrate');
  process.exit(0);
}

const { applied, current } = (await import('../adapters/db/migrations.js')).migrate(db.raw, { logger });
logger.log('info', 'migration done', { applied, current });
db.close();
