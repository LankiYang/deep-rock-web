// HTTP 服务器：把端口、用例与中间件组装成一个可运行的服务。
// 高可用相关的职责集中在这里：
//   无状态请求、请求级超时、限流、统一错误契约、结构化访问日志、指标、优雅关闭。

import http from 'node:http';
import crypto from 'node:crypto';
import { readJson, sendJson, toProblem } from './respond.js';
import { DomainError, RateLimitError, TimeoutError } from '../domain/errors.js';

const ROUTE_LABEL_UNKNOWN = 'unmatched';

export function createHttpServer({ deps, config }) {
  const { router, logger, metrics, services, rateLimiter } = deps;
  const httpCfg = config.http;
  const connections = new Set();
  let closing = false;
  let inflight = 0;

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      // 兜底：handle 内部已捕获所有异常，这里只防御编程错误
      logger.log('error', 'unhandled request error', { err: String(err && err.stack) });
      if (!res.headersSent) sendJson(res, 500, { error: { code: 'internal_error', message: '服务器内部错误' } });
      else res.destroy();
    });
  });

  server.keepAliveTimeout = httpCfg.keepAliveTimeoutMs;
  server.headersTimeout = httpCfg.headersTimeoutMs;
  server.requestTimeout = httpCfg.requestTimeoutMs + 5000;
  server.timeout = 0;

  server.on('connection', (socket) => {
    connections.add(socket);
    socket.on('close', () => connections.delete(socket));
  });

  async function handle(req, res) {
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    const startedAt = process.hrtime.bigint();
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const method = req.method || 'GET';
    const log = logger.child({ requestId });

    inflight += 1;
    metrics.gauge('drg_http_inflight', inflight);

    res.setHeader('x-request-id', requestId);
    res.setHeader('x-content-type-options', 'nosniff');

    const ctx = {
      req,
      res,
      method,
      path: url.pathname,
      query: url.searchParams,
      requestId,
      logger: log,
      metrics,
      deps,
      player: null,
      routeLabel: ROUTE_LABEL_UNKNOWN,
    };

    let status = 200;
    let err = null;

    try {
      if (closing) {
        status = 503;
        sendJson(res, 503, { error: { code: 'shutting_down', message: '实例正在退出，请重试', requestId } }, { connection: 'close' });
        return;
      }

      applyCors(req, res, httpCfg);

      // 预检请求直接返回，不进入业务
      if (method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-max-age': '600' });
        res.end();
        status = 204;
        return;
      }

      const match = router.match(method, url.pathname);
      if (!match) {
        throw new DomainError('not_found', '接口不存在', { status: 404 });
      }
      if (match.methodNotAllowed) {
        throw new DomainError('method_not_allowed', '请求方法不支持', { status: 405 });
      }
      const { route, params } = match;
      ctx.params = params;
      ctx.routeLabel = route.pattern;

      // 请求级超时：防止慢依赖把连接池占满
      const timeoutMs = route.opts.timeoutMs || httpCfg.requestTimeoutMs;

      const work = (async () => {
        // 限流（在鉴权之前，防止暴力破解 token）
        if (route.opts.rateLimit) {
          const who = clientKey(req, httpCfg);
          const key = `${route.opts.rateLimit.key}:${who}`;
          const r = await rateLimiter.take(key, route.opts.rateLimit.limit, route.opts.rateLimit.windowSec);
          res.setHeader('x-ratelimit-limit', String(route.opts.rateLimit.limit));
          res.setHeader('x-ratelimit-remaining', String(r.remaining));
          if (!r.allowed) throw new RateLimitError(r.retryAfterSec);
        }

        // 鉴权
        if (route.opts.auth) {
          const token = bearer(req);
          if (!token) throw new DomainError('missing_token', '缺少 Authorization: Bearer <token>', { status: 401 });
          ctx.player = await services.auth.authenticate(token);
          if (route.opts.role) services.auth.requireRole(ctx.player, route.opts.role);
        }

        await route.handler(ctx);
      })();

      await withTimeout(work, timeoutMs, req);
      status = res.statusCode;
    } catch (caught) {
      err = caught;
      const problem = toProblem(caught, requestId);
      status = problem.status;
      if (!res.headersSent) {
        sendJson(res, problem.status, problem.body, problem.headers);
      } else {
        res.destroy();
      }
      if (problem.status >= 500) {
        log.log('error', 'request failed', {
          method,
          path: url.pathname,
          status,
          code: problem.body.error.code,
          err: String(caught && caught.stack ? caught.stack.split('\n').slice(0, 4).join(' | ') : caught),
        });
      }
    } finally {
      const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
      inflight -= 1;
      metrics.gauge('drg_http_inflight', inflight);
      metrics.counter('drg_http_requests_total', {
        method,
        route: ctx.routeLabel,
        status: String(status),
      });
      metrics.observe('drg_http_request_duration_ms', ms, { method, route: ctx.routeLabel });
      if (!err || status >= 500) {
        log.log('info', 'request', {
          method,
          path: url.pathname,
          route: ctx.routeLabel,
          status,
          ms: Number(ms.toFixed(2)),
          playerId: ctx.player ? ctx.player.id : null,
        });
      }
      // 连接级错误不应该拖垮进程
      res.on('error', () => {});
    }
  }

  function applyCors(req, res, cfg) {
    const origin = req.headers.origin;
    const allowAll = cfg.corsOrigins.includes('*');
    if (origin && (allowAll || cfg.corsOrigins.includes(origin))) {
      res.setHeader('access-control-allow-origin', allowAll ? '*' : origin);
      res.setHeader('vary', 'origin');
      res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type,authorization,if-match,x-request-id');
      res.setHeader('access-control-expose-headers', 'etag,x-request-id,x-ratelimit-remaining,x-ratelimit-limit');
    }
  }

  function clientKey(req, cfg) {
    if (cfg.trustProxy) {
      const xff = req.headers['x-forwarded-for'];
      if (xff) return String(xff).split(',')[0].trim();
    }
    return req.socket.remoteAddress || 'unknown';
  }

  /**
   * 优雅关闭：停止接受新连接 -> 等在途请求结束（超时强行断开）-> 返回。
   * 配合 LB 的 deregister delay 使用，可做到发布时零 5xx。
   */
  async function close({ timeoutMs = httpCfg.shutdownTimeoutMs } = {}) {
    if (closing) return;
    closing = true;
    server.close();
    const deadline = Date.now() + timeoutMs;
    while (inflight > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    for (const socket of connections) socket.destroy();
    connections.clear();
    await new Promise((resolve) => server.close(resolve));
  }

  return {
    server,
    handle,
    close,
    get inflight() {
      return inflight;
    },
    get isClosing() {
      return closing;
    },
  };
}

function bearer(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

function withTimeout(promise, ms, req) {
  if (!ms || ms <= 0) return promise;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
    req.once('aborted', () => {
      clearTimeout(timer);
      reject(new DomainError('client_closed_request', '客户端已断开', { status: 499 }));
    });
  });
}
