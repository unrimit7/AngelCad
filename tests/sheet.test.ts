// 도면 시트(종이 테두리, 표제란, 축척)와 시트 범위 SVG 를 확인하는 테스트
import { describe, expect, it } from 'vitest';
import { fitScale, paperSize, scaleText, sheetBox, sheetEntities, sheetOrigin } from '../src/sheet';
import { toSVG } from '../src/export';
import { newDoc, type SheetSpec } from '../src/model';

const title = { name: '브래킷', number: 'AC-001', material: 'AL6061', qty: '2', author: '홍길동', date: '2026-12-16' };

describe('도면 시트', () => {
  it('축척 표기', () => {
    expect(scaleText(2)).toBe('1:2');
    expect(scaleText(0.5)).toBe('2:1');
    expect(scaleText(1)).toBe('1:1');
  });

  it('그림 크기에 맞는 축척을 고름', () => {
    expect(fitScale(250, 150, { size: 'A3' })).toBe(1);
    expect(fitScale(500, 300, { size: 'A3' })).toBe(2);
    expect(fitScale(20, 10, { size: 'A4' })).toBe(0.1);
    expect(paperSize({ size: 'A4', portrait: true })).toEqual([210, 297]);
  });

  it('1:2 A3 시트는 도면 좌표로 840×594, 표제란 글자 포함', () => {
    const box = { minX: 100, minY: 0, maxX: 400, maxY: 200 };
    const sh: SheetSpec = { size: 'A3', scale: 2, origin: sheetOrigin(box, { size: 'A3', scale: 2 }), title };
    const b = sheetBox(sh);
    expect(b.maxX - b.minX).toBeCloseTo(840);
    expect(b.maxY - b.minY).toBeCloseTo(594);
    // 그림 가로 가운데 = 종이 가로 가운데
    expect((b.minX + b.maxX) / 2).toBeCloseTo(250);
    const es = sheetEntities(sh);
    const texts = es.flatMap((e) => (e.type === 'text' ? [e.text] : []));
    expect(texts).toContain('브래킷');
    expect(texts).toContain('1:2');
    expect(texts).toContain('3각법');
    expect(es.every((e) => e.sheet && e.layer === '도면틀')).toBe(true);
    // 표제란 글자 크기는 종이에서 2.5~4mm → 도면에서는 ×2
    const sizes = es.flatMap((e) => (e.type === 'text' ? [e.size] : []));
    expect(Math.min(...sizes)).toBeCloseTo(5);
    // 모든 도형이 시트 안
    for (const e of es) if (e.type === 'line') for (const p of [e.a, e.b]) expect(p.x >= b.minX - 1e-9 && p.x <= b.maxX + 1e-9 && p.y >= b.minY - 1e-9 && p.y <= b.maxY + 1e-9).toBe(true);
  });

  it('시트 SVG 는 종이 크기(mm)', () => {
    const sh: SheetSpec = { size: 'A4', scale: 2, origin: { x: 0, y: 0 }, title };
    const svg = toSVG({ ...newDoc(), entities: sheetEntities(sh) }, { box: sheetBox(sh), scale: 2 });
    expect(svg).toContain('width="297mm" height="210mm"');
    expect(svg).toContain('viewBox="0 0 594 420"');
  });
});

describe('시트 PDF 범위', () => {
  it('종이 밖에 걸친 도형은 빼고 안의 도형만', () => {
    const sh: SheetSpec = { size: 'A4', scale: 1, origin: { x: 0, y: 0 }, title };
    const doc = { ...newDoc(), entities: [
      { id: 'in', type: 'circle' as const, c: { x: 100, y: 100 }, r: 7 },
      { id: 'out', type: 'circle' as const, c: { x: 0, y: 100 }, r: 9 },
    ] };
    const svg = toSVG(doc, { box: sheetBox(sh), scale: 1 });
    expect(svg).toContain('r="7"');
    expect(svg).not.toContain('r="9"');
  });
});
