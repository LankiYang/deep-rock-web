// 用例：任务结算上报与个人档案。
// 上报是幂等的（记录自带 id），因此客户端可以安全重试。

import { normalizeMissionRecord, aggregateMissions } from '../domain/mission.js';
import { ValidationError } from '../domain/errors.js';

export const MAX_BATCH = 50;

export class MissionService {
  constructor({ missions, clock, events, logger }) {
    this.missions = missions;
    this.clock = clock;
    this.events = events;
    this.logger = logger;
  }

  /** @param {string} playerId @param {object[]} records */
  async record(playerId, records) {
    if (!Array.isArray(records) || records.length === 0) {
      throw new ValidationError('records 必须是非空数组');
    }
    if (records.length > MAX_BATCH) {
      throw new ValidationError(`单次最多上报 ${MAX_BATCH} 条`, { count: records.length });
    }
    const now = this.clock.nowIso();
    const normalized = records.map((r) => normalizeMissionRecord(r, { playerId, now }));
    const accepted = await this.missions.insertManyIgnoreDup(normalized);
    const duplicates = normalized.length - accepted;

    if (accepted > 0) {
      await this.events.publish('mission.recorded', {
        playerId,
        accepted,
        duplicates,
        at: now,
      });
      this.logger.log('info', 'missions recorded', { playerId, accepted, duplicates });
    }
    return { accepted, duplicates, total: normalized.length };
  }

  async profile(playerId) {
    const rows = await this.missions.listByPlayer(playerId, 500);
    return aggregateMissions(rows);
  }

  async recent(playerId, limit = 20) {
    const rows = await this.missions.listByPlayer(playerId, Math.min(Math.max(limit, 1), 100));
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      biome: r.biome,
      hazard: r.hazard,
      success: !!r.success,
      credits: r.credits,
      xp: r.xp,
      kills: r.kills,
      mined: r.mined,
      durationSec: r.durationSec,
      playedAt: r.playedAt,
    }));
  }
}
