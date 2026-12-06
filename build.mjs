// 打包：src/main.js -> 单文件 index.html（three 内联，双击即可运行，无需服务器）
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dev = process.argv.includes('--dev');

const result = await build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: !dev,
  write: false,
  target: ['chrome100', 'firefox100', 'edge100'],
  legalComments: 'none',
  logLevel: 'warning',
});

let js = result.outputFiles[0].text;
js = js.replace(/<\/script/gi, '<\\/script');

const tplPath = path.join(root, 'src/index.template.html');
let html = fs.readFileSync(tplPath, 'utf8');
const css = fs.readFileSync(path.join(root, 'src/style.css'), 'utf8');
html = html.replace('/*__CSS__*/', () => css);
html = html.replace('/*__JS__*/', () => js);

const out = path.join(root, 'index.html');
fs.writeFileSync(out, html, 'utf8');
console.log(`built ${out}  ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
