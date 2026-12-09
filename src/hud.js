// HUD：无底板通透悬浮战术界面、3D PBR 矮人半身像、纯圆全息雷达、锐利悬浮生命护盾、动态准星、Boss 双条、博斯科遥测
import * as THREE from 'three';
import { RES, MAT } from './materials.js';
import { CLASSES } from './data.js';
import { ICONS, mineralIcon, icon } from './icons.js';
import { clamp } from './util.js';

const _v = new THREE.Vector3();
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

export class HUD {
  constructor(G, root) {
    this.G = G;
    this.root = el('div', 'hud');
    this.root.style.display = 'none';
    root.appendChild(this.root);
    this.root.innerHTML = `
      <div class="vignette"></div>
      <div class="hurt"></div>
      <div class="fx-shield"></div>
      <div class="fx-dome"></div>
      <div class="fx-web"></div>
      <div class="dmgdirs"></div>
      <div class="markers"></div>
      <div class="dmgnums"></div>
      <div class="hud-tl">
        <div class="obj-head"><span class="obj-title">任务目标</span><span class="obj-tags"></span></div>
        <div class="mission-clock"><span class="mc-time">00:00</span><span class="mc-par"></span><span class="mc-hz"></span></div>
        <div class="pace-strip explore"><i class="pace-dot"></i><b class="pace-lab">探索推进</b><span class="pace-det"></span><span class="pace-bar"><u></u></span></div>
        <div class="obj-list"></div>
        <div class="res"></div>
      </div>
      <div class="compass"><div class="compass-strip"></div><div class="compass-tick"></div><div class="depth"></div></div>
      <div class="radar">
        <div class="radar-wrap"><canvas class="radar-cv" width="136" height="136"></canvas></div>
        <div class="radar-cap"><b class="radar-mode">Tab 扫描</b></div>
      </div>
      <div class="boss">
        <div class="boss-head"><span class="boss-phase"></span><span class="boss-name"></span></div>
        <div class="boss-frame">
          <div class="bar boss-hp"><i></i></div>
          <div class="bar boss-shell"><i></i></div>
        </div>
      </div>
      <div class="countdown"></div>
      <div class="board"><div class="board-label">正在登舱</div><div class="bar"><i></i></div></div>
      <div class="aim"><div class="aim-name"></div><div class="bar"><i></i></div></div>
      <div class="crosshair">
        <svg class="ch-arc" viewBox="0 0 48 48"><circle cx="24" cy="24" r="18"/></svg>
        <i class="ch-dot"></i><i class="ch-l"></i><i class="ch-r"></i><i class="ch-t"></i><i class="ch-b"></i>
        <div class="hitm"></div>
      </div>
      <div class="banner"><div class="banner-a"></div><div class="banner-b"></div></div>
      <div class="salute"></div>
      <div class="prompt"></div>
      <div class="toast"></div>
      <div class="tip"></div>
      <div class="radio">
        <div class="mc-avatar">${ICONS.radio}</div>
        <div class="mc-body"><div class="mc-head"><b>任务控制 · MISSION CONTROL</b><i class="mc-wave"><u></u><u></u><u></u><u></u></i></div><span></span></div>
      </div>
      <div class="feed"></div>
      <div class="hud-bl-wrap">
        <div class="squad-roster"></div>
        <div class="bosco-pill"></div>
        <div class="hud-bl">
          <div class="badge"><div class="badge-icon"></div><div class="badge-lv"></div></div>
          <div class="vitals">
            <div class="vrow"><span class="vlab">护盾</span><div class="bar seg shield"><i></i></div><span class="vnum sv"></span></div>
            <div class="vrow"><span class="vlab">生命</span><div class="bar seg hp"><i></i></div><span class="vnum hv"></span></div>
          </div>
        </div>
      </div>
      <div class="hud-br">
        <div class="br-head"><div class="wname"></div></div>
        <div class="ammo"></div>
        <div class="wheat"><div class="bar seg heat"><i></i></div></div>
        <div class="wsub"></div>
        <div class="slots"></div>
        <div class="extras"></div>
      </div>
      <div class="carry"></div>
      <div class="scan"></div>
      <div class="touch-hud" aria-label="移动端触控层">
        <div class="tc-look"></div>
        <div class="tc-stick-zone">
          <div class="tc-stick-base">
            <div class="tc-stick-ring"></div>
            <div class="tc-stick-knob"></div>
          </div>
          <span class="tc-stick-lab">MOVE</span>
        </div>
        <div class="tc-utils">
          <button type="button" class="tc-u" data-tc-key="KeyF">照明</button>
          <button type="button" class="tc-u" data-tc-key="KeyG">手雷</button>
          <button type="button" class="tc-u" data-tc-key="KeyT">标记</button>
          <button type="button" class="tc-u" data-tc-key="KeyC">矿骡</button>
          <button type="button" class="tc-u tc-sup" data-tc-key="KeyX">补给</button>
          <button type="button" class="tc-u" data-tc-key="KeyV">敬礼</button>
          <button type="button" class="tc-u tc-pause" data-tc-act="pause">暂停</button>
        </div>
        <div class="tc-actions">
          <button type="button" class="tc-btn tc-interact" data-tc-key="KeyE">交互</button>
          <button type="button" class="tc-btn tc-reload" data-tc-key="KeyR">换弹</button>
          <button type="button" class="tc-btn tc-jump" data-tc-key="Space">跳跃</button>
          <button type="button" class="tc-btn tc-alt" data-tc-mouse="2">副攻</button>
          <button type="button" class="tc-btn tc-fire" data-tc-mouse="0">开火/挖</button>
        </div>
      </div>
    `;
    const q = (s) => this.root.querySelector(s);
    this.e = {
      obj: q('.obj-list'), objTags: q('.obj-tags'), res: q('.res'),
      mcTime: q('.mc-time'), mcPar: q('.mc-par'), mcHz: q('.mc-hz'),
      pace: q('.pace-strip'), paceLab: q('.pace-lab'), paceDet: q('.pace-det'), paceBar: q('.pace-bar'), paceFill: q('.pace-bar u'),
      strip: q('.compass-strip'), depth: q('.depth'),
      radar: q('.radar'), radarCv: q('.radar-cv'), radarMode: q('.radar-mode'),
      boss: q('.boss'), bossName: q('.boss-name'), bossPhase: q('.boss-phase'),
      bossBar: q('.boss-hp i'), bossShell: q('.boss-shell'), bossShellBar: q('.boss-shell i'),
      countdown: q('.countdown'), board: q('.board'), boardBar: q('.board .bar i'),
      aim: q('.aim'), aimName: q('.aim-name'), aimBar: q('.aim .bar i'),
      hitm: q('.hitm'), chL: q('.ch-l'), chR: q('.ch-r'), chT: q('.ch-t'), chB: q('.ch-b'), chArc: q('.ch-arc circle'), chArcSvg: q('.ch-arc'),
      banner: q('.banner'), bannerA: q('.banner-a'), bannerB: q('.banner-b'),
      salute: q('.salute'),
      prompt: q('.prompt'), toast: q('.toast'), tip: q('.tip'),
      radio: q('.radio'), radioText: q('.radio span'),
      feed: q('.feed'), bosco: q('.bosco-pill'), squad: q('.squad-roster'),
      badge: q('.badge-icon'), badgeLv: q('.badge-lv'), shieldBar: q('.bar.shield i'), hpBar: q('.bar.hp i'),
      sv: q('.sv'), hv: q('.hv'), wname: q('.wname'), ammo: q('.ammo'), wheat: q('.wheat'), wheatBar: q('.bar.heat i'),
      wsub: q('.wsub'), slots: q('.slots'), extras: q('.extras'),
      carry: q('.carry'), scan: q('.scan'),
      hurt: q('.hurt'), vignette: q('.vignette'), fxShield: q('.fx-shield'), fxDome: q('.fx-dome'), fxWeb: q('.fx-web'),
      markers: q('.markers'), dmgdirs: q('.dmgdirs'), dmgnums: q('.dmgnums'),
      cross: q('.crosshair'),
      touchHud: q('.touch-hud'), tcLook: q('.tc-look'), tcStickZone: q('.tc-stick-zone'),
      tcStickBase: q('.tc-stick-base'), tcStickKnob: q('.tc-stick-knob'),
      tcInteract: q('.tc-interact'), tcSup: q('.tc-sup'),
    };
    this.rctx = this.e.radarCv.getContext('2d');
    this._bindTouchControls();
    this.cache = {};
    this.markerPool = [];
    this.compassPool = [];
    this.dmgPool = [];
    this.radioT = 0;
    this.toastT = 0;
    this.tipT = 0;
    this.bannerT = 0;
    this.saluteT = 0;
    this.hitT = 0;
    this.hurtT = 0;
    this.shieldFlashT = 0;
    this.radarT = 0;
    this.tabHold = 0;
    this.feedItems = [];
    this.dirs = [];
  }

  show(v) {
    this.root.style.display = v ? 'block' : 'none';
  }

  setTouchMode(on) {
    this.root.classList.toggle('touch-on', !!on);
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('touch-ui', !!on);
    }
    if (this.e?.radarMode) {
      this.e.radarMode.textContent = on ? '点按扫描' : 'Tab 扫描';
    }
  }

  // ---------- 移动端多点触控绑定（独立 pointerId：左摇杆移动 + 右屏滑屏瞄准 + 边射边瞄 + 武器槽/雷达直点） ----------
  _bindTouchControls() {
    const G = this.G;
    const e = this.e;
    const stop = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    const cap = (el, id) => { try { el.setPointerCapture?.(id); } catch {} };

    // 1) 左侧虚拟摇杆（连续模拟量 + 外推自动冲刺）
    let stickId = null;
    let stickCx = 0, stickCy = 0;
    const stickMax = 44;
    const updateStick = (cx, cy) => {
      const dx = cx - stickCx, dy = cy - stickCy;
      const dist = Math.hypot(dx, dy);
      const clampD = Math.min(dist, stickMax);
      const nx = dist > 0.001 ? (dx / dist) * (clampD / stickMax) : 0;
      const ny = dist > 0.001 ? -(dy / dist) * (clampD / stickMax) : 0;
      G.input.moveAxis.x = Math.abs(nx) < 0.08 ? 0 : nx;
      G.input.moveAxis.y = Math.abs(ny) < 0.08 ? 0 : ny;
      e.tcStickKnob.style.transform = `translate(${(nx * stickMax).toFixed(1)}px, ${(-ny * stickMax).toFixed(1)}px)`;
      e.tcStickBase.classList.toggle('sprint', ny > 0.84);
    };
    const resetStick = () => {
      stickId = null;
      G.input.moveAxis.x = 0;
      G.input.moveAxis.y = 0;
      e.tcStickKnob.style.transform = 'translate(0px, 0px)';
      e.tcStickBase.classList.remove('active', 'sprint');
    };
    e.tcStickZone.addEventListener('pointerdown', (ev) => {
      stop(ev);
      if (stickId !== null) return;
      stickId = ev.pointerId;
      cap(e.tcStickZone, ev.pointerId);
      const r = e.tcStickBase.getBoundingClientRect();
      stickCx = r.left + r.width * 0.5;
      stickCy = r.top + r.height * 0.5;
      e.tcStickBase.classList.add('active');
      updateStick(ev.clientX, ev.clientY);
    });
    e.tcStickZone.addEventListener('pointermove', (ev) => {
      if (ev.pointerId !== stickId) return;
      stop(ev);
      updateStick(ev.clientX, ev.clientY);
    });
    const endStick = (ev) => {
      if (ev.pointerId === stickId) resetStick();
    };
    e.tcStickZone.addEventListener('pointerup', endStick);
    e.tcStickZone.addEventListener('pointercancel', endStick);

    // 2) 右半屏滑屏转向
    let lookId = null, lookX = 0, lookY = 0;
    e.tcLook.addEventListener('pointerdown', (ev) => {
      stop(ev);
      if (lookId !== null) return;
      lookId = ev.pointerId;
      cap(e.tcLook, ev.pointerId);
      lookX = ev.clientX;
      lookY = ev.clientY;
    });
    e.tcLook.addEventListener('pointermove', (ev) => {
      if (ev.pointerId !== lookId) return;
      stop(ev);
      G.input.addLookDelta((ev.clientX - lookX) * 2.15, (ev.clientY - lookY) * 2.15);
      lookX = ev.clientX;
      lookY = ev.clientY;
    });
    const endLook = (ev) => {
      if (ev.pointerId === lookId) lookId = null;
    };
    e.tcLook.addEventListener('pointerup', endLook);
    e.tcLook.addEventListener('pointercancel', endLook);

    // 3) 战术动作与功能按钮（开火按钮支持“按住连射/连挖 + 拖动同步瞄准”！）
    for (const btn of e.touchHud.querySelectorAll('[data-tc-key],[data-tc-mouse],[data-tc-act]')) {
      let pid = null, lx = 0, ly = 0;
      const key = btn.dataset.tcKey;
      const mBtn = btn.dataset.tcMouse !== undefined ? Number(btn.dataset.tcMouse) : -1;
      const act = btn.dataset.tcAct;
      const down = (x, y) => {
        btn.classList.add('down');
        lx = x; ly = y;
        if (act === 'pause') { G.pause(); return; }
        if (key) G.input.setVirtualKey(key, true);
        if (mBtn >= 0) G.input.setVirtualMouse(mBtn, true);
      };
      const up = () => {
        btn.classList.remove('down');
        pid = null;
        if (key) G.input.setVirtualKey(key, false);
        if (mBtn >= 0) G.input.setVirtualMouse(mBtn, false);
      };
      btn.addEventListener('pointerdown', (ev) => {
        stop(ev);
        if (pid !== null) return;
        pid = ev.pointerId;
        cap(btn, ev.pointerId);
        down(ev.clientX, ev.clientY);
      });
      if (mBtn === 0 || mBtn === 2) {
        btn.addEventListener('pointermove', (ev) => {
          if (ev.pointerId !== pid) return;
          stop(ev);
          G.input.addLookDelta((ev.clientX - lx) * 1.9, (ev.clientY - ly) * 1.9);
          lx = ev.clientX; ly = ev.clientY;
        });
      }
      const onEnd = (ev) => {
        if (ev.pointerId === pid) up();
      };
      btn.addEventListener('pointerup', onEnd);
      btn.addEventListener('pointercancel', onEnd);
    }

    // 4) 底部武器槽直点切换（移动端手指轻点 1-5 槽位即可换枪）
    e.slots.addEventListener('pointerdown', (ev) => {
      if (!this.root.classList.contains('touch-on')) return;
      const slot = ev.target.closest('[data-slot]');
      if (!slot || !G.weapons) return;
      stop(ev);
      G.weapons.select(Number(slot.dataset.slot));
    });

    // 5) 雷达轻点触发声呐脉冲扫描
    e.radar.addEventListener('pointerdown', (ev) => {
      if (!this.root.classList.contains('touch-on')) return;
      stop(ev);
      G.input.tapVirtualKey('Tab');
    });
  }

  reset() {
    this.cache = {};
    this.e.feed.innerHTML = '';
    this.feedItems.length = 0;
    this.e.radio.classList.remove('on');
    this.e.toast.classList.remove('on');
    this.e.tip.classList.remove('on');
    this.e.banner.classList.remove('on');
    this.e.salute.classList.remove('on');
    this.e.boss.classList.remove('on');
    this.e.board.classList.remove('on');
    this.e.countdown.classList.remove('on');
    this.e.radar.classList.remove('big');
    this.e.dmgdirs.innerHTML = '';
    this.dirs.length = 0;
    this.e.dmgnums.innerHTML = '';
    this.dmgPool.length = 0;
    this.e.hurt.style.opacity = 0;
    this.e.fxShield.style.opacity = 0;
    this.e.fxDome.style.opacity = 0;
    this.e.fxWeb.style.opacity = 0;
    this.e.markers.innerHTML = '';
    this.markerPool.length = 0;
    this.e.strip.innerHTML = '';
    this.compassPool.length = 0;
    this.tabHold = 0;
  }

  set(key, node, text) {
    if (this.cache[key] === text) return false;
    this.cache[key] = text;
    node.textContent = text;
    return true;
  }

  setHtml(key, node, html) {
    if (this.cache[key] === html) return false;
    this.cache[key] = html;
    node.innerHTML = html;
    return true;
  }

  setObjectives(lines) {
    const html = lines.map(({ text, done, warn, primary, current, target }) => {
      const count = target > 0 ? `<span class="obj-count">${current} / ${target}</span>` : '';
      const meter = target > 0
        ? `<span class="obj-meter" aria-hidden="true"><b style="width:${clamp(current / target, 0, 1) * 100}%"></b></span>`
        : '';
      return `<div class="obj ${done ? 'done' : ''} ${warn ? 'warn' : ''} ${primary ? 'primary-obj' : ''}">
        <i aria-hidden="true">${done ? '✓' : primary ? '◆' : '◇'}</i><span>${text}</span>${count}${meter}
      </div>`;
    }).join('');
    this.setHtml('obj', this.e.obj, html);
  }

  radio(text) {
    this.e.radioText.textContent = text;
    this.e.radio.classList.add('on');
    this.radioT = 5.4;
  }

  toast(text) {
    this.e.toast.textContent = text;
    this.e.toast.classList.add('on');
    this.toastT = 2.4;
  }

  salute(text) {
    this.e.salute.textContent = `「${text}」`;
    this.e.salute.classList.remove('on');
    void this.e.salute.offsetWidth;
    this.e.salute.classList.add('on');
    this.saluteT = 2.1;
  }

  tip(text) {
    this.e.tip.textContent = '提示：' + text;
    this.e.tip.classList.add('on');
    this.tipT = 7.2;
  }

  banner(a, b) {
    this.e.bannerA.textContent = a;
    this.e.bannerB.textContent = b || '';
    this.e.banner.classList.remove('on');
    void this.e.banner.offsetWidth;
    this.e.banner.classList.add('on');
    this.bannerT = 3.2;
  }

  pickup(text, color = '#fff') {
    const node = el('div', 'feed-item', text);
    node.style.borderLeftColor = color;
    this.e.feed.prepend(node);
    this.feedItems.unshift({ node, t: 3.6 });
    while (this.feedItems.length > 6) {
      const it = this.feedItems.pop();
      it.node.remove();
    }
  }

  hitMarker(weak, killed) {
    const h = this.e.hitm;
    h.className = 'hitm on' + (killed ? ' kill' : weak ? ' weak' : '');
    this.hitT = killed ? 0.24 : 0.13;
  }

  hurt(red) {
    this.hurtT = red ? 0.52 : 0.24;
    this.e.hurt.classList.toggle('red', !!red);
  }

  shieldFlash() {
    this.shieldFlashT = 0.45;
  }

  damageFrom(angle) {
    const node = el('div', 'dmgdir', '<i></i>');
    node.style.transform = `rotate(${(angle * 180) / Math.PI}deg)`;
    this.e.dmgdirs.appendChild(node);
    this.dirs.push({ node, t: 1.1 });
    if (this.dirs.length > 6) {
      const d = this.dirs.shift();
      d.node.remove();
    }
  }

  // 漂浮 3D 伤害数字
  dmgNum(x, y, z, val, style = 'norm') {
    if (!this.G.showDmgNums) return;
    if (typeof val === 'number' ? val <= 0 : !val) return;
    let slot = null;
    for (const d of this.dmgPool) {
      if (d.t <= 0) { slot = d; break; }
    }
    if (!slot) {
      if (this.dmgPool.length < 24) {
        const node = el('div', 'dnum');
        this.e.dmgnums.appendChild(node);
        slot = { node, x: 0, y: 0, z: 0, vx: 0, vy: 0, t: 0, max: 0.7 };
        this.dmgPool.push(slot);
      } else {
        slot = this.dmgPool[0];
      }
    }
    const isBig = style === 'thermal' || style === 'armorBreak';
    slot.x = x + (Math.random() - 0.5) * 0.45;
    slot.y = y + 0.2 + Math.random() * 0.3;
    slot.z = z + (Math.random() - 0.5) * 0.45;
    slot.vx = (Math.random() - 0.5) * 0.6;
    slot.vy = isBig ? 2.1 : style === 'weak' ? 1.8 : 1.3;
    slot.t = isBig ? 1.15 : style === 'weak' ? 0.78 : 0.58;
    slot.max = slot.t;
    slot.node.textContent = style === 'weak' ? `${val}!` : String(val);
    slot.node.className = 'dnum ' + style;
  }

  // ---------- 实时全息洞穴雷达 ----------
  drawRadar(expanded) {
    const G = this.G;
    const w = G.world;
    const p = G.player;
    const m = G.mission;
    const cv = this.e.radarCv;
    const ctx = this.rctx;
    const wantSz = expanded ? 276 : 136;
    if (cv.width !== wantSz) {
      cv.width = wantSz;
      cv.height = wantSz;
    }
    const S = wantSz;
    const half = S * 0.5;
    const range = expanded ? 56 : 32; // 米
    const scale = (half - 8) / range;

    // 圆形外部完全透明（彻底消除旧版不透明方形黑框遮挡洞穴右上视野！）
    ctx.clearRect(0, 0, S, S);

    // 圆形裁切 + 现代战争硬朗中性炭灰透明雷达底（零荧光蓝青）
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    const grad = ctx.createRadialGradient(half, half, 4, half, half, half - 2);
    if (expanded) {
      grad.addColorStop(0, 'rgba(11, 13, 15, 0.62)');
      grad.addColorStop(1, 'rgba(13, 15, 18, 0.76)');
    } else {
      grad.addColorStop(0, 'rgba(10, 12, 14, 0.24)');
      grad.addColorStop(1, 'rgba(12, 14, 16, 0.44)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    // 扫描已探索洞穴切片（以玩家高度为基准 ±2m 检测通道空腔）
    const cs = Math.cos(p.yaw), sn = Math.sin(p.yaw);
    const toMap = (wx, wz) => {
      const dx = wx - p.pos.x, dz = wz - p.pos.z;
      // 玩家朝向 (-sin(yaw), -cos(yaw)) 映射为屏幕上方 (-Y)；右向量 (cos(yaw), -sin(yaw)) 映射为 (+X)
      const rx = dx * cs - dz * sn;
      const fy = -dx * sn - dz * cs;
      return [half + rx * scale, half - fy * scale];
    };

    const step = expanded ? 3 : 2;
    const py = clamp(p.pos.y + 1.0, 2, w.H - 2);
    const px0 = Math.max(2, Math.floor((p.pos.x - range) / step) * step);
    const px1 = Math.min(w.W - 2, Math.ceil((p.pos.x + range) / step) * step);
    const pz0 = Math.max(2, Math.floor((p.pos.z - range) / step) * step);
    const pz1 = Math.min(w.D - 2, Math.ceil((p.pos.z + range) / step) * step);
    const cell = Math.max(2.6, step * scale * 1.15);

    for (let z = pz0; z <= pz1; z += step) {
      const mz = (z >> 1) * w.mapW;
      for (let x = px0; x <= px1; x += step) {
        if (!w.explored[mz + (x >> 1)]) continue;
        const d0 = w.sample(x, py, z);
        const [mx, my] = toMap(x, z);
        if (mx < -4 || my < -4 || mx > S + 4 || my > S + 4) continue;
        if (d0 < 0) {
          ctx.fillStyle = 'rgba(218, 224, 230, 0.22)';
          ctx.fillRect(mx - cell * 0.5, my - cell * 0.5, cell, cell);
        } else if (w.sample(x, py + 4, z) < 0 || w.sample(x, py - 4, z) < 0) {
          ctx.fillStyle = 'rgba(155, 164, 174, 0.11)';
          ctx.fillRect(mx - cell * 0.5, my - cell * 0.5, cell, cell);
        }
      }
    }

    // 探索辅助：已探索主脉隧道脊线 + 终末宝库 / Boss 厅 / 隐秘宝窟轮廓 + 压实土门控 + 钻机薄岩捷径
    const isExploredAt = (wx, wz) => {
      const ix = clamp(wx >> 1, 0, w.mapW - 1);
      const iz = clamp(wz >> 1, 0, w.mapD - 1);
      return !!w.explored[iz * w.mapW + ix];
    };

    if (G.gen) {
      // 1) 已探索主通道脊线（青亮色细线，快速识别洞穴主脉方向）
      if (G.gen.tunnels) {
        ctx.lineWidth = expanded ? 1.5 : 1.1;
        for (const t of G.gen.tunnels) {
          if (!t.pts || t.pts.length < 2) continue;
          const anyExp = t.pts.some((pt) => isExploredAt(pt.x, pt.z));
          if (!anyExp) continue;
          ctx.strokeStyle = t.kind === 'loop' ? 'rgba(145, 205, 120, 0.30)' : 'rgba(235, 240, 244, 0.34)';
          ctx.beginPath();
          for (let i = 0; i < t.pts.length; i++) {
            const [tx, ty] = toMap(t.pts[i].x, t.pts[i].z);
            if (i === 0) ctx.moveTo(tx, ty); else ctx.lineTo(tx, ty);
          }
          ctx.stroke();
        }
      }

      // 2) 终末大教堂宝库 / Boss 竞技场 / 隐秘宝藏窟分色轮廓圈
      if (G.gen.rooms) {
        for (const r of G.gen.rooms) {
          if (r.role !== 'vault' && r.role !== 'arena' && r.role !== 'pocket') continue;
          const seen = isExploredAt(r.x, r.z) || (expanded && Math.hypot(r.x - p.pos.x, r.z - p.pos.z) < range * 1.05);
          if (!seen) continue;
          const [rx, ry] = toMap(r.x, r.z);
          const radPx = Math.max(6, Math.min(r.rx, r.rz) * 0.85 * scale);
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = expanded ? 1.8 : 1.3;
          ctx.strokeStyle = r.role === 'arena'
            ? 'rgba(255, 88, 130, 0.82)'
            : r.role === 'vault'
              ? 'rgba(62, 245, 255, 0.84)'
              : 'rgba(255, 132, 212, 0.78)';
          ctx.fillStyle = r.role === 'arena'
            ? 'rgba(255, 70, 110, 0.08)'
            : r.role === 'vault'
              ? 'rgba(62, 245, 255, 0.08)'
              : 'rgba(255, 132, 212, 0.08)';
          ctx.beginPath();
          ctx.arc(rx, ry, radPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          if (expanded) {
            ctx.setLineDash([]);
            ctx.font = 'bold 9px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = r.role === 'arena' ? '#ff7c9c' : r.role === 'vault' ? '#7ff6ff' : '#ffa6e0';
            ctx.fillText(r.role === 'arena' ? 'BOSS厅' : r.role === 'vault' ? '终末宝库' : '宝藏窟', rx, ry - radPx - 3);
          }
          ctx.restore();
        }
      }

      // 3) 钻机薄岩捷径虚线（按 Tab 广域扫描时高亮，提示钻机手直线打穿做撤离高速路！）
      if (expanded && G.gen.affordanceSlots && G.gen.affordanceSlots.drillerShortcuts) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(255, 168, 72, 0.76)';
        ctx.lineWidth = 1.6;
        for (const sc of G.gen.affordanceSlots.drillerShortcuts) {
          if (sc.used) continue;
          if (!isExploredAt(sc.ax, sc.az) && !isExploredAt(sc.bx, sc.bz)) continue;
          const [ax, ay] = toMap(sc.ax, sc.az);
          const [bx, by] = toMap(sc.bx, sc.bz);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4) 章节压实土门控（暖棕琥珀菱形路标：未挖穿且附近已探索/声呐扫到即醒目显示！）
      if (G.gen.dirtPlugs) {
        for (const dp of G.gen.dirtPlugs) {
          if (dp.cleared) continue;
          // 实时复核压实土是否已被玩家挖穿
          if (w.matAt(dp.x, dp.y, dp.z) !== MAT.DIRT && w.matAt(dp.x, dp.y + 0.6, dp.z) !== MAT.DIRT) {
            dp.cleared = true;
            continue;
          }
          const dDist = Math.hypot(dp.x - p.pos.x, dp.z - p.pos.z);
          if (!isExploredAt(dp.x, dp.z) && dDist > (expanded ? 42 : 24) && !G.scanWave.active) continue;
          const [dx, dy] = toMap(dp.x, dp.z);
          if (dx < 2 || dy < 2 || dx > S - 2 || dy > S - 2) continue;
          const sz = expanded ? 5.2 : 4.0;
          ctx.save();
          ctx.translate(dx, dy);
          ctx.rotate(Math.PI * 0.25);
          ctx.fillStyle = dp.isBossGate ? '#ff8b42' : '#d98c45';
          ctx.strokeStyle = '#ffe5b0';
          ctx.lineWidth = 1.2;
          ctx.fillRect(-sz * 0.65, -sz * 0.65, sz * 1.3, sz * 1.3);
          ctx.strokeRect(-sz * 0.65, -sz * 0.65, sz * 1.3, sz * 1.3);
          ctx.restore();
          if (expanded) {
            ctx.font = 'bold 8.5px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#f5ba78';
            ctx.fillText('土墙', dx, dy - 7);
          }
        }
      }
    }

    // 同心距离圈、十字准线与军用战术外框刻度（锐白低噪单色风）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    for (const frac of [0.35, 0.7]) {
      ctx.beginPath();
      ctx.arc(half, half, (half - 3) * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(half, 5); ctx.lineTo(half, S - 5);
    ctx.moveTo(5, half); ctx.lineTo(S - 5, half);
    ctx.stroke();
    ctx.strokeStyle = expanded ? 'rgba(242, 245, 248, 0.74)' : 'rgba(242, 245, 248, 0.42)';
    ctx.lineWidth = expanded ? 1.8 : 1.25;
    ctx.beginPath();
    ctx.arc(half, half, half - 2.5, 0, Math.PI * 2);
    ctx.stroke();
    // 4 方向外缘战术短刻度
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(half, 2); ctx.lineTo(half, 8);
    ctx.moveTo(half, S - 2); ctx.lineTo(half, S - 8);
    ctx.moveTo(2, half); ctx.lineTo(8, half);
    ctx.moveTo(S - 2, half); ctx.lineTo(S - 8, half);
    ctx.stroke();

    // 声呐脉冲扩散环
    if (G.scanWave.active) {
      const rr = G.scanWave.t / G.scanWave.dur * G.scanWave.maxR * scale;
      ctx.strokeStyle = `rgba(240, 244, 248, ${(1 - G.scanWave.t / G.scanWave.dur) * 0.85})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(half, half, rr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 撤离绿色导航信标连线
    if (m.beacons.length) {
      ctx.strokeStyle = 'rgba(125, 255, 176, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < m.beacons.length; i++) {
        const [bx, by] = toMap(m.beacons[i].x, m.beacons[i].z);
        if (i === 0) ctx.moveTo(bx, by); else ctx.lineTo(bx, by);
      }
      const [pxPod, pyPod] = toMap(m.pod.x, m.pod.z);
      ctx.lineTo(pxPod, pyPod);
      ctx.stroke();
    }

    const dot = (wx, wy, wz, col, rad, clampEdge = false) => {
      let [mx, my] = toMap(wx, wz);
      const dx = mx - half, dy = my - half, dl = Math.hypot(dx, dy);
      const maxR = half - 6;
      if (dl > maxR) {
        if (!clampEdge) return;
        mx = half + (dx / dl) * maxR;
        my = half + (dy / dl) * maxR;
      }
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(mx, my, rad, 0, Math.PI * 2);
      ctx.fill();
      // 高度差微标（高处上方白点 / 低处下方暗点）
      if (wy !== null && Math.abs(wy - p.pos.y) > 4.5) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(mx - 1, my + (wy > p.pos.y ? -rad - 2.5 : rad + 1.2), 2, 1.8);
      }
    };

    // 已扫描矿脉
    for (const mk of m.markers) dot(mk.x, mk.y, mk.z, mk.color, mk.kind === 'ping' ? 3.2 : 2.1);
    // 任务目标（蛋/耀晶/茧）
    for (const o of m.objMarkers) dot(o.x, o.y, o.z, o.color, 3.6, true);
    for (const it of m.eggItems) dot(it.x, it.y, it.z, it.kind === 'aquarq' ? '#42f0ff' : '#ffe066', 3.4, true);
    // 战利品甲虫
    for (const lb of m.lootbugs) if (!lb.dead) dot(lb.x, lb.y, lb.z, lb.golden ? '#ffe066' : '#a8b0c0', 1.8);
    // 敌人红点
    for (const en of G.enemies.list) {
      if (en.dead || en.state === 'burrow') continue;
      dot(
        en.pos.x, en.pos.y, en.pos.z,
        en.boss ? '#ff3a2a' : en.def.golden ? '#ffe066' : en.def.detonator ? '#ff7a1a' : en.type === 'warden' ? '#ff6ad5' : '#ff5a4a',
        en.boss ? 4.8 : en.def.detonator ? 4.2 : en.def.cost >= 10 ? 3.0 : 1.9,
        en.boss || en.def.detonator
      );
    }
    // 补给仓 / 矿骡 / 博斯科 / 空降舱
    for (const r of m.resupplies) if (r.uses > 0) dot(r.x, r.y, r.z, '#7dffb0', 3.2, false);
    dot(m.pod.x, m.pod.y, m.pod.z, m.state === 'extract' || m.state === 'pod' ? '#7dffb0' : '#ffd27a', 3.8, m.state === 'extract' || m.state === 'pod');
    dot(m.mule.x, m.mule.y, m.mule.z, '#58e6ff', 3.4, true);
    if (G.bosco) dot(G.bosco.pos.x, G.bosco.pos.y, G.bosco.pos.z, '#b8f4ff', 2.6, false);
    if (G.squad) {
      for (const sm of G.squad.members) {
        dot(sm.pos.x, sm.pos.y, sm.pos.z, sm.downed ? '#ff3a2a' : sm.color, sm.downed ? 4.2 : 3.4, true);
      }
    }

    // 玩家视野扇形 + 中心锐白战术三角（MW 风格）
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(half, half);
    ctx.arc(half, half, 24, -Math.PI * 0.5 - 0.52, -Math.PI * 0.5 + 0.52);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(half, half - 6);
    ctx.lineTo(half - 4.2, half + 4.2);
    ctx.lineTo(half, half + 2);
    ctx.lineTo(half + 4.2, half + 4.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  update(dt) {
    const G = this.G;
    const p = G.player;
    const m = G.mission;
    const ws = G.weapons;
    const e = this.e;
    if (!p || !m || !ws) return;

    // 生命 / 护盾
    const hp = Math.max(0, Math.ceil(p.hp)), sh = Math.ceil(p.shield);
    if (this.set('hp', e.hv, `${hp} / ${p.maxHp}`)) e.hpBar.style.width = `${clamp((p.hp / p.maxHp) * 100, 0, 100)}%`;
    if (this.set('sh', e.sv, `${sh} / ${p.maxShield}`)) e.shieldBar.style.width = `${clamp((p.shield / p.maxShield) * 100, 0, 100)}%`;
    const low = p.hp / p.maxHp < 0.35 && !p.dead;
    e.hpBar.parentElement.classList.toggle('low', low);
    e.vignette.style.opacity = low ? 0.52 + 0.32 * Math.sin(G.time * 6) : 0;
    if (this.hurtT > 0) {
      this.hurtT -= dt;
      e.hurt.style.opacity = clamp(this.hurtT * 2.2, 0, 1);
    } else e.hurt.style.opacity = 0;
    if (this.shieldFlashT > 0) {
      this.shieldFlashT -= dt;
      e.fxShield.style.opacity = clamp(this.shieldFlashT * 1.9, 0, 0.75);
    } else e.fxShield.style.opacity = 0;
    e.fxDome.style.opacity = m.inShield ? 0.55 : 0;
    e.fxWeb.style.opacity = clamp(p.webT * 0.5, 0, 0.72);

    for (let i = this.dirs.length - 1; i >= 0; i--) {
      const d = this.dirs[i];
      d.t -= dt;
      d.node.style.opacity = clamp(d.t, 0, 1);
      if (d.t <= 0) { d.node.remove(); this.dirs.splice(i, 1); }
    }

    // 任务计时与节奏状态条（计时器 + 目标时长 + 四阶段虫潮/休整遥测）
    const secTotal = Math.max(0, Math.floor(G.time || 0));
    const clockStr = `${String(Math.floor(secTotal / 60)).padStart(2, '0')}:${String(secTotal % 60).padStart(2, '0')}`;
    this.set('mcTime', e.mcTime, clockStr);
    const tMin = m.spec?.targetMin || [6, 9];
    this.set('mcPar', e.mcPar, `目标 ${tMin[0]}-${tMin[1]}m`);
    e.mcPar.classList.toggle('over', secTotal > tMin[1] * 60);
    this.set('mcHz', e.mcHz, `HAZ ${m.hazard?.level || 2} · ${m.spec?.name || '中'}`);
    if (G.director && G.director.getTelemetry) {
      const tel = G.director.getTelemetry();
      const clsStr = `pace-strip ${tel.tone || 'explore'}`;
      if (this.cache.paceCls !== clsStr) {
        this.cache.paceCls = clsStr;
        e.pace.className = clsStr;
      }
      this.set('paceLab', e.paceLab, tel.label);
      this.set('paceDet', e.paceDet, tel.detail);
      if (tel.progress >= 0) {
        e.paceBar.style.display = 'block';
        e.paceFill.style.width = `${Math.round(clamp(tel.progress, 0, 1) * 100)}%`;
      } else {
        e.paceBar.style.display = 'none';
      }
    }

    // 任务词缀 & 啤酒加成小标签
    let tagHtml = '';
    if (m.mutator && m.mutator.id !== 'none') {
      tagHtml += `<em class="otag" style="color:${m.mutator.color};border-color:${m.mutator.color}55">${m.mutator.name}</em>`;
    }
    if (G.missionBeer) {
      tagHtml += `<em class="otag" style="color:${G.missionBeer.color};border-color:${G.missionBeer.color}55">${G.missionBeer.tag}</em>`;
    }
    this.setHtml('objTags', e.objTags, tagHtml);

    // 职业 3D PBR 矮人半身像徽章
    const cls = CLASSES[p.clsId];
    const portUrl = G.thumbs ? G.thumbs.classPortrait(p.clsId) : '';
    const portHtml = portUrl
      ? `<img class="cls-thumb" src="${portUrl}" alt="" style="--c:${cls.color}">`
      : `<span style="color:${cls.color}">${cls.name[0]}</span>`;
    this.setHtml('badge', e.badge, portHtml);
    e.badge.style.setProperty('--c', cls.color);
    const lv = G.save.classes[p.clsId].level;
    this.set('lv', e.badgeLv, `LV.${lv}`);

    // 四人小队名册 或 单人 BOSCO 状态条（无不透明底板，紧贴边缘悬浮）
    if (G.squad && G.squad.members.length > 0) {
      e.bosco.style.display = 'none';
      e.squad.style.display = 'flex';
      const rows = G.squad.members.map((sm) => {
        const hpP = clamp(Math.round((sm.hp / Math.max(1, sm.maxHp)) * 100), 0, 100);
        const shP = clamp(Math.round((sm.shield / Math.max(1, sm.maxShield)) * 100), 0, 100);
        const tag = sm.downed ? '<em class="sq-down">倒地求救</em>' : `<em class="sq-role">${sm.roleText}</em>`;
        const badge = sm.isBot ? '<u class="sq-ai">AI</u>' : '<u class="sq-live">联机</u>';
        const avaUrl = G.thumbs ? G.thumbs.classPortrait(sm.clsId) : '';
        const avaHtml = avaUrl ? `<img class="cls-thumb" src="${avaUrl}" alt="">` : '';
        return `<div class="sq-card ${sm.downed ? 'down' : ''}" style="--sc:${sm.color}">
          <div class="sq-ava">${avaHtml}</div>
          <div class="sq-info">
            <div class="sq-top"><b>${sm.name}</b>${badge}${tag}</div>
            <div class="sq-bars">
              <div class="sq-bar sh"><i style="width:${shP}%"></i></div>
              <div class="sq-bar hp"><i style="width:${hpP}%"></i></div>
            </div>
          </div>
        </div>`;
      }).join('');
      this.setHtml('squad', e.squad, rows);
    } else if (G.bosco) {
      e.squad.style.display = 'none';
      e.bosco.style.display = 'flex';
      const b = G.bosco;
      let revPips = '';
      for (let i = 0; i < b.maxRevives; i++) revPips += `<i class="${i < b.revives ? 'on' : ''}"></i>`;
      const rk = b.rocketCd <= 0 ? '<span class="br-rdy">火箭就绪</span>' : `<span class="br-cd">火箭 ${Math.ceil(b.rocketCd)}s</span>`;
      this.setHtml(
        'bosco',
        e.bosco,
        `<span class="b-ico">${ICONS.bosco}</span><b>岩蜂 X-17</b><span class="b-st">${b.statusText}</span>${rk}<span class="b-rev" title="剩余救援次数">${revPips}</span>`
      );
    } else {
      e.squad.style.display = 'none';
      e.bosco.style.display = 'none';
    }

    // 武器读数（弹匣/备弹分层排版）
    const h = ws.hud();
    this.set('wname', e.wname, h.name);
    const ammoHtml = h.main.includes('/')
      ? (() => { const [a, b] = h.main.split('/'); return `<span class="am-cur">${a.trim()}</span><span class="am-sep">/</span><span class="am-res">${b.trim()}</span>`; })()
      : `<span class="am-cur">${h.main}</span>`;
    this.setHtml('ammo', e.ammo, ammoHtml);
    this.set('wsub', e.wsub, h.sub);
    e.ammo.classList.toggle('reload', h.reloading || h.over);
    if (h.heatFrac >= 0) {
      e.wheat.classList.add('on');
      e.wheatBar.style.width = `${Math.round(h.heatFrac * 100)}%`;
      e.wheatBar.classList.toggle('over', h.over || h.heatFrac > 0.78);
    } else {
      e.wheat.classList.remove('on');
    }

    let slotsHtml = '';
    for (let i = 0; i < ws.slots.length; i++) {
      const s = ws.slots[i];
      const pBar = i === 0 ? `<u class="pwr ${h.powerReady ? 'rdy' : ''}" style="width:${Math.round(h.powerFrac * 100)}%"></u>` : '';
      slotsHtml += `<div class="slot ${i === ws.cur ? 'on' : ''}" data-slot="${i}"><b>${i + 1}</b>${icon(s.def.icon || s.id)}${pBar}</div>`;
    }
    this.setHtml('slots', e.slots, slotsHtml);

    const flareMax = p.stats.flareMax;
    const fPct = p.flares < flareMax ? Math.round(p.flareCharge * 100) : 100;
    const muteTag = G.audio.muted ? `<div class="ex muted-tag"><b>M</b> 静音</div>` : '';
    const nitraReady = m.nitra >= 80 ? ' ready' : '';
    this.setHtml(
      'extras',
      e.extras,
      `<div class="ex"><b>G</b> 手雷 ${p.grenades}</div>` +
      `<div class="ex"><b>F</b> 照明 ${p.flares}/${flareMax}${p.flares < flareMax ? `<u class="fbar" style="width:${fPct}%"></u>` : ''}</div>` +
      `<div class="ex${nitraReady}"><b>X</b> 补给 80</div>` +
      `<div class="ex"><b>T</b> 标记</div>` +
      muteTag
    );

    if (p.carry) {
      e.carry.classList.add('on');
      this.set('carry', e.carry, `携带：${p.carry.kind === 'aquarq' ? '耀晶核' : '异虫卵'} · 左键抛投 · 右键放下 · 运回矿骡`);
    } else e.carry.classList.remove('on');

    // 资源（多面晶矿 SVG 图标）
    let res = `<div class="res-row"><span style="color:${RES.nitra.color}">${mineralIcon(RES.nitra.color)}硝晶</span><b>${m.nitra}</b></div>`;
    const bp = p.backpack;
    const bank = m.banked;
    const show = (k, label) => {
      if (bp[k] > 0 || bank[k] > 0) {
        res += `<div class="res-row"><span style="color:${RES[k].color}">${mineralIcon(RES[k].color)}${label}</span><b>${bank[k]}${bp[k] > 0 ? ` <em>+${bp[k]}</em>` : ''}</b></div>`;
      }
    };
    show('morkite', '墨晶');
    show('gold', '黄金');
    show('croppa', '翠矿');
    show('enor', '紫珍珠');
    show('jadiz', '黄玉');
    show('magnite', '赤铁');
    show('bitter', '苦晶');
    this.setHtml('res', e.res, res);

    // 动态准星 + 换弹弧
    const gap = Math.round(5 + ws.spreadVis * 0.72);
    e.chL.style.left = `${-gap - 9}px`;
    e.chR.style.left = `${gap}px`;
    e.chT.style.top = `${-gap - 9}px`;
    e.chB.style.top = `${gap}px`;
    if (h.reloading) {
      e.chArcSvg.style.opacity = '1';
      const circ = 113.1;
      e.chArc.style.strokeDashoffset = String(circ * (1 - clamp(h.reloadFrac, 0, 1)));
    } else {
      e.chArcSvg.style.opacity = '0';
    }

    // 罗盘（使用 .cp-card 彻底杜绝与菜单 .card 的 CSS 冲突！）
    const heading = (((-p.yaw * 180) / Math.PI) % 360 + 360) % 360;
    const W = 520;
    const items = [];
    const cards = [['北', 0], ['东', 90], ['南', 180], ['西', 270]];
    for (const [name, deg] of cards) items.push({ rel: wrap180(deg - heading), text: name, cls: 'cp-card' });
    for (let d = 0; d < 360; d += 30) if (d % 90 !== 0) items.push({ rel: wrap180(d - heading), text: d % 45 === 0 ? '·' : '|', cls: 'tick' });
    for (const c of m.compass()) {
      const th = (Math.atan2(c.x - p.pos.x, -(c.z - p.pos.z)) * 180) / Math.PI;
      const rel = wrap180(th - heading);
      items.push({ rel, text: c.icon, cls: 'mk', color: c.color, label: c.label, dist: Math.round(Math.hypot(c.x - p.pos.x, c.z - p.pos.z)) });
    }
    while (this.compassPool.length < items.length) {
      const n = el('div', 'cp');
      e.strip.appendChild(n);
      this.compassPool.push(n);
    }
    for (let i = 0; i < this.compassPool.length; i++) {
      const n = this.compassPool[i];
      const it = items[i];
      if (!it) { n.style.display = 'none'; continue; }
      // 方位字与刻度超出视野时自然隐藏，仅任务/矿骡图标吸附在罗盘边缘
      if (it.cls !== 'mk' && Math.abs(it.rel) > 100) {
        n.style.display = 'none';
        continue;
      }
      const off = clamp(it.rel / 104, -1, 1);
      n.style.display = 'flex';
      n.style.left = `${W / 2 + off * (W / 2 - 18)}px`;
      n.className = 'cp ' + it.cls + (Math.abs(it.rel) > 104 ? ' far' : '');
      n.textContent = it.text;
      n.style.color = it.color || '';
      n.title = it.label ? `${it.label} ${it.dist}m` : '';
    }
    const depth = Math.round((G.world.H - p.pos.y) * 4.2);
    this.set('depth', e.depth, `深度 ${depth} 米 · ${G.world.biome.name}`);

    // 全息雷达（按住 Tab > 0.25s 放大）
    if (G.input.down('Tab')) this.tabHold += dt;
    else this.tabHold = 0;
    const expanded = this.tabHold > 0.25;
    e.radar.classList.toggle('big', expanded);
    this.set('rmode', e.radarMode, expanded ? '青:通道 棕:土墙 红:Boss 蓝:宝库 橙虚线:捷径' : 'Tab 扫描');
    this.radarT -= dt;
    if (this.radarT <= 0) {
      this.radarT = expanded ? 0.06 : 0.1;
      this.drawRadar(expanded);
    }

    // 准星指向的敌人（Boss 已有顶部双血条，避免在脸上重复叠加小血条）
    const aim = G.enemies.aim;
    if (aim && !aim.dead && !aim.boss) {
      e.aim.classList.add('on');
      const flags = (aim.elite ? '精英 ' : '') + aim.name
        + (aim.frozen > 0 ? ' [冻结]' : aim.burn > 0 ? ' [灼烧]' : '')
        + (aim.armorType === 'unbreakable' ? ' [正面重盾]' : aim.armorBroken ? ' [已破甲]' : aim.buffedT > 0 ? ' [强化]' : '');
      this.set('aimName', e.aimName, flags);
      e.aimBar.style.width = `${clamp((aim.hp / aim.maxHp) * 100, 0, 100)}%`;
    } else e.aim.classList.remove('on');

    // Boss 双血条（生命 + 可击破重甲壳 + 阶段徽章）
    const boss = G.enemies.boss;
    if (boss && !boss.dead) {
      e.boss.classList.add('on');
      this.set('bossPhase', e.bossPhase, `P${boss.phaseNum || 1}`);
      const stTxt = boss.shell <= 0 ? ' · 重甲已破！全力输出' : boss.armorOff > 0 ? ' · 硬直！攻击弱点' : ' · 重甲护壳';
      this.set('bossName', e.bossName, boss.name + stTxt);
      e.bossBar.style.width = `${clamp((boss.hp / boss.maxHp) * 100, 0, 100)}%`;
      if (boss.maxShell > 0) {
        e.bossShell.style.display = 'block';
        e.bossShellBar.style.width = `${clamp((boss.shell / boss.maxShell) * 100, 0, 100)}%`;
      } else {
        e.bossShell.style.display = 'none';
      }
    } else e.boss.classList.remove('on');

    // 撤离倒计时 / 登舱（同步显示距撤离舱实时距离）
    if (m.state === 'extract' || m.state === 'pod') {
      e.countdown.classList.add('on');
      const s = Math.max(0, Math.ceil(m.countdown));
      const podDist = Math.round(Math.hypot(p.pos.x - m.pod.x, p.pos.z - m.pod.z));
      const timeTxt = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      this.set('cd', e.countdown, m.state === 'pod' && podDist <= 6 ? `撤离倒计时 ${timeTxt} · 立即登舱` : `撤离倒计时 ${timeTxt} · 距舱 ${podDist}m`);
      e.countdown.classList.toggle('urgent', s <= 15);
    } else e.countdown.classList.remove('on');
    if (m.state === 'pod' && m.boarding > 0) {
      e.board.classList.add('on');
      e.boardBar.style.width = `${clamp(m.boarding * 100, 0, 100)}%`;
    } else e.board.classList.remove('on');

    // 交互提示（同步高亮移动端交互按钮与补给就绪按钮）
    const pr = m.prompt();
    if (pr) {
      e.prompt.classList.add('on');
      this.set('prompt', e.prompt, pr);
    } else e.prompt.classList.remove('on');
    if (e.tcInteract) e.tcInteract.classList.toggle('ready', !!pr);
    if (e.tcSup) e.tcSup.classList.toggle('ready', m.nitra >= 80);

    // 文本计时
    if (this.radioT > 0) { this.radioT -= dt; if (this.radioT <= 0) e.radio.classList.remove('on'); }
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) e.toast.classList.remove('on'); }
    if (this.tipT > 0) { this.tipT -= dt; if (this.tipT <= 0) e.tip.classList.remove('on'); }
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) e.banner.classList.remove('on'); }
    if (this.saluteT > 0) { this.saluteT -= dt; if (this.saluteT <= 0) e.salute.classList.remove('on'); }
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) e.hitm.className = 'hitm'; }
    for (let i = this.feedItems.length - 1; i >= 0; i--) {
      const it = this.feedItems[i];
      it.t -= dt;
      if (it.t < 0.5) it.node.style.opacity = Math.max(0, it.t * 2);
      if (it.t <= 0) { it.node.remove(); this.feedItems.splice(i, 1); }
    }

    const sc = ws.scanCd > 0 ? `声呐冷却 ${Math.ceil(ws.scanCd)}s · V 敬礼` : 'Tab 声呐扫描 · T 激光标记 · V 战地敬礼';
    this.set('scan', e.scan, sc);

    // 3D 标记（含矿脉、任务目标与小队队友头顶标识/倒地求救信标）
    const cam = G.camera;
    const sw = window.innerWidth, shh = window.innerHeight;
    const list = m.markers.concat(m.objMarkers);
    if (G.squad) {
      for (const sm of G.squad.members) {
        const dAlly = sm.pos.distanceTo(p.pos);
        if (sm.downed || dAlly > 4.5) {
          list.push({
            x: sm.pos.x,
            y: sm.pos.y + (sm.downed ? 1.25 : 1.85),
            z: sm.pos.z,
            color: sm.downed ? '#ff4a3a' : sm.color,
            label: sm.downed ? `[救] ${sm.name}` : sm.name,
            kind: sm.downed ? 'obj' : 'ally',
          });
        }
      }
    }
    while (this.markerPool.length < list.length) {
      const n = el('div', 'marker', '<i></i><span></span>');
      e.markers.appendChild(n);
      this.markerPool.push(n);
    }
    for (let i = 0; i < this.markerPool.length; i++) {
      const n = this.markerPool[i];
      const mk = list[i];
      if (!mk) { n.style.display = 'none'; continue; }
      _v.set(mk.x, mk.y, mk.z);
      const dist = _v.distanceTo(cam.position);
      _v.project(cam);
      if (_v.z > 1 || _v.z < -1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05) {
        n.style.display = 'none';
        continue;
      }
      n.style.display = 'block';
      n.style.left = `${(_v.x * 0.5 + 0.5) * sw}px`;
      n.style.top = `${(-_v.y * 0.5 + 0.5) * shh}px`;
      n.style.opacity = clamp(1.2 - dist / 75, 0.4, 1);
      n.firstChild.style.background = mk.color;
      n.firstChild.style.boxShadow = `0 0 10px ${mk.color}`;
      n.lastChild.textContent = `${mk.label} ${Math.round(dist)}m`;
      n.className = 'marker ' + mk.kind;
    }

    // 漂浮伤害数字投影
    for (const d of this.dmgPool) {
      if (d.t <= 0) { d.node.style.display = 'none'; continue; }
      d.t -= dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy -= 1.8 * dt;
      _v.set(d.x, d.y, d.z);
      _v.project(cam);
      if (_v.z > 1 || _v.z < -1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05) {
        d.node.style.display = 'none';
        continue;
      }
      const k = clamp(d.t / d.max, 0, 1);
      d.node.style.display = 'block';
      d.node.style.left = `${(_v.x * 0.5 + 0.5) * sw}px`;
      d.node.style.top = `${(-_v.y * 0.5 + 0.5) * shh}px`;
      d.node.style.opacity = Math.min(1, k * 2.2);
    }
  }
}

function wrap180(d) {
  return (((d % 360) + 540) % 360) - 180;
}
