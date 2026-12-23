// 실제 브라우저로 기본 흐름 확인: node scripts/e2e.mjs  (먼저 npm run build)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';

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
  await type('rec');
  await type('0,0');
  await type('80,40');
  // 원: 중심 클릭 + 반지름 입력
  await type('c');
  await type('120,20');
  await type('15');
  // 선: 길이 입력
  await type('l');
  await type('0,60');
  await type('@100,0');
  await page.keyboard.press('Escape');
  if ((await count()) !== 3) fail(`도형 개수 ${await count()}`);
  await page.click('[data-act="fit"]');

  // 치수: 사각형 아래쪽 끝점 스냅
  await type('d');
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
  // 끼워맞춤 기호: Ø30 g6 → ISO 286 표의 편차가 자동으로
  await page.keyboard.press('Escape');
  await click(120, 20);
  await page.fill('#props input[data-k="tolFit"]', 'g6');
  await page.locator('#props input[data-k="tolFit"]').dispatchEvent('change');
  const fitTol = await page.evaluate(() => window.__mycad.doc.entities.at(-1).tol);
  const fitNote = await page.locator('#props').innerText();
  if (fitTol?.mode !== 'dev' || fitTol.fit !== 'g6' || !fitNote.includes('-0.007 / -0.020')) fail('끼워맞춤 ' + JSON.stringify(fitTol));
  console.log('끼워맞춤', fitTol.fit, '-0.007 / -0.020');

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
  // 3D 프린트: 사각형 안에 원을 그려 빼기(관통 구멍)로 바꾸고 3MF 로 내보내기
  await page.click('[data-view="2d"]');
  await cv.click();
  await page.keyboard.press('Escape');
  await type('c');
  await type('40,20');
  await type('8');
  await page.keyboard.press('Escape');
  await click(48, 20);
  await page.fill('#props input[data-k="height"]', '25');
  await page.locator('#props input[data-k="height"]').dispatchEvent('change');
  await page.selectOption('#props select[data-k="solidOp"]', 'cut');
  const hole = await page.evaluate(() => window.__mycad.doc.entities.at(-1));
  if (hole.type !== 'circle' || hole.solidOp !== 'cut' || hole.height !== 25) fail('빼기 원 ' + JSON.stringify(hole));
  // 구멍 입구 모따기 (카운터싱크)
  await page.selectOption('#props select[data-k="edgeKind"]', 'chamfer');
  await page.fill('#props input[data-k="edgeTop"]', '2');
  await page.locator('#props input[data-k="edgeTop"]').dispatchEvent('change');
  const hole2 = await page.evaluate(() => window.__mycad.doc.entities.at(-1));
  if (hole2.edgeTop !== 2 || hole2.edgeKind !== 'chamfer') fail('모따기 ' + JSON.stringify(hole2));
  await page.click('[data-view="split"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'scripts/shot-hole.png' });
  {
    const dl = page.waitForEvent('download', { timeout: 5000 });
    await page.click('.dropdown > button');
    await page.click('[data-act="export-3mf"]');
    const d = await dl;
    await d.saveAs('scripts/out.3mf');
    const t = await page.locator('#toast').textContent();
    if (!t.includes('닫힌 솔리드 확인') || !t.includes('80 × 40 × 25')) fail('3MF 확인 ' + t);
    console.log('내보내기 3mf', t);
  }
  await page.keyboard.press('Escape');
  await page.click('[data-view="2d"]');
  await page.waitForTimeout(300);
  // 투상도: 6방향, 외형선/숨은선
  {
    await page.click('header [data-act="views"]');
    await page.waitForFunction(() => window.__mycad.doc.entities.some((e) => e.view));
    const r = await page.evaluate(() => {
      const es = window.__mycad.doc.entities.filter((e) => e.view);
      return { views: new Set(es.map((e) => e.view)).size, hidden: es.filter((e) => e.layer === '숨은선').length, circles: es.filter((e) => e.type === 'circle').length };
    });
    if (r.views !== 6 || r.hidden < 2 || r.circles < 2) fail('투상도 ' + JSON.stringify(r));
    console.log('투상도', JSON.stringify(r));
    // 단면도 (아무것도 안 고르면 창: 세로 = 가운데 가로선)
    await page.keyboard.press('Escape');
    await page.click('header [data-act="section"]');
    await page.click('#secDlg button[value="ok"]');
    await page.waitForFunction(() => window.__mycad.doc.entities.some((e) => e.view === 'section'));
    // 가로 단면: 높이를 넣으면 가로로 자르고 정면도에 자르는 선
    await page.click('header [data-act="section"]');
    await page.fill('#secDlg input[name="z"]', '3');
    await page.click('#secDlg button[value="ok"]');
    await page.waitForFunction(() => window.__mycad.doc.section?.z === 3);
    const hz = await page.evaluate(() => ({ hatch: window.__mycad.doc.entities.filter((e) => e.view === 'section' && e.layer === '해칭').length, mark: window.__mycad.doc.entities.filter((e) => e.view === 'front' && e.type === 'text' && e.text === 'A').length }));
    if (hz.hatch < 5 || hz.mark !== 2) fail('가로 단면도 ' + JSON.stringify(hz));
    console.log('가로 단면도', JSON.stringify(hz));
    await page.click('header [data-act="undo"]');
    const sec = await page.evaluate(() => ({ hatch: window.__mycad.doc.entities.filter((e) => e.layer === '해칭').length, center: window.__mycad.doc.entities.filter((e) => e.layer === '중심선').length }));
    if (sec.hatch < 5 || sec.center < 6) fail('단면도 ' + JSON.stringify(sec));
    console.log('단면도', JSON.stringify(sec));
    await page.screenshot({ path: 'scripts/shot-views.png' });
    await page.click('header [data-act="undo"]');
    // 도면 시트: A3, 표제란
    await page.click('header [data-act="sheet"]');
    await page.fill('#sheetDlg input[name="name"]', '시험 브래킷');
    await page.click('#sheetDlg button[value="ok"]');
    await page.waitForFunction(() => window.__mycad.doc.sheet, null, { timeout: 3000 }).catch(() => {});
    const sh = await page.evaluate(() => ({ s: window.__mycad.doc.sheet, n: window.__mycad.doc.entities.filter((e) => e.sheet).length }));
    if (!sh.s || sh.s.size !== 'A3' || sh.n < 20) fail('도면 시트 ' + JSON.stringify(sh));
    console.log('도면 시트', sh.s.size, '축척', sh.s.scale, '도형', sh.n);
    await page.screenshot({ path: 'scripts/shot-sheet.png' });
    await page.evaluate(() => { window.print = () => {}; });
    await page.click('.dropdown > button');
    await page.click('[data-act="export-pdf"]');
    await page.waitForSelector('iframe', { state: 'attached' });
    const src = await page.evaluate(() => document.querySelector('iframe').srcdoc);
    writeFileSync('scripts/out-sheet.html', src);
    if (!src.includes('420mm 297mm') || !src.includes('시험 브래킷')) fail('PDF 인쇄 ' + src.slice(0, 200));
    await page.keyboard.press('Escape');
    await page.click('header [data-act="undo"]');
    await page.click('header [data-act="undo"]');
    await page.click('[data-act="fit"]');
  }
  await page.keyboard.press('Escape');
  await click(48, 20);
  await page.click('#props [data-act="delete"]');
  if ((await count()) !== 5) fail('구멍 지우기 ' + (await count()));
  // Space = Enter: 좌표 확정, 명령 끝내기, 마지막 명령 반복
  await page.click('[data-view="2d"]').catch(() => {});
  await cv.click();
  await page.keyboard.press('Escape');
  const prompt = () => page.locator('#prompt').textContent();
  await page.keyboard.type('l 0,-40 @30,0 ');
  if ((await count()) !== 6) fail('Space 좌표 확정 ' + (await count()));
  await page.keyboard.press(' ');
  if (!(await prompt()).startsWith('선택')) fail('Space 명령 끝내기: ' + (await prompt()));
  await page.keyboard.press(' ');
  if (!(await prompt()).startsWith('선')) fail('Space 명령 반복: ' + (await prompt()));
  await page.keyboard.press('Escape');
  // 글자 내용에서는 Space 가 띄어쓰기
  await page.click('[data-act="fit"]');
  await type('t');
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

  // ---- 편집 명령 ----
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const ents = () => page.evaluate(() => window.__mycad.doc.entities);
  const last = () => page.evaluate(() => window.__mycad.doc.entities.at(-1));
  await cv.click();
  await type('rec'); await type('0,0'); await type('100,50');
  await type('l'); await type('0,-20'); await type('@100,0'); await page.keyboard.press('Escape');
  await type('l'); await type('50,-40'); await type('@0,30'); await page.keyboard.press('Escape');
  await type('z');
  // 모깎기: R 10, P(연속선 전체) → 사각형 모서리 4개
  await type('f'); await type('r'); await type('10'); await type('p');
  await click(50, 50);
  let e0 = (await ents())[0];
  if (e0.type !== 'polyline' || e0.pts.length !== 8 || !e0.closed) fail('모깎기 연속선 ' + JSON.stringify(e0));
  // 간격띄우기 5, 바깥쪽
  await type('o'); await type('5');
  await click(50, 50); await click(50, 53);
  await page.keyboard.press('Escape');
  const off = await last();
  if (off.type !== 'polyline' || Math.max(...off.pts.map((p) => p.y)) < 54.9) fail('간격띄우기 ' + JSON.stringify(off));
  // 자르기: 가로선의 오른쪽(세로선 너머)을 자름
  await type('tr');
  await click(80, -20);
  await page.keyboard.press('Escape');
  const hl = (await ents()).find((e) => e.type === 'line' && Math.abs(e.a.y + 20) < 1e-6);
  if (!hl || Math.abs(Math.max(hl.a.x, hl.b.x) - 50) > 1e-6) fail('자르기 ' + JSON.stringify(hl));
  // 연장: 세로선 위쪽 끝을 가장 가까운 경계(간격띄우기한 바깥 윤곽 y=-5)까지
  await type('ex');
  await click(50, -11);
  await page.keyboard.press('Escape');
  const vl = (await ents()).find((e) => e.type === 'line' && Math.abs(e.a.x - 50) < 1e-6 && Math.abs(e.b.x - 50) < 1e-6);
  if (!vl || Math.abs(Math.max(vl.a.y, vl.b.y) + 5) > 1e-6) fail('연장 ' + JSON.stringify(vl));
  // 회전: 미리 고르고 RO, 기준점, 90
  await click(50, -30);
  await type('ro'); await type('50,-40'); await type('90');
  const vr = (await ents()).find((e) => e.id === vl.id);
  if (Math.abs(vr.b.x - 15) > 1e-6 || Math.abs(vr.b.y + 40) > 1e-6) fail('회전 ' + JSON.stringify(vr));
  // 대칭: 명령 먼저 → 객체 고르고 Enter → 두 점 → Enter(원본 유지)
  const n0 = (await ents()).length;
  await type('mi'); await click(30, -40); await page.keyboard.press('Enter');
  await type('0,-60'); await type('100,-60'); await page.keyboard.press('Enter');
  const mr = await last();
  if ((await ents()).length !== n0 + 1 || Math.abs(mr.a.y + 80) > 1e-6) fail('대칭 ' + JSON.stringify(mr));
  // 분해 후 결합
  await click(50, 50);
  await type('x');
  if ((await ents()).length !== n0 + 8) fail('분해 ' + (await ents()).length);
  await page.mouse.move(...Object.values(await at(-3, 53)));
  await page.mouse.down();
  await page.mouse.move(...Object.values(await at(103, -3)), { steps: 5 });
  await page.mouse.up();
  await type('j');
  const jn = await last();
  if (jn.type !== 'polyline' || !jn.closed || jn.pts.length !== 8) fail('결합 ' + JSON.stringify(jn));
  // 호: 세 점
  await type('a'); await type('120,0'); await type('130,10'); await type('140,0');
  const ar = await last();
  if (ar.type !== 'arc' || Math.abs(ar.r - 10) > 1e-6) fail('호 ' + JSON.stringify(ar));
  await type('z');
  await page.screenshot({ path: 'scripts/shot-edit.png' });

  // ---- 확대/축소 ----
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await cv.click();
  await type('rec'); await type('0,0'); await type('80,40');
  await type('c'); await type('40,20'); await type('10');
  await type('d'); await type('0,0'); await type('80,0'); await type('40,-15');
  await page.evaluate(() => { window.__mycad.doc.entities[0].height = 10; });
  await type('z');
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const scaled = async (what, w) => {
    const [r, c, d] = await ents();
    const k = w / 80;
    if (!near(r.b.x, w) || !near(r.b.y, 40 * k) || !near(r.height, 10 * k) || !near(c.r, 10 * k) || !near(d.b.x, w)) fail(`확대/축소 ${what} ` + JSON.stringify([r, c, d]));
    await type('z');
  };
  const start = async () => { await page.keyboard.press('Control+a'); await type('sc'); await type('0,0'); };
  await start(); await type('1/2'); await scaled('비율', 40);
  // 아래 변(40)을 클릭하고 새 길이 100
  await start(); await click(12, 0);
  await page.keyboard.type('100');
  await page.screenshot({ path: 'scripts/shot-scale.png' });
  await page.keyboard.press('Enter'); await scaled('변 길이', 100);
  // 원(지름 25)을 클릭하고 지름 20
  await start(); await click(62.5, 25); await type('20'); await scaled('지름', 80);
  // 두 점(R): 대각선이 아닌 0,0 → 40,0 이 80 이 되게
  await start(); await type('r'); await type('0,0'); await type('40,0'); await type('80'); await scaled('두 점', 160);
  // 잘못된 값은 그대로, Esc 로 취소
  await start(); await type('0'); await page.keyboard.press('Escape'); await scaled('취소', 160);

  // ---- Ctrl 맞춤 ----
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await cv.click();
  await type('l'); await type('0,0'); await type('100,100'); await page.keyboard.press('Escape');
  await type('z');
  // Ctrl+Shift: (100,30) 에서 수평으로 가다 대각선과 만나는 (30,30)
  await type('l'); await type('100,30');
  await page.keyboard.down('Control'); await page.keyboard.down('Shift');
  await click(31, 32);
  await page.keyboard.up('Shift'); await page.keyboard.up('Control');
  await page.keyboard.press('Escape');
  const lo = await last();
  if (Math.abs(lo.b.x - 30) > 1e-6 || Math.abs(lo.b.y - 30) > 1e-6) fail('Ctrl+Shift 맞춤 ' + JSON.stringify(lo));
  // Ctrl: 대각선 위 가장 가까운 점
  await type('l'); await type('0,60');
  await page.keyboard.down('Control');
  await click(70, 71);
  await page.keyboard.up('Control');
  await page.keyboard.press('Escape');
  const ln = await last();
  if (Math.abs(ln.b.x - ln.b.y) > 1e-6 || Math.abs(ln.b.x - 70.5) > 0.5) fail('Ctrl 맞춤 ' + JSON.stringify(ln));

  // ---- 레이어, 색, 선 종류, 치수 글자 크기 ----
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await cv.click();
  await type('la');
  await page.click('#layerDlg [data-lact="add"]');
  const row = page.locator('#layerTable tbody tr').nth(1);
  await row.locator('[data-f="name"]').fill('중심선');
  await row.locator('[data-f="name"]').dispatchEvent('change');
  await row.locator('[data-f="linetype"]').selectOption('center');
  await row.locator('[data-f="color"]').fill('#ff0000');
  await row.locator('[data-f="color"]').dispatchEvent('change');
  await row.locator('[data-f="current"]').check();
  await page.click('#layerDlg [data-lact="close"]');
  await cv.click();
  await type('l'); await type('0,50'); await type('100,50'); await page.keyboard.press('Escape');
  const cl = await last();
  if (cl.layer !== '중심선') fail('현재 레이어 ' + JSON.stringify(cl));
  await page.selectOption('#layerSel', '0');
  await type('rec'); await type('0,0'); await type('40,30');
  await type('dli'); await type('40,0'); await type('40,30'); await type('55,15');
  const vd = await last();
  if (vd.kind !== 'vertical' || vd.layer) fail('수직 치수 ' + JSON.stringify(vd));
  await page.keyboard.press('Escape');
  await click(55, 5);
  await page.fill('#props input[data-k="dimText"]', '8');
  await page.locator('#props input[data-k="dimText"]').dispatchEvent('change');
  if ((await last()).textSize !== 8) fail('치수 글자 크기');
  await page.selectOption('#props select[data-k="color"]', '#ffff00');
  if ((await last()).color !== '#ffff00') fail('치수 색');
  await page.keyboard.press('Escape');
  await page.screenshot({ path: 'scripts/shot-layer.png' });
  // 숨기면 선택되지 않음
  await type('la');
  await page.locator('#layerTable tbody tr').nth(1).locator('[data-f="visible"]').uncheck();
  await page.click('#layerDlg [data-lact="close"]');
  await click(70, 50);
  if (await page.evaluate(() => document.querySelector('#props h4').textContent === '선')) fail('숨긴 레이어가 선택됨');

  // ---- 그립 편집 ----
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await cv.click();
  await type('rec'); await type('0,0'); await type('100,50');
  await type('l'); await type('100,50'); await type('150,80'); await page.keyboard.press('Escape');
  await type('c'); await type('200,0'); await type('10');
  await page.keyboard.press('Escape');
  await type('z');
  // 상자로 사각형과 선 선택 → 맞닿은 모서리 그립을 끌면 둘 다 따라옴
  await page.mouse.move(...Object.values(await at(-5, 85)));
  await page.mouse.down();
  await page.mouse.move(...Object.values(await at(155, -5)), { steps: 5 });
  await page.mouse.up();
  if ((await page.evaluate(() => window.__mycad.selection())).length !== 2) fail('그립: 상자 선택 ' + (await page.evaluate(() => window.__mycad.selection())).length);
  await page.mouse.move(...Object.values(await at(100, 50)));
  await page.mouse.down();
  await page.mouse.move(...Object.values(await at(120, 20)), { steps: 8 });
  await page.mouse.up();
  const [gr, gl] = await ents();
  if (Math.abs(gr.b.x - 120) > 0.5 || Math.abs(gr.b.y - 20) > 0.5 || Math.abs(gl.a.x - gr.b.x) > 1e-9 || Math.abs(gl.a.y - gr.b.y) > 1e-9) fail('그립 끌기 ' + JSON.stringify([gr, gl]));
  // 원: 사분점 그립을 클릭해 잡고 길이<각도 입력 → 반지름
  await page.keyboard.press('Escape');
  await click(200, 10);
  await click(210, 0);
  await page.mouse.move(...Object.values(await at(222, 8)));
  await page.screenshot({ path: 'scripts/shot-grip.png' });
  await type('15<0');
  const gc = await last();
  if (gc.type !== 'circle' || Math.abs(gc.r - 25) > 1e-9) fail('그립 좌표 입력 ' + JSON.stringify(gc));
  // 실행취소 한 번에 되돌아감
  await page.keyboard.press('Control+z');
  if ((await last()).r !== 10) fail('그립 실행취소');

  // ---- 치수 연동: 사각형 아래 변 치수 → 오른쪽 변 그립을 끌면 치수도 늘어남 ----
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await type('d'); await type('0,0'); await type('120,0'); await type('60,-15');
  await page.keyboard.press('Escape');
  const ad = await last();
  if (!ad.assoc?.a || !ad.assoc?.b) fail('치수 연동 붙기 ' + JSON.stringify(ad));
  await click(60, 0.3);
  await click(120, 10);
  await type('@30,0');
  const ad2 = (await ents()).find((e) => e.id === ad.id);
  if (Math.abs(ad2.b.x - 150) > 1e-3) fail('치수 연동 따라가기 ' + JSON.stringify(ad2));

  // ---- DXF 불러오기 ----
  const dxfText = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LWPOLYLINE', '8', 'A', '90', '4', '70', '1', '10', '0', '20', '0', '10', '60', '20', '0', '10', '60', '20', '30', '42', '1', '10', '0', '20', '30',
    '0', 'CIRCLE', '8', 'B', '62', '1', '10', '30', '20', '15', '40', '8', '0', 'TEXT', '8', 'A', '10', '0', '20', '-10', '40', '5', '1', '\\U+D55C\\U+AE00', '0', 'ENDSEC', '0', 'EOF', ''].join('\r\n');
  await page.setInputFiles('#fileInput', { name: 'test.dxf', mimeType: 'application/dxf', buffer: Buffer.from(dxfText) });
  await page.waitForFunction(() => window.__mycad.doc.entities.length === 3);
  const dx = await ents();
  if (dx[0].type !== 'polyline' || !dx[0].closed || dx[0].bulges?.[2] !== 1 || dx[1].color !== '#ff0000' || dx[2].text !== '한글') fail('DXF 불러오기 ' + JSON.stringify(dx));
  await page.screenshot({ path: 'scripts/shot-dxf.png' });
  // 끌어다 놓기로 열기
  const dt = await page.evaluateHandle((t) => {
    const d = new DataTransfer();
    d.items.add(new File([t], 'drop.dxf'));
    return d;
  }, dxfText.replace('CIRCLE', 'ARC'));
  await page.dispatchEvent('#canvas', 'drop', { dataTransfer: dt });
  await page.waitForFunction(() => window.__mycad.doc.entities.some((e) => e.type === 'arc' || e.type === 'circle') && window.__mycad.doc.entities[1].type !== 'circle');
  if ((await ents())[1].type !== 'arc') fail('끌어다 놓기 열기');

  // Ctrl+F 글자 찾기: Enter 로 찾고 Esc 로 닫기
  await cv.click();
  await page.keyboard.press('Control+f');
  if (await page.locator('#findBar').isHidden()) fail('Ctrl+F 찾기 창');
  await page.keyboard.type('한');
  if ((await page.locator('#findCount').textContent()) !== '1/1') fail('찾기 ' + await page.locator('#findCount').textContent());
  if ((await page.evaluate(() => window.__mycad.selection()))[0] !== (await ents()).find((e) => e.type === 'text').id) fail('찾은 글자 선택');
  await page.keyboard.press('Escape');
  if (await page.locator('#findBar').isVisible()) fail('Esc 로 찾기 닫기');

  // ---- 복사/붙여넣기: Ctrl+A → Ctrl+C → Ctrl+V 후 좌표 입력, Ctrl+X ----
  await cv.click();
  const nc = await count();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await type('500,500');
  if ((await count()) !== nc * 2) fail('붙여넣기 개수 ' + await count());
  const pasted = await page.evaluate(() => window.__mycad.selection());
  if (pasted.length !== nc) fail('붙여넣은 도형 선택');
  const pe = (await ents()).filter((e) => pasted.includes(e.id));
  if (!pe.some((e) => e.type === 'polyline' && Math.abs(Math.min(...e.pts.map((p) => p.x)) - 500) < 1e-6)) fail('붙여넣기 위치 ' + JSON.stringify(pe[0]));
  await page.keyboard.press('Control+x');
  if ((await count()) !== nc) fail('잘라내기');
  await page.keyboard.press('Control+v');
  await page.mouse.move(box.x + 300, box.y + 300); await page.mouse.click(box.x + 300, box.y + 300);
  if ((await count()) !== nc * 2) fail('잘라낸 것 붙여넣기 ' + await count());
  await page.keyboard.press('Control+z');
  if ((await count()) !== nc) fail('붙여넣기 실행취소');
  // 기준점 복사: Ctrl+Shift+C → 기준점 0,0 → 붙여넣기 1000,0 이면 x 만 1000 밀린 자리
  const minX = (e) => Math.min(...e.pts.map((p) => p.x));
  const px0 = (await ents()).filter((e) => e.type === 'polyline').map(minX);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+Shift+c');
  await type('0,0');
  await page.keyboard.press('Control+v');
  await type('1000,0');
  if ((await count()) !== nc * 2) fail('기준점 복사 개수 ' + await count());
  const px1 = (await ents()).filter((e) => e.type === 'polyline').map(minX);
  if (!px0.every((x) => px1.some((y) => Math.abs(y - x - 1000) < 1e-6))) fail('기준점 복사 위치 ' + JSON.stringify([px0, px1]));
  console.log('기준점 복사', px0.length);

  // ---- 모따기(C1), 나사(M6), 표면 거칠기 ----
  await page.keyboard.press('Escape');
  await type('l'); await type('2000,0'); await type('2001,1'); await page.keyboard.press('Escape');
  await type('c'); await type('2020,0'); await type('2.5');
  await type('z');
  await type('dch');
  await click(2000.5, 0.5);
  await click(1995, 8);
  const ch = (await ents()).at(-1);
  if (ch.kind !== 'note' || ch.text !== 'C1') fail('모따기 표기 ' + JSON.stringify(ch));
  await type('dth');
  await click(2022.5, 0);
  await click(2030, 8);
  const th = (await ents()).at(-1);
  if (th.kind !== 'note' || th.text !== 'M6') fail('나사 표기 ' + JSON.stringify(th));
  await type('rough');
  await type('2010,-5');
  await page.keyboard.press('Enter');
  const rg = (await ents()).at(-1);
  if (rg.kind !== 'rough' || rg.tip) fail('표면 거칠기 ' + JSON.stringify(rg));
  await page.screenshot({ path: 'scripts/shot-callout.png' });
  console.log('모따기/나사/거칠기', ch.text, th.text, rg.text);

  // ---- 품번 풍선 2개 → 부품표 (품번 1, 2) → 내용 편집 ----
  await type('balloon'); await type('2000.5,10'); await type('2005,25');
  await type('balloon'); await type('2020,1'); await type('2030,25');
  const bl = (await ents()).filter((e) => e.kind === 'balloon').map((e) => e.label);
  if (bl.join() !== '1,2') fail('풍선 품번 ' + bl);
  await type('bom'); await type('2100,-40');
  let bom = (await ents()).at(-1);
  if (bom.kind !== 'bom' || bom.rows.map((r) => r[0]).join() !== '1,2') fail('부품표 ' + JSON.stringify(bom));
  await page.click('#props [data-act="bom-edit"]');
  await page.fill('#bomTable tbody tr:first-child input.c1', '본체');
  await page.click('#bomDlg [data-bact="ok"]');
  bom = (await ents()).at(-1);
  if (bom.rows[0][1] !== '본체') fail('부품표 편집 ' + JSON.stringify(bom.rows));
  await type('z');
  await page.screenshot({ path: 'scripts/shot-bom.png' });
  console.log('부품표', JSON.stringify(bom.rows));

  // ---- 블록: 모따기 선과 나사 원을 골라 B → 기준점 → 이름, I 로 다른 자리에 넣기, DXF 에 INSERT ----
  await page.keyboard.press('Escape');
  const pick = (await ents()).filter((e) => (e.type === 'line' && e.a.x === 2000) || (e.type === 'circle' && e.c.x === 2020)).map((e) => e.id);
  await page.evaluate((ids) => { window.__mycad.selectIds(ids); }, pick);
  page.once('dialog', (d) => d.accept('볼트구멍'));
  await type('b');
  await type('2000,0');
  const blk = (await ents()).find((e) => e.type === 'insert');
  if (!blk || blk.name !== '볼트구멍' || blk.ents.length !== 2 || (await ents()).some((e) => pick.includes(e.id))) fail('블록 만들기 ' + JSON.stringify(blk));
  await type('i');
  await page.click('#blockList tr:first-child [data-kact="insert"]');
  await type('2100,100');
  const inss = (await ents()).filter((e) => e.type === 'insert');
  if (inss.length !== 2 || inss[1].p.x !== 2100) fail('블록 넣기 ' + JSON.stringify(inss.map((e) => e.p)));
  const lib = await page.evaluate(() => JSON.parse(localStorage.getItem('angelcad.blocks') ?? '[]').map((b) => b.name));
  if (!lib.includes('볼트구멍')) fail('블록 모음 저장 ' + lib);
  console.log('블록', blk.name, inss.length);

  // ---- 객체 스냅 추적: 원의 왼쪽 사분점에 머물러 획득 → 그 바로 위에서 시작, 바로 아래에서 끝 ----
  await page.keyboard.press('Escape');
  await type('c');
  await type('3000,0');
  await type('20');
  await page.evaluate(() => { Object.assign(window.__mycad.view, { cx: 2980, cy: 0, scale: 4 }); });
  await type('l');
  const hover = async (wx, wy, ms) => { const p = await at(wx, wy); await page.mouse.move(p.x, p.y, { steps: 3 }); await page.waitForTimeout(ms); };
  await hover(2980, 0, 600); // 획득
  await hover(2980.6, 30, 50);
  await page.screenshot({ path: 'scripts/shot-otrack.png' });
  await type('40'); // 추적선 위 40 → (2980, 40)
  await hover(2980, 0, 600);
  await hover(2980.6, -35, 50);
  const p2 = await at(2980.6, -35);
  await page.mouse.click(p2.x, p2.y);
  await page.keyboard.press('Escape');
  const tl = (await ents()).at(-1);
  if (tl.type !== 'line' || Math.abs(tl.a.x - 2980) > 1e-6 || Math.abs(tl.a.y - 40) > 1e-6 || Math.abs(tl.b.x - 2980) > 1e-6) fail('객체 스냅 추적 ' + JSON.stringify(tl));
  console.log('객체 추적', JSON.stringify([tl.a, tl.b]));

  if (errors.length) fail('페이지 오류: ' + errors.join(' / '));
  console.log('E2E 통과');
} finally {
  await browser?.close();
  server.kill();
}
