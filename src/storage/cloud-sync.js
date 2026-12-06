// 云同步：把本地存档端口接到后端，做到"离线优先 + 后台同步 + 冲突合并"。
//
// 设计要点：
//  - 本地永远先写成功（游戏不会因为网络问题卡住）
//  - 推送去抖 + 指数退避重试，失败不阻塞游戏
//  - 409 冲突时用 merge 规则合并后重试一次，仍失败则上报 conflict 事件
//  - 页面隐藏/卸载时 flush（fetch keepalive），尽量不丢最后一次进度

import { mergeSaves } from './merge.js';

const TOKEN_KEY = 'drg-web-token';
const API_KEY = 'drg-web-api';
const REV_KEY = 'drg-web-revision';

export function createCloudSync({
  baseUrl = '',
  storage = defaultStorage(),
  fetchImpl = globalThis.fetch?.bind(globalThis),
  now = () => Date.now(),
  debounceMs = 900,
  maxBackoffMs = 30000,
  onStatus = () => {},
  logger = null,
} = {}) {
  let api = baseUrl || storage.get(API_KEY) || '';
  let token = storage.get(TOKEN_KEY) || '';
  let revision = Number(storage.get(REV_KEY) || 0) || 0;
  let dirty = null; // 待推送的存档
  let timer = null;
  let backoff = 1000;
  let inflight = false;
  let destroyed = false;
  let state = 'idle';
  let lastError = null;

  function setState(next, extra = {}) {
    state = next;
    onStatus({ state, revision, error: lastError, ...extra });
  }

  function setApi(url) {
    api = String(url || '').replace(/\/+$/, '');
    storage.set(API_KEY, api);
    return api;
  }

  function setToken(t) {
    token = t || '';
    if (token) storage.set(TOKEN_KEY, token);
    else storage.remove(TOKEN_KEY);
  }

  function setRevision(r) {
    revision = Number(r) || 0;
    storage.set(REV_KEY, String(revision));
  }

  function headers(extra = {}) {
    const h = { 'content-type': 'application/json', ...extra };
    if (token) h.authorization = `Bearer ${token}`;
    return h;
  }

  async function call(method, path, { body, extraHeaders, keepalive = false } = {}) {
    if (!fetchImpl) throw new Error('当前环境没有 fetch');
    const res = await fetchImpl(api + path, {
      method,
      headers: headers(extraHeaders),
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, body: json, headers: res.headers };
  }

  async function auth(path, handle, password) {
    const res = await call('POST', path, { body: { handle, password } });
    if (res.status >= 400) {
      const code = res.body?.error?.code || 'auth_failed';
      throw Object.assign(new Error(res.body?.error?.message || '认证失败'), { code, status: res.status });
    }
    setToken(res.body.token);
    setState('authed');
    return res.body.player;
  }

  /** 拉取远端存档；返回 {payload, revision} 或 null（未登录/无网络） */
  async function pull() {
    if (!api || !token) return null;
    try {
      const res = await call('GET', '/v1/save');
      if (res.status === 401) {
        setToken('');
        setState('unauthorized');
        return null;
      }
      if (res.status >= 400) throw new Error(res.body?.error?.message || `HTTP ${res.status}`);
      setRevision(res.body.revision);
      setState('idle', { pulled: true });
      return { payload: res.body.payload, revision: res.body.revision };
    } catch (err) {
      lastError = String(err && err.message);
      setState('offline');
      if (logger) logger.warn?.('cloud pull failed', lastError);
      return null;
    }
  }

  /** 标记本地有改动，去抖后推送 */
  function markDirty(save) {
    if (destroyed || !api || !token) return;
    dirty = save;
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, debounceMs);
  }

  async function pushOnce(save, keepalive = false) {
    const extraHeaders = revision > 0 ? { 'if-match': String(revision) } : {};
    return call('PUT', '/v1/save', { body: { payload: save }, extraHeaders, keepalive });
  }

  /** 立即推送；返回是否成功 */
  async function flush({ keepalive = false } = {}) {
    if (!dirty || inflight || destroyed) return false;
    if (!api || !token) return false;

    const payload = dirty;
    inflight = true;
    setState('syncing');
    try {
      let res = await pushOnce(payload, keepalive);

      // 冲突：合并后重试一次（服务端返回了当前版本与内容）
      if (res.status === 409) {
        const details = res.body?.error?.details;
        if (details && details.currentRevision != null) {
          setRevision(details.currentRevision);
          const merged = mergeSaves(details.current || {}, payload);
          res = await pushOnce(merged, keepalive);
          if (res.status === 200) {
            dirty = dirty === payload ? null : dirty;
            setRevision(res.body.revision);
            setState('synced', { merged: true });
            backoff = 1000;
            inflight = false;
            return true;
          }
        }
        setState('conflict');
        inflight = false;
        return false;
      }

      if (res.status >= 400) throw new Error(res.body?.error?.message || `HTTP ${res.status}`);

      // 期间又有新改动就保留 dirty，下一轮继续
      if (dirty === payload) dirty = null;
      setRevision(res.body.revision);
      setState('synced');
      backoff = 1000;
      inflight = false;
      return true;
    } catch (err) {
      lastError = String(err && err.message);
      setState('offline');
      inflight = false;
      if (!destroyed) {
        const wait = Math.min(backoff, maxBackoffMs);
        backoff = Math.min(backoff * 2, maxBackoffMs);
        timer = setTimeout(() => {
          timer = null;
          void flush();
        }, wait);
      }
      if (logger) logger.warn?.('cloud push failed, retry scheduled', lastError);
      return false;
    }
  }

  // 页面隐藏/关闭时尽力发一次（keepalive 允许请求在卸载后完成）
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flush({ keepalive: true });
    });
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('pagehide', () => void flush({ keepalive: true }));
  }

  return {
    get state() {
      return state;
    },
    get revision() {
      return revision;
    },
    get authed() {
      return !!token;
    },
    get pending() {
      return !!dirty;
    },
    get baseUrl() {
      return api;
    },
    setApi,
    login: (handle, password) => auth('/v1/auth/login', handle, password),
    register: (handle, password) => auth('/v1/auth/register', handle, password),
    logout() {
      setToken('');
      setState('idle');
    },
    pull,
    push(save) {
      dirty = save;
      return flush();
    },
    markDirty,
    flush,
    destroy() {
      destroyed = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

function defaultStorage() {
  const mem = new Map();
  const ls = (() => {
    try {
      return globalThis.localStorage;
    } catch {
      return null;
    }
  })();
  return {
    get: (k) => (ls ? ls.getItem(k) : mem.get(k) ?? null),
    set: (k, v) => (ls ? ls.setItem(k, v) : mem.set(k, v)),
    remove: (k) => (ls ? ls.removeItem(k) : mem.delete(k)),
  };
}
