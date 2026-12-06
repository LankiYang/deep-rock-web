// 存档路由。
// 并发语义：
//   If-Match: <revision>   -> 乐观锁（推荐，客户端应始终携带）
//   无 If-Match            -> 无条件覆盖（首次上传或强制覆盖）
//   ?merge=1               -> 版本冲突时按领域规则合并而不是返回 409
// 冲突响应里带服务端当前存档，客户端可以直接展示"云端进度更靠前"并让玩家选择。

import { readJson, sendJson } from '../respond.js';
import { ValidationError } from '../../domain/errors.js';

export function registerSaveRoutes(router, { limits }) {
  router.get(
    '/v1/save',
    async (ctx) => {
      const save = await ctx.deps.services.save.get(ctx.player.id);
      sendJson(ctx.res, 200, save);
    },
    { auth: true }
  );

  router.put(
    '/v1/save',
    async (ctx) => {
      const body = await readJson(ctx.req, { limit: limits.saveBytes });
      const ifMatch = ctx.req.headers['if-match'];
      let baseRevision = null;
      if (ifMatch != null && ifMatch !== '*') {
        const n = Number(String(ifMatch).replace(/^W\//, '').replace(/"/g, ''));
        if (!Number.isInteger(n) || n < 0) throw new ValidationError('If-Match 必须是存档版本号');
        baseRevision = n;
      }
      const merge = ctx.query.get('merge') === '1' || body.merge === true;

      const result = await ctx.deps.services.save.put(ctx.player.id, {
        payload: body.payload ?? body,
        baseRevision,
        merge,
      });

      ctx.metrics.counter('drg_save_writes_total', { result: result.merged ? 'merged' : 'ok' });
      sendJson(
        ctx.res,
        200,
        { revision: result.revision, merged: result.merged, payload: result.payload },
        { etag: `"${result.revision}"` }
      );
    },
    { auth: true, rateLimit: { key: 'save:put', limit: limits.saveWritesPerMin, windowSec: 60 } }
  );

  router.post(
    '/v1/save/reset',
    async (ctx) => {
      const result = await ctx.deps.services.save.reset(ctx.player.id);
      sendJson(ctx.res, 200, { revision: result.revision, payload: result.payload }, { etag: `"${result.revision}"` });
    },
    { auth: true, rateLimit: { key: 'save:reset', limit: 5, windowSec: 60 } }
  );
}
