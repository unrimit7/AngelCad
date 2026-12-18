// 휴대폰 화면(터치)으로 모바일 모드 흐름 확인: node scripts/e2e-touch.mjs  (먼저 npm run build)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const exe = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
].find((p) => existsSync(p));
const port = 4180;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
let browser;
const fail = (m) => { throw new Error(m); };
const shot = process.argv.includes('--shot');
try {
  await new Promise((r) => setTimeout(r, 1500));
  browser = await chromium.launch({ executablePath: exe });
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: shot ? 2 : 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  if (!(await page.evaluate(() => document.body.classList.contains('touch')))) fail('터치 모드가 자동으로 켜지지 않음');
  const cdp = await context.newCDPSession(page);
  const box = await page.locator('#canvas').boundingBox();
  const at = async (wx, wy) => {
    const s = await page.evaluate(([x, y]) => window.__mycad.toScreen({ x, y }), [wx, wy]);
    return { x: box.x + s.x, y: box.y + s.y };
  };
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
  /** 한 손가락: from 에서 눌러 to 로 끌고 뗌 (to 없으면 제자리 탭) */
  const drag = async (from, to = from, steps = 6) => {
    await touch('touchStart', [from]);
    for (let i = 1; i <= steps; i++) await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
    await touch('touchEnd', []);
  };
  const tapW = async (wx, wy) => { const p = await at(wx, wy); await drag(p); };
  const ents = () => page.evaluate(() => window.__mycad.doc.entities);
  const key = async (k) => page.click(`#keypad [data-key="${k}"]`);
  const keys = async (s) => { for (const c of s) await key(c); };
  const dbg = async (m) => process.env.DEBUG && console.log(m, JSON.stringify(await ents()), await page.locator('#prompt').textContent());

  // 선 도구: 탭으로 첫 점, 키패드로 @50,0 확인
  await page.click('[data-tool="line"]');
  await tapW(0, 0);
  await dbg('탭 후');
  await page.click('[data-act="keypad"]');
  if (await page.locator('#keypad').isHidden()) fail('키패드가 안 열림');
  await keys('@50,0');
  await key('enter');
  await dbg('키패드 후');
  await page.click('[data-act="keypad"]'); // 키패드가 캔버스를 가리지 않게 닫기
  // 끌어서 놓은 자리에 점 (누른 곳이 아니라 뗀 곳)
  const p1 = await at(50, 0), p2 = await at(50, 30);
  await drag({ x: p1.x - 40, y: p1.y + 40 }, p2);
  await dbg('끌기 후');
  await page.click('#touchbar [data-key="esc"]');
  let e = await ents();
  if (e.length !== 2) fail(`선 개수 ${e.length}`);
  if (Math.abs(e[0].b.x - e[0].a.x - 50) > 1e-9 || Math.abs(e[0].b.y - e[0].a.y) > 1e-9) fail('키패드 좌표 ' + JSON.stringify(e[0]));
  // 두 번째 선은 첫 선 끝점(50,0)에서 시작해 손가락을 뗀 (50,30) 근처로
  if (Math.abs(e[1].a.x - e[0].b.x) > 1e-9 || Math.abs(e[1].b.x - 50) > 0.5 || Math.abs(e[1].b.y - 30) > 0.5) fail('끌어 놓기 점 ' + JSON.stringify(e[1]));

  // 끝점 스냅이 손가락 거리(넓게)로 잡히는지: 끝점에서 15px 떨어진 곳을 탭
  await page.click('[data-tool="circle"]');
  const c0 = await at(0, 0);
  await drag({ x: c0.x + 15, y: c0.y - 3 });
  await page.click('[data-act="keypad"]');
  await keys('10');
  await key('enter');
  await page.click('[data-act="keypad"]');
  e = await ents();
  const circ = e.at(-1);
  if (circ.type !== 'circle' || Math.hypot(circ.c.x - e[0].a.x, circ.c.y - e[0].a.y) > 1e-9 || circ.r !== 10) fail('원/스냅 ' + JSON.stringify(circ));

  // 두 손가락 확대: 도형은 안 생기고 배율만 바뀜
  const n0 = e.length;
  const s0 = await page.evaluate(() => window.__mycad.view.scale);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await touch('touchStart', [{ x: cx - 30, y: cy }, { x: cx + 30, y: cy }]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [{ x: cx - 30 - i * 12, y: cy }, { x: cx + 30 + i * 12, y: cy }]);
  await touch('touchEnd', []);
  const s1 = await page.evaluate(() => window.__mycad.view.scale);
  if (!(s1 > s0 * 1.8)) fail(`핀치 확대 ${s0} → ${s1}`);
  if ((await ents()).length !== n0) fail('핀치 중에 도형이 생김');
  await page.click('[data-act="fit"]');

  // 선택: 탭으로 선택, 그립을 끌어 끝점 옮기기
  await page.click('#touchbar [data-key="esc"]');
  await tapW(25, 0);
  const sel = await page.evaluate(() => window.__mycad.selection());
  if (sel.length !== 1 || sel[0] !== e[0].id) fail('탭 선택 ' + JSON.stringify(sel));
  const g = await at(0, 0), gTo = await at(-20, 0);
  // 그립 옆 10px 를 눌러도 잡힘
  await drag({ x: g.x + 2, y: g.y + 10 }, gTo);
  e = await ents();
  if (Math.abs(e[0].a.x + 20) > 0.5) fail('그립 끌기 ' + JSON.stringify(e[0]));
  // 터치 복사/붙여넣기 버튼: 선택한 선을 복사해서 탭한 곳에 붙임
  const nBefore = (await ents()).length;
  await page.click('[data-act="copy-clip"]');
  await page.click('[data-act="paste-clip"]');
  await tapW(0, 30);
  if ((await ents()).length !== nBefore + 1) fail('터치 붙여넣기 ' + (await ents()).length);
  await page.click('[data-act="undo"]:visible');
  // 빈 곳 탭: 선택 해제
  await tapW(-5, 25);
  if ((await page.evaluate(() => window.__mycad.selection())).length) fail('빈 곳 탭 선택 해제');

  // 연속선: 확인 버튼으로 끝내기
  await page.click('[data-tool="polyline"]');
  await tapW(0, -20); await tapW(30, -20); await tapW(30, -40);
  await page.click('#touchbar [data-key="enter"]');
  e = await ents();
  if (e.at(-1).type !== 'polyline' || e.at(-1).pts.length !== 3) fail('연속선 ' + JSON.stringify(e.at(-1)));

  // 속성 패널 열기 (좁은 화면)
  if (process.env.DEBUG) await page.screenshot({ path: 'C:/Users/JUNG/AppData/Local/Temp/claude/s/234991644918/scratchpad/m2.png' });
  await page.click('[data-act="props"]');
  if (await page.locator('#props').isHidden()) fail('속성 패널이 안 열림');
  await page.click('[data-act="props"]');

  // 휴대폰 파일 선택: 종류 제한 없음, 이름이 .txt 로 바뀐 DXF 도 내용으로 열림
  if (await page.locator('#fileInput').getAttribute('accept')) fail('휴대폰인데 파일 종류 제한(accept)이 있음');
  const dxf = '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n11\n70\n21\n0\n0\nENDSEC\n0\nEOF\n';
  await page.locator('#fileInput').setInputFiles({ name: '도면.dxf.txt', mimeType: 'text/plain', buffer: Buffer.from(dxf) });
  await page.waitForFunction(() => window.__mycad.doc.entities.length === 1);
  if ((await ents())[0].b.x !== 70) fail('.txt 로 바뀐 DXF ' + JSON.stringify(await ents()));

  // 메뉴 숨기기: 도면이 화면 전체, 위 오른쪽 막대로 되돌리기
  const h0 = (await page.locator('#canvas').boundingBox()).height;
  await page.click('#topbar [data-act="hideui"]');
  const cb = await page.locator('#canvas').boundingBox();
  if (cb.height < 760 || cb.width < 380 || await page.locator('#tools').isVisible()) fail(`메뉴 숨기기 ${h0} → ${cb.width}x${cb.height}`);
  if (!(await page.locator('#floatPrompt').textContent())) fail('숨긴 동안 명령 안내 없음');
  // 글자 찾기 (휴대폰: 찾기 버튼)
  await page.evaluate(() => {
    const m = window.__mycad;
    m.doc.entities.push({ id: 't1', type: 'text', p: { x: 500, y: 0 }, text: 'MICOM 보드', size: 2 }, { id: 't2', type: 'text', p: { x: 500, y: -50 }, text: 'micom 커넥터', size: 2 });
  });
  await page.click('#floatBar [data-act="find"]');
  await page.fill('#findInput', 'micom');
  if ((await page.locator('#findCount').textContent()) !== '1/2') fail('찾기 개수 ' + await page.locator('#findCount').textContent());
  if ((await page.evaluate(() => window.__mycad.selection()))[0] !== 't1') fail('첫 찾은 글자 선택');
  const vs = await page.evaluate(() => ({ ...window.__mycad.view }));
  if (Math.abs(vs.cy - 1) > 0.5 || vs.scale * 2 < 14) fail('찾은 글자로 화면 이동/확대 ' + JSON.stringify(vs));
  await page.click('#findBar [data-find="next"]');
  if ((await page.evaluate(() => window.__mycad.selection()))[0] !== 't2') fail('다음 찾기');
  await page.fill('#findInput', '없는말');
  if ((await page.locator('#findCount').textContent()) !== '없음') fail('없는 글자');
  await page.click('#findBar [data-find="close"]');
  await page.click('#floatBar [data-act="hideui"]');
  if (!(await page.locator('#tools').isVisible())) fail('메뉴 다시 보이기');

  // 앱 설치 버튼: 브라우저가 설치할 수 있다고 알려 주면 보임
  if (await page.locator('#installBtn').isVisible()) fail('설치 버튼이 처음부터 보임');
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt: async () => { window.__prompted = true; }, userChoice: Promise.resolve({ outcome: 'accepted' }) })));
  await page.click('#installBtn');
  if (!(await page.evaluate(() => window.__prompted))) fail('설치 창을 안 띄움');

  // 터치 모드 끄기는 기억됨
  await page.click('[data-act="touchui"]');
  if (await page.evaluate(() => document.body.classList.contains('touch'))) fail('터치 모드가 안 꺼짐');
  await page.reload();
  if (await page.evaluate(() => document.body.classList.contains('touch'))) fail('터치 끔이 기억되지 않음');
  await page.click('[data-act="touchui"]');

  if (shot) {
    // 그리는 중 화면 (돋보기, 키패드)
    await page.click('[data-tool="line"]');
    const a = await at(0, 0), b = await at(40, 25);
    await drag(a);
    await page.click('[data-act="keypad"]');
    await touch('touchStart', [{ x: b.x - 20, y: b.y }]);
    await touch('touchMove', [b]);
    await page.screenshot({ path: process.argv[process.argv.indexOf('--shot') + 1] });
    await touch('touchEnd', []);
    // 메뉴 숨기고 글자 찾기 화면
    await page.click('[data-act="keypad"]');
    await page.click('#topbar [data-act="hideui"]');
    await page.evaluate(() => window.__mycad.doc.entities.push({ id: 't3', type: 'text', p: { x: 10, y: 5 }, text: 'MICOM 보드', size: 3 }));
    await page.click('#floatBar [data-act="find"]');
    await page.fill('#findInput', 'micom');
    await page.screenshot({ path: process.argv[process.argv.indexOf('--shot') + 1].replace(/\.png$/, '-find.png') });
  }
  if (errors.length) fail('페이지 오류: ' + errors.join(' / '));
  console.log('E2E 터치 통과');
} finally {
  await browser?.close();
  server.kill();
}
