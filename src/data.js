// 游戏数据：职业 / 武器 / 敌人 / 升级 / 任务 / 图鉴 / 台词

export const CLASSES = {
  driller: {
    id: 'driller',
    name: '钻机手',
    tag: '破障 · 控场',
    color: '#ff8a3c',
    desc: '动力钻机可以凿穿一切岩层，火焰喷射器把虫潮烧成灰烬。适合开路与近距清场。',
    hp: 110,
    shield: 30,
    speed: 5.7,
    slots: ['pickaxe', 'flamethrower', 'cryocannon', 'drills', 'satchel'],
    grenade: 'axe',
    stats: [
      ['火力', 4],
      ['机动', 2],
      ['挖掘', 5],
      ['生存', 3],
    ],
  },
  engineer: {
    id: 'engineer',
    name: '工程师',
    tag: '炮台 · 铺路',
    color: '#4fc3ff',
    desc: '自动炮台提供持续火力，平台枪能在深渊上铺出道路。适合防守与搭建。',
    hp: 100,
    shield: 30,
    speed: 5.8,
    slots: ['pickaxe', 'shotgun', 'launcher', 'sentry', 'platformgun'],
    grenade: 'lure',
    stats: [
      ['火力', 3],
      ['机动', 3],
      ['挖掘', 2],
      ['生存', 4],
    ],
  },
  gunner: {
    id: 'gunner',
    name: '枪手',
    tag: '火力 · 护盾',
    color: '#7ddc6a',
    desc: '转管机枪压制一切，护盾发生器与滑索让全队进退自如。适合正面硬刚。',
    hp: 130,
    shield: 35,
    speed: 5.5,
    slots: ['pickaxe', 'minigun', 'cannon', 'shieldgen', 'zipline'],
    grenade: 'cluster',
    stats: [
      ['火力', 5],
      ['机动', 2],
      ['挖掘', 2],
      ['生存', 5],
    ],
  },
  scout: {
    id: 'scout',
    name: '侦察兵',
    tag: '机动 · 照明',
    color: '#ffd24a',
    desc: '抓钩枪带你飞上穹顶，照明弹照亮黑暗。适合探路与精准点杀。',
    hp: 90,
    shield: 30,
    speed: 6.6,
    slots: ['pickaxe', 'rifle', 'boomstick', 'grapple', 'flaregun'],
    grenade: 'ifg',
    stats: [
      ['火力', 3],
      ['机动', 5],
      ['挖掘', 2],
      ['生存', 2],
    ],
  },
};
export const CLASS_ORDER = ['driller', 'engineer', 'gunner', 'scout'];

// ---------- 武器 ----------
// ammo: 备弹；mag: 弹匣；dmg: 单发伤害；rpm: 射速
export const WEAPONS = {
  pickaxe: { name: '十字镐', kind: 'melee', icon: '⛏' },
  // 钻机手
  flamethrower: {
    name: 'CRSPR 火焰喷射器', kind: 'flame', icon: '🔥',
    ammo: 300, dmg: 6.5, range: 11.5, cone: 0.28, burn: 14, burnTime: 3.2,
    desc: '锥形烈焰，点燃敌人造成持续灼烧。',
  },
  cryocannon: {
    name: '急冻射线枪', kind: 'cryo', icon: '❄',
    ammo: 260, dmg: 1.5, range: 9.5, cone: 0.24, freeze: 0.085,
    desc: '冻结敌人。冻结的敌人受到双倍伤害。',
  },
  drills: { name: '强化动力钻机', kind: 'drill', icon: '⚙', heat: 7.5, digR: 1.75, dps: 60, range: 2.9, desc: '持续粉碎岩层与敌人，注意过热。' },
  satchel: { name: '炸药包', kind: 'satchel', icon: '💣', ammo: 3, dmg: 280, radius: 6.5, digR: 3.8, desc: '投出后右键引爆，可炸穿岩层。' },
  // 工程师
  shotgun: { name: '「断路器」霰弹枪', kind: 'hitscan', icon: '▤', ammo: 42, mag: 6, dmg: 9, pellets: 9, spread: 0.085, rpm: 75, reload: 1.9, range: 40, falloff: [10, 26], desc: '近距离毁灭性打击。' },
  launcher: { name: '「榴弹炮」发射器', kind: 'projectile', icon: '◉', ammo: 18, mag: 6, dmg: 125, radius: 4.2, speed: 34, gravity: 15, rpm: 70, reload: 2.3, desc: '抛物线榴弹，范围爆炸。' },
  sentry: { name: 'LMG 炮台', kind: 'sentry', icon: '⌖', ammo: 0, desc: '部署自动炮台（左键部署 / 右键回收）。' },
  platformgun: { name: '平台枪', kind: 'platform', icon: '⬡', ammo: 8, speed: 42, gravity: 4, radius: 2.7, desc: '射出工程平台，在空中造出落脚点。' },
  // 枪手
  minigun: { name: '「铅暴」转管机枪', kind: 'minigun', icon: '⁂', ammo: 600, mag: 300, dmg: 9.5, rpm: 1080, spread: 0.04, spinUp: 0.55, weak: 1.5, range: 70, falloff: [25, 55], desc: '预热后倾泻弹雨，移动会减速。' },
  cannon: { name: '「飓风」加农炮', kind: 'projectile', icon: '➤', ammo: 18, mag: 6, dmg: 150, radius: 5.0, speed: 62, gravity: 5, rpm: 62, reload: 2.6, desc: '重型炮弹，大范围爆炸。' },
  shieldgen: { name: '护盾发生器', kind: 'shield', icon: '◐', ammo: 2, cooldown: 18, radius: 5.6, duration: 7.5, desc: '投出护盾，阻挡敌方弹幕并减速其中的敌人。' },
  zipline: { name: '滑索枪', kind: 'zipline', icon: '⇀', ammo: 2, desc: '左键钉入锚点，右键连接，按 E 搭乘滑索。' },
  // 侦察兵
  rifle: { name: '「深核」GK2 突击步枪', kind: 'hitscan', icon: '╾', ammo: 240, mag: 30, dmg: 11, pellets: 1, spread: 0.008, rpm: 570, reload: 1.6, range: 90, falloff: [40, 80], weak: 2.2, desc: '高精准，弱点伤害极高。' },
  boomstick: { name: '「 jury-rigged 」双管霰弹枪', kind: 'hitscan', icon: '▥', ammo: 36, mag: 2, dmg: 11, pellets: 11, spread: 0.12, rpm: 150, reload: 1.5, range: 30, falloff: [7, 20], desc: '两发入魂，贴脸威力惊人。' },
  grapple: { name: '抓钩枪', kind: 'grapple', icon: '☍', cooldown: 3.6, range: 34, speed: 27, desc: '把自己拉向准星所指的位置。' },
  flaregun: { name: '照明弹枪', kind: 'flaregun', icon: '✦', ammo: -1, desc: '无限照明弹，照亮大片洞穴。' },
  // 通用
  flare: { name: '照明弹', kind: 'flare', icon: '✶' },
  grenade: { name: '手雷', kind: 'grenade', icon: '✹' },
};

export const GRENADES = {
  axe: { name: '冲击斧', ammo: 4, dmg: 130, radius: 2.2, desc: '高伤害飞斧，命中即爆。' },
  lure: { name: '全息诱饵', ammo: 3, dmg: 95, radius: 5.5, lure: 7.5, desc: '吸引虫群，随后爆炸。' },
  cluster: { name: '集束手雷', ammo: 4, dmg: 110, radius: 5.0, bomblets: 3, desc: '爆炸后分裂出小炸弹。' },
  ifg: { name: '减速力场', ammo: 4, radius: 6.5, duration: 8.5, desc: '大幅减速敌人，并使其承受更多伤害。' },
};

// ---------- 敌人 ----------
export const ENEMIES = {
  swarmer: {
    name: '蜂拥幼虫', hp: 14, speed: 6.6, dmg: 5, radius: 0.34, height: 0.4, cost: 0.5, scale: 0.55, reach: 1.1,
    desc: '成群结队的小型异虫，单只很弱，但从不单独出现。',
    tip: '范围武器与火焰能瞬间清空它们。',
  },
  grunt: {
    name: '工兵异虫', hp: 90, speed: 4.0, dmg: 11, radius: 0.72, height: 0.95, cost: 2, scale: 1, reach: 1.7,
    desc: '虫潮的中坚力量，会从地下钻出包围你。',
    tip: '头部是弱点，伤害翻倍。',
  },
  slasher: {
    name: '撕裂者', hp: 150, speed: 4.6, dmg: 18, radius: 0.8, height: 1.05, cost: 3, scale: 1.12, reach: 1.9,
    desc: '前肢进化成镰刀，攻击凶猛。',
    tip: '血厚但动作迟缓，优先点掉。',
  },
  exploder: {
    name: '自爆虫', hp: 24, speed: 6.0, dmg: 55, radius: 0.6, height: 0.85, cost: 2, scale: 0.9, reach: 2.4,
    desc: '体内充满不稳定液体，靠近后引爆，能炸穿岩层。',
    tip: '保持距离，在它靠近前击杀。爆炸也会波及同类。',
  },
  spitter: {
    name: '吐酸虫', hp: 120, speed: 3.5, dmg: 13, radius: 0.75, height: 1.15, cost: 3.5, scale: 1.05, reach: 18, ranged: true,
    desc: '远程单位，会抛射腐蚀酸液。',
    tip: '利用掩体接近后优先击杀。',
  },
  praetorian: {
    name: '禁卫异虫', hp: 650, speed: 3.1, dmg: 24, radius: 1.3, height: 1.7, cost: 10, scale: 1, reach: 2.8, armor: 0.45,
    desc: '重甲巨虫，正面几乎打不动，会喷吐酸雾并冲撞。',
    tip: '绕到背后攻击发光的腺体，那是它的弱点。',
  },
  mactera: {
    name: '飞螳', hp: 160, speed: 6.5, dmg: 10, radius: 0.85, height: 0.8, cost: 4, scale: 1.0, reach: 22, flying: true, ranged: true,
    desc: '飞行单位，在空中连射酸液弹。',
    tip: '会绕着你盘旋，趁它开火时集火。',
  },
  dreadnought: {
    name: '无畏巨虫', hp: 3200, speed: 3.5, dmg: 38, radius: 2.6, height: 3.3, cost: 0, scale: 1, reach: 5.2, boss: true, armor: 0.5,
    desc: '虫群的终极形态。冲撞、震地、喷火，还会撞穿岩壁。',
    tip: '它背部发光的囊泡是弱点；震地后的硬直是最佳输出窗口。',
  },
};

// ---------- 任务 ----------
export const MISSIONS = {
  mining: {
    name: '采矿远征',
    icon: '◆',
    desc: '采集指定数量的墨晶并存入矿骡，然后呼叫撤离。',
    primary: (spec) => `采集墨晶 ${spec.morkite}`,
  },
  egg: {
    name: '虫蛋狩猎',
    icon: '⬮',
    desc: '找到岩壁中的异虫卵，挖出后运回矿骡。每颗卵都会惊动虫群。',
    primary: (spec) => `收集异虫卵 ${spec.eggs}`,
  },
  elimination: {
    name: '歼灭行动',
    icon: '☠',
    desc: '找到虫茧并击破，击杀其中的无畏巨虫。',
    primary: (spec) => `击杀无畏巨虫 ${spec.bosses}`,
  },
};
export const MISSION_ORDER = ['mining', 'egg', 'elimination'];

export const HAZARDS = [
  { level: 1, name: '学徒', hp: 0.75, dmg: 0.6, speed: 0.92, budget: 0.6, xp: 1.0, swarmEvery: 1.25 },
  { level: 2, name: '助手', hp: 0.95, dmg: 0.85, speed: 1.0, budget: 0.85, xp: 1.25, swarmEvery: 1.1 },
  { level: 3, name: '工匠', hp: 1.2, dmg: 1.1, speed: 1.06, budget: 1.15, xp: 1.6, swarmEvery: 1.0 },
  { level: 4, name: '专家', hp: 1.55, dmg: 1.4, speed: 1.12, budget: 1.5, xp: 2.1, swarmEvery: 0.9 },
  { level: 5, name: '大师', hp: 2.0, dmg: 1.8, speed: 1.2, budget: 1.95, xp: 2.8, swarmEvery: 0.8 },
];

// ---------- 升级 ----------
// cost: [金币, {矿物: 数量}]，按 tier 递增
export const UPGRADES = [
  // 通用
  { id: 'armor', cls: 'all', name: '强化护甲', desc: '最大生命值 +25', max: 3, cost: [220, {}], icon: '❤' },
  { id: 'shieldcap', cls: 'all', name: '护盾电容', desc: '护盾上限 +15，回充更快', max: 3, cost: [240, {}], icon: '◈' },
  { id: 'ammo', cls: 'all', name: '弹药背带', desc: '所有武器备弹 +20%', max: 2, cost: [260, { croppa: 4 }], icon: '▦' },
  { id: 'pickaxe', cls: 'all', name: '淬火十字镐', desc: '挖掘范围 +15%，近战伤害 +30%', max: 2, cost: [180, { magnite: 4 }], icon: '⛏' },
  { id: 'flares', cls: 'all', name: '照明弹挂架', desc: '照明弹携带量 +2，燃烧更久', max: 2, cost: [150, {}], icon: '✶' },
  // 钻机手
  { id: 'fuel', cls: 'driller', name: '加压燃料罐', desc: '火焰喷射器燃料 +35%', max: 2, cost: [260, { magnite: 5 }], icon: '🔥' },
  { id: 'burn', cls: 'driller', name: '高温喷嘴', desc: '火焰与灼烧伤害 +25%', max: 3, cost: [300, { croppa: 5 }], icon: '♨' },
  { id: 'drill', cls: 'driller', name: '金刚石钻头', desc: '钻机挖掘范围 +20%，更耐热', max: 2, cost: [280, { magnite: 6 }], icon: '⚙' },
  { id: 'satchel', cls: 'driller', name: '重型炸药包', desc: '炸药包 +1，爆炸范围 +15%', max: 2, cost: [340, { enor: 4 }], icon: '💣' },
  { id: 'cryo', cls: 'driller', name: '液氮循环', desc: '冻结速度 +35%', max: 2, cost: [300, { jadiz: 4 }], icon: '❄' },
  // 工程师
  { id: 'turretdmg', cls: 'engineer', name: '炮台穿甲弹', desc: '炮台伤害 +30%', max: 3, cost: [280, { croppa: 5 }], icon: '⌖' },
  { id: 'turret2', cls: 'engineer', name: '双联炮台', desc: '可同时部署 2 座炮台', max: 1, cost: [520, { enor: 8, jadiz: 4 }], icon: '⌖' },
  { id: 'platform', cls: 'engineer', name: '平台扩容', desc: '平台弹药 +4', max: 2, cost: [240, { magnite: 4 }], icon: '⬡' },
  { id: 'shotgun', cls: 'engineer', name: '霰弹改装', desc: '霰弹枪伤害 +20%，备弹 +25%', max: 2, cost: [300, { jadiz: 5 }], icon: '▤' },
  { id: 'launcher', cls: 'engineer', name: '榴弹装药', desc: '榴弹爆炸范围 +20%', max: 2, cost: [300, { enor: 5 }], icon: '◉' },
  // 枪手
  { id: 'spin', cls: 'gunner', name: '高速转管', desc: '机枪预热更快，射速 +12%', max: 2, cost: [300, { magnite: 5 }], icon: '⁂' },
  { id: 'belt', cls: 'gunner', name: '加长弹链', desc: '机枪备弹 +35%', max: 2, cost: [280, { croppa: 5 }], icon: '▦' },
  { id: 'shield', cls: 'gunner', name: '强化护盾发生器', desc: '护盾持续时间 +3 秒，范围更大', max: 2, cost: [340, { jadiz: 5 }], icon: '◐' },
  { id: 'cannon', cls: 'gunner', name: '高爆炮弹', desc: '加农炮伤害 +25%', max: 2, cost: [320, { enor: 5 }], icon: '➤' },
  { id: 'zip', cls: 'gunner', name: '滑索锚桩', desc: '滑索弹药 +2', max: 1, cost: [220, { magnite: 4 }], icon: '⇀' },
  // 侦察兵
  { id: 'grapple', cls: 'scout', name: '轻量抓钩', desc: '抓钩冷却 -25%', max: 2, cost: [260, { jadiz: 5 }], icon: '☍' },
  { id: 'weak', cls: 'scout', name: '弱点专精', desc: '弱点伤害倍率 +0.5', max: 2, cost: [320, { enor: 5 }], icon: '◎' },
  { id: 'rifle', cls: 'scout', name: '稳定枪管', desc: '步枪伤害 +18%', max: 2, cost: [300, { croppa: 5 }], icon: '╾' },
  { id: 'flaregun', cls: 'scout', name: '强光照明弹', desc: '照明弹更亮、持续更久', max: 2, cost: [220, { magnite: 4 }], icon: '✦' },
  { id: 'boomstick', cls: 'scout', name: '鹿弹改装', desc: '双管霰弹枪弹丸 +3', max: 2, cost: [280, { jadiz: 5 }], icon: '▥' },
];

export function upgradeCost(up, tier) {
  const mul = [1, 1.9, 3.2][tier] || 1;
  const gold = Math.round((up.cost[0] * mul) / 10) * 10;
  const mins = {};
  for (const k in up.cost[1]) mins[k] = Math.ceil(up.cost[1][k] * mul);
  return { gold, mins };
}

export function xpForLevel(level) {
  return Math.round(600 + (level - 1) * 260 + (level - 1) * (level - 1) * 22);
}

// ---------- 任务控制台词 ----------
export const RADIO = {
  drop: [
    '空降舱已着陆。记住，你们的家人会为你们骄傲的——大概吧。',
    '着陆确认。提醒一下：公司的保险不覆盖「被虫子吃掉」。',
    '你们到了。开始干活，别让公司失望。',
  ],
  swarm: [
    '侦测到大规模虫群正在逼近！建议你们停止摸鱼。',
    '虫潮来袭！它们看起来不太高兴。',
    '地震仪读数异常——很多条腿正在朝你们移动。',
    '注意，虫群！希望你们的枪已经上膛。',
  ],
  swarmEnd: ['虫群信号减弱。干得漂亮，矿工。', '虫潮退去。统计一下伤亡——算了，别统计了。'],
  nitraLow: ['硝晶不足。记住，没有弹药就没有绩效。'],
  resupply: ['补给仓已投放。别把弹药浪费在石头上。'],
  mule: ['矿骡正在赶来。它比你们任何人都可靠。'],
  deposit: ['矿物已入库。会计部门向你们致以最敷衍的感谢。'],
  primaryDone: [
    '主要目标完成！现在呼叫撤离，别让我等太久。',
    '配额达成。撤离舱已待命，返程不报销加班费。',
  ],
  extraction: ['撤离舱正在钻下来！倒计时开始，虫子们也知道了。'],
  podLanded: ['撤离舱已着陆！立刻进去，除非你想永远留在下面。'],
  egg: ['你们惊动了虫巢……准备迎接欢迎仪式。', '虫卵已取出。母虫对此表示强烈抗议。'],
  cocoon: ['虫茧破裂！侦测到大型生物信号——祝你们好运。'],
  bossDead: ['目标已消灭。难以置信，你们居然真的做到了。'],
  death: ['生命信号丢失。我们会想念你的……的工作效率。'],
  victory: ['撤离成功！矿物已入账，下次任务别迟到。'],
  lowHp: ['你的生命体征很糟糕。找点红糖晶，或者干脆别受伤。'],
  scan: ['地形扫描完成。矿脉已标记在你们的 HUD 上。'],
  noNitra: ['硝晶不足 80，无法呼叫补给仓。'],
};

export const TIPS = [
  'WASD 移动 · 空格跳跃 · Shift 冲刺 · 鼠标瞄准',
  '数字键 1–5 或滚轮切换武器 · R 换弹 · G 手雷 · F 照明弹',
  '左键使用当前武器 · 右键是武器的副功能',
  '十字镐（1）可以挖穿岩层 —— 地形是 100% 可破坏的',
  '靠近矿骡按 E 存入矿物；C 召唤矿骡；X 花费 80 硝晶呼叫补给仓',
  'Tab 地形扫描：标记附近的矿脉与任务目标',
  '红糖晶可以回血，硝晶用来呼叫补给仓',
  '爆头（弱点）伤害翻倍，禁卫异虫要绕到背后打',
  '头顶的罗盘会指示任务目标、矿骡与撤离舱的方向',
];
