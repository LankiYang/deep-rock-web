// 指标收集：不引入 prom-client，自己实现最小的 counter / histogram，
// 按 Prometheus 文本格式暴露，便于接入现有监控体系。

export function createMetrics({ service = 'drg-web-server' } = {}) {
  const counters = new Map(); // name -> Map(labelsKey -> {labels, value})
  const histograms = new Map(); // name -> {buckets, series: Map(labelsKey -> {labels, counts, sum, count})}
  const gauges = new Map();
  const startedAt = Date.now();

  const labelKey = (labels) =>
    Object.keys(labels || {})
      .sort()
      .map((k) => `${k}="${String(labels[k]).replace(/"/g, "'")}"`)
      .join(',');

  const fmt = (name, labels, value, help) => {
    const l = labelKey(labels);
    return `${name}${l ? `{${l}}` : ''} ${value}`;
  };

  return {
    counter(name, labels = {}, delta = 1) {
      let m = counters.get(name);
      if (!m) {
        m = new Map();
        counters.set(name, m);
      }
      const key = labelKey(labels);
      const cur = m.get(key) || { labels, value: 0 };
      cur.value += delta;
      m.set(key, cur);
    },

    gauge(name, value, labels = {}) {
      gauges.set(`${name}|${labelKey(labels)}`, { name, labels, value });
    },

    observe(name, value, labels = {}, buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]) {
      let h = histograms.get(name);
      if (!h) {
        h = { buckets, series: new Map() };
        histograms.set(name, h);
      }
      const key = labelKey(labels);
      const s = h.series.get(key) || { labels, counts: new Array(buckets.length).fill(0), sum: 0, count: 0 };
      s.sum += value;
      s.count += 1;
      for (let i = 0; i < buckets.length; i++) if (value <= buckets[i]) s.counts[i] += 1;
      h.series.set(key, s);
    },

    uptimeSec() {
      return Math.floor((Date.now() - startedAt) / 1000);
    },

    render() {
      const lines = [];
      lines.push('# HELP drg_uptime_seconds 进程运行时长');
      lines.push('# TYPE drg_uptime_seconds gauge');
      lines.push(`drg_uptime_seconds{service="${service}"} ${this.uptimeSec()}`);

      for (const [name, m] of counters) {
        lines.push(`# TYPE ${name} counter`);
        for (const { labels, value } of m.values()) lines.push(fmt(name, labels, value));
      }
      for (const g of gauges.values()) {
        lines.push(`# TYPE ${g.name} gauge`);
        lines.push(fmt(g.name, g.labels, g.value));
      }
      for (const [name, h] of histograms) {
        lines.push(`# TYPE ${name} histogram`);
        for (const s of h.series.values()) {
          let cum = 0;
          for (let i = 0; i < h.buckets.length; i++) {
            cum = s.counts[i];
            lines.push(fmt(`${name}_bucket`, { ...s.labels, le: h.buckets[i] }, cum));
          }
          lines.push(fmt(`${name}_bucket`, { ...s.labels, le: '+Inf' }, s.count));
          lines.push(fmt(`${name}_sum`, s.labels, s.sum.toFixed(6)));
          lines.push(fmt(`${name}_count`, s.labels, s.count));
        }
      }
      return lines.join('\n') + '\n';
    },

    snapshot() {
      const out = { counters: {}, histograms: {}, gauges: {} };
      for (const [name, m] of counters) {
        out.counters[name] = {};
        for (const { labels, value } of m.values()) out.counters[name][labelKey(labels)] = value;
      }
      for (const [name, h] of histograms) {
        out.histograms[name] = {};
        for (const s of h.series.values()) out.histograms[name][labelKey(s.labels)] = { count: s.count, sum: s.sum };
      }
      for (const g of gauges.values()) out.gauges[g.name] = g.value;
      return out;
    },
  };
}
