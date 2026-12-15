// 실제 브라우저로 기본 흐름 확인: node scripts/e2e.mjs  (먼저 npm run build)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const exe = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
].find((p) => existsSync(p));
const port = 4179;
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
  const box = await cv.boundingBox();
  const at = async (wx, wy) => {
    const s = await page.evaluate(([x, y]) => window.__mycad.toScreen({ x, y }), [wx, wy]);
    return { x: box.x + s.x, y: box.y + s.y };
  };
  const click = async (wx, wy, opts) => { const p = await at(wx, wy); await page.mouse.move(p.x, p.y); await page.mouse.click(p.x, p.y, opts); };
  const type = async (t) => { await page.keyboard.type(t); await page.keyboard.press('Enter'); };
  const count = () => page.evaluate(() => window.__mycad.doc.entities.length);

  // 사각형: 좌표 입력
  await cv.click();
  await page.keyboard.press('r');
  await type('0,0');
  await type('80,40');
  // 원: 중심 클릭 + 반지름 입력
  await page.keyboard.press('c');
  await type('120,20');
  await type('15');
  // 선: 길이 입력
  await page.keyboard.press('l');
  await type('0,60');
  await type('@100,0');
  await page.keyboard.press('Escape');
  if ((await count()) !== 3) fail(`도형 개수 ${await count()}`);
  await page.click('[data-act="fit"]');

  // 치수: 사각형 아래쪽 끝점 스냅
  await page.keyboard.press('d');
  await click(0.3, 0.3);
  await click(79.7, 0.2);
  await click(40, -15);
  const dim = await page.evaluate(() => window.__mycad.doc.entities.at(-1));
  if (dim.type !== 'dim' || dim.kind !== 'horizontal' || Math.abs(dim.b.x - 80) > 1e-6) fail('치수 ' + JSON.stringify(dim));
  // 반지름 치수
  await page.click('[data-tool="ddim"]');
  await click(135, 20);
  await click(140, 30);
  const rd = await page.evaluate(() => window.__mycad.doc.entities.at(-1));
  if (rd.type !== 'rdim' || rd.r !== 15) fail('지름 치수');

  // 선택 후 높이 입력
  await page.keyboard.press('Escape');
  await click(40, 40);
  await page.fill('#props input[data-k="height"]', '25');
  await page.press('#props input[data-k="height"]', 'Enter');
  await page.locator('#props input[data-k="height"]').dispatchEvent('change');
  const h = await page.evaluate(() => window.__mycad.doc.entities[0].height);
  if (h !== 25) fail('높이 ' + h);

  // 실행취소/다시
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await page.screenshot({ path: 'scripts/shot-2d.png' });

  // 2D+3D 보기
  await page.click('[data-view="split"]');
  await page.waitForSelector('#view3d canvas');
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'scripts/shot-split.png' });

  // 내보내기
  for (const act of ['export-svg', 'export-dxf', 'export-png', 'export-stl']) {
    const dl = page.waitForEvent('download', { timeout: 5000 });
    await page.click('.dropdown > button');
    await page.click(`[data-act="${act}"]`);
    const d = await dl;
    console.log('내보내기', act, d.suggestedFilename());
  }
  // Space = Enter: 좌표 확정, 명령 끝내기, 마지막 명령 반복
  await page.click('[data-view="2d"]').catch(() => {});
  await cv.click();
  await page.keyboard.press('Escape');
  const prompt = () => page.locator('#prompt').textContent();
  await page.keyboard.press('l');
  await page.keyboard.type('0,-40 @30,0 ');
  if ((await count()) !== 6) fail('Space 좌표 확정 ' + (await count()));
  await page.keyboard.press(' ');
  if (!(await prompt()).startsWith('선택')) fail('Space 명령 끝내기: ' + (await prompt()));
  await page.keyboard.press(' ');
  if (!(await prompt()).startsWith('선')) fail('Space 명령 반복: ' + (await prompt()));
  await page.keyboard.press('Escape');
  // 글자 내용에서는 Space 가 띄어쓰기
  await page.click('[data-act="fit"]');
  await page.keyboard.press('t');
  await click(40, 20);
  await page.keyboard.type('A B');
  await page.keyboard.press('Enter');
  const tx = await page.evaluate(() => window.__mycad.doc.entities.at(-1));
  if (tx.type !== 'text' || tx.text !== 'A B') fail('글자 띄어쓰기 ' + JSON.stringify(tx));
  await page.keyboard.press('Escape');
  // 터치패드: 가로 성분 있는 휠은 화면 이동, ctrl+휠(핀치)은 확대
  const wheel = (o) => page.evaluate((o) => document.querySelector('#canvas').dispatchEvent(new WheelEvent('wheel', { clientX: 400, clientY: 300, deltaMode: 0, bubbles: true, cancelable: true, ...o })), o);
  const v0 = await page.evaluate(() => ({ ...window.__mycad.view }));
  await wheel({ deltaX: 30, deltaY: 12.5 });
  const v1 = await page.evaluate(() => ({ ...window.__mycad.view }));
  if (v1.scale !== v0.scale || v1.cx === v0.cx || v1.cy >= v0.cy) fail('터치패드 이동 ' + JSON.stringify([v0, v1]));
  await wheel({ deltaY: -10, ctrlKey: true });
  const v2 = await page.evaluate(() => ({ ...window.__mycad.view }));
  if (!(v2.scale > v1.scale)) fail('핀치 확대');

  // 새로고침 후 자동 저장 복원
  await page.reload();
  if ((await count()) !== 7) fail('자동 저장 복원 실패');
  if (errors.length) fail('페이지 오류: ' + errors.join(' / '));
  console.log('E2E 통과');
} finally {
  await browser?.close();
  server.kill();
}
