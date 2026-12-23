// 블록 만들기, 삽입 변환(회전·대칭), 분해, 다시 정의, DXF BLOCKS/INSERT 내보내기 테스트
import { describe, expect, it } from 'vitest';
import { blocksFromJson, docBlocks, libraryFile, loadLibrary, makeBlock, mergeLibrary, newInsert, nextBlockName, redefine } from '../src/blocks';
import { entityPrims, snapPoints, translateEntity } from '../src/geom';
import { explodeEntity, mirror, rotation, scaling, transformEntity } from '../src/edit';
import { newDoc, type Entity, type InsertEnt, type LineEnt } from '../src/model';
import { toDXF } from '../src/export';
import { parseDXF } from '../src/dxf';

const P = (x: number, y: number) => ({ x, y });
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

function setup() {
  const doc = newDoc();
  doc.entities.push(
    { id: 'l', type: 'line', a: P(10, 10), b: P(20, 10) },
    { id: 'c', type: 'circle', c: P(10, 10), r: 2 },
    { id: 'x', type: 'line', a: P(0, 0), b: P(1, 1) },
  );
  return doc;
}

describe('블록', () => {
  it('고른 도형이 기준점 기준 블록 하나로 바뀜', () => {
    const doc = setup();
    const ins = makeBlock(doc, new Set(['l', 'c']), P(10, 10), '볼트');
    expect(doc.entities.map((e) => e.type)).toEqual(['insert', 'line']);
    expect(ins.p).toEqual(P(10, 10));
    expect((ins.ents[0] as LineEnt).a).toEqual(P(0, 0));
    // 그리면 원래 자리
    const seg = entityPrims(ins, doc.dimStyle).find((p) => p.kind === 'seg');
    expect(seg?.kind === 'seg' && seg.b).toEqual(P(20, 10));
    expect(docBlocks(doc).map((b) => b.name)).toEqual(['볼트']);
  });

  it('회전·대칭한 삽입의 그림과 분해 결과가 같은 자리', () => {
    const doc = setup();
    const ins = makeBlock(doc, new Set(['l', 'c']), P(10, 10), 'b');
    let e: Entity = transformEntity(ins, rotation(P(10, 10), Math.PI / 2));
    expect((e as InsertEnt).angle).toBeCloseTo(Math.PI / 2);
    let seg = entityPrims(e, doc.dimStyle).find((p) => p.kind === 'seg')!;
    close(seg.kind === 'seg' ? seg.b : P(0, 0), P(10, 20));
    // 세로축 대칭: 선 끝이 왼쪽으로
    e = transformEntity(ins, mirror(P(10, 0), P(10, 1)));
    expect((e as InsertEnt).flip).toBe(true);
    seg = entityPrims(e, doc.dimStyle).find((p) => p.kind === 'seg')!;
    close(seg.kind === 'seg' ? seg.b : P(0, 0), P(0, 10));
    const parts = explodeEntity(e, doc.dimStyle)!;
    close((parts[0] as LineEnt).b, P(0, 10));
    // 대칭 두 번이면 원래대로
    const back = transformEntity(e, mirror(P(10, 0), P(10, 1))) as InsertEnt;
    expect(back.flip).toBeFalsy();
    expect(Math.abs(Math.sin(back.angle ?? 0))).toBeLessThan(1e-9);
  });

  it('확대한 삽입: 그림, 분해, DXF 가 같은 크기 (대칭·회전 뒤에도)', () => {
    const doc = setup();
    const ins = makeBlock(doc, new Set(['l', 'c']), P(10, 10), 'b');
    let e = transformEntity(transformEntity(ins, mirror(P(10, 0), P(10, 1))), rotation(P(10, 10), Math.PI / 2));
    e = transformEntity(transformEntity(e, scaling(P(0, 0), 2)), scaling(P(0, 0), 1.5));
    expect((e as InsertEnt).scale).toBe(3);
    doc.entities = [e];
    const parts = [explodeEntity(e, doc.dimStyle)!, parseDXF(toDXF(doc)).doc.entities];
    for (const es of parts) {
      close((es.find((x) => x.type === 'line') as LineEnt).b, P(30, 0));
      expect(es.find((x) => x.type === 'circle')).toMatchObject({ r: expect.closeTo(6, 6) });
    }
    const seg = entityPrims(e, doc.dimStyle).find((p) => p.kind === 'seg')!;
    close(seg.kind === 'seg' ? seg.b : P(9, 9), P(30, 0));
    expect(entityPrims(e, doc.dimStyle).find((p) => p.kind === 'circle')).toMatchObject({ r: 6 });
  });

  it('이동, 스냅점, 다시 정의', () => {
    const doc = setup();
    const ins = makeBlock(doc, new Set(['l']), P(10, 10), 'b');
    const moved = translateEntity(ins, P(5, 0)) as InsertEnt;
    expect(moved.p).toEqual(P(15, 10));
    expect(snapPoints(moved).some((s) => s.p.x === 25 && s.p.y === 10)).toBe(true);
    doc.entities.push(newInsert({ name: 'b', ents: ins.ents }, P(100, 0)));
    redefine(doc, 'b', [{ id: 'n', type: 'circle', c: P(0, 0), r: 1 }]);
    expect(doc.entities.filter((e) => e.type === 'insert').every((e) => e.type === 'insert' && e.ents[0].type === 'circle')).toBe(true);
    expect(nextBlockName(['블록1', '블록2'])).toBe('블록3');
  });

  it('DXF 는 BLOCKS 의 블록과 INSERT, 다시 불러오면 같은 자리 도형', () => {
    const doc = setup();
    const ins = makeBlock(doc, new Set(['l', 'c']), P(10, 10), 'BOLT');
    doc.entities.push({ ...transformEntity(newInsert({ name: 'BOLT', ents: ins.ents }, P(50, 50)), rotation(P(50, 50), Math.PI / 2)) });
    const dxf = toDXF(doc);
    expect(dxf).toContain('BLOCKS');
    expect(dxf.match(/\r\nINSERT\r\n/g)).toHaveLength(2);
    const back = parseDXF(dxf).doc;
    const lines = back.entities.filter((e): e is LineEnt => e.type === 'line');
    // 원래 선 (10,10)-(20,10), 남은 선, 회전한 블록의 선 (50,50)-(50,60)
    expect(lines.some((l) => Math.abs(l.b.x - 20) < 1e-6 && Math.abs(l.b.y - 10) < 1e-6)).toBe(true);
    expect(lines.some((l) => Math.abs(l.b.x - 50) < 1e-6 && Math.abs(l.b.y - 60) < 1e-6)).toBe(true);
  });

  it('DXF 의 이름 있는 블록 정의를 블록 좌표(기준점 0,0)로 꺼냄, 익명 블록은 뺌', () => {
    const doc = setup();
    makeBlock(doc, new Set(['l', 'c']), P(10, 10), 'BOLT');
    const { blocks, doc: back } = parseDXF(toDXF(doc));
    expect(blocks.map((b) => b.name)).toEqual(['BOLT']);
    const line = blocks[0].ents.find((e): e is LineEnt => e.type === 'line')!;
    close(line.a, P(0, 0));
    close(line.b, P(10, 0));
    // 블록 꺼내기가 도면 도형에 섞이지 않음
    expect(back.entities.filter((e) => e.type === 'line')).toHaveLength(2);
  });

  it('블록 모음 파일과 .mycad 도면에서 블록 읽기, 모음에 합치기', () => {
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    const doc = setup();
    const ins = makeBlock(doc, new Set(['l']), P(10, 10), '볼트');
    const fromDoc = blocksFromJson(JSON.stringify(doc));
    expect(fromDoc.map((b) => b.name)).toEqual(['볼트']);
    expect(mergeLibrary(fromDoc, false)).toEqual({ added: 1, replaced: 0, ok: true });
    const file = libraryFile(loadLibrary());
    // 다른 브라우저: 같은 이름은 기본으로 두고, replace 면 바꿈
    store.clear();
    mergeLibrary([{ name: '볼트', ents: [] }, { name: '너트', ents: [] }], false);
    const got = blocksFromJson(file);
    expect(got[0].ents).toEqual(ins.ents);
    expect(mergeLibrary(got, false)).toEqual({ added: 0, replaced: 0, ok: true });
    expect(mergeLibrary(got, true)).toEqual({ added: 0, replaced: 1, ok: true });
    expect(loadLibrary().map((b) => [b.name, b.ents.length])).toEqual([['볼트', 1], ['너트', 0]]);
    expect(() => blocksFromJson('{"a":1}')).toThrow();
  });
});
