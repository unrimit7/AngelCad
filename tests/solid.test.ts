// 3D 솔리드 합치기/빼기, 회전체, STL/3MF 파일 만들기를 확인하는 테스트
import { beforeAll, describe, expect, it } from 'vitest';
import type { ManifoldToplevel } from 'manifold-3d';
import { buildSolid, isWatertight, loadManifold } from '../src/solid';
import { crc32, to3MF, toSTL } from '../src/meshfile';
import { newDoc, type Entity } from '../src/model';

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

  it('회전체: 축 없으면 왼쪽 끝 세로선, 축에서 떨어진 사각형은 링', () => {
    const ring: Entity = { id: 'r', type: 'rect', a: { x: 5, y: 0 }, b: { x: 10, y: 4 }, revolve: 360, axis: { a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } };
    const v = buildSolid(M, docOf(ring))!.volume;
    expect(v).toBeGreaterThan(Math.PI * (100 - 25) * 4 * 0.99);
    expect(v).toBeLessThan(Math.PI * (100 - 25) * 4 * 1.001);
    const noAxis = buildSolid(M, docOf({ ...ring, axis: undefined }))!.volume;
    expect(noAxis).toBeGreaterThan(Math.PI * 25 * 4 * 0.99);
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
