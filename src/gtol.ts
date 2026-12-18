// 기하공차 기입 틀(형상 공차 프레임)과 데이텀 기호를 그리기 요소(Prim)로 만드는 모듈
import type { GTolEnt, GSym, Pt } from './model';
import { textWidth } from './model';
import { add, dist, mul, norm, perp, sub } from './vec';
import type { Prim } from './geom';

/** 기하공차 기호 이름 (KS B 0608 / ISO 1101) */
export const GSYMS: Record<GSym, string> = {
  straightness: '진직도', flatness: '평면도', circularity: '진원도', cylindricity: '원통도',
  profileLine: '선의 윤곽도', profileSurface: '면의 윤곽도', parallelism: '평행도', perpendicularity: '직각도',
  angularity: '경사도', position: '위치도', concentricity: '동심도', symmetry: '대칭도', runout: '원주 흔들림', totalRunout: '온 흔들림',
};

/** 데이텀이 필요 없는 모양 공차 */
export const FORM_SYMS: GSym[] = ['straightness', 'flatness', 'circularity', 'cylindricity'];

function arrowHead(tip: Pt, dir: Pt, size: number): Prim {
  const back = sub(tip, mul(dir, size));
  const n = mul(perp(dir), size * 0.3);
  return { kind: 'poly', pts: [tip, add(back, n), sub(back, n)], closed: true, fill: true };
}

function arcPts(c: Pt, r: number, a0: number, a1: number, n = 16): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
  });
}

/** 기호 모양. c 는 칸 가운데, s 는 반 크기 (글꼴에 없는 기호도 같은 모양으로 나가게 선/원으로 그림) */
export function symbolPrims(sym: GSym, c: Pt, s: number): Prim[] {
  const P = (x: number, y: number): Pt => ({ x: c.x + x * s, y: c.y + y * s });
  const seg = (x0: number, y0: number, x1: number, y1: number): Prim => ({ kind: 'seg', a: P(x0, y0), b: P(x1, y1) });
  const circ = (r: number, x = 0, y = 0): Prim => ({ kind: 'circle', c: P(x, y), r: r * s });
  switch (sym) {
    case 'straightness':
      return [seg(-0.9, 0, 0.9, 0)];
    case 'flatness':
      return [{ kind: 'poly', pts: [P(-0.9, -0.4), P(0.5, -0.4), P(0.9, 0.4), P(-0.5, 0.4)], closed: true }];
    case 'circularity':
      return [circ(0.75)];
    case 'cylindricity': {
      const r = 0.55, a = Math.PI / 3;
      const d = { x: Math.cos(a), y: Math.sin(a) }, n = { x: -d.y * r, y: d.x * r };
      const k = 0.85;
      return [circ(r), seg(n.x - d.x * k, n.y - d.y * k, n.x + d.x * k, n.y + d.y * k), seg(-n.x - d.x * k, -n.y - d.y * k, -n.x + d.x * k, -n.y + d.y * k)];
    }
    case 'profileLine':
      return [{ kind: 'poly', pts: arcPts(P(0, -0.45), 0.85 * s, 0, Math.PI), closed: false }];
    case 'profileSurface':
      return [{ kind: 'poly', pts: arcPts(P(0, -0.45), 0.85 * s, 0, Math.PI), closed: true }];
    case 'parallelism':
      return [seg(-0.65, -0.8, -0.15, 0.8), seg(0.15, -0.8, 0.65, 0.8)];
    case 'perpendicularity':
      return [seg(-0.85, -0.75, 0.85, -0.75), seg(0, -0.75, 0, 0.85)];
    case 'angularity':
      return [seg(-0.85, -0.7, 0.85, -0.7), seg(-0.85, -0.7, 0.75, 0.6)];
    case 'position':
      return [circ(0.5), seg(-0.9, 0, 0.9, 0), seg(0, -0.9, 0, 0.9)];
    case 'concentricity':
      return [circ(0.8), circ(0.4)];
    case 'symmetry':
      return [seg(-0.9, 0, 0.9, 0), seg(-0.5, 0.5, 0.5, 0.5), seg(-0.5, -0.5, 0.5, -0.5)];
    case 'runout': {
      const tip = P(0.55, 0.85), u = norm(sub(tip, P(-0.55, -0.85)));
      return [seg(-0.55, -0.85, 0.55, 0.85), arrowHead(tip, u, s * 0.6)];
    }
    case 'totalRunout': {
      const u = norm({ x: 0.5, y: 1.4 });
      return [
        seg(-0.95, -0.85, 0.5, -0.85),
        seg(-0.85, -0.85, -0.35, 0.55), arrowHead(P(-0.35, 0.55), u, s * 0.5),
        seg(-0.05, -0.85, 0.45, 0.55), arrowHead(P(0.45, 0.55), u, s * 0.5),
      ];
    }
  }
}

/** 원 안의 글자 (Ⓜ 최대 실체 조건, Ⓛ 최소 실체 조건) */
function circledLetter(c: Pt, letter: string, size: number): Prim[] {
  return [
    { kind: 'circle', c, r: size * 0.65 },
    { kind: 'text', p: c, text: letter, size: size * 0.75, angle: 0, align: 'center', valign: 'middle' },
  ];
}

/** 지시선: 상자 변 가운데 중 끝점에 가까운 쪽에서 끝점까지 */
function leaderFrom(box: { x0: number; x1: number; y0: number; y1: number }, tip: Pt): Pt {
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  const cands = [{ x: box.x0, y: cy }, { x: box.x1, y: cy }, { x: cx, y: box.y0 }, { x: cx, y: box.y1 }];
  return cands.reduce((a, b) => (dist(a, tip) <= dist(b, tip) ? a : b));
}

/** 표면 거칠기 기호 (ISO 1302): p 는 V 꼭짓점(면에 닿는 곳). 짧은 다리 높이 1.4h, 긴 다리 3h */
function roughPrims(e: GTolEnt, size: number): Prim[] {
  const r3 = Math.sqrt(3);
  const h1 = size * 1.4, h2 = size * 3;
  const P = (x: number, y: number): Pt => ({ x: e.p.x + x, y: e.p.y + y });
  const out: Prim[] = [
    { kind: 'seg', a: P(0, 0), b: P(-h1 / r3, h1) },
    { kind: 'seg', a: P(0, 0), b: P(h2 / r3, h2) },
  ];
  if (e.rough === 'remove') out.push({ kind: 'seg', a: P(-h1 / r3, h1), b: P(h1 / r3, h1) });
  if (e.rough === 'keep') out.push({ kind: 'circle', c: P(0, (h1 * 2) / 3), r: h1 / 3 });
  const t = e.text?.trim();
  if (t) {
    // 값은 긴 다리 끝의 가로선 아래
    const x0 = (h2 - size * 0.3) / r3 + size * 0.4;
    out.push(
      { kind: 'seg', a: P(h2 / r3, h2), b: P(x0 + textWidth(t, size) + size * 0.3, h2) },
      { kind: 'text', p: P(x0, h2 - size * 1.3), text: t, size, angle: 0, align: 'left' },
    );
  }
  if (e.tip && dist(e.tip, e.p) > 1e-9) out.push({ kind: 'seg', a: e.p, b: e.tip }, arrowHead(e.tip, norm(sub(e.tip, e.p)), size * 0.9));
  return out;
}

/** 지시선 글자: tip(화살표) → p(꺾는 점) → 가로선 위에 글자. 글자는 tip 반대쪽으로 */
function notePrims(e: GTolEnt, size: number): Prim[] {
  const t = e.text?.trim() || '?';
  const w = textWidth(t, size) + size * 0.6;
  const dir = e.tip && e.tip.x > e.p.x + 1e-9 ? -1 : 1;
  const out: Prim[] = [
    { kind: 'seg', a: e.p, b: { x: e.p.x + dir * w, y: e.p.y } },
    { kind: 'text', p: { x: e.p.x + dir * size * 0.3, y: e.p.y + size * 0.35 }, text: t, size, angle: 0, align: dir > 0 ? 'left' : 'right' },
  ];
  if (e.tip && dist(e.tip, e.p) > 1e-9) out.push({ kind: 'seg', a: e.p, b: e.tip }, arrowHead(e.tip, norm(sub(e.tip, e.p)), size * 0.9));
  return out;
}

/** 품번 풍선: p 가운데 원(반지름 1.6h) 안에 품번, 지시선 끝은 작은 검은 점 (부품 안쪽을 가리킴) */
function balloonPrims(e: GTolEnt, size: number): Prim[] {
  const r = size * 1.6;
  const out: Prim[] = [
    { kind: 'circle', c: e.p, r },
    { kind: 'text', p: e.p, text: e.label ?? '1', size: size * 1.2, angle: 0, align: 'center', valign: 'middle' },
  ];
  if (e.tip && dist(e.tip, e.p) > r) {
    const u = norm(sub(e.tip, e.p));
    out.push({ kind: 'seg', a: add(e.p, mul(u, r)), b: e.tip }, { kind: 'poly', pts: arcPts(e.tip, size * 0.3, 0, Math.PI * 2, 12).slice(0, -1), closed: true, fill: true });
  }
  return out;
}

/** 부품표 칸 제목과 너비 (글자 높이 3.5 기준 mm) */
export const BOM_COLS: [string, number][] = [['품번', 15], ['품명', 45], ['재질', 30], ['수량', 15], ['비고', 25]];

/** 부품표: p 는 오른쪽 아래 모서리. 제목 줄이 맨 아래, 그 위로 품번 순 (표제란 위에 쌓는 KS/ISO 7573 방식) */
function bomPrims(e: GTolEnt, size: number): Prim[] {
  const k = size / 3.5, rh = size * 2;
  const widths = BOM_COLS.map(([, w]) => w * k);
  const W = widths.reduce((a, b) => a + b, 0);
  const rows = e.rows ?? [];
  const x0 = e.p.x - W, y0 = e.p.y, H = rh * (rows.length + 1);
  const out: Prim[] = [{ kind: 'poly', pts: [{ x: x0, y: y0 }, { x: e.p.x, y: y0 }, { x: e.p.x, y: y0 + H }, { x: x0, y: y0 + H }], closed: true }];
  for (let i = 1; i <= rows.length; i++) out.push({ kind: 'seg', a: { x: x0, y: y0 + rh * i }, b: { x: e.p.x, y: y0 + rh * i } });
  let x = x0;
  widths.forEach((w, c) => {
    if (c > 0) out.push({ kind: 'seg', a: { x, y: y0 }, b: { x, y: y0 + H } });
    const cell = (t: string, row: number) => {
      // 품명/재질/비고는 왼쪽 맞춤, 품번/수량은 가운데
      const left = c === 1 || c === 2 || c === 4;
      if (t) out.push({ kind: 'text', p: { x: left ? x + size * 0.5 : x + w / 2, y: y0 + rh * row + rh / 2 }, text: t, size, angle: 0, align: left ? 'left' : 'center', valign: 'middle' });
    };
    out.push({ kind: 'text', p: { x: x + w / 2, y: y0 + rh / 2 }, text: BOM_COLS[c][0], size, angle: 0, align: 'center', valign: 'middle' });
    rows.forEach((r, i) => cell(r[c] ?? '', i + 1));
    x += w;
  });
  return out;
}

/** 기하공차 도형을 그리기 요소로. size 는 글자 높이 */
export function gtolPrims(e: GTolEnt, size: number): Prim[] {
  if (e.kind === 'rough') return roughPrims(e, size);
  if (e.kind === 'note') return notePrims(e, size);
  if (e.kind === 'balloon') return balloonPrims(e, size);
  if (e.kind === 'bom') return bomPrims(e, size);
  const h = size * 2; // 칸 높이
  const out: Prim[] = [];
  const text = (x: number, y: number, t: string): Prim => ({ kind: 'text', p: { x, y }, text: t, size, angle: 0, align: 'center', valign: 'middle' });
  const rect = (x0: number, y0: number, x1: number, y1: number): Prim => ({ kind: 'poly', pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], closed: true });
  if (e.kind === 'datum') {
    // 데이텀 기호: 글자 상자 + 지시선 + 끝의 검은 삼각형
    const w = Math.max(h, textWidth(e.label ?? 'A', size) + size);
    const box = { x0: e.p.x - w / 2, x1: e.p.x + w / 2, y0: e.p.y - h / 2, y1: e.p.y + h / 2 };
    out.push(rect(box.x0, box.y0, box.x1, box.y1), text(e.p.x, e.p.y, e.label ?? 'A'));
    if (e.tip && dist(e.tip, e.p) > h) {
      const from = leaderFrom(box, e.tip);
      // 삼각형 밑변이 형체(면) 위에, 꼭짓점이 상자 쪽
      const u = norm(sub(e.tip, from)), n = mul(perp(u), size * 0.6);
      const apex = sub(e.tip, mul(u, size * 1.0));
      out.push({ kind: 'seg', a: from, b: apex }, { kind: 'poly', pts: [apex, add(e.tip, n), sub(e.tip, n)], closed: true, fill: true });
    }
    return out;
  }
  // 형상 공차 기입 틀: [기호][Ø공차 Ⓜ][A][B][C], p 는 틀 왼쪽 가운데
  const y0 = e.p.y - h / 2, y1 = e.p.y + h / 2, yc = e.p.y;
  let x = e.p.x;
  const cells: number[] = [x];
  out.push(...symbolPrims(e.sym ?? 'position', { x: x + h / 2, y: yc }, size * 0.6));
  x += h;
  cells.push(x);
  const tolText = (e.dia ? 'Ø' : '') + (e.tol ?? '');
  const tw = textWidth(tolText, size);
  const modW = e.mod ? size * 1.8 : 0;
  const cw = tw + modW + size;
  out.push({ kind: 'text', p: { x: x + size / 2, y: yc }, text: tolText, size, angle: 0, align: 'left', valign: 'middle' });
  if (e.mod) out.push(...circledLetter({ x: x + size / 2 + tw + modW / 2 + size * 0.1, y: yc }, e.mod, size));
  x += cw;
  cells.push(x);
  for (const d of e.datums ?? []) {
    const dw = Math.max(h, textWidth(d, size) + size);
    out.push(text(x + dw / 2, yc, d));
    x += dw;
    cells.push(x);
  }
  out.push(rect(e.p.x, y0, x, y1));
  for (const cx of cells.slice(1, -1)) out.push({ kind: 'seg', a: { x: cx, y: y0 }, b: { x: cx, y: y1 } });
  if (e.tip && dist(e.tip, e.p) > 1e-9) {
    const from = leaderFrom({ x0: e.p.x, x1: x, y0, y1 }, e.tip);
    const u = norm(sub(e.tip, from));
    out.push({ kind: 'seg', a: from, b: e.tip }, arrowHead(e.tip, u, size * 0.9));
  }
  return out;
}
