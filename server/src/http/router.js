// 路由表：声明式注册，支持静态路径与 :param。
// 新增业务域只需在 routes/ 下写一个 register(router) 函数并在 app.js 里挂上，
// 核心服务器不需要任何改动。

export function createRouter() {
  const routes = [];

  function add(method, pattern, handler, opts = {}) {
    const keys = [];
    const regex = new RegExp(
      '^' +
        pattern
          .replace(/\/+$/, '')
          .split('/')
          .map((seg) => {
            if (!seg) return '';
            if (seg.startsWith(':')) {
              keys.push(seg.slice(1));
              return '/([^/]+)';
            }
            return '/' + seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          })
          .join('') +
        '/?$'
    );
    routes.push({ method, pattern, regex, keys, handler, opts });
    return api;
  }

  const api = {
    get: (p, h, o) => add('GET', p, h, o),
    post: (p, h, o) => add('POST', p, h, o),
    put: (p, h, o) => add('PUT', p, h, o),
    patch: (p, h, o) => add('PATCH', p, h, o),
    delete: (p, h, o) => add('DELETE', p, h, o),

    match(method, pathname) {
      let pathMatched = false;
      for (const r of routes) {
        const m = r.regex.exec(pathname);
        if (!m) continue;
        pathMatched = true;
        if (r.method !== method) continue;
        const params = {};
        r.keys.forEach((k, i) => {
          params[k] = decodeURIComponent(m[i + 1]);
        });
        return { route: r, params };
      }
      return pathMatched ? { methodNotAllowed: true } : null;
    },

    list() {
      return routes.map((r) => ({ method: r.method, pattern: r.pattern, auth: !!r.opts.auth, role: r.opts.role || null }));
    },
  };

  return api;
}
