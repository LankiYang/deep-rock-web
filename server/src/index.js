// 进程入口：只负责启动、信号处理、兜底日志。业务逻辑一律不写在这里。
// 收到 SIGTERM/SIGINT 后：停止接新连接 -> 等在途请求 -> 关资源 -> 退出。
// 这样配合 LB 的摘流延迟，滚动发布可以做到客户端零感知。

import { createApp } from './bootstrap/app.js';

const app = await createApp().catch((err) => {
  // 启动失败必须快速失败（配置错误、依赖不可用），不要半死不活地占着端口
  console.error(JSON.stringify({ level: 'error', msg: 'startup failed', err: String(err && err.stack) }));
  process.exit(1);
});

await app.listen();

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  app.deps.logger.log('info', 'signal received', { signal });
  const hardExit = setTimeout(() => {
    app.deps.logger.log('error', 'graceful shutdown timeout, forcing exit');
    process.exit(1);
  }, app.config.http.shutdownTimeoutMs + 5000);
  hardExit.unref();
  try {
    await app.close();
    process.exit(0);
  } catch (err) {
    app.deps.logger.log('error', 'shutdown error', { err: String(err && err.stack) });
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  app.deps.logger.log('error', 'unhandled rejection', { err: String(reason && reason.stack ? reason.stack : reason) });
});
process.on('uncaughtException', (err) => {
  app.deps.logger.log('error', 'uncaught exception', { err: String(err && err.stack) });
  // 状态可能已不一致：立即走优雅关闭，让编排系统重启一个新实例
  shutdown('uncaughtException');
});
