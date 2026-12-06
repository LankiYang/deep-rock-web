// 排行榜与客户端配置下发。
// 配置下发让客户端灰度开关（画质默认值、功能开关、最低版本）不必重新发版；
// 缓存头交给 CDN/网关，服务端只保证内容可快速返回。

import { sendJson } from '../respond.js';

export function registerPublicRoutes(router, { config, limits }) {
  router.get(
    '/v1/leaderboard',
    async (ctx) => {
      const metric = ctx.query.get('metric') || 'credits';
      const limit = Number(ctx.query.get('limit') || 20);
      const result = await ctx.deps.services.leaderboard.top(metric, limit);
      sendJson(ctx.res, 200, result, { 'cache-control': 'public, max-age=5' });
    },
    { rateLimit: { key: 'lb:get', limit: limits.publicPerMin, windowSec: 60 } }
  );

  router.get('/v1/config', async (ctx) => {
    sendJson(
      ctx.res,
      200,
      {
        serviceVersion: config.serviceVersion,
        saveSchemaVersion: 1,
        minClientVersion: config.minClientVersion,
        features: config.features,
        limits: {
          saveBytes: limits.saveBytes,
          missionBatch: limits.missionBatch,
          saveWritesPerMin: limits.saveWritesPerMin,
        },
        serverTime: new Date().toISOString(),
      },
      { 'cache-control': 'public, max-age=30' }
    );
  });
}
