// 3D 솔리드에서 정투상도(외형선, 숨은선)를 만드는 것을 확인하는 테스트
import { beforeAll, describe, expect, it } from 'vitest';
import type { ManifoldToplevel } from 'manifold-3d';
import { buildSolid, loadManifold } from '../src/solid';
import { layoutViews, prepareMesh, projectView, type ProjCurve } from '../src/projection';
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
