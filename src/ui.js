// 菜单：标题 / 空间站主菜单（任务、升级、图鉴、设置）/ 加载 / 暂停 / 结算
import { CLASSES, CLASS_ORDER, MISSIONS, MISSION_ORDER, HAZARDS, UPGRADES, upgradeCost, xpForLevel, WEAPONS, ENEMIES, GRENADES } from './data.js';
import { BIOMES, BIOME_ORDER, RES, MAT, MAT_INFO } from './materials.js';
import { lengthSpec } from './worldgen.js';

const $ = (root, sel) => root.querySelector(sel);

export class UI {
  constructor(G, root) {
    this.G = G;
    this.root = root;
    this.el = document.createElement('div');
    this.el.className = 'ui';
    root.appendChild(this.el);
    this.tab = 'mission';
    this.sel = { ...G.save.last };
    this.upCls = 'all';
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.el.addEventListener('mouseover', (e) => {
      if (e.target.closest('button,.tab,.card,.chip')) this.G.audio.play('ui', { vol: 0.15, pitch: 1.4 });
    });
  }

  hideAll() {
    this.el.innerHTML = '';
    this.el.className = 'ui';
  }

  get visible() {
    return this.el.children.length > 0;
  }

  // ---------- 标题 ----------
  showTitle() {
    this.el.className = 'ui title';
    this.el.innerHTML = `
      <div class="title-wrap">
        <div class="logo-big"><span class="l1">深岩银河</span><span class="l2">网页版 · DEEP ROCK WEB</span></div>
        <div class="tagline">挖矿 · 战斗 · 撤离 —— 100% 可破坏的程序生成洞穴</div>
        <button class="btn big" data-act="hub">进入空间站</button>
        <div class="title-keys">
          <span><b>WASD</b> 移动</span><span><b>鼠标</b> 瞄准</span><span><b>1–5</b> 切换武器</span><span><b>E</b> 交互</span><span><b>Tab</b> 扫描</span><span><b>Esc</b> 暂停</span>
        </div>
        <div class="credit">致敬《Deep Rock Galactic》· 所有画面与音效均由程序实时生成</div>
      </div>`;
  }

  // ---------- 主菜单 ----------
  showHub(tab) {
    if (tab) this.tab = tab;
    this.el.className = 'ui hub';
    this.renderHub();
  }

  walletHtml() {
    const s = this.G.save;
    const m = s.minerals;
    return `<div class="wallet">
      <div class="w-item"><span style="color:${RES.gold.color}">◆</span> 金币 <b>${s.credits}</b></div>
      <div class="w-item"><span style="color:${RES.croppa.color}">◆</span> 翠矿 <b>${m.croppa}</b></div>
      <div class="w-item"><span style="color:${RES.enor.color}">◆</span> 紫珍珠 <b>${m.enor}</b></div>
      <div class="w-item"><span style="color:${RES.jadiz.color}">◆</span> 黄玉 <b>${m.jadiz}</b></div>
      <div class="w-item"><span style="color:${RES.magnite.color}">◆</span> 赤铁 <b>${m.magnite}</b></div>
    </div>`;
  }

  renderHub() {
    const s = this.G.save;
    const tabs = [
      ['mission', '任务终端', '⛏'],
      ['upgrade', '升级终端', '⬆'],
      ['codex', '图鉴', '▤'],
      ['settings', '设置', '⚙'],
    ];
    this.el.innerHTML = `
      <div class="hub-side">
        <div class="logo"><b>深岩银河</b><span>网页版</span></div>
        ${tabs.map(([id, name, icon]) => `<div class="tab ${this.tab === id ? 'on' : ''}" data-tab="${id}"><i>${icon}</i>${name}</div>`).join('')}
        ${this.walletHtml()}
        <div class="side-foot">
          <div>已完成任务 <b>${s.stats.successes}</b> / ${s.stats.missions}</div>
          <div>击杀异虫 <b>${s.stats.kills}</b></div>
          <div>最高危险等级 <b>${s.stats.bestHazard || '-'}</b></div>
        </div>
      </div>
      <div class="hub-main">${this.tabHtml()}</div>`;
  }

  tabHtml() {
    if (this.tab === 'mission') return this.missionHtml();
    if (this.tab === 'upgrade') return this.upgradeHtml();
    if (this.tab === 'codex') return this.codexHtml();
    return this.settingsHtml();
  }

  missionHtml() {
    const s = this.G.save;
    const sel = this.sel;
    const classes = CLASS_ORDER.map((id) => {
      const c = CLASSES[id];
      const cs = s.classes[id];
      const need = xpForLevel(cs.level);
      const weapons = c.slots.slice(1).map((w) => WEAPONS[w].name).join(' · ');
      return `<div class="card cls ${sel.cls === id ? 'on' : ''}" data-cls="${id}" style="--c:${c.color}">
        <div class="cls-head"><div class="cls-icon">${c.name[0]}</div><div><div class="cls-name">${c.name}</div><div class="cls-tag">${c.tag}</div></div><div class="cls-lv">Lv.${cs.level}</div></div>
        <div class="cls-desc">${c.desc}</div>
        <div class="stat-bars">${c.stats.map(([n, v]) => `<div class="sb"><span>${n}</span><div class="pips">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= v ? 'on' : ''}"></i>`).join('')}</div></div>`).join('')}</div>
        <div class="cls-w">${weapons}</div>
        <div class="xpbar"><i style="width:${Math.min(100, (cs.xp / need) * 100)}%"></i></div>
        <div class="xptext">经验 ${cs.xp} / ${need}</div>
      </div>`;
    }).join('');
    const missions = MISSION_ORDER.map((id) => {
      const m = MISSIONS[id];
      return `<div class="card mis ${sel.mission === id ? 'on' : ''}" data-mission="${id}"><div class="mis-icon">${m.icon}</div><div><div class="mis-name">${m.name}</div><div class="mis-desc">${m.desc}</div></div></div>`;
    }).join('');
    const biomes = BIOME_ORDER.map((id) => {
      const b = BIOMES[id];
      const col = '#' + b.rockA.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
      return `<div class="chip ${sel.biome === id ? 'on' : ''}" data-biome="${id}"><i style="background:linear-gradient(135deg,${col},#${b.rockC.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')})"></i>${b.name}</div>`;
    }).join('');
    const lengths = [1, 2, 3].map((l) => `<div class="chip ${sel.length === l ? 'on' : ''}" data-length="${l}">${lengthSpec(l).name}</div>`).join('');
    const hazards = HAZARDS.map((h) => `<div class="chip hz ${sel.hazard === h.level ? 'on' : ''}" data-hazard="${h.level}"><b>${h.level}</b> ${h.name}</div>`).join('');
    const hz = HAZARDS[sel.hazard - 1];
    const c = CLASSES[sel.cls];
    return `
      <div class="sec-title">选择职业</div>
      <div class="cards">${classes}</div>
      <div class="sec-title">任务简报</div>
      <div class="cards">${missions}</div>
      <div class="row">
        <div class="col"><div class="sec-title">群系</div><div class="chips">${biomes}</div></div>
        <div class="col"><div class="sec-title">长度</div><div class="chips">${lengths}</div></div>
        <div class="col"><div class="sec-title">危险等级</div><div class="chips">${hazards}</div></div>
      </div>
      <div class="summary">
        <div class="sum-text">
          <div class="sum-a"><b>${c.name}</b> · ${MISSIONS[sel.mission].name} · ${BIOMES[sel.biome].name} · ${lengthSpec(sel.length).name}度 · 危险 ${hz.level} ${hz.name}</div>
          <div class="sum-b">${MISSIONS[sel.mission].primary(lengthSpec(sel.length))} · 经验倍率 ×${hz.xp} · ${BIOMES[sel.biome].desc}</div>
        </div>
        <button class="btn big go" data-act="deploy">开始下矿</button>
      </div>`;
  }

  upgradeHtml() {
    const s = this.G.save;
    const tabs = [['all', '通用'], ...CLASS_ORDER.map((id) => [id, CLASSES[id].name])];
    const list = UPGRADES.filter((u) => u.cls === this.upCls);
    const cards = list.map((u) => {
      const tier = s.upgrades[u.id] || 0;
      const maxed = tier >= u.max;
      const cost = upgradeCost(u, tier);
      const lvNeed = u.cls === 'all' ? 1 : 1 + tier * 2;
      const lv = u.cls === 'all' ? 99 : s.classes[u.cls].level;
      const locked = lv < lvNeed;
      let afford = s.credits >= cost.gold;
      for (const k in cost.mins) if ((s.minerals[k] || 0) < cost.mins[k]) afford = false;
      const costHtml = maxed ? '<span class="maxed">已满级</span>' : `<span class="c-gold">◆ ${cost.gold}</span>` + Object.keys(cost.mins).map((k) => `<span style="color:${RES[k].color}">◆ ${RES[k].name} ${cost.mins[k]}</span>`).join('');
      return `<div class="card up ${maxed ? 'maxed' : ''}">
        <div class="up-icon">${u.icon}</div>
        <div class="up-body">
          <div class="up-name">${u.name}<span class="pips">${Array.from({ length: u.max }, (_, i) => `<i class="${i < tier ? 'on' : ''}"></i>`).join('')}</span></div>
          <div class="up-desc">${u.desc}</div>
          <div class="up-cost">${costHtml}</div>
        </div>
        <button class="btn sm" data-buy="${u.id}" ${maxed || locked || !afford ? 'disabled' : ''}>${maxed ? '✔' : locked ? `需 Lv.${lvNeed}` : '升级'}</button>
      </div>`;
    }).join('');
    return `
      <div class="sec-title">升级终端 <span class="sub">消耗金币与制作矿物强化装备</span></div>
      <div class="chips">${tabs.map(([id, n]) => `<div class="chip ${this.upCls === id ? 'on' : ''}" data-upcls="${id}">${n}</div>`).join('')}</div>
      <div class="ups">${cards}</div>`;
  }

  codexHtml() {
    const seen = this.G.save.seen;
    const enemies = Object.keys(ENEMIES).map((id) => {
      const e = ENEMIES[id];
      const known = !!seen[id];
      return `<div class="card cx ${known ? '' : 'unknown'}">
        <div class="cx-name">${known ? e.name : '？？？'}<span>${e.boss ? 'BOSS' : e.flying ? '飞行' : e.ranged ? '远程' : e.cost >= 10 ? '大型' : e.cost <= 0.5 ? '小型' : '中型'}</span></div>
        <div class="cx-desc">${known ? e.desc : '尚未遭遇。'}</div>
        ${known ? `<div class="cx-stats">生命 ${e.hp} · 伤害 ${e.dmg} · 速度 ${e.speed}</div><div class="cx-tip">对策：${e.tip}</div>` : ''}
      </div>`;
    }).join('');
    const mins = ['nitra', 'morkite', 'gold', 'redsugar', 'croppa', 'enor', 'jadiz', 'magnite', 'bitter'].map((k) => {
      const r = RES[k];
      return `<div class="card cx"><div class="cx-name"><i style="color:${r.color}">◆</i> ${r.name}</div><div class="cx-desc">${r.desc}</div></div>`;
    }).join('');
    return `
      <div class="sec-title">异虫图鉴 <span class="sub">遭遇过的异虫会记录在此</span></div>
      <div class="cxs">${enemies}</div>
      <div class="sec-title">矿物与资源</div>
      <div class="cxs">${mins}</div>
      <div class="sec-title">生存守则</div>
      <div class="card cx"><div class="cx-desc">
        1. 优先挖硝晶：80 硝晶可呼叫一次补给仓（X 键），补满弹药并回复一半生命。<br>
        2. 地形完全可破坏：被困住时，用十字镐（1 号键）挖出一条路。<br>
        3. 弱点伤害翻倍：绕到禁卫异虫背后，或趁无畏巨虫震地硬直时全力输出。<br>
        4. 矿物必须存入矿骡（E 键）才算数；任务失败时背包里的会全部丢失。<br>
        5. 撤离倒计时结束前必须进入撤离舱，否则会被留在星球上。
      </div></div>`;
  }

  settingsHtml() {
    const st = this.G.save.settings;
    const slider = (key, label, min, max, step, fmt) => `<div class="set-row"><label>${label}</label><input type="range" data-set="${key}" min="${min}" max="${max}" step="${step}" value="${st[key]}"><span class="set-val" data-val="${key}">${fmt(st[key])}</span></div>`;
    return `
      <div class="sec-title">设置</div>
      <div class="card set">
        ${slider('sens', '鼠标灵敏度', 0.2, 3, 0.05, (v) => v.toFixed(2))}
        ${slider('vol', '主音量', 0, 1, 0.05, (v) => Math.round(v * 100) + '%')}
        ${slider('music', '配乐音量', 0, 1, 0.05, (v) => Math.round(v * 100) + '%')}
        ${slider('fov', '视野 (FOV)', 60, 110, 1, (v) => v + '°')}
        ${slider('shake', '镜头震动', 0, 1.5, 0.1, (v) => Math.round(v * 100) + '%')}
        <div class="set-row"><label>画质</label><div class="chips">${[['low', '低'], ['med', '中'], ['high', '高']].map(([k, n]) => `<div class="chip ${st.quality === k ? 'on' : ''}" data-quality="${k}">${n}</div>`).join('')}</div></div>
        <div class="set-row"><label>反转 Y 轴</label><div class="chips"><div class="chip ${st.invertY ? 'on' : ''}" data-invert="1">开</div><div class="chip ${st.invertY ? '' : 'on'}" data-invert="0">关</div></div></div>
        <div class="set-row"><label>存档</label><button class="btn sm danger" data-act="reset">重置全部进度</button></div>
      </div>
      <div class="card cx"><div class="cx-desc">键位：WASD 移动 · 空格 跳跃 · Shift 冲刺 · 左键 使用 · 右键 副功能 · R 换弹 · 1–5 / 滚轮 切换武器 · Q 上一把 · V 十字镐 · G 手雷 · F 照明弹 · E 交互 · C 呼叫矿骡 · X 呼叫补给仓 · Tab 地形扫描 · Esc 暂停</div></div>`;
  }

  // ---------- 加载 ----------
  showLoading(text, frac = 0) {
    this.el.className = 'ui loading';
    this.el.innerHTML = `<div class="load-box"><div class="load-title">${text}</div><div class="load-bar"><i style="width:${Math.round(frac * 100)}%"></i></div><div class="load-tip">正在程序生成洞穴地形…</div></div>`;
  }

  setLoading(frac, text) {
    const bar = $(this.el, '.load-bar i');
    if (bar) bar.style.width = `${Math.round(frac * 100)}%`;
    if (text) {
      const t = $(this.el, '.load-title');
      if (t) t.textContent = text;
    }
  }

  // ---------- 暂停 ----------
  showPause() {
    const st = this.G.save.settings;
    this.el.className = 'ui pause';
    this.el.innerHTML = `
      <div class="pause-box">
        <div class="pause-title">已暂停</div>
        <div class="set-row"><label>鼠标灵敏度</label><input type="range" data-set="sens" min="0.2" max="3" step="0.05" value="${st.sens}"><span class="set-val" data-val="sens">${st.sens.toFixed(2)}</span></div>
        <div class="set-row"><label>主音量</label><input type="range" data-set="vol" min="0" max="1" step="0.05" value="${st.vol}"><span class="set-val" data-val="vol">${Math.round(st.vol * 100)}%</span></div>
        <div class="pause-btns">
          <button class="btn big" data-act="resume">继续任务</button>
          <button class="btn" data-act="abandon">放弃任务</button>
        </div>
        <div class="pause-hint">点击「继续任务」后鼠标将被重新锁定</div>
      </div>`;
  }

  // ---------- 结算 ----------
  showResults(r) {
    const s = this.G.save;
    const cs = s.classes[r.cls];
    const need = xpForLevel(cs.level);
    this.el.className = 'ui results ' + (r.success ? 'ok' : 'bad');
    const mm = Math.floor(r.time / 60), ss = Math.floor(r.time % 60);
    const lines = r.lines.map(([n, v, c]) => `<div class="r-line"><span style="color:${c}">${n}</span><b>${v}</b></div>`).join('');
    this.el.innerHTML = `
      <div class="res-box">
        <div class="res-title">${r.success ? '任务成功' : '任务失败'}</div>
        <div class="res-sub">${CLASSES[r.cls].name} · ${MISSIONS[r.type].name} · ${BIOMES[r.biome].name} · 危险 ${r.hazard.level} ${r.hazard.name}</div>
        <div class="res-grid">
          <div class="res-col">
            <div class="res-h">战报</div>
            <div class="r-line"><span>用时</span><b>${mm} 分 ${ss} 秒</b></div>
            <div class="r-line"><span>击杀异虫</span><b>${r.kills}</b></div>
            <div class="r-line"><span>开采矿物</span><b>${r.mined}</b></div>
            <div class="r-line"><span>化石</span><b>${r.fossils} / ${r.fossilTotal}</b></div>
          </div>
          <div class="res-col">
            <div class="res-h">收益</div>
            ${lines || '<div class="r-line"><span>无</span><b>—</b></div>'}
            <div class="r-line total"><span>金币</span><b>+${r.credits}</b></div>
          </div>
        </div>
        <div class="res-xp">
          <div class="xp-head"><span>${CLASSES[r.cls].name} Lv.${cs.level}</span><span>经验 +${r.xp}</span></div>
          <div class="xpbar"><i style="width:${Math.min(100, (cs.xp / need) * 100)}%"></i></div>
          <div class="xptext">${cs.xp} / ${need}${r.leveled ? `　<b>升级！</b>` : ''}</div>
        </div>
        <div class="res-btns">
          <button class="btn big" data-act="hub">返回空间站</button>
          <button class="btn" data-act="again">再来一次</button>
        </div>
      </div>`;
  }

  // ---------- 事件 ----------
  onClick(e) {
    const G = this.G;
    const t = e.target.closest('[data-act],[data-tab],[data-cls],[data-mission],[data-biome],[data-length],[data-hazard],[data-upcls],[data-buy],[data-quality],[data-invert]');
    if (!t) return;
    if (t.disabled) return;
    const d = t.dataset;
    if (d.act === 'hub') {
      G.audio.init();
      G.audio.play('uiBig');
      G.toHub('mission');
    } else if (d.act === 'deploy') {
      G.audio.init();
      G.audio.play('uiBig');
      G.startMission({ ...this.sel });
    } else if (d.act === 'resume') {
      G.audio.play('ui');
      G.resume();
    } else if (d.act === 'abandon') {
      G.audio.play('ui');
      G.abandon();
    } else if (d.act === 'again') {
      G.audio.play('uiBig');
      G.startMission({ ...this.sel });
    } else if (d.act === 'reset') {
      if (confirm('确定要重置全部进度吗？此操作不可撤销。')) {
        G.resetProgress();
        this.renderHub();
      }
    } else if (d.tab) {
      G.audio.play('ui');
      this.tab = d.tab;
      this.renderHub();
    } else if (d.cls) {
      G.audio.play('ui');
      this.sel.cls = d.cls;
      this.upCls = d.cls;
      this.renderHub();
    } else if (d.mission) {
      G.audio.play('ui');
      this.sel.mission = d.mission;
      this.renderHub();
    } else if (d.biome) {
      G.audio.play('ui');
      this.sel.biome = d.biome;
      this.renderHub();
    } else if (d.length) {
      G.audio.play('ui');
      this.sel.length = Number(d.length);
      this.renderHub();
    } else if (d.hazard) {
      G.audio.play('ui');
      this.sel.hazard = Number(d.hazard);
      this.renderHub();
    } else if (d.upcls) {
      G.audio.play('ui');
      this.upCls = d.upcls;
      this.renderHub();
    } else if (d.buy) {
      if (G.buyUpgrade(d.buy)) {
        G.audio.play('levelup', { vol: 0.6 });
        this.renderHub();
      } else G.audio.play('empty');
    } else if (d.quality) {
      G.save.settings.quality = d.quality;
      G.applySettings();
      G.saveNow();
      this.renderHub();
    } else if (d.invert !== undefined) {
      G.save.settings.invertY = d.invert === '1';
      G.saveNow();
      this.renderHub();
    }
  }

  onInput(e) {
    const t = e.target;
    const key = t.dataset.set;
    if (!key) return;
    const G = this.G;
    const v = Number(t.value);
    G.save.settings[key] = v;
    const span = this.el.querySelector(`[data-val="${key}"]`);
    if (span) span.textContent = key === 'sens' ? v.toFixed(2) : key === 'fov' ? v + '°' : Math.round(v * 100) + '%';
    G.applySettings();
    G.saveNow();
  }
}
