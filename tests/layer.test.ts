// 레이어, 색, 선 종류, 치수별 글자 크기 테스트
import { describe, expect, it } from 'vitest';
import { docBBox, entityPrims } from '../src/geom';
import { effStyle, isVisible, nearestAci, newDoc, paperColor, parseDoc, type CadDoc, type DimEnt, type Entity } from '../src/model';
import { toDXF, toSVG } from '../src/export';
import { explodeEntity, offsetEntity } from '../src/edit';

function docWith(...ents: Entity[]): CadDoc {
  const d = newDoc();
  d.layers.push({ name: '중심', color: '#ff0000', linetype: 'center', visible: true });
  d.layers.push({ name: '숨김', color: '#00ff00', linetype: 'continuous', visible: false });
  d.entities = ents;
  return d;
}

describe('레이어', () => {
  it('예전 파일은 0 레이어 하나로 열림', () => {
    const d = parseDoc(JSON.stringify({ format: 'mycad', version: 1, entities: [{ id: 'a', type: 'line', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } }] }));
    expect(d.layers.map((l) => l.name)).toEqual(['0']);
    expect(d.currentLayer).toBe('0');
    expect(d.ltScale).toBe(1);
    expect(effStyle(d, d.entities[0])).toMatchObject({ color: '#ffffff', linetype: 'continuous' });
  });

  it('레이어 색과 선 종류를 따르고, 도형 값이 있으면 그것을 씀', () => {
    const a: Entity = { id: 'a', type: 'line', a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, layer: '중심' };
    const b: Entity = { ...a, id: 'b', color: '#0000ff', linetype: 'hidden' };
    const d = docWith(a, b);
    expect(effStyle(d, a)).toMatchObject({ color: '#ff0000', linetype: 'center' });
    expect(effStyle(d, b)).toMatchObject({ color: '#0000ff', linetype: 'hidden' });
  });

  it('숨긴 레이어는 경계 상자와 SVG 에서 빠짐', () => {
    const a: Entity = { id: 'a', type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } };
    const h: Entity = { id: 'h', type: 'line', a: { x: 0, y: 0 }, b: { x: 500, y: 0 }, layer: '숨김' };
    const d = docWith(a, h);
    expect(isVisible(d, h)).toBe(false);
    expect(docBBox(d)!.maxX).toBe(10);
    expect(toSVG(d)).not.toContain('x2="510"');
  });

  it('SVG 에 색과 대시가 들어감 (흰색은 검정으로)', () => {
    const a: Entity = { id: 'a', type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, layer: '중심' };
    const t: Entity = { id: 't', type: 'text', p: { x: 0, y: 0 }, text: 'A', size: 3 };
    const svg = toSVG(docWith(a, t));
    expect(svg).toContain('stroke="#ff0000"');
    expect(svg).toContain('stroke-dasharray="12 3 2 3"');
    expect(svg).toContain('stroke="#000000"');
    expect(paperColor('#FFFFFF')).toBe('#000000');
  });

  it('DXF 에 레이어 표와 도형별 색/선 종류가 들어감', () => {
    const a: Entity = { id: 'a', type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, layer: '중심', color: '#ffff00', linetype: 'hidden' };
    const dxf = toDXF(docWith(a)).split('\r\n');
    expect(dxf).toContain('TABLES');
    expect(dxf).toContain('CENTER');
    const at = dxf.indexOf('LINE');
    const ent = dxf.slice(at, at + 8);
    expect(ent).toEqual(['LINE', '8', '\\U+C911\\U+C2EC', '62', '2', '6', 'HIDDEN', '10']);
    // 꺼진 레이어는 음수 색
    const li = dxf.indexOf('\\U+C228\\U+AE40');
    expect(dxf[li + 4]).toBe('-3');
  });

  it('가까운 AutoCAD 색 번호', () => {
    expect(nearestAci('#ff1010')).toBe(1);
    expect(nearestAci('#7f7f7f')).toBe(8);
  });

  it('간격띄우기와 분해 결과는 원본의 레이어와 색을 따름', () => {
    const l: Entity = { id: 'a', type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, layer: '중심', color: '#ff00ff' };
    const o = offsetEntity(l, 5, { x: 5, y: 5 })!;
    expect([o.layer, o.color]).toEqual(['중심', '#ff00ff']);
    const r: Entity = { id: 'r', type: 'rect', a: { x: 0, y: 0 }, b: { x: 10, y: 10 }, linetype: 'hidden' };
    expect(explodeEntity(r, newDoc().dimStyle)!.every((e) => e.linetype === 'hidden')).toBe(true);
  });
});

describe('치수별 글자 크기', () => {
  it('textSize 가 있으면 그 크기로 글자를 그림', () => {
    const st = newDoc().dimStyle;
    const d: DimEnt = { id: 'd', type: 'dim', kind: 'vertical', a: { x: 0, y: 0 }, b: { x: 0, y: 50 }, pos: { x: 10, y: 25 } };
    const size = (e: DimEnt) => entityPrims(e, st).find((p) => p.kind === 'text')!;
    expect(size(d)).toMatchObject({ size: st.textSize });
    expect(size({ ...d, textSize: 12 })).toMatchObject({ size: 12 });
  });
});
