// 치수 자동 연동 테스트: 도형이 바뀌면 치수가 따라가는지
import { describe, expect, it } from 'vitest';
import { syncAssoc } from '../src/assoc';
import { moveGrip } from '../src/grip';
import { translateEntity } from '../src/geom';
import { newDoc, parseDoc, type CadDoc, type DimEnt, type Entity, type RadDimEnt } from '../src/model';

const P = (x: number, y: number) => ({ x, y });

/** main.ts 의 commit 과 같은 순서: 수정 전 기억 → 수정 → 맞춤 */
function edit(doc: CadDoc, mutate: () => void) {
  const before = new Map(doc.entities.map((e) => [e.id, JSON.stringify(e)]));
  mutate();
  syncAssoc(doc, before);
}
const replace = (doc: CadDoc, e: Entity) => (doc.entities = doc.entities.map((x) => (x.id === e.id ? e : x)));
const get = <T extends Entity>(doc: CadDoc, id: string) => doc.entities.find((e) => e.id === id) as T;

function setup() {
  const doc = newDoc();
  edit(doc, () => doc.entities.push({ id: 'r', type: 'rect', a: P(0, 0), b: P(100, 50) }));
  edit(doc, () => doc.entities.push({ id: 'd', type: 'dim', kind: 'horizontal', a: P(0, 0), b: P(100, 0), pos: P(50, -10) }));
  return doc;
}

describe('선형 치수 연동', () => {
  it('새 치수는 도형 점에 붙음', () => {
    const doc = setup();
    expect(get<DimEnt>(doc, 'd').assoc).toEqual({ a: { id: 'r', ref: 'c0' }, b: { id: 'r', ref: 'c1' } });
  });
  it('도형을 늘이면 치수 측정점이 따라감', () => {
    const doc = setup();
    edit(doc, () => replace(doc, moveGrip(get(doc, 'r'), 'e1', P(120, 25))));
    const d = get<DimEnt>(doc, 'd');
    expect(d.b).toEqual(P(120, 0));
    expect(d.pos).toEqual(P(50, -10)); // 한쪽만 바뀌면 치수선 위치는 그대로
  });
  it('도형을 옮기면 치수선도 같이 옮겨짐', () => {
    const doc = setup();
    edit(doc, () => replace(doc, translateEntity(get(doc, 'r'), P(10, 20))));
    const d = get<DimEnt>(doc, 'd');
    expect([d.a, d.b, d.pos]).toEqual([P(10, 20), P(110, 20), P(60, 10)]);
  });
  it('도형과 치수를 같이 옮기면 그대로 붙어 있음', () => {
    const doc = setup();
    edit(doc, () => (doc.entities = doc.entities.map((e) => translateEntity(e, P(5, 5)))));
    const d = get<DimEnt>(doc, 'd');
    expect([d.a, d.pos]).toEqual([P(5, 5), P(55, -5)]);
    expect(d.assoc?.a).toEqual({ id: 'r', ref: 'c0' });
  });
  it('치수만 옮기면 연동이 끊김', () => {
    const doc = setup();
    edit(doc, () => replace(doc, translateEntity(get(doc, 'd'), P(0, -30))));
    expect(get<DimEnt>(doc, 'd').assoc).toBeUndefined();
    edit(doc, () => replace(doc, translateEntity(get(doc, 'r'), P(10, 0))));
    expect(get<DimEnt>(doc, 'd').a).toEqual(P(0, -30));
  });
  it('도형을 지우면 연동이 끊기고 치수는 남음', () => {
    const doc = setup();
    edit(doc, () => (doc.entities = doc.entities.filter((e) => e.id !== 'r')));
    expect(get<DimEnt>(doc, 'd').assoc).toBeUndefined();
    expect(get<DimEnt>(doc, 'd').b).toEqual(P(100, 0));
  });
  it('치수 끝 그립을 다른 도형 끝점에 놓으면 그 도형에 붙음', () => {
    const doc = setup();
    edit(doc, () => doc.entities.push({ id: 'l', type: 'line', a: P(150, 0), b: P(150, 40) }));
    edit(doc, () => replace(doc, moveGrip(get(doc, 'd'), 'b', P(150, 40))));
    expect(get<DimEnt>(doc, 'd').assoc?.b).toEqual({ id: 'l', ref: 'b' });
  });
  it('예전 파일(연동 정보 없음)도 열림', () => {
    const d = parseDoc(JSON.stringify({ format: 'mycad', version: 1, entities: [{ id: 'd', type: 'dim', kind: 'aligned', a: P(0, 0), b: P(1, 0), pos: P(0, 1) }] }));
    expect(d.entities[0]).not.toHaveProperty('assoc');
  });
});

describe('반지름 치수 연동', () => {
  it('원 크기와 위치를 따라감, 원을 지우면 끊김', () => {
    const doc = newDoc();
    doc.entities.push({ id: 'c', type: 'circle', c: P(0, 0), r: 10 });
    doc.entities.push({ id: 'rd', type: 'rdim', kind: 'radius', c: P(0, 0), r: 10, angle: 1, assoc: 'c' });
    edit(doc, () => replace(doc, { id: 'c', type: 'circle', c: P(5, 5), r: 20 }));
    expect(get<RadDimEnt>(doc, 'rd')).toMatchObject({ c: P(5, 5), r: 20, angle: 1, assoc: 'c' });
    edit(doc, () => (doc.entities = doc.entities.filter((e) => e.id !== 'c')));
    expect(get<RadDimEnt>(doc, 'rd').assoc).toBeUndefined();
  });
});
