// 3D 솔리드에서 정투상도(외형선, 숨은선)를 만드는 것을 확인하는 테스트
import { beforeAll, describe, expect, it } from 'vitest';
import type { ManifoldToplevel } from 'manifold-3d';
import { buildSolid, loadManifold, sectionSolid, sectionSolidZ } from '../src/solid';
import { axesOf, centerLines, hatchLines, layoutViews, prepareMesh, projectView, sectionFromViewLine, viewFrames, type ProjCurve } from '../src/projection';
import { newDoc, type Entity } from '../src/model';

let M: ManifoldToplevel;
beforeAll(async () => {
  M = await loadManifold();
});

const docOf = (...es: Entity[]) => ({ ...newDoc(), entities: es });
const box: Entity = { id: 'b', type: 'rect', a: { x: 0, y: 0 }, b: { x: 40, y: 20 }, height: 10 };
const hole: Entity = { id: 'h', type: 'circle', c: { x: 20, y: 10 }, r: 5, height: 10, solidOp: 'cut' };
const pm = (...es: Entity[]) => prepareMesh(buildSolid(M, docOf(...es))!.mesh);
const lines = (cs: ProjCurve[], hidden: boolean) => cs.filter((c) => c.kind === 'line' && c.hidden === hidden);
const len = (c: ProjCurve) => Math.hypot(c.b!.x - c.a!.x, c.b!.y - c.a!.y);

describe('정투상도', () => {
  it('상자의 평면도는 사각형 네 변, 숨은선 없음', () => {
    const cs = projectView(pm(box), 'top');
    expect(lines(cs, false).length).toBe(4);
    expect(cs.filter((c) => c.hidden).length).toBe(0);
    expect(lines(cs, false).map(len).sort((a, b) => a - b)).toEqual([20, 20, 40, 40].map((v) => expect.closeTo(v, 4)));
  });

  it('구멍 뚫린 상자: 평면도에 원, 정면도에 숨은선 두 줄', () => {
    const p = pm(box, hole);
    const top = projectView(p, 'top');
    const circles = top.filter((c) => c.kind === 'circle');
    expect(circles.length).toBe(1);
    expect(circles[0].hidden).toBe(false);
    expect(circles[0].r).toBeCloseTo(5, 1);
    expect(circles[0].c!.x).toBeCloseTo(20, 2);
    const front = projectView(p, 'front');
    expect(lines(front, false).length).toBe(4);
    const hid = lines(front, true);
    expect(hid.length).toBe(2);
    // 숨은선은 세로, 높이 10, 구멍 양쪽 끝 근처 (원 조각이라 5 보다 아주 조금 작을 수 있음)
    for (const h of hid) {
      expect(len(h)).toBeCloseTo(10, 3);
      expect(Math.abs(Math.abs(h.a!.x - 20) - 5)).toBeLessThan(0.05);
    }
  });

  it('계단 모양: 아래에서 보면 가려진 모서리가 숨은선', () => {
    const step: Entity = { id: 's', type: 'rect', a: { x: 0, y: 0 }, b: { x: 20, y: 20 }, height: 10, elevation: 10 };
    const base: Entity = { id: 'base', type: 'rect', a: { x: 0, y: 0 }, b: { x: 40, y: 20 }, height: 10 };
    const p = pm(base, step);
    // 평면도: 바깥 사각형 + 계단 경계선 (x=20) 모두 보임
    const top = projectView(p, 'top');
    expect(top.filter((c) => c.hidden).length).toBe(0);
    expect(lines(top, false).some((c) => Math.abs(c.a!.x - 20) < 1e-3 && Math.abs(c.b!.x - 20) < 1e-3)).toBe(true);
    // 저면도: 바닥은 평평한 사각형, 계단 경계는 숨은선
    const bot = projectView(p, 'bottom');
    const h = lines(bot, true);
    expect(h.length).toBe(1);
    expect(h[0].a!.x).toBeCloseTo(20, 3);
  });

  it('6개 보기를 배치하고 이름을 붙임', () => {
    const es = layoutViews(pm(box, hole), { x: 100, y: 0 });
    const views = new Set(es.map((e) => e.view));
    expect(views.size).toBe(6);
    expect(es.filter((e) => e.type === 'text').map((e) => (e.type === 'text' ? e.text : ''))).toContain('정면도');
    // 평면도는 정면도 바로 위, 같은 가로 위치 (제3각법)
    const xs = (v: string) => es.filter((e) => e.view === v && e.type === 'line').flatMap((e) => (e.type === 'line' ? [e.a.x, e.b.x] : []));
    expect(Math.min(...xs('top'))).toBeCloseTo(Math.min(...xs('front')), 3);
    expect(Math.max(...xs('top'))).toBeCloseTo(Math.max(...xs('front')), 3);
    expect(Math.min(...xs('front'))).toBeGreaterThan(100);
  });
});

describe('정투상도 곡면', () => {
  it('윗모서리 둥글린 상자: 정면도에 반지름 3 호 두 개', () => {
    const r = { ...box, edgeTop: 3 } as Entity;
    const front = projectView(pm(r), 'front');
    const arcs = front.filter((c) => c.kind === 'arc' && !c.hidden);
    expect(arcs.length).toBe(2);
    for (const a of arcs) expect(a.r).toBeCloseTo(3, 1);
    expect(front.filter((c) => c.hidden).length).toBe(0);
  });

  it('회전체 원기둥: 평면도에 원, 정면도에 사각형', () => {
    const prof: Entity = { id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 8, y: 30 }, revolve: 360, axis: { a: { x: 0, y: 0 }, b: { x: 0, y: 1 } }, elevation: 8 };
    const p = pm(prof);
    // 축이 y 방향으로 누워 있으므로 정면도(x,z)에 원, 평면도(x,y)에 사각형
    const front = projectView(p, 'front');
    expect(front.some((c) => c.kind === 'circle' && Math.abs(c.r! - 8) < 0.1)).toBe(true);
    const top = projectView(p, 'top');
    expect(lines(top, false).length).toBe(4);
  });
});

describe('중심선, 단면도', () => {
  it('구멍: 평면도에 십자, 정면도에 세로 축선', () => {
    const axes = axesOf(docOf(box, hole));
    expect(axes.length).toBe(1);
    const top = centerLines(axes, 'top', 3);
    expect(top.length).toBe(2);
    const xs = top.map((s) => [s.a.x, s.b.x].sort((a, b) => a - b));
    expect(xs.some(([a, b]) => Math.abs(a - 12) < 1e-9 && Math.abs(b - 28) < 1e-9)).toBe(true);
    const front = centerLines(axes, 'front', 3);
    expect(front.length).toBe(1);
    expect(front[0].a.x).toBeCloseTo(20);
    expect(Math.abs(front[0].b.y - front[0].a.y)).toBeCloseTo(16);
  });

  it('카운터보어처럼 같은 축의 원 두 개는 십자 하나', () => {
    const cb: Entity = { id: 'cb', type: 'circle', c: { x: 20, y: 10 }, r: 8, height: 3, elevation: 7, solidOp: 'cut' };
    const top = centerLines(axesOf(docOf(box, hole, cb)), 'top', 3);
    expect(top.length).toBe(2);
    expect(Math.max(...top.map((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y)))).toBeCloseTo(22);
    expect(centerLines(axesOf(docOf(box, hole, cb)), 'front', 3).length).toBe(1);
  });

  it('해칭: 사각형 안에만, 구멍은 비움', () => {
    const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const holeSq: [number, number][] = [[4, 4], [6, 4], [6, 6], [4, 6]];
    const hs = hatchLines([sq, holeSq], 1);
    expect(hs.length).toBeGreaterThan(10);
    for (const h of hs) for (const p of [h.a, h.b]) expect(p.x >= -1e-9 && p.x <= 10 + 1e-9 && p.y >= -1e-9 && p.y <= 10 + 1e-9).toBe(true);
    // 구멍 가운데 (5,5) 를 지나는 해칭 선은 없음
    for (const h of hs) {
      const t = ((5 - h.a.x) * (h.b.x - h.a.x) + (5 - h.a.y) * (h.b.y - h.a.y)) / ((h.b.x - h.a.x) ** 2 + (h.b.y - h.a.y) ** 2);
      if (t <= 0 || t >= 1) continue;
      const d = Math.hypot(h.a.x + t * (h.b.x - h.a.x) - 5, h.a.y + t * (h.b.y - h.a.y) - 5);
      expect(d).toBeGreaterThan(1e-6);
    }
  });

  it('구멍 가운데로 자른 단면: 잘린 면 두 조각, 반쪽은 뒤쪽', () => {
    const r = buildSolid(M, docOf(box, hole))!;
    const cut = sectionSolid(M, r.mesh, { x: 0, y: 10 }, { x: 40, y: 10 })!;
    expect(cut.polys.length).toBe(2);
    const area = cut.polys.reduce((s, p) => s + Math.abs(p.reduce((a, q, i) => a + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0) / 2), 0);
    expect(area).toBeCloseTo((40 - 10) * 10, 0);
    const hp = prepareMesh(cut.half);
    // 단면 좌표 z' 는 0 이하 (평면 뒤쪽 반)
    expect(Math.max(...hp.pos.map((p) => p[2]))).toBeLessThan(1e-4);
    // 정면에서 본 단면: 구멍 벽이 보이는 선 (숨은선 아님)
    const vis = projectView(hp, 'top').filter((c) => !c.hidden && c.kind === 'line');
    expect(vis.some((c) => Math.abs(c.a!.x - 15) < 0.05 && Math.abs(c.b!.x - 15) < 0.05)).toBe(true);
    // 자르는 선이 솔리드 밖이면 null
    expect(sectionSolid(M, r.mesh, { x: 0, y: 50 }, { x: 40, y: 50 })).toBeNull();
  });

  it('단면도와 중심선을 함께 배치', () => {
    const r = buildSolid(M, docOf(box, hole))!;
    const p = prepareMesh(r.mesh);
    const cut = sectionSolid(M, r.mesh, { x: 0, y: 10 }, { x: 40, y: 10 })!;
    const es = layoutViews(p, { x: 100, y: 0 }, { axes: axesOf(docOf(box, hole)), section: { half: prepareMesh(cut.half), polys: cut.polys, a: { x: 0, y: 10 }, b: { x: 40, y: 10 }, label: 'A' } });
    expect(es.filter((e) => e.view === 'section' && e.layer === '해칭').length).toBeGreaterThan(5);
    expect(es.some((e) => e.type === 'text' && e.text === '단면 A-A')).toBe(true);
    expect(es.filter((e) => e.layer === '중심선').length).toBeGreaterThan(6);
    expect(es.filter((e) => e.view === 'top' && e.type === 'text' && e.text === 'A').length).toBe(2);
  });

  it('가로 단면: 높이 5 에서 자르면 구멍 뚫린 사각형, 아래 반만 남음', () => {
    const r = buildSolid(M, docOf(box, hole))!;
    const cut = sectionSolidZ(M, r.mesh, 5)!;
    const area = (p: [number, number][]) => p.reduce((a, q, i) => a + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0) / 2;
    expect(cut.polys.length).toBe(2);
    expect(Math.abs(cut.polys.reduce((s, p) => s + area(p), 0))).toBeCloseTo(40 * 20 - Math.PI * 25, -0.5);
    const hp = prepareMesh(cut.half);
    expect(Math.max(...hp.pos.map((p) => p[2]))).toBeLessThan(1e-4);
    expect(Math.min(...hp.pos.map((p) => p[2]))).toBeCloseTo(-5, 3);
    expect(sectionSolidZ(M, r.mesh, 20)).toBeNull();
    // 배치: 해칭, 정면도에 가로 자르는 선(높이 5), 구멍 중심 십자
    const p = prepareMesh(r.mesh);
    const origin = { x: 100, y: 0 };
    const es = layoutViews(p, origin, { axes: axesOf(docOf(box, hole)), section: { half: hp, polys: cut.polys, z: 5, label: 'A' } });
    expect(es.filter((e) => e.view === 'section' && e.layer === '해칭').length).toBeGreaterThan(5);
    expect(es.filter((e) => e.view === 'section' && e.layer === '중심선').length).toBe(2);
    expect(es.filter((e) => e.view === 'front' && e.type === 'text' && e.text === 'A').length).toBe(2);
    const f = viewFrames(p, origin).frames.front;
    const cl = es.find((e) => e.view === 'front' && e.layer === '중심선' && e.type === 'line' && Math.abs(e.a.y - e.b.y) < 1e-9 && e.a.x < f.o.x);
    expect(cl && cl.type === 'line' && cl.a.y).toBeCloseTo(f.o.y + 5, 6);
  });

  it('투상도 위에 그은 선으로 자르는 곳 정하기', () => {
    const p = pm(box, hole);
    const origin = { x: 100, y: 0 };
    const { frames } = viewFrames(p, origin);
    const F = frames.front, R = frames.right, T = frames.top;
    // 정면도 가로선 → 높이
    expect(sectionFromViewLine(p, origin, { x: F.o.x - 2, y: F.o.y + 3 }, { x: F.o.x + 50, y: F.o.y + 3 })).toEqual({ z: expect.closeTo(3, 6) });
    // 정면도 세로선 → x 고정 세로 평면
    const v = sectionFromViewLine(p, origin, { x: F.o.x + 20, y: F.o.y - 1 }, { x: F.o.x + 20, y: F.o.y + 12 }) as { a: { x: number }; b: { x: number } };
    expect(v.a.x).toBeCloseTo(20, 6);
    expect(v.b.x).toBeCloseTo(20, 6);
    // 우측면도 세로선 → y 고정
    const w = sectionFromViewLine(p, origin, { x: R.o.x + 10, y: R.o.y }, { x: R.o.x + 10, y: R.o.y + 10 }) as { a: { y: number } };
    expect(w.a.y).toBeCloseTo(10, 6);
    // 평면도 선 → 모델 좌표 그대로
    expect(sectionFromViewLine(p, origin, { x: T.o.x, y: T.o.y + 10 }, { x: T.o.x + 40, y: T.o.y + 10 })).toEqual({ a: { x: expect.closeTo(0, 6), y: expect.closeTo(10, 6) }, b: { x: expect.closeTo(40, 6), y: expect.closeTo(10, 6) } });
    // 비스듬한 선은 안내, 칸 밖은 null
    expect(typeof sectionFromViewLine(p, origin, { x: F.o.x, y: F.o.y }, { x: F.o.x + 10, y: F.o.y + 8 })).toBe('string');
    expect(sectionFromViewLine(p, origin, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeNull();
  });
});
