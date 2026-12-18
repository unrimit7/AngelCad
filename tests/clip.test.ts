// 복사/붙여넣기 클립보드 테스트: 기준점, 새 id, 치수 연동, 레이어
import { describe, expect, it } from 'vitest';
import { addMissingLayers, makeClip, pasteClip } from '../src/clip';
import { newDoc, type DimEnt, type RadDimEnt } from '../src/model';

const P = (x: number, y: number) => ({ x, y });

function setup() {
  const doc = newDoc();
  doc.layers.push({ name: '부품', color: '#ff0000', linetype: 'continuous', visible: true });
  doc.entities.push(
    { id: 'l1', type: 'line', a: P(10, 20), b: P(50, 20), layer: '부품' },
    { id: 'c1', type: 'circle', c: P(40, 40), r: 5 },
    { id: 'd1', type: 'dim', kind: 'horizontal', a: P(10, 20), b: P(50, 20), pos: P(30, 30), assoc: { a: { id: 'l1', ref: 'a' }, b: { id: 'zz', ref: 'b' } } },
    { id: 'r1', type: 'rdim', kind: 'radius', c: P(40, 40), r: 5, angle: 0, assoc: 'c1' },
    { id: 'v1', type: 'line', a: P(0, 0), b: P(1, 1), view: 'top' },
  );
  return doc;
}

describe('클립보드', () => {
  it('기준점은 고른 도형 범위의 왼쪽 아래', () => {
    const c = makeClip(setup(), new Set(['l1', 'c1']))!;
    expect(c.base).toEqual(P(10, 20));
    expect(c.ents).toHaveLength(2);
    expect(c.layers.map((l) => l.name)).toEqual(['0', '부품']);
  });

  it('기준점을 고른 복사는 그 점이 기준', () => {
    const c = makeClip(setup(), new Set(['l1']), P(50, 20))!;
    expect(c.base).toEqual(P(50, 20));
    expect(c.picked).toBe(true);
    expect((pasteClip(c, P(0, 0))[0] as { b: unknown }).b).toEqual(P(0, 0));
  });

  it('고른 게 없으면 null', () => {
    expect(makeClip(setup(), new Set())).toBeNull();
  });

  it('붙여넣기: 기준점이 삽입점으로 옮겨지고 id 는 새로', () => {
    const doc = setup();
    const c = makeClip(doc, new Set(['l1', 'c1']))!;
    const out = pasteClip(c, P(110, 220));
    expect(out[0]).toMatchObject({ type: 'line', a: P(110, 220), b: P(150, 220), layer: '부품' });
    expect(out[1]).toMatchObject({ type: 'circle', c: P(140, 240), r: 5 });
    expect(out.map((e) => e.id)).not.toContain('l1');
    expect(new Set(out.map((e) => e.id)).size).toBe(2);
    // 원본은 그대로
    expect(doc.entities[0]).toMatchObject({ a: P(10, 20) });
  });

  it('치수 연동은 같이 붙인 도형으로 바꾸고, 밖의 도형은 끊음', () => {
    const c = makeClip(setup(), new Set(['l1', 'c1', 'd1', 'r1']))!;
    const out = pasteClip(c, P(0, 0));
    const line = out.find((e) => e.type === 'line')!;
    const circle = out.find((e) => e.type === 'circle')!;
    const d = out.find((e) => e.type === 'dim') as DimEnt;
    const r = out.find((e) => e.type === 'rdim') as RadDimEnt;
    expect(d.assoc).toEqual({ a: { id: line.id, ref: 'a' } });
    expect(r.assoc).toBe(circle.id);
    // 치수만 붙이면 연동 없음
    const only = pasteClip(makeClip(setup(), new Set(['r1']))!, P(0, 0))[0] as RadDimEnt;
    expect(only.assoc).toBeUndefined();
  });

  it('투상도 조각을 붙이면 보통 도형', () => {
    const out = pasteClip(makeClip(setup(), new Set(['v1']))!, P(5, 5));
    expect(out[0].view).toBeUndefined();
  });

  it('없는 레이어만 추가', () => {
    const c = makeClip(setup(), new Set(['l1']))!;
    const other = newDoc();
    addMissingLayers(other, c.layers);
    addMissingLayers(other, c.layers);
    expect(other.layers.filter((l) => l.name === '부품')).toHaveLength(1);
  });
});
