// 블록 모음 내보내기/가져오기, .mycad 열 때 블록이 모음에 들어가는지 브라우저로 확인: node scripts/e2e-blocks.mjs (먼저 npm run build)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const exe = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
].find((p) => existsSync(p));
const port = 4181;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
let browser;
const fail = (m) => { throw new Error(m); };
const lib = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('angelcad.blocks') ?? '[]').map((b) => b.name));
const L = (id, x1, y1, x2, y2) => ({ id, type: 'line', a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
try {
  await new Promise((r) => setTimeout(r, 1500));
  browser = await chromium.launch({ executablePath: exe });
  const errors = [];

  // PC 1: 블록 모음을 파일로 내보내기
  const c1 = await browser.newContext({ acceptDownloads: true });
  const p1 = await c1.newPage();
  p1.on('pageerror', (e) => errors.push(e.message));
  await p1.goto(`http://localhost:${port}/`);
  await p1.evaluate((ents) => localStorage.setItem('angelcad.blocks', JSON.stringify([{ name: '볼트', ents }, { name: '너트', ents }])), [L('a', 0, 0, 10, 0)]);
  await p1.keyboard.type('I');
  await p1.keyboard.press('Space');
  await p1.waitForSelector('#blockDlg[open]');
  const [dl] = await Promise.all([p1.waitForEvent('download'), p1.click('#blockDlg [data-kact=export]')]);
  const file = await dl.path();
  const text = readFileSync(file, 'utf8');
  if (!text.includes('angelcad-blocks') || !text.includes('너트')) fail('내보낸 파일 내용이 이상함');

  // PC 2: 빈 브라우저에서 가져오기
  const c2 = await browser.newContext();
  const p2 = await c2.newPage();
  p2.on('pageerror', (e) => errors.push(e.message));
  await p2.goto(`http://localhost:${port}/`);
  await p2.evaluate(() => localStorage.removeItem('angelcad.blocks'));
  await p2.click('body');
  await p2.keyboard.type('I');
  await p2.keyboard.press('Space');
  await p2.waitForSelector('#blockDlg[open]');
  await p2.setInputFiles('#blockFile', file);
  await p2.waitForFunction(() => (localStorage.getItem('angelcad.blocks') ?? '').includes('너트'));
  if ((await p2.locator('#blockList tr').count()) !== 2) fail('가져온 뒤 목록 2개가 아님');

  // .mycad 를 열면 그 안의 블록이 모음에 추가됨
  const doc = { format: 'mycad', version: 1, entities: [{ id: 'i', type: 'insert', name: '와셔', p: { x: 5, y: 5 }, ents: [L('w', 0, 0, 3, 0)] }] };
  await p2.click('#blockDlg [data-kact=close]');
  await p2.setInputFiles('#fileInput', { name: 'a.mycad', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) });
  await p2.waitForFunction(() => (localStorage.getItem('angelcad.blocks') ?? '').includes('와셔'));

  // DXF 의 블록 정의를 목록에 보이고 '모음에 저장'
  const dxf = ['0', 'SECTION', '2', 'BLOCKS', '0', 'BLOCK', '2', 'PIN', '10', '0', '20', '0', '0', 'CIRCLE', '8', '0', '10', '0', '20', '0', '40', '2', '0', 'ENDBLK', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', '0', 'ENDSEC', '0', 'EOF', ''].join('\r\n');
  await p2.keyboard.type('I');
  await p2.keyboard.press('Space');
  await p2.waitForSelector('#blockDlg[open]');
  await p2.setInputFiles('#blockFile', { name: 'b.dxf', mimeType: 'application/dxf', buffer: Buffer.from(dxf) });
  await p2.waitForFunction(() => document.querySelector('#blockList')?.textContent?.includes('PIN'));
  await p2.locator('#blockList tr', { hasText: 'PIN' }).locator('[data-kact=keep]').click();
  const names = await lib(p2);
  if (!names.includes('PIN') || !names.includes('와셔') || !names.includes('볼트')) fail('모음: ' + names.join(','));
  if (errors.length) fail('페이지 오류: ' + errors.join(' | '));
  console.log('블록 모음 e2e 통과:', names.join(', '));
} finally {
  await browser?.close();
  server.kill();
}
