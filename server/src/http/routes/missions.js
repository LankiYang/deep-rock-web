// 任务记录与个人档案路由。
// 上报接口幂等（记录 id 去重），客户端断网重连后可以放心重发整批。

import { readJson, sendJson } from '../respond.js';

export function registerMissionRoutes(router, { limits }) {
  router.post(
    '/v1/missions',
    async (ctx) => {
      const body = await readJson(ctx.req);
      const records = body.records ?? (Array.isArray(body) ? body : null);
      const result = await ctx.deps.services.mission.record(ctx.player.id, records);
      ctx.metrics.counter('drg_mission_records_total', { result: 'ok' }, result.accepted);
      sendJson(ctx.res, 202, result);
    },
    { auth: true, rateLimit: { key: 'missions:post', limit: limits.missionPostsPerMin, windowSec: 60 } }
  );

  router.get(
    '/v1/missions',
    async (ctx) => {
      const limit = Number(ctx.query.get('limit') || 20);
      const items = await ctx.deps.services.mission.recent(ctx.player.id, limit);
      sendJson(ctx.res, 200, { items });
    },
    { auth: true }
  );

  router.get(
    '/v1/profile',
    async (ctx) => {
      const [stats, save] = await Promise.all([
        ctx.deps.services.mission.profile(ctx.player.id),
        ctx.deps.services.save.get(ctx.player.id),
      ]);
      sendJson(ctx.res, 200, {
        player: { id: ctx.player.id, handle: ctx.player.handle },
        stats,
        save: { revision: save.revision, updatedAt: save.updatedAt, summary: summarize(save.payload) },
      });
    },
    { auth: true }
  );
}

function summarize(save) {
  return {
    credits: save.credits,
    minerals: save.minerals,
    stats: save.stats,
  };
}
