// 游戏数据：职业 / 武器 / 敌人 / 升级 / 任务 / 异常词缀 / 岩心酒馆 / 图鉴 / 台词

export const CLASSES = {
  driller: {
    id: 'driller',
    name: '钻机手',
    tag: '破障 · 控场',
    color: '#ff8a3c',
    desc: '动力钻机可以凿穿一切岩层，火焰喷射器在地面留下粘性火海。适合开路与近距清场。',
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
    desc: '自动炮台提供持续火力，塑钢平台枪能在深渊上铺出落脚点。适合防守与搭建。',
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
    desc: '转管机枪压制一切，护盾发生器与滑索让你进退自如。适合正面硬刚与守点。',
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
    desc: '抓钩枪带你飞上穹顶，双管霰弹可借后坐力滞空，照明弹照亮黑暗。适合探路与点杀。',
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
// ammo: 备弹；mag: 弹匣；dmg: 单发伤害；rpm: 射速；alt: 右键副功能说明
export const WEAPONS = {
  pickaxe: { name: '十字镐', kind: 'melee', icon: 'pickaxe', armorBreak: 2.2, alt: '右键：重击劈砍（范围破岩）' },
  // 钻机手
  flamethrower: {
    name: 'MK-4 炙岩喷火器', kind: 'flame', icon: 'flamethrower',
    ammo: 320, dmg: 7.5, range: 12, cone: 0.28, burn: 16, burnTime: 3.4,
    desc: '锥形烈焰，点燃敌人并在地面留下粘性火海；命中冻结目标触发「温度冲击」。',
    alt: '右键：喷射凝固汽油团',
  },
  cryocannon: {
    name: '急冻射线枪', kind: 'cryo', icon: 'cryocannon',
    ammo: 280, dmg: 2.2, range: 10, cone: 0.24, freeze: 0.095,
    desc: '冻结敌人使其承受额外伤害；命中燃烧目标触发「温度冲击」200 破甲爆发！',
    alt: '右键：凝结冰矛（穿刺高伤，耗弹 25）',
  },
  drills: {
    name: '强化动力钻机', kind: 'drill', icon: 'drills',
    heat: 8.0, digR: 1.85, dps: 75, range: 3.1, armorBreak: 2.5,
    desc: '双头螺旋钻持续粉碎岩层与重甲，注意过热。',
    alt: '右键：高压散热排气',
  },
  satchel: {
    name: 'C4 炸药包', kind: 'satchel', icon: 'satchel',
    ammo: 3, dmg: 320, radius: 6.6, digR: 3.9, armorBreak: 3.5,
    desc: '投出后显示红色警戒圈，右键远程引爆。',
    alt: '右键：引爆全部炸药包',
  },
  // 工程师
  shotgun: {
    name: '「断路器」霰弹枪', kind: 'hitscan', icon: 'shotgun',
    ammo: 48, mag: 8, dmg: 9.5, pellets: 8, spread: 0.075, rpm: 95, reload: 1.75, range: 42, falloff: [11, 28], armorBreak: 1.55,
    desc: '近距离毁灭性打击，右键可发射收束重弹。',
    alt: '右键：双发收束重击',
  },
  launcher: {
    name: '「深核」榴弹发射器', kind: 'projectile', icon: 'launcher',
    ammo: 18, mag: 6, dmg: 140, radius: 4.5, speed: 36, gravity: 15, rpm: 75, reload: 2.1, armorBreak: 2.6,
    desc: '抛物线榴弹，大范围高爆破岩与碎甲。',
    alt: '右键：引爆空中榴弹（空爆）',
  },
  sentry: {
    name: 'LMG 哨戒炮台', kind: 'sentry', icon: 'sentry',
    ammo: 0,
    desc: '部署自动索敌炮台（靠近按 E 补充弹药）。',
    alt: '右键：回收最近炮台',
  },
  platformgun: {
    name: '塑钢平台枪', kind: 'platform', icon: 'platformgun',
    ammo: 12, speed: 45, gravity: 4, radius: 2.8,
    desc: '射出塑钢泡沫平台，缓冲坠落并铺出道路。',
    alt: '右键：脚下紧急生成平台',
  },
  // 枪手
  minigun: {
    name: '「铅暴」转管机枪', kind: 'minigun', icon: 'minigun',
    ammo: 750, dmg: 9.5, rpm: 960, spread: 0.034, spinUp: 0.48, weak: 1.3, range: 72, falloff: [28, 60], heatMax: 9.0, armorBreak: 1.45,
    desc: '弹链直供无需换弹，预热后倾泻弹雨，注意枪管热量。',
    alt: '右键：保持枪管预热空转',
  },
  cannon: {
    name: '「飓风」火箭加农炮', kind: 'projectile', icon: 'cannon',
    ammo: 24, mag: 6, dmg: 155, radius: 5.0, speed: 64, gravity: 4, rpm: 70, reload: 2.3, armorBreak: 2.8,
    desc: '重型火箭炮弹，大范围爆炸与强效碎甲。',
    alt: '右键：高速穿甲平射弹',
  },
  shieldgen: {
    name: '护盾发生器', kind: 'shield', icon: 'shieldgen',
    ammo: 3, cooldown: 16, radius: 5.8, duration: 8.5,
    desc: '投出六角力场穹顶，阻挡弹幕、加速护盾回充并减速异虫。',
    alt: '右键：立即在脚下展开护盾',
  },
  zipline: {
    name: '滑索发射器', kind: 'zipline', icon: 'zipline',
    ammo: 3,
    desc: '连接两点架设滑索，按 E 搭乘，空格跳离，Shift 加速。',
    alt: '右键：连接另一端 / 取消锚点',
  },
  // 侦察兵
  rifle: {
    name: 'GK-7 脉冲步枪', kind: 'hitscan', icon: 'rifle',
    ammo: 270, mag: 30, dmg: 14, pellets: 1, spread: 0.01, rpm: 520, reload: 1.5, range: 95, falloff: [42, 85], weak: 1.5, armorBreak: 1.15,
    desc: '高精度步枪，点射弱点威力惊人。',
    alt: '右键：精准开镜瞄准',
  },
  boomstick: {
    name: '「拼装」双管霰弹枪', kind: 'hitscan', icon: 'boomstick',
    ammo: 40, mag: 2, dmg: 12, pellets: 10, spread: 0.105, rpm: 180, reload: 1.35, range: 32, falloff: [8, 22], armorBreak: 1.65,
    desc: '贴脸爆发极高，空中双发可利用「特制火药」反向推进。',
    alt: '右键：双管齐射（附带后坐飞跃）',
  },
  grapple: {
    name: '抓钩枪', kind: 'grapple', icon: 'grapple',
    cooldown: 3.2, range: 38, speed: 29,
    desc: '把自己拉向准星所指的位置，空格可提前松钩借力跃起。',
    alt: '右键：提前松钩',
  },
  flaregun: {
    name: '高能照明弹枪', kind: 'flaregun', icon: 'flaregun',
    ammo: -1,
    desc: '钉入岩壁的高强度长效照明弹，照亮整座穹顶。',
    alt: '右键：暖光广角照明弹',
  },
  // 通用
  flare: { name: '照明弹', kind: 'flare', icon: 'flaregun' },
  grenade: { name: '手雷', kind: 'grenade', icon: 'satchel' },
};

export const GRENADES = {
  axe: { name: '冲击斧', ammo: 6, dmg: 160, radius: 2.3, desc: '高伤害飞斧，命中弱点威力惊人。' },
  lure: { name: '全息诱饵', ammo: 4, dmg: 110, radius: 5.6, lure: 7.5, desc: '投影矮人全息影像吸引虫群，随后爆炸。' },
  cluster: { name: '集束手雷', ammo: 4, dmg: 120, radius: 5.0, bomblets: 4, desc: '爆炸后分裂出 4 枚子母弹。' },
  ifg: { name: '抑制力场雷', ammo: 5, radius: 6.8, duration: 9.0, desc: '大幅减速敌人，并使其承受 +35% 伤害。' },
};

// ---------- 敌人（14 种） ----------
export const ENEMIES = {
  swarmer: {
    name: '蜂拥幼虫', hp: 16, speed: 6.6, dmg: 5, radius: 0.34, height: 0.4, cost: 0.5, scale: 0.56, reach: 1.15,
    desc: '成群结队的小型异虫，单只很弱，但从不单独出现。',
    tip: '火焰、十字镐重击与范围武器能瞬间清空它们。',
  },
  grunt: {
    name: '工兵异虫', hp: 90, speed: 4.1, dmg: 11, radius: 0.72, height: 0.95, cost: 2, scale: 1, reach: 1.75,
    armorType: 'light', armorHp: 32, armorMul: 0.78,
    desc: '虫潮的中坚力量，背部覆有轻甲，会从岩壁和地下钻出包围你。',
    tip: '发光的口器与头部是弱点（2 倍伤害），或用霰弹击碎轻甲。',
  },
  slasher: {
    name: '撕裂者', hp: 155, speed: 4.8, dmg: 18, radius: 0.8, height: 1.05, cost: 3, scale: 1.12, reach: 1.95,
    armorType: 'medium', armorHp: 58, armorMul: 0.68,
    desc: '前肢进化成骨质镰刀，身披中甲，攻击凶猛且会造成短暂减速。',
    tip: '黑红条纹甲壳极易辨认，靠近前优先点杀弱点或破甲。',
  },
  exploder: {
    name: '自爆虫', hp: 28, speed: 6.1, dmg: 52, radius: 0.6, height: 0.85, cost: 2, scale: 0.9, reach: 2.5,
    desc: '体内充满不稳定熔液，靠近后引爆，能炸穿岩层。',
    tip: '爆头击杀可直接使其哑火，或在虫群中引爆波及同类。',
  },
  spitter: {
    name: '吐酸虫', hp: 120, speed: 3.6, dmg: 13, radius: 0.75, height: 1.15, cost: 3.5, scale: 1.05, reach: 20, ranged: true,
    desc: '远程单位，会预判走位抛射腐蚀酸液。',
    tip: '利用掩体躲避弹道，或让岩蜂无人机优先集火。',
  },
  webspitter: {
    name: '织网喷射虫', hp: 72, speed: 4.3, dmg: 8, radius: 0.65, height: 0.95, cost: 2.5, scale: 0.94, reach: 22, ranged: true,
    desc: '喷射荧光紫蛛网，命中后会短暂遮蔽视野边缘并大幅减速。',
    tip: '血量偏脆，侦察兵步枪或岩蜂无人机可迅速清除。',
  },
  warden: {
    name: '虫群守卫', hp: 310, speed: 3.0, dmg: 10, radius: 0.95, height: 1.35, cost: 6, scale: 1.15, reach: 16, support: true,
    desc: '散发粉紫增益光环的指挥虫，为周围 10 米内异虫提供减伤与回血。',
    tip: '优先击碎它背部高亮的粉红囊泡（2.5 倍弱点）。',
  },
  praetorian: {
    name: '禁卫异虫', hp: 620, speed: 3.1, dmg: 24, radius: 1.3, height: 1.7, cost: 10, scale: 1, reach: 2.85, armor: 0.42,
    armorType: 'heavy', armorHp: 145, armorMul: 0.38,
    desc: '重甲巨虫，正面硬壳减伤极高，持续轰击可彻底打碎其重甲暴露躯体！',
    tip: '绕到背后攻击发光的翠绿腺体（2.6 倍弱点），或用爆破/急冻+烈焰触发温度冲击。',
  },
  mactera: {
    name: '飞螳', hp: 145, speed: 6.4, dmg: 10, radius: 0.85, height: 0.8, cost: 4, scale: 1.0, reach: 22, flying: true, ranged: true,
    desc: '飞行异虫，盘旋在半空连射三发酸液弹。',
    tip: '腹部橙黄弱点非常显眼，蓄力开火时是最佳点杀窗口。',
  },
  dreadnought: {
    name: '无畏巨虫', hp: 3000, speed: 3.6, dmg: 36, radius: 2.6, height: 3.3, cost: 0, scale: 1, reach: 5.2, boss: true, armor: 0.35,
    desc: '三阶段终极 Boss：拥有可击破的再生重甲壳，会冲撞穿岩、烈焰扇射、召唤幼虫与双连震地。',
    tip: '先打碎黄色重甲条暴露背部囊泡，震地时及时跳跃可躲避冲击波！',
  },
  oppressor: {
    name: '铁甲压迫虫', hp: 880, speed: 2.85, dmg: 26, radius: 1.45, height: 1.85, cost: 13, scale: 1.08, reach: 3.1,
    armorType: 'unbreakable', armorHp: 99999, armorMul: 0, digs: true, oppressor: true,
    desc: '移动堡垒般的超重甲巨虫，正面厚盾可完全弹开实弹，并能掘岩前进、发动强击退震地波。',
    tip: '正面子弹完全无效！绕背集火翠绿尾部弱点，或用十字镐重击、高爆与冰火温度冲击克制。',
  },
  detonator: {
    name: '熔岩巨爆虫', hp: 1550, speed: 2.35, dmg: 56, radius: 1.95, height: 2.85, cost: 18, scale: 1, reach: 4.5,
    digs: true, detonator: true,
    desc: '浑身布满高爆熔岩囊泡的恐怖巨兽，能直接挖穿岩壁追猎矿工，死后将引发毁天灭地的球形巨爆！',
    tip: '远距离点射背部 3 处发光囊泡（2.5 倍弱点），临死前迅速撤离 9 米以上；冻结击杀可使其哑火！',
  },
  gold_detonator: {
    name: '黄金巨爆虫', hp: 1750, speed: 2.35, dmg: 56, radius: 1.95, height: 2.85, cost: 22, scale: 1, reach: 4.5,
    digs: true, detonator: true, golden: true,
    desc: '极度稀有的 24K 纯金变异巨爆虫！引爆瞬间会将整座 12 米直径的巨型球形弹坑岩壁全部镀为纯金矿脉！',
    tip: '切勿冻结击杀！将其引入封闭岩洞中击杀引爆，即可收获一座价值连城的纯金矿坑！',
  },
  leech: {
    name: '洞顶捕食触手', hp: 155, speed: 0, dmg: 16, radius: 0.72, height: 0.95, cost: 0, scale: 1, reach: 15,
    ceiling: true,
    desc: '蛰伏在黑暗洞窟穹顶的伏击捕食者，发现下方矿工后会垂下发光猩红触手将其吊起吞噬。',
    tip: '进入黑暗大厅先打一发照明弹看清头顶！听到尖啸立刻奔跑躲开，或呼唤队友/岩蜂火速营救！',
  },
};

// ---------- 任务（4 种） ----------
export const MISSIONS = {
  mining: {
    name: '采矿远征',
    icon: 'mining',
    desc: '深入洞穴采集指定数量的墨晶并存入矿骡，然后呼叫撤离。',
    objective: '采集墨晶',
    target: 'morkite',
  },
  egg: {
    name: '虫蛋狩猎',
    icon: 'egg',
    desc: '挖出岩壁有机巢中的异虫卵并运回矿骡（左键可抛投）。每颗卵都会惊动虫群。',
    objective: '收集异虫卵',
    target: 'eggs',
  },
  elimination: {
    name: '歼灭行动',
    icon: 'elimination',
    desc: '找到紫色虫茧并射击或挖破，击败三阶段无畏巨虫。',
    objective: '击杀无畏巨虫',
    target: 'bosses',
  },
  aquarq: {
    name: '定点采集',
    icon: 'aquarq',
    desc: '从发光蓝晶脉中挖出耀晶核运回矿骡（可抛投）。随时间推移虫群压力不断升级。',
    objective: '回收耀晶核',
    target: 'aquarqs',
  },
};
export const MISSION_ORDER = ['mining', 'egg', 'elimination', 'aquarq'];

// ---------- 副目标类型（每次任务随机 1 种） ----------
export const SECONDARIES = {
  fossil: { id: 'fossil', name: '异星化石', color: '#e8dcc0', verb: '采集' },
  boolo: { id: 'boolo', name: '幽光菌盖', color: '#a57cff', verb: '采摘' },
  bloom: { id: 'bloom', name: '岩壁圣花', color: '#fff3d1', verb: '采摘' },
};

// ---------- 洞穴异常 / 警告词缀 ----------
export const MUTATORS = {
  none: { id: 'none', name: '标准勘探', kind: 'none', bonus: 0, desc: '无特殊地质或生态异常。', color: '#98a2b5' },
  goldrush: { id: 'goldrush', name: '黄金矿潮', kind: 'anomaly', bonus: 0.15, desc: '黄金矿脉数量翻倍，战利品甲虫更多。', color: '#f7c948' },
  lowgrav: { id: 'lowgrav', name: '低重力场', kind: 'anomaly', bonus: 0.1, desc: '重力降至 58%，跳跃更高且不易摔伤。', color: '#58e6ff' },
  rich: { id: 'rich', name: '富矿脉', kind: 'anomaly', bonus: 0.2, desc: '制作矿物与硝晶储量显著增加。', color: '#6fd67a' },
  critweak: { id: 'critweak', name: '弱点暴击', kind: 'anomaly', bonus: 0.15, desc: '所有敌人弱点伤害倍率额外 +40%。', color: '#ffd24a' },
  swarm: { id: 'swarm', name: '致密虫群', kind: 'warning', bonus: 0.35, desc: '虫潮更频繁且蜂拥幼虫暴增，奖励 +35%。', color: '#ff5a4a' },
  lethal: { id: 'lethal', name: '致命异虫', kind: 'warning', bonus: 0.4, desc: '敌人伤害 +30%，但经验与奖金 +40%。', color: '#ff8a3c' },
  doublexp: { id: 'doublexp', name: '双倍经验', kind: 'anomaly', bonus: 0.0, xpMul: 2.0, desc: '任务结算获得双倍职业经验！', color: '#c07ff0' },
};
export const MUTATOR_ORDER = ['none', 'goldrush', 'lowgrav', 'rich', 'critweak', 'doublexp', 'swarm', 'lethal'];

// ---------- 岩心酒馆：今日特饮（单次任务生效） ----------
export const BEERS = [
  { id: 'redrock', name: '红岩烈酒', cost: 80, color: '#ff5a6a', desc: '下次任务最大生命值 +30%。', tag: '生命 +30%' },
  { id: 'darkmorkite', name: '暗黑墨晶黑啤', cost: 90, color: '#2adbd1', desc: '下次任务所有挖矿产出 +25%。', tag: '采矿 +25%' },
  { id: 'rockymtn', name: '碎石者麦酒', cost: 75, color: '#f09a43', desc: '下次任务十字镐挖掘范围 +30%，破岩功率 +1。', tag: '破岩强化' },
  { id: 'slayer', name: '杀手蜂酒', cost: 85, color: '#ffd24a', desc: '下次任务十字镐重击冷却 -40%，伤害 +35%。', tag: '重击冷却' },
  { id: 'tunnelrat', name: '坑道鼠特饮', cost: 65, color: '#7ddc6a', desc: '下次任务坠落伤害 -55%，移动速度 +10%。', tag: '轻盈迅捷' },
];

// ---------- 矿物交易所基准价 ----------
export const TRADE_PRICES = {
  croppa: { buy: 55, sell: 32 },
  enor: { buy: 65, sell: 38 },
  jadiz: { buy: 60, sell: 35 },
  magnite: { buy: 60, sell: 35 },
};

export const HAZARDS = [
  { level: 1, name: '学徒', tag: '轻松探矿', hp: 0.72, dmg: 0.52, speed: 0.85, budget: 0.64, atkCdMul: 1.32, projSpd: 0.84, eliteRate: 0.00, xp: 1.0, swarmEvery: 1.24, calmMul: 1.28 },
  { level: 2, name: '助手', tag: '标准作业', hp: 0.92, dmg: 0.78, speed: 0.96, budget: 0.88, atkCdMul: 1.12, projSpd: 0.94, eliteRate: 0.02, xp: 1.25, swarmEvery: 1.08, calmMul: 1.08 },
  { level: 3, name: '工匠', tag: '高危深潜', hp: 1.12, dmg: 1.06, speed: 1.06, budget: 1.16, atkCdMul: 0.96, projSpd: 1.04, eliteRate: 0.06, xp: 1.6, swarmEvery: 0.96, calmMul: 0.94 },
  { level: 4, name: '专家', tag: '极限危机', hp: 1.34, dmg: 1.38, speed: 1.16, budget: 1.46, atkCdMul: 0.84, projSpd: 1.14, eliteRate: 0.11, xp: 2.1, swarmEvery: 0.86, calmMul: 0.82 },
  { level: 5, name: '大师', tag: '致命绝境', hp: 1.56, dmg: 1.72, speed: 1.26, budget: 1.78, atkCdMul: 0.74, projSpd: 1.24, eliteRate: 0.16, xp: 2.8, swarmEvery: 0.76, calmMul: 0.72 },
];

// ---------- 升级（保留原有全部 25 个 ID + 新增博斯科与通用升级） ----------
export const UPGRADES = [
  // 通用
  { id: 'armor', cls: 'all', name: '强化护甲', desc: '最大生命值 +25', max: 3, cost: [220, {}], icon: 'armor' },
  { id: 'shieldcap', cls: 'all', name: '护盾电容', desc: '护盾上限 +15，回充更快', max: 3, cost: [240, {}], icon: 'shieldgen' },
  { id: 'ammo', cls: 'all', name: '弹药背带', desc: '所有武器备弹 +20%', max: 2, cost: [260, { croppa: 4 }], icon: 'ammo' },
  { id: 'pickaxe', cls: 'all', name: '淬火十字镐', desc: '挖掘范围 +15%，近战伤害 +30%，重击冷却 -2s', max: 2, cost: [180, { magnite: 4 }], icon: 'pickaxe' },
  { id: 'flares', cls: 'all', name: '照明弹挂架', desc: '照明弹上限 +2，燃烧更久且回充更快', max: 2, cost: [150, {}], icon: 'flaregun' },
  { id: 'boots', cls: 'all', name: '火箭推进靴', desc: '移动速度 +6%，坠落伤害 -25%', max: 2, cost: [220, { jadiz: 3 }], icon: 'boots' },
  { id: 'bosco_dmg', cls: 'all', name: '岩蜂穿甲机炮', desc: '无人机机炮与火箭伤害 +35%', max: 2, cost: [260, { croppa: 4 }], icon: 'bosco' },
  { id: 'bosco_mine', cls: 'all', name: '岩蜂采矿激光', desc: '无人机采矿速度 +45%，照明更强', max: 2, cost: [210, { enor: 3 }], icon: 'power' },
  { id: 'bosco_revive', cls: 'all', name: '岩蜂除颤模块', desc: '单人任务额外救援次数 +1', max: 2, cost: [340, { jadiz: 4, magnite: 4 }], icon: 'bosco' },
  // 钻机手
  { id: 'fuel', cls: 'driller', name: '加压燃料罐', desc: '火焰喷射器燃料 +35%', max: 2, cost: [260, { magnite: 5 }], icon: 'flamethrower' },
  { id: 'burn', cls: 'driller', name: '高温喷嘴', desc: '火焰、粘性火海与灼烧伤害 +25%', max: 3, cost: [300, { croppa: 5 }], icon: 'flamethrower' },
  { id: 'drill', cls: 'driller', name: '金刚石钻头', desc: '钻机挖掘范围 +20%，更耐热', max: 2, cost: [280, { magnite: 6 }], icon: 'drills' },
  { id: 'satchel', cls: 'driller', name: '重型炸药包', desc: '炸药包 +1，爆炸范围 +15%', max: 2, cost: [340, { enor: 4 }], icon: 'satchel' },
  { id: 'cryo', cls: 'driller', name: '液氮循环', desc: '冻结速度与冰矛伤害 +35%', max: 2, cost: [300, { jadiz: 4 }], icon: 'cryocannon' },
  // 工程师
  { id: 'turretdmg', cls: 'engineer', name: '炮台穿甲弹', desc: '炮台伤害 +30%，弹仓 +60', max: 3, cost: [280, { croppa: 5 }], icon: 'sentry' },
  { id: 'turret2', cls: 'engineer', name: '双联炮台', desc: '可同时部署 2 座炮台', max: 1, cost: [520, { enor: 8, jadiz: 4 }], icon: 'sentry' },
  { id: 'platform', cls: 'engineer', name: '平台扩容', desc: '平台弹药 +4', max: 2, cost: [240, { magnite: 4 }], icon: 'platformgun' },
  { id: 'shotgun', cls: 'engineer', name: '霰弹改装', desc: '霰弹枪伤害 +20%，备弹 +25%', max: 2, cost: [300, { jadiz: 5 }], icon: 'shotgun' },
  { id: 'launcher', cls: 'engineer', name: '榴弹装药', desc: '榴弹爆炸范围 +20%', max: 2, cost: [300, { enor: 5 }], icon: 'launcher' },
  // 枪手
  { id: 'spin', cls: 'gunner', name: '高速转管', desc: '机枪预热更快，射速 +12%', max: 2, cost: [300, { magnite: 5 }], icon: 'minigun' },
  { id: 'belt', cls: 'gunner', name: '加长弹链', desc: '机枪备弹 +35%，散热加快', max: 2, cost: [280, { croppa: 5 }], icon: 'ammo' },
  { id: 'shield', cls: 'gunner', name: '强化护盾发生器', desc: '护盾持续时间 +3 秒，范围更大', max: 2, cost: [340, { jadiz: 5 }], icon: 'shieldgen' },
  { id: 'cannon', cls: 'gunner', name: '高爆炮弹', desc: '加农炮伤害 +25%', max: 2, cost: [320, { enor: 5 }], icon: 'cannon' },
  { id: 'zip', cls: 'gunner', name: '滑索锚桩', desc: '滑索弹药 +2', max: 1, cost: [220, { magnite: 4 }], icon: 'zipline' },
  // 侦察兵
  { id: 'grapple', cls: 'scout', name: '轻量抓钩', desc: '抓钩冷却 -25%', max: 2, cost: [260, { jadiz: 5 }], icon: 'grapple' },
  { id: 'weak', cls: 'scout', name: '弱点专精', desc: '弱点伤害倍率 +0.4', max: 2, cost: [320, { enor: 5 }], icon: 'weak' },
  { id: 'rifle', cls: 'scout', name: '稳定枪管', desc: '步枪伤害 +18%', max: 2, cost: [300, { croppa: 5 }], icon: 'rifle' },
  { id: 'flaregun', cls: 'scout', name: '强光照明弹', desc: '照明弹更亮、持续更久', max: 2, cost: [220, { magnite: 4 }], icon: 'flaregun' },
  { id: 'boomstick', cls: 'scout', name: '鹿弹改装', desc: '双管霰弹枪弹丸 +3', max: 2, cost: [280, { jadiz: 5 }], icon: 'boomstick' },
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

// ---------- 战地敬礼欢呼台词（V 键） ----------
export const SALUTES = [
  '岩神启动！',
  '破岩开道，无往不利！',
  '四矮齐心，其利断岩！',
  '矿脉在前，永不退缩！',
  '不抛弃任何一个战友！',
  '岩神在上，满载而归！',
  '干杯，兄弟！岩神启动！',
];

// ---------- 任务控制台词 ----------
export const RADIO = {
  drop: [
    '空降舱已着陆。记住，安全返回才是最高绩效。',
    '着陆确认。提醒一下：星际矿业保险不覆盖「被虫潮吞没」。',
    '你已抵达玄岩星深处。岩蜂 X-17 无人机已就位，开始行动！',
  ],
  swarm: [
    '侦测到大规模虫群正在逼近！建议你停止摸鱼。',
    '虫潮来袭！它们看起来不太高兴。',
    '地震仪读数异常——很多条腿正在朝你移动。',
    '注意，虫群！希望你的枪已经上膛。',
  ],
  swarmEnd: ['虫群信号减弱。趁休整窗口采矿、存矿或呼叫补给吧。', '虫潮已清扫！抓紧宝贵的喘息时间推进矿道。'],
  nitraLow: ['硝晶不足。记住，没有弹药就没有绩效。'],
  resupply: ['补给仓正在钻孔下落！注意别站在绿色信标下面。'],
  mule: ['矿骡正在赶来。它比你们任何人都可靠。'],
  deposit: ['矿物已入库。会计部门向你致以最敷衍的感谢。'],
  primaryDone: [
    '主要目标完成！现在去矿骡旁按 E 呼叫撤离，别让我等太久。',
    '配额达成。撤离舱已待命，返程不报销加班费。',
  ],
  extraction: ['撤离舱正在钻下来！顺着绿色导航信标冲回撤离点！'],
  podLanded: ['撤离舱已着陆，舱门斜坡已放下！立刻登舱！'],
  egg: ['你惊动了虫巢……准备迎接欢迎仪式。', '虫卵已取出。母虫对此表示强烈抗议。'],
  aquarq: ['耀晶核已挖出！快搬回矿骡，可以按左键抛投。'],
  cocoon: ['虫茧破裂！侦测到高能生物信号——先击破它的重甲壳！'],
  bossPhase: ['警告！无畏巨虫重甲再生并进入狂暴阶段！'],
  bossArmor: ['重甲已击破！全力攻击背部发光囊泡！'],
  bossDead: ['目标已消灭。难以置信，你居然真的做到了。'],
  revive: ['岩蜂 X-17 正在为你除颤救援！站起来，矿工！'],
  death: ['生命信号丢失。我们会想念你的……工作效率。'],
  victory: ['撤离成功！矿物已入账，回岩心酒馆来一杯吧！'],
  lowHp: ['你的生命体征很糟糕。找点红糖晶，或者干脆别受伤。'],
  scan: ['声呐脉冲已发射。矿脉与目标已同步至全息雷达。'],
  noNitra: ['硝晶不足 80，无法呼叫补给仓。'],
  lootbug: ['那是只战利品甲虫。你可以按 E 摸摸它，或者……嗯，我什么也没说。'],
  detonator: ['高能地震警报！侦测到熔岩巨爆虫正在凿穿岩壁——立刻拉开安全距离！'],
  goldDetonator: ['扫描仪爆表了！前方出现极其稀有的黄金巨爆虫！让它在岩壁间引爆，整座坑都会变成纯金！'],
  oppressor: ['侦测到铁甲压迫虫！它的正面重盾会弹开一切实弹，绕后攻击或使用爆破！'],
  leechGrab: ['紧急警报！洞顶捕食触手抓住了矿工！全队立刻抬头集火营救！'],
};

export const TIPS = [
  'WASD 移动 · 空格跳跃/攀爬岩沿 · Shift 冲刺 · Ctrl 蹲下',
  '按 T 或鼠标中键发射激光标记，指挥岩蜂 X-17 无人机自动挖矿、点杀或照明',
  '按 V 高举十字镐战地敬礼「岩神启动！」—— 队友与无人机也会回应你',
  '按住左键可连续挥镐挖矿；右键可发动「十字镐重击」大范围破岩',
  '每把武器都有右键副功能：开镜、双管飞跃、冰矛、预热转管、引爆 C4 等',
  '照明弹（F）会随时间自动回充；Tab 发射 3D 声呐脉冲并可展开全息洞穴图',
  '靠近矿骡按 E 存矿；C 呼叫矿骡；X 花费 80 硝晶呼叫补给仓',
  '遇到圆滚滚的战利品甲虫？按 E 抚摸它会掉金块，击杀会爆出大量硝晶与黄金',
  '携带虫卵或耀晶核时按左键可向前抛投，方便跨越地形或快速应战',
  '爆头与发光腺体都是弱点；遇到虫群守卫请优先点杀以解除周围减伤光环',
  '冰火交替攻击可触发「温度冲击」造成 200 点无视护甲爆发；挖断矿脉背后岩石可触发整片悬空崩解！',
  '进入黑暗大洞穴前记得朝洞顶打一发照明弹——小心蛰伏在穹顶的捕食触手！',
];
