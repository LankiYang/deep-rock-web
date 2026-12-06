// 存档门面：游戏层只认这三个函数，底层是本地存储还是云端由 storage/ 决定。
// 保持同步读（首帧就要有存档），云同步在后台异步进行，失败不影响游戏。

import { createLocalStore, defaultSave, mergeDefaults } from './storage/save-store.js';
import { createCloudSync } from './storage/cloud-sync.js';
import { mergeSaves } from './storage/merge.js';

const store = createLocalStore();
let cloud = null;
let onRemoteApplied = null;
let remoteApplied = false;

export function loadSave() {
  return store.load();
}

export function writeSave(save) {
  store.write(save);
  // 零侵入挂载云同步：游戏代码完全不知道云的存在
  if (cloud && !remoteApplied) cloud.markDirty(save);
  remoteApplied = false;
}

export function resetSave() {
  const s = store.reset();
  if (cloud) cloud.markDirty(s);
  return s;
}

export function getSaveStore() {
  return store;
}

export function getCloudSync() {
  return cloud;
}

/**
 * 启用云同步（可选能力）。
 * @param {object} opts { baseUrl, onStatus, onRemoteSave, autoPull, fetchImpl }
 * 已登录时会先拉取远端：远端/本地进度合并后写回本地，并回调 onRemoteSave(merged, revision)。
 */
export function initCloudSync({
  baseUrl = '',
  onStatus = () => {},
  onRemoteSave = null,
  autoPull = true,
  fetchImpl = undefined,
} = {}) {
  if (cloud) cloud.destroy();
  cloud = createCloudSync({
    baseUrl,
    fetchImpl,
    onStatus,
    logger: typeof console !== 'undefined' ? console : null,
  });
  onRemoteApplied = onRemoteSave;

  if (autoPull && cloud.authed) {
    void cloud.pull().then((remote) => {
      if (!remote) return;
      const local = store.current || store.load();
      const merged = mergeSaves(remote.payload, local);
      const changed = JSON.stringify(merged) !== JSON.stringify(local);
      if (changed) {
        // 标记为"来自远端"，避免 writeSave 的 hook 立刻把它当成用户改动推回去
        remoteApplied = true;
        store.write(merged);
        remoteApplied = false;
      }
      if (onRemoteApplied) onRemoteApplied(merged, remote.revision);
    });
  }
  return cloud;
}

export { defaultSave, mergeDefaults, mergeSaves };
