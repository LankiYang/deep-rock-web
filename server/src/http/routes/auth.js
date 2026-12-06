// 认证路由：注册 / 登录 / 当前身份。
// 登录与注册都有限流（按 IP），防止撞库与批量注册刷爆 scrypt。

import { readJson, sendJson } from '../respond.js';
import { AuthError } from '../../domain/errors.js';

export function registerAuthRoutes(router, { limits, allowRegistration = true }) {
  if (!allowRegistration) {
    router.post(
      '/v1/auth/register',
      async (ctx) => {
        sendJson(ctx.res, 403, {
          error: { code: 'registration_disabled', message: '当前环境未开放注册', requestId: ctx.requestId },
        });
      },
      { rateLimit: { key: 'auth:register', limit: 2, windowSec: 60 } }
    );
  } else {
    router.post(
      '/v1/auth/register',
      async (ctx) => {
        const body = await readJson(ctx.req);
        const result = await ctx.deps.services.auth.register({ handle: body.handle, password: body.password });
        ctx.metrics.counter('drg_auth_total', { action: 'register', result: 'ok' });
        sendJson(ctx.res, 201, { token: result.token, player: result.player });
      },
      { rateLimit: { key: 'auth:register', limit: limits.registerPerMin, windowSec: 60 } }
    );
  }

  router.post(
    '/v1/auth/login',
    async (ctx) => {
      const body = await readJson(ctx.req);
      try {
        const result = await ctx.deps.services.auth.login({ handle: body.handle, password: body.password });
        ctx.metrics.counter('drg_auth_total', { action: 'login', result: 'ok' });
        sendJson(ctx.res, 200, { token: result.token, player: result.player });
      } catch (err) {
        if (err instanceof AuthError) ctx.metrics.counter('drg_auth_total', { action: 'login', result: 'fail' });
        throw err;
      }
    },
    { rateLimit: { key: 'auth:login', limit: limits.loginPerMin, windowSec: 60 } }
  );

  router.get(
    '/v1/me',
    async (ctx) => {
      const save = await ctx.deps.services.save.get(ctx.player.id);
      sendJson(ctx.res, 200, {
        // 显式挑选字段，避免把内部实体（如 passwordHash）整体序列化出去
        player: ctx.player.toPublic(),
        save: { revision: save.revision, updatedAt: save.updatedAt },
      });
    },
    { auth: true }
  );
}
