// 수정 명령의 계산: 호 만들기, 자르기, 연장, 간격띄우기, 모깎기, 회전, 대칭, 확대/축소, 분해, 결합
import { cloneEntity, newId, styleOf, type ArcEnt, type DimStyle, type Entity, type LineEnt, type PolylineEnt, type Pt } from './model';
import { add, dist, dot, mul, norm, perp, sub } from './vec';
import {
  cross, curveDist, insertMap, curveEnd, curveParam, curvePoint, curveStart, curvesOf, curvesToPoly, intersectParams, isLoop,
  nearestRawPoint, normAng, reverseCurve, subCurve, sweepBulge, TAU, type Curve,
} from './curve';
import { entityPrims, shapePts } from './geom';

const EPS = 1e-7;
const angOf = (c: Pt, p: Pt) => Math.atan2(p.y - c.y, p.x - c.x);
const keep3D = (e: Entity) => ({ ...styleOf(e), ...(e.height !== undefined ? { height: e.height } : {}), ...(e.elevation !== undefined ? { elevation: e.elevation } : {}),
  ...(e.solidOp ? { solidOp: e.solidOp } : {}), ...(e.revolve ? { revolve: e.revolve } : {}), ...(e.revolveDown ? { revolveDown: e.revolveDown } : {}), ...(e.sphere ? { sphere: e.sphere } : {}), ...(e.ballHeight ? { ballHeight: e.ballHeight } : {}), ...(e.tilt ? { tilt: e.tilt, tiltDir: e.tiltDir ?? 0 } : {}), ...(e.axis ? { axis: e.axis } : {}),
  ...(e.edgeTop ? { edgeTop: e.edgeTop } : {}), ...(e.edgeBottom ? { edgeBottom: e.edgeBottom } : {}), ...(e.edgeKind ? { edgeKind: e.edgeKind } : {}),
  ...(e.cutTargets ? { cutTargets: [...e.cutTargets] } : {}), ...(e.shell ? { shell: e.shell } : {}), ...(e.shellOpen ? { shellOpen: e.shellOpen } : {}) });

/** 자르기/연장의 경계가 되는 도형 (치수, 글자 제외) */
const isGeom = (e: Entity) => e.type === 'line' || e.type === 'polyline' || e.type === 'rect' || e.type === 'circle' || e.type === 'arc';

// ---------------- 호 ----------------

/** 세 점을 지나는 호 (시작 → 둘째 → 끝) */
export function arc3(p1: Pt, p2: Pt, p3: Pt): ArcEnt | null {
  const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-9) return null;
  const s1 = p1.x * p1.x + p1.y * p1.y, s2 = p2.x * p2.x + p2.y * p2.y, s3 = p3.x * p3.x + p3.y * p3.y;
  const c = {
    x: (s1 * (p2.y - p3.y) + s2 * (p3.y - p1.y) + s3 * (p1.y - p2.y)) / d,
    y: (s1 * (p3.x - p2.x) + s2 * (p1.x - p3.x) + s3 * (p2.x - p1.x)) / d,
  };
  const ccw = cross(sub(p2, p1), sub(p3, p1)) > 0;
  const [a, b] = ccw ? [p1, p3] : [p3, p1];
  return { id: newId(), type: 'arc', c, r: dist(c, p1), a0: angOf(c, a), a1: angOf(c, b) };
}

/** 중심, 시작점, 끝점(방향)으로 반시계 호 */
export function arcCSE(c: Pt, s: Pt, e: Pt): ArcEnt | null {
  const r = dist(c, s);
  if (r < 1e-9 || dist(c, e) < 1e-9) return null;
  return { id: newId(), type: 'arc', c, r, a0: angOf(c, s), a1: angOf(c, e) };
}

// ---------------- 공통: 도형 위의 위치 ----------------

/** 도형에서 p 에 가장 가까운 조각의 번호와 그 안의 매개변수 */
export function pickOn(e: Entity, p: Pt): { i: number; t: number; d: number } | null {
  let best: { i: number; t: number; d: number } | null = null;
  curvesOf(e).forEach((c, i) => {
    const t = curveParam(c, p);
    const d = dist(p, curvePoint(c, t));
    if (!best || d < best.d) best = { i, t, d };
  });
  return best;
}

/** 경로의 일부 [s, e] (전체 매개변수: 조각 번호 + 조각 안 매개변수) */
function subPath(cs: Curve[], s: number, e: number): Curve[] {
  const n = cs.length;
  const out: Curve[] = [];
  for (let idx = Math.floor(s); idx < Math.ceil(e - 1e-12); idx++) {
    const t0 = Math.max(s - idx, 0);
    const t1 = Math.min(e - idx, 1);
    if (t1 - t0 > 1e-9) out.push(subCurve(cs[((idx % n) + n) % n], t0, t1));
  }
  return out;
}

/** 잘린 조각들을 원래 도형 종류에 맞는 새 도형으로 */
function fromPieces(orig: Entity, pieces: Curve[]): Entity | null {
  if (!pieces.length) return null;
  const first = curveStart(pieces[0]);
  const last = curveEnd(pieces[pieces.length - 1]);
  const st = styleOf(orig);
  if (orig.type === 'line') return { id: newId(), type: 'line', a: first, b: last, ...st };
  if (orig.type === 'circle' || orig.type === 'arc') {
    const c = pieces[0] as Extract<Curve, { k: 'arc' }>;
    return { id: newId(), type: 'arc', c: c.c, r: c.r, a0: angOf(c.c, first), a1: angOf(c.c, last), ...st };
  }
  return { id: newId(), type: 'polyline', ...curvesToPoly(pieces, false), closed: false, ...st };
}

// ---------------- 자르기 ----------------

/**
 * 빠른 자르기 (AutoCAD 의 빠른 모드): 다른 모든 도형을 경계로 보고, 클릭한 부분을 잘라낸다.
 * 반환: 대신 넣을 도형 목록 ([] 이면 삭제), null 이면 자를 수 없음
 */
export function trimEntity(all: Entity[], target: Entity, pick: Pt): Entity[] | null {
  if (!isGeom(target)) return null;
  const cs = curvesOf(target);
  const n = cs.length;
  const cutters = all.filter((e) => e.id !== target.id && isGeom(e)).flatMap(curvesOf);
  const Ts: number[] = [];
  cs.forEach((c, i) => {
    for (const k of cutters) for (const t of intersectParams(c, k)) Ts.push(i + t);
  });
  const at = pickOn(target, pick);
  if (!at) return null;
  const Tp = at.i + at.t;
  const loop = isLoop(target);
  const uniq = [...new Set(Ts.map((t) => Math.round((loop ? ((t % n) + n) % n : t) * 1e9) / 1e9))].sort((a, b) => a - b);
  if (!loop) {
    const inner = uniq.filter((t) => t > EPS && t < n - EPS);
    const lo = [...inner].reverse().find((t) => t < Tp - EPS);
    const hi = inner.find((t) => t > Tp + EPS);
    if (lo === undefined && hi === undefined) return [];
    const out: Entity[] = [];
    if (lo !== undefined) out.push(fromPieces(target, subPath(cs, 0, lo))!);
    if (hi !== undefined) out.push(fromPieces(target, subPath(cs, hi, n))!);
    return out.filter(Boolean);
  }
  if (uniq.length === 0) return [];
  if (uniq.length === 1) return null;
  const lo = [...uniq].reverse().find((t) => t < Tp - EPS) ?? uniq[uniq.length - 1];
  const hi = uniq.find((t) => t > Tp + EPS) ?? uniq[0];
  const end = lo <= hi ? lo + n : lo;
  const piece = fromPieces(target, subPath(cs, hi, end));
  return piece ? [piece] : [];
}

// ---------------- 연장 ----------------

/** 클릭한 쪽 끝을 가장 가까운 경계까지 늘인다 (선, 호, 열린 연속선) */
export function extendEntity(all: Entity[], target: Entity, pick: Pt): Entity | null {
  const bounds = all.filter((e) => e.id !== target.id && isGeom(e)).flatMap(curvesOf);
  /** 곡선 c 의 끝(매개변수 1) 너머로 가장 가까운 경계 교점의 매개변수 */
  const reach = (c: Curve): number | null => {
    let best: number | null = null;
    const limit = c.k === 'arc' ? TAU / Math.abs(c.sw) : Infinity;
    for (const b of bounds) for (const t of intersectParams(c, b, true)) if (t > 1 + EPS && t < limit && (best === null || t < best)) best = t;
    return best;
  };
  if (target.type === 'line') {
    const atB = dist(pick, target.b) <= dist(pick, target.a);
    const c: Curve = atB ? { k: 'seg', a: target.a, b: target.b } : { k: 'seg', a: target.b, b: target.a };
    const t = reach(c);
    if (t === null) return null;
    const p = curvePoint(c, t);
    return atB ? { ...target, b: p } : { ...target, a: p };
  }
  if (target.type === 'arc') {
    const [c0] = curvesOf(target) as Extract<Curve, { k: 'arc' }>[];
    const atEnd = dist(pick, curveEnd(c0)) <= dist(pick, curveStart(c0));
    const c = atEnd ? c0 : (reverseCurve(c0) as Extract<Curve, { k: 'arc' }>);
    const t = reach(c);
    if (t === null) return null;
    const a = c.st + c.sw * t;
    return atEnd ? { ...target, a1: a } : { ...target, a0: a };
  }
  if (target.type === 'polyline' && !target.closed && target.pts.length >= 2) {
    const cs = curvesOf(target);
    const atEnd = dist(pick, target.pts[target.pts.length - 1]) <= dist(pick, target.pts[0]);
    const seg = atEnd ? cs[cs.length - 1] : reverseCurve(cs[0]);
    const t = reach(seg);
    if (t === null) return null;
    const ext = subCurve(seg, 0, t);
    const pts = [...target.pts];
    const bulges = target.bulges ? [...target.bulges] : undefined;
    const bulge = ext.k === 'arc' ? sweepBulge(ext.sw) : 0;
    if (atEnd) {
      pts[pts.length - 1] = curveEnd(ext);
      if (bulges) bulges[pts.length - 2] = bulge;
    } else {
      pts[0] = curveEnd(ext);
      if (bulges) bulges[0] = -bulge; // 반대 방향으로 계산했으므로 부호 반전
    }
    return { ...target, pts, ...(bulges ? { bulges } : {}) };
  }
  return null;
}

// ---------------- 간격띄우기 ----------------

function offsetCurve(c: Curve, ds: number): Curve | null {
  if (c.k === 'seg') {
    const n = mul(perp(norm(sub(c.b, c.a))), ds);
    return { k: 'seg', a: add(c.a, n), b: add(c.b, n) };
  }
  const r = c.r - ds * Math.sign(c.sw);
  return r > 1e-9 ? { ...c, r } : null;
}

function insidePoly(pts: Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function signedArea(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += cross(pts[i], pts[(i + 1) % pts.length]);
  return s / 2;
}

/** 거리 d 만큼, side 점이 있는 쪽으로 평행한 새 도형 */
export function offsetEntity(e: Entity, d: number, side: Pt): Entity | null {
  if (d <= 0) return null;
  switch (e.type) {
    case 'line': {
      const s = Math.sign(cross(sub(e.b, e.a), sub(side, e.a))) || 1;
      const n = mul(perp(norm(sub(e.b, e.a))), d * s);
      return { id: newId(), type: 'line', a: add(e.a, n), b: add(e.b, n), ...styleOf(e) };
    }
    case 'circle': {
      const r = dist(side, e.c) < e.r ? e.r - d : e.r + d;
      return r > 1e-9 ? { ...e, id: newId(), r } : null;
    }
    case 'arc': {
      const r = dist(side, e.c) < e.r ? e.r - d : e.r + d;
      return r > 1e-9 ? { ...e, id: newId(), r } : null;
    }
    case 'rect': {
      const x0 = Math.min(e.a.x, e.b.x), x1 = Math.max(e.a.x, e.b.x), y0 = Math.min(e.a.y, e.b.y), y1 = Math.max(e.a.y, e.b.y);
      const inside = side.x > x0 && side.x < x1 && side.y > y0 && side.y < y1;
      const k = inside ? -d : d;
      if (x1 - x0 + 2 * k <= 1e-9 || y1 - y0 + 2 * k <= 1e-9) return null;
      return { ...e, id: newId(), a: { x: x0 - k, y: y0 - k }, b: { x: x1 + k, y: y1 + k } };
    }
    case 'polyline':
      return offsetPolyline(e, d, side);
    default:
      return null;
  }
}

function offsetPolyline(e: PolylineEnt, d: number, side: Pt): PolylineEnt | null {
  const cs = curvesOf(e);
  if (!cs.length) return null;
  const closed = isLoop(e);
  let ds: number;
  if (closed) {
    const pts = shapePts(e);
    const leftIsIn = signedArea(pts) > 0;
    ds = insidePoly(pts, side) === leftIsIn ? d : -d;
  } else {
    const at = pickOn(e, side)!;
    const c = cs[at.i];
    let left: boolean;
    if (c.k === 'seg') left = cross(sub(c.b, c.a), sub(side, c.a)) > 0;
    else left = dist(side, c.c) < c.r === c.sw > 0;
    ds = left ? d : -d;
  }
  const offs: Curve[] = [];
  for (const c of cs) {
    const o = offsetCurve(c, ds);
    if (!o) return null;
    offs.push(o);
  }
  const n = offs.length;
  // 이웃 조각의 이음점: 연장선의 교점 (평행/접선이면 다음 조각의 시작점)
  const joint = (a: Curve, b: Curve): Pt => {
    const s = curveStart(b);
    const p = nearestRawPoint(a, b, s);
    return p && dist(p, s) < Math.max(d * 10, 1) ? p : s;
  };
  const verts: Pt[] = [];
  if (closed) for (let i = 0; i < n; i++) verts.push(joint(offs[(i - 1 + n) % n], offs[i]));
  else {
    verts.push(curveStart(offs[0]));
    for (let i = 1; i < n; i++) verts.push(joint(offs[i - 1], offs[i]));
    verts.push(curveEnd(offs[n - 1]));
  }
  const bulges = offs.map((c, i) => {
    if (c.k !== 'arc') return 0;
    const p0 = verts[i], p1 = verts[(i + 1) % verts.length];
    const a0 = angOf(c.c, p0), a1 = angOf(c.c, p1);
    const sw = c.sw > 0 ? normAng(a1 - a0) : -normAng(a0 - a1);
    return sweepBulge(sw);
  });
  if (!closed) bulges.push(0);
  const has = bulges.some((b) => b !== 0);
  return { ...e, id: newId(), pts: verts, closed: e.closed, ...(has ? { bulges } : { bulges: undefined }) };
}

// ---------------- 회전 / 대칭 / 확대·축소 ----------------

export interface Xform {
  p: (q: Pt) => Pt;
  /** 방향 각도의 변환 */
  ang: (a: number) => number;
  flip: boolean;
  /** 크기 배율. 없으면 1 */
  k?: number;
  /** 배율의 높이 기준 (이 z 는 그대로). 없으면 0 */
  z0?: number;
}

export function rotation(base: Pt, th: number): Xform {
  const c = Math.cos(th), s = Math.sin(th);
  return {
    p: (q) => ({ x: base.x + (q.x - base.x) * c - (q.y - base.y) * s, y: base.y + (q.x - base.x) * s + (q.y - base.y) * c }),
    ang: (a) => a + th,
    flip: false,
  };
}

export function mirror(p1: Pt, p2: Pt): Xform {
  const u = norm(sub(p2, p1));
  const phi = Math.atan2(u.y, u.x);
  return {
    p: (q) => {
      const v = sub(q, p1);
      return sub(add(p1, mul(u, 2 * dot(v, u))), v);
    },
    ang: (a) => 2 * phi - a,
    flip: true,
  };
}

/** base 를 기준으로 k 배. 3D 는 높이 z0 을 기준으로 z 방향도 같은 비율 */
export function scaling(base: Pt, k: number, z0 = 0): Xform {
  return { p: (q) => add(base, mul(sub(q, base), k)), ang: (a) => a, flip: false, k, z0 };
}

/** 비율 입력: 2, 0.5, 1/2. 0 보다 큰 수가 아니면 null */
export function parseRatio(s: string): number | null {
  const m = /^(\d+\.?\d*|\.\d+)(?:\/(\d+\.?\d*|\.\d+))?$/.exec(s.trim());
  const k = m ? parseFloat(m[1]) / parseFloat(m[2] ?? '1') : NaN;
  return isFinite(k) && k > 0 ? k : null;
}

/** 길이인 3D 속성 (배율을 곱함) */
const LEN3D = ['height', 'ballHeight', 'edgeTop', 'edgeBottom', 'shell'] as const;

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

export function transformEntity(e: Entity, x: Xform): Entity {
  const r = transformBody(e, x);
  // 기울이는 방향도 도형과 함께 돌리거나 뒤집음
  if (e.tilt) r.tiltDir = (((x.ang(((e.tiltDir ?? 0) * Math.PI) / 180) * 180) / Math.PI) % 360 + 360) % 360;
  const k = x.k ?? 1;
  if (k !== 1) {
    const z0 = x.z0 ?? 0;
    for (const f of LEN3D) if (e[f] !== undefined) r[f] = e[f] * k;
    if (e.elevation !== undefined) r.elevation = z0 + (e.elevation - z0) * k;
  }
  return e.axis ? { ...r, axis: { a: x.p(e.axis.a), b: x.p(e.axis.b) } } : r;
}

function transformBody(e: Entity, x: Xform): Entity {
  const P = x.p, k = x.k ?? 1;
  switch (e.type) {
    case 'line':
      return { ...e, a: P(e.a), b: P(e.b) };
    case 'rect': {
      const A = P(e.a), B = P(e.b), C = P({ x: e.b.x, y: e.a.y });
      const aligned = (near(C.x, B.x) && near(C.y, A.y)) || (near(C.x, A.x) && near(C.y, B.y));
      if (aligned) return { ...e, a: A, b: B };
      const corners = [e.a, { x: e.b.x, y: e.a.y }, e.b, { x: e.a.x, y: e.b.y }].map(P);
      return { id: e.id, type: 'polyline', pts: corners, closed: true, ...keep3D(e) };
    }
    case 'polyline':
      return { ...e, pts: e.pts.map(P), ...(e.bulges ? { bulges: x.flip ? e.bulges.map((b) => -b) : [...e.bulges] } : {}) };
    case 'circle':
      return { ...e, c: P(e.c), r: e.r * k };
    case 'arc':
      return x.flip ? { ...e, c: P(e.c), r: e.r * k, a0: x.ang(e.a1), a1: x.ang(e.a0) } : { ...e, c: P(e.c), r: e.r * k, a0: x.ang(e.a0), a1: x.ang(e.a1) };
    case 'text':
      // 대칭일 때 글자는 뒤집지 않고 위치만 옮김 (AutoCAD MIRRTEXT=0)
      return x.flip ? { ...e, p: P(e.p), size: e.size * k } : { ...e, p: P(e.p), size: e.size * k, angle: x.ang(e.angle ?? 0) };
    case 'dim': {
      let kind = e.kind;
      if (kind !== 'aligned') {
        const a = normAng(x.ang(kind === 'horizontal' ? 0 : Math.PI / 2)) % Math.PI;
        kind = near(a, 0) || near(a, Math.PI) ? 'horizontal' : near(a, Math.PI / 2) ? 'vertical' : 'aligned';
      }
      return { ...e, kind, a: P(e.a), b: P(e.b), pos: P(e.pos) };
    }
    case 'rdim':
      return { ...e, c: P(e.c), r: e.r * k, angle: x.ang(e.angle) };
    case 'gtol':
      // 기하공차 틀은 늘 가로로 (위치와 지시선 끝만 옮김)
      return { ...e, p: P(e.p), ...(e.tip ? { tip: P(e.tip) } : {}) };
    case 'insert': {
      // 블록 x 축 방향을 옮긴 뒤, 뒤집힘이 바뀌었으면 각도를 그만큼 보정
      const th = e.angle ?? 0;
      const d = x.ang(e.flip ? th + Math.PI : th);
      const flip = !!e.flip !== x.flip;
      const angle = normAng(flip ? d - Math.PI : d);
      return { ...e, p: P(e.p), angle, flip: flip || undefined, ...(k !== 1 ? { scale: (e.scale ?? 1) * k } : {}) };
    }
  }
}

// ---------------- 분해 ----------------

/** 도형을 선/호/글자로 쪼갬. 쪼갤 수 없으면 null */
export function explodeEntity(e: Entity, st: DimStyle): Entity[] | null {
  if (e.type === 'rect' || e.type === 'polyline') {
    return curvesOf(e).map((c) =>
      c.k === 'seg'
        ? ({ id: newId(), type: 'line', a: c.a, b: c.b, ...styleOf(e) } as Entity)
        : ({ id: newId(), type: 'arc', c: c.c, r: c.r, a0: c.sw > 0 ? c.st : c.st + c.sw, a1: c.sw > 0 ? c.st + c.sw : c.st, ...styleOf(e) } as Entity),
    );
  }
  if (e.type === 'insert') {
    // 블록 안 도형을 도면 좌표로 (원래 레이어/색 그대로, 새 id)
    const m = insertMap(e);
    return e.ents.map((c) => ({ ...transformEntity(cloneEntity(c), m), id: newId() }));
  }
  if (e.type === 'dim' || e.type === 'rdim' || e.type === 'gtol') {
    return entityPrims(e, st).map((p): Entity => {
      const s = styleOf(e);
      if (p.kind === 'seg') return { id: newId(), type: 'line', a: p.a, b: p.b, ...s };
      if (p.kind === 'circle') return { id: newId(), type: 'circle', c: p.c, r: p.r, ...s };
      if (p.kind === 'poly') return { id: newId(), type: 'polyline', pts: p.pts, closed: p.closed, ...s };
      return { id: newId(), type: 'text', p: p.p, text: p.text, size: p.size, angle: p.angle, align: p.align, ...(p.valign ? { valign: p.valign } : {}), ...s };
    });
  }
  return null;
}

// ---------------- 결합 ----------------

/** 끝점이 맞닿은 선/호/열린 연속선을 하나의 연속선으로. remove: 없앨 id, add: 새 도형 */
export function joinEntities(ents: Entity[], tol = 1e-4): { remove: string[]; add: Entity[] } {
  type Chain = { ids: string[]; cs: Curve[] };
  const pool: Chain[] = ents
    .filter((e) => e.type === 'line' || e.type === 'arc' || (e.type === 'polyline' && !e.closed))
    .map((e) => ({ ids: [e.id], cs: curvesOf(e) }))
    .filter((c) => c.cs.length);
  const rev = (cs: Curve[]) => [...cs].reverse().map(reverseCurve);
  const S = (ch: Chain) => curveStart(ch.cs[0]);
  const E = (ch: Chain) => curveEnd(ch.cs[ch.cs.length - 1]);
  const out: { remove: string[]; add: Entity[] } = { remove: [], add: [] };
  while (pool.length) {
    const ch = pool.shift()!;
    let grew = true;
    while (grew) {
      grew = false;
      if (dist(S(ch), E(ch)) < tol && ch.cs.length > 1) break; // 이미 닫힘
      for (let i = 0; i < pool.length; i++) {
        const o = pool[i];
        let add: Curve[] | null = null;
        let front = false;
        if (dist(E(ch), S(o)) < tol) add = o.cs;
        else if (dist(E(ch), E(o)) < tol) add = rev(o.cs);
        else if (dist(S(ch), E(o)) < tol) { add = o.cs; front = true; }
        else if (dist(S(ch), S(o)) < tol) { add = rev(o.cs); front = true; }
        if (!add) continue;
        ch.cs = front ? [...add, ...ch.cs] : [...ch.cs, ...add];
        ch.ids.push(...o.ids);
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ch.ids.length < 2) continue;
    out.remove.push(...ch.ids);
    const closed = dist(S(ch), E(ch)) < tol;
    const allSeg = ch.cs.every((c) => c.k === 'seg');
    const collinear =
      allSeg && ch.cs.every((c) => Math.abs(cross(norm(sub(curveEnd(c), curveStart(c))), norm(sub(E(ch), S(ch))))) < 1e-9);
    const st = styleOf(ents.find((e) => e.id === ch.ids[0])!);
    if (!closed && collinear) out.add.push({ id: newId(), type: 'line', a: S(ch), b: E(ch), ...st } as LineEnt);
    else out.add.push({ id: newId(), type: 'polyline', ...curvesToPoly(ch.cs, closed), closed, ...st });
  }
  return out;
}

// ---------------- 모깎기 ----------------

function lineDir(l: LineEnt, pick: Pt, X: Pt): { keep: Pt; u: Pt; keepIsA: boolean } {
  const ab = norm(sub(l.b, l.a));
  const pp = add(l.a, mul(ab, dot(sub(pick, l.a), ab))); // 클릭점을 직선에 내린 점
  let u = norm(sub(pp, X));
  if (dist(pp, X) < 1e-9) u = dist(l.a, X) > dist(l.b, X) ? norm(sub(l.a, X)) : norm(sub(l.b, X));
  const keepIsA = dot(sub(l.a, X), u) >= dot(sub(l.b, X), u);
  return { keep: keepIsA ? l.a : l.b, u, keepIsA };
}

function cornerArc(X: Pt, u1: Pt, u2: Pt, r: number): { T1: Pt; T2: Pt; c: Pt; t: number; phi: number } | string {
  const phi = Math.acos(Math.max(-1, Math.min(1, dot(u1, u2))));
  if (phi < 1e-6 || Math.PI - phi < 1e-6) return '두 선이 나란해서 모깎기를 할 수 없어요';
  const t = r / Math.tan(phi / 2);
  const c = add(X, mul(norm(add(u1, u2)), r / Math.sin(phi / 2)));
  return { T1: add(X, mul(u1, t)), T2: add(X, mul(u2, t)), c, t, phi };
}

/** 두 선 모깎기. r=0 이면 모서리만 맞춤. 반환: 바뀐 두 선과 (있으면) 호, 또는 오류 문구 */
export function filletLines(l1: LineEnt, p1: Pt, l2: LineEnt, p2: Pt, r: number): { l1: LineEnt; l2: LineEnt; arc: ArcEnt | null } | string {
  const X = nearestRawPoint({ k: 'seg', a: l1.a, b: l1.b }, { k: 'seg', a: l2.a, b: l2.b }, p1);
  if (!X) return '두 선이 나란해서 모깎기를 할 수 없어요';
  const d1 = lineDir(l1, p1, X);
  const d2 = lineDir(l2, p2, X);
  const set = (l: LineEnt, d: { keepIsA: boolean }, p: Pt): LineEnt => (d.keepIsA ? { ...l, b: p } : { ...l, a: p });
  if (r <= 0) return { l1: set(l1, d1, X), l2: set(l2, d2, X), arc: null };
  const k = cornerArc(X, d1.u, d2.u, r);
  if (typeof k === 'string') return k;
  if (k.t > dist(d1.keep, X) + 1e-9 || k.t > dist(d2.keep, X) + 1e-9) return '반지름이 너무 커요';
  const a1 = angOf(k.c, k.T1), a2 = angOf(k.c, k.T2);
  const [a0, b0] = normAng(a2 - a1) < Math.PI ? [a1, a2] : [a2, a1];
  return { l1: set(l1, d1, k.T1), l2: set(l2, d2, k.T2), arc: { id: newId(), type: 'arc', c: k.c, r, a0, a1: b0, ...styleOf(l1) } };
}

/** 사각형이면 닫힌 연속선으로 */
export function asPolyline(e: Entity): PolylineEnt | null {
  if (e.type === 'polyline') return { ...e, pts: [...e.pts], ...(e.bulges ? { bulges: [...e.bulges] } : {}) };
  if (e.type === 'rect') {
    return { id: e.id, type: 'polyline', pts: [e.a, { x: e.b.x, y: e.a.y }, e.b, { x: e.a.x, y: e.b.y }], closed: true, ...keep3D(e) };
  }
  return null;
}

/** 연속선의 꼭짓점 i 를 반지름 r 로 둥글게. 못 하면 오류 문구 */
export function filletVertex(e: PolylineEnt, i: number, r: number): PolylineEnt | string {
  const n = e.pts.length;
  const closed = e.closed && n > 2;
  if (!closed && (i <= 0 || i >= n - 1)) return '연속선의 끝점은 모깎기할 수 없어요';
  const bulges = e.bulges ? [...e.bulges] : new Array(n).fill(0);
  while (bulges.length < n) bulges.push(0);
  const ip = (i - 1 + n) % n, inx = (i + 1) % n;
  if (bulges[ip] || bulges[i]) return '호가 있는 모서리는 모깎기할 수 없어요';
  const X = e.pts[i], P = e.pts[ip], N = e.pts[inx];
  if (r <= 0) return '반지름이 0 이에요. R 을 입력해 반지름을 정하세요';
  const k = cornerArc(X, norm(sub(P, X)), norm(sub(N, X)), r);
  if (typeof k === 'string') return k;
  if (k.t > dist(P, X) + 1e-9 || k.t > dist(N, X) + 1e-9) return '반지름이 너무 커요';
  const turn = cross(sub(X, P), sub(N, X));
  const bT = sweepBulge((Math.PI - k.phi) * Math.sign(turn));
  const pts = [...e.pts];
  pts.splice(i, 1, k.T1, k.T2);
  bulges.splice(i, 1, bT, bulges[i]);
  return { ...e, pts, bulges };
}

/** 연속선(또는 사각형)의 모든 모서리를 둥글게. 반환: 새 연속선과 둥글게 한 개수 */
export function filletAll(e: Entity, r: number): { pl: PolylineEnt; count: number } | null {
  let pl = asPolyline(e);
  if (!pl) return null;
  let count = 0;
  for (let i = pl.pts.length - 1; i >= 0; i--) {
    const res = filletVertex(pl, i, r);
    if (typeof res !== 'string') {
      pl = res;
      count++;
    }
  }
  return { pl, count };
}

/** 같은 연속선의 두 조각이 이웃이면 그 사이 꼭짓점 번호 */
export function sharedVertex(e: PolylineEnt, s1: number, s2: number): number | null {
  const segs = curvesOf(e).length;
  const closed = e.closed && e.pts.length > 2;
  if (s2 === s1 + 1 || (closed && s2 === 0 && s1 === segs - 1)) return s2;
  if (s1 === s2 + 1 || (closed && s1 === 0 && s2 === segs - 1)) return s1;
  return null;
}

export { curveDist };

/** 여러 3D 도형의 바닥 Z: 합치기(살) 도형 중 가장 낮은 값 (살이 없으면 빼기 도형 중) */
export function baseElevation(es: Entity[]): number {
  const body = es.filter((e) => e.solidOp !== 'cut');
  const use = body.length ? body : es;
  return use.length ? Math.min(...use.map((e) => e.elevation ?? 0)) : 0;
}

/** 바닥 Z 를 v 로: 가장 낮은 도형이 v 가 되도록 모두 같은 만큼 옮김 (도형끼리 높이 차는 그대로) */
export function setBaseElevation(es: Entity[], v: number): void {
  const d = v - baseElevation(es);
  for (const e of es) e.elevation = (e.elevation ?? 0) + d;
}
