// 표면 거칠기 기호, 모따기(C1)·나사(M6) 지시선 글자 테스트
import { describe, expect, it } from 'vitest';
import { chamferText, nearestEdge, threadText } from '../src/callout';
import { gtolPrims } from '../src/gtol';
import type { GTolEnt } from '../src/model';
import { toDXF } from '../src/export';
import { newDoc } from '../src/model';

const P = (x: number, y: number) => ({ x, y });
const texts = (e: GTolEnt) => gtolPrims(e, 3.5).flatMap((p) => (p.kind === 'text' ? [p.text] : []));

describe('모따기, 나사 글자', () => {
  it('45° 는 C, 아니면 가로×세로', () => {
    expect(chamferText(P(0, 1), P(1, 0), 2)).toBe('C1');
    expect(chamferText(P(0, 0), P(0.5, 0.5), 2)).toBe('C0.5');
    expect(chamferText(P(0, 0), P(2, 1), 2)).toBe('2×1');
  });
  it('나사: 호칭 지름 또는 탭 드릴 지름', () => {
    expect(threadText(6)).toBe('M6');
    expect(threadText(5)).toBe('M6');
    expect(threadText(8.5)).toBe('M10');
    expect(threadText(5, true)).toBe('M5');
    expect(threadText(7)).toBeNull();
  });
  it('연속선에서 가장 가까운 곧은 변', () => {
    const pl = { id: 'p', type: 'polyline' as const, pts: [P(0, 0), P(10, 0), P(11, 1), P(11, 10)], closed: false };
    expect(nearestEdge(pl, P(10.6, 0.4))).toEqual([P(10, 0), P(11, 1)]);
  });
});

describe('표면 거칠기 기호, 지시선 글자', () => {
  const rough: GTolEnt = { id: 'r', type: 'gtol', kind: 'rough', p: P(0, 0), rough: 'remove', text: 'Ra 1.6' };
  it('거칠기: 두 다리 + 막대 + 값 가로선, 값 글자', () => {
    const ps = gtolPrims(rough, 3.5);
    expect(ps.filter((p) => p.kind === 'seg')).toHaveLength(4);
    expect(texts(rough)).toEqual(['Ra 1.6']);
    expect(gtolPrims({ ...rough, rough: 'keep', text: '' }, 3.5).some((p) => p.kind === 'circle')).toBe(true);
    expect(gtolPrims({ ...rough, rough: 'any', text: '' }, 3.5)).toHaveLength(2);
  });
  it('지시선 글자: 글자는 화살표 반대쪽', () => {
    const n: GTolEnt = { id: 'n', type: 'gtol', kind: 'note', p: P(10, 10), tip: P(0, 0), text: 'C1' };
    const t = gtolPrims(n, 3.5).find((p) => p.kind === 'text');
    expect(t && t.kind === 'text' && t.align).toBe('left');
    const t2 = gtolPrims({ ...n, tip: P(20, 0) }, 3.5).find((p) => p.kind === 'text');
    expect(t2 && t2.kind === 'text' && t2.align).toBe('right');
  });
  it('DXF 로 선과 글자로 나감', () => {
    const doc = newDoc();
    doc.entities.push(rough, { id: 'n', type: 'gtol', kind: 'note', p: P(10, 10), tip: P(0, 0), text: 'M6' });
    const dxf = toDXF(doc);
    expect(dxf).toContain('Ra 1.6');
    expect(dxf).toContain('M6');
  });
});

describe('품번 풍선, 부품표', () => {
  it('풍선: 원 + 품번, 지시선 끝은 검은 점', () => {
    const b: GTolEnt = { id: 'b', type: 'gtol', kind: 'balloon', p: P(20, 20), tip: P(0, 0), label: '3' };
    const ps = gtolPrims(b, 3.5);
    expect(texts(b)).toEqual(['3']);
    expect(ps.some((p) => p.kind === 'poly' && p.fill)).toBe(true);
    expect(gtolPrims({ ...b, tip: undefined }, 3.5)).toHaveLength(2);
  });
  it('부품표: 제목 줄이 맨 아래, 그 위로 행. p 는 오른쪽 아래', () => {
    const t: GTolEnt = { id: 't', type: 'gtol', kind: 'bom', p: P(200, 50), rows: [['1', '본체', 'SM45C', '1', ''], ['2', '커버', 'AL6061', '2', '']] };
    const ps = gtolPrims(t, 3.5);
    const tx = ps.flatMap((p) => (p.kind === 'text' ? [p] : []));
    const y = (s: string) => tx.find((p) => p.text === s)!.p.y;
    expect(y('품번')).toBeLessThan(y('본체'));
    expect(y('본체')).toBeLessThan(y('커버'));
    const frame = ps[0];
    expect(frame.kind === 'poly' && frame.pts[1]).toEqual(P(200, 50));
    expect(frame.kind === 'poly' && frame.pts[0].x).toBeCloseTo(200 - 130);
  });
});
