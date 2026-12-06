// 领域错误：携带稳定的机器码与 HTTP 语义，供接口层统一映射。
// 领域层不感知 HTTP，只描述"发生了什么"，映射由 http/error-map.js 负责。

export class DomainError extends Error {
  constructor(code, message, { status = 400, details = null, expose = true } = {}) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.status = status;
    this.details = details;
    this.expose = expose;
  }
}

export class ValidationError extends DomainError {
  constructor(message, details = null) {
    super('validation_failed', message, { status: 422, details });
  }
}

export class AuthError extends DomainError {
  constructor(message = '身份校验失败', code = 'unauthenticated') {
    super(code, message, { status: 401 });
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = '没有权限') {
    super('forbidden', message, { status: 403 });
  }
}

export class NotFoundError extends DomainError {
  constructor(message = '资源不存在', code = 'not_found') {
    super(code, message, { status: 404 });
  }
}

export class ConflictError extends DomainError {
  constructor(message, details = null) {
    super('conflict', message, { status: 409, details });
  }
}

export class RateLimitError extends DomainError {
  constructor(retryAfterSec = 1) {
    super('rate_limited', '请求过于频繁', { status: 429, details: { retryAfterSec } });
    this.retryAfterSec = retryAfterSec;
  }
}

export class PayloadTooLargeError extends DomainError {
  constructor(limit) {
    super('payload_too_large', '请求体超出限制', { status: 413, details: { limit } });
  }
}

export class TimeoutError extends DomainError {
  constructor(ms) {
    super('timeout', '请求处理超时', { status: 504, details: { ms } });
  }
}

export class DependencyError extends DomainError {
  constructor(name, message = '依赖不可用') {
    super('dependency_unavailable', `${name}: ${message}`, { status: 503, details: { name } });
  }
}
