// 3D 화면에 넣을 도형 고르기 테스트 (투상도·시트·주석은 빼기)
import { describe, expect, it } from 'vitest';
import { isFlat3D, type Entity } from '../src/model';

describe('isFlat3D', () => {
  const line: Entity = { id: 'a', type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } };
  it('일반 2D 선은 바닥 선으로 넣음', () => expect(isFlat3D(line)).toBe(true));
  it('투상도 조각은 뺌', () => expect(isFlat3D({ ...line, view: 'top' })).toBe(false));
  it('도면 시트 조각은 뺌', () => expect(isFlat3D({ ...line, sheet: true })).toBe(false));
  it('부품표·풍선·글자는 뺌', () => {
    expect(isFlat3D({ id: 'b', type: 'gtol', kind: 'bom', p: { x: 0, y: 0 } })).toBe(false);
    expect(isFlat3D({ id: 'c', type: 'text', p: { x: 0, y: 0 }, text: 'A', size: 3 })).toBe(false);
  });
  it('돌출 솔리드는 바닥 선이 아님', () =>
    expect(isFlat3D({ id: 'd', type: 'rect', a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, height: 3 } as Entity)).toBe(false));
});
