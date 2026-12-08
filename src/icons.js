// 现代极简工业矢量图标系统（武器/任务/标签/企业徽章/全息通信标）
// 职业肖像、群系风景、精酿酒杯与图鉴生物均已全面升级为实时离屏 3D PBR 工作室渲染（见 src/thumbnails.js）
const S = (body, vb = '0 0 24 24') =>
  `<svg class="ico" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  // 武器 / 工具（清晰极简线性工程轮廓）
  pickaxe: S('<path d="M14.5 4.2c2.8 0 5.3 1.7 6.3 4.3l-2.1.9c-1.1-1.7-2.7-2.6-4.7-2.7L5.2 19.6l-1.8-1.8L12.7 6.9c-1.8-.3-3.5.1-5.1 1L6.7 6c2.1-1.3 4.8-1.9 7.8-1.8z" fill="currentColor" stroke="none"/>'),
  flamethrower: S('<path d="M12.2 3c2.2 3 4.8 5.2 4.8 9.1a5 5 0 0 1-10 0c0-2 .8-3.5 1.9-4.9.3 1.4 1.2 2.2 2.1 2.2.8 0 1.2-2.2 1.2-6.4z" fill="currentColor" fill-opacity="0.22"/><path d="M12 11.4c1.1 1.1 1.8 2 1.8 3.1a1.8 1.8 0 1 1-3.6 0c0-1.1.7-2 1.8-3.1z" fill="currentColor" stroke="none"/>'),
  cryocannon: S('<path d="M12 2.5v19M2.5 12h19M5.2 5.2l13.6 13.6M18.8 5.2 5.2 18.8"/><path d="m10 4.5 2 2 2-2M10 19.5l2-2 2 2M4.5 10l2 2-2 2M19.5 10l-2 2 2 2"/>'),
  drills: S('<path d="M3 8.5h6.8L21 12 9.8 15.5H3z" fill="currentColor" fill-opacity="0.18"/><path d="M9.8 8.5v7M13.4 9.7l-.9 4.6M16.8 10.8l-.6 2.4"/>'),
  satchel: S('<rect x="4" y="7.5" width="16" height="11" rx="2" fill="currentColor" fill-opacity="0.16"/><path d="M4 12.5h16M9.5 7.5V5.5h5v2"/><circle cx="12" cy="12.5" r="2" fill="#ff5e4d" stroke="none"/>'),
  shotgun: S('<path d="M2.5 14.5 6 12.5h14.5v-3H7.2l-1 2M9.5 12.5v4M14 12.5h4"/>'),
  launcher: S('<path d="M3 15l3-2h12a2 2 0 0 0 2-2V9.2a2 2 0 0 0-2-2H8l-2 3-3 1z" fill="currentColor" fill-opacity="0.18"/><circle cx="11.2" cy="11.1" r="2"/><path d="M19.5 9v4"/>'),
  sentry: S('<path d="M5 9.8h11l3-1v4l-3-1H5z" fill="currentColor" fill-opacity="0.18"/><path d="M10.5 11.8v4.2M10.5 16l-5 5M10.5 16l5 5M10.5 16v5"/>'),
  platformgun: S('<polygon points="4,13 8,10.2 16,10.2 20,13 16,15.8 8,15.8" fill="currentColor" fill-opacity="0.22"/><path d="M4 13v3l4 2.8h8L20 16v-3M12 4v4.8M9.4 6.8 12 8.8l2.6-2"/>'),
  minigun: S('<rect x="3" y="9.5" width="6" height="6" rx="1" fill="currentColor" fill-opacity="0.22"/><path d="M9 9.5h12M9 12.5h12M9 15.5h12M15 8.5v8M19 8.5v8"/>'),
  cannon: S('<path d="M2.5 13h3.8l2-3.8h12.8v5.6H8.3l-2-1H2.5z" fill="currentColor" fill-opacity="0.2"/><path d="M17 9.2v5.6M11 14.8l-1.8 4.2"/>'),
  shieldgen: S('<path d="M12 3.2 19.5 6v6c0 4.2-3.2 7.2-7.5 8.8-4.3-1.6-7.5-4.6-7.5-8.8V6L12 3.2z" fill="currentColor" fill-opacity="0.18"/><path d="M12 7.5v9M8.2 11.8h7.6"/>'),
  zipline: S('<path d="M3.5 18.2 20.5 6"/><circle cx="5.2" cy="17" r="1.9" fill="currentColor" stroke="none"/><circle cx="18.8" cy="7.2" r="1.9" fill="currentColor" stroke="none"/><path d="M10.2 13.5 12 17.2l1.8-3.7"/>'),
  rifle: S('<path d="M2.5 14l4-1h14.5v-2H8.2V9.2h5.8V11M10.2 13l-1 4h2l1-4"/>'),
  boomstick: S('<path d="M2.5 15l4-2 2-4h12.5v2H9.2M9.2 11h11.8v2H8.2l-2 3"/>'),
  grapple: S('<path d="M4.5 19.5 16 8"/><path d="M12 4.5h7.5V12M14 14l5.5-1.8M10 10l1.8-5.5"/>'),
  flaregun: S('<path d="M12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5M5.4 5.4l2.5 2.5M16.1 16.1l2.5 2.5M18.6 5.4l-2.5 2.5M7.9 16.1l-2.5 2.5"/><circle cx="12" cy="12" r="2.8" fill="currentColor" stroke="none"/>'),

  // 任务类型
  mining: S('<polygon points="12,2.5 19,9.2 12,21.5 5,9.2" fill="currentColor" fill-opacity="0.22"/><path d="M5 9.2h14M12 2.5l2.8 6.7L12 21.5 9.2 9.2 12 2.5z"/>'),
  egg: S('<path d="M12 3.2c4 0 6.8 5.4 6.8 10.2a6.8 6.8 0 0 1-13.6 0C5.2 8.6 8 3.2 12 3.2z" fill="currentColor" fill-opacity="0.22"/><path d="M6.8 11.5c3.4 1.3 7 1.3 10.4 0M7 15.2c3.2 1.1 6.8 1.1 10 0"/>'),
  elimination: S('<polygon points="12,3 18.2,7 18.2,13.8 15,17 15,20 9,20 9,17 5.8,13.8 5.8,7" fill="currentColor" fill-opacity="0.2"/><circle cx="9.6" cy="10.4" r="1.35" fill="currentColor" stroke="none"/><circle cx="14.4" cy="10.4" r="1.35" fill="currentColor" stroke="none"/>'),
  aquarq: S('<polygon points="12,2.5 18,6.5 19.5,14 12,21.5 4.5,14 6,6.5" fill="currentColor" fill-opacity="0.24"/><path d="M12 2.5v19M4.5 14h15"/>'),

  // 菜单 / 升级 / 通用
  coop: S('<circle cx="9.2" cy="8.2" r="2.7" fill="currentColor" fill-opacity="0.22"/><path d="M4.2 19v-1.8a3.8 3.8 0 0 1 3.8-3.8h2.4a3.8 3.8 0 0 1 3.8 3.8V19"/><circle cx="16.8" cy="9.6" r="2.1" fill="currentColor" fill-opacity="0.18"/><path d="M16 14h1.4a3.4 3.4 0 0 1 3.4 3.4V19"/>'),
  upgrade: S('<polygon points="12,3.2 19.5,10.8 15.5,10.8 15.5,17.5 8.5,17.5 8.5,10.8 4.5,10.8" fill="currentColor" fill-opacity="0.2"/><path d="M5.5 20.8h13"/>'),
  bar: S('<path d="M6 6.5h9v10.5a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6.5z" fill="currentColor" fill-opacity="0.2"/><path d="M15 8.5h2.8a2 2 0 0 1 2 2v2.6a2 2 0 0 1-2 2H15"/><path d="M5.5 6.5c0-1.8 1.8-2.8 3.6-1.9 1.4-1.4 3.8-.9 4.3.5 1.4-.3 2.3.5 2.3 1.4"/>'),
  codex: S('<rect x="5" y="3.2" width="14" height="17.6" rx="1.6" fill="currentColor" fill-opacity="0.14"/><path d="M8.5 7.5h7M8.5 11.5h7M8.5 15.5h4.5"/>'),
  settings: S('<circle cx="12" cy="12" r="3.1"/><path d="M12 2.8v2.2M12 19v2.2M4.8 4.8l1.6 1.6M17.6 17.6l1.6 1.6M2.8 12H5M19 12h2.2M4.8 19.2l1.6-1.6M17.6 6.4l1.6-1.6"/>'),
  armor: S('<path d="M12 2.8 19.5 6v6.5c0 4.3-3.2 7.2-7.5 8.7-4.3-1.5-7.5-4.4-7.5-8.7V6L12 2.8z" fill="currentColor" fill-opacity="0.2"/>'),
  ammo: S('<rect x="5.2" y="6.5" width="2.8" height="12.5" rx="0.8" fill="currentColor" fill-opacity="0.24"/><rect x="10.6" y="4.5" width="2.8" height="14.5" rx="0.8" fill="currentColor" fill-opacity="0.24"/><rect x="16" y="6.5" width="2.8" height="12.5" rx="0.8" fill="currentColor" fill-opacity="0.24"/>'),
  bosco: S('<rect x="4.5" y="7.5" width="15" height="9.2" rx="2.4" fill="currentColor" fill-opacity="0.2"/><circle cx="12" cy="12.1" r="2.4" fill="currentColor" stroke="none"/><path d="M2 10.5h2.5M19.5 10.5H22M8.5 4.2h7M12 4.2v3.3"/>'),
  boots: S('<path d="M6.2 4.2h4.6v7.8l5.8 1.8 1.4 2v3H5.2V4.2z" fill="currentColor" fill-opacity="0.2"/><path d="M3.2 20.8h17.6"/>'),
  weak: S('<polygon points="12,3.2 20.8,12 12,20.8 3.2,12" fill="currentColor" fill-opacity="0.16"/><circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none"/>'),
  power: S('<path d="M13 2.5 4.5 13.8h6.5l-.8 7.7 9.3-11.3H13V2.5z" fill="currentColor" fill-opacity="0.26"/>'),
  trade: S('<path d="M6.5 7.5h12l-3-3M17.5 16.5h-12l3 3"/>'),
  sound: S('<path d="M4.2 10v4h3.8l4.8 3.8V6.2L8 10H4.2z" fill="currentColor" fill-opacity="0.22"/><path d="M16.8 9.2a3.8 3.8 0 0 1 0 5.6M19.4 6.6a7.5 7.5 0 0 1 0 10.8"/>'),
  muted: S('<path d="M4.2 10v4h3.8l4.8 3.8V6.2L8 10H4.2z"/><path d="m16.8 9.2 4.8 5.6M21.6 9.2l-4.8 5.6"/>'),
  mutator: S('<polygon points="12,3.2 20.8,19.2 3.2,19.2" fill="currentColor" fill-opacity="0.18"/><path d="M12 9.2v4.2M12 16.6h.01"/>'),

  // 硬朗军事单色六棱徽章（碳钢白银切面，彻底去除旧版黄蓝撞色）
  crest: `<svg class="crest-svg" viewBox="0 0 96 96" fill="none" aria-hidden="true">
    <polygon points="48,5 85,26 85,70 48,91 11,70 11,26" fill="#111316" stroke="#e6eaee" stroke-width="2.6"/>
    <polygon points="48,13 78,30 78,66 48,83 18,66 18,30" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
    <path d="M29 67 63 33M67 67 33 33" stroke="#9aa2ab" stroke-width="3.2" stroke-linecap="square"/>
    <path d="M51 23c9.5.4 16.5 6.4 19 14.5l-5.6 2.2c-2.2-6.2-7-10.2-13.8-10.8z" fill="#f0f3f5"/>
    <path d="M45 23c-9.5.4-16.5 6.4-19 14.5l5.6 2.2c2.2-6.2 7-10.2 13.8-10.8z" fill="#f0f3f5"/>
    <polygon points="48,31 58,44 53,61 48,67 43,61 38,44" fill="#dfe4e8" stroke="#ffffff" stroke-width="1.2"/>
    <polygon points="48,31 58,44 48,49 38,44" fill="#ffffff"/>
    <polygon points="48,49 58,44 53,61 48,67" fill="#7d8690"/>
  </svg>`,

  // 现代战争硬朗战术电台信道标（零圆角、纯白/军绿信号脉冲）
  radio: `<svg class="mc-svg" viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <rect x="2" y="2" width="36" height="36" fill="rgba(12,14,16,0.72)" stroke="rgba(255,255,255,0.34)" stroke-width="1.2"/>
    <path d="M2 10V2h8M30 2h8v8M38 30v8h-8M10 38H2v-8" stroke="#f0f2f4" stroke-width="1.6"/>
    <path d="M8 20h4l2.5-7 3.5 14 3.2-10 2.3 3H32" stroke="#80bd49" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/>
  </svg>`,
};

// 精致极简几何矿石微标（用于左侧资产栏与 HUD 内联紧凑读数）
export function mineralIcon(color = '#f2c14e') {
  return `<svg class="min-ico" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <polygon points="10,1.5 17,6.2 15,15.8 10,18.8 5,15.8 3,6.2" fill="${color}" fill-opacity="0.24" stroke="${color}" stroke-width="1.4"/>
    <polygon points="10,1.5 17,6.2 10,9.8 3,6.2" fill="${color}" fill-opacity="0.86"/>
    <polygon points="10,9.8 17,6.2 15,15.8 10,18.8" fill="${color}" fill-opacity="0.46"/>
  </svg>`;
}

export function icon(id) {
  return ICONS[id] || ICONS.pickaxe;
}
