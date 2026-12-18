// DXF 불러오기: 선, 원, 호, 연속선, 글자, 타원·스플라인(근사), 블록 삽입을 AngelCAD 도면으로 변환
import { DEFAULT_COLOR, newDoc, newId, PALETTE, type CadDoc, type Entity, type Layer, type Linetype, type Pt, type TextAlign, type TextEnt, type TextStyle, type TextVAlign } from './model';
import { normAng } from './curve';
import type { BlockDef } from './blocks';

type Rec = { type: string; g: [number, string][] };

/** 불러올 수 있는 도형 종류 */
const KNOWN = new Set(['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'TEXT', 'MTEXT', 'ELLIPSE', 'SPLINE', 'INSERT', 'SOLID', 'TRACE', 'DIMENSION']);

/** 그룹 코드/값 쌍을 0 코드 단위 레코드로 */
function records(text: string): Rec[] {
  const lines = text.split(/\r\n|\r|\n/);
  const out: Rec[] = [];
  let cur: Rec | null = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const c = lines[i].trim();
    // 코드 줄이 아니면(빈 줄이 끼어 있는 등) 한 줄만 건너뛰어 짝을 다시 맞춤
    if (!/^-?\d+$/.test(c)) {
      i -= 1;
      continue;
    }
    const code = parseInt(c, 10);
    // 글자 내용(1, 3)은 앞뒤 빈칸도 위치의 일부라 그대로 둠
    const v = code === 1 || code === 3 ? lines[i + 1] : lines[i + 1].replace(/^\s+|\s+$/g, '');
    if (code === 0) {
      cur = { type: v, g: [] };
      out.push(cur);
    } else cur?.g.push([code, v]);
  }
  return out;
}

const get = (r: Rec, code: number): string | undefined => r.g.find((x) => x[0] === code)?.[1];
const num = (r: Rec, code: number, def = 0): number => {
  const v = get(r, code);
  const n = v === undefined ? NaN : parseFloat(v);
  return isNaN(n) ? def : n;
};
const all = (r: Rec, code: number) => r.g.filter((x) => x[0] === code).map((x) => parseFloat(x[1]));

/** AutoCAD 색 번호 → #rrggbb (1~9 는 기본 색, 나머지는 색상환 근사) */
export function aciToHex(aci: number): string {
  const p = PALETTE.find((x) => x.aci === aci);
  if (p) return p.hex;
  const h2 = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  if (aci >= 250) {
    const g = [51, 91, 132, 173, 214, 255][aci - 250];
    return `#${h2(g)}${h2(g)}${h2(g)}`;
  }
  if (aci < 10 || aci > 249) return DEFAULT_COLOR;
  const hue = Math.floor((aci - 10) / 10) * 15;
  const k = (aci - 10) % 10;
  const v = [1, 1, 0.8, 0.8, 0.6, 0.6, 0.5, 0.5, 0.3, 0.3][k];
  const s = k % 2 ? 0.5 : 1;
  const f = (n: number) => {
    const kk = (n + hue / 60) % 6;
    return v * (1 - s * Math.max(0, Math.min(kk, 4 - kk, 1)));
  };
  return `#${h2(f(5) * 255)}${h2(f(3) * 255)}${h2(f(1) * 255)}`;
}

function linetypeOf(name: string | undefined): Linetype | undefined {
  if (!name) return undefined;
  const n = name.toUpperCase();
  if (n === 'BYLAYER' || n === 'BYBLOCK') return undefined;
  if (n.startsWith('CENTER') || n.startsWith('DASHDOT') || n.startsWith('PHANTOM')) return 'center';
  if (n.startsWith('HIDDEN') || n.startsWith('DASHED') || n.startsWith('DOT')) return 'hidden';
  return 'continuous';
}

/** DXF 글자 코드 풀기: \U+XXXX, %%c 등, MTEXT 서식 */
export function dxfString(s: string, mtext = false): string {
  let t = s.replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  t = t.replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%%/g, '%').replace(/%%[uUoO]/g, '');
  if (mtext) {
    t = t
      .replace(/\\p[^;]*;/g, '') // 문단 서식 (\pxqc; 가운데 맞춤 등)
      .replace(/\\P/g, ' ')
      .replace(/\\[fFHhWwQqTtAaCc][^;]*;/g, '')
      .replace(/\\S([^;]*)[#^/]([^;]*);/g, '$1/$2')
      .replace(/\\[LlOoKk]/g, '')
      .replace(/\\~/g, ' ')
      .replace(/\\([\\{}])/g, '$1')
      .replace(/[{}]/g, '');
  }
  return t;
}

/** 블록 삽입 등의 좌표 변환 */
interface Xf {
  p: (q: Pt) => Pt;
  /** 길이 배율 (원 반지름, 글자 크기) */
  s: number;
  /** 회전각 (라디안) */
  rot: number;
  /** 뒤집힘 (배율 x·y 부호가 다름) */
  flip: boolean;
}
const ID: Xf = { p: (q) => q, s: 1, rot: 0, flip: false };

function compose(outer: Xf, base: Pt, ins: Pt, sx: number, sy: number, rotDeg: number): Xf {
  const r = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  const p = (q: Pt) => {
    const x = (q.x - base.x) * sx, y = (q.y - base.y) * sy;
    return outer.p({ x: ins.x + x * cos - y * sin, y: ins.y + x * sin + y * cos });
  };
  const flip = sx * sy < 0;
  return { p, s: outer.s * Math.sqrt(Math.abs(sx * sy)), rot: outer.rot + (outer.flip ? -r : r), flip: outer.flip !== flip };
}

export interface DxfResult {
  doc: CadDoc;
  /** 불러오지 못한 도형 종류와 개수 */
  skipped: Record<string, number>;
  /** 이름 있는 블록 정의 (블록 좌표, 기준점 0,0). 블록 모음으로 가져오기용 */
  blocks: BlockDef[];
}

export function parseDXF(text: string): DxfResult {
  const recs = records(text);
  const doc = newDoc();
  const skipped: Record<string, number> = {};
  // 구역 나누기
  const sections = new Map<string, Rec[]>();
  for (let i = 0; i < recs.length; i++) {
    if (recs[i].type !== 'SECTION') continue;
    const name = get(recs[i], 2) ?? '';
    // HEADER 의 변수들은 SECTION 레코드 안에 이어서 들어 있음
    const body: Rec[] = name === 'HEADER' ? [recs[i]] : [];
    for (i++; i < recs.length && recs[i].type !== 'ENDSEC'; i++) body.push(recs[i]);
    sections.set(name, body);
  }
  if (!sections.size) {
    // SECTION 없이 도형만 있는 간단한 DXF
    if (recs.some((r) => KNOWN.has(r.type))) sections.set('ENTITIES', recs);
    else {
      const head = text.slice(0, 40).replace(/\s+/g, ' ').trim();
      const dwg = /^AC10(\d\d)/.exec(text);
      if (dwg) {
        const ver = ({ '12': 'R13', '14': 'R14', '15': '2000', '18': '2004', '21': '2007', '24': '2010', '27': '2013', '32': '2018' } as Record<string, string>)[dwg[1]];
        throw new Error(`확장자는 DXF 지만 실제로는 DWG${ver ? `(AutoCAD ${ver})` : ''} 파일이에요. CAD 에서 '다른 이름으로 저장' → 파일 형식 'ASCII DXF' 로 저장해서 열어 주세요`);
      }
      throw new Error(`DXF 파일 형식이 아니에요 (파일 시작: "${head}")`);
    }
  }

  // 단위 → mm
  const header = sections.get('HEADER') ?? [];
  let unit = 1;
  const hdr = header.flatMap((r) => r.g);
  const ui = hdr.findIndex(([c, v]) => c === 9 && v === '$INSUNITS');
  if (ui >= 0) unit = ({ 1: 25.4, 2: 304.8, 5: 10, 6: 1000, 8: 0.0000254, 9: 0.0254, 10: 914.4 } as Record<number, number>)[parseInt(hdr[ui + 1]?.[1] ?? '4', 10)] ?? 1;
  // 선 종류 축척은 대시 모양에 미리 곱해 두고 도면 축척은 1 로 (AngelCAD 기본 선 종류가 mm 기준이라)
  let ltFile = 1;
  const lti = hdr.findIndex(([c, v]) => c === 9 && v === '$LTSCALE');
  if (lti >= 0) {
    const v = parseFloat(hdr[lti + 1]?.[1] ?? '1');
    if (v > 0) ltFile = v;
  }

  // 선 종류 표: 이름 → 대시 모양 (mm, 선/빈칸 번갈아)
  const patterns = new Map<string, number[]>();
  for (const r of sections.get('TABLES') ?? []) {
    if (r.type !== 'LTYPE') continue;
    const vals = all(r, 49).filter((v) => !isNaN(v));
    if (!vals.length) continue;
    const total = vals.reduce((a, b) => a + Math.abs(b), 0);
    if (total <= 0) continue;
    // 0 은 점: 아주 짧은 선으로. 빈칸부터 시작하면 길이 0 인 선을 앞에 둠
    const seq = vals.map((v) => (v === 0 ? total * 0.03 : Math.abs(v)) * ltFile * unit);
    patterns.set((get(r, 2) ?? '').toUpperCase(), vals[0] < 0 ? [0, ...seq] : seq);
  }
  const linetypeOfP = (name: string | undefined): Linetype | undefined => {
    const lt = linetypeOf(name);
    // 이름을 모르는 선 종류라도 대시 모양이 있으면 점선 계열로
    return lt === 'continuous' && patterns.get((name ?? '').toUpperCase())?.length ? 'hidden' : lt;
  };

  // 글자 모양: 글꼴 파일이 비어 있으면 확장 데이터(1000)의 트루타입 글꼴 이름으로
  const TTF: Record<string, string> = { GULIM: 'gulim.ttc', DOTUM: 'gulim.ttc', BATANG: 'batang.ttc', GUNGSUH: 'batang.ttc', 'MALGUN GOTHIC': 'malgun.ttf', ARIAL: 'arial.ttf' };
  for (const r of sections.get('TABLES') ?? []) {
    if (r.type !== 'STYLE') continue;
    const name = dxfString(get(r, 2) ?? '');
    if (!name || num(r, 70) & 1) continue; // 1: 모양 파일(글자 아님)
    let font = (get(r, 3) ?? '').trim();
    if (!font) {
      const fam = r.g.find(([c]) => c === 1000)?.[1]?.trim().toUpperCase();
      font = (fam && TTF[fam]) || 'malgun.ttf';
    }
    const st: TextStyle = { name, font };
    const big = (get(r, 4) ?? '').trim();
    if (big) st.bigfont = big;
    (doc.textStyles ??= []).push(st);
  }

  // 레이어
  for (const r of sections.get('TABLES') ?? []) {
    if (r.type !== 'LAYER') continue;
    const name = dxfString(get(r, 2) ?? '0');
    const c = num(r, 62, 7);
    const layer: Layer = { name, color: aciToHex(Math.abs(c) || 7), linetype: linetypeOfP(get(r, 6)) ?? 'continuous', visible: c >= 0 && !(num(r, 70) & 1) };
    const pat = patterns.get((get(r, 6) ?? '').toUpperCase());
    if (pat) layer.dash = pat;
    const tc = get(r, 420);
    if (tc) layer.color = '#' + (parseInt(tc, 10) & 0xffffff).toString(16).padStart(6, '0');
    const i = doc.layers.findIndex((l) => l.name === name);
    if (i >= 0) doc.layers[i] = layer;
    else doc.layers.push(layer);
  }
  const ensureLayer = (name: string) => {
    if (!doc.layers.some((l) => l.name === name)) doc.layers.push({ name, color: DEFAULT_COLOR, linetype: 'continuous', visible: true });
  };

  // 블록
  const blocks = new Map<string, { base: Pt; ents: Rec[] }>();
  const bl = sections.get('BLOCKS') ?? [];
  for (let i = 0; i < bl.length; i++) {
    if (bl[i].type !== 'BLOCK') continue;
    const name = get(bl[i], 2) ?? '';
    const base = { x: num(bl[i], 10), y: num(bl[i], 20) };
    const ents: Rec[] = [];
    for (i++; i < bl.length && bl[i].type !== 'ENDBLK'; i++) ents.push(bl[i]);
    blocks.set(name, { base, ents });
  }

  const U = (q: Pt): Pt => ({ x: q.x * unit, y: q.y * unit });
  const out: Entity[] = [];

  type Inherit = { layer?: string; color?: string; linetype?: Linetype; dash?: number[] };
  const convert = (list: Rec[], xf: Xf, inherit: Inherit = {}, depth = 0) => {
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      let layer = dxfString(get(r, 8) ?? '0');
      // 블록 안 0 레이어 도형은 삽입한 레이어를 따름
      if (layer === '0' && inherit.layer) layer = inherit.layer;
      ensureLayer(layer);
      const style: { layer?: string; color?: string; linetype?: Linetype; dash?: number[] } = {};
      if (layer !== '0') style.layer = layer;
      const aci = num(r, 62, 256);
      const tc = get(r, 420);
      if (tc) style.color = '#' + (parseInt(tc, 10) & 0xffffff).toString(16).padStart(6, '0');
      else if (aci === 0 && inherit.color) style.color = inherit.color;
      else if (aci >= 1 && aci <= 255) style.color = aciToHex(aci);
      // 선 종류: 도형에 지정(6)이 있으면 그것, BYBLOCK 이면 블록 삽입의 것, 없으면 레이어. 도형별 축척(48)도 반영
      const ltName = (get(r, 6) ?? 'BYLAYER').toUpperCase();
      const s48 = num(r, 48, 1) || 1;
      let pat: number[] | undefined;
      if (ltName === 'BYBLOCK') {
        if (inherit.linetype) style.linetype = inherit.linetype;
        pat = inherit.dash;
      } else if (ltName !== 'BYLAYER') {
        const lt = linetypeOfP(ltName);
        if (lt) style.linetype = lt;
        pat = lt === 'continuous' ? undefined : patterns.get(ltName);
      } else if (s48 !== 1) pat = doc.layers.find((l) => l.name === layer)?.dash;
      if (pat?.length) style.dash = s48 === 1 ? pat : pat.map((v) => v * s48);
      const P = (cx: number, cy: number) => xf.p(U({ x: num(r, cx), y: num(r, cy) }));
      const ang = (deg: number) => {
        const a = (deg * Math.PI) / 180;
        return xf.flip ? xf.rot - a : xf.rot + a;
      };
      // OCS 법선이 -Z 면 x 가 뒤집힌 평면 (단순 처리)
      const nz = num(r, 230, 1);
      const ocs = (q: Pt) => (nz < 0 ? { x: -q.x, y: q.y } : q);
      const Po = (cx: number, cy: number) => xf.p(U(ocs({ x: num(r, cx), y: num(r, cy) })));
      const push = (e: Entity) => out.push({ ...e, ...style } as Entity);
      switch (r.type) {
        case 'LINE':
          push({ id: newId(), type: 'line', a: P(10, 20), b: P(11, 21) });
          break;
        case 'CIRCLE':
          push({ id: newId(), type: 'circle', c: Po(10, 20), r: num(r, 40) * unit * xf.s });
          break;
        case 'ARC': {
          let a0 = num(r, 50), a1 = num(r, 51);
          if (nz < 0) [a0, a1] = [180 - a1, 180 - a0];
          let s = ang(a0), e = ang(a1);
          if (xf.flip) [s, e] = [e, s];
          push({ id: newId(), type: 'arc', c: Po(10, 20), r: num(r, 40) * unit * xf.s, a0: normAng(s), a1: normAng(e) });
          break;
        }
        case 'LWPOLYLINE': {
          const xs = all(r, 10), ys = all(r, 20);
          // 볼록값(42)은 꼭짓점(10) 뒤에 나오므로 순서대로 짝지음
          const bulges: number[] = [];
          let vi = -1;
          for (const [c, v] of r.g) {
            if (c === 10) { vi++; bulges[vi] = 0; }
            else if (c === 42 && vi >= 0) bulges[vi] = parseFloat(v) || 0;
          }
          const pts = xs.map((x, k) => xf.p(U(ocs({ x, y: ys[k] ?? 0 }))));
          addPoly(pts, bulges.map((b) => (xf.flip !== nz < 0 ? -b : b)), (num(r, 70) & 1) === 1, push);
          break;
        }
        case 'POLYLINE': {
          const flags = num(r, 70);
          const pts: Pt[] = [], bulges: number[] = [];
          for (i++; i < list.length && list[i].type === 'VERTEX'; i++) {
            const v = list[i];
            if (num(v, 70) & 16) continue; // 스플라인 조절점
            pts.push(xf.p(U(ocs({ x: num(v, 10), y: num(v, 20) }))));
            bulges.push(num(v, 42) * (xf.flip !== nz < 0 ? -1 : 1));
          }
          // i 는 SEQEND 를 가리킴
          if (flags & (16 | 64)) { skipped['3D 메시'] = (skipped['3D 메시'] ?? 0) + 1; break; }
          addPoly(pts, bulges, (flags & 1) === 1, push);
          break;
        }
        case 'TEXT':
        case 'MTEXT': {
          const raw = r.type === 'MTEXT' ? r.g.filter(([c]) => c === 3).map(([, v]) => v).join('') + (get(r, 1) ?? '') : get(r, 1) ?? '';
          const txt = dxfString(raw, r.type === 'MTEXT');
          if (!txt.trim()) break;
          const h = num(r, 40, 2.5) * unit * xf.s;
          let a = r.type === 'TEXT' ? ang(num(r, 50)) : 0;
          if (r.type === 'MTEXT') {
            const dx = num(r, 11, NaN), dy = num(r, 21, NaN);
            a = !isNaN(dx) && !isNaN(dy) ? ang((Math.atan2(dy, dx) * 180) / Math.PI) : ang(num(r, 50));
          }
          // 맞춤 정렬은 정렬점과 맞춤 방식을 그대로 가져가서 글꼴 폭이 달라도 표 칸에 맞게 함
          let p = P(10, 20);
          let align: TextAlign = 'left', valign: TextVAlign = 'base';
          let wf = r.type === 'TEXT' ? num(r, 41, 1) || 1 : 1;
          let tw = 0;
          if (r.type === 'TEXT') {
            const h72 = num(r, 72), v73 = num(r, 73);
            if ((h72 || v73) && get(r, 11) !== undefined) {
              const q = P(11, 21);
              if (h72 === 3 || h72 === 5) {
                // 맞춤(3)/채움(5): 두 점 사이 가운데, 방향은 두 점을 잇는 쪽
                a = Math.atan2(q.y - p.y, q.x - p.x);
                const L = Math.hypot(q.x - p.x, q.y - p.y);
                if (h72 === 5 && txt.length) wf = L / (txt.length * h * 0.6);
                p = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
                align = 'center';
              } else {
                // 원래 도면이 계산해 둔 시작점(10)과 정렬점(11) 사이로 실제 글자 폭을 잼
                const d = (q.x - p.x) * Math.cos(a) + (q.y - p.y) * Math.sin(a);
                const k = h72 === 1 || h72 === 4 ? 2 : h72 === 2 ? 1 : 0;
                if (k && d > 1e-9) tw = (d * k) / (h * wf);
                p = q;
                align = h72 === 1 || h72 === 4 ? 'center' : h72 === 2 ? 'right' : 'left';
                valign = h72 === 4 ? 'middle' : (['base', 'bottom', 'middle', 'top'] as const)[v73] ?? 'base';
              }
            }
          } else {
            // MTEXT 붙는 점(71): 1~3 위, 4~6 가운데, 7~9 아래 / 왼쪽, 가운데, 오른쪽
            const ap = num(r, 71, 1);
            const row = Math.floor((ap - 1) / 3), col = (ap - 1) % 3;
            align = (['left', 'center', 'right'] as const)[col] ?? 'left';
            valign = (['top', 'middle', 'base'] as const)[row] ?? 'top';
          }
          const t: TextEnt = { id: newId(), type: 'text', p, text: txt, size: h };
          if (Math.abs(a) > 1e-9) t.angle = a;
          if (align !== 'left') t.align = align;
          if (valign !== 'base') t.valign = valign;
          if (Math.abs(wf - 1) > 1e-9) t.wf = wf;
          if (tw) t.tw = Math.round(tw * 1e4) / 1e4;
          const sn = dxfString(get(r, 7) ?? '');
          if (sn && doc.textStyles?.some((x) => x.name === sn)) t.style = sn;
          push(t);
          break;
        }
        case 'ELLIPSE': {
          const c = { x: num(r, 10), y: num(r, 20) };
          const mj = { x: num(r, 11), y: num(r, 21) };
          const ratio = num(r, 40, 1);
          let t0 = num(r, 41), t1 = num(r, 42, Math.PI * 2);
          if (t1 <= t0) t1 += Math.PI * 2;
          const n = Math.max(8, Math.ceil(((t1 - t0) / (Math.PI * 2)) * 72));
          const mn = { x: -mj.y * ratio, y: mj.x * ratio };
          const pts: Pt[] = [];
          for (let k = 0; k <= n; k++) {
            const t = t0 + ((t1 - t0) * k) / n;
            pts.push(xf.p(U(ocs({ x: c.x + mj.x * Math.cos(t) + mn.x * Math.sin(t), y: c.y + mj.y * Math.cos(t) + mn.y * Math.sin(t) }))));
          }
          const full = Math.abs(t1 - t0 - Math.PI * 2) < 1e-6;
          if (full) pts.pop();
          addPoly(pts, [], full, push);
          break;
        }
        case 'SPLINE': {
          // 지나는 점(11)이 있으면 그것으로, 없으면 조절점(10)으로 근사
          let xs = all(r, 11), ys = all(r, 21);
          if (xs.length < 2) [xs, ys] = [all(r, 10), all(r, 20)];
          const pts = xs.map((x, k) => xf.p(U({ x, y: ys[k] ?? 0 })));
          addPoly(pts, [], (num(r, 70) & 1) === 1, push);
          break;
        }
        case 'INSERT': {
          const b = blocks.get(get(r, 2) ?? '');
          if (!b || depth > 8) break;
          const sx = num(r, 41, 1), sy = num(r, 42, 1);
          const ins = U(ocs({ x: num(r, 10), y: num(r, 20) }));
          const cols = Math.max(1, num(r, 70, 1)), rows = Math.max(1, num(r, 71, 1));
          const cs = num(r, 44) * unit, rs = num(r, 45) * unit;
          for (let ci = 0; ci < cols; ci++) {
            for (let ri = 0; ri < rows; ri++) {
              const at = { x: ins.x + ci * cs, y: ins.y + ri * rs };
              const inner = compose(xf, U(b.base), at, sx, sy, num(r, 50));
              convert(b.ents, inner, { layer, color: style.color, linetype: style.linetype, dash: style.dash }, depth + 1);
            }
          }
          // ATTRIB (속성 글자) 은 이어서 나오는 TEXT 처럼 처리
          for (i++; i < list.length && list[i].type === 'ATTRIB'; i++) {
            if (!(num(list[i], 70) & 1)) convert([{ ...list[i], type: 'TEXT' }], xf, inherit, depth);
          }
          if (i < list.length && list[i].type !== 'SEQEND') i--;
          break;
        }
        case 'SOLID':
        case 'TRACE': {
          // 꼭짓점 순서는 1, 2, 4, 3 (채우기 모양은 윤곽선으로)
          const q = [Po(10, 20), Po(11, 21), Po(13, 23), Po(12, 22)];
          const pts = q.filter((p, k) => k === 0 || Math.hypot(p.x - q[k - 1].x, p.y - q[k - 1].y) > 1e-9);
          addPoly(pts, [], true, push);
          break;
        }
        case 'ATTDEF': case 'SEQEND': case 'VERTEX': case 'VIEWPORT': case 'POINT':
          break;
        case 'DIMENSION': {
          // 치수 모양은 익명 블록(*D...)에 들어 있음
          const b = blocks.get(get(r, 2) ?? '');
          if (b && depth <= 8) convert(b.ents, xf, { layer, color: style.color }, depth + 1);
          else skipped['치수'] = (skipped['치수'] ?? 0) + 1;
          break;
        }
        default:
          skipped[r.type] = (skipped[r.type] ?? 0) + 1;
      }
    }
  };

  // 이름 있는 블록 정의 (*Model_Space, 치수용 *D… 같은 익명 블록은 뺌). 블록 안 0 레이어 도형은 0 레이어 그대로
  const defs: BlockDef[] = [];
  for (const [name, b] of blocks) {
    if (!name || name.startsWith('*') || !b.ents.length) continue;
    const sk = { ...skipped };
    convert(b.ents, compose(ID, U(b.base), { x: 0, y: 0 }, 1, 1, 0));
    for (const k of Object.keys(skipped)) delete skipped[k];
    Object.assign(skipped, sk); // 블록 정의 변환은 '못 불러온 것' 개수에 안 셈
    const ents = out.splice(0);
    if (ents.length) defs.push({ name: dxfString(name), ents });
  }

  convert(sections.get('ENTITIES') ?? [], ID);
  doc.entities = out;
  return { doc, skipped, blocks: defs };
}

/** 점 목록 → 연속선 (점 2개 직선은 선으로) */
function addPoly(pts: Pt[], bulges: number[], closed: boolean, push: (e: Entity) => void) {
  if (pts.length < 2) return;
  const hasB = bulges.some((b) => b);
  if (pts.length === 2 && !closed && !hasB) return push({ id: newId(), type: 'line', a: pts[0], b: pts[1] });
  const e: Entity = { id: newId(), type: 'polyline', pts, closed: closed && pts.length > 2 };
  if (hasB) e.bulges = pts.map((_, k) => bulges[k] ?? 0);
  push(e);
}

/** 파일 바이트를 글자로: UTF-8 이 아니면 한국어 Windows 코드(CP949)로 */
const BIN_SENTINEL = 'AutoCAD Binary DXF\r\n\x1a\0';

/** 바이너리 DXF 의 그룹 코드별 값 종류 */
function binType(c: number): 'str' | 'f64' | 'i16' | 'i32' | 'i64' | 'bool' | 'bin' {
  if (c === 310 || (c >= 311 && c <= 319) || c === 1004) return 'bin';
  if ((c >= 10 && c <= 59) || (c >= 110 && c <= 149) || (c >= 210 && c <= 239) || (c >= 460 && c <= 469) || (c >= 1010 && c <= 1059)) return 'f64';
  if ((c >= 60 && c <= 79) || (c >= 170 && c <= 179) || (c >= 270 && c <= 289) || (c >= 370 && c <= 389) || (c >= 400 && c <= 409) || (c >= 1060 && c <= 1070)) return 'i16';
  if ((c >= 90 && c <= 99) || (c >= 420 && c <= 429) || (c >= 440 && c <= 459) || c === 1071) return 'i32';
  if (c >= 160 && c <= 169) return 'i64';
  if (c >= 290 && c <= 299) return 'bool';
  return 'str';
}

/** 바이너리 DXF → ASCII DXF 글 (같은 해석기로 읽기 위해) */
export function binaryToText(buf: ArrayBuffer): string {
  const v = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const cp949 = new TextDecoder('euc-kr');
  let i = BIN_SENTINEL.length;
  // R13 이후는 코드가 2바이트, R12 는 1바이트(255 뒤에 2바이트)
  const wide = bytes[i] === 0 && bytes[i + 1] === 0;
  const out: string[] = [];
  const str = () => {
    let j = i;
    while (j < bytes.length && bytes[j] !== 0) j++;
    const b = bytes.subarray(i, j);
    i = j + 1;
    try {
      return utf8.decode(b);
    } catch {
      return cp949.decode(b);
    }
  };
  while (i < bytes.length) {
    let code: number;
    if (wide) { code = v.getUint16(i, true); i += 2; }
    else {
      code = bytes[i++];
      if (code === 255) { code = v.getUint16(i, true); i += 2; }
    }
    let val: string;
    switch (binType(code)) {
      case 'f64': val = String(v.getFloat64(i, true)); i += 8; break;
      case 'i16': val = String(v.getInt16(i, true)); i += 2; break;
      case 'i32': val = String(v.getInt32(i, true)); i += 4; break;
      case 'i64': val = String(v.getBigInt64(i, true)); i += 8; break;
      case 'bool': val = String(bytes[i]); i += 1; break;
      case 'bin': { const n = bytes[i]; i += 1 + n; val = ''; break; }
      default: val = str();
    }
    out.push(String(code), val);
    if (code === 0 && val === 'EOF') break;
  }
  return out.join('\n') + '\n';
}

export function decodeDXF(buf: ArrayBuffer): string {
  if (new TextDecoder('latin1').decode(buf.slice(0, BIN_SENTINEL.length)) === BIN_SENTINEL) return binaryToText(buf);
  const b = new Uint8Array(buf.slice(0, 2));
  // UTF-16 (메모장 '유니코드' 저장 등)
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
}


/** 파일 앞부분(latin1 로 읽은 64바이트쯤)으로 종류 판단. 휴대폰은 내려받은 파일 이름에 .txt 가 붙거나 확장자가 없을 수 있어서 이름보다 내용이 먼저 */
export function sniffKind(head: string, name: string): 'DWG' | 'DXF' | 'doc' {
  if (/^AC10\d\d/.test(head)) return 'DWG';
  if (head.startsWith(BIN_SENTINEL)) return 'DXF';
  const t = head.replace(/^(\xef\xbb\xbf|\xff\xfe|\xfe\xff)/, '').replace(/\0/g, ''); // BOM, UTF-16 의 0 바이트
  if (/^\s*(0\s*\r?\n\s*(SECTION|EOF)\b|999\s*\r?\n)/.test(t)) return 'DXF';
  if (/^\s*[{[]/.test(t)) return 'doc';
  return /\.dwg$/i.test(name) ? 'DWG' : /\.dxf$/i.test(name) ? 'DXF' : 'doc';
}