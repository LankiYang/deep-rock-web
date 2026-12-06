// 用例：存档读写。
// 并发策略：乐观锁（CAS）。客户端带 baseRevision，服务端条件更新；
// 冲突时可选"合并"而不是直接报错，减少多设备场景的丢档概率。

import { normalizeSave, mergeSaves, defaultSave } from '../domain/save.js';
import { ConflictError, NotFoundError, ValidationError } from '../domain/errors.js';

export const MAX_SAVE_BYTES = 256 * 1024;

export class SaveService {
  constructor({ saves, clock, events, logger }) {
    this.saves = saves;
    this.clock = clock;
    this.events = events;
    this.logger = logger;
  }

  async get(playerId) {
    const row = await this.saves.get(playerId);
    if (!row) throw new NotFoundError('存档不存在', 'save_not_found');
    return { revision: row.revision, payload: row.payload, updatedAt: row.updatedAt };
  }

  /**
   * 写入存档。
   * @param {string} playerId
   * @param {object} input { payload, baseRevision?:number|null, merge?:boolean }
   *   baseRevision = null 表示"无条件覆盖"（首次上传/重置后重传）
   *   baseRevision = 数字 表示"基于这个版本改的"，不匹配则冲突
   *   merge = true 时冲突不报错，按领域规则合并后重试一次
   */
  async put(playerId, { payload, baseRevision = null, merge = false }) {
    const raw = JSON.stringify(payload ?? {});
    if (Buffer.byteLength(raw, 'utf8') > MAX_SAVE_BYTES) {
      throw new ValidationError('存档体积超出限制', { limitBytes: MAX_SAVE_BYTES });
    }
    let normalized = normalizeSave(payload);
    const now = this.clock.nowIso();

    const current = await this.saves.get(playerId);
    if (!current && baseRevision != null) {
      throw new NotFoundError('存档不存在', 'save_not_found');
    }

    // 无条件写：直接覆盖（或建档）
    if (baseRevision == null) {
      const revision = current
        ? await this.tryUpdate(playerId, current.revision, normalized, now)
        : await this.insert(playerId, normalized, now);
      await this.publishUpdated(playerId, revision, current?.revision ?? 0);
      return { revision, payload: normalized, merged: false };
    }

    if (current.revision === baseRevision) {
      const revision = await this.tryUpdate(playerId, baseRevision, normalized, now);
      await this.publishUpdated(playerId, revision, baseRevision);
      return { revision, payload: normalized, merged: false };
    }

    // 版本已前进：合并或冲突
    if (!merge) {
      throw new ConflictError('存档已被其他设备更新', {
        expectedRevision: baseRevision,
        currentRevision: current.revision,
        current: current.payload,
      });
    }

    normalized = mergeSaves(current.payload, normalized);
    const revision = await this.tryUpdate(playerId, current.revision, normalized, now);
    this.logger.log('info', 'save merged', { playerId, from: baseRevision, base: current.revision, to: revision });
    await this.publishUpdated(playerId, revision, current.revision);
    return { revision, payload: normalized, merged: true };
  }

  async reset(playerId) {
    const payload = defaultSave();
    const current = await this.saves.get(playerId);
    const now = this.clock.nowIso();
    if (!current) {
      const revision = await this.insert(playerId, payload, now);
      return { revision, payload };
    }
    const revision = await this.tryUpdate(playerId, current.revision, payload, now);
    await this.events.publish('save.reset', { playerId, revision, at: now });
    return { revision, payload };
  }

  async insert(playerId, payload, now) {
    const res = await this.saves.insert(playerId, payload, now);
    return res.revision;
  }

  async tryUpdate(playerId, expected, payload, now) {
    const res = await this.saves.updateIfRevision(playerId, expected, payload, now);
    if (!res) {
      // 极小概率的并发窗口：重读一次给出准确冲突信息
      const fresh = await this.saves.get(playerId);
      throw new ConflictError('存档已被其他设备更新', {
        expectedRevision: expected,
        currentRevision: fresh?.revision ?? null,
        current: fresh?.payload ?? null,
      });
    }
    return res.revision;
  }

  async publishUpdated(playerId, revision, previous) {
    await this.events.publish('save.updated', {
      playerId,
      revision,
      previousRevision: previous,
      at: this.clock.nowIso(),
    });
  }
}
