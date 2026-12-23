// 3D 솔리드 합치기/빼기, 회전체, STL/3MF 파일 만들기를 확인하는 테스트
import { beforeAll, describe, expect, it } from 'vitest';
import type { ManifoldToplevel } from 'manifold-3d';
import { axisAt, axisOffset, buildSolid, isWatertight, loadManifold } from '../src/solid';
import { crc32, to3MF, toSTL } from '../src/meshfile';
import { newDoc, type Entity } from '../src/model';
import { joinEntities, scaling, transformEntity } from '../src/edit';

let M: ManifoldToplevel;
beforeAll(async () => {
  M = await loadManifold();
});

const docOf = (...es: Entity[]) => ({ ...newDoc(), entities: es });
const box: Entity = { id: 'b', type: 'rect', a: { x: 0, y: 0 }, b: { x: 40, y: 20 }, height: 10 };

describe('3D 솔리드', () => {
  it('돌출 상자의 부피와 크기', () => {
    const r = buildSolid(M, docOf(box))!;
    expect(r.volume).toBeCloseTo(8000, 3);
    expect(r.box.max).toEqual([40, 20, 10]);
    expect(r.status).toBe('NoError');
    expect(isWatertight(r.mesh)).toBe(true);
  });

  it('확대/축소하면 부피는 비율의 세제곱 (구멍, 기울기, 모서리 포함)', () => {
    const es: Entity[] = [{ ...box, edgeTop: 1, tilt: 15, tiltDir: 30, elevation: 5 }, { id: 'h', type: 'circle', c: { x: 20, y: 10 }, r: 4, height: 30, elevation: -2, solidOp: 'cut' }];
    const v = buildSolid(M, docOf(...es))!.volume;
    const r = buildSolid(M, docOf(...es.map((e) => transformEntity(e, scaling({ x: 3, y: 4 }, 2, 5)))))!;
    expect(Math.abs(r.volume / v - 8)).toBeLessThan(0.02);
    expect(r.status).toBe('NoError');
  });

  it('시계 방향으로 그린 연속선도 돌출', () => {
    const pl: Entity = { id: 'p', type: 'polyline', closed: true, pts: [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }], height: 5 };
    expect(buildSolid(M, docOf(pl))!.volume).toBeCloseTo(500, 3);
  });

  it('겹친 두 상자는 합쳐서 하나', () => {
    const b2: Entity = { id: 'c', type: 'rect', a: { x: 30, y: 0 }, b: { x: 60, y: 20 }, height: 10 };
    const r = buildSolid(M, docOf(box, b2))!;
    expect(r.volume).toBeCloseTo(60 * 20 * 10, 2);
    expect(r.parts).toBe(1);
  });

  it('빼기 원통으로 관통 구멍', () => {
    const hole: Entity = { id: 'h', type: 'circle', c: { x: 20, y: 10 }, r: 5, height: 10, solidOp: 'cut' };
    const r = buildSolid(M, docOf(box, hole))!;
    expect(r.volume).toBeLessThan(8000 - 750);
    expect(r.volume).toBeGreaterThan(8000 - 790);
    expect(isWatertight(r.mesh)).toBe(true);
  });

  it('바닥 Z 를 올린 빼기 사각형으로 홈(포켓)', () => {
    const pocket: Entity = { id: 'k', type: 'rect', a: { x: 10, y: 5 }, b: { x: 30, y: 15 }, height: 20, elevation: 6, solidOp: 'cut' };
    expect(buildSolid(M, docOf(box, pocket))!.volume).toBeCloseTo(8000 - 20 * 10 * 4, 2);
  });

  it('빼기만 있으면 솔리드 없음', () => {
    expect(buildSolid(M, docOf({ ...box, solidOp: 'cut' }))).toBeNull();
  });

  it('회전체: 축에 붙은 사각형은 원통', () => {
    const prof: Entity = { id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 10, y: 30 }, revolve: 360, axis: { a: { x: 0, y: 0 }, b: { x: 0, y: 30 } } };
    const r = buildSolid(M, docOf(prof))!;
    expect(r.volume).toBeGreaterThan(Math.PI * 100 * 30 * 0.99);
    expect(r.volume).toBeLessThan(Math.PI * 100 * 30);
    // 축은 도면의 y 방향, 반지름 10 이면 z 는 -10~10
    expect(r.box.min[1]).toBeCloseTo(0, 5);
    expect(r.box.max[1]).toBeCloseTo(30, 5);
    expect(r.box.max[2]).toBeCloseTo(10, 1);
    expect(isWatertight(r.mesh)).toBe(true);
  });

  it('구: 원을 공으로, 아래쪽이 바닥 Z 에 닿음', () => {
    const r = buildSolid(M, docOf({ id: 's', type: 'circle', c: { x: 10, y: 20 }, r: 15, sphere: true, elevation: 5 }))!;
    const v = (4 / 3) * Math.PI * 15 ** 3;
    expect(r.volume).toBeGreaterThan(v * 0.98);
    expect(r.volume).toBeLessThan(v);
    expect(r.box.min[2]).toBeCloseTo(5, 3);
    expect(r.box.max[2]).toBeCloseTo(35, 3);
    expect(r.box.min[0]).toBeCloseTo(-5, 1);
    expect(isWatertight(r.mesh)).toBe(true);
  });

  it('눌린 공: 공 높이를 지름보다 작게', () => {
    const r = buildSolid(M, docOf({ id: 's', type: 'circle', c: { x: 0, y: 0 }, r: 15, sphere: true, ballHeight: 10 }))!;
    const v = (4 / 3) * Math.PI * 15 * 15 * 5;
    expect(r.volume).toBeGreaterThan(v * 0.98);
    expect(r.volume).toBeLessThan(v);
    expect(r.box.min[2]).toBeCloseTo(0, 3);
    expect(r.box.max[2]).toBeCloseTo(10, 3);
    expect(r.box.max[0]).toBeCloseTo(15, 1);
  });

  it('원 회전체: 축 거리로 도넛(구멍), 오목한 공, 공', () => {
    const c: Entity = { id: 'c', type: 'circle', c: { x: 50, y: 0 }, r: 10, revolve: 360 };
    expect(axisOffset(c)).toEqual({ dir: 'v', dist: 10 });
    const vol = (d: number, dir: 'v' | 'h' = 'v') => buildSolid(M, docOf({ ...c, axis: axisAt(c, dir, d) }))!;
    // 축이 가운데에서 20 떨어지면 가운데가 뚫린 도넛: 2π²·R·r²
    const torus = vol(20);
    expect(torus.volume).toBeGreaterThan(2 * Math.PI ** 2 * 20 * 100 * 0.98);
    expect(torus.volume).toBeLessThan(2 * Math.PI ** 2 * 20 * 100 * 1.001);
    expect(torus.box.min[0]).toBeCloseTo(0, 1);
    expect(isWatertight(torus.mesh)).toBe(true);
    // 축 거리 0 이면 공
    const ball = vol(0).volume;
    expect(ball).toBeGreaterThan((4 / 3) * Math.PI * 1000 * 0.97);
    expect(ball).toBeLessThan((4 / 3) * Math.PI * 1000 * 1.001);
    // 축이 도형 안(5)이면 공보다 크고 끝에 붙인 것(10)보다 작음
    const apple = vol(5).volume;
    expect(apple).toBeGreaterThan(ball);
    expect(apple).toBeLessThan(vol(10).volume);
    // 가로축: 축이 x 방향, 위아래로 돌아감
    const h = vol(20, 'h');
    expect(axisOffset({ ...c, axis: axisAt(c, 'h', 20) })).toEqual({ dir: 'h', dist: 20 });
    expect(h.box.min[1]).toBeCloseTo(-50, 0);
    expect(h.box.max[1]).toBeCloseTo(10, 0);
    expect(h.box.max[2]).toBeCloseTo(30, 0);
    expect(h.volume).toBeCloseTo(torus.volume, 0);
  });

  it('기울기: 바닥 가운데를 중심으로 윗부분이 기울 방향으로 눕는다', () => {
    const r = buildSolid(M, docOf({ ...box, tilt: 90 }))!;
    expect(r.volume).toBeCloseTo(8000, 3);
    expect(r.box.min[0]).toBeCloseTo(20, 3);
    expect(r.box.max[0]).toBeCloseTo(30, 3);
    expect(r.box.min[2]).toBeCloseTo(-20, 3);
    const back = buildSolid(M, docOf({ ...box, tilt: 90, tiltDir: 90 }))!;
    expect(back.box.min[1]).toBeCloseTo(10, 3);
    expect(back.box.max[1]).toBeCloseTo(20, 3);
    // 30° 기울인 눌린 공: 부피는 같고 높이는 줄어듦
    const ball: Entity = { id: 's', type: 'circle', c: { x: 0, y: 0 }, r: 15, sphere: true, ballHeight: 10 };
    const up = buildSolid(M, docOf(ball))!, tilted = buildSolid(M, docOf({ ...ball, tilt: 30, tiltDir: 45 }))!;
    expect(tilted.volume).toBeCloseTo(up.volume, 1);
    expect(tilted.box.max[2] - tilted.box.min[2]).toBeGreaterThan(10.5);
    expect(isWatertight(tilted.mesh)).toBe(true);
  });

  it('반원(호+지름선)을 결합(J)한 뒤 회전체로 돌리면 공', () => {
    const arc: Entity = { id: 'a', type: 'arc', c: { x: 0, y: 0 }, r: 10, a0: -Math.PI / 2, a1: Math.PI / 2 };
    const dia: Entity = { id: 'l', type: 'line', a: { x: 0, y: 10 }, b: { x: 0, y: -10 } };
    const j = joinEntities([arc, dia]);
    expect(j.add.length).toBe(1);
    const half = { ...j.add[0], revolve: 360 } as Entity;
    const r = buildSolid(M, docOf(half))!;
    const v = (4 / 3) * Math.PI * 1000;
    expect(r.volume).toBeGreaterThan(v * 0.97);
    expect(r.volume).toBeLessThan(v * 1.001);
  });

  it('회전체: 반 바퀴는 기본 위로, revolveDown 이면 아래로', () => {
    const prof: Entity = { id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 10, y: 30 }, revolve: 180, axis: { a: { x: 0, y: 0 }, b: { x: 0, y: 30 } } };
    const up = buildSolid(M, docOf(prof))!;
    expect(up.box.min[2]).toBeCloseTo(0, 5);
    expect(up.box.max[2]).toBeCloseTo(10, 1);
    const down = buildSolid(M, docOf({ ...prof, revolveDown: true }))!;
    expect(down.box.max[2]).toBeCloseTo(0, 5);
    expect(down.box.min[2]).toBeCloseTo(-10, 1);
    expect(down.volume).toBeCloseTo(up.volume, 3);
    expect(isWatertight(down.mesh)).toBe(true);
  });

  it('회전체: 축 없으면 왼쪽 끝 세로선, 축에서 떨어진 사각형은 링', () => {
    const ring: Entity = { id: 'r', type: 'rect', a: { x: 5, y: 0 }, b: { x: 10, y: 4 }, revolve: 360, axis: { a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } };
    const v = buildSolid(M, docOf(ring))!.volume;
    expect(v).toBeGreaterThan(Math.PI * (100 - 25) * 4 * 0.99);
    expect(v).toBeLessThan(Math.PI * (100 - 25) * 4 * 1.001);
    const noAxis = buildSolid(M, docOf({ ...ring, axis: undefined }))!.volume;
    expect(noAxis).toBeGreaterThan(Math.PI * 25 * 4 * 0.99);
  });
});

describe('모서리 둥글리기, 모따기', () => {
  it('윗면 모따기: 상자에서 삼각기둥 네 변만큼 빠짐', () => {
    const r = buildSolid(M, docOf({ ...box, edgeTop: 2, edgeKind: 'chamfer' }))!;
    // 모따기 부피 = 둘레 × 단면(2×2/2) − 모서리 겹침 보정. 대략 120 × 2 = 240 근처
    const removed = 8000 - r.volume;
    expect(removed).toBeGreaterThan(220);
    expect(removed).toBeLessThan(240);
    expect(r.box.max[2]).toBeCloseTo(10, 5);
    expect(r.status).toBe('NoError');
    expect(isWatertight(r.mesh)).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it('윗면 둥글게: 모따기보다 덜 빠지고 사분원 단면 정도', () => {
    const r = buildSolid(M, docOf({ ...box, edgeTop: 2 }))!;
    const removed = 8000 - r.volume;
    // 직선 변: 둘레 120 × (4 − π) = 103, 모서리는 피라미드 모양이라 조금 더
    expect(removed).toBeGreaterThan(100);
    expect(removed).toBeLessThan(110);
    expect(isWatertight(r.mesh)).toBe(true);
  });

  it('위아래 함께, 원기둥도', () => {
    const cyl: Entity = { id: 'c', type: 'circle', c: { x: 0, y: 0 }, r: 10, height: 10, edgeTop: 1, edgeBottom: 1 };
    const r = buildSolid(M, docOf(cyl))!;
    expect(r.volume).toBeLessThan(Math.PI * 100 * 10);
    expect(r.box.min[2]).toBeCloseTo(0, 5);
    expect(isWatertight(r.mesh)).toBe(true);
  });

  it('빼기 구멍의 윗면 모따기는 입구가 넓어짐 (카운터싱크)', () => {
    const hole: Entity = { id: 'h', type: 'circle', c: { x: 20, y: 10 }, r: 3, height: 10, solidOp: 'cut' };
    const plain = buildSolid(M, docOf(box, hole))!.volume;
    const cs = buildSolid(M, docOf(box, { ...hole, edgeTop: 1.5, edgeKind: 'chamfer' }))!;
    expect(cs.volume).toBeLessThan(plain - 10);
    expect(isWatertight(cs.mesh)).toBe(true);
  });

  it('너무 크면 모서리 처리 없이 돌출하고 알림', () => {
    const r = buildSolid(M, docOf({ ...box, edgeTop: 10 }))!;
    expect(r.volume).toBeCloseTo(8000, 3);
    expect(r.warnings.length).toBe(1);
  });

  it('ㄱ자(오목한 꼭짓점)도 닫힌 솔리드', () => {
    const L: Entity = { id: 'l', type: 'polyline', closed: true, height: 8, edgeTop: 1,
      pts: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 30 }, { x: 0, y: 30 }] };
    const r = buildSolid(M, docOf(L))!;
    expect(r.status).toBe('NoError');
    expect(isWatertight(r.mesh)).toBe(true);
    expect(r.volume).toBeLessThan(500 * 8);
  });
});

describe('프린트 파일', () => {
  it('STL 크기와 삼각형 수', () => {
    const r = buildSolid(M, docOf(box))!;
    const stl = toSTL(r.mesh);
    const n = r.mesh.indices.length / 3;
    expect(stl.length).toBe(84 + 50 * n);
    expect(new DataView(stl.buffer).getUint32(80, true)).toBe(n);
  });

  it('3MF 는 zip, 단위 mm', () => {
    const z = to3MF(buildSolid(M, docOf(box))!.mesh);
    expect(new DataView(z.buffer).getUint32(0, true)).toBe(0x04034b50);
    const s = new TextDecoder().decode(z);
    expect(s).toContain('[Content_Types].xml');
    expect(s).toContain('unit="millimeter"');
    expect(s).toContain('<triangle ');
  });

  it('crc32', () => expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926));
});

describe('빼기 대상, 쉘, 로프트', () => {
  // 관(바깥 Ø40 − 안 Ø30, 높이 20) 안에 공(Ø20, 바닥 Z 0): 안쪽 원이 공 아래를 깎지 않아야 함
  const outer: Entity = { id: 'po', type: 'circle', c: { x: 0, y: 0 }, r: 20, height: 20 };
  const innerCut: Entity = { id: 'pi', type: 'circle', c: { x: 0, y: 0 }, r: 15, height: 20, solidOp: 'cut' };
  const ball: Entity = { id: 'bl', type: 'circle', c: { x: 0, y: 0 }, r: 10, sphere: true };
  const pipeVol = (r: ReturnType<typeof buildSolid>) => r!.volume;

  it('빼기 대상이 없으면 공도 같이 깎임 (예전 동작)', () => {
    const only = buildSolid(M, docOf(outer, innerCut))!.volume;
    const both = buildSolid(M, docOf(outer, innerCut, ball))!.volume;
    expect(both - only).toBeLessThan(1); // 공이 안쪽 원 범위에 다 들어가 모두 깎임
  });

  it('빼기 대상을 관으로 정하면 공은 그대로', () => {
    const cut = { ...innerCut, cutTargets: ['po'] } as Entity;
    const pipe = pipeVol(buildSolid(M, docOf(outer, cut)));
    const r = buildSolid(M, docOf(outer, cut, ball))!;
    const ballV = (4 / 3) * Math.PI * 1000;
    expect(r.volume - pipe).toBeGreaterThan(ballV * 0.98);
    expect(r.parts).toBe(2);
    expect(isWatertight(r.mesh)).toBe(true);
  });

  it('없는 도형을 대상으로 하면 아무것도 안 깎음', () => {
    const cut = { ...innerCut, cutTargets: ['nothing'] } as Entity;
    expect(buildSolid(M, docOf(outer, cut))!.volume).toBeCloseTo(buildSolid(M, docOf(outer))!.volume, 3);
  });

  it('쉘: 윗면이 열린 상자 (컵)', () => {
    const cup: Entity = { id: 'c', type: 'rect', a: { x: 0, y: 0 }, b: { x: 40, y: 20 }, height: 10, shell: 2, shellOpen: 'top' };
    const r = buildSolid(M, docOf(cup))!;
    expect(r.volume).toBeCloseTo(8000 - 36 * 16 * 8, 1);
    expect(isWatertight(r.mesh)).toBe(true);
  });

  it('쉘: 막힌 상자는 속이 빈 채로 닫힘', () => {
    const r = buildSolid(M, docOf({ ...box, shell: 2 } as Entity))!;
    expect(r.volume).toBeCloseTo(8000 - 36 * 16 * 6, 1);
  });

  it('쉘: 너무 두꺼우면 알리고 꽉 찬 그대로', () => {
    const r = buildSolid(M, docOf({ ...box, shell: 6 } as Entity))!;
    expect(r.volume).toBeCloseTo(8000, 3);
    expect(r.warnings.length).toBe(1);
  });

  it('쉘: 반구 회전체를 윗면 열린 그릇으로', () => {
    // 축(세로선 x=0)에 붙은 사분원을 360° 회전 = 반구 (축이 누워 있어 y 방향으로 볼록)
    const q: Entity = { id: 'q', type: 'polyline', closed: true, pts: [{ x: 0, y: 0 }, { x: 0, y: 30 }, { x: 30, y: 30 }], bulges: [0, 0, -Math.tan(Math.PI / 8)], revolve: 360, axis: { a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } };
    const full = buildSolid(M, docOf(q))!;
    const r = buildSolid(M, docOf({ ...q, shell: 3 } as Entity))!;
    expect(r.volume).toBeLessThan(full.volume * 0.5);
    expect(r.volume).toBeGreaterThan(0);
    expect(r.status).toBe('NoError');
  });

  it('로프트: 사각형 → 원 (높이 20)', () => {
    const sq: Entity = { id: 's', type: 'rect', a: { x: -10, y: -10 }, b: { x: 10, y: 10 }, loft: ['o'] };
    const ci: Entity = { id: 'o', type: 'circle', c: { x: 0, y: 0 }, r: 8, elevation: 20 };
    const r = buildSolid(M, docOf(sq, ci))!;
    expect(r.status).toBe('NoError');
    expect(isWatertight(r.mesh)).toBe(true);
    expect(r.box.min[2]).toBeCloseTo(0, 5);
    expect(r.box.max[2]).toBeCloseTo(20, 5);
    // 사각형(400)과 원(201) 사이 부피
    expect(r.volume).toBeGreaterThan(201 * 20);
    expect(r.volume).toBeLessThan(400 * 20);
  });

  it('로프트: 작은 사각형 → 큰 사각형 → 점 (높이가 마름모인 물체)', () => {
    const a: Entity = { id: 'a', type: 'rect', a: { x: -5, y: -5 }, b: { x: 5, y: 5 }, loft: ['b', 'c'] };
    const b: Entity = { id: 'b', type: 'rect', a: { x: -20, y: -20 }, b: { x: 20, y: 20 }, elevation: 15 };
    const c: Entity = { id: 'c', type: 'circle', c: { x: 0, y: 0 }, r: 0.0001, elevation: 40 };
    const r = buildSolid(M, docOf(a, b, c))!;
    expect(r.status).toBe('NoError');
    expect(r.box.max[2]).toBeCloseTo(40, 5);
    // 아래 사각뿔대 (h/3)(A1+A2+√(A1A2)) + 위 사각뿔 (1600×25/3)
    const lower = (15 / 3) * (100 + 1600 + 400), upper = (1600 * 25) / 3;
    expect(r.volume).toBeCloseTo(lower + upper, 0);
  });

  it('로프트: 같은 높이 단면은 알림', () => {
    const a: Entity = { id: 'a', type: 'rect', a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, loft: ['b'] };
    const b: Entity = { id: 'b', type: 'rect', a: { x: 0, y: 0 }, b: { x: 9, y: 9 } };
    expect(buildSolid(M, docOf(a, b))).toBeNull();
  });

  it('로프트 쉘: 윗면 열린 사각 → 원 깔때기', () => {
    const sq: Entity = { id: 's', type: 'rect', a: { x: -10, y: -10 }, b: { x: 10, y: 10 }, loft: ['o'], shell: 1, shellOpen: 'top' };
    const ci: Entity = { id: 'o', type: 'circle', c: { x: 0, y: 0 }, r: 15, elevation: 20 };
    const full = buildSolid(M, docOf({ ...sq, shell: undefined } as Entity, ci))!;
    const r = buildSolid(M, docOf(sq, ci))!;
    expect(r.status).toBe('NoError');
    expect(r.volume).toBeLessThan(full.volume * 0.4);
    expect(r.parts).toBe(1);
  });
});
