// 空间站菜单：标题 / 任务终端（含 4 任务 + 异常词缀 + 种子）/ 升级终端（含博斯科 + 矿物交易所）/ 深渊酒吧 / 图鉴 / 设置 / 暂停 / 结算
import {
  CLASSES, CLASS_ORDER, MISSIONS, MISSION_ORDER, HAZARDS,
  UPGRADES, upgradeCost, xpForLevel, WEAPONS, ENEMIES,
  MUTATORS, MUTATOR_ORDER, BEERS, TRADE_PRICES, SALUTES, SECONDARIES,
} from './data.js';
import { BIOMES, BIOME_ORDER, RES } from './materials.js';
import { lengthSpec, complexitySpec } from './worldgen.js';
import { ICONS, mineralIcon, icon } from './icons.js';

const $ = (root, sel) => root.querySelector(sel);
const missionGoal = (mission, length) => `${mission.objective} ${lengthSpec(length)[mission.target]}`;

export class UI {
  constructor(G, root) {
    this.G = G;
    this.root = root;
    this.el = document.createElement('div');
    this.el.className = 'ui';
    root.appendChild(this.el);
    this.tab = 'mission';
    this.sel = { mutator: 'none', seed: '', squadMode: 'squad', complexity: 2, ...G.save.last };
    this.upCls = 'all';
    this.barToast = '';
    this.joinCode = '';
    this.chatDraft = '';
    if (G.coop) {
      G.coop.setOnChange(() => {
        if (this.G.state === 'menu' && this.tab === 'coop') this.renderHub();
      });
    }
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.el.addEventListener('mouseover', (e) => {
      if (e.target.closest('button,.tab,.card,.chip')) this.G.audio.play('ui', { vol: 0.14, pitch: 1.4 });
    });
  }

  hideAll() {
    this.el.innerHTML = '';
    this.el.className = 'ui';
  }

  get visible() {
    return this.el.children.length > 0;
  }

  // 实时 3D PBR 工作室缩略图标签辅助
  _img(url, cls) {
    return url ? `<img class="${cls}" src="${url}" alt="" draggable="false">` : '';
  }

  classImg(id) {
    return this._img(this.G.thumbs ? this.G.thumbs.classPortrait(id) : '', 'thumb-cls');
  }

  biomeImg(id) {
    return this._img(this.G.thumbs ? this.G.thumbs.biomeArt(id) : '', 'thumb-biome');
  }

  beerImg(id, color) {
    return this._img(this.G.thumbs ? this.G.thumbs.beerArt(id, color) : '', 'thumb-beer');
  }

  enemyImg(id, known) {
    return this._img(this.G.thumbs ? this.G.thumbs.enemyArt(id, known) : '', 'thumb-enemy');
  }

  companionImg(kind) {
    return this._img(this.G.thumbs ? this.G.thumbs.companionArt(kind) : '', 'thumb-comp');
  }

  mineralImg(key) {
    return this._img(this.G.thumbs ? this.G.thumbs.mineralArt(key) : '', 'thumb-min');
  }

  secondaryImg(id) {
    return this._img(this.G.thumbs ? this.G.thumbs.secondaryArt(id) : '', 'thumb-min');
  }

  // ---------- 标题（使命召唤现代战争式左侧非对称军事构图，右侧完整透出实时 3D 洞穴与空降舱） ----------
  showTitle() {
    this.el.className = 'ui title';
    this.el.innerHTML = `
      <div class="title-wrap">
        <div class="title-kicker"><i></i><span>TASK FORCE 04 // SECTOR 17</span></div>
        <div class="title-brand">
          <div class="title-crest">${ICONS.crest}</div>
          <div class="logo-big"><span class="l1">岩神启动</span><span class="l2">OPERATION ROCK GOD // FOUR-MAN EXTRACTION</span></div>
        </div>
        <div class="title-rule"></div>
        <div class="tagline">深入地下岩层，精准采矿，在虫潮围剿中强突撤离。</div>
        <div class="title-acts">
          <button class="btn big primary" data-act="hub">进入空间站</button>
          <button class="btn big ghost" data-act="quick">快速下矿</button>
        </div>
      </div>
      <div class="title-foot">
        <div class="title-keys">
          <span><b>WASD</b> 移动</span>
          <span><b>CTRL</b> 蹲下</span>
          <span><b>1–5</b> 武器</span>
          <span><b>RMB</b> 副功能</span>
          <span><b>T / MMB</b> 指挥</span>
          <span><b>V</b> 敬礼</span>
          <span><b>TAB</b> 雷达</span>
          <span><b>E</b> 交互</span>
        </div>
        <div class="title-touch">
          <span><b>左摇杆</b> 移动冲刺</span>
          <span><b>右屏滑动</b> 瞄准转向</span>
          <span><b>开火拖动</b> 边射边瞄</span>
          <span><b>点选槽位</b> 换枪</span>
        </div>
        <div class="credit">RIG-17 TACTICAL OS</div>
      </div>`;
  }

  // ---------- 主菜单（顶部水平军事战术导航栏，无侧边栏、零毛玻璃） ----------
  showHub(tab) {
    if (tab) this.tab = tab;
    this.el.className = 'ui hub';
    this.renderHub();
  }

  walletHtml() {
    const s = this.G.save;
    const m = s.minerals;
    return `<div class="top-wallet" title="矿业资产">
      <span class="tw-it" title="金币">${mineralIcon(RES.gold.color)}<b>${s.credits}</b></span>
      <span class="tw-it" title="翠矿">${mineralIcon(RES.croppa.color)}<b>${m.croppa}</b></span>
      <span class="tw-it" title="紫珍珠">${mineralIcon(RES.enor.color)}<b>${m.enor}</b></span>
      <span class="tw-it" title="黄玉">${mineralIcon(RES.jadiz.color)}<b>${m.jadiz}</b></span>
      <span class="tw-it" title="赤铁">${mineralIcon(RES.magnite.color)}<b>${m.magnite}</b></span>
    </div>`;
  }

  recordFooterHtml() {
    const s = this.G.save;
    return `<footer class="hub-foot">
      <span>完成任务 <b>${s.stats.successes} / ${s.stats.missions}</b></span>
      <span>击杀异虫 <b>${s.stats.kills}</b></span>
      <span>开采矿物 <b>${s.stats.mined}</b></span>
      <span>最高危险 <b>HAZ ${s.stats.bestHazard || '-'}</b></span>
    </footer>`;
  }

  renderHub() {
    const previousScroll = this.renderedTab === this.tab ? $(this.el, '.hub-scroll')?.scrollTop : 0;
    const active = document.activeElement;
    const focusKey = this.el.contains(active) ? active.dataset.hubFocus : null;
    this.renderedTab = this.tab;
    const tabs = [
      ['mission', '任务终端', ICONS.pickaxe],
      ['coop', '四人联机', ICONS.coop],
      ['upgrade', '升级与交易', ICONS.upgrade],
      ['bar', '岩心酒馆', ICONS.bar],
      ['codex', '异星图鉴', ICONS.codex],
      ['settings', '系统设置', ICONS.settings],
    ];
    const beerMini = this.G.activeBeer
      ? `<div class="top-beer" style="--bc:${this.G.activeBeer.color}" title="${this.G.activeBeer.tag} · 下次生效"><i></i><b>${this.G.activeBeer.name}</b></div>`
      : '';
    this.el.innerHTML = `
      <header class="hub-top">
        <div class="brand-box">
          <div class="logo-emblem">${ICONS.crest}</div>
          <div class="logo"><b>岩神启动</b><span>RIG-17</span></div>
        </div>
        <nav class="nav-list" aria-label="主导航">
          ${tabs.map(([id, name, svg]) => `<button class="tab ${this.tab === id ? 'on' : ''}" data-tab="${id}" data-hub-focus="tab-${id}" ${this.tab === id ? 'aria-current="page"' : ''}><i aria-hidden="true">${svg}</i><span>${name}</span></button>`).join('')}
        </nav>
        <div class="top-right">
          ${beerMini}
          ${this.walletHtml()}
          <span class="tb-stat ${this.G.coop?.connected ? 'on' : ''}"><i></i>${this.G.coop?.connected ? '在线' : '离线'}</span>
        </div>
      </header>
      <div class="hub-main">
        <div class="hub-scroll">${this.tabHtml()}</div>
        ${this.tab === 'mission' ? this.missionSummaryHtml() : this.recordFooterHtml()}
      </div>`;
    $(this.el, '.hub-scroll').scrollTop = previousScroll || 0;
    if (focusKey) $(this.el, `[data-hub-focus="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  tabHtml() {
    if (this.tab === 'mission') return this.missionHtml();
    if (this.tab === 'coop') return this.coopHtml();
    if (this.tab === 'upgrade') return this.upgradeHtml();
    if (this.tab === 'bar') return this.barHtml();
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
      const weapons = c.slots.slice(1).map((w) => `<em>${WEAPONS[w].name}</em>`).join('');
      return `<button class="card cls ${sel.cls === id ? 'on' : ''}" data-cls="${id}" data-hub-focus="cls-${id}" aria-pressed="${sel.cls === id}" style="--c:${c.color}">
        <div class="cls-top-bar"></div>
        <div class="cls-head">
          <div class="cls-portrait">${this.classImg(id)}</div>
          <div>
            <div class="cls-name">${c.name}</div>
            <div class="cls-tag">${c.tag}</div>
            <div class="cls-lv">等级 <b>LV.${cs.level}</b></div>
          </div>
        </div>
        <div class="cls-desc">${c.desc}</div>
        <div class="stat-bars">${c.stats.map(([n, v]) => `<div class="sb"><span>${n}</span><div class="pips">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= v ? 'on' : ''}"></i>`).join('')}</div></div>`).join('')}</div>
        <div class="cls-w">${weapons}</div>
        <div class="xpbar"><i style="width:${Math.min(100, (cs.xp / need) * 100)}%"></i></div>
        <div class="xptext">XP ${cs.xp} / ${need}</div>
      </button>`;
    }).join('');
    const missions = MISSION_ORDER.map((id) => {
      const m = MISSIONS[id];
      return `<button class="card mis ${sel.mission === id ? 'on' : ''}" data-mission="${id}" data-hub-focus="mission-${id}" aria-pressed="${sel.mission === id}">
        <div class="mis-icon">${icon(m.icon)}</div>
        <div><div class="mis-name">${m.name}</div><div class="mis-desc">${missionGoal(m, sel.length)}</div></div>
      </button>`;
    }).join('');
    const biomes = BIOME_ORDER.map((id) => {
      const b = BIOMES[id];
      return `<button class="biome-card ${sel.biome === id ? 'on' : ''}" data-biome="${id}" data-hub-focus="biome-${id}" aria-pressed="${sel.biome === id}">
        ${this.biomeImg(id)}
        <div class="biome-ov"><b>${b.name}</b></div>
      </button>`;
    }).join('');
    const lengths = [1, 2, 3].map((l) => {
      const sp = lengthSpec(l);
      const tTxt = sp.targetMin ? `${sp.targetMin[0]}-${sp.targetMin[1]}分` : '';
      return `<button class="chip ${sel.length === l ? 'on' : ''}" data-length="${l}" data-hub-focus="length-${l}" aria-pressed="${sel.length === l}" title="${sp.paceLabel || ''}"><b>${sp.name}</b>${tTxt ? `<small>${tTxt}</small>` : ''}</button>`;
    }).join('');
    const complexities = [1, 2, 3].map((c) => {
      const cs = complexitySpec(c);
      return `<button class="chip ${(sel.complexity || 2) === c ? 'on' : ''}" data-complexity="${c}" data-hub-focus="complexity-${c}" aria-pressed="${(sel.complexity || 2) === c}" title="${cs.desc}"><b>${cs.pips}</b> ${cs.name}</button>`;
    }).join('');
    const hazards = HAZARDS.map((h) => `<button class="chip hz ${sel.hazard === h.level ? 'on' : ''}" data-hazard="${h.level}" data-hub-focus="hazard-${h.level}" aria-pressed="${sel.hazard === h.level}" title="${h.name} · ${h.tag || ''}"><b>${h.level}</b> ${h.name}</button>`).join('');
    const muts = MUTATOR_ORDER.map((id) => {
      const mt = MUTATORS[id];
      const badge = mt.xpMul ? ` ×${mt.xpMul}XP` : mt.bonus > 0 ? ` +${Math.round(mt.bonus * 100)}%` : '';
      return `<button class="chip mut ${sel.mutator === id ? 'on' : ''}" data-mut="${id}" data-hub-focus="mut-${id}" aria-pressed="${sel.mutator === id}" title="${mt.desc}"><i style="background:${mt.color}"></i>${mt.name}${badge ? `<small style="color:${mt.color}">${badge}</small>` : ''}</button>`;
    }).join('');
    const mission = MISSIONS[sel.mission];
    const biome = BIOMES[sel.biome];
    const mt = MUTATORS[sel.mutator] || MUTATORS.none;
    const squadMode = sel.squadMode || 'squad';
    return `
      <section class="mission-brief" aria-label="任务简报">
        <div class="brief-main">
          <div class="brief-icon" aria-hidden="true">${icon(mission.icon)}</div>
          <div>
            <h1>${mission.name}</h1>
            <p>${mission.desc}</p>
          </div>
        </div>
        <div class="brief-biome">
          <div class="brief-art" aria-hidden="true">${this.biomeImg(sel.biome)}</div>
          <div class="brief-region"><strong>${biome.name}</strong><span>${biome.desc}</span></div>
        </div>
      </section>
      <h2 class="sec-title">任务类型</h2>
      <div class="cards mis-grid">${missions}</div>
      <h2 class="sec-title">洞穴群系</h2>
      <div class="biome-grid">${biomes}</div>
      <h2 class="sec-title">出击编队</h2>
      <div class="squad-mode-bar">
        <button class="chip ${squadMode === 'squad' ? 'on' : ''}" data-squadmode="squad" data-hub-focus="squad" aria-pressed="${squadMode === 'squad'}">四人小队 <span>AI 队友</span></button>
        <button class="chip ${squadMode === 'solo' ? 'on' : ''}" data-squadmode="solo" data-hub-focus="solo" aria-pressed="${squadMode === 'solo'}">单人 <span>岩蜂随行</span></button>
        <button class="chip coop-jump" data-tab="coop">进入联机大厅 →</button>
      </div>
      <div class="cards cls-grid">${classes}</div>
      <div class="row row-ops">
        <div class="col"><h2 class="sec-title">洞穴长度</h2><div class="chips">${lengths}</div></div>
        <div class="col"><h2 class="sec-title">洞穴复杂度</h2><div class="chips">${complexities}</div></div>
        <div class="col"><h2 class="sec-title">危险等级</h2><div class="chips">${hazards}</div></div>
        <div class="col"><label class="sec-title" for="mission-seed">地图种子</label><input class="seed-in" id="mission-seed" type="text" inputmode="numeric" data-seed="1" data-hub-focus="seed" placeholder="随机种子" value="${sel.seed || ''}"></div>
      </div>
      <div class="modifier-options"><h2 class="sec-title">洞穴异常</h2><div class="chips">${muts}</div><p>${mt.desc}</p></div>`;
  }

  missionSummaryHtml() {
    const { cls, mission, biome, length, complexity, hazard, squadMode, mutator } = this.sel;
    const hz = HAZARDS[hazard - 1];
    const ls = lengthSpec(length);
    const cs = complexitySpec(complexity || 2);
    const mt = MUTATORS[mutator] || MUTATORS.none;
    const totalXp = (hz.xp * (1 + mt.bonus) * (mt.xpMul || 1)).toFixed(2).replace(/\.00$/, '');
    const beer = this.G.activeBeer;
    return `<div class="summary">
      <div class="sum-text">
        <div class="sum-a"><b>${missionGoal(MISSIONS[mission], length)}</b><span>${BIOMES[biome].name} · 长度${ls.name}(${ls.paceLabel || ''}) · 复杂度${cs.name}(${cs.pips}) · 危险 ${hz.level} ${hz.name}</span></div>
        <div class="sum-b">${CLASSES[cls].name} · ${squadMode === 'solo' ? '单人 + 岩蜂 X-17' : '四人 AI 小队'} · 经验 ×${totalXp}${mt.id !== 'none' ? ` · ${mt.name}` : ''}${beer ? ` · 特饮：${beer.name}` : ''}</div>
      </div>
      <button class="btn big primary go" data-act="deploy">发射空降舱</button>
    </div>`;
  }

  coopHtml() {
    const coop = this.G.coop;
    const sel = this.sel;
    const statusDot = coop.connected ? '<i class="led on"></i>已连接联机中枢' : coop.connecting ? '<i class="led warn"></i>正在握手…' : '<i class="led"></i>未连接（离线模式）';
    const errBox = coop.error ? `<div class="coop-err">${coop.error}</div>` : '';

    let bodyHtml = '';
    if (!coop.connected) {
      bodyHtml = `
        <div class="card coop-guide">
          <div class="cg-title">如何开启 2~4 人局域网 / 在线实时联机</div>
          <div class="cg-steps">
            <div><b>1.</b> 启动内置零依赖后端（支持 WebSocket 房间与同步）：<code>npm --prefix server start</code></div>
            <div><b>2.</b> 填写下方服务器地址（默认 <code>ws://127.0.0.1:8787/ws/coop</code>，局域网可填主机 IP），点击「连接服务器」。</div>
            <div><b>3.</b> 房主创建 4 位房间码邀请兄弟加入，支持<b>同种子一致洞穴、实时地形挖掘/塑钢平台/滑索/护盾/照明弹同步、倒地互救与缺位 AI 补位</b>！</div>
          </div>
          <div class="cg-foot">
            <span>不想开服务器？直接点击下方按钮立即离线体验完整 4 职业智能 AI 协作小队：</span>
            <button class="btn primary sm" data-act="deploy-squad">立即 4 矮人离线出击</button>
          </div>
        </div>`;
    } else if (!coop.room) {
      const roomRows = coop.openRooms.length
        ? coop.openRooms.map((r) => `
          <div class="card room-item">
            <div class="rm-code">${r.code}</div>
            <div class="rm-meta">
              <b>${r.hostName} 的矿队</b>
              <span>${MISSIONS[r.mission]?.name || r.mission} · ${BIOMES[r.biome]?.name || r.biome} · HAZ ${r.hazard} · ${r.fillBots ? '缺人AI补位' : '纯真人'}</span>
            </div>
            <div class="rm-cnt"><b>${r.players} / ${r.maxPlayers}</b><span>${r.status === 'playing' ? '矿下激战中' : '等待集结'}</span></div>
            <button class="btn sm primary" data-coop-join="${r.code}" ${r.players >= r.maxPlayers ? 'disabled' : ''}>加入小队</button>
          </div>`).join('')
        : '<div class="coop-empty">当前大厅暂无公开房间 — 点击左侧「创建四人房间」成为队长！</div>';

      bodyHtml = `
        <div class="coop-grid">
          <div class="card coop-box">
            <div class="cb-title">创建四人合作房间</div>
            <div class="cb-desc">使用任务终端当前选择的 <b>${MISSIONS[sel.mission].name} · ${BIOMES[sel.biome].name} · HAZ ${sel.hazard}</b> 作为房间任务，自动生成 4 位邀请码。</div>
            <button class="btn primary" data-coop="create">创建四人房间（房主）</button>
          </div>
          <div class="card coop-box">
            <div class="cb-title">通过 4 位房间码加入</div>
            <div class="cb-join-row">
              <input class="seed-in" type="text" data-coop-code="1" placeholder="例如 ROCK7" value="${this.joinCode || ''}" maxlength="6">
              <button class="btn primary" data-coop="join-code">加入房间</button>
            </div>
            <div class="cb-desc" style="margin-top:8px">加入后将自动为你分配队内未占用的矮人职业（可随时切换）。</div>
          </div>
        </div>
        <div class="sec-title" style="margin-top:12px"><span>活跃四人小队大厅</span><span class="sub">实时房间列表</span><button class="btn sm ghost" style="margin-left:auto" data-coop="refresh">刷新大厅</button></div>
        <div class="room-list">${roomRows}</div>`;
    } else {
      const room = coop.room;
      const isHost = coop.isHost();
      const me = room.members.find((m) => m.id === coop.selfId);
      const usedCls = new Set(room.members.map((m) => m.clsId));
      const botPool = CLASS_ORDER.filter((c) => !usedCls.has(c)).concat(CLASS_ORDER);
      let botIdx = 0;

      const slots = Array.from({ length: 4 }, (_, i) => {
        const mem = room.members[i];
        if (mem) {
          const c = CLASSES[mem.clsId] || CLASSES.driller;
          return `<div class="card slot-card on" style="--c:${c.color}">
            <div class="cls-top-bar"></div>
            <div class="slot-head">
              <div class="cls-portrait">${this.classImg(mem.clsId)}</div>
              <div>
                <div class="slot-name">${mem.name} ${mem.isHost ? '<em class="host-tag">队长</em>' : ''}</div>
                <div class="cls-tag">${c.name} · ${c.tag}</div>
                <div class="slot-ready ${mem.ready ? 'ok' : ''}">${mem.ready ? '✓ 已准备就绪' : '整备中…'}</div>
              </div>
            </div>
          </div>`;
        }
        if (room.config.fillBots) {
          const bc = botPool[botIdx++];
          const c = CLASSES[bc];
          return `<div class="card slot-card bot" style="--c:${c.color}">
            <div class="cls-top-bar"></div>
            <div class="slot-head">
              <div class="cls-portrait">${this.classImg(bc)}</div>
              <div>
                <div class="slot-name">${c.name} (AI 补位)</div>
                <div class="cls-tag">缺位自动协同出击</div>
                <div class="slot-ready ok">AI 待命</div>
              </div>
            </div>
          </div>`;
        }
        return `<div class="card slot-card empty"><div class="empty-slot">空位 ${i + 1} / 4<br><span>等待矮人兄弟输入房间码 ${room.code} 加入</span></div></div>`;
      }).join('');

      const clsSwitch = CLASS_ORDER.map((id) => `<div class="chip ${me && me.clsId === id ? 'on' : ''}" data-coop-cls="${id}">${CLASSES[id].name}</div>`).join('');
      const chatHtml = coop.chatLog.slice(-6).map((c) => `<div class="chat-line"><b style="color:${CLASSES[c.clsId]?.color || '#fff'}">${c.name}：</b>${c.text}</div>`).join('') || '<div class="chat-empty">输入消息与队友沟通战术分工…</div>';

      bodyHtml = `
        <div class="card room-banner">
          <div>
            <div class="rb-code">房间码 <b>${room.code}</b> <span class="rb-tag">${room.members.length}/4 真人在线</span></div>
            <div class="rb-sub">任务：${MISSIONS[room.config.mission]?.name || room.config.mission} · ${BIOMES[room.config.biome]?.name || room.config.biome} · HAZ ${room.config.hazard}</div>
          </div>
          <div class="rb-acts">
            ${isHost ? `<button class="btn sm ghost" data-coop="toggle-bots">AI补位：${room.config.fillBots ? '开启（凑齐4人）' : '关闭'}</button>` : ''}
            <button class="btn sm danger" data-coop="leave">离开房间</button>
          </div>
        </div>
        <div class="slots-4">${slots}</div>
        <div class="coop-bar">
          <div class="chips">${clsSwitch}</div>
          <div class="coop-bar-r">
            <button class="btn ${me && me.ready ? 'ghost' : ''}" data-coop="ready">${me && me.ready ? '取消准备' : '准备就绪'}</button>
            ${isHost ? '<button class="btn big primary" data-coop="start">全队发射空降舱</button>' : '<span class="wait-host">等待队长发射空降舱…</span>'}
          </div>
        </div>
        <div class="card coop-chat">
          <div class="chat-log">${chatHtml}</div>
          <div class="chat-in-row">
            <input class="seed-in" type="text" data-coop-chat="1" placeholder="给小队发消息（如：我打平台侦察兵采高矿！）" value="${this.chatDraft || ''}">
            <button class="btn sm" data-coop="send-chat">发送</button>
          </div>
        </div>`;
    }

    return `
      <div class="sec-title"><span>四人合作联机终端 // CO-OP ORBITAL RELAY</span><span class="sub">原生 WebSocket 实时房间 · 同种子零流量地形同步 · 倒地互救</span></div>
      <div class="card coop-conn">
        <div class="cc-field"><label>矮人呼号</label><input class="seed-in" type="text" data-coop-nick="1" value="${coop.nick}" maxlength="16"></div>
        <div class="cc-field wide"><label>联机服务器 WebSocket 地址</label><input class="seed-in" type="text" data-coop-url="1" value="${coop.serverUrl}"></div>
        <div class="cc-stat">${statusDot}</div>
        ${coop.connected
          ? '<button class="btn sm danger" data-coop="disconnect">断开连接</button>'
          : '<button class="btn sm primary" data-coop="connect">连接服务器</button>'}
      </div>
      ${errBox}
      ${bodyHtml}`;
  }

  upgradeHtml() {
    const s = this.G.save;
    const tabs = [['all', '通用与岩蜂'], ...CLASS_ORDER.map((id) => [id, CLASSES[id].name])];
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
      const costHtml = maxed
        ? '<span class="maxed">已满级 // MAXED</span>'
        : `<span class="c-gold">${mineralIcon(RES.gold.color)}${cost.gold}</span>` + Object.keys(cost.mins).map((k) => `<span style="color:${RES[k].color}">${mineralIcon(RES[k].color)}${RES[k].name} ${cost.mins[k]}</span>`).join('');
      return `<div class="card up ${maxed ? 'maxed' : ''}">
        <div class="up-icon">${icon(u.icon)}</div>
        <div class="up-body">
          <div class="up-name">${u.name}<span class="pips">${Array.from({ length: u.max }, (_, i) => `<i class="${i < tier ? 'on' : ''}"></i>`).join('')}</span></div>
          <div class="up-desc">${u.desc}</div>
          <div class="up-cost">${costHtml}</div>
        </div>
        <button class="btn sm" data-buy="${u.id}" ${maxed || locked || !afford ? 'disabled' : ''}>${maxed ? '✓' : locked ? `需 LV.${lvNeed}` : '装配'}</button>
      </div>`;
    }).join('');

    const tradeRows = ['croppa', 'enor', 'jadiz', 'magnite'].map((k) => {
      const r = RES[k];
      const pr = TRADE_PRICES[k];
      const have = s.minerals[k] || 0;
      return `<div class="card tr-card" style="--rc:${r.color}">
        <div class="tr-top">
          <div class="tr-thumb">${this.mineralImg(k)}</div>
          <div class="tr-head"><span style="color:${r.color}">${r.name}</span><b>库存 ${have}</b></div>
        </div>
        <div class="tr-btns">
          <button class="btn sm" data-trade="${k}:buy:5" ${s.credits < pr.buy * 5 ? 'disabled' : ''}>买入 5（${pr.buy * 5} 金）</button>
          <button class="btn sm ghost" data-trade="${k}:sell:5" ${have <= 0 ? 'disabled' : ''}>卖出 ${Math.min(5, Math.max(1, have))}（+${pr.sell * Math.min(5, Math.max(1, have))} 金）</button>
        </div>
      </div>`;
    }).join('');

    return `
      <div class="sec-title"><span>装备改装终端 // EQUIPMENT</span><span class="sub">永久强化护甲、武器性能与岩蜂 X-17 无人机</span></div>
      <div class="chips">${tabs.map(([id, n]) => `<div class="chip ${this.upCls === id ? 'on' : ''}" data-upcls="${id}">${n}</div>`).join('')}</div>
      <div class="ups">${cards}</div>
      <div class="sec-title" style="margin-top:20px"><span>矿物交易所 // MINERAL TRADE</span><span class="sub">实时买卖稀有升级矿石</span></div>
      <div class="trades">${tradeRows}</div>`;
  }

  barHtml() {
    const s = this.G.save;
    const cur = this.G.activeBeer;
    const cards = BEERS.map((b) => {
      const active = cur && cur.id === b.id;
      const afford = s.credits >= b.cost;
      return `<div class="card beer ${active ? 'on' : ''}" style="--bc:${b.color}">
        <div class="beer-mug">${this.beerImg(b.id, b.color)}</div>
        <div class="beer-body">
          <div class="beer-name">${b.name}<span class="beer-tag">${b.tag}</span></div>
          <div class="beer-desc">${b.desc}</div>
          <div class="beer-foot">
            <span class="c-gold">${mineralIcon(RES.gold.color)}${b.cost} 金币</span>
            <button class="btn sm" data-beer="${b.id}" ${active || !afford ? 'disabled' : ''}>${active ? '已饮用 ✓' : '点一杯'}</button>
          </div>
        </div>
      </div>`;
    }).join('');
    return `
      <div class="sec-title"><span>岩心酒馆 // CORE CANTEEN</span><span class="sub">下矿前来一杯矮人精酿！增益持续整场任务</span></div>
      <div class="bar-hero card">
        <div>
          <div class="bh-title">机械酒保铁手 K-7 随时为您效劳</div>
          <div class="bh-sub">${cur ? `当前特饮生效：<b style="color:${cur.color}">${cur.name}（${cur.tag}）</b> —— 可以下矿了！` : '尚未饮用特调麦酒。挑一杯今日特酿再出发吧！'}</div>
          ${this.barToast ? `<div class="bh-shout">${this.barToast}</div>` : ''}
        </div>
        <button class="btn primary" data-act="cheers">举杯：岩神启动！</button>
      </div>
      <div class="beers">${cards}</div>`;
  }

  codexHtml() {
    const seen = this.G.save.seen;
    const ids = Object.keys(ENEMIES);
    const knownCount = ids.filter((id) => seen[id]).length;
    const eColors = {
      swarmer: '#d87a52', grunt: '#c28088', slasher: '#e8524a', exploder: '#ffaa38',
      spitter: '#99e048', webspitter: '#c870ff', warden: '#ff6ad5', praetorian: '#a8f244',
      mactera: '#7ab8ff', dreadnought: '#ff7038', oppressor: '#82ff4a',
      detonator: '#ff7a1a', gold_detonator: '#ffe066', leech: '#ff3b52',
    };
    const enemies = ids.map((id) => {
      const e = ENEMIES[id];
      const known = !!seen[id];
      const role = e.boss ? 'BOSS' : e.detonator ? (e.golden ? '稀有巨爆' : '高危巨爆') : e.ceiling ? '穹顶伏击' : e.oppressor ? '超重盾甲' : e.support ? '辅助' : e.flying ? '飞行' : e.ranged ? '远程' : e.cost >= 10 ? '重甲' : e.cost <= 0.5 ? '小型' : '中型';
      return `<div class="card cx cx-en ${known ? '' : 'unknown'}" style="--ec:${known ? eColors[id] : '#98a0a8'}">
        <div class="cx-shot">${this.enemyImg(id, known)}<span class="cx-role">${role}</span></div>
        <div class="cx-body">
          <div class="cx-name"><b>${known ? e.name : '未收录生物'}</b></div>
          <div class="cx-desc">${known ? e.desc : '尚未遭遇。进入洞穴战斗或瞄准后自动解锁档案。'}</div>
          ${known ? `<div class="cx-stats"><span>HP ${e.hp}</span><span>DMG ${e.dmg}</span><span>SPD ${e.speed}</span></div><div class="cx-tip">战术：${e.tip}</div>` : ''}
        </div>
      </div>`;
    }).join('');
    const mins = ['nitra', 'morkite', 'gold', 'redsugar', 'croppa', 'enor', 'jadiz', 'magnite', 'bitter'].map((k) => {
      const r = RES[k];
      return `<div class="card cx cx-item" style="--ec:${r.color}">
        <div class="cx-min-thumb">${this.mineralImg(k)}</div>
        <div class="cx-item-body"><div class="cx-name"><b style="color:${r.color}">${r.name}</b></div><div class="cx-desc">${r.desc}</div></div>
      </div>`;
    }).join('');
    const secs = Object.values(SECONDARIES).map((sc) =>
      `<div class="card cx cx-item" style="--ec:${sc.color}">
        <div class="cx-min-thumb">${this.secondaryImg(sc.id)}</div>
        <div class="cx-item-body"><div class="cx-name"><b style="color:${sc.color}">${sc.name}</b><span>副目标</span></div><div class="cx-desc">完成全部${sc.verb}可获得额外金币与经验奖励。</div></div>
      </div>`
    ).join('');
    return `
      <div class="sec-title"><span>矿工手册 · 异星图鉴 // MINER'S MANUAL</span><span class="sub">已解锁 ${knownCount} / ${ids.length}</span></div>
      <div class="cxs">${enemies}</div>
      <div class="sec-title"><span>伙伴与中立生态</span></div>
      <div class="cxs cxs-2">
        <div class="card cx cx-comp" style="--ec:#b8c0c8">
          <div class="cx-comp-shot">${this.companionImg('bosco')}</div>
          <div class="cx-item-body"><div class="cx-name"><b>岩蜂 X-17</b><span>无人机</span></div><div class="cx-desc">单人任务全自动护航，可自动点射敌人、照明并在你倒地时除颤救援。按 <b>T</b> 或 <b>鼠标中键</b> 标记矿脉、敌人或黑暗岩壁即可远程指挥它（附带冰冻高爆微火箭）。</div></div>
        </div>
        <div class="card cx cx-comp" style="--ec:#c9b486">
          <div class="cx-comp-shot">${this.companionImg('lootbug')}</div>
          <div class="cx-item-body"><div class="cx-name"><b>战利品甲虫（含黄金种）</b><span>中立</span></div><div class="cx-desc">吞食贵重矿石的温顺胖虫。靠近按 <b>E</b> 抚摸它会吐出少量金块与硝晶；击杀则会直接爆出大量黄金与硝晶。</div></div>
        </div>
      </div>
      <div class="sec-title"><span>矿物与副目标档案</span></div>
      <div class="cxs cxs-3">${mins}${secs}</div>`;
  }

  settingsHtml() {
    const st = this.G.save.settings;
    const slider = (key, label, min, max, step, fmt) =>
      `<div class="set-row"><label>${label}</label><input type="range" data-set="${key}" min="${min}" max="${max}" step="${step}" value="${st[key]}"><span class="set-val" data-val="${key}">${fmt(st[key])}</span></div>`;
    const cloud = window.__drgCloud;
    const cs = cloud ? cloud.status() : null;
    const cloudHtml = cloud
      ? `<div class="sec-title">云存档同步</div>
         <div class="card set">
           <div class="set-row"><label>后端地址</label><span class="set-info">${cs.baseUrl}</span></div>
           <div class="set-row"><label>状态</label><span class="set-info">${cs.authed ? `已登录（rev.${cs.revision} · ${cs.state}）` : '未登录'}</span></div>
           <div class="set-row"><label>操作</label><button class="btn sm" data-act="cloud-flush">立即同步</button></div>
         </div>`
      : '';
    return `
      <div class="sec-title">画面与操作设置</div>
      <div class="card set">
        ${slider('sens', '鼠标灵敏度', 0.2, 3, 0.05, (v) => v.toFixed(2))}
        ${slider('vol', '主音量', 0, 1, 0.05, (v) => Math.round(v * 100) + '%')}
        ${slider('music', '配乐音量', 0, 1, 0.05, (v) => Math.round(v * 100) + '%')}
        ${slider('fov', '视野 (FOV)', 60, 110, 1, (v) => v + '°')}
        ${slider('shake', '镜头震动', 0, 1.5, 0.1, (v) => Math.round(v * 100) + '%')}
        <div class="set-row"><label>画质</label><div class="chips">${[['low', '低'], ['med', '中'], ['high', '高']].map(([k, n]) => `<div class="chip ${st.quality === k ? 'on' : ''}" data-quality="${k}">${n}</div>`).join('')}</div></div>
        <div class="set-row"><label>反转 Y 轴</label><div class="chips"><div class="chip ${st.invertY ? 'on' : ''}" data-invert="1">开</div><div class="chip ${st.invertY ? '' : 'on'}" data-invert="0">关</div></div></div>
        <div class="set-row"><label>移动端触控界面</label><div class="chips">${[['auto', '自动'], ['on', '始终开启'], ['off', '关闭']].map(([k, n]) => `<div class="chip ${(st.touch || 'auto') === k ? 'on' : ''}" data-touch="${k}">${n}</div>`).join('')}</div></div>
        <div class="set-row"><label>漂浮伤害数字</label><div class="chips"><div class="chip ${this.G.showDmgNums ? 'on' : ''}" data-dmgnum="1">开</div><div class="chip ${this.G.showDmgNums ? '' : 'on'}" data-dmgnum="0">关</div></div></div>
        <div class="set-row"><label>存档</label><button class="btn sm danger" data-act="reset">重置全部进度</button></div>
      </div>
      ${cloudHtml}
      <div class="sec-title">完整键位一览</div>
      <div class="card key-grid">
        <div><b>W A S D</b> 移动</div><div><b>空格</b> 跳跃 / 岩沿攀爬 / 跳离滑索</div>
        <div><b>Shift</b> 冲刺 / 滑索加速</div><div><b>Ctrl</b> 蹲下（降低散布）</div>
        <div><b>鼠标左键</b> 开火 / 按住连挖 / 抛投重物</div><div><b>鼠标右键</b> 全武器副功能 / 十字镐重击</div>
        <div><b>1–5 / 滚轮</b> 切换武器槽位</div><div><b>Q</b> 切换上一把武器</div>
        <div><b>R</b> 换弹 / 取消滑索锚点</div><div><b>G</b> 投掷职业专属手雷</div>
        <div><b>F</b> 投掷照明弹（自动回充）</div><div><b>T / 中键</b> 激光标记 & 指挥岩蜂</div>
        <div><b>V</b> 「岩神启动！」战地敬礼</div><div><b>Tab</b> 声呐扫描（按住放大雷达）</div>
        <div><b>E</b> 存矿 / 拾取 / 补给 / 抚摸甲虫 / 装填炮台</div><div><b>C</b> 呼叫矿骡 · <b>X</b> 呼叫补给仓（80硝晶）</div>
        <div><b>L</b> 开关头灯</div><div><b>M</b> 静音 · <b>Esc / P</b> 暂停</div>
      </div>`;
  }

  // ---------- 加载 ----------
  showLoading(text, frac = 0) {
    this.el.className = 'ui loading';
    this.el.innerHTML = `<div class="load-box"><div class="load-title">${text}</div><div class="load-bar"><i style="width:${Math.round(frac * 100)}%"></i></div><div class="load-tip">提示：按 T 或鼠标中键可指挥岩蜂 X-17 自动开采高处矿脉</div></div>`;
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
        <div class="pause-title">任务已暂停</div>
        <div class="set-row"><label>鼠标灵敏度</label><input type="range" data-set="sens" min="0.2" max="3" step="0.05" value="${st.sens}"><span class="set-val" data-val="sens">${st.sens.toFixed(2)}</span></div>
        <div class="set-row"><label>主音量</label><input type="range" data-set="vol" min="0" max="1" step="0.05" value="${st.vol}"><span class="set-val" data-val="vol">${Math.round(st.vol * 100)}%</span></div>
        <div class="set-row"><label>配乐音量</label><input type="range" data-set="music" min="0" max="1" step="0.05" value="${st.music}"><span class="set-val" data-val="music">${Math.round(st.music * 100)}%</span></div>
        <div class="set-row"><label>视野 (FOV)</label><input type="range" data-set="fov" min="60" max="110" step="1" value="${st.fov}"><span class="set-val" data-val="fov">${st.fov}°</span></div>
        <div class="pause-keys">
          <span><b>T/中键</b> 指挥岩蜂</span><span><b>V</b> 敬礼</span><span><b>右键</b> 副功能/重击</span><span><b>Ctrl</b> 蹲下</span><span><b>Tab</b> 声呐/雷达</span><span><b>M</b> 静音</span>
        </div>
        <div class="pause-btns">
          <button class="btn big" data-act="resume">继续任务</button>
          <button class="btn danger" data-act="abandon">放弃任务</button>
        </div>
        <div class="pause-hint">点击「继续任务」后鼠标将重新锁定</div>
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
    const mutTxt = r.mutator && r.mutator.id !== 'none' ? ` · ${r.mutator.name}` : '';
    const secName = r.secondaryName || '化石';
    this.el.innerHTML = `
      <div class="res-box">
        <div class="res-title">${r.success ? '任务成功' : '任务失败'}</div>
        <div class="res-sub">${CLASSES[r.cls].name} · ${MISSIONS[r.type].name} · ${BIOMES[r.biome].name} · 危险 ${r.hazard.level} ${r.hazard.name}${mutTxt}</div>
        <div class="res-grid">
          <div class="res-col">
            <div class="res-h">战报</div>
            <div class="r-line"><span>用时</span><b>${mm} 分 ${ss} 秒${r.targetMin ? `（目标 ${r.targetMin[0]}-${r.targetMin[1]} 分）` : ''}</b></div>
            ${r.success && r.paceGrade ? `<div class="r-line"><span>推进节奏评级</span><b style="color:${r.paceGrade === 'S' ? '#94d158' : r.paceGrade === 'A' ? '#f2f4f5' : '#c9bc9c'}">${r.paceGrade} 级</b></div>` : ''}
            <div class="r-line"><span>击杀异虫 / 虫潮</span><b>${r.kills} 只 · ${r.swarmsCleared ?? 0} 波</b></div>
            <div class="r-line"><span>开采矿物 / 探索</span><b>${r.mined} · ${r.roomsVisited ?? 1}/${r.roomsTotal ?? 1} 厅</b></div>
            <div class="r-line"><span>${secName}</span><b>${r.fossils} / ${r.fossilTotal}</b></div>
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
          <div class="xptext">${cs.xp} / ${need}${r.leveled ? '　<b>升级！</b>' : ''}</div>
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
    const t = e.target.closest('[data-act],[data-tab],[data-cls],[data-mission],[data-biome],[data-length],[data-complexity],[data-hazard],[data-mut],[data-squadmode],[data-coop],[data-coop-join],[data-coop-cls],[data-upcls],[data-buy],[data-beer],[data-trade],[data-quality],[data-invert],[data-touch],[data-dmgnum]');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.act === 'hub') {
      G.audio.init();
      G.audio.play('uiBig');
      G.toHub('mission');
    } else if (d.act === 'deploy-squad') {
      G.audio.init();
      G.audio.play('uiBig');
      this.sel.squadMode = 'squad';
      G.startMission({ ...this.sel, squadMode: 'squad' });
    } else if (d.act === 'quick' || d.act === 'deploy' || d.act === 'again') {
      G.audio.init();
      G.audio.play('uiBig');
      G.startMission({ ...this.sel });
    } else if (d.squadmode) {
      G.audio.play('ui');
      this.sel.squadMode = d.squadmode;
      this.renderHub();
    } else if (d.coop) {
      G.audio.play('ui');
      const coop = G.coop;
      if (d.coop === 'connect') coop.connect(coop.serverUrl);
      else if (d.coop === 'disconnect') coop.disconnect();
      else if (d.coop === 'refresh') coop.refreshRooms();
      else if (d.coop === 'create') coop.createRoom(this.sel, this.sel.cls, coop.nick);
      else if (d.coop === 'join-code') coop.joinRoom(this.joinCode, this.sel.cls, coop.nick);
      else if (d.coop === 'leave') coop.leaveRoom();
      else if (d.coop === 'toggle-bots' && coop.room) coop.updateConfig({ fillBots: !coop.room.config.fillBots });
      else if (d.coop === 'ready' && coop.room) {
        const me = coop.room.members.find((m) => m.id === coop.selfId);
        coop.updateMember({ ready: !(me && me.ready) });
      } else if (d.coop === 'start') {
        G.audio.init();
        G.audio.play('uiBig');
        coop.startMission();
      } else if (d.coop === 'send-chat' && this.chatDraft.trim()) {
        coop.sendChat(this.chatDraft.trim());
        this.chatDraft = '';
        this.renderHub();
      }
    } else if (d.coopJoin) {
      G.audio.play('ui');
      G.coop.joinRoom(d.coopJoin, this.sel.cls, G.coop.nick);
    } else if (d.coopCls) {
      G.audio.play('ui');
      this.sel.cls = d.coopCls;
      G.coop.updateMember({ clsId: d.coopCls });
    } else if (d.act === 'resume') {
      G.audio.play('ui');
      G.resume();
    } else if (d.act === 'abandon') {
      G.audio.play('ui');
      G.abandon();
    } else if (d.act === 'cheers') {
      G.audio.init();
      G.audio.play('rockAndStone', { vol: 0.8 });
      this.barToast = `「${SALUTES[Math.floor(Math.random() * SALUTES.length)]}」`;
      this.renderHub();
    } else if (d.act === 'cloud-flush') {
      if (window.__drgCloud) {
        window.__drgCloud.flush();
        this.renderHub();
      }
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
    } else if (d.complexity) {
      G.audio.play('ui');
      this.sel.complexity = Number(d.complexity);
      this.renderHub();
    } else if (d.hazard) {
      G.audio.play('ui');
      this.sel.hazard = Number(d.hazard);
      this.renderHub();
    } else if (d.mut) {
      G.audio.play('ui');
      this.sel.mutator = d.mut;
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
    } else if (d.beer) {
      G.audio.init();
      if (G.buyBeer(d.beer)) {
        G.audio.play('beer', { vol: 0.9 });
        this.barToast = `干杯！「${SALUTES[Math.floor(Math.random() * SALUTES.length)]}」`;
        this.renderHub();
      } else G.audio.play('empty');
    } else if (d.trade) {
      const [key, dir, qty] = d.trade.split(':');
      if (G.tradeMineral(key, dir, Number(qty))) {
        G.audio.play('mineral', { vol: 0.65 });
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
    } else if (d.touch) {
      G.save.settings.touch = d.touch;
      G.applySettings();
      G.saveNow();
      this.renderHub();
    } else if (d.dmgnum !== undefined) {
      G.showDmgNums = d.dmgnum === '1';
      this.renderHub();
    }
  }

  onInput(e) {
    const t = e.target;
    if (t.dataset.seed) {
      this.sel.seed = t.value.replace(/[^\d]/g, '').slice(0, 9);
      t.value = this.sel.seed;
      return;
    }
    if (t.dataset.coopUrl) { this.G.coop.serverUrl = t.value; return; }
    if (t.dataset.coopNick) { this.G.coop.nick = t.value.slice(0, 16); return; }
    if (t.dataset.coopCode) { this.joinCode = t.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); t.value = this.joinCode; return; }
    if (t.dataset.coopChat) { this.chatDraft = t.value.slice(0, 140); return; }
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
