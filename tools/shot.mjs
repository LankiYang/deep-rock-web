// 无头自测：打开页面、执行脚本、收集报错、截图
// 用法: node tools/shot.mjs <scenario> [outName]
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scenario = process.argv[2] || 'menu';
const outName = process.argv[3] || scenario;
const shotsDir = path.join(root, 'shots');
fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--disable-gpu-vsync',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errors = [];
const logs = [];
page.on('console', (m) => {
  const t = m.type();
  const txt = m.text();
  if (t === 'error') errors.push(txt);
  else if (t === 'warning') logs.push('[warn] ' + txt);
  else logs.push(txt);
});
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '')));

const url = pathToFileURL(path.join(root, 'index.html')).href + '?autotest=1&scenario=' + scenario;
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(1500);

const shot = async (name) => {
  const p = path.join(shotsDir, `${outName}-${name}.png`);
  await page.screenshot({ path: p });
  console.log('shot ->', p);
};

const scenarios = await import('./scenarios.mjs');
const fn = scenarios[scenario];
if (!fn) {
  console.log('unknown scenario', scenario, 'available:', Object.keys(scenarios).join(','));
} else {
  try {
    await fn({ page, shot, wait: (ms) => page.waitForTimeout(ms) });
  } catch (e) {
    errors.push('SCENARIO ERROR: ' + e.message);
  }
}

console.log('--- logs (' + logs.length + ') ---');
for (const l of logs.slice(-40)) console.log(l);
console.log('--- errors (' + errors.length + ') ---');
for (const e of errors.slice(0, 20)) console.log(e);
await browser.close();
process.exit(errors.length ? 1 : 0);
