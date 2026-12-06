// 进程内事件总线：领域事件（save.updated / mission.recorded / player.registered）的扩展点。
// 用途：成就系统、审计、统计汇总、Webhook 推送等都可以挂订阅者，而不必修改用例代码。
// 注意：这是"进程内"的——多实例之间不共享。需要跨实例时换成消息队列适配器（同端口）。

export function createEventBus({ logger = null, onError = null } = {}) {
  const topics = new Map(); // topic -> Set<handler>

  const bus = {
    subscribe(topic, handler) {
      if (typeof handler !== 'function') throw new TypeError('handler 必须是函数');
      let set = topics.get(topic);
      if (!set) {
        set = new Set();
        topics.set(topic, set);
      }
      set.add(handler);
      return () => set.delete(handler);
    },

    async publish(topic, payload) {
      const set = topics.get(topic);
      const anySet = topics.get('*');
      const handlers = [...(set || []), ...(anySet || [])];
      if (!handlers.length) return;
      // 订阅者失败不能影响主流程（比如统计写失败不该让玩家存不上档）
      await Promise.all(
        handlers.map(async (h) => {
          try {
            await h(payload, topic);
          } catch (err) {
            if (logger) logger.log('error', 'event handler failed', { topic, err: String(err && err.message) });
            if (onError) onError(err, topic);
          }
        })
      );
    },

    subscriberCount(topic) {
      return (topics.get(topic)?.size ?? 0) + (topics.get('*')?.size ?? 0);
    },

    clear() {
      topics.clear();
    },
  };

  return bus;
}
