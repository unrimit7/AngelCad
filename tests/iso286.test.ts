// ISO 286 끼워맞춤 기호로 편차를 계산하는 테스트 (표의 알려진 값과 비교)
import { describe, expect, it } from 'vitest';
import { fitDeviations, itTolerance, parseFit } from '../src/iso286';
import { linearDimPrims } from '../src/geom';
import { newDoc, type DimEnt } from '../src/model';

const dev = (fit: string, size: number) => {
  const r = fitDeviations(fit, size);
  return r && [Math.round(r.upper * 1000), Math.round(r.lower * 1000)];
};

describe('ISO 286', () => {
  it('기호 나누기', () => {
    expect(parseFit('H7')).toEqual({ letter: 'H', grade: 7 });
    expect(parseFit(' js6 ')).toEqual({ letter: 'js', grade: 6 });
    expect(parseFit('H7/g6')).toBeNull();
    expect(parseFit('H')).toBeNull();
  });
  it('기본 공차', () => {
    expect(itTolerance(7, 20)).toBe(0.021);
    expect(itTolerance(6, 18)).toBe(0.011); // 18 은 10~18 구간
    expect(itTolerance(7, 501)).toBeNull();
  });
  it('구멍', () => {
    expect(dev('H7', 20)).toEqual([21, 0]);
    expect(dev('H8', 50)).toEqual([39, 0]);
    expect(dev('G7', 20)).toEqual([28, 7]);
    expect(dev('F8', 30)).toEqual([53, 20]);
    expect(dev('K7', 20)).toEqual([6, -15]);
    expect(dev('K8', 20)).toEqual([10, -23]);
    expect(dev('M7', 20)).toEqual([0, -21]);
    expect(dev('N7', 20)).toEqual([-7, -28]);
    expect(dev('P7', 20)).toEqual([-14, -35]);
    expect(dev('S7', 20)).toEqual([-27, -48]);
    expect(fitDeviations('JS7', 20)).toEqual({ upper: 0.0105, lower: -0.0105 });
    expect(dev('N7', 2)).toEqual([-4, -14]);
    expect(dev('H7', 100)).toEqual([35, 0]);
  });
  it('축', () => {
    expect(dev('h6', 20)).toEqual([0, -13]);
    expect(dev('g6', 20)).toEqual([-7, -20]);
    expect(dev('f7', 20)).toEqual([-20, -41]);
    expect(dev('e8', 40)).toEqual([-50, -89]);
    expect(dev('k6', 20)).toEqual([15, 2]);
    expect(dev('m6', 20)).toEqual([21, 8]);
    expect(dev('n6', 20)).toEqual([28, 15]);
    expect(dev('p6', 20)).toEqual([35, 22]);
    expect(dev('r6', 70)).toEqual([62, 43]);
    expect(dev('s6', 20)).toEqual([48, 35]);
    expect(fitDeviations('js6', 20)).toEqual({ upper: 0.0065, lower: -0.0065 });
    expect(dev('j6', 20)).toEqual([9, -4]);
    expect(dev('k8', 20)).toEqual([33, 0]);
  });
  it('모르는 기호와 범위 밖', () => {
    expect(dev('Z7', 20)).toBeNull();
    expect(dev('t6', 20)).toBeNull();
    expect(dev('H7', 0)).toBeNull();
  });
  it('치수에 끼워맞춤 기호를 넣으면 편차가 표에서 나옴 (치수가 바뀌어도 따라감)', () => {
    const st = newDoc().dimStyle;
    const d: DimEnt = { id: 'd', type: 'dim', kind: 'horizontal', a: { x: 0, y: 0 }, b: { x: 20, y: 0 }, pos: { x: 10, y: 10 }, tol: { mode: 'dev', fit: 'H7' } };
    const t = (x: DimEnt) => linearDimPrims(x, st).flatMap((p) => (p.kind === 'text' ? [p.text] : []));
    expect(t(d)).toEqual(['20H7', '+0.021', '0']);
    expect(t({ ...d, b: { x: 40, y: 0 } })).toEqual(['40H7', '+0.025', '0']);
  });
});
