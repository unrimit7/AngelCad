import { baselineShift, effStyle, textEm, textWidth, isVisible, layerOf, LINETYPES, nearestAci, paperColor, type CadDoc, type Entity, type Linetype } from './model';
import { docBBox, entityPrims, primsBBox, type Prim } from './geom';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** SVG 내보내기 (1 단위 = 1 mm) */
/** paper 가 있으면 그 범위(도면 좌표)만 종이 크기(도면 ÷ scale mm)로: 도면 시트 인쇄용 */
export function toSVG(doc: CadDoc, paper?: { box: { minX: number; minY: number; maxX: number; maxY: number }; scale: number }): string {
  const bb = paper?.box ?? docBBox(doc) ?? { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  const m = paper ? 0 : 10;
  const k = paper?.scale ?? 1;
  const w = bb.maxX - bb.minX + m * 2;
  const h = bb.maxY - bb.minY + m * 2;
  // y 반전: svgY = maxY + m - y
  const X = (x: number) => n(x - bb.minX + m);
  const Y = (y: number) => n(bb.maxY + m - y);
  const parts: string[] = [];
  for (const e of doc.entities) {
    if (!isVisible(doc, e)) continue;
    const prims = entityPrims(e, doc.dimStyle);
    if (paper) {
      // 종이 밖으로 나가는 도형(시트 바깥의 스케치 등)은 넣지 않음
      const eb = primsBBox(prims), t = 1e-6 * k;
      if (!eb || eb.minX < bb.minX - t || eb.minY < bb.minY - t || eb.maxX > bb.maxX + t || eb.maxY > bb.maxY + t) continue;
    }
    const st = effStyle(doc, e);
    const col = paperColor(st.color);
    const dash = st.dash.map((v) => n(v)).join(' ');
    parts.push(`<g stroke="${col}" color="${col}"${dash ? ` stroke-dasharray="${dash}"` : ''}>`);
    for (const p of prims) parts.push(primSVG(p, X, Y));
    parts.push('</g>');
  }
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w / k)}mm" height="${n(h / k)}mm" viewBox="0 0 ${n(w)} ${n(h)}">`,
    `<rect width="100%" height="100%" fill="white"/>`,
    `<g fill="none" stroke="black" stroke-width="${n(0.35 * k)}" stroke-linecap="round" stroke-linejoin="round" font-family="sans-serif">`,
    ...parts,
    `</g>`,
    `</svg>`,
  ].join('\n');
}

function primSVG(p: Prim, X: (v: number) => string, Y: (v: number) => string): string {
  switch (p.kind) {
    case 'seg':
      return `<line x1="${X(p.a.x)}" y1="${Y(p.a.y)}" x2="${X(p.b.x)}" y2="${Y(p.b.y)}"/>`;
    case 'circle':
      return `<circle cx="${X(p.c.x)}" cy="${Y(p.c.y)}" r="${n(p.r)}"/>`;
    case 'poly': {
      const pts = p.pts.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ');
      const tag = p.closed ? 'polygon' : 'polyline';
      return `<${tag} points="${pts}" fill="${p.fill ? 'currentColor' : 'none'}"/>`;
    }
    case 'text': {
      const deg = n((-p.angle * 180) / Math.PI);
      const anchor = p.align === 'center' ? 'middle' : p.align === 'right' ? 'end' : 'start';
      const wf = p.wf && p.wf !== 1 ? ` scale(${n(p.wf)} 1)` : '';
      return `<text x="0" y="${n(-baselineShift(p.valign, p.size))}" font-size="${n(textEm(p.text, p.size))}" text-anchor="${anchor}" fill="currentColor" stroke="none" transform="translate(${X(p.p.x)} ${Y(p.p.y)}) rotate(${deg})${wf}">${esc(p.text)}</text>`;
    }
  }
}

/** DXF 문자열에서 한글 등 비 ASCII 문자를 \U+XXXX 로 변환 */
function dxfText(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    out += c < 128 ? ch : `\\U+${c.toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return out;
}

const TEXT_STYLE = 'ANGELCAD';

let cp949: Map<number, number> | null = null;
/** 유니코드 → CP949 두 바이트 표 (브라우저의 euc-kr 디코더를 거꾸로 써서 만듦) */
function cp949Table(): Map<number, number> {
  if (cp949) return cp949;
  cp949 = new Map();
  const dec = new TextDecoder('euc-kr');
  for (let a = 0x81; a <= 0xfe; a++) {
    for (let b = 0x41; b <= 0xfe; b++) {
      const ch = dec.decode(new Uint8Array([a, b]));
      if (ch.length === 1 && ch !== '\ufffd' && !cp949.has(ch.charCodeAt(0))) cp949.set(ch.charCodeAt(0), (a << 8) | b);
    }
  }
  return cp949;
}

/** DXF 글을 파일 바이트로: \U+XXXX 중 CP949 에 있는 글자는 CP949 두 바이트로 ($DWGCODEPAGE ANSI_949).
 *  캐디안/오토캐드가 원래 도면처럼 shx 한글 글꼴(bigfont)로 그림. 없는 글자는 \U+ 그대로 */
export function dxfBytes(text: string): Uint8Array<ArrayBuffer> {
  const t = cp949Table();
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const m = text.charCodeAt(i) === 92 && /^\\U\+([0-9A-F]{4})/.exec(text.slice(i, i + 7));
    const code = m ? t.get(parseInt(m[1], 16)) : undefined;
    if (code !== undefined) {
      out.push(code >> 8, code & 0xff);
      i += 6;
    } else out.push(text.charCodeAt(i) & 0x7f);
  }
  return new Uint8Array(out);
}

const isAnno = (e: Entity) => e.type === 'dim' || e.type === 'rdim' || e.type === 'text' || e.type === 'gtol';

/** DXF (R12 ASCII) 내보내기. 치수는 선/글자로 분해해서 저장 */
export function toDXF(doc: CadDoc): string {
  const L: (string | number)[] = [];
  const g = (code: number, v: string | number) => L.push(code, typeof v === 'number' ? n(v) : v);
  g(0, 'SECTION');
  g(2, 'HEADER');
  g(9, '$ACADVER');
  g(1, 'AC1009');
  g(9, '$DWGCODEPAGE');
  g(3, 'ANSI_949');
  g(9, '$INSUNITS');
  g(70, 4);
  g(9, '$LTSCALE');
  g(40, doc.ltScale);
  g(0, 'ENDSEC');
  // 불러온 도면의 점선 모양(dash)은 모양마다 선 종류를 하나씩 만들어 그대로 저장 (예: HIDDEN_1)
  const custom = new Map<string, { name: string; dash: number[] }>();
  const ltName = (lt: Linetype, dash?: number[]) => {
    if (!dash?.length) return LINETYPES[lt].dxf;
    const key = lt + ':' + dash.join(',');
    let c = custom.get(key);
    if (!c) {
      const k = [...custom.values()].filter((x) => x.name.startsWith(LINETYPES[lt].dxf + '_')).length + 1;
      custom.set(key, (c = { name: `${LINETYPES[lt].dxf}_${k}`, dash }));
    }
    return c.name;
  };
  const layerLt = new Map(doc.layers.map((l) => [l.name, ltName(l.linetype, l.dash)]));
  const entLt = new Map<string, string>();
  const allEnts = (ents: Entity[]): Entity[] => ents.flatMap((e) => (e.type === 'insert' ? [e, ...allEnts(e.ents)] : [e]));
  for (const e of allEnts(doc.entities)) {
    if (isAnno(e) || (!e.linetype && !e.dash)) continue;
    entLt.set(e.id, ltName(e.linetype ?? layerOf(doc, e).linetype, e.dash));
  }
  // 선 종류와 레이어 표
  g(0, 'SECTION');
  g(2, 'TABLES');
  g(0, 'TABLE');
  g(2, 'LTYPE');
  const ltypes = [...Object.values(LINETYPES).map((lt) => ({ name: lt.dxf, dash: lt.dash })), ...custom.values()];
  g(70, ltypes.length);
  for (const lt of ltypes) {
    // 빈칸부터 시작하는 모양은 앞의 길이 0 선을 빼고 음수(빈칸)로 시작
    const d = lt.dash[0] === 0 && lt.dash.length > 1 ? lt.dash.slice(1).map((v, i) => (i % 2 ? v : -v)) : lt.dash.map((v, i) => (i % 2 ? -v : v));
    g(0, 'LTYPE');
    g(2, lt.name);
    g(70, 0);
    g(3, lt.name);
    g(72, 65);
    g(73, d.length);
    g(40, d.reduce((a, b) => a + Math.abs(b), 0));
    d.forEach((v) => g(49, v));
  }
  g(0, 'ENDTAB');
  // 글자 모양: 기본은 한글이 ? 로 나오지 않게 트루타입 글꼴(맑은 고딕).
  // 불러온 도면의 글자 모양은 원래 글꼴(shx 등) 그대로 써서 CAD 에서 같은 폭으로 보이게. 이름에 한글이 있으면 영문 이름으로 바꿈
  const styles = [{ name: TEXT_STYLE, font: 'malgun.ttf', bigfont: '' }];
  const styleName = new Map<string, string>();
  (doc.textStyles ?? []).forEach((st, i) => {
    const name = /^[A-Za-z0-9_$-]+$/.test(st.name) && st.name.toUpperCase() !== TEXT_STYLE ? st.name : `STYLE_${i + 1}`;
    styleName.set(st.name, name);
    styles.push({ name, font: st.font, bigfont: st.bigfont ?? '' });
  });
  g(0, 'TABLE');
  g(2, 'STYLE');
  g(70, styles.length);
  for (const st of styles) {
    g(0, 'STYLE');
    g(2, st.name);
    g(70, 0);
    g(40, 0);
    g(41, 1);
    g(50, 0);
    g(71, 0);
    g(42, 2.5);
    g(3, st.font);
    g(4, st.bigfont);
  }
  g(0, 'ENDTAB');
  g(0, 'TABLE');
  g(2, 'LAYER');
  g(70, doc.layers.length);
  for (const l of doc.layers) {
    g(0, 'LAYER');
    g(2, dxfText(l.name));
    g(70, 0);
    g(62, nearestAci(l.color) * (l.visible ? 1 : -1)); // 음수: 꺼진 레이어
    g(6, layerLt.get(l.name)!);
  }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  const writeEnt = (e: Entity) => {
    const lay = dxfText(layerOf(doc, e).name);
    /** 도형 시작: 종류, 레이어, (레이어와 다르면) 색과 선 종류 */
    const start = (type: string) => {
      g(0, type);
      g(8, lay);
      if (e.color) g(62, nearestAci(e.color));
      const lt = entLt.get(e.id);
      if (lt) g(6, lt);
    };
    // 호와 볼록값이 있는 연속선은 DXF 의 ARC / 볼록값(42) 으로 그대로 저장
    if (e.type === 'arc') {
      start('ARC');
      g(10, e.c.x);
      g(20, e.c.y);
      g(30, 0);
      g(40, e.r);
      g(50, (e.a0 * 180) / Math.PI);
      g(51, (e.a1 * 180) / Math.PI);
      return;
    }
    if (e.type === 'insert') {
      // 블록 참조: 뒤집힘은 x 배율을 음수로
      const k = e.scale ?? 1;
      start('INSERT');
      g(2, blockName.get(e.name)!);
      g(10, e.p.x);
      g(20, e.p.y);
      g(30, 0);
      g(41, e.flip ? -k : k);
      g(42, k);
      g(43, k);
      g(50, ((e.angle ?? 0) * 180) / Math.PI);
      return;
    }
    if (e.type === 'polyline' && e.bulges?.some((b) => b !== 0)) {
      start('POLYLINE');
      g(66, 1);
      g(10, 0);
      g(20, 0);
      g(30, 0);
      g(70, e.closed ? 1 : 0);
      e.pts.forEach((q, i) => {
        g(0, 'VERTEX');
        g(8, lay);
        g(10, q.x);
        g(20, q.y);
        g(30, 0);
        if (e.bulges![i]) g(42, e.bulges![i]);
      });
      g(0, 'SEQEND');
      g(8, lay);
      return;
    }
    for (const p of entityPrims(e, doc.dimStyle)) {
      if (p.kind === 'seg') {
        start('LINE');
        g(10, p.a.x);
        g(20, p.a.y);
        g(30, 0);
        g(11, p.b.x);
        g(21, p.b.y);
        g(31, 0);
      } else if (p.kind === 'circle') {
        start('CIRCLE');
        g(10, p.c.x);
        g(20, p.c.y);
        g(30, 0);
        g(40, p.r);
      } else if (p.kind === 'poly') {
        if (p.fill && p.pts.length === 3) {
          start('SOLID');
          const pts = [p.pts[0], p.pts[1], p.pts[2], p.pts[2]];
          pts.forEach((q, i) => {
            g(10 + i, q.x);
            g(20 + i, q.y);
            g(30 + i, 0);
          });
          continue;
        }
        start('POLYLINE');
        g(66, 1);
        g(10, 0);
        g(20, 0);
        g(30, 0);
        g(70, p.closed ? 1 : 0);
        for (const q of p.pts) {
          g(0, 'VERTEX');
          g(8, lay);
          g(10, q.x);
          g(20, q.y);
          g(30, 0);
        }
        g(0, 'SEQEND');
        g(8, lay);
      } else {
        start('TEXT');
        // 10 은 글자 왼쪽 바닥 (어림). 맞춤 정렬을 읽는 프로그램은 11 과 72/73 으로 정확히 다시 맞춤
        // 불러온 글자는 원래 도면에서 잰 폭으로 (캐디안은 이 시작점 그대로 그림)
        const w = p.tw ? p.tw * p.size * (p.wf ?? 1) : textWidth(p.text, p.size, p.wf);
        const lx = p.align === 'center' ? -w / 2 : p.align === 'right' ? -w : 0, ly = baselineShift(p.valign, p.size);
        const ca = Math.cos(p.angle), sa = Math.sin(p.angle);
        g(10, p.p.x + lx * ca - ly * sa);
        g(20, p.p.y + lx * sa + ly * ca);
        g(30, 0);
        g(40, p.size);
        g(1, dxfText(p.text));
        g(50, (p.angle * 180) / Math.PI);
        if (p.wf && p.wf !== 1) g(41, p.wf);
        g(7, (p.style && styleName.get(p.style)) || TEXT_STYLE);
        const h72 = p.align === 'center' ? 1 : p.align === 'right' ? 2 : 0;
        const v73 = ({ base: 0, bottom: 1, middle: 2, top: 3 } as const)[p.valign ?? 'base'];
        if (h72) g(72, h72);
        if (h72 || v73) {
          g(11, p.p.x);
          g(21, p.p.y);
          g(31, 0);
        }
        if (v73) g(73, v73);
      }
    }
  };
  // 블록 정의 (같은 이름은 처음 것, 블록 안의 블록도)
  const defs = new Map<string, Entity[]>();
  const collect = (ents: Entity[]) => {
    for (const e of ents) {
      if (e.type !== 'insert' || defs.has(e.name)) continue;
      defs.set(e.name, e.ents);
      collect(e.ents);
    }
  };
  collect(doc.entities);
  const blockName = new Map([...defs.keys()].map((k, i) => [k, /^[A-Za-z0-9_$-]+$/.test(k) ? k : `BLOCK_${i + 1}`]));
  g(0, 'SECTION');
  g(2, 'BLOCKS');
  for (const [name, ents] of defs) {
    g(0, 'BLOCK');
    g(8, '0');
    g(2, blockName.get(name)!);
    g(70, 0);
    g(10, 0);
    g(20, 0);
    g(30, 0);
    g(3, blockName.get(name)!);
    ents.forEach(writeEnt);
    g(0, 'ENDBLK');
    g(8, '0');
  }
  g(0, 'ENDSEC');
  g(0, 'SECTION');
  g(2, 'ENTITIES');
  doc.entities.forEach(writeEnt);
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return L.join('\r\n') + '\r\n';
}
