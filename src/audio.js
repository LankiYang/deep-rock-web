// 全合成音效与动态配乐（WebAudio，无外部素材）
export class AudioSys {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfx = null;
    this.musicGain = null;
    this.vol = 0.7;
    this.musicVol = 0.5;
    this.listener = { x: 0, y: 0, z: 0, rx: 1, rz: 0 };
    this.loops = new Map();
    this.intensity = 0;
    this.targetIntensity = 0;
    this.lastPlay = {};
    this.musicTimer = null;
    this.nextBeat = 0;
    this.beat = 0;
    this.enabled = true;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      this.enabled = false;
      return;
    }
    try {
      this.ctx = new AC();
    } catch (e) {
      this.enabled = false;
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.vol;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp);
    comp.connect(c.destination);
    this.sfx = c.createGain();
    this.sfx.gain.value = 1;
    this.sfx.connect(this.master);
    this.musicGain = c.createGain();
    this.musicGain.gain.value = this.musicVol * 0.5;
    this.musicGain.connect(this.master);
    // 噪声缓冲
    const len = c.sampleRate * 2;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.startMusic();
  }

  setVolume(v) {
    this.vol = v;
    if (this.master) this.master.gain.value = v;
  }

  setMusicVolume(v) {
    this.musicVol = v;
    if (this.musicGain) this.musicGain.gain.value = v * 0.5;
  }

  setListener(x, y, z, rx, rz) {
    const l = this.listener;
    l.x = x; l.y = y; l.z = z; l.rx = rx; l.rz = rz;
  }

  // 输出节点：带声像与距离衰减
  _out(opts) {
    const c = this.ctx;
    const g = c.createGain();
    let vol = opts && opts.vol !== undefined ? opts.vol : 1;
    let pan = 0;
    if (opts && opts.pos) {
      const l = this.listener;
      const dx = opts.pos.x - l.x, dy = opts.pos.y - l.y, dz = opts.pos.z - l.z;
      const dist = Math.hypot(dx, dy, dz);
      const ref = opts.ref || 6;
      vol *= ref / (ref + dist * dist * 0.12);
      if (dist > 0.5) {
        // 右向量 = (rz, 0, -rx)
        pan = (dx * l.rz - dz * l.rx) / dist;
        pan = Math.max(-0.9, Math.min(0.9, pan));
      }
      if (vol < 0.01) return null;
    }
    g.gain.value = vol;
    if (c.createStereoPanner && pan !== 0) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      p.connect(this.sfx);
    } else {
      g.connect(this.sfx);
    }
    return g;
  }

  _noise(out, t0, dur, { type = 'lowpass', f0 = 1000, f1 = 1000, q = 0.8, a = 0.002, peak = 1, curve = 'exp' } = {}) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const flt = c.createBiquadFilter();
    flt.type = type;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    else g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(out);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.02);
  }

  _tone(out, t0, dur, { type = 'sine', f0 = 440, f1 = null, a = 0.002, peak = 0.5, curve = 'exp' } = {}) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== null) o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    else g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(out);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  play(name, opts = {}) {
    if (!this.ctx || !this.enabled) return;
    const c = this.ctx;
    if (c.state === 'suspended') return;
    // 同名音效限流
    const now = c.currentTime;
    const minGap = GAP[name] || 0;
    if (minGap && this.lastPlay[name] && now - this.lastPlay[name] < minGap) return;
    this.lastPlay[name] = now;
    const out = this._out(opts);
    if (!out) return;
    const t = now + 0.001;
    const p = (opts.pitch || 1) * (0.94 + Math.random() * 0.12);
    const fn = SOUNDS[name];
    if (fn) fn(this, out, t, p, opts);
  }

  // 循环音
  loop(name, opts = {}) {
    if (!this.ctx || !this.enabled) return null;
    if (this.loops.has(name)) return this.loops.get(name);
    const c = this.ctx;
    const g = c.createGain();
    g.gain.value = 0;
    g.connect(this.sfx);
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const flt = c.createBiquadFilter();
    flt.type = opts.type || 'bandpass';
    flt.frequency.value = opts.f || 800;
    flt.Q.value = opts.q || 0.7;
    src.connect(flt);
    flt.connect(g);
    src.start();
    const handle = {
      gain: g,
      filter: flt,
      set: (v) => {
        g.gain.setTargetAtTime(v, c.currentTime, 0.05);
      },
      stop: () => {
        g.gain.setTargetAtTime(0, c.currentTime, 0.08);
        setTimeout(() => {
          try {
            src.stop();
          } catch (e) {
            /* */
          }
        }, 400);
        this.loops.delete(name);
      },
    };
    handle.set(opts.vol === undefined ? 0.3 : opts.vol);
    this.loops.set(name, handle);
    return handle;
  }

  stopLoop(name) {
    const h = this.loops.get(name);
    if (h) h.stop();
  }

  stopAllLoops() {
    for (const h of [...this.loops.values()]) h.stop();
  }

  // ---------- 配乐 ----------
  startMusic() {
    if (this.musicTimer) return;
    const c = this.ctx;
    // 环境底噪垫
    const pad = c.createGain();
    pad.gain.value = 0.16;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    lp.Q.value = 0.5;
    for (const f of [55, 55.4, 82.4, 110.3]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(lp);
      o.start();
    }
    lp.connect(pad);
    pad.connect(this.musicGain);
    this.padFilter = lp;
    this.nextBeat = c.currentTime + 0.2;
    this.musicTimer = setInterval(() => this._musicTick(), 90);
  }

  setIntensity(v) {
    this.targetIntensity = v;
  }

  _musicTick() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    this.intensity += (this.targetIntensity - this.intensity) * 0.06;
    const I = this.intensity;
    if (this.padFilter) this.padFilter.frequency.value = 280 + I * 500;
    const bpm = 118 + I * 26;
    const step = 60 / bpm / 2; // 八分音符
    while (this.nextBeat < c.currentTime + 0.25) {
      const t = this.nextBeat;
      const b = this.beat % 16;
      if (I > 0.12) {
        // 战斗鼓点
        if (b % 4 === 0 || (I > 0.6 && b === 10)) {
          this._tone(this.musicGain, t, 0.22, { type: 'sine', f0: 130, f1: 42, peak: 0.55 * I });
        }
        if (b % 4 === 2 || (I > 0.45 && b % 2 === 1)) {
          this._noise(this.musicGain, t, 0.07, { type: 'highpass', f0: 5000, peak: 0.12 * I });
        }
        if (I > 0.35 && b % 8 === 4) {
          this._noise(this.musicGain, t, 0.16, { type: 'bandpass', f0: 1800, q: 0.6, peak: 0.2 * I });
        }
        // 贝斯
        const bassNotes = [55, 55, 65.4, 55, 49, 55, 73.4, 65.4];
        const f = bassNotes[Math.floor(this.beat / 4) % bassNotes.length];
        if (b % 2 === 0) {
          this._tone(this.musicGain, t, step * 1.6, { type: 'sawtooth', f0: f, peak: 0.1 * I, curve: 'lin' });
        }
        // 紧张感琶音
        if (I > 0.55 && b % 2 === 1) {
          const arp = [220, 261.6, 329.6, 293.7];
          this._tone(this.musicGain, t, step * 0.9, { type: 'square', f0: arp[(this.beat >> 1) % arp.length] * 2, peak: 0.035 * I });
        }
      } else if (Math.random() < 0.05) {
        // 洞穴滴水
        const f = 900 + Math.random() * 1400;
        this._tone(this.musicGain, t, 0.25, { type: 'sine', f0: f, f1: f * 0.6, peak: 0.05 });
      }
      this.beat++;
      this.nextBeat += step;
    }
  }
}

const GAP = {
  shot: 0.03,
  minigun: 0.045,
  hit: 0.04,
  weak: 0.05,
  kill: 0.05,
  step: 0.12,
  dig: 0.06,
  ichor: 0.05,
  beep: 0.08,
  sentry: 0.05,
  flameTick: 0.08,
};

// 音效配方
const SOUNDS = {
  shot(a, o, t, p) {
    a._noise(o, t, 0.12, { type: 'bandpass', f0: 2200 * p, f1: 500, q: 0.7, peak: 0.5 });
    a._tone(o, t, 0.08, { type: 'square', f0: 190 * p, f1: 60, peak: 0.3 });
  },
  rifle(a, o, t, p) {
    a._noise(o, t, 0.09, { type: 'highpass', f0: 1800, f1: 700, peak: 0.42 });
    a._tone(o, t, 0.07, { type: 'triangle', f0: 260 * p, f1: 70, peak: 0.35 });
  },
  minigun(a, o, t, p) {
    a._noise(o, t, 0.06, { type: 'bandpass', f0: 1500 * p, f1: 600, q: 0.9, peak: 0.36 });
    a._tone(o, t, 0.05, { type: 'square', f0: 150 * p, f1: 55, peak: 0.26 });
  },
  shotgun(a, o, t, p) {
    a._noise(o, t, 0.26, { type: 'lowpass', f0: 3200, f1: 300, peak: 0.75 });
    a._tone(o, t, 0.16, { type: 'sine', f0: 140 * p, f1: 38, peak: 0.6 });
  },
  cannon(a, o, t, p) {
    a._noise(o, t, 0.3, { type: 'lowpass', f0: 1800, f1: 180, peak: 0.7 });
    a._tone(o, t, 0.22, { type: 'sine', f0: 110 * p, f1: 30, peak: 0.7 });
  },
  launcher(a, o, t, p) {
    a._noise(o, t, 0.14, { type: 'bandpass', f0: 700, f1: 240, q: 1.2, peak: 0.5 });
    a._tone(o, t, 0.12, { type: 'sine', f0: 210 * p, f1: 70, peak: 0.45 });
  },
  sentry(a, o, t, p) {
    a._noise(o, t, 0.05, { type: 'bandpass', f0: 2600 * p, f1: 900, q: 1, peak: 0.22 });
  },
  pick(a, o, t, p) {
    a._tone(o, t, 0.09, { type: 'square', f0: 1250 * p, f1: 780, peak: 0.18 });
    a._tone(o, t, 0.2, { type: 'triangle', f0: 2900 * p, f1: 2300, peak: 0.09 });
    a._noise(o, t, 0.07, { type: 'bandpass', f0: 3000, q: 2, peak: 0.22 });
  },
  dig(a, o, t, p) {
    a._noise(o, t, 0.22, { type: 'lowpass', f0: 900 * p, f1: 150, peak: 0.55 });
    a._tone(o, t, 0.12, { type: 'sine', f0: 90 * p, f1: 45, peak: 0.3 });
  },
  drill(a, o, t, p) {
    a._tone(o, t, 0.11, { type: 'sawtooth', f0: 95 * p, f1: 80, peak: 0.22, curve: 'lin' });
    a._noise(o, t, 0.11, { type: 'bandpass', f0: 1300, q: 0.8, peak: 0.2, curve: 'lin' });
  },
  flameTick(a, o, t, p) {
    a._noise(o, t, 0.16, { type: 'bandpass', f0: 600 * p, f1: 380, q: 0.5, peak: 0.16, curve: 'lin' });
  },
  cryoTick(a, o, t, p) {
    a._noise(o, t, 0.16, { type: 'highpass', f0: 4200 * p, f1: 5200, peak: 0.1, curve: 'lin' });
  },
  hit(a, o, t, p) {
    a._noise(o, t, 0.06, { type: 'lowpass', f0: 1100 * p, f1: 300, peak: 0.32 });
  },
  weak(a, o, t, p) {
    a._tone(o, t, 0.09, { type: 'triangle', f0: 1500 * p, f1: 2100, peak: 0.2 });
  },
  kill(a, o, t, p) {
    a._noise(o, t, 0.18, { type: 'lowpass', f0: 1500 * p, f1: 220, peak: 0.42 });
    a._tone(o, t, 0.14, { type: 'sawtooth', f0: 300 * p, f1: 70, peak: 0.14 });
  },
  ichor(a, o, t, p) {
    a._noise(o, t, 0.08, { type: 'bandpass', f0: 700 * p, f1: 300, q: 1.5, peak: 0.2 });
  },
  screech(a, o, t, p) {
    a._tone(o, t, 0.28, { type: 'sawtooth', f0: 420 * p, f1: 880 * p, peak: 0.14 });
    a._tone(o, t, 0.28, { type: 'square', f0: 433 * p, f1: 910 * p, peak: 0.06 });
  },
  screechBig(a, o, t, p) {
    a._tone(o, t, 0.55, { type: 'sawtooth', f0: 150 * p, f1: 320 * p, peak: 0.3 });
    a._tone(o, t, 0.55, { type: 'square', f0: 77 * p, f1: 160 * p, peak: 0.16 });
    a._noise(o, t, 0.5, { type: 'bandpass', f0: 900, f1: 1800, q: 2, peak: 0.12 });
  },
  roar(a, o, t, p) {
    a._tone(o, t, 1.1, { type: 'sawtooth', f0: 90 * p, f1: 45, peak: 0.5 });
    a._tone(o, t, 1.1, { type: 'square', f0: 61 * p, f1: 30, peak: 0.25 });
    a._noise(o, t, 1.0, { type: 'bandpass', f0: 500, f1: 180, q: 1.2, peak: 0.3 });
  },
  bugDie(a, o, t, p) {
    a._tone(o, t, 0.2, { type: 'sawtooth', f0: 520 * p, f1: 120, peak: 0.13 });
    a._noise(o, t, 0.12, { type: 'lowpass', f0: 900, f1: 200, peak: 0.25 });
  },
  beep(a, o, t, p) {
    a._tone(o, t, 0.06, { type: 'square', f0: 1100 * p, peak: 0.12 });
  },
  fuse(a, o, t, p) {
    a._tone(o, t, 0.07, { type: 'square', f0: 1700 * p, f1: 2100, peak: 0.12 });
  },
  explosion(a, o, t, p) {
    a._noise(o, t, 0.9, { type: 'lowpass', f0: 2400, f1: 70, peak: 1.0 });
    a._tone(o, t, 0.6, { type: 'sine', f0: 95 * p, f1: 24, peak: 0.95 });
    a._noise(o, t, 0.2, { type: 'highpass', f0: 2500, peak: 0.3 });
  },
  spit(a, o, t, p) {
    a._noise(o, t, 0.16, { type: 'bandpass', f0: 500 * p, f1: 1500, q: 2.5, peak: 0.3 });
  },
  acidHit(a, o, t, p) {
    a._noise(o, t, 0.3, { type: 'highpass', f0: 2500, f1: 900, peak: 0.25 });
  },
  pickup(a, o, t, p) {
    a._tone(o, t, 0.07, { type: 'triangle', f0: 760 * p, f1: 1150, peak: 0.16 });
  },
  mineral(a, o, t, p) {
    a._tone(o, t, 0.1, { type: 'triangle', f0: 1300 * p, f1: 1900, peak: 0.14 });
    a._tone(o, t + 0.05, 0.12, { type: 'sine', f0: 1950 * p, peak: 0.08 });
  },
  heal(a, o, t, p) {
    a._tone(o, t, 0.16, { type: 'sine', f0: 520, f1: 880, peak: 0.2 });
    a._tone(o, t + 0.08, 0.2, { type: 'sine', f0: 780, f1: 1170, peak: 0.14 });
  },
  deposit(a, o, t, p) {
    [660, 880, 1100, 1320].forEach((f, i) => a._tone(o, t + i * 0.05, 0.1, { type: 'triangle', f0: f, peak: 0.13 }));
  },
  hurt(a, o, t, p) {
    a._tone(o, t, 0.2, { type: 'sawtooth', f0: 170 * p, f1: 60, peak: 0.4 });
    a._noise(o, t, 0.14, { type: 'lowpass', f0: 700, peak: 0.4 });
  },
  shieldBreak(a, o, t, p) {
    a._tone(o, t, 0.3, { type: 'square', f0: 900, f1: 180, peak: 0.16 });
    a._noise(o, t, 0.2, { type: 'highpass', f0: 3000, peak: 0.2 });
  },
  shieldUp(a, o, t, p) {
    a._tone(o, t, 0.4, { type: 'sine', f0: 300, f1: 1200, peak: 0.16 });
  },
  step(a, o, t, p) {
    a._noise(o, t, 0.06, { type: 'lowpass', f0: 500 * p, f1: 180, peak: 0.16 });
  },
  land(a, o, t, p) {
    a._noise(o, t, 0.14, { type: 'lowpass', f0: 420, f1: 110, peak: 0.35 });
    a._tone(o, t, 0.1, { type: 'sine', f0: 80, f1: 40, peak: 0.25 });
  },
  jump(a, o, t, p) {
    a._noise(o, t, 0.07, { type: 'bandpass', f0: 400, f1: 800, q: 1, peak: 0.1 });
  },
  ui(a, o, t, p) {
    a._tone(o, t, 0.05, { type: 'triangle', f0: 880 * p, peak: 0.12 });
  },
  uiBig(a, o, t, p) {
    a._tone(o, t, 0.1, { type: 'triangle', f0: 520, f1: 780, peak: 0.18 });
    a._tone(o, t + 0.08, 0.16, { type: 'triangle', f0: 780, f1: 1040, peak: 0.16 });
  },
  radio(a, o, t, p) {
    a._noise(o, t, 0.08, { type: 'bandpass', f0: 2400, q: 3, peak: 0.14 });
    a._tone(o, t + 0.06, 0.07, { type: 'square', f0: 1400, peak: 0.07 });
  },
  alarm(a, o, t, p) {
    for (let i = 0; i < 3; i++) {
      a._tone(o, t + i * 0.34, 0.26, { type: 'sawtooth', f0: 300, f1: 520, peak: 0.22, curve: 'lin' });
      a._tone(o, t + i * 0.34, 0.26, { type: 'square', f0: 152, f1: 262, peak: 0.1, curve: 'lin' });
    }
  },
  countdown(a, o, t, p) {
    a._tone(o, t, 0.09, { type: 'square', f0: 880 * p, peak: 0.13 });
  },
  grapple(a, o, t, p) {
    a._noise(o, t, 0.25, { type: 'bandpass', f0: 900, f1: 3200, q: 3, peak: 0.3 });
    a._tone(o, t, 0.2, { type: 'sawtooth', f0: 240, f1: 700, peak: 0.1 });
  },
  flare(a, o, t, p) {
    a._noise(o, t, 0.35, { type: 'highpass', f0: 1500, f1: 4000, peak: 0.2 });
  },
  platform(a, o, t, p) {
    a._tone(o, t, 0.16, { type: 'triangle', f0: 330, f1: 660, peak: 0.22 });
    a._noise(o, t, 0.1, { type: 'lowpass', f0: 800, peak: 0.2 });
  },
  deploy(a, o, t, p) {
    a._tone(o, t, 0.08, { type: 'square', f0: 440, peak: 0.12 });
    a._tone(o, t + 0.09, 0.14, { type: 'square', f0: 660, f1: 880, peak: 0.12 });
  },
  reload(a, o, t, p) {
    a._noise(o, t, 0.05, { type: 'bandpass', f0: 2200, q: 3, peak: 0.2 });
    a._noise(o, t + 0.16, 0.06, { type: 'bandpass', f0: 1500, q: 3, peak: 0.24 });
  },
  empty(a, o, t, p) {
    a._tone(o, t, 0.04, { type: 'square', f0: 240, peak: 0.12 });
  },
  slam(a, o, t, p) {
    a._tone(o, t, 0.7, { type: 'sine', f0: 70, f1: 22, peak: 1.0 });
    a._noise(o, t, 0.6, { type: 'lowpass', f0: 900, f1: 80, peak: 0.8 });
  },
  podDrill(a, o, t, p) {
    a._tone(o, t, 1.6, { type: 'sawtooth', f0: 60, f1: 110, peak: 0.3, curve: 'lin' });
    a._noise(o, t, 1.6, { type: 'lowpass', f0: 500, f1: 1200, peak: 0.4, curve: 'lin' });
  },
  launch(a, o, t, p) {
    a._noise(o, t, 2.2, { type: 'lowpass', f0: 300, f1: 2600, peak: 0.7, curve: 'lin' });
    a._tone(o, t, 2.0, { type: 'sawtooth', f0: 70, f1: 260, peak: 0.3, curve: 'lin' });
  },
  levelup(a, o, t, p) {
    [523, 659, 784, 1047].forEach((f, i) => a._tone(o, t + i * 0.09, 0.22, { type: 'triangle', f0: f, peak: 0.18 }));
  },
  fail(a, o, t, p) {
    [392, 330, 262, 196].forEach((f, i) => a._tone(o, t + i * 0.16, 0.3, { type: 'sawtooth', f0: f, peak: 0.14 }));
  },
  scan(a, o, t, p) {
    a._tone(o, t, 0.5, { type: 'sine', f0: 400, f1: 1600, peak: 0.16 });
    a._noise(o, t, 0.5, { type: 'bandpass', f0: 800, f1: 3000, q: 4, peak: 0.1 });
  },
  freeze(a, o, t, p) {
    a._tone(o, t, 0.25, { type: 'triangle', f0: 2200, f1: 3400, peak: 0.14 });
    a._noise(o, t, 0.2, { type: 'highpass', f0: 5000, peak: 0.14 });
  },
  zip(a, o, t, p) {
    a._noise(o, t, 0.3, { type: 'bandpass', f0: 2400, f1: 1200, q: 4, peak: 0.16, curve: 'lin' });
  },
};
