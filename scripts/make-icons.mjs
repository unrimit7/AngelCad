// public/icon.svg, icon-maskable.svg 를 PNG 아이콘(192, 512, 180, 32)으로 그리는 스크립트: node scripts/make-icons.mjs
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const exe = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const b = await chromium.launch({ executablePath: exe });
const p = await b.newPage();
const jobs = [
  ['public/icon.svg', 'public/icon-192.png', 192],
  ['public/icon.svg', 'public/icon-512.png', 512],
  ['public/icon.svg', 'public/favicon-32.png', 32],
  ['public/icon-maskable.svg', 'public/icon-maskable-512.png', 512],
  ['public/icon-maskable.svg', 'public/apple-touch-icon.png', 180],
];
for (const [src, out, n] of jobs) {
  await p.setViewportSize({ width: n, height: n });
  await p.setContent(`<style>html,body{margin:0;background:transparent}</style><img src="data:image/svg+xml;base64,${readFileSync(src).toString('base64')}" width="${n}" height="${n}">`);
  await p.screenshot({ path: out, omitBackground: true });
}
await b.close();
