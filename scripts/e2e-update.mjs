// 새 버전 배포 뒤 열린 앱이 알아서 업데이트하는지 확인: node scripts/e2e-update.mjs (빌드를 두 번 함)
import { chromium } from 'playwright-core';
import { spawn, execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const exe = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
].find((p) => existsSync(p));
const build = (v) => execSync('node node_modules/vite/bin/vite.js build', { env: { ...process.env, ANGEL_VERSION: v }, stdio: 'ignore' });
const port = 4182;
const fail = (m) => { throw new Error(m); };
build('test-old');
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  await new Promise((r) => setTimeout(r, 1500));
  browser = await chromium.launch({ executablePath: exe });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true })).newPage();
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // 두 번째로 열 때부터 서비스 워커가 페이지를 맡음 (실제 사용과 같게)
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  if (!(await page.locator('#props').innerHTML()).includes('test-old')) fail('버전 표시 없음');

  // 새 버전 배포
  build('test-new');
  // 아무것도 안 그린 상태: 새 버전 확인(AngelCAD 누르기)만으로 바로 적용되고 알림이 뜸
  await page.click('.brand');
  await page.waitForFunction(() => document.getElementById('toast')?.textContent?.includes('새 버전으로 업데이트했어요'), null, { timeout: 20000 });
  if (!(await page.evaluate(() => document.getElementById('props').innerHTML.includes('test-new')))) fail('새 버전이 아님');

  // 그리는 중이면 바로 다시 열지 않고 '업데이트' 버튼
  await page.click('[data-tool="line"]');
  build('test-newer');
  await page.click('.brand');
  await page.waitForSelector('#updateBar', { timeout: 20000 });
  await page.click('#updateBar .primary');
  await page.waitForFunction(() => document.getElementById('toast')?.textContent?.includes('test-newer'), null, { timeout: 20000 });
  console.log('E2E 업데이트 통과');
} finally {
  await browser?.close();
  server.kill();
  build(''); // 원래 버전으로 다시 빌드
}
