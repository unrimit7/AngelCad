// 도형을 선분/호 조각(Curve)으로 나눠 위치·교점·매개변수를 계산하는 기하 모듈
import type { Entity, Pt } from './model';
import { add, dist, dot, mid, mul, norm, perp, polar, sub } from './vec';

export const TAU = Math.PI * 2;
const EPS = 1e-9;

/** seg: a→b 선분. arc: 중심 c, 반지름 r, 시작각 st 에서 sw 만큼 (sw>0 반시계, sw<0 시계) */
export type Curve = { k: 'seg'; a: Pt; b: Pt } | { k: 'arc'; c: Pt; r: number; st: number; sw: number };

export const normAng = (a: number): number => ((a % TAU) + TAU) % TAU;
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const angOf = (c: Pt, p: Pt) => Math.atan2(p.y - c.y, p.x - c.x);

function cornersOf(a: Pt, b: Pt): Pt[] {
  return [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }];
}

/** 볼록값(bulge)이 있는 구간을 호로 변환. bulge = tan(중심각/4) */
export function bulgeCurve(a: Pt, b: Pt, bulge: number): Curve {
  if (Math.abs(bulge) < 1e-12 || dist(a, b) < 1e-12) return { k: 'seg', a, b };
  const sw = 4 * Math.atan(bulge);
  const chord = dist(a, b);
  const h = ((chord / 2) * (1 - bulge * bulge)) / (2 * bulge);
  const c = add(mid(a, b), mul(perp(norm(sub(b, a))), h));
  return { k: 'arc', c, r: dist(c, a), st: angOf(c, a), sw };
}

export const sweepBulge = (sw: number) => Math.tan(sw / 4);

/** 닫힌 경로인지 (자르기에서 매개변수가 한 바퀴 이어짐) */
export function isLoop(e: Entity): boolean {
  return e.type === 'circle' || e.type === 'rect' || (e.type === 'polyline' && e.closed && e.pts.length > 2);
}

/** 블록 삽입의 좌표 변환: 블록 좌표 → 도면 좌표. ang 은 방향 각도, flip 은 뒤집힘, k 는 배율 */
export function insertMap(e: Extract<Entity, { type: 'insert' }>) {
  const th = e.angle ?? 0, c = Math.cos(th), s = Math.sin(th), k = e.scale ?? 1, f = e.flip ? -k : k;
  return {
    p: (q: Pt): Pt => ({ x: e.p.x + f * q.x * c - k * q.y * s, y: e.p.y + f * q.x * s + k * q.y * c }),
    ang: (a: number) => (e.flip ? th + Math.PI - a : th + a),
    flip: !!e.flip,
    k,
  };
}

export function curvesOf(e: Entity): Curve[] {
  switch (e.type) {
    case 'insert': {
      const m = insertMap(e);
      return e.ents.flatMap(curvesOf).map((c): Curve => (c.k === 'seg' ? { k: 'seg', a: m.p(c.a), b: m.p(c.b) } : { k: 'arc', c: m.p(c.c), r: c.r * m.k, st: m.ang(c.st), sw: m.flip ? -c.sw : c.sw }));
    }
    case 'line':
      return [{ k: 'seg', a: e.a, b: e.b }];
    case 'rect': {
      const p = cornersOf(e.a, e.b);
      return p.map((q, i) => ({ k: 'seg', a: q, b: p[(i + 1) % 4] }) as Curve);
    }
    case 'polyline': {
      const out: Curve[] = [];
      const n = e.pts.length;
      const segs = e.closed && n > 2 ? n : n - 1;
      for (let i = 0; i < segs; i++) out.push(bulgeCurve(e.pts[i], e.pts[(i + 1) % n], e.bulges?.[i] ?? 0));
      return out;
    }
    case 'circle':
      return [{ k: 'arc', c: e.c, r: e.r, st: 0, sw: TAU }];
    case 'arc':
      return [{ k: 'arc', c: e.c, r: e.r, st: e.a0, sw: normAng(e.a1 - e.a0) || TAU }];
    default:
      return [];
  }
}

export function curvePoint(c: Curve, t: number): Pt {
  return c.k === 'seg' ? add(c.a, mul(sub(c.b, c.a), t)) : polar(c.c, c.r, c.st + c.sw * t);
}
export const curveStart = (c: Curve) => curvePoint(c, 0);
export const curveEnd = (c: Curve) => curvePoint(c, 1);

/** 호 위의 점 p 의 매개변수 (0..1 이 호 범위, 범위 밖이면 1 보다 큼. 0 ~ 2π/|sw|) */
function arcParam(c: Extract<Curve, { k: 'arc' }>, p: Pt): number {
  const phi = angOf(c.c, p);
  let d = c.sw >= 0 ? normAng(phi - c.st) : normAng(c.st - phi);
  if (TAU - d < 1e-9) d = 0;
  return d / Math.abs(c.sw);
}

/** 곡선 위에서 p 에 가장 가까운 점의 매개변수 (0..1) */
export function curveParam(c: Curve, p: Pt): number {
  if (c.k === 'seg') {
    const ab = sub(c.b, c.a);
    const l2 = dot(ab, ab);
    return l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, dot(sub(p, c.a), ab) / l2));
  }
  const t = arcParam(c, p);
  if (t <= 1) return t;
  // 범위 밖: 가까운 끝으로
  return dist(p, curveStart(c)) <= dist(p, curveEnd(c)) ? 0 : 1;
}

export function curveDist(c: Curve, p: Pt): number {
  return dist(p, curvePoint(c, curveParam(c, p)));
}

export function reverseCurve(c: Curve): Curve {
  return c.k === 'seg' ? { k: 'seg', a: c.b, b: c.a } : { ...c, st: c.st + c.sw, sw: -c.sw };
}

export function subCurve(c: Curve, t0: number, t1: number): Curve {
  if (c.k === 'seg') return { k: 'seg', a: curvePoint(c, t0), b: curvePoint(c, t1) };
  return { ...c, st: c.st + c.sw * t0, sw: c.sw * (t1 - t0) };
}

// ---------- 무한 직선 / 원 사이의 교점 (범위 확인 전) ----------

function rawPoints(A: Curve, B: Curve): Pt[] {
  if (A.k === 'seg' && B.k === 'seg') {
    const r = sub(A.b, A.a);
    const s = sub(B.b, B.a);
    const den = cross(r, s);
    if (Math.abs(den) < 1e-12) return [];
    const t = cross(sub(B.a, A.a), s) / den;
    return [add(A.a, mul(r, t))];
  }
  if (A.k === 'seg' && B.k === 'arc') return lineCircle(A.a, A.b, B.c, B.r);
  if (A.k === 'arc' && B.k === 'seg') return lineCircle(B.a, B.b, A.c, A.r);
  const a = A as Extract<Curve, { k: 'arc' }>;
  const b = B as Extract<Curve, { k: 'arc' }>;
  return circleCircle(a.c, a.r, b.c, b.r);
}

function lineCircle(a: Pt, b: Pt, c: Pt, r: number): Pt[] {
  const d = sub(b, a);
  const f = sub(a, c);
  const A = dot(d, d);
  if (A < 1e-12) return [];
  const B = 2 * dot(f, d);
  const C = dot(f, f) - r * r;
  let disc = B * B - 4 * A * C;
  if (disc < -1e-9 * A * r * r) return [];
  disc = Math.max(0, disc);
  const sq = Math.sqrt(disc);
  const ts = sq < 1e-12 ? [-B / (2 * A)] : [(-B - sq) / (2 * A), (-B + sq) / (2 * A)];
  return ts.map((t) => add(a, mul(d, t)));
}

function circleCircle(c1: Pt, r1: number, c2: Pt, r2: number): Pt[] {
  const d = dist(c1, c2);
  if (d < 1e-12 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const u = norm(sub(c2, c1));
  const p = add(c1, mul(u, a));
  if (h < 1e-9) return [p];
  const n = perp(u);
  return [add(p, mul(n, h)), add(p, mul(n, -h))];
}

/** 곡선 위의 점 p 의 매개변수 (범위 제한 없음, 선분은 무한 직선 기준) */
function freeParam(c: Curve, p: Pt): number {
  if (c.k === 'seg') {
    const ab = sub(c.b, c.a);
    return dot(sub(p, c.a), ab) / dot(ab, ab);
  }
  return arcParam(c, p);
}

/**
 * A 와 B 의 교점들의 A 위 매개변수. extendA 이면 A 를 무한 직선/원 전체로 보고 범위 밖 값도 돌려준다.
 */
export function intersectParams(A: Curve, B: Curve, extendA = false): number[] {
  const out: number[] = [];
  for (const p of rawPoints(A, B)) {
    const u = freeParam(B, p);
    if (u < -EPS * 1e3 || u > 1 + 1e-7) continue;
    const t = freeParam(A, p);
    if (!extendA && (t < -1e-7 || t > 1 + 1e-7)) continue;
    out.push(extendA ? t : Math.max(0, Math.min(1, t)));
  }
  return out;
}

export function intersectPoints(A: Curve, B: Curve): Pt[] {
  return intersectParams(A, B).map((t) => curvePoint(A, t));
}

/** 두 곡선의 (연장한) 교점 중 near 에 가장 가까운 것 */
export function nearestRawPoint(A: Curve, B: Curve, near: Pt): Pt | null {
  let best: Pt | null = null;
  for (const p of rawPoints(A, B)) if (!best || dist(p, near) < dist(best, near)) best = p;
  return best;
}

/** 곡선 목록을 점 목록으로 (호는 잘게 나눔) */
export function tessellate(curves: Curve[], closed: boolean): Pt[] {
  const out: Pt[] = [];
  curves.forEach((c, i) => {
    if (i === 0) out.push(curveStart(c));
    if (c.k === 'arc') {
      const n = Math.max(4, Math.ceil(Math.abs(c.sw) / (TAU / 96)));
      for (let k = 1; k <= n; k++) out.push(curvePoint(c, k / n));
    } else out.push(c.b);
  });
  if (closed && out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-9) out.pop();
  return out;
}

/** 이어진 곡선 목록을 연속선 데이터(점, 볼록값)로 */
export function curvesToPoly(curves: Curve[], closed: boolean): { pts: Pt[]; bulges?: number[] } {
  const pts = curves.map(curveStart);
  if (!closed) pts.push(curveEnd(curves[curves.length - 1]));
  const bulges = curves.map((c) => (c.k === 'arc' ? sweepBulge(c.sw) : 0));
  if (!closed) bulges.push(0);
  return bulges.some((b) => b !== 0) ? { pts, bulges } : { pts };
}

export { cross };
