// 복사/붙여넣기 클립보드 테스트: 기준점, 새 id, 치수 연동, 레이어
import { describe, expect, it } from 'vitest';
import { addMissingLayers, makeClip, pasteClip } from '../src/clip';
import { newDoc, type DimEnt, type Entity, type RadDimEnt } from '../src/model';
import { buildSolid, loadManifold } from '../src/solid';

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

  describe('빼기 대상이 같이 복사되지 않은 붙여넣기', () => {
    // 차체를 깎는 휠 아치 구멍 안에 바퀴: 바퀴와 구멍만 복사
    const body: Entity = { id: 'body', type: 'rect', a: P(0, 0), b: P(100, 40), height: 20 };
    const well: Entity = { id: 'well', type: 'rect', a: P(10, 10), b: P(40, 40), height: 20, solidOp: 'cut', cutTargets: ['body'] };
    const wheel: Entity = { id: 'wheel', type: 'circle', c: P(25, 25), r: 8, height: 10 };
    const car = () => ({ ...newDoc(), entities: [body, well, wheel] });
    const cutOf = (es: Entity[]) => es.find((e) => e.solidOp === 'cut')!;

    it('같은 도면: 원래 대상을 유지해서 붙인 바퀴가 3D 에 남음', async () => {
      const M = await loadManifold();
      const doc = car();
      const before = buildSolid(M, doc)!;
      const out = pasteClip(makeClip(doc, new Set(['well', 'wheel']))!, P(10, 100), doc.entities);
      expect(cutOf(out).cutTargets).toEqual(['body']);
      const after = buildSolid(M, { ...doc, entities: [...doc.entities, ...out] })!;
      expect(after.parts).toBe(before.parts + 1);
    });

    it('다른 도면: 같이 붙인 바퀴도, 그 도면의 살도 안 깎음', async () => {
      const M = await loadManifold();
      const plate: Entity = { id: 'plate', type: 'rect', a: P(0, 0), b: P(100, 100), height: 5 };
      const out = pasteClip(makeClip(car(), new Set(['well', 'wheel']))!, P(200, 0), [plate]);
      expect(buildSolid(M, { ...newDoc(), entities: [plate, ...out] })!.parts).toBe(2);
    });

    it('다른 도면에 구멍만 붙이면 예전처럼 겹치는 살을 모두 깎음', () => {
      const out = pasteClip(makeClip(car(), new Set(['well']))!, P(0, 0), []);
      expect(cutOf(out).cutTargets).toBeUndefined();
    });

    it('대상도 같이 복사하면 복사본끼리 이음', () => {
      const doc = car();
      const out = pasteClip(makeClip(doc, new Set(['body', 'well', 'wheel']))!, P(0, 100), doc.entities);
      expect(cutOf(out).cutTargets).toEqual([out[0].id]);
    });
  });

  it('없는 레이어만 추가', () => {
    const c = makeClip(setup(), new Set(['l1']))!;
    const other = newDoc();
    addMissingLayers(other, c.layers);
    addMissingLayers(other, c.layers);
    expect(other.layers.filter((l) => l.name === '부품')).toHaveLength(1);
  });
});
