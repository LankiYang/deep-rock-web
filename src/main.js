// 入口
import { Game } from './game.js';
import { getCloudSync, initCloudSync } from './save.js';

const canvas = document.getElementById('game');
const ui = document.getElementById('ui');

/** 云同步是可选能力：没有配置后端时，游戏行为与纯本地版本完全一致。 */
function setupCloudSync() {
  const q = new URLSearchParams(location.search);
  const api = q.get('api') || (localStorage.getItem('drg-web-api') || '');
  if (!api) return;

  const cloud = initCloudSync({
    baseUrl: api,
    onStatus: (s) => {
      if (window.__game) window.__game.cloudStatus = s;
    },
    onRemoteSave: (merged, revision) => {
      // 远端进度已合并进本地缓存：下次启动生效，避免中途替换内存里的存档造成状态错乱
      console.info(`[drg] 已合并云端存档 revision=${revision}`);
    },
  });

  // 便于在控制台手动登录/注册/强制同步（也方便自测）
  window.__drgCloud = {
    sync: cloud,
    async connect(handle, password, { register = false } = {}) {
      const fn = register ? cloud.register : cloud.login;
      const player = await fn.call(cloud, handle, password);
      const remote = await cloud.pull();
      if (remote) cloud.push({ ...remote.payload });
      return player;
    },
    logout: () => cloud.logout(),
    flush: () => cloud.flush(),
    status: () => ({
      state: cloud.state,
      authed: cloud.authed,
      revision: cloud.revision,
      pending: cloud.pending,
      baseUrl: cloud.baseUrl,
    }),
  };
  void getCloudSync();
}

function boot() {
  let game;
  try {
    game = new Game(canvas, ui);
  } catch (e) {
    ui.innerHTML = `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font:16px/1.8 'Microsoft YaHei',sans-serif;text-align:center;padding:40px;pointer-events:auto">
      <div><h2 style="color:#ffb347">无法启动游戏</h2><p>你的浏览器不支持 WebGL，或显卡驱动被禁用。<br>请使用最新版 Chrome / Edge / Firefox 并开启硬件加速。</p><pre style="color:#888;font-size:12px;white-space:pre-wrap">${String(e && e.message ? e.message : e)}</pre></div></div>`;
    console.error(e);
    return;
  }
  window.__game = game;
  const q = new URLSearchParams(location.search);
  if (q.get('autotest')) {
    game.autotest = true;
    game.input.fake = true;
  }
  window.addEventListener('pointerdown', () => game.audio.init(), { once: false });
  window.addEventListener('keydown', () => game.audio.init(), { once: false });
  game.showTitle();
  setupCloudSync();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
