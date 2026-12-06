// HUD：目标、资源、罗盘、血量护盾、弹药、提示、标记、伤害指示
import * as THREE from 'three';
import { RES } from './materials.js';
import { CLASSES } from './data.js';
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
      <div class="dmgdirs"></div>
      <div class="markers"></div>
      <div class="hud-tl panel">
        <div class="obj-title">任务目标</div>
        <div class="obj-list"></div>
        <div class="res"></div>
      </div>
      <div class="compass"><div class="compass-strip"></div><div class="compass-tick"></div><div class="depth"></div></div>
      <div class="boss"><div class="boss-name"></div><div class="bar"><i></i></div></div>
      <div class="countdown"></div>
      <div class="board"><div class="board-label">正在登舱</div><div class="bar"><i></i></div></div>
      <div class="aim"><div class="aim-name"></div><div class="bar"><i></i></div></div>
      <div class="crosshair"><i class="ch-dot"></i><i class="ch-l"></i><i class="ch-r"></i><i class="ch-t"></i><i class="ch-b"></i><div class="hitm"></div></div>
      <div class="banner"><div class="banner-a"></div><div class="banner-b"></div></div>
      <div class="prompt"></div>
      <div class="toast"></div>
      <div class="tip"></div>
      <div class="radio"><b>任务控制</b><span></span></div>
      <div class="feed"></div>
      <div class="hud-bl panel">
        <div class="badge"><div class="badge-icon"></div><div class="badge-lv"></div></div>
        <div class="vitals">
          <div class="vrow"><span class="vlab">护盾</span><div class="bar shield"><i></i></div><span class="vnum sv"></span></div>
          <div class="vrow"><span class="vlab">生命</span><div class="bar hp"><i></i></div><span class="vnum hv"></span></div>
        </div>
      </div>
      <div class="hud-br panel">
        <div class="wname"></div>
        <div class="ammo"></div>
        <div class="wsub"></div>
        <div class="slots"></div>
        <div class="extras"></div>
      </div>
      <div class="carry">携带：异虫卵</div>
      <div class="scan"></div>
    `;
    const q = (s) => this.root.querySelector(s);
    this.e = {
      obj: q('.obj-list'), res: q('.res'), strip: q('.compass-strip'), depth: q('.depth'),
      boss: q('.boss'), bossName: q('.boss-name'), bossBar: q('.boss .bar i'),
      countdown: q('.countdown'), board: q('.board'), boardBar: q('.board .bar i'),
      aim: q('.aim'), aimName: q('.aim-name'), aimBar: q('.aim .bar i'),
      hitm: q('.hitm'), banner: q('.banner'), bannerA: q('.banner-a'), bannerB: q('.banner-b'),
      prompt: q('.prompt'), toast: q('.toast'), tip: q('.tip'), radio: q('.radio'), radioText: q('.radio span'),
      feed: q('.feed'), badge: q('.badge-icon'), badgeLv: q('.badge-lv'), shieldBar: q('.bar.shield i'), hpBar: q('.bar.hp i'),
      sv: q('.sv'), hv: q('.hv'), wname: q('.wname'), ammo: q('.ammo'), wsub: q('.wsub'), slots: q('.slots'), extras: q('.extras'),
      carry: q('.carry'), scan: q('.scan'), hurt: q('.hurt'), vignette: q('.vignette'), markers: q('.markers'), dmgdirs: q('.dmgdirs'),
      cross: q('.crosshair'),
    };
    this.cache = {};
    this.markerPool = [];
    this.compassPool = [];
    this.radioT = 0;
    this.toastT = 0;
    this.tipT = 0;
    this.bannerT = 0;
    this.hitT = 0;
    this.hurtT = 0;
    this.feedItems = [];
    this.dirs = [];
  }

  show(v) {
    this.root.style.display = v ? 'block' : 'none';
  }

  reset() {
    this.cache = {};
    this.e.feed.innerHTML = '';
    this.feedItems.length = 0;
    this.e.radio.classList.remove('on');
    this.e.toast.classList.remove('on');
    this.e.tip.classList.remove('on');
    this.e.banner.classList.remove('on');
    this.e.boss.classList.remove('on');
    this.e.board.classList.remove('on');
    this.e.countdown.classList.remove('on');
    this.e.dmgdirs.innerHTML = '';
    this.dirs.length = 0;
    this.e.hurt.style.opacity = 0;
    for (const m of this.markerPool) m.style.display = 'none';
    this.e.markers.innerHTML = '';
    this.markerPool.length = 0;
    this.e.strip.innerHTML = '';
    this.compassPool.length = 0;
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
    this.setHtml('obj', this.e.obj, lines.map((l) => `<div class="obj ${l.done ? 'done' : ''} ${l.warn ? 'warn' : ''}"><i>${l.done ? '✔' : l.primary ? '◆' : '◇'}</i>${l.text}</div>`).join(''));
  }

  radio(text) {
    this.e.radioText.textContent = text;
    this.e.radio.classList.add('on');
    this.radioT = 5.5;
  }

  toast(text) {
    this.e.toast.textContent = text;
    this.e.toast.classList.add('on');
    this.toastT = 2.4;
  }

  tip(text) {
    this.e.tip.textContent = '提示：' + text;
    this.e.tip.classList.add('on');
    this.tipT = 7;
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
    this.feedItems.unshift({ node, t: 3.5 });
    while (this.feedItems.length > 6) {
      const it = this.feedItems.pop();
      it.node.remove();
    }
  }

  hitMarker(weak, killed) {
    const h = this.e.hitm;
    h.className = 'hitm on' + (killed ? ' kill' : weak ? ' weak' : '');
    this.hitT = killed ? 0.22 : 0.12;
  }

  hurt(red) {
    this.hurtT = red ? 0.5 : 0.25;
    this.e.hurt.classList.toggle('red', !!red);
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
    e.vignette.style.opacity = low ? 0.55 + 0.35 * Math.sin(G.time * 6) : 0;
    if (this.hurtT > 0) {
      this.hurtT -= dt;
      e.hurt.style.opacity = clamp(this.hurtT * 2.4, 0, 1);
    } else e.hurt.style.opacity = 0;
    for (let i = this.dirs.length - 1; i >= 0; i--) {
      const d = this.dirs[i];
      d.t -= dt;
      d.node.style.opacity = clamp(d.t, 0, 1);
      if (d.t <= 0) {
        d.node.remove();
        this.dirs.splice(i, 1);
      }
    }

    // 职业徽章
    const cls = CLASSES[p.clsId];
    if (this.setHtml('badge', e.badge, `<span style="color:${cls.color}">${cls.name[0]}</span>`)) {
      /* 已更新 */
    }
    const lv = G.save.classes[p.clsId].level;
    this.set('lv', e.badgeLv, `Lv.${lv}`);

    // 武器
    const h = ws.hud();
    this.set('wname', e.wname, h.name);
    this.set('ammo', e.ammo, h.main);
    this.set('wsub', e.wsub, h.sub);
    e.ammo.classList.toggle('reload', h.reloading);
    let slotsHtml = '';
    for (let i = 0; i < ws.slots.length; i++) {
      const s = ws.slots[i];
      slotsHtml += `<div class="slot ${i === ws.cur ? 'on' : ''}"><b>${i + 1}</b>${s.def.icon || ''}</div>`;
    }
    this.setHtml('slots', e.slots, slotsHtml);
    this.setHtml('extras', e.extras, `<div class="ex"><b>G</b> 手雷 ${p.grenades}</div><div class="ex"><b>F</b> 照明弹 ${p.flares}</div><div class="ex"><b>X</b> 补给 80硝晶</div>`);
    e.carry.classList.toggle('on', !!p.carry);

    // 资源
    let res = `<div class="res-row"><span style="color:${RES.nitra.color}">◆ 硝晶</span><b>${m.nitra}</b></div>`;
    const bp = p.backpack;
    const bank = m.banked;
    const show = (k, label) => {
      if (bp[k] > 0 || bank[k] > 0) res += `<div class="res-row"><span style="color:${RES[k].color}">◆ ${label}</span><b>${bank[k]}${bp[k] > 0 ? ` <em>+${bp[k]}</em>` : ''}</b></div>`;
    };
    show('morkite', '墨晶');
    show('gold', '黄金');
    show('croppa', '翠矿');
    show('enor', '紫珍珠');
    show('jadiz', '黄玉');
    show('magnite', '赤铁');
    show('bitter', '苦晶');
    this.setHtml('res', e.res, res);

    // 罗盘
    const heading = ((-p.yaw * 180) / Math.PI % 360 + 360) % 360;
    const W = 560;
    const items = [];
    const cards = [['北', 0], ['东', 90], ['南', 180], ['西', 270]];
    for (const [name, deg] of cards) items.push({ rel: wrap180(deg - heading), text: name, cls: 'card' });
    for (let d = 0; d < 360; d += 45) if (d % 90 !== 0) items.push({ rel: wrap180(d - heading), text: '·', cls: 'tick' });
    for (const c of m.compass()) {
      const th = (Math.atan2(c.x - p.pos.x, -(c.z - p.pos.z)) * 180) / Math.PI;
      const rel = wrap180(th - heading);
      items.push({ rel, text: c.icon, cls: 'mk', color: c.color, label: c.label, dist: Math.hypot(c.x - p.pos.x, c.z - p.pos.z) });
    }
    while (this.compassPool.length < items.length) {
      const n = el('div', 'cp');
      e.strip.appendChild(n);
      this.compassPool.push(n);
    }
    for (let i = 0; i < this.compassPool.length; i++) {
      const n = this.compassPool[i];
      const it = items[i];
      if (!it) {
        n.style.display = 'none';
        continue;
      }
      const off = clamp(it.rel / 110, -1, 1);
      n.style.display = 'block';
      n.style.left = `${W / 2 + off * (W / 2 - 16)}px`;
      n.className = 'cp ' + it.cls + (Math.abs(it.rel) > 110 ? ' far' : '');
      n.textContent = it.text;
      n.style.color = it.color || '';
      n.title = it.label || '';
    }
    const depth = Math.round((G.world.H - p.pos.y) * 4.2);
    this.set('depth', e.depth, `深度 ${depth} 米`);

    // 准星指向的敌人
    const aim = G.enemies.aim;
    if (aim && !aim.dead) {
      e.aim.classList.add('on');
      this.set('aimName', e.aimName, (aim.elite ? '精英 ' : '') + aim.name);
      e.aimBar.style.width = `${clamp((aim.hp / aim.maxHp) * 100, 0, 100)}%`;
    } else e.aim.classList.remove('on');
    // Boss 血条
    const boss = G.enemies.boss;
    if (boss && !boss.dead) {
      e.boss.classList.add('on');
      this.set('bossName', e.bossName, boss.name + (boss.armorOff > 0 ? ' · 硬直！全力输出' : ''));
      e.bossBar.style.width = `${clamp((boss.hp / boss.maxHp) * 100, 0, 100)}%`;
    } else e.boss.classList.remove('on');

    // 撤离倒计时 / 登舱
    if (m.state === 'extract' || m.state === 'pod') {
      e.countdown.classList.add('on');
      const s = Math.max(0, Math.ceil(m.countdown));
      this.set('cd', e.countdown, `撤离倒计时 ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
      e.countdown.classList.toggle('urgent', s <= 10);
    } else e.countdown.classList.remove('on');
    if (m.state === 'pod' && m.boarding > 0) {
      e.board.classList.add('on');
      e.boardBar.style.width = `${clamp(m.boarding * 100, 0, 100)}%`;
    } else e.board.classList.remove('on');

    // 交互提示
    const pr = m.prompt();
    if (pr) {
      e.prompt.classList.add('on');
      this.set('prompt', e.prompt, pr);
    } else e.prompt.classList.remove('on');

    // 文本计时
    if (this.radioT > 0) {
      this.radioT -= dt;
      if (this.radioT <= 0) e.radio.classList.remove('on');
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) e.toast.classList.remove('on');
    }
    if (this.tipT > 0) {
      this.tipT -= dt;
      if (this.tipT <= 0) e.tip.classList.remove('on');
    }
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) e.banner.classList.remove('on');
    }
    if (this.hitT > 0) {
      this.hitT -= dt;
      if (this.hitT <= 0) e.hitm.className = 'hitm';
    }
    for (let i = this.feedItems.length - 1; i >= 0; i--) {
      const it = this.feedItems[i];
      it.t -= dt;
      if (it.t < 0.5) it.node.style.opacity = Math.max(0, it.t * 2);
      if (it.t <= 0) {
        it.node.remove();
        this.feedItems.splice(i, 1);
      }
    }
    // 扫描冷却
    const sc = ws.scanCd > 0 ? `扫描冷却 ${Math.ceil(ws.scanCd)}s` : 'Tab 地形扫描';
    this.set('scan', e.scan, sc);

    // 3D 标记
    const cam = G.camera;
    const w = window.innerWidth, hh = window.innerHeight;
    const list = m.markers.concat(m.objMarkers);
    while (this.markerPool.length < list.length) {
      const n = el('div', 'marker', '<i></i><span></span>');
      e.markers.appendChild(n);
      this.markerPool.push(n);
    }
    for (let i = 0; i < this.markerPool.length; i++) {
      const n = this.markerPool[i];
      const mk = list[i];
      if (!mk) {
        n.style.display = 'none';
        continue;
      }
      _v.set(mk.x, mk.y, mk.z);
      const dist = _v.distanceTo(cam.position);
      _v.project(cam);
      if (_v.z > 1 || _v.z < -1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05) {
        n.style.display = 'none';
        continue;
      }
      n.style.display = 'block';
      n.style.left = `${(_v.x * 0.5 + 0.5) * w}px`;
      n.style.top = `${(-_v.y * 0.5 + 0.5) * hh}px`;
      n.style.opacity = clamp(1.2 - dist / 70, 0.35, 1);
      n.firstChild.style.background = mk.color;
      n.firstChild.style.boxShadow = `0 0 10px ${mk.color}`;
      n.lastChild.textContent = `${mk.label} ${Math.round(dist)}m`;
      n.className = 'marker ' + mk.kind;
    }
  }
}

function wrap180(d) {
  d = ((d % 360) + 540) % 360 - 180;
  return d;
}
