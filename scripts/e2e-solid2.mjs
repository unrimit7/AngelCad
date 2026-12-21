// 빼기 대상, 쉘, 로프트를 화면에서 확인: node scripts/e2e-solid2.mjs  (먼저 npm run build)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find((p) => existsSync(p));
const port = 4181;
const shot = process.argv.includes('--shot') ? process.argv[process.argv.indexOf('--shot') + 1] : null;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
let browser;
const fail = (m) => { throw new Error(m); };
try {
  await new Promise((r) => setTimeout(r, 1500));
  browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const cv = page.locator('#canvas');
  const type = async (t) => { await page.keyboard.type(t); await page.keyboard.press('Enter'); };
  const ents = () => page.evaluate(() => window.__mycad.doc.entities);
  const sel = (ids) => page.evaluate((ids) => window.__mycad.selectIds(ids), ids);
  const prop = async (k, v) => { await page.locator(`#props [data-k="${k}"]`).first().fill(String(v)); await page.locator(`#props [data-k="${k}"]`).first().dispatchEvent('change'); };
  const pick = async (k, v) => page.locator(`#props select[data-k="${k}"]`).selectOption(v);

  // 관(바깥 Ø40, 안 Ø30, 높이 20) + 공(Ø20)
  await cv.click();
  await type('c'); await type('0,0'); await type('20');
  await type('c'); await type('0,0'); await type('15');
  await type('c'); await type('0,0'); await type('10');
  let es = await ents();
  const [po, pi, bl] = es.map((e) => e.id);
  await sel([po]); await prop('height', 20);
  await sel([pi]); await prop('height', 20); await pick('solidOp', 'cut');
  await sel([bl]); await pick('solidKind', 'sphere');
  // 빼기 도형 + 관 바깥 원을 같이 골라 대상 지정
  await sel([pi, po]);
  await page.click('[data-act="cut-target-set"]');
  es = await ents();
  if (JSON.stringify(es.find((e) => e.id === pi).cutTargets) !== JSON.stringify([po])) fail('빼기 대상 ' + JSON.stringify(es));

  // 쉘: 오른쪽에 윗면 열린 상자
  await type('rec'); await type('30,-20'); await type('@40,40');
  es = await ents();
  const cup = es.at(-1).id;
  await sel([cup]); await prop('height', 20); await prop('shell', 2); await pick('shellOpen', 'top');
  es = await ents();
  const c = es.find((e) => e.id === cup);
  if (c.shell !== 2 || c.shellOpen !== 'top') fail('쉘 ' + JSON.stringify(c));

  // 로프트: 사각형(0) → 큰 사각형(15) → 작은 원(40)
  await type('rec'); await type('95,-5'); await type('@10,10');
  await type('rec'); await type('80,-20'); await type('@40,40');
  await type('c'); await type('100,0'); await type('0.0001');
  es = await ents();
  const [l1, l2, l3] = es.slice(-3).map((e) => e.id);
  await sel([l2]); await prop('elevation', 15);
  await sel([l3]); await prop('elevation', 40);
  await sel([l1, l2, l3]);
  await page.click('[data-act="loft-make"]');
  es = await ents();
  const head = es.find((e) => e.id === l1);
  if (JSON.stringify(head.loft) !== JSON.stringify([l2, l3])) fail('로프트 ' + JSON.stringify(head));
  if (!(await page.locator('#props select[data-k="solidKind"] option[value="loft"]').count())) fail('로프트 방식 표시 없음');

  await page.click('[data-act="fit"]');
  await page.click('[data-view="split"]');
  await page.waitForSelector('#view3d canvas');
  await page.waitForTimeout(1500);
  if (shot) await page.screenshot({ path: shot });
  // STL 내보내기 알림에 부피와 덩어리 수
  const dl = page.waitForEvent('download', { timeout: 8000 });
  await page.click('.dropdown > button');
  await page.click('[data-act="export-stl"]');
  await dl;
  await page.waitForTimeout(300);
  const msg = await page.locator('#toast').innerText().catch(() => '');
  console.log('STL 알림:', msg);
  if (!msg.includes('덩어리 4개')) fail('덩어리 수가 4개가 아님');
  if (errors.length) fail('페이지 오류 ' + errors.join('\n'));
  console.log('E2E(빼기 대상/쉘/로프트) 통과');
} finally {
  await browser?.close();
  server.kill();
}
