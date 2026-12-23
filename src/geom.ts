import { baselineShift, isVisible, textWidth, type TextAlign, type TextVAlign, type CadDoc, type DimEnt, type DimStyle, type DimTol, type Entity, type InsertEnt, type Pt, type RadDimEnt } from './model';

import { gtolPrims } from './gtol';
import { fitDeviations } from './iso286';
import { add, dist, dot, len, mid, mul, norm, perp, polar, sub } from './vec';
import { curveEnd, curveParam, curvePoint, curveStart, curvesOf, insertMap, intersectParams, intersectPoints, isLoop, tessellate, type Curve } from './curve';
export * from './vec';

export function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 < 1e-12) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return dist(p, add(a, mul(ab, t)));
}

/** 두 선분의 교점 (선분 범위 안일 때만) */
export function segIntersect(a1: Pt, a2: Pt, b1: Pt, b2: Pt): Pt | null {
  const r = sub(a2, a1);
  const s = sub(b2, b1);
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const q = sub(b1, a1);
  const t = (q.x * s.y - q.y * s.x) / den;
  const u = (q.x * r.y - q.y * r.x) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return add(a1, mul(r, t));
}

export function rectPts(a: Pt, b: Pt): Pt[] {
  return [
    { x: a.x, y: a.y },
    { x: b.x, y: a.y },
    { x: b.x, y: b.y },
    { x: a.x, y: b.y },
  ];
}

/** 연속선/호를 화면에 그릴 점 목록으로 (호 구간은 잘게 나눔) */
export function shapePts(e: Entity): Pt[] {
  if (e.type === 'polyline' && !e.bulges?.some((b) => b !== 0)) return e.pts;
  return tessellate(curvesOf(e), isLoop(e));
}

/** 선분 목록 (호는 잘게 나눈 선분) */
export function segmentsOf(e: Entity): [Pt, Pt][] {
  switch (e.type) {
    case 'line':
      return [[e.a, e.b]];
    case 'rect': {
      const p = rectPts(e.a, e.b);
      return p.map((q, i) => [q, p[(i + 1) % 4]] as [Pt, Pt]);
    }
    case 'polyline':
    case 'arc': {
      const pts = shapePts(e);
      const closed = isLoop(e);
      const out: [Pt, Pt][] = [];
      for (let i = 0; i < pts.length - 1; i++) out.push([pts[i], pts[i + 1]]);
      if (closed && pts.length > 2) out.push([pts[pts.length - 1], pts[0]]);
      return out;
    }
    default:
      return [];
  }
}

// ---------- 치수 형식 ----------

export function fmt(v: number, precision: number): string {
  const s = v.toFixed(precision);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

export function linearDimValue(d: DimEnt): number {
  if (d.kind === 'horizontal') return Math.abs(d.b.x - d.a.x);
  if (d.kind === 'vertical') return Math.abs(d.b.y - d.a.y);
  return dist(d.a, d.b);
}

// ---------- 그리기 기본 요소 (화면, SVG, DXF 가 공통으로 사용) ----------

export type Prim =
  | { kind: 'seg'; a: Pt; b: Pt }
  | { kind: 'circle'; c: Pt; r: number }
  | { kind: 'poly'; pts: Pt[]; closed: boolean; fill?: boolean }
  | { kind: 'text'; p: Pt; text: string; size: number; angle: number; align: TextAlign; valign?: TextVAlign; wf?: number; style?: string; tw?: number };

function arrow(tip: Pt, dir: Pt, size: number): Prim {
  // dir: 화살표가 가리키는 방향 (단위벡터)
  const back = sub(tip, mul(dir, size));
  const n = mul(perp(dir), size * 0.3);
  return { kind: 'poly', pts: [tip, add(back, n), sub(back, n)], closed: true, fill: true };
}

/** 글자가 거꾸로 보이지 않게 각도를 -90°~90° 로 맞춤 */
function readable(angle: number): number {
  let a = Math.atan2(Math.sin(angle), Math.cos(angle));
  if (a > Math.PI / 2 + 1e-9) a -= Math.PI;
  if (a < -Math.PI / 2 - 1e-9) a += Math.PI;
  return a;
}

/** 치수 값 (선형은 잰 길이, 반지름/지름 치수는 R 또는 Ø 값) */
export function dimValue(d: DimEnt | RadDimEnt): number {
  if (d.type === 'rdim') return d.kind === 'radius' ? d.r : d.r * 2;
  return linearDimValue(d);
}

export function linearDimPrims(d: DimEnt, st: DimStyle): Prim[] {
  let p1: Pt, p2: Pt; // 치수선 양 끝
  if (d.kind === 'horizontal') {
    p1 = { x: d.a.x, y: d.pos.y };
    p2 = { x: d.b.x, y: d.pos.y };
  } else if (d.kind === 'vertical') {
    p1 = { x: d.pos.x, y: d.a.y };
    p2 = { x: d.pos.x, y: d.b.y };
  } else {
    const u = norm(sub(d.b, d.a));
    const n = perp(u);
    const off = dot(sub(d.pos, d.a), n);
    p1 = add(d.a, mul(n, off));
    p2 = add(d.b, mul(n, off));
  }
  const out: Prim[] = [];
  const gap = st.arrowSize * 0.4;
  const over = st.arrowSize * 0.6;
  for (const [src, dp] of [
    [d.a, p1],
    [d.b, p2],
  ] as [Pt, Pt][]) {
    const v = sub(dp, src);
    if (len(v) > gap) {
      const u = norm(v);
      out.push({ kind: 'seg', a: add(src, mul(u, gap)), b: add(dp, mul(u, over)) });
    }
  }
  out.push({ kind: 'seg', a: p1, b: p2 });
  const L = dist(p1, p2);
  if (L > 1e-9) {
    const u = norm(sub(p2, p1));
    if (L > st.arrowSize * 2.2) {
      out.push(arrow(p1, mul(u, -1), st.arrowSize));
      out.push(arrow(p2, u, st.arrowSize));
    } else {
      // 공간이 좁으면 화살표를 바깥쪽에
      out.push(arrow(p1, u, st.arrowSize));
      out.push(arrow(p2, mul(u, -1), st.arrowSize));
      out.push({ kind: 'seg', a: sub(p1, mul(u, st.arrowSize * 2)), b: p1 });
      out.push({ kind: 'seg', a: p2, b: add(p2, mul(u, st.arrowSize * 2)) });
    }
    const ang = readable(Math.atan2(u.y, u.x));
    const up = perp({ x: Math.cos(ang), y: Math.sin(ang) });
    out.push(...dimLabelPrims(add(mid(p1, p2), mul(up, st.textSize * 0.35)), ang, linearDimValue(d), '', st, d.tol ?? st.tol));
  }
  return out;
}

// ---------- 치수 공차 ----------

/** 겹쳐 쓰는 공차 글자 크기 (치수 글자 대비, AutoCAD DIMTFAC) */
export const TOL_FAC = 0.7;

const decimals = (s: string) => (s.includes('.') ? s.length - s.indexOf('.') - 1 : 0);

/** 위/아래 편차 글자. 두 값은 같은 소수 자리로 맞추고 0 은 부호 없이 (ISO 406) */
export function devTexts(upper: number, lower: number, prec: number): [string, string] {
  const d = Math.max(decimals(fmt(Math.abs(upper), prec)), decimals(fmt(Math.abs(lower), prec)));
  const f = (v: number) => (Math.abs(v) < 0.5 * 10 ** -prec ? '0' : (v > 0 ? '+' : '-') + Math.abs(v).toFixed(d));
  return [f(upper), f(lower)];
}

/** 한계 치수 글자 (최대, 최소). 두 값은 같은 소수 자리로 */
export function limitTexts(value: number, upper: number, lower: number, st: DimStyle): [string, string] {
  const prec = Math.max(st.precision, st.tolPrecision);
  const hi = value + Math.max(upper, lower), lo = value + Math.min(upper, lower);
  const d = Math.max(decimals(fmt(hi, prec)), decimals(fmt(lo, prec)));
  return [hi.toFixed(d), lo.toFixed(d)];
}

/** 치수 글자 + 공차. c 는 글자 바닥선 가운데, ang 은 글자 각도 */
export function dimLabelPrims(c: Pt, ang: number, value: number, prefix: string, st: DimStyle, tol?: DimTol): Prim[] {
  const size = st.textSize, ts = size * TOL_FAC;
  const mode = tol?.mode ?? 'none';
  // 끼워맞춤 기호를 아는 경우 편차는 ISO 286 표에서 (치수가 바뀌어도 따라감)
  const auto = tol?.fit ? fitDeviations(tol.fit, Math.abs(value)) : null;
  const up = auto?.upper ?? tol?.upper ?? 0, lo = auto?.lower ?? tol?.lower ?? 0;
  let main = prefix + fmt(value, st.precision) + (tol?.fit?.trim() ?? '');
  let stack: [string, string] | null = null;
  if (mode === 'sym') main += '±' + fmt(Math.abs(up), st.tolPrecision);
  else if (mode === 'dev') stack = devTexts(up, lo, st.tolPrecision);
  else if (mode === 'limits') {
    stack = limitTexts(value, up, lo, st);
    main = prefix;
  }
  const u = { x: Math.cos(ang), y: Math.sin(ang) }, n = perp(u);
  const at = (x: number, y: number) => add(c, add(mul(u, x), mul(n, y)));
  if (!stack) {
    const out: Prim[] = [{ kind: 'text', p: c, text: main, size, angle: ang, align: 'center' }];
    if (mode === 'basic') {
      const w = textWidth(main, size) / 2 + size * 0.3, pad = size * 0.3;
      out.push({ kind: 'poly', pts: [at(-w, -pad), at(w, -pad), at(w, size + pad), at(-w, size + pad)], closed: true });
    }
    return out;
  }
  // 겹친 공차: 치수 값은 오른쪽 맞춤, 공차는 그 오른쪽에 왼쪽 맞춤 (글꼴 폭이 달라도 겹치지 않게)
  const wMain = main ? textWidth(main, size) : 0;
  const gap = main ? size * 0.15 : 0;
  const wStack = Math.max(textWidth(stack[0], ts), textWidth(stack[1], ts));
  const x0 = -(wMain + gap + wStack) / 2;
  const lift = size * 0.3; // 아래 공차가 치수선에 닿지 않게
  const yl = size / 2 - ts * 1.15 + lift, yu = yl + ts * 1.3;
  const out: Prim[] = [];
  if (main) out.push({ kind: 'text', p: at(x0 + wMain, lift), text: main, size, angle: ang, align: 'right' });
  const xs = x0 + wMain + gap;
  out.push({ kind: 'text', p: at(xs, yu), text: stack[0], size: ts, angle: ang, align: 'left' });
  out.push({ kind: 'text', p: at(xs, yl), text: stack[1], size: ts, angle: ang, align: 'left' });
  return out;
}

export function radDimPrims(d: RadDimEnt, st: DimStyle): Prim[] {
  const u = { x: Math.cos(d.angle), y: Math.sin(d.angle) };
  const p = add(d.c, mul(u, d.r));
  const start = d.kind === 'radius' ? d.c : sub(d.c, mul(u, d.r));
  const out: Prim[] = [{ kind: 'seg', a: start, b: p }, arrow(p, u, st.arrowSize)];
  if (d.kind === 'diameter') out.push(arrow(start, mul(u, -1), st.arrowSize));
  const ang = readable(d.angle);
  const up = perp({ x: Math.cos(ang), y: Math.sin(ang) });
  const tp = d.kind === 'radius' ? mid(d.c, p) : add(d.c, mul(u, d.r * 0.5));
  const [prefix, value] = d.kind === 'radius' ? ['R', d.r] : ['Ø', d.r * 2];
  out.push(...dimLabelPrims(add(tp, mul(up, st.textSize * 0.35)), ang, value, prefix, st, d.tol ?? st.tol));
  return out;
}

export function entityPrims(e: Entity, st: DimStyle): Prim[] {
  switch (e.type) {
    case 'line':
      return [{ kind: 'seg', a: e.a, b: e.b }];
    case 'rect':
      return [{ kind: 'poly', pts: rectPts(e.a, e.b), closed: true }];
    case 'polyline':
      return [{ kind: 'poly', pts: shapePts(e), closed: e.closed }];
    case 'arc':
      return [{ kind: 'poly', pts: shapePts(e), closed: false }];
    case 'circle':
      return [{ kind: 'circle', c: e.c, r: e.r }];
    case 'text':
      return [{ kind: 'text', p: e.p, text: e.text, size: e.size, angle: e.angle ?? 0, align: e.align ?? 'left', valign: e.valign, wf: e.wf, style: e.style, tw: e.tw }];
    case 'dim':
      return linearDimPrims(e, e.textSize ? { ...st, textSize: e.textSize } : st);
    case 'rdim':
      return radDimPrims(e, e.textSize ? { ...st, textSize: e.textSize } : st);
    case 'gtol':
      return gtolPrims(e, e.textSize ?? st.textSize);
    case 'insert':
      return insertPrims(e, st);
  }
}

/** 블록 삽입: 블록 도형의 그리기 요소를 도면 좌표로. 대칭이어도 글자는 뒤집지 않고 맞춤만 좌우 바꿈 */
function insertPrims(e: InsertEnt, st: DimStyle): Prim[] {
  const m = insertMap(e);
  const flipAlign = (a?: TextAlign): TextAlign => (a === 'right' ? 'left' : a === 'center' ? 'center' : 'right');
  return e.ents.flatMap((c) => entityPrims(c, st)).map((p): Prim => {
    switch (p.kind) {
      case 'seg':
        return { ...p, a: m.p(p.a), b: m.p(p.b) };
      case 'poly':
        return { ...p, pts: p.pts.map(m.p) };
      case 'circle':
        return { ...p, c: m.p(p.c), r: p.r * m.k };
      case 'text':
        return { ...p, p: m.p(p.p), size: p.size * m.k, angle: (e.angle ?? 0) + p.angle, ...(m.flip ? { align: flipAlign(p.align) } : {}) };
    }
  });
}

// ---------- 경계 상자 ----------

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function primsBBox(prims: Prim[]): BBox | null {
  let b: BBox | null = null;
  const addPt = (p: Pt) => {
    if (!b) b = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
    else {
      b.minX = Math.min(b.minX, p.x);
      b.minY = Math.min(b.minY, p.y);
      b.maxX = Math.max(b.maxX, p.x);
      b.maxY = Math.max(b.maxY, p.y);
    }
  };
  for (const p of prims) {
    if (p.kind === 'seg') {
      addPt(p.a);
      addPt(p.b);
    } else if (p.kind === 'circle') {
      addPt({ x: p.c.x - p.r, y: p.c.y - p.r });
      addPt({ x: p.c.x + p.r, y: p.c.y + p.r });
    } else if (p.kind === 'poly') p.pts.forEach(addPt);
    else {
      // 글자 대략 크기: 맞춤점 기준 상자를 돌려서 네 모서리
      const w = p.tw ? p.tw * p.size * (p.wf ?? 1) : textWidth(p.text, p.size, p.wf);
      const x0 = p.align === 'center' ? -w / 2 : p.align === 'right' ? -w : 0;
      const y0 = baselineShift(p.valign, p.size);
      const c = Math.cos(p.angle), s = Math.sin(p.angle);
      for (const [x, y] of [[x0, y0], [x0 + w, y0], [x0, y0 + p.size], [x0 + w, y0 + p.size]]) addPt({ x: p.p.x + x * c - y * s, y: p.p.y + x * s + y * c });
    }
  }
  return b;
}

export function entityBBox(e: Entity, st: DimStyle): BBox | null {
  return primsBBox(entityPrims(e, st));
}

export function docBBox(doc: CadDoc): BBox | null {
  return primsBBox(doc.entities.filter((e) => isVisible(doc, e)).flatMap((e) => entityPrims(e, doc.dimStyle)));
}

// ---------- 선택 판정 ----------

export function hitTest(e: Entity, p: Pt, tol: number, st: DimStyle): boolean {
  for (const pr of entityPrims(e, st)) {
    if (pr.kind === 'seg' && distToSeg(p, pr.a, pr.b) <= tol) return true;
    if (pr.kind === 'circle' && Math.abs(dist(p, pr.c) - pr.r) <= tol) return true;
    if (pr.kind === 'poly') {
      const n = pr.pts.length;
      for (let i = 0; i < n - (pr.closed ? 0 : 1); i++) {
        if (distToSeg(p, pr.pts[i], pr.pts[(i + 1) % n]) <= tol) return true;
      }
    }
    if (pr.kind === 'text') {
      const bb = primsBBox([pr])!;
      if (p.x >= bb.minX - tol && p.x <= bb.maxX + tol && p.y >= bb.minY - tol && p.y <= bb.maxY + tol) return true;
    }
  }
  return false;
}

/** window=true: 상자 안에 완전히 들어간 것만, false: 걸치기만 해도 선택 */
export function boxSelect(e: Entity, box: BBox, window: boolean, st: DimStyle): boolean {
  const bb = entityBBox(e, st);
  if (!bb) return false;
  const inside = bb.minX >= box.minX && bb.maxX <= box.maxX && bb.minY >= box.minY && bb.maxY <= box.maxY;
  if (window) return inside;
  const overlap = bb.maxX >= box.minX && bb.minX <= box.maxX && bb.maxY >= box.minY && bb.minY <= box.maxY;
  return overlap;
}

// ---------- 객체 스냅 ----------

export type SnapKind = 'end' | 'mid' | 'center' | 'quad' | 'int' | 'grid' | 'near' | 'ortho';
export interface SnapPt {
  p: Pt;
  kind: SnapKind;
}

export function snapPoints(e: Entity): SnapPt[] {
  const out: SnapPt[] = [];
  if (e.type !== 'circle') {
    for (const c of curvesOf(e)) {
      out.push({ p: curveStart(c), kind: 'end' }, { p: curveEnd(c), kind: 'end' }, { p: curvePoint(c, 0.5), kind: 'mid' });
      if (c.k === 'arc') out.push({ p: c.c, kind: 'center' });
    }
  }
  if (e.type === 'rect') out.push({ p: mid(e.a, e.b), kind: 'center' });
  if (e.type === 'circle') {
    out.push({ p: e.c, kind: 'center' });
    for (let k = 0; k < 4; k++) out.push({ p: polar(e.c, e.r, (k * Math.PI) / 2), kind: 'quad' });
  }
  if (e.type === 'text') out.push({ p: e.p, kind: 'end' });
  if (e.type === 'insert') {
    // 블록 안 도형의 스냅점 + 삽입점
    const m = insertMap(e);
    return [{ p: e.p, kind: 'end' }, ...e.ents.flatMap(snapPoints).map((s) => ({ ...s, p: m.p(s.p) }))];
  }
  return out;
}

export function intersections(ents: Entity[]): Pt[] {
  const cs: Curve[] = ents.flatMap(curvesOf);
  const out: Pt[] = [];
  if (cs.length > 400) return out; // 너무 많으면 성능상 생략
  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) out.push(...intersectPoints(cs[i], cs[j]));
  }
  return out;
}

export function findSnap(ents: Entity[], p: Pt, tol: number): SnapPt | null {
  let best: SnapPt | null = null;
  let bestD = tol;
  const consider = (s: SnapPt) => {
    const d = dist(s.p, p);
    if (d <= bestD) {
      bestD = d;
      best = s;
    }
  };
  for (const e of ents) snapPoints(e).forEach(consider);
  for (const q of intersections(ents)) consider({ p: q, kind: 'int' });
  return best;
}

// ---------- 변형 ----------

export function translateEntity(e: Entity, d: Pt): Entity {
  const r = translateBody(e, d);
  return e.axis ? { ...r, axis: { a: add(e.axis.a, d), b: add(e.axis.b, d) } } : r;
}

function translateBody(e: Entity, d: Pt): Entity {
  const t = (p: Pt) => add(p, d);
  switch (e.type) {
    case 'line':
    case 'rect':
      return { ...e, a: t(e.a), b: t(e.b) };
    case 'polyline':
      return { ...e, pts: e.pts.map(t) };
    case 'circle':
    case 'arc':
      return { ...e, c: t(e.c) };
    case 'text':
      return { ...e, p: t(e.p) };
    case 'dim':
      return { ...e, a: t(e.a), b: t(e.b), pos: t(e.pos) };
    case 'rdim':
      return { ...e, c: t(e.c) };
    case 'gtol':
      return { ...e, p: t(e.p), ...(e.tip ? { tip: t(e.tip) } : {}) };
    case 'insert':
      return { ...e, p: t(e.p) };
  }
}

/**
 * 명령줄 좌표 입력 해석
 *  "100,50"   절대 좌표
 *  "@100,50"  직전 점 기준 상대 좌표
 *  "100<30"   직전 점 기준 길이<각도(도)  ("@" 생략 가능)
 *  "100"      직전 점에서 커서 방향으로 길이
 */
export function parseCoord(input: string, last: Pt | null, cursor: Pt): Pt | null {
  const s = input.trim().replace(/\s+/g, '');
  if (!s) return null;
  const rel = s.startsWith('@');
  const body = rel ? s.slice(1) : s;
  const num = (v: string) => (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(v) ? parseFloat(v) : NaN);
  if (body.includes('<')) {
    const [l, a] = body.split('<').map(num);
    if (isNaN(l) || isNaN(a)) return null;
    return polar(last ?? { x: 0, y: 0 }, l, (a * Math.PI) / 180);
  }
  if (body.includes(',')) {
    const [x, y] = body.split(',').map(num);
    if (isNaN(x) || isNaN(y)) return null;
    return rel && last ? { x: last.x + x, y: last.y + y } : rel ? { x, y } : { x, y };
  }
  const l = num(body);
  if (isNaN(l)) return null;
  if (!last) return null;
  const dir = norm(sub(cursor, last));
  return add(last, mul(dir, l));
}

/** 직교 모드: 직전 점 기준 수평/수직 중 가까운 쪽으로 */
export function ortho(last: Pt, p: Pt): Pt {
  return Math.abs(p.x - last.x) >= Math.abs(p.y - last.y) ? { x: p.x, y: last.y } : { x: last.x, y: p.y };
}

export function snapToGrid(p: Pt, step: number): Pt {
  return { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
}

// ---------- Ctrl 맞춤 ----------

/** 커서 가까이(tol 안)에 있는 도형 조각들 (치수, 글자 제외) */
function curvesNear(ents: Entity[], p: Pt, tol: number): Curve[] {
  const out: Curve[] = [];
  for (const e of ents) {
    if (e.type === 'dim' || e.type === 'rdim' || e.type === 'text' || e.type === 'gtol') continue;
    for (const c of curvesOf(e)) if (dist(p, curvePoint(c, curveParam(c, p))) <= tol) out.push(c);
  }
  return out;
}

/** Ctrl: 커서 근처 도형 위에서 가장 가까운 점 */
export function nearestSnap(ents: Entity[], p: Pt, tol: number): SnapPt | null {
  let best: SnapPt | null = null;
  for (const c of curvesNear(ents, p, tol)) {
    const q = curvePoint(c, curveParam(c, p));
    if (!best || dist(q, p) < dist(best.p, p)) best = { p: q, kind: 'near' };
  }
  return best;
}

/** Ctrl+Shift: 직전 점에서 수평 또는 수직으로 가다가 커서 근처 도형과 만나는 점 (커서에 가장 가까운 것) */
export function orthoSnap(ents: Entity[], last: Pt, p: Pt, tol: number): SnapPt | null {
  let best: SnapPt | null = null;
  const rays: Curve[] = [
    { k: 'seg', a: last, b: { x: last.x + 1, y: last.y } },
    { k: 'seg', a: last, b: { x: last.x, y: last.y + 1 } },
  ];
  for (const c of curvesNear(ents, p, tol)) {
    for (const ray of rays) {
      for (const t of intersectParams(ray, c, true)) {
        const q = curvePoint(ray, t);
        if (dist(q, last) < 1e-9) continue;
        if (!best || dist(q, p) < dist(best.p, p)) best = { p: q, kind: 'ortho' };
      }
    }
  }
  return best;
}

// ---------- 객체 스냅 추적 (OTRACK), 극좌표 추적 ----------

/** 추적선: 점 o 에서 각도 ang(라디안) 방향으로 뻗는 무한 직선 */
export interface TrackLine {
  o: Pt;
  ang: number;
}
export interface TrackSource {
  p: Pt;
  angles: number[];
}
export interface TrackResult {
  p: Pt;
  lines: TrackLine[];
  /** 거리 입력 기준: 이 점에서 dir 방향으로 */
  from: Pt;
  dir: Pt;
  /** 추적선이 도형과 만나는 점이면 true */
  hit?: boolean;
}

/** 각도 단위 inc(도)로 0~180 의 추적 각도 목록 (라디안). 추적선은 양쪽으로 뻗으므로 반 바퀴면 됨 */
export function trackAngles(inc: number): number[] {
  const out: number[] = [];
  for (let a = 0; a < 180 - 1e-9; a += inc) out.push((a * Math.PI) / 180);
  return out;
}

const lineDir = (l: TrackLine): Pt => ({ x: Math.cos(l.ang), y: Math.sin(l.ang) });

/** 두 무한 직선의 교점. 평행이면 null */
function crossLines(a: TrackLine, b: TrackLine): Pt | null {
  const d1 = lineDir(a);
  const d2 = lineDir(b);
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-9) return null;
  const w = sub(b.o, a.o);
  const t = (w.x * d2.y - w.y * d2.x) / den;
  return add(a.o, mul(d1, t));
}

/** 점 p 를 직선 l 에 수선의 발 */
function footOn(l: TrackLine, p: Pt): Pt {
  const d = lineDir(l);
  const t = (p.x - l.o.x) * d.x + (p.y - l.o.y) * d.y;
  return add(l.o, mul(d, t));
}

/** 직선 위 점 q 에 대한 거리 입력 방향: 기준점에서 q 쪽 */
function towards(l: TrackLine, q: Pt): { from: Pt; dir: Pt } {
  const d = lineDir(l);
  const t = (q.x - l.o.x) * d.x + (q.y - l.o.y) * d.y;
  return { from: l.o, dir: t >= 0 ? d : mul(d, -1) };
}

/**
 * 추적: 획득한 점(과 극좌표 기준점)에서 뻗는 추적선 중 커서 가까운(tol) 것에 맞춤.
 *  - 두 추적선이 커서 가까이서 만나면 그 교점
 *  - 추적선이 커서 근처 도형과 만나면 그 점
 *  - 아니면 추적선 위 가장 가까운 점
 * constraint 가 있으면(직교 모드의 직전 점 선) 그 선과 추적선의 교점만 봄
 */
export function trackSnap(ents: Entity[], sources: TrackSource[], p: Pt, tol: number, constraint?: TrackLine): TrackResult | null {
  const lines: TrackLine[] = sources.flatMap((s) => s.angles.map((ang) => ({ o: s.p, ang })));
  if (constraint) {
    let best: TrackResult | null = null;
    const q0 = footOn(constraint, p);
    for (const l of lines) {
      const x = crossLines(constraint, l);
      if (!x || dist(x, q0) > tol) continue;
      if (!best || dist(x, q0) < dist(best.p, q0)) best = { p: x, lines: [l], ...towards(constraint, x) };
    }
    return best;
  }
  const near = lines
    .map((l) => ({ l, q: footOn(l, p) }))
    .filter((c) => dist(c.q, p) <= tol)
    .sort((a, b) => dist(a.q, p) - dist(b.q, p));
  if (!near.length) return null;
  // 두 추적선의 교점
  let best: TrackResult | null = null;
  for (let i = 0; i < near.length; i++) {
    for (let j = i + 1; j < near.length; j++) {
      if (dist(near[i].l.o, near[j].l.o) < 1e-9) continue; // 같은 점의 두 선은 그 점 자신
      const x = crossLines(near[i].l, near[j].l);
      if (!x || dist(x, p) > tol * 1.5) continue;
      if (!best || dist(x, p) < dist(best.p, p)) best = { p: x, lines: [near[i].l, near[j].l], ...towards(near[i].l, x) };
    }
  }
  if (best) return best;
  const { l, q } = near[0];
  // 추적선이 도형과 만나는 점
  const d = lineDir(l);
  const ray: Curve = { k: 'seg', a: l.o, b: add(l.o, d) };
  let hit: Pt | null = null;
  for (const c of curvesNear(ents, q, tol)) {
    for (const t of intersectParams(ray, c, true)) {
      const x = curvePoint(ray, t);
      if (dist(x, q) <= tol && (!hit || dist(x, q) < dist(hit, q))) hit = x;
    }
  }
  if (hit) return { p: hit, lines: [l], ...towards(l, hit), hit: true };
  return { p: q, lines: [l], ...towards(l, q) };
}
