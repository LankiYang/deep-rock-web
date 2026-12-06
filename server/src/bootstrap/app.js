// 应用装配：createApp 是唯一对外入口，测试与进程入口都走它。
// 这样"测试里起一个真实服务"和"生产里起一个真实服务"走的是同一条装配路径。

import { loadConfig, describeConfig } from './config.js';
import { buildContainer } from './container.js';

export async function createApp({ env = process.env, logger = null, overrides = {} } = {}) {
  const config = loadConfig(env);
  const container = await buildContainer(config, { logger, overrides });
  const log = container.deps.logger;

  log.log('info', 'app assembled', describeConfig(config));

  return {
    config,
    deps: container.deps,
    http: container.http,

    async listen({ port = config.port, host = config.host } = {}) {
      await new Promise((resolve, reject) => {
        const onError = (err) => {
          container.http.server.removeListener('error', onError);
          reject(err);
        };
        container.http.server.once('error', onError);
        container.http.server.listen(port, host, () => {
          container.http.server.removeListener('error', onError);
          resolve();
        });
      });
      const addr = container.http.server.address();
      const actual = typeof addr === 'object' && addr ? addr.port : port;
      log.log('info', 'listening', { host, port: actual, version: config.serviceVersion });
      return { port: actual, host };
    },

    async close() {
      log.log('info', 'shutting down');
      await container.close();
      log.log('info', 'closed');
    },
  };
}
