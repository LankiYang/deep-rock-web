// 材质 / 群系 / 矿物定义
import * as THREE from 'three';

export const MAT = {
  AIR: 0,
  ROCK: 1,
  BEDROCK: 2,
  NITRA: 3,
  MORKITE: 4,
  GOLD: 5,
  REDSUGAR: 6,
  CROPPA: 7,
  ENOR: 8,
  JADIZ: 9,
  MAGNITE: 10,
  BITTER: 11,
  DIRT: 12,
  ORGANIC: 13,
  EGG: 14,
  COCOON: 15,
  PLATFORM: 16,
  HARD: 17,
  POD: 18,
  AQUARQ: 19,
  AQUARQ_ROCK: 20,
  SCORCH: 21,
};

// 资源 key（与存档/结算对应）
export const RES = {
  nitra: { name: '硝晶', color: '#d9534a', desc: '呼叫补给仓的必需品' },
  morkite: { name: '墨晶', color: '#3fd0c9', desc: '主要任务目标矿物' },
  gold: { name: '黄金', color: '#f2c14e', desc: '通用货币' },
  redsugar: { name: '红糖晶', color: '#ff3b6b', desc: '挖到即回复生命，不进背包' },
  croppa: { name: '翠矿', color: '#6fd67a', desc: '升级材料' },
  enor: { name: '紫珍珠', color: '#c07ff0', desc: '升级材料' },
  jadiz: { name: '黄玉', color: '#d7e84a', desc: '升级材料' },
  magnite: { name: '赤铁', color: '#f08a3c', desc: '升级材料' },
  bitter: { name: '苦晶', color: '#ff7ac8', desc: '稀有矿物，价值连城' },
};

const C = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

// glow: 自发光强度（配合 HDR bloom）；hard: 硬度（1=十字镐一下挖穿）
export const MAT_INFO = [];
MAT_INFO[MAT.AIR] = { name: '空气', color: [0, 0, 0], glow: 0, hard: 0 };
MAT_INFO[MAT.ROCK] = { name: '岩层', color: C('#6b6f7a'), glow: 0, hard: 1 };
MAT_INFO[MAT.BEDROCK] = { name: '基岩', color: C('#181a20'), glow: 0, hard: 99 };
MAT_INFO[MAT.NITRA] = { name: '硝晶', color: C('#c81c0c'), glow: 0.16, hard: 1, res: 'nitra' };
MAT_INFO[MAT.MORKITE] = { name: '墨晶', color: C('#0a4e52'), glow: 0.18, hard: 1, res: 'morkite' };
MAT_INFO[MAT.GOLD] = { name: '黄金', color: C('#d48c10'), glow: 0.0, hard: 1, res: 'gold' };
MAT_INFO[MAT.REDSUGAR] = { name: '红糖晶', color: C('#e0220c'), glow: 0.68, hard: 1, res: 'redsugar' };
MAT_INFO[MAT.CROPPA] = { name: '翠矿', color: C('#3ca83c'), glow: 0.14, hard: 1, res: 'croppa' };
MAT_INFO[MAT.ENOR] = { name: '紫珍珠', color: C('#7a7886'), glow: 0.10, hard: 1, res: 'enor' };
MAT_INFO[MAT.JADIZ] = { name: '黄玉', color: C('#4a7228'), glow: 0.24, hard: 1, res: 'jadiz' };
MAT_INFO[MAT.MAGNITE] = { name: '赤铁', color: C('#3b180c'), glow: 0.02, hard: 1, res: 'magnite' };
MAT_INFO[MAT.BITTER] = { name: '苦晶', color: C('#7a2868'), glow: 0.30, hard: 1, res: 'bitter' };
MAT_INFO[MAT.DIRT] = { name: '压实土', color: C('#6e5130'), glow: 0, hard: 2 };
MAT_INFO[MAT.ORGANIC] = { name: '有机质', color: C('#6b1f2c'), glow: 0.12, hard: 1 };
MAT_INFO[MAT.EGG] = { name: '异虫卵', color: C('#ffe047'), glow: 1.4, hard: 1 };
MAT_INFO[MAT.COCOON] = { name: '虫茧', color: C('#853ca8'), glow: 0.45, hard: 1 };
MAT_INFO[MAT.PLATFORM] = { name: '工程平台', color: C('#e59824'), glow: 0.06, hard: 1 };
MAT_INFO[MAT.HARD] = { name: '致密岩', color: C('#3e424e'), glow: 0, hard: 3 };
MAT_INFO[MAT.POD] = { name: '空降舱', color: C('#9e7014'), glow: 0, hard: 99 };
MAT_INFO[MAT.AQUARQ] = { name: '耀晶核', color: C('#28c8ff'), glow: 1.55, hard: 1 };
MAT_INFO[MAT.AQUARQ_ROCK] = { name: '耀晶脉岩', color: C('#2c4460'), glow: 0.28, hard: 1 };
MAT_INFO[MAT.SCORCH] = { name: '焦黑炽岩', color: C('#161314'), glow: 0.16, hard: 1 };

// ---------- 群系（严格对照原版 5 大群系实机色彩、碎面岩质与大气纵深） ----------
export const BIOMES = {
  crystal: {
    id: 'crystal',
    name: '晶簇洞穴',
    desc: '深石油青板岩与浅灰尘岩台地间林立着黑曜紫电晶簇。',
    rockA: C('#23545e'),
    rockB: C('#133038'),
    rockC: C('#7b8d8e'),
    fog: C('#07141a'),
    fogDensity: 0.016,
    ambient: 0.48,
    ambientColor: C('#527c86'),
    deco: 'crystal',
    decoColorA: C('#4cc8ff'),
    decoColorB: C('#9658e8'),
    particles: 'dust',
    particleColor: C('#9ed4de'),
    sky: C('#050e13'),
  },
  fungus: {
    id: 'fungus',
    name: '菌沼',
    desc: '幽绿苔藓与湿润橄榄褐岩交错的毒沼，藤蔓与孢子漫天。',
    rockA: C('#365924'),
    rockB: C('#1c3314'),
    rockC: C('#748d36'),
    fog: C('#081809'),
    fogDensity: 0.022,
    ambient: 0.46,
    ambientColor: C('#648e48'),
    deco: 'mushroom',
    decoColorA: C('#68eba8'),
    decoColorB: C('#d8d452'),
    particles: 'spore',
    particleColor: C('#a8f078'),
    sky: C('#061106'),
  },
  magma: {
    id: 'magma',
    name: '熔火核心',
    desc: '炭灰冷峻玄武岩布满炽热火山熔岩裂隙，热浪火星四溅。',
    rockA: C('#3a3735'),
    rockB: C('#1a1818'),
    rockC: C('#625e59'),
    fog: C('#1e0903'),
    fogDensity: 0.020,
    ambient: 0.52,
    ambientColor: C('#a65c3a'),
    deco: 'magma',
    decoColorA: C('#ff7d2e'),
    decoColorB: C('#f2b652'),
    particles: 'ember',
    particleColor: C('#ff9640'),
    sky: C('#140502'),
  },
  salt: {
    id: 'salt',
    name: '盐坑',
    desc: '深赤红血陶岩壁配雪白盐霜台地，高耸玫瑰红盐晶柱。',
    rockA: C('#8f241c'),
    rockB: C('#48110e'),
    rockC: C('#d8cfc8'),
    fog: C('#180a08'),
    fogDensity: 0.017,
    ambient: 0.45,
    ambientColor: C('#ad6658'),
    deco: 'salt',
    decoColorA: C('#f6e8e2'),
    decoColorB: C('#c82a34'),
    particles: 'dust',
    particleColor: C('#e6d2c8'),
    sky: C('#120706'),
  },
  glacial: {
    id: 'glacial',
    name: '冰封岩层',
    desc: '深邃钴青反光玄冰洞壁与厚重纯白积雪台地，寒雾呼啸。',
    rockA: C('#195d86'),
    rockB: C('#0c2f48'),
    rockC: C('#d2e4f0'),
    fog: C('#071826'),
    fogDensity: 0.019,
    ambient: 0.54,
    ambientColor: C('#7cb2d6'),
    deco: 'ice',
    decoColorA: C('#5ad8ff'),
    decoColorB: C('#2b80c8'),
    particles: 'snow',
    particleColor: C('#e4f2fc'),
    sky: C('#05121e'),
  },
};

export const BIOME_ORDER = ['crystal', 'fungus', 'magma', 'salt', 'glacial'];

export function matColorArray(matId, biome, out, o) {
  const info = MAT_INFO[matId];
  if (matId === MAT.ROCK) {
    out[o] = biome.rockA[0];
    out[o + 1] = biome.rockA[1];
    out[o + 2] = biome.rockA[2];
  } else {
    // 矿物/装饰在地形上降低饱和度（UI 与图鉴仍用原色），避免大面积高饱和色块
    const r = info.color[0], g = info.color[1], b = info.color[2];
    const l = (r + g + b) / 3;
    const k = matId === MAT.GOLD || matId === MAT.MAGNITE ? 1.0 : 0.74;
    out[o] = l + (r - l) * k;
    out[o + 1] = l + (g - l) * k;
    out[o + 2] = l + (b - l) * k;
  }
}
