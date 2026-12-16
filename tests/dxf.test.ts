// DXF 불러오기 테스트: 직접 만든 DXF 조각과, AngelCAD 가 내보낸 DXF 다시 읽기
import { describe, expect, it } from 'vitest';
import { aciToHex, decodeDXF, dxfString, parseDXF, sniffKind } from '../src/dxf';
import { binaryDXF } from './binary-dxf';
import { dxfBytes, toDXF } from '../src/export';
import { effStyle, newDoc, parseDoc, type ArcEnt, type CircleEnt, type Entity, type LineEnt, type PolylineEnt, type TextEnt } from '../src/model';
import { curvesOf, curvePoint } from '../src/curve';

/** [코드, 값, 코드, 값, ...] → DXF 글 */
const dxf = (...g: (string | number)[]) => g.join('\n') + '\n';
const sec = (name: string, ...g: (string | number)[]) => [0, 'SECTION', 2, name, ...g, 0, 'ENDSEC'];
const P = (x: number, y: number) => ({ x, y });
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('DXF 불러오기', () => {
  it('선, 원, 호, 레이어와 색', () => {
    const { doc } = parseDXF(dxf(
      ...sec('TABLES', 0, 'TABLE', 2, 'LAYER', 0, 'LAYER', 2, 'WALL', 70, 0, 62, 1, 6, 'CENTER', 0, 'LAYER', 2, 'OFF', 70, 0, 62, -3, 6, 'CONTINUOUS', 0, 'ENDTAB'),
      ...sec('ENTITIES',
        0, 'LINE', 8, 'WALL', 10, 0, 20, 0, 30, 0, 11, 10, 21, 5, 31, 0,
        0, 'CIRCLE', 8, '0', 62, 5, 10, 3, 20, 4, 40, 2,
        0, 'ARC', 8, 'OFF', 10, 0, 20, 0, 40, 10, 50, 0, 51, 90),
      0, 'EOF'));
    const [l, c, a] = doc.entities as [LineEnt, CircleEnt, ArcEnt];
    expect(l).toMatchObject({ type: 'line', a: P(0, 0), b: P(10, 5), layer: 'WALL' });
    expect(c).toMatchObject({ type: 'circle', c: P(3, 4), r: 2, color: '#0000ff' });
    expect(a.a1).toBeCloseTo(Math.PI / 2, 9);
    expect(doc.layers.find((x) => x.name === 'WALL')).toMatchObject({ color: '#ff0000', linetype: 'center', visible: true });
    expect(doc.layers.find((x) => x.name === 'OFF')).toMatchObject({ color: '#00ff00', visible: false });
  });

  it('선 종류: 파일의 대시 모양 × LTSCALE × 도형별 축척(48), BYBLOCK 은 삽입을 따름', () => {
    const { doc } = parseDXF(dxf(
      ...sec('HEADER', 9, '$LTSCALE', 40, 10),
      ...sec('TABLES',
        0, 'TABLE', 2, 'LTYPE',
        0, 'LTYPE', 2, 'HIDDEN', 73, 2, 40, 0.375, 49, 0.25, 49, -0.125,
        0, 'LTYPE', 2, 'DOT', 73, 2, 40, 0.25, 49, 0, 49, -0.25,
        0, 'ENDTAB',
        0, 'TABLE', 2, 'LAYER', 0, 'LAYER', 2, 'H', 70, 0, 62, 7, 6, 'HIDDEN', 0, 'ENDTAB'),
      ...sec('BLOCKS', 0, 'BLOCK', 2, 'B', 10, 0, 20, 0, 0, 'LINE', 8, '0', 6, 'BYBLOCK', 10, 0, 20, 0, 11, 1, 21, 0, 0, 'ENDBLK'),
      ...sec('ENTITIES',
        0, 'LINE', 8, '0', 6, 'HIDDEN', 48, 0.5, 10, 0, 20, 0, 11, 10, 21, 0,
        0, 'LINE', 8, 'H', 48, 2, 10, 0, 20, 0, 11, 10, 21, 0,
        0, 'LINE', 8, '0', 6, 'DOT', 10, 0, 20, 0, 11, 10, 21, 0,
        0, 'INSERT', 8, '0', 6, 'HIDDEN', 2, 'B', 10, 0, 20, 0),
      0, 'EOF'));
    const [a, b, c, d] = doc.entities;
    expect(doc.ltScale).toBe(1);
    expect(doc.layers.find((l) => l.name === 'H')?.dash).toEqual([2.5, 1.25]);
    expect(a).toMatchObject({ linetype: 'hidden', dash: [1.25, 0.625] });
    expect(b.dash).toEqual([5, 2.5]);
    expect(c.dash![0]).toBeCloseTo(0.075, 9);
    expect(c.dash![1]).toBeCloseTo(2.5, 9);
    expect(d).toMatchObject({ linetype: 'hidden', dash: [2.5, 1.25] });
  });

  it('불러온 점선 모양은 DXF 로 저장했다 다시 열어도 그대로', () => {
    const { doc } = parseDXF(dxf(
      ...sec('HEADER', 9, '$LTSCALE', 40, 10),
      ...sec('TABLES',
        0, 'TABLE', 2, 'LTYPE',
        0, 'LTYPE', 2, 'CENTER', 73, 4, 40, 2, 49, 1.25, 49, -0.25, 49, 0.25, 49, -0.25,
        0, 'LTYPE', 2, 'GAPFIRST', 73, 2, 40, 1, 49, -0.5, 49, 0.5,
        0, 'ENDTAB',
        0, 'TABLE', 2, 'LAYER', 0, 'LAYER', 2, 'C', 70, 0, 62, 7, 6, 'CENTER', 0, 'ENDTAB'),
      ...sec('ENTITIES',
        0, 'LINE', 8, 'C', 10, 0, 20, 0, 11, 10, 21, 0,
        0, 'LINE', 8, 'C', 48, 0.5, 10, 0, 20, 0, 11, 10, 21, 0,
        0, 'LINE', 8, '0', 6, 'GAPFIRST', 10, 0, 20, 0, 11, 10, 21, 0),
      0, 'EOF'));
    const back = parseDXF(toDXF(doc)).doc;
    expect(back.layers.find((l) => l.name === 'C')).toMatchObject({ linetype: 'center', dash: [12.5, 2.5, 2.5, 2.5] });
    back.entities.forEach((e, i) => expect(effStyle(back, e).dash).toEqual(effStyle(doc, doc.entities[i]).dash));
    expect(effStyle(back, back.entities[1]).dash).toEqual([6.25, 1.25, 1.25, 1.25]);
    expect(effStyle(back, back.entities[2]).dash).toEqual([0, 5, 5]);
    // .mycad 로 저장했다 열어도 그대로
    const saved = parseDoc(JSON.stringify(doc));
    saved.entities.forEach((e, i) => expect(effStyle(saved, e).dash).toEqual(effStyle(doc, doc.entities[i]).dash));
  });

  it('LWPOLYLINE 볼록값과 닫힘', () => {
    const { doc } = parseDXF(dxf(...sec('ENTITIES', 0, 'LWPOLYLINE', 8, '0', 90, 3, 70, 1, 10, 0, 20, 0, 42, 1, 10, 10, 20, 0, 10, 10, 20, 10), 0, 'EOF'));
    const pl = doc.entities[0] as PolylineEnt;
    expect(pl).toMatchObject({ type: 'polyline', closed: true, bulges: [1, 0, 0] });
    near(curvePoint(curvesOf(pl)[0], 0.5), P(5, -5));
  });

  it('블록 삽입: 위치, 배율, 회전, 0 레이어는 삽입 레이어를 따름', () => {
    const { doc } = parseDXF(dxf(
      ...sec('BLOCKS', 0, 'BLOCK', 2, 'B1', 10, 1, 20, 0, 0, 'LINE', 8, '0', 10, 1, 20, 0, 11, 2, 21, 0, 0, 'CIRCLE', 8, '0', 10, 1, 20, 0, 40, 1, 0, 'ENDBLK'),
      ...sec('ENTITIES', 0, 'INSERT', 8, 'P', 2, 'B1', 10, 100, 20, 50, 41, 2, 42, 2, 50, 90),
      0, 'EOF'));
    const [l, c] = doc.entities as [LineEnt, CircleEnt];
    near(l.a, P(100, 50));
    near(l.b, P(100, 52));
    expect(l.layer).toBe('P');
    expect(c.r).toBeCloseTo(2, 9);
  });

  it('글자: 한글 코드, 특수 기호, MTEXT 서식', () => {
    expect(dxfString('\\U+D55C\\U+AE00 %%c10')).toBe('한글 Ø10');
    expect(dxfString('{\\fArial|b0;굵게}\\P둘째 줄', true)).toBe('굵게 둘째 줄');
    const { doc } = parseDXF(dxf(...sec('ENTITIES', 0, 'TEXT', 8, '0', 10, 5, 20, 6, 40, 3.5, 1, 'ABC', 50, 90), 0, 'EOF'));
    const t = doc.entities[0] as TextEnt;
    expect(t).toMatchObject({ text: 'ABC', size: 3.5, p: P(5, 6) });
    expect(t.angle).toBeCloseTo(Math.PI / 2, 9);
  });

  it('글자 맞춤 정렬(72/73), 폭 비율(41), MTEXT 붙는 점과 문단 서식, DXF 로 다시 저장해도 유지', () => {
    expect(dxfString('\\pxqc;450W', true)).toBe('450W');
    const { doc } = parseDXF(dxf(...sec('ENTITIES',
      0, 'TEXT', 8, '0', 10, 0, 20, 0, 40, 2, 1, 'A', 41, 0.75, 72, 1, 11, 10, 21, 5, 73, 2,
      0, 'TEXT', 8, '0', 10, 0, 20, 0, 40, 2, 1, 'B', 72, 2, 11, 20, 21, 5,
      0, 'TEXT', 8, '0', 10, 0, 20, 0, 40, 2, 1, 'C', 72, 4, 11, 30, 21, 5,
      0, 'MTEXT', 8, '0', 10, 40, 20, 5, 40, 2, 71, 5, 1, 'D'), 0, 'EOF'));
    const [a, b, c, d] = doc.entities as TextEnt[];
    expect(a).toMatchObject({ p: P(10, 5), align: 'center', valign: 'middle', wf: 0.75 });
    expect(b).toMatchObject({ p: P(20, 5), align: 'right' });
    expect(b.valign).toBeUndefined();
    expect(c).toMatchObject({ p: P(30, 5), align: 'center', valign: 'middle' });
    expect(d).toMatchObject({ p: P(40, 5), align: 'center', valign: 'middle' });
    const back = parseDXF(toDXF(doc)).doc.entities as TextEnt[];
    back.forEach((e, i) => {
      const o = doc.entities[i] as TextEnt;
      near(e.p, o.p);
      expect([e.align, e.valign]).toEqual([o.align, o.valign]);
    });
    expect(back[0].wf).toBeCloseTo(0.75, 9);
    // 원래 도면이 잰 글자 폭(tw)으로 시작점(10)을 다시 계산: 원본 10 = (0, 0) → 저장 10 = (0, 4)(가운데 맞춤 세로 중간이라 위로 h/2 내려감)
    expect(a.tw).toBeCloseTo(20 / 1.5, 3);
    const out = toDXF(doc).split('\r\n');
    const ti = out.indexOf('A') ;
    const blk = out.slice(out.lastIndexOf('TEXT', ti), ti);
    expect(+blk[blk.indexOf('10') + 1]).toBeCloseTo(0, 3);
    expect(+blk[blk.indexOf('20') + 1]).toBeCloseTo(4, 3);
  });

  it('글자 모양(STYLE): 원래 글꼴로 다시 저장, 한글 이름은 영문으로', () => {
    const { doc } = parseDXF(dxf(
      ...sec('TABLES', 0, 'TABLE', 2, 'STYLE',
        0, 'STYLE', 2, 'HBRDS', 70, 0, 41, 0.8, 3, 'ROMANS.shx', 4, 'whgtxt.shx',
        0, 'STYLE', 2, '\\U+AD74\\U+B9BC', 70, 0, 3, '', 4, '', 1001, 'ACAD', 1000, 'Gulim', 1071, 33074,
        0, 'ENDTAB'),
      ...sec('ENTITIES',
        0, 'TEXT', 8, '0', 10, 0, 20, 0, 40, 2, 1, '~20M', 7, 'HBRDS',
        0, 'TEXT', 8, '0', 10, 0, 20, 0, 40, 2, 1, '\\U+D55C', 7, 'HBRDS',
        0, 'TEXT', 8, '0', 10, 0, 20, 0, 40, 2, 1, '\\U+D55C', 7, '\\U+AD74\\U+B9BC'),
      0, 'EOF'));
    expect(doc.textStyles).toEqual([{ name: 'HBRDS', font: 'ROMANS.shx', bigfont: 'whgtxt.shx' }, { name: '굴림', font: 'gulim.ttc' }]);
    expect((doc.entities[0] as TextEnt).style).toBe('HBRDS');
    const out = toDXF(doc);
    expect(out).toContain('ROMANS.shx');
    expect(out).toContain('STYLE_2\r\n70\r\n0\r\n40\r\n0\r\n41\r\n1\r\n50\r\n0\r\n71\r\n0\r\n42\r\n2.5\r\n3\r\ngulim.ttc');
    const sty = [...out.slice(out.indexOf('ENTITIES')).matchAll(/\r\n7\r\n([^\r]+)\r\n/g)].map((m) => m[1]);
    expect(sty).toEqual(['HBRDS', 'HBRDS', 'STYLE_2']);
    expect(parseDoc(JSON.stringify(doc)).textStyles).toEqual(doc.textStyles);
  });

  it('저장 파일은 한글을 CP949 바이트로 (캐디안이 원래 한글 글꼴로 그리게), 다시 열어도 같음', () => {
    const doc = newDoc();
    doc.entities.push({ id: 't', type: 'text', p: P(0, 0), text: '등 급 ±Ø 한', size: 2 });
    const bytes = dxfBytes(toDXF(doc));
    const i = bytes.indexOf(0xb5); // '등' = B5 EE
    expect([bytes[i], bytes[i + 1]]).toEqual([0xb5, 0xee]);
    expect(bytes.every((b, k) => b < 128 || k > 0)).toBe(true);
    const back = parseDXF(decodeDXF(bytes.buffer as ArrayBuffer)).doc.entities[0] as TextEnt;
    expect(back.text).toBe('등 급 ±Ø 한');
  });

  it('인치 단위는 mm 로 바꿈', () => {
    const { doc } = parseDXF(dxf(...sec('HEADER', 9, '$INSUNITS', 70, 1), ...sec('ENTITIES', 0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 0), 0, 'EOF'));
    expect((doc.entities[0] as LineEnt).b.x).toBeCloseTo(25.4, 9);
  });

  it('모르는 도형은 세어서 알려줌', () => {
    const { skipped } = parseDXF(dxf(...sec('ENTITIES', 0, 'HATCH', 8, '0', 0, 'HATCH', 8, '0'), 0, 'EOF'));
    expect(skipped).toEqual({ HATCH: 2 });
  });

  it('DXF 가 아니면 오류, 바이너리 DXF 와 DWG 는 따로 알림', () => {
    expect(() => parseDXF('hello')).toThrow(/hello/);
    expect(() => parseDXF('AC1032\0\0')).toThrow(/DWG\(AutoCAD 2018\)/);
  });

  it('빈 줄이 끼어 있거나 SECTION 이 없어도 읽음, UTF-16 도 읽음', () => {
    const t = '\n  0\nLINE\n  8\n0\n 10\n0\n 20\n0\n 11\n5\n 21\n0\n  0\nEOF\n';
    expect(parseDXF(t).doc.entities[0]).toMatchObject({ type: 'line', b: { x: 5, y: 0 } });
    const u16 = new Uint8Array([0xff, 0xfe, ...[...'0\nEOF'].flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(decodeDXF(u16.buffer)).toBe('0\nEOF');
  });

  it('AngelCAD 가 내보낸 DXF 를 다시 읽음 (호, 둥근 연속선, 레이어)', () => {
    const src = newDoc();
    src.layers.push({ name: '중심선', color: '#ff0000', linetype: 'center', visible: true });
    const ents: Entity[] = [
      { id: '1', type: 'line', a: P(0, 0), b: P(50, 0), layer: '중심선' },
      { id: '2', type: 'arc', c: P(0, 0), r: 5, a0: 0, a1: Math.PI },
      { id: '3', type: 'polyline', pts: [P(0, 0), P(10, 0), P(10, 10)], closed: false, bulges: [0.5, 0, 0] },
      { id: '4', type: 'rect', a: P(0, 0), b: P(20, 10) },
      { id: '5', type: 'text', p: P(1, 2), text: '한글', size: 5 },
    ];
    src.entities = ents;
    const { doc, skipped } = parseDXF(toDXF(src));
    expect(skipped).toEqual({});
    expect(doc.entities.map((e) => e.type)).toEqual(['line', 'arc', 'polyline', 'polyline', 'text']);
    expect(doc.entities[0].layer).toBe('중심선');
    expect(doc.layers.find((l) => l.name === '중심선')?.linetype).toBe('center');
    expect((doc.entities[2] as PolylineEnt).bulges).toEqual([0.5, 0, 0]);
    expect((doc.entities[4] as TextEnt).text).toBe('한글');
  });

  it('UTF-8 이 아니면 CP949 로 읽음', () => {
    const cp949 = new Uint8Array([0xc7, 0xd1]); // '한'
    expect(decodeDXF(cp949.buffer)).toBe('한');
    expect(decodeDXF(new TextEncoder().encode('한').buffer as ArrayBuffer)).toBe('한');
  });

  it('색 번호 근사', () => {
    expect(aciToHex(1)).toBe('#ff0000');
    expect(aciToHex(10)).toBe('#ff0000');
    expect(aciToHex(255)).toBe('#ffffff');
  });
});

describe('샘플 DXF (samples/sample-flange.dxf)', () => {
  it('CP949 한글, 블록, 치수 블록, 레이어를 모두 읽음', async () => {
    // @types/node 가 없어 타입 검사 없이 불러옴
    const fsName: string = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL) => Uint8Array };
    const buf = readFileSync(new URL('../samples/sample-flange.dxf', import.meta.url));
    const { doc, skipped } = parseDXF(decodeDXF(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer));
    expect(skipped).toEqual({});
    expect(doc.layers.map((l) => l.name)).toEqual(['0', 'OUTLINE', 'CENTER', 'HIDDEN', 'DIM', 'TEXT']);
    const texts = doc.entities.filter((e): e is TextEnt => e.type === 'text').map((t) => t.text);
    expect(texts).toContain('샘플 플랜지 (AngelCAD DXF 시험용)');
    expect(texts).toContain('Ø40');
    expect(doc.entities.filter((e) => e.type === 'circle' && e.r === 5)).toHaveLength(4);
  });
});

describe('바이너리 DXF', () => {
  it('2바이트 코드(R13 이후)와 1바이트 코드(R12) 모두 읽음', () => {
    const g: [number, string | number][] = [[0, 'SECTION'], [2, 'ENTITIES'], [0, 'LINE'], [8, '도면'], [62, 1], [10, 1.5], [20, 2], [11, 10], [21, 2], [0, 'ENDSEC'], [0, 'EOF']];
    for (const wide of [true, false]) {
      const { doc } = parseDXF(decodeDXF(binaryDXF(g, wide)));
      expect(doc.entities[0]).toMatchObject({ type: 'line', layer: '도면', color: '#ff0000', a: { x: 1.5, y: 2 }, b: { x: 10, y: 2 } });
    }
  });
});

describe('sniffKind (휴대폰에서 이름이 바뀐 파일)', () => {
  it('이름보다 내용으로 판단', () => {
    expect(sniffKind('  0\r\nSECTION\r\n  2\r\nHEADER', '도면.dxf.txt')).toBe('DXF');
    expect(sniffKind('999\nmade by\n  0\nSECTION', 'download')).toBe('DXF');
    expect(sniffKind('\xef\xbb\xbf0\nSECTION', 'a.bin')).toBe('DXF');
    expect(sniffKind('\xff\xfe0\0\n\0S\0E\0C\0T\0I\0O\0N\0', 'a')).toBe('DXF');
    expect(sniffKind('AC1032\0\0', '도면')).toBe('DWG');
    expect(sniffKind('{"format":"mycad"', '도면.dxf')).toBe('doc');
    expect(sniffKind('xx', '도면.DWG')).toBe('DWG');
    expect(sniffKind('xx', '도면.mycad')).toBe('doc');
  });
});