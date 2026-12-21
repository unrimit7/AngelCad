// 객체 스냅 추적(OTRACK)과 극좌표 추적 계산 테스트
import { describe, expect, it } from 'vitest';
import { trackAngles, trackSnap } from '../src/geom';
import type { Entity } from '../src/model';

const ortho = trackAngles(90);

describe('객체 스냅 추적', () => {
  it('획득한 점 바로 위로 맞춤 (수직 추적선)', () => {
    const r = trackSnap([], [{ p: { x: 10, y: 0 }, angles: ortho }], { x: 10.6, y: 50 }, 1)!;
    expect(r.p.x).toBeCloseTo(10);
    expect(r.p.y).toBeCloseTo(50);
    // 숫자 입력 방향: 기준점에서 위쪽
    expect(r.from).toEqual({ x: 10, y: 0 });
    expect(r.dir.x).toBeCloseTo(0);
    expect(r.dir.y).toBeCloseTo(1);
  });
  it('추적선에서 멀면 맞추지 않음', () => {
    expect(trackSnap([], [{ p: { x: 10, y: 0 }, angles: ortho }], { x: 15, y: 50 }, 1)).toBeNull();
  });
  it('두 점의 추적선이 만나는 곳', () => {
    const r = trackSnap([], [{ p: { x: 10, y: 0 }, angles: ortho }, { p: { x: 0, y: 30 }, angles: ortho }], { x: 10.5, y: 30.4 }, 1)!;
    expect(r.p.x).toBeCloseTo(10);
    expect(r.p.y).toBeCloseTo(30);
    expect(r.lines.length).toBe(2);
  });
  it('추적선이 도형과 만나는 점', () => {
    const c: Entity = { id: 'c', type: 'circle', c: { x: 0, y: 0 }, r: 20 };
    const r = trackSnap([c], [{ p: { x: 0, y: -50 }, angles: ortho }], { x: 0.3, y: 20.5 }, 1)!;
    expect(r.hit).toBe(true);
    expect(r.p.x).toBeCloseTo(0);
    expect(r.p.y).toBeCloseTo(20);
  });
  it('직교 모드: 직전 점의 수평선과 추적선의 교점', () => {
    const r = trackSnap([], [{ p: { x: 40, y: 0 }, angles: ortho }], { x: 40.5, y: 25 }, 1, { o: { x: 0, y: 20 }, ang: 0 })!;
    expect(r.p.x).toBeCloseTo(40);
    expect(r.p.y).toBeCloseTo(20);
    expect(r.from).toEqual({ x: 0, y: 20 });
  });
  it('극좌표: 직전 점에서 45° 방향', () => {
    const r = trackSnap([], [{ p: { x: 0, y: 0 }, angles: trackAngles(45) }], { x: 30, y: 30.6 }, 1)!;
    expect(r.p.x).toBeCloseTo(30.3);
    expect(r.p.y).toBeCloseTo(30.3);
  });
});
