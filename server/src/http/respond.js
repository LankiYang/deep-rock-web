// HTTP 基础工具：读请求体、写响应、错误映射。
// 所有对外的错误结构统一为：
//   { error: { code, message, details, requestId } }
// 客户端只需判断 code；message 面向人，details 面向调试。

import { DomainError, PayloadTooLargeError, ValidationError } from '../domain/errors.js';

export const JSON_LIMIT_BYTES = 256 * 1024;

export function readBody(req, { limit = JSON_LIMIT_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > limit) {
      reject(new PayloadTooLargeError(limit));
      req.resume();
      return;
    }
    let size = 0;
    const chunks = [];
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      req.removeListener('data', onData);
      reject(err);
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > limit) {
        fail(new PayloadTooLargeError(limit));
        return;
      }
      chunks.push(chunk);
    };
    req.on('data', onData);
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => fail(err));
    req.on('aborted', () => fail(new ValidationError('请求被中断')));
  });
}

export async function readJson(req, opts = {}) {
  const buf = await readBody(req, opts);
  if (!buf.length) return {};
  const text = buf.toString('utf8');
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ValidationError('请求体必须是 JSON 对象');
    }
    return parsed;
  } catch (err) {
    if (err instanceof DomainError) throw err;
    throw new ValidationError('请求体不是合法 JSON');
  }
}

export function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

export function sendText(res, status, text, contentType = 'text/plain; charset=utf-8', extraHeaders = {}) {
  const buf = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'content-type': contentType,
    'content-length': buf.length,
    ...extraHeaders,
  });
  res.end(buf);
}

export function sendEmpty(res, status, extraHeaders = {}) {
  res.writeHead(status, extraHeaders);
  res.end();
}

/** 领域错误 -> HTTP 状态与响应体；未暴露的内部错误一律降级为 500。 */
export function toProblem(err, requestId) {
  if (err instanceof DomainError) {
    const body = {
      error: {
        code: err.code,
        message: err.expose ? err.message : '请求无法处理',
        details: err.details,
        requestId,
      },
    };
    const headers = {};
    if (err.status === 429) headers['retry-after'] = String(err.retryAfterSec ?? 1);
    return { status: err.status, body, headers };
  }
  return {
    status: 500,
    body: { error: { code: 'internal_error', message: '服务器内部错误', requestId } },
    headers: {},
  };
}
