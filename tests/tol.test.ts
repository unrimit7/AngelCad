// 치수 공차(±, 위/아래 편차, 한계 치수, 끼워맞춤 기호, 이론적 정확 치수) 글자 만들기 테스트
import { describe, expect, it } from 'vitest';
import { devTexts, limitTexts, linearDimPrims, radDimPrims, TOL_FAC } from '../src/geom';
import { newDoc, parseDoc, type DimEnt, type RadDimEnt } from '../src/model';
import { toDXF, toSVG } from '../src/export';

const st = newDoc().dimStyle;
const d: DimEnt = { id: 'd', type: 'dim', kind: 'horizontal', a: { x: 0, y: 0 }, b: { x: 20, y: 0 }, pos: { x: 10, y: 10 } };
const texts = (ps: ReturnType<typeof linearDimPrims>) => ps.flatMap((p) => (p.kind === 'text' ? [p] : []));

describe('치수 공차', () => {
  it('편차는 같은 소수 자리, 0 은 부호 없이', () => {
    expect(devTexts(0.1, -0.05, 3)).toEqual(['+0.10', '-0.05']);
    expect(devTexts(0.021, 0, 3)).toEqual(['+0.021', '0']);
    expect(devTexts(-0.007, -0.02, 3)).toEqual(['-0.007', '-0.020']);
  });
  it('한계 치수는 큰 값이 위', () => {
    expect(limitTexts(20, 0.021, 0, st)).toEqual(['20.021', '20.000']);
    expect(limitTexts(20, -0.1, 0.1, st)).toEqual(['20.1', '19.9']);
  });
  it('공차 없으면 예전처럼 글자 하나', () => {
    expect(texts(linearDimPrims(d, st)).map((t) => t.text)).toEqual(['20']);
  });
  it('± 대칭과 끼워맞춤 기호', () => {
    expect(texts(linearDimPrims({ ...d, tol: { mode: 'sym', upper: 0.1 } }, st))[0].text).toBe('20±0.1');
    expect(texts(linearDimPrims({ ...d, tol: { mode: 'none', fit: 'H7' } }, st))[0].text).toBe('20H7');
  });
  it('위/아래 편차는 작은 글자로 겹쳐 씀', () => {
    const t = texts(linearDimPrims({ ...d, tol: { mode: 'dev', upper: 0.021, lower: 0, fit: 'H7' } }, st));
    expect(t.map((x) => x.text)).toEqual(['20H7', '+0.021', '0']);
    expect(t[1].size).toBeCloseTo(st.textSize * TOL_FAC);
    expect(t[1].p.y).toBeGreaterThan(t[2].p.y);
    expect(t[1].p.x).toBeCloseTo(t[2].p.x);
    expect(t[1].p.x).toBeGreaterThan(t[0].p.x); // 치수 값 오른쪽
  });
  it('이론적 정확 치수는 상자', () => {
    const ps = linearDimPrims({ ...d, tol: { mode: 'basic' } }, st);
    expect(ps.filter((p) => p.kind === 'poly' && !p.fill)).toHaveLength(1);
  });
  it('치수 설정의 기본 공차를 따르고, 치수별 없음이 우선', () => {
    const s2 = { ...st, tol: { mode: 'sym' as const, upper: 0.2 } };
    expect(texts(linearDimPrims(d, s2))[0].text).toBe('20±0.2');
    expect(texts(linearDimPrims({ ...d, tol: { mode: 'none' } }, s2))[0].text).toBe('20');
  });
  it('지름 치수도 공차', () => {
    const r: RadDimEnt = { id: 'r', type: 'rdim', kind: 'diameter', c: { x: 0, y: 0 }, r: 10, angle: 0, tol: { mode: 'dev', upper: -0.007, lower: -0.02, fit: 'g6' } };
    expect(texts(radDimPrims(r, st)).map((x) => x.text)).toEqual(['Ø20g6', '-0.007', '-0.020']);
  });
  it('SVG/DXF 에 공차 글자가 나감, 예전 파일은 공차 자리수 기본값', () => {
    const doc = newDoc();
    doc.entities.push({ ...d, tol: { mode: 'dev', upper: 0.1, lower: -0.05 } });
    expect(toSVG(doc)).toContain('+0.10');
    expect(toDXF(doc)).toContain('-0.05');
    const old = parseDoc(JSON.stringify({ format: 'mycad', entities: [], dimStyle: { textSize: 3, arrowSize: 2, precision: 2 } }));
    expect(old.dimStyle.tolPrecision).toBe(3);
  });
});
