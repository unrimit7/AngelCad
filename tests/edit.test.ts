// 수정 명령(자르기, 연장, 간격띄우기, 모깎기, 회전, 대칭, 분해, 결합) 계산 테스트
import { describe, expect, it } from 'vitest';
import {
  arc3, baseElevation, setBaseElevation, explodeEntity, extendEntity, filletAll, filletLines, joinEntities, mirror, offsetEntity, parseRatio, rotation, scaling, transformEntity, trimEntity,
} from '../src/edit';
import { curvesOf } from '../src/curve';
import { findSnap, shapePts } from '../src/geom';
import { toDXF } from '../src/export';
import { newDoc, type Entity, type LineEnt } from '../src/model';

const st = newDoc().dimStyle;
const L = (id: string, ax: number, ay: number, bx: number, by: number): LineEnt => ({ id, type: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by } });
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('호', () => {
  it('세 점 호', () => {
    const a = arc3({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: -10, y: 0 })!;
    close(a.c, { x: 0, y: 0 });
    expect(a.r).toBeCloseTo(10);
    expect(a.a0).toBeCloseTo(0);
    expect(a.a1).toBeCloseTo(Math.PI);
  });
  it('시계 방향 세 점도 반시계 호로 저장', () => {
    const a = arc3({ x: -10, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 0 })!;
    expect(a.a0).toBeCloseTo(0);
    expect(a.a1).toBeCloseTo(Math.PI);
  });
  it('호 끝점 스냅과 DXF ARC', () => {
    const a = arc3({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: -10, y: 0 })!;
    expect(findSnap([a], { x: -9.5, y: 0.3 }, 2)?.kind).toBe('end');
    const doc = newDoc();
    doc.entities.push(a);
    expect(toDXF(doc)).toContain('ARC');
  });
});

describe('자르기', () => {
  const h = L('h', 0, 0, 100, 0);
  const v1 = L('v1', 30, -10, 30, 10);
  const v2 = L('v2', 70, -10, 70, 10);
  it('두 경계 사이 가운데를 자르면 두 선으로', () => {
    const r = trimEntity([h, v1, v2], h, { x: 50, y: 0 })!;
    expect(r).toHaveLength(2);
    close((r[0] as LineEnt).b, { x: 30, y: 0 });
    close((r[1] as LineEnt).a, { x: 70, y: 0 });
  });
  it('끝쪽을 자르면 한 선', () => {
    const r = trimEntity([h, v1, v2], h, { x: 90, y: 0 })!;
    expect(r).toHaveLength(1);
    close((r[0] as LineEnt).a, { x: 0, y: 0 });
    close((r[0] as LineEnt).b, { x: 70, y: 0 });
  });
  it('경계가 없으면 삭제', () => expect(trimEntity([h], h, { x: 50, y: 0 })).toEqual([]));
  it('원을 선 두 개로 자르면 호', () => {
    const c: Entity = { id: 'c', type: 'circle', c: { x: 0, y: 0 }, r: 10 };
    const cut = L('k', -20, 0, 20, 0);
    const r = trimEntity([c, cut], c, { x: 0, y: 10 })!;
    expect(r).toHaveLength(1);
    expect(r[0].type).toBe('arc');
    const a = r[0] as Extract<Entity, { type: 'arc' }>;
    // 위쪽 반원이 잘렸으니 아래쪽 반원(π → 2π)이 남음
    expect(Math.cos(a.a0)).toBeCloseTo(-1);
    expect(Math.cos(a.a1)).toBeCloseTo(1);
  });
  it('사각형 한 변의 일부를 자르면 열린 연속선', () => {
    const rect: Entity = { id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 100, y: 50 } };
    const r = trimEntity([rect, v1, v2], rect, { x: 50, y: 0 })!;
    expect(r).toHaveLength(1);
    expect(r[0].type).toBe('polyline');
    const pl = r[0] as Extract<Entity, { type: 'polyline' }>;
    expect(pl.closed).toBe(false);
    close(pl.pts[0], { x: 70, y: 0 });
    close(pl.pts[pl.pts.length - 1], { x: 30, y: 0 });
  });
});

describe('연장', () => {
  it('선을 가장 가까운 경계까지', () => {
    const l = L('l', 0, 0, 10, 0);
    const r = extendEntity([l, L('w', 50, -10, 50, 10), L('w2', 80, -10, 80, 10)], l, { x: 9, y: 0 }) as LineEnt;
    close(r.b, { x: 50, y: 0 });
    close(r.a, { x: 0, y: 0 });
  });
  it('시작점 쪽 연장', () => {
    const l = L('l', 0, 0, 10, 0);
    const r = extendEntity([l, L('w', -40, -10, -40, 10)], l, { x: 1, y: 0 }) as LineEnt;
    close(r.a, { x: -40, y: 0 });
  });
  it('경계가 없으면 null', () => expect(extendEntity([L('l', 0, 0, 10, 0)], L('l', 0, 0, 10, 0), { x: 9, y: 0 })).toBeNull());
  it('호 연장', () => {
    const a: Entity = { id: 'a', type: 'arc', c: { x: 0, y: 0 }, r: 10, a0: 0, a1: Math.PI / 4 };
    const r = extendEntity([a, L('w', -20, 0.0001, 0, 0.0001)], a, { x: 7, y: 7 }) as Extract<Entity, { type: 'arc' }>;
    expect(Math.cos(r.a1)).toBeCloseTo(-1, 3);
  });
});

describe('간격띄우기', () => {
  it('선: 클릭한 쪽으로', () => {
    const o = offsetEntity(L('l', 0, 0, 100, 0), 5, { x: 50, y: -3 }) as LineEnt;
    close(o.a, { x: 0, y: -5 });
  });
  it('원: 안쪽/바깥쪽', () => {
    const c: Entity = { id: 'c', type: 'circle', c: { x: 0, y: 0 }, r: 10 };
    expect((offsetEntity(c, 3, { x: 1, y: 0 }) as { r: number }).r).toBe(7);
    expect((offsetEntity(c, 3, { x: 20, y: 0 }) as { r: number }).r).toBe(13);
  });
  it('사각형: 안쪽', () => {
    const o = offsetEntity({ id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 100, y: 50 } }, 5, { x: 50, y: 25 }) as Extract<Entity, { type: 'rect' }>;
    expect(o.a).toEqual({ x: 5, y: 5 });
    expect(o.b).toEqual({ x: 95, y: 45 });
  });
  it('닫힌 연속선(시계 방향): 바깥쪽', () => {
    const pl: Entity = { id: 'p', type: 'polyline', closed: true, pts: [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }] };
    const o = offsetEntity(pl, 2, { x: 20, y: 5 }) as Extract<Entity, { type: 'polyline' }>;
    const xs = o.pts.map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(-2);
    expect(Math.max(...xs)).toBeCloseTo(12);
  });
  it('둥근 모서리 연속선 바깥쪽: 반지름이 커짐', () => {
    const { pl } = filletAll({ id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 100, y: 50 } }, 10)!;
    const o = offsetEntity(pl, 5, { x: 200, y: 25 }) as Extract<Entity, { type: 'polyline' }>;
    const arcs = curvesOf(o).filter((c) => c.k === 'arc');
    expect(arcs).toHaveLength(4);
    arcs.forEach((a) => a.k === 'arc' && expect(a.r).toBeCloseTo(15));
  });
});

describe('모깎기', () => {
  const l1 = L('a', 0, 0, 100, 0);
  const l2 = L('b', 100, -10, 100, 100);
  it('반지름 10: 선을 줄이고 호 추가', () => {
    const r = filletLines(l1, { x: 50, y: 0 }, l2, { x: 100, y: 50 }, 10);
    if (typeof r === 'string') throw new Error(r);
    close(r.l1.b, { x: 90, y: 0 });
    close(r.l2.a, { x: 100, y: 10 });
    close(r.arc!.c, { x: 90, y: 10 });
    expect(r.arc!.r).toBe(10);
  });
  it('반지름 0: 모서리 맞춤 (연장 포함)', () => {
    const r = filletLines(L('a', 0, 0, 80, 0), { x: 10, y: 0 }, L('b', 100, 20, 100, 100), { x: 100, y: 50 }, 0);
    if (typeof r === 'string') throw new Error(r);
    close(r.l1.b, { x: 100, y: 0 });
    close(r.l2.a, { x: 100, y: 0 });
  });
  it('나란한 선은 오류', () => expect(typeof filletLines(l1, { x: 1, y: 0 }, L('c', 0, 5, 9, 5), { x: 1, y: 5 }, 3)).toBe('string'));
  it('사각형 모든 모서리 둥글게', () => {
    const res = filletAll({ id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 100, y: 50 }, height: 10 }, 5)!;
    expect(res.count).toBe(4);
    expect(res.pl.pts).toHaveLength(8);
    expect(res.pl.height).toBe(10);
    const xs = shapePts(res.pl).map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(Math.max(...xs)).toBeCloseTo(100);
  });
});

describe('회전과 대칭', () => {
  it('90° 회전한 사각형은 사각형 유지', () => {
    const r = transformEntity({ id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 20, y: 10 } }, rotation({ x: 0, y: 0 }, Math.PI / 2));
    expect(r.type).toBe('rect');
  });
  it('45° 회전한 사각형은 닫힌 연속선', () => {
    const r = transformEntity({ id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 20, y: 10 }, height: 5 }, rotation({ x: 0, y: 0 }, Math.PI / 4));
    expect(r.type).toBe('polyline');
    expect(r.height).toBe(5);
  });
  it('선 회전', () => {
    const r = transformEntity(L('l', 0, 0, 10, 0), rotation({ x: 0, y: 0 }, Math.PI / 2)) as LineEnt;
    close(r.b, { x: 0, y: 10 });
  });
  it('수평 치수를 90° 회전하면 수직 치수', () => {
    const d: Entity = { id: 'd', type: 'dim', kind: 'horizontal', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, pos: { x: 5, y: -5 } };
    expect((transformEntity(d, rotation({ x: 0, y: 0 }, Math.PI / 2)) as { kind: string }).kind).toBe('vertical');
  });
  it('Y축 대칭: 호 방향도 맞게', () => {
    const a: Entity = { id: 'a', type: 'arc', c: { x: 10, y: 0 }, r: 5, a0: 0, a1: Math.PI / 2 };
    const m = transformEntity(a, mirror({ x: 0, y: 0 }, { x: 0, y: 1 })) as Extract<Entity, { type: 'arc' }>;
    close(m.c, { x: -10, y: 0 });
    // 원래 (15,0)→(10,5) 이던 호가 대칭 후 (-10,5)→(-15,0)
    expect(Math.cos(m.a0)).toBeCloseTo(0);
    expect(Math.sin(m.a0)).toBeCloseTo(1);
    expect(Math.cos(m.a1)).toBeCloseTo(-1);
  });
});

describe('분해와 결합', () => {
  it('사각형 분해: 선 4개', () => {
    const r = explodeEntity({ id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 20, y: 10 } }, st)!;
    expect(r).toHaveLength(4);
    expect(r.every((e) => e.type === 'line')).toBe(true);
  });
  it('둥근 사각형 분해: 선 4 + 호 4', () => {
    const { pl } = filletAll({ id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 20, y: 10 } }, 2)!;
    const r = explodeEntity(pl, st)!;
    expect(r.filter((e) => e.type === 'arc')).toHaveLength(4);
    expect(r.filter((e) => e.type === 'line')).toHaveLength(4);
  });
  it('원은 분해 안 됨', () => expect(explodeEntity({ id: 'c', type: 'circle', c: { x: 0, y: 0 }, r: 1 }, st)).toBeNull());
  it('분해한 둥근 사각형을 다시 결합하면 닫힌 연속선', () => {
    const { pl } = filletAll({ id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 20, y: 10 } }, 2)!;
    const parts = explodeEntity(pl, st)!;
    const j = joinEntities(parts);
    expect(j.remove).toHaveLength(8);
    expect(j.add).toHaveLength(1);
    const back = j.add[0] as Extract<Entity, { type: 'polyline' }>;
    expect(back.closed).toBe(true);
    expect(curvesOf(back).filter((c) => c.k === 'arc')).toHaveLength(4);
  });
  it('한 줄로 이어진 선은 선 하나로', () => {
    const j = joinEntities([L('a', 0, 0, 10, 0), L('b', 20, 0, 10, 0)]);
    expect(j.add).toHaveLength(1);
    expect(j.add[0].type).toBe('line');
  });
  it('떨어진 선은 결합 안 됨', () => expect(joinEntities([L('a', 0, 0, 10, 0), L('b', 20, 0, 30, 0)]).add).toHaveLength(0));
});

import { hangulToKeys } from '../src/hangul';
describe('한글 자판으로 친 명령어', () => {
  it('자모와 완성 글자', () => {
    expect(hangulToKeys('ㅣ')).toBe('l');
    expect(hangulToKeys('채')).toBe('co');
    expect(hangulToKeys('ㅅㄱ')).toBe('tr');
    expect(hangulToKeys('ㄷㅌ')).toBe('ex');
    expect(hangulToKeys('개')).toBe('ro');
    expect(hangulToKeys('l')).toBe('l');
  });
});

describe('기울인 솔리드 회전/대칭', () => {
  it('도형을 돌리면 기울 방향도 같이 돈다', () => {
    const e = { id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 10, y: 10 }, height: 5, tilt: 20, tiltDir: 0 } as const;
    expect((transformEntity({ ...e }, rotation({ x: 0, y: 0 }, Math.PI / 2)) as { tiltDir?: number }).tiltDir).toBeCloseTo(90, 6);
    expect((transformEntity({ ...e, tiltDir: 30 }, mirror({ x: 0, y: 0 }, { x: 0, y: 1 })) as { tiltDir?: number }).tiltDir).toBeCloseTo(150, 6);
  });
});

describe('바닥 Z 함께 옮기기', () => {
  it('여러 도형의 바닥 Z 를 바꾸면 높이 차를 유지한 채 같은 만큼 이동', () => {
    const es: Entity[] = [
      { id: 'a', type: 'rect', a: { x: 0, y: 0 }, b: { x: 10, y: 10 }, height: 30 },
      { id: 'b', type: 'rect', a: { x: 1, y: 1 }, b: { x: 9, y: 9 }, height: 40, elevation: 3, solidOp: 'cut' },
    ];
    expect(baseElevation(es)).toBe(0);
    setBaseElevation(es, 53);
    expect(es.map((e) => e.elevation)).toEqual([53, 56]);
    expect(baseElevation(es)).toBe(53);
  });

  it('바닥 Z 는 빼기 도형(아래로 튀어나온 구멍)이 아니라 살 기준', () => {
    const es: Entity[] = [
      { id: 'a', type: 'rect', a: { x: 0, y: 0 }, b: { x: 10, y: 10 }, height: 30 },
      { id: 'h', type: 'circle', c: { x: 5, y: 5 }, r: 2, height: 10, elevation: -1, solidOp: 'cut' },
    ];
    expect(baseElevation(es)).toBe(0);
    setBaseElevation(es, 53);
    expect(es.map((e) => e.elevation)).toEqual([53, 52]);
  });
});

describe('확대/축소', () => {
  const S = (e: Entity, k: number, z0 = 0) => transformEntity(e, scaling({ x: 10, y: 0 }, k, z0));

  it('기준점은 그대로, 좌표와 반지름, 글자 크기가 k 배', () => {
    expect(S(L('l', 10, 0, 30, 10), 2)).toMatchObject({ a: { x: 10, y: 0 }, b: { x: 50, y: 20 } });
    expect(S({ id: 'r', type: 'rect', a: { x: 10, y: 0 }, b: { x: 30, y: 10 } }, 0.5)).toMatchObject({ type: 'rect', b: { x: 20, y: 5 } });
    expect(S({ id: 'c', type: 'circle', c: { x: 20, y: 0 }, r: 5 }, 2)).toMatchObject({ c: { x: 30, y: 0 }, r: 10 });
    expect(S({ id: 'a', type: 'arc', c: { x: 10, y: 0 }, r: 5, a0: 0, a1: 1 }, 2)).toMatchObject({ r: 10, a0: 0, a1: 1 });
    expect(S({ id: 't', type: 'text', p: { x: 10, y: 0 }, text: 'A', size: 3 }, 2)).toMatchObject({ size: 6 });
    expect(S({ id: 'd', type: 'rdim', kind: 'radius', c: { x: 10, y: 0 }, r: 5, angle: 1 }, 2)).toMatchObject({ r: 10, angle: 1 });
  });

  it('3D: 높이, 모서리, 쉘은 k 배, 바닥 Z 는 z0 기준, 기울기는 그대로', () => {
    const e: Entity = { id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 10, y: 10 }, height: 30, elevation: 25, edgeTop: 2, shell: 1, tilt: 10, tiltDir: 90, axis: { a: { x: 0, y: 0 }, b: { x: 0, y: 5 } } };
    const r = S(e, 2, 20);
    expect(r).toMatchObject({ height: 60, elevation: 30, edgeTop: 4, shell: 2, tilt: 10, axis: { a: { x: -10, y: 0 }, b: { x: -10, y: 10 } } });
    expect(r.tiltDir).toBeCloseTo(90);
    expect(S(L('l', 0, 0, 1, 0), 2)).not.toHaveProperty('height');
  });

  it('비율 입력', () => {
    expect(['2', '0.5', '1/2', '.25'].map(parseRatio)).toEqual([2, 0.5, 0.5, 0.25]);
    expect(['0', '-1', '1/0', 'x', '1,2', ''].map(parseRatio)).toEqual([null, null, null, null, null, null]);
  });
});
