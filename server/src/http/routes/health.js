// 探针与指标路由。
// 这三个端点不鉴权、不参与业务限流，方便 LB / K8s / Prometheus 直接抓取。

import { sendJson, sendText } from '../respond.js';

export function registerHealthRoutes(router) {
  router.get('/healthz', async (ctx) => {
    sendJson(ctx.res, 200, ctx.deps.health.live());
  });

  router.get('/readyz', async (ctx) => {
    const result = await ctx.deps.health.ready();
    sendJson(ctx.res, result.ok ? 200 : 503, result);
  });

  router.get('/metrics', async (ctx) => {
    sendText(ctx.res, 200, ctx.deps.metrics.render(), 'text/plain; version=0.0.4; charset=utf-8');
  });

  // 运维用：查看已注册路由，确认灰度实例挂载的业务域是否符合预期
  router.get('/v1/_routes', async (ctx) => {
    sendJson(ctx.res, 200, { routes: ctx.deps.router.list() });
  });
}
