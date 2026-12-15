import { describe, expect, it } from 'vitest';
import { boxSelect, findSnap, fmt, hitTest, linearDimPrims, linearDimValue, parseCoord, segIntersect, snapToGrid, translateEntity } from '../src/geom';
import { newDoc, parseDoc, type DimEnt, type Entity } from '../src/model';
import { toDXF, toSVG } from '../src/export';

const st = newDoc().dimStyle;

describe('좌표 입력', () => {
  const last = { x: 10, y: 10 };
  it('절대 좌표', () => expect(parseCoord('100,50', last, last)).toEqual({ x: 100, y: 50 }));
  it('상대 좌표', () => expect(parseCoord('@5,-5', last, last)).toEqual({ x: 15, y: 5 }));
  it('길이<각도', () => {
    const p = parseCoord('10<90', last, last)!;
    expect(p.x).toBeCloseTo(10);
    expect(p.y).toBeCloseTo(20);
  });
  it('길이만 입력하면 커서 방향', () => {
    const p = parseCoord('30', last, { x: 100, y: 10 })!;
    expect(p).toEqual({ x: 40, y: 10 });
  });
  it('잘못된 입력', () => expect(parseCoord('abc', last, last)).toBeNull());
});

describe('치수', () => {
  const d: DimEnt = { id: 'd', type: 'dim', kind: 'horizontal', a: { x: 0, y: 0 }, b: { x: 120.5, y: 30 }, pos: { x: 50, y: -20 } };
  it('수평/수직/정렬 값', () => {
    expect(linearDimValue(d)).toBeCloseTo(120.5);
    expect(linearDimValue({ ...d, kind: 'vertical' })).toBeCloseTo(30);
    expect(linearDimValue({ ...d, kind: 'aligned', b: { x: 30, y: 40 } })).toBeCloseTo(50);
  });
  it('치수 글자 표시', () => {
    const t = linearDimPrims(d, st).find((p) => p.kind === 'text');
    expect(t && t.kind === 'text' && t.text).toBe('120.5');
  });
  it('숫자 형식', () => {
    expect(fmt(10, 2)).toBe('10');
    expect(fmt(10.25, 1)).toBe('10.3');
  });
});

describe('선택과 스냅', () => {
  const ents: Entity[] = [
    { id: 'l1', type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
    { id: 'l2', type: 'line', a: { x: 50, y: -50 }, b: { x: 50, y: 50 } },
    { id: 'c1', type: 'circle', c: { x: 200, y: 0 }, r: 20 },
  ];
  it('선 클릭 판정', () => {
    expect(hitTest(ents[0], { x: 30, y: 0.5 }, 1, st)).toBe(true);
    expect(hitTest(ents[0], { x: 30, y: 5 }, 1, st)).toBe(false);
    expect(hitTest(ents[2], { x: 220, y: 0 }, 1, st)).toBe(true);
  });
  it('끝점/중점/중심/교점 스냅', () => {
    expect(findSnap(ents, { x: 99, y: 1 }, 3)?.kind).toBe('end');
    expect(findSnap(ents, { x: 50.5, y: 0.5 }, 3)?.kind).toMatch(/mid|int/);
    expect(findSnap(ents, { x: 201, y: 1 }, 3)?.kind).toBe('center');
    expect(segIntersect({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toEqual({ x: 5, y: 5 });
  });
  it('상자 선택: 완전 포함 / 걸치기', () => {
    const box = { minX: -1, minY: -1, maxX: 60, maxY: 1 };
    expect(boxSelect(ents[0], box, true, st)).toBe(false);
    expect(boxSelect(ents[0], box, false, st)).toBe(true);
  });
  it('그리드 스냅', () => expect(snapToGrid({ x: 12.4, y: -7.6 }, 5)).toEqual({ x: 10, y: -10 }));
  it('이동', () => {
    const m = translateEntity(ents[2], { x: 5, y: 5 });
    expect(m.type === 'circle' && m.c).toEqual({ x: 205, y: 5 });
  });
});

describe('파일', () => {
  const doc = newDoc();
  doc.entities.push(
    { id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 100, y: 50 }, height: 20 },
    { id: 't', type: 'text', p: { x: 0, y: 60 }, text: '부품 A', size: 5 },
    { id: 'd', type: 'dim', kind: 'horizontal', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, pos: { x: 50, y: -15 } },
  );
  it('저장 후 다시 열기', () => {
    const back = parseDoc(JSON.stringify(doc));
    expect(back.entities).toEqual(doc.entities);
  });
  it('다른 파일은 거부', () => expect(() => parseDoc('{"a":1}')).toThrow());
  it('SVG', () => {
    const s = toSVG(doc);
    expect(s).toContain('<svg');
    expect(s).toContain('부품 A');
    expect(s).toContain('>100<');
  });
  it('DXF', () => {
    const s = toDXF(doc);
    expect(s).toContain('ENTITIES');
    expect(s).toContain('\\U+BD80'); // '부'
    expect(s.trim().endsWith('EOF')).toBe(true);
  });
});

import { nearestSnap, orthoSnap } from '../src/geom';
describe('Ctrl 맞춤', () => {
  const ents: Entity[] = [
    { id: 'l', type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 100 } },
    { id: 'c', type: 'circle', c: { x: 200, y: 0 }, r: 20 },
  ];
  it('Ctrl: 선 위 가장 가까운 점', () => {
    const s = nearestSnap(ents, { x: 50, y: 52 }, 5)!;
    expect(s.kind).toBe('near');
    expect(s.p.x).toBeCloseTo(51);
    expect(s.p.y).toBeCloseTo(51);
  });
  it('Ctrl: 원 위 가장 가까운 점', () => {
    const s = nearestSnap(ents, { x: 223, y: 0 }, 5)!;
    expect(s.p.x).toBeCloseTo(220);
  });
  it('멀면 없음', () => expect(nearestSnap(ents, { x: 50, y: 80 }, 5)).toBeNull());
  it('Ctrl+Shift: 수평으로 가다 대각선과 만나는 점', () => {
    const s = orthoSnap(ents, { x: 100, y: 30 }, { x: 32, y: 31 }, 5)!;
    expect(s.kind).toBe('ortho');
    expect(s.p.x).toBeCloseTo(30);
    expect(s.p.y).toBeCloseTo(30);
  });
  it('Ctrl+Shift: 수직으로 가다 원과 만나는 점 (커서에 가까운 쪽)', () => {
    const s = orthoSnap(ents, { x: 200, y: 100 }, { x: 201, y: 21 }, 5)!;
    expect(s.p.x).toBeCloseTo(200);
    expect(s.p.y).toBeCloseTo(20);
  });
});
