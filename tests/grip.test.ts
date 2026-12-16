// 그립 위치와 그립 끌기 편집 테스트
import { describe, expect, it } from 'vitest';
import { bulgeThrough, gripsOf, moveGrip } from '../src/grip';
import { curvesOf, curvePoint } from '../src/curve';
import type { ArcEnt, CircleEnt, DimEnt, Entity, LineEnt, PolylineEnt, RectEnt } from '../src/model';

const P = (x: number, y: number) => ({ x, y });
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};
const grip = (e: Entity, ref: string) => gripsOf(e).find((g) => g.ref === ref)!.p;

describe('그립 위치', () => {
  it('선: 양 끝과 가운데', () => {
    const l: LineEnt = { id: 'l', type: 'line', a: P(0, 0), b: P(10, 0) };
    expect(gripsOf(l).map((g) => g.ref)).toEqual(['a', 'b', 'mid']);
    near(grip(l, 'mid'), P(5, 0));
  });
  it('원: 중심과 사분점', () => {
    const c: CircleEnt = { id: 'c', type: 'circle', c: P(0, 0), r: 5 };
    near(grip(c, 'q1'), P(0, 5));
  });
  it('둥근 연속선 구간의 가운데 그립은 호 위에 있음', () => {
    const pl: PolylineEnt = { id: 'p', type: 'polyline', pts: [P(0, 0), P(10, 0)], closed: false, bulges: [1] };
    const arcMid = curvePoint(curvesOf(pl)[0], 0.5);
    near(grip(pl, 's0'), arcMid);
  });
});

describe('그립 끌기', () => {
  it('선 끝점은 늘이고 가운데는 옮김', () => {
    const l: LineEnt = { id: 'l', type: 'line', a: P(0, 0), b: P(10, 0) };
    expect(moveGrip(l, 'b', P(20, 5))).toMatchObject({ a: P(0, 0), b: P(20, 5) });
    expect(moveGrip(l, 'mid', P(5, 3))).toMatchObject({ a: P(0, 3), b: P(10, 3) });
  });
  it('사각형 모서리와 변', () => {
    const r: RectEnt = { id: 'r', type: 'rect', a: P(0, 0), b: P(10, 5) };
    expect(moveGrip(r, 'c1', P(12, -1))).toMatchObject({ a: P(0, -1), b: P(12, 5) });
    expect(moveGrip(r, 'e2', P(3, 8))).toMatchObject({ a: P(0, 0), b: P(10, 8) });
    expect(moveGrip(r, 'ctr', P(6, 2.5))).toMatchObject({ a: P(1, 0), b: P(11, 5) });
  });
  it('원 사분점은 반지름을 바꿈', () => {
    const c: CircleEnt = { id: 'c', type: 'circle', c: P(0, 0), r: 5, layer: 'A' };
    expect(moveGrip(c, 'q0', P(0, 8))).toMatchObject({ r: 8, c: P(0, 0), layer: 'A', id: 'c' });
  });
  it('호 끝점: 다른 끝과 가운데 점을 지나게', () => {
    const a: ArcEnt = { id: 'a', type: 'arc', c: P(0, 0), r: 10, a0: 0, a1: Math.PI };
    const r = moveGrip(a, 'e', P(-10, -5)) as ArcEnt;
    near(grip(r, 's'), P(10, 0));
    near(grip(r, 'e'), P(-10, -5));
    // 가운데 그립(0,10)은 호 위에 남음
    expect(Math.hypot(0 - r.c.x, 10 - r.c.y)).toBeCloseTo(r.r, 6);
  });
  it('연속선 꼭짓점, 곧은 구간, 둥근 구간', () => {
    const pl: PolylineEnt = { id: 'p', type: 'polyline', pts: [P(0, 0), P(10, 0), P(10, 10)], closed: false, bulges: [0, 0.5] };
    expect((moveGrip(pl, 'v1', P(12, 1)) as PolylineEnt).pts[1]).toEqual(P(12, 1));
    const s0 = moveGrip(pl, 's0', P(5, -2)) as PolylineEnt;
    expect(s0.pts.slice(0, 2)).toEqual([P(0, -2), P(10, -2)]);
    const s1 = moveGrip(pl, 's1', P(15, 5)) as PolylineEnt;
    expect(s1.pts).toEqual(pl.pts);
    near(grip(s1, 's1'), P(15, 5));
  });
  it('볼록값: 반원은 1, 현 위의 점은 0', () => {
    expect(bulgeThrough(P(0, 0), P(5, -5), P(10, 0))).toBeCloseTo(1, 9);
    expect(bulgeThrough(P(0, 0), P(5, 5), P(10, 0))).toBeCloseTo(-1, 9);
    expect(bulgeThrough(P(0, 0), P(5, 0), P(10, 0))).toBe(0);
  });
  it('치수: 측정점과 치수선 위치', () => {
    const d: DimEnt = { id: 'd', type: 'dim', kind: 'horizontal', a: P(0, 0), b: P(10, 0), pos: P(3, 5) };
    near(grip(d, 'pos'), P(5, 5));
    expect(moveGrip(d, 'pos', P(5, 9))).toMatchObject({ pos: P(5, 9) });
    expect(moveGrip(d, 'b', P(20, 0))).toMatchObject({ b: P(20, 0) });
  });
});
