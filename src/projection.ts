// 3D 솔리드 메시에서 6방향 정투상도(외형선, 숨은선)를 만들어 2D 도형으로 배치한다 (제3각법)
import type { SolidMesh } from './solid';
import type { CadDoc, Entity, Pt, SectionSpec } from './model';
import { is3D, isVisible, newId } from './model';
import { defaultAxis, outline } from './solid';

export type ViewName = 'top' | 'front' | 'right' | 'left' | 'back' | 'bottom';

export const VIEW_LABELS: Record<ViewName, string> = {
  top: '평면도', front: '정면도', right: '우측면도', left: '좌측면도', back: '배면도', bottom: '저면도',
};

/** 투상 선 조각. hidden 이면 숨은선 */
export interface ProjSeg {
  a: Pt;
  b: Pt;
  hidden: boolean;
}

/** 투상 결과: 선 조각과, 원/호로 맞춘 곡선 */
export interface ProjCurve {
  kind: 'line' | 'arc' | 'circle';
  hidden: boolean;
  a?: Pt;
  b?: Pt;
  c?: Pt;
  r?: number;
  a0?: number;
  a1?: number;
}

type V3 = [number, number, number];

/** 보기 방향: 3D 점 → (u, v, 깊이). 깊이가 클수록 보는 사람에게 가까움 */
const VIEWS: Record<ViewName, (p: V3) => V3> = {
  top: ([x, y, z]) => [x, y, z],
  bottom: ([x, y, z]) => [x, -y, -z],
  front: ([x, y, z]) => [x, z, -y],
  back: ([x, y, z]) => [-x, z, y],
  right: ([x, y, z]) => [y, z, x],
  left: ([x, y, z]) => [-y, z, -x],
};

/** 같은 자리 꼭짓점을 하나로 합친 메시 */
function weld(m: SolidMesh): { pos: V3[]; tris: [number, number, number][] } {
  const map = new Map<string, number>();
  const pos: V3[] = [];
  const remap: number[] = [];
  const nv = m.positions.length / 3;
  for (let i = 0; i < nv; i++) {
    const p: V3 = [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]];
    const key = p.map((v) => Math.round(v * 1e4)).join(',');
    let k = map.get(key);
    if (k === undefined) {
      k = pos.length;
      map.set(key, k);
      pos.push(p);
    }
    remap.push(k);
  }
  const tris: [number, number, number][] = [];
  for (let i = 0; i < m.indices.length; i += 3) {
    const t: [number, number, number] = [remap[m.indices[i]], remap[m.indices[i + 1]], remap[m.indices[i + 2]]];
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) tris.push(t);
  }
  return { pos, tris };
}

function normal(a: V3, b: V3, c: V3): V3 {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const L = Math.hypot(...n) || 1;
  return [n[0] / L, n[1] / L, n[2] / L];
}

/** 미리 계산한 메시 (모서리와 면 법선). 여러 방향을 투상할 때 한 번만 만든다 */
export interface PreparedMesh {
  pos: V3[];
  tris: [number, number, number][];
  normals: V3[];
  /** 모서리 [꼭짓점 a, b, 면1, 면2] */
  edges: [number, number, number, number][];
  diag: number;
}

export function prepareMesh(m: SolidMesh): PreparedMesh {
  const { pos, tris } = weld(m);
  const normals = tris.map((t) => normal(pos[t[0]], pos[t[1]], pos[t[2]]));
  const em = new Map<string, number[]>();
  tris.forEach((t, f) => {
    for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const l = em.get(key);
      if (l) l.push(f);
      else em.set(key, [f]);
    }
  });
  const edges: [number, number, number, number][] = [];
  for (const [key, fs] of em) {
    const [a, b] = key.split(',').map(Number);
    edges.push([a, b, fs[0], fs[1] ?? -1]);
  }
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of pos) for (let k = 0; k < 3; k++) [mn[k], mx[k]] = [Math.min(mn[k], p[k]), Math.max(mx[k], p[k])];
  return { pos, tris, normals, edges, diag: Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1 };
}

/** 이 각도보다 꺾인 모서리는 선으로 그린다 (그보다 완만하면 곡면의 조각 경계) */
const SHARP_COS = Math.cos((20 * Math.PI) / 180);

/** 한 방향의 투상: 보이는 선과 숨은선 조각 (겹침 정리 전) */
export function projectRaw(pm: PreparedMesh, view: ViewName): ProjSeg[] {
  const f = VIEWS[view];
  const P = pm.pos.map(f);
  // 깊이 방향 (투상 좌표의 세 번째 축) 단위 벡터를 3D 로: f 는 선형이라 기저에 적용
  const dz = [f([1, 0, 0])[2], f([0, 1, 0])[2], f([0, 0, 1])[2]];
  const facing = pm.normals.map((n) => n[0] * dz[0] + n[1] * dz[1] + n[2] * dz[2]);
  const sgn = (v: number) => (v > 1e-7 ? 1 : v < -1e-7 ? -1 : 0);

  // 가리는 면: 화면에 넓이가 있는 삼각형만, 격자에 등록
  const occ: { a: V3; b: V3; c: V3 }[] = [];
  pm.tris.forEach((t, i) => {
    if (Math.abs(facing[i]) < 1e-6) return;
    occ.push({ a: P[t[0]], b: P[t[1]], c: P[t[2]] });
  });
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const p of P) [u0, v0, u1, v1] = [Math.min(u0, p[0]), Math.min(v0, p[1]), Math.max(u1, p[0]), Math.max(v1, p[1])];
  const G = Math.max(1, Math.min(128, Math.ceil(Math.sqrt(occ.length))));
  const cw = (u1 - u0) / G || 1, ch = (v1 - v0) / G || 1;
  const cell = (u: number, v: number) => [Math.min(G - 1, Math.max(0, Math.floor((u - u0) / cw))), Math.min(G - 1, Math.max(0, Math.floor((v - v0) / ch)))];
  const grid: number[][] = Array.from({ length: G * G }, () => []);
  occ.forEach((t, i) => {
    const [i0, j0] = cell(Math.min(t.a[0], t.b[0], t.c[0]), Math.min(t.a[1], t.b[1], t.c[1]));
    const [i1, j1] = cell(Math.max(t.a[0], t.b[0], t.c[0]), Math.max(t.a[1], t.b[1], t.c[1]));
    for (let ii = i0; ii <= i1; ii++) for (let jj = j0; jj <= j1; jj++) grid[jj * G + ii].push(i);
  });
  const eps = 1e-4 * pm.diag + 1e-6;
  const hiddenAt = (u: number, v: number, d: number): boolean => {
    const [ii, jj] = cell(u, v);
    for (const k of grid[jj * G + ii]) {
      const { a, b, c } = occ[k];
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-12) continue;
      const l1 = ((b[1] - c[1]) * (u - c[0]) + (c[0] - b[0]) * (v - c[1])) / det;
      const l2 = ((c[1] - a[1]) * (u - c[0]) + (a[0] - c[0]) * (v - c[1])) / det;
      const l3 = 1 - l1 - l2;
      const tol = -1e-9;
      if (l1 < tol || l2 < tol || l3 < tol) continue;
      if (l1 * a[2] + l2 * b[2] + l3 * c[2] > d + eps) return true;
    }
    return false;
  };

  const step = pm.diag / 200;
  const out: ProjSeg[] = [];
  for (const [ia, ib, f1, f2] of pm.edges) {
    const s1 = sgn(facing[f1]), s2 = f2 >= 0 ? sgn(facing[f2]) : 0;
    const n1 = pm.normals[f1], n2 = f2 >= 0 ? pm.normals[f2] : n1;
    const sharp = f2 < 0 || n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2] < SHARP_COS;
    // 곡면 조각 경계는 윤곽(앞을 보는 면과 뒤를 보는 면, 또는 옆으로 선 면의 경계)일 때만
    if (!sharp && s1 === s2) continue;
    const A = P[ia], B = P[ib];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (len < 1e-6) continue; // 보는 방향과 나란한 모서리는 점
    const at = (t: number): V3 => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
    const hid = (t: number) => {
      const p = at(t);
      return hiddenAt(p[0], p[1], p[2]);
    };
    const N = Math.min(200, Math.max(1, Math.ceil(len / step)));
    const mids = Array.from({ length: N }, (_, i) => hid((i + 0.5) / N));
    let start = 0;
    for (let i = 1; i <= N; i++) {
      if (i < N && mids[i] === mids[i - 1]) continue;
      // 바뀌는 지점을 이분법으로 찾음
      let t1 = 1;
      if (i < N) {
        let lo = (i - 0.5) / N, hi = (i + 0.5) / N;
        for (let k = 0; k < 14; k++) {
          const m = (lo + hi) / 2;
          if (hid(m) === mids[i - 1]) lo = m;
          else hi = m;
        }
        t1 = (lo + hi) / 2;
      }
      const p = at(start), q = at(t1);
      out.push({ a: { x: p[0], y: p[1] }, b: { x: q[0], y: q[1] }, hidden: mids[i - 1] });
      start = t1;
    }
  }
  return out;
}

/**
 * 겹침 정리: 같은 직선 위 조각을 합치고, 보이는 선과 겹치는 숨은선은 지운다 (도면 규칙: 외형선 우선)
 */
export function mergeSegs(segs: ProjSeg[], tol: number): ProjSeg[] {
  interface Line { ux: number; uy: number; off: number; ang: number; vis: [number, number][]; hid: [number, number][] }
  const lines: Line[] = [];
  const buckets = new Map<number, Line[]>();
  const AT = 1e-4; // 각도 허용 (rad)
  for (const s of segs) {
    let dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
    const L = Math.hypot(dx, dy);
    if (L < tol * 0.01) continue;
    dx /= L;
    dy /= L;
    if (dy < 0 || (Math.abs(dy) < 1e-12 && dx < 0)) [dx, dy] = [-dx, -dy];
    let ang = Math.atan2(dy, dx); // [0, π)
    if (ang >= Math.PI - AT / 2) ang -= Math.PI;
    const key = Math.round(ang / AT);
    let line: Line | undefined;
    for (const k of [key - 1, key, key + 1]) {
      for (const l of buckets.get(k) ?? []) {
        if (Math.abs(l.ang - ang) > AT) continue;
        // 두 끝점이 l 위에 있는지
        const d1 = Math.abs(-l.uy * s.a.x + l.ux * s.a.y - l.off);
        const d2 = Math.abs(-l.uy * s.b.x + l.ux * s.b.y - l.off);
        if (d1 < tol && d2 < tol) {
          line = l;
          break;
        }
      }
      if (line) break;
    }
    if (!line) {
      line = { ux: dx, uy: dy, off: -dy * s.a.x + dx * s.a.y, ang, vis: [], hid: [] };
      lines.push(line);
      const b = buckets.get(key);
      if (b) b.push(line);
      else buckets.set(key, [line]);
    }
    const t0 = s.a.x * line.ux + s.a.y * line.uy, t1 = s.b.x * line.ux + s.b.y * line.uy;
    (s.hidden ? line.hid : line.vis).push([Math.min(t0, t1), Math.max(t0, t1)]);
  }
  const union = (iv: [number, number][]) => {
    iv.sort((p, q) => p[0] - q[0]);
    const r: [number, number][] = [];
    for (const [a, b] of iv) {
      const last = r[r.length - 1];
      if (last && a <= last[1] + tol) last[1] = Math.max(last[1], b);
      else r.push([a, b]);
    }
    return r;
  };
  const out: ProjSeg[] = [];
  for (const l of lines) {
    const pt = (t: number): Pt => ({ x: l.ux * t - l.uy * l.off, y: l.uy * t + l.ux * l.off });
    const vis = union(l.vis);
    for (const [a, b] of vis) out.push({ a: pt(a), b: pt(b), hidden: false });
    for (const [a0, b0] of union(l.hid)) {
      // 보이는 구간 빼기
      let pieces: [number, number][] = [[a0, b0]];
      for (const [va, vb] of vis) {
        const next: [number, number][] = [];
        for (const [a, b] of pieces) {
          if (vb <= a + tol || va >= b - tol) next.push([a, b]);
          else {
            if (va > a + tol) next.push([a, va]);
            if (vb < b - tol) next.push([vb, b]);
          }
        }
        pieces = next;
      }
      for (const [a, b] of pieces) if (b - a > tol) out.push({ a: pt(a), b: pt(b), hidden: true });
    }
  }
  return out;
}

/** 짧은 조각이 이어진 곡선을 원/호로 맞춘다. 못 맞추면 선 그대로 */
export function fitCurves(segs: ProjSeg[], tol: number): ProjCurve[] {
  const out: ProjCurve[] = [];
  for (const hidden of [false, true]) {
    const ss = segs.filter((s) => s.hidden === hidden);
    const key = (p: Pt) => `${Math.round(p.x / tol)},${Math.round(p.y / tol)}`;
    const adj = new Map<string, number[]>();
    ss.forEach((s, i) => {
      for (const p of [s.a, s.b]) {
        const k = key(p);
        const l = adj.get(k);
        if (l) l.push(i);
        else adj.set(k, [i]);
      }
    });
    const used = new Array(ss.length).fill(false);
    const deg = (p: Pt) => adj.get(key(p))?.length ?? 0;
    // 사슬 따라가기: 차수 2 인 점을 지나 계속
    const walk = (i0: number, from: Pt): Pt[] => {
      const chain: Pt[] = [from];
      let i = i0, p = from;
      for (;;) {
        used[i] = true;
        const s = ss[i];
        const q = key(s.a) === key(p) ? s.b : s.a;
        chain.push(q);
        p = q;
        if (deg(p) !== 2) break;
        const nx = adj.get(key(p))!.find((j) => !used[j]);
        if (nx === undefined) break;
        i = nx;
      }
      return chain;
    };
    const chains: { pts: Pt[]; closed: boolean }[] = [];
    // 끝이 있는 사슬부터 (차수 2 가 아닌 점에서 시작)
    ss.forEach((s, i) => {
      if (used[i]) return;
      for (const p of [s.a, s.b]) if (deg(p) !== 2 && !used[i]) chains.push({ pts: walk(i, p), closed: false });
    });
    ss.forEach((s, i) => {
      if (used[i]) return;
      const pts = walk(i, s.a);
      chains.push({ pts, closed: key(pts[0]) === key(pts[pts.length - 1]) });
    });
    for (const ch of chains) out.push(...fitChain(ch.pts, ch.closed, hidden, tol));
  }
  return out;
}

function circum(a: Pt, b: Pt, c: Pt): { c: Pt; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  return { c: { x: cx, y: cy }, r: Math.hypot(a.x - cx, a.y - cy) };
}

const turn = (a: Pt, b: Pt, c: Pt) => Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y));

/** 사슬 하나를 선/호/원으로 */
function fitChain(pts: Pt[], closed: boolean, hidden: boolean, tol: number): ProjCurve[] {
  const n = pts.length;
  const line = (i: number): ProjCurve => ({ kind: 'line', hidden, a: pts[i], b: pts[i + 1] });
  // 원 전체
  if (closed && n >= 9) {
    const c = circum(pts[0], pts[Math.floor(n / 3)], pts[Math.floor((2 * n) / 3)]);
    if (c && pts.every((p) => Math.abs(Math.hypot(p.x - c.c.x, p.y - c.c.y) - c.r) < arcTol(c.r, tol))) {
      return [{ kind: 'circle', hidden, c: c.c, r: c.r }];
    }
  }
  const out: ProjCurve[] = [];
  let i = 0;
  while (i < n - 1) {
    // pts[i..j] 가 한 호에 들어가는 가장 긴 j (조각 4개 이상, 같은 쪽으로 조금씩 꺾임)
    let best = -1, bestC: { c: Pt; r: number } | null = null;
    const t0 = i + 2 < n ? turn(pts[i], pts[i + 1], pts[i + 2]) : 0;
    for (let j = i + 2; j < n; j++) {
      const t = turn(pts[j - 2], pts[j - 1], pts[j]);
      if (Math.sign(t) !== Math.sign(t0) || Math.abs(t) > 0.45 || Math.abs(t) < 1e-6) break;
      if (j < i + 4) continue;
      const c = circum(pts[i], pts[Math.floor((i + j) / 2)], pts[j]);
      if (!c) break;
      let ok = true;
      for (let k = i; k <= j; k++) {
        if (Math.abs(Math.hypot(pts[k].x - c.c.x, pts[k].y - c.c.y) - c.r) > arcTol(c.r, tol)) ok = false;
        // 곡선 조각은 짧다 (한 조각이 중심각 30° 정도 넘으면 곧은 선이 섞인 것)
        if (k > i && Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y) > 0.5 * c.r) ok = false;
      }
      // 조각 길이가 고르다 (곧은 선이 섞이면 한 조각만 길다)
      const Ls = pts.slice(i + 1, j + 1).map((p, k) => Math.hypot(p.x - pts[i + k].x, p.y - pts[i + k].y)).sort((a, b) => a - b);
      if (Ls[Ls.length - 1] > 2 * Ls[Math.floor(Ls.length / 2)]) ok = false;
      if (!ok) break;
      best = j;
      bestC = c;
    }
    if (best < 0 || !bestC) {
      out.push(line(i));
      i++;
      continue;
    }
    const ccw = turn(pts[i], pts[i + 1], pts[i + 2]) > 0;
    const ang = (p: Pt) => Math.atan2(p.y - bestC!.c.y, p.x - bestC!.c.x);
    const [s, e] = ccw ? [pts[i], pts[best]] : [pts[best], pts[i]];
    out.push({ kind: 'arc', hidden, c: bestC.c, r: bestC.r, a0: ang(s), a1: ang(e) });
    i = best;
  }
  return out;
}

const arcTol = (r: number, tol: number) => Math.max(tol, 0.004 * r);

/** 한 방향 투상의 최종 결과 (겹침 정리, 원/호 맞춤까지) */
export function projectView(pm: PreparedMesh, view: ViewName): ProjCurve[] {
  const tol = Math.max(1e-4, pm.diag * 2e-5);
  return fitCurves(mergeSegs(projectRaw(pm, view), tol), tol * 5);
}

/** 이 보기에서 모델의 (u, v) 범위 */
function viewBox(pm: PreparedMesh, view: ViewName) {
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const p of pm.pos) {
    const [u, v] = VIEWS[view](p);
    [u0, v0, u1, v1] = [Math.min(u0, u), Math.min(v0, v), Math.max(u1, u), Math.max(v1, v)];
  }
  return { u0, v0, w: u1 - u0, h: v1 - v0 };
}

export const PROJ_LAYERS = { visible: '외형선', hidden: '숨은선', label: '투상도 이름', center: '중심선', hatch: '해칭' } as const;

/** 원통(구멍, 기둥, 회전체)의 축: p + u·t (t0~t1), 반지름 r */
export interface CenterAxis {
  p: V3;
  u: V3;
  t0: number;
  t1: number;
  r: number;
}

/** 문서의 3D 도형에서 중심선을 그릴 축: 돌출한 원(세로 축)과 회전체(누운 축) */
export function axesOf(doc: CadDoc): CenterAxis[] {
  const out: CenterAxis[] = [];
  for (const e of doc.entities) {
    // 기울인 솔리드는 축이 비스듬해 중심선을 그리지 않음
    if (!is3D(e) || !isVisible(doc, e) || e.tilt || e.loft?.length) continue;
    const z0 = e.elevation ?? 0;
    if ((e.revolve ?? 0) > 0) {
      const ax = e.axis ?? defaultAxis(e);
      const L = Math.hypot(ax.b.x - ax.a.x, ax.b.y - ax.a.y);
      if (L < 1e-9) continue;
      const u: V3 = [(ax.b.x - ax.a.x) / L, (ax.b.y - ax.a.y) / L, 0];
      const pts = outline(e);
      const ts = pts.map((q) => (q.x - ax.a.x) * u[0] + (q.y - ax.a.y) * u[1]);
      const r = Math.max(...pts.map((q) => Math.abs(-(q.x - ax.a.x) * u[1] + (q.y - ax.a.y) * u[0])));
      out.push({ p: [ax.a.x, ax.a.y, z0], u, t0: Math.min(...ts), t1: Math.max(...ts), r });
    } else if (e.type === 'circle') {
      const h = e.sphere ? e.ballHeight || 2 * e.r : e.height ?? 0;
      out.push({ p: [e.c.x, e.c.y, z0], u: [0, 0, 1], t0: 0, t1: h, r: e.r });
    }
  }
  return out;
}

/** 한 보기의 중심선 조각 (투상 좌표). 축이 보는 방향이면 십자, 아니면 축선. ext 는 윤곽 밖으로 나가는 길이 */
export function centerLines(axes: CenterAxis[], view: ViewName, ext: number): ProjSeg[] {
  const f = VIEWS[view];
  // 같은 자리 축(예: 카운터보어 두 원)은 반지름이 큰 쪽 하나만
  const best = new Map<string, { A: V3; B: V3; end: boolean; r: number }>();
  for (const ax of axes) {
    const at = (t: number) => f([ax.p[0] + ax.u[0] * t, ax.p[1] + ax.u[1] * t, ax.p[2] + ax.u[2] * t]);
    const A = at(ax.t0), B = at(ax.t1);
    const end = Math.hypot(B[0] - A[0], B[1] - A[1]) < 1e-6;
    const key = end ? `x${Math.round(A[0] * 100)},${Math.round(A[1] * 100)}` : `l${[A[0], A[1], B[0], B[1]].map((v) => Math.round(v * 100)).join(',')}`;
    const prev = best.get(key);
    if (!prev || ax.r > prev.r) best.set(key, { A, B, end, r: ax.r });
  }
  const out: ProjSeg[] = [];
  for (const { A, B, end, r } of best.values()) {
    if (end) {
      const h = r + ext;
      out.push({ a: { x: A[0] - h, y: A[1] }, b: { x: A[0] + h, y: A[1] }, hidden: false });
      out.push({ a: { x: A[0], y: A[1] - h }, b: { x: A[0], y: A[1] + h }, hidden: false });
    } else {
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const ux = (B[0] - A[0]) / L, uy = (B[1] - A[1]) / L;
      out.push({ a: { x: A[0] - ux * ext, y: A[1] - uy * ext }, b: { x: B[0] + ux * ext, y: B[1] + uy * ext }, hidden: false });
    }
  }
  // 한 줄 위에 겹친 축선(같은 축의 구멍과 카운터보어 등)은 하나로
  return mergeSegs(out, 1e-4);
}

/** 다각형(짝홀 규칙) 안을 각도 ang 의 평행선으로 채운 해칭 선 */
export function hatchLines(polys: [number, number][][], pitch: number, ang = Math.PI / 4): ProjSeg[] {
  const c = Math.cos(ang), s = Math.sin(ang);
  // 해칭 방향이 가로가 되도록 돌린 좌표에서 가로줄과 만나는 점을 구함
  const rot = polys.map((p) => p.map(([x, y]) => [x * c + y * s, -x * s + y * c] as [number, number]));
  const ys = rot.flat().map((q) => q[1]);
  if (!ys.length) return [];
  const out: ProjSeg[] = [];
  for (let k = Math.ceil(Math.min(...ys) / pitch); k * pitch <= Math.max(...ys); k++) {
    const y = k * pitch;
    const xs: number[] = [];
    for (const p of rot) {
      for (let i = 0; i < p.length; i++) {
        const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
        if (y1 <= y !== y2 <= y) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const back = (x: number): Pt => ({ x: x * c - y * s, y: x * s + y * c });
      out.push({ a: back(xs[i]), b: back(xs[i + 1]), hidden: false });
    }
  }
  return out;
}

/** 단면도 재료: 자른 반쪽(단면 좌표), 잘린 면 윤곽, 자르는 곳(세로는 도면 위 선 a→b, 가로는 높이 z), 이름 */
export interface SectionInput {
  half: PreparedMesh;
  polys: [number, number][][];
  a?: Pt;
  b?: Pt;
  z?: number;
  label: string;
}

/** 투상도 한 칸: 왼쪽 아래 자리 o, 모델 (u, v) 범위 */
export interface ViewFrame {
  o: Pt;
  u0: number;
  v0: number;
  w: number;
  h: number;
}

/** layoutViews 가 쓰는 칸 배치. origin 은 layoutViews 와 같음 */
export function viewFrames(pm: PreparedMesh, origin: Pt): { frames: Record<ViewName, ViewFrame>; g: number; textSize: number } {
  const fb = viewBox(pm, 'front'), tb = viewBox(pm, 'top');
  const W = fb.w, H = fb.h, D = tb.h;
  const g = Math.max(10, Math.ceil((0.3 * Math.max(W, H, D)) / 5) * 5);
  const textSize = Math.max(2.5, Math.round(g * 0.15 * 2) / 2);
  const x1 = origin.x + D + g; // 정면도 왼쪽
  const y1 = origin.y + textSize * 2 + D + g; // 정면도 아래 (아래쪽 이름 자리 포함)
  const cellOf: Record<ViewName, Pt> = {
    front: { x: x1, y: y1 },
    top: { x: x1, y: y1 + H + g },
    bottom: { x: x1, y: y1 - g - D },
    left: { x: x1 - g - D, y: y1 },
    right: { x: x1 + W + g, y: y1 },
    back: { x: x1 + W + g + D + g, y: y1 },
  };
  const frames = {} as Record<ViewName, ViewFrame>;
  for (const v of Object.keys(cellOf) as ViewName[]) {
    const vb = viewBox(pm, v);
    frames[v] = { o: cellOf[v], u0: vb.u0, v0: vb.v0, w: vb.w, h: vb.h };
  }
  return { frames, g, textSize };
}

/**
 * 투상도 위에 그은 선(도면 좌표 a, b)을 단면 자르는 곳으로. 선 가운데가 어느 투상도 칸에도 없으면 null (스케치 선).
 * 평면도: 그 선을 지나는 세로 평면. 정면도·측면도: 가로선은 그 높이의 가로 평면, 세로선은 그 자리의 세로 평면.
 * 비스듬한 선처럼 못 자르는 경우는 안내 글
 */
export function sectionFromViewLine(pm: PreparedMesh, origin: Pt, a: Pt, b: Pt, hint?: string): SectionSpec | string | null {
  const { frames, g } = viewFrames(pm, origin);
  const inside = (f: ViewFrame, p: Pt) => p.x >= f.o.x - g / 2 && p.x <= f.o.x + f.w + g / 2 && p.y >= f.o.y - g / 2 && p.y <= f.o.y + f.h + g / 2;
  const order: ViewName[] = ['top', 'front', 'right', 'left', 'back', 'bottom'];
  const v = hint && hint in frames ? (hint as ViewName) : order.find((k) => inside(frames[k], { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }));
  if (!v) return null;
  const f = frames[v];
  const U = (p: Pt): Pt => ({ x: p.x - f.o.x + f.u0, y: p.y - f.o.y + f.v0 });
  const A = U(a), B = U(b);
  if (v === 'top') return { a: A, b: B };
  if (v === 'bottom') return { a: { x: A.x, y: -A.y }, b: { x: B.x, y: -B.y } };
  const L = Math.hypot(B.x - A.x, B.y - A.y);
  if (L < 1e-9) return '길이가 있는 선을 골라 주세요';
  if (Math.abs(B.y - A.y) <= L * 0.02) return { z: (A.y + B.y) / 2 };
  if (Math.abs(B.x - A.x) > L * 0.02) return `${VIEW_LABELS[v]}에서는 가로선(그 높이로 자르기)이나 세로선만 그어 주세요`;
  const c = (A.x + B.x) / 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pm.pos) [x0, y0, x1, y1] = [Math.min(x0, p[0]), Math.min(y0, p[1]), Math.max(x1, p[0]), Math.max(y1, p[1])];
  // 정면도·배면도의 세로선 = x 고정 (옆에서 봄), 측면도의 세로선 = y 고정 (앞에서 봄)
  if (v === 'front' || v === 'back') {
    const x = v === 'front' ? c : -c;
    return { a: { x, y: y0 }, b: { x, y: y1 } };
  }
  const y = v === 'right' ? c : -c;
  return { a: { x: x0, y }, b: { x: x1, y } };
}

/**
 * 6방향 투상도를 제3각법으로 배치한 2D 도형. origin 은 좌측면도 왼쪽 아래 근처 (저면도 줄 아래).
 * 정면도를 가운데에 두고 위 평면도, 아래 저면도, 오른쪽 우측면도와 배면도, 왼쪽 좌측면도
 */
export function layoutViews(
  pm: PreparedMesh,
  origin: Pt,
  opts: { views?: ViewName[]; axes?: CenterAxis[]; section?: SectionInput } = {},
): Entity[] {
  const views = opts.views ?? ['front', 'top', 'right', 'left', 'back', 'bottom'];
  const { frames, g, textSize } = viewFrames(pm, origin);
  const out: Entity[] = [];
  const ext = Math.max(2, Math.min(5, g * 0.15)); // 중심선이 윤곽 밖으로 나가는 길이
  for (const v of views) {
    const vb = frames[v];
    const o = vb.o;
    const T = (p: Pt): Pt => ({ x: p.x - vb.u0 + o.x, y: p.y - vb.v0 + o.y });
    const tag = { view: v };
    for (const c of projectView(pm, v)) {
      const style = c.hidden ? { layer: PROJ_LAYERS.hidden } : { layer: PROJ_LAYERS.visible };
      if (c.kind === 'line') out.push({ id: newId(), type: 'line', a: T(c.a!), b: T(c.b!), ...style, ...tag });
      else if (c.kind === 'circle') out.push({ id: newId(), type: 'circle', c: T(c.c!), r: c.r!, ...style, ...tag });
      else out.push({ id: newId(), type: 'arc', c: T(c.c!), r: c.r!, a0: c.a0!, a1: c.a1!, ...style, ...tag });
    }
    for (const c of centerLines(opts.axes ?? [], v, ext)) out.push({ id: newId(), type: 'line', a: T(c.a), b: T(c.b), layer: PROJ_LAYERS.center, ...tag });
    if (v === (opts.section?.z === undefined ? 'top' : 'front') && opts.section) out.push(...cuttingPlane(pm, opts.section, v, T, ext, textSize, tag));
    out.push({
      id: newId(), type: 'text', text: VIEW_LABELS[v], size: textSize, align: 'center',
      p: { x: o.x + vb.w / 2, y: o.y - textSize * 2 }, layer: PROJ_LAYERS.label, ...tag,
    });
  }
  const tf = frames.top;
  if (opts.section) out.push(...sectionView(opts.section, { x: tf.o.x + tf.w + g, y: tf.o.y }, textSize, pm.diag, opts.axes ?? [], ext));
  return out;
}

/** 단면도: 잘린 반쪽의 보이는 선(숨은선은 안 그림) + 잘린 면 해칭. o 는 왼쪽 아래 자리 */
function sectionView(sec: SectionInput, o: Pt, textSize: number, diag: number, axes: CenterAxis[], ext: number): Entity[] {
  const tag = { view: 'section' };
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity;
  for (const p of sec.half.pos) [u0, v0, u1] = [Math.min(u0, p[0]), Math.min(v0, p[1]), Math.max(u1, p[0])];
  const T = (p: Pt): Pt => ({ x: p.x - u0 + o.x, y: p.y - v0 + o.y });
  const out: Entity[] = [];
  for (const c of projectView(sec.half, 'top')) {
    if (c.hidden) continue;
    const style = { layer: PROJ_LAYERS.visible };
    if (c.kind === 'line') out.push({ id: newId(), type: 'line', a: T(c.a!), b: T(c.b!), ...style, ...tag });
    else if (c.kind === 'circle') out.push({ id: newId(), type: 'circle', c: T(c.c!), r: c.r!, ...style, ...tag });
    else out.push({ id: newId(), type: 'arc', c: T(c.c!), r: c.r!, a0: c.a0!, a1: c.a1!, ...style, ...tag });
  }
  // 잘린 면에 걸친 축은 단면 좌표로 옮겨 중심선 (평면 위에 누운 축, 또는 평면을 뚫고 지나는 축)
  let loc: (q: V3) => V3;
  if (sec.z !== undefined) {
    const h = sec.z;
    loc = (q) => [q[0], q[1], q[2] - h];
  } else {
    const a = sec.a!, b = sec.b!;
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    loc = (q) => [(q[0] - a.x) * d.x + (q[1] - a.y) * d.y, q[2], (q[0] - a.x) * d.y - (q[1] - a.y) * d.x];
  }
  const near = axes
    .map((ax) => {
      const p = loc(ax.p);
      const q = loc([ax.p[0] + ax.u[0], ax.p[1] + ax.u[1], ax.p[2] + ax.u[2]]);
      return { ...ax, p, u: [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as V3 };
    })
    .filter((ax) => {
      if (Math.abs(ax.u[2]) < 1e-9) return Math.abs(ax.p[2]) <= ax.r;
      if (Math.abs(ax.u[0]) > 1e-9 || Math.abs(ax.u[1]) > 1e-9) return false;
      const z0 = ax.p[2] + ax.u[2] * ax.t0, z1 = ax.p[2] + ax.u[2] * ax.t1;
      return Math.min(z0, z1) <= 1e-6 && Math.max(z0, z1) >= -1e-6;
    });
  for (const c of centerLines(near, 'top', ext)) out.push({ id: newId(), type: 'line', a: T(c.a), b: T(c.b), layer: PROJ_LAYERS.center, ...tag });
  const pitch = Math.max(1, Math.round((diag / 30) * 2) / 2);
  for (const h of hatchLines(sec.polys, pitch)) out.push({ id: newId(), type: 'line', a: T(h.a), b: T(h.b), layer: PROJ_LAYERS.hatch, ...tag });
  out.push({
    id: newId(), type: 'text', text: `단면 ${sec.label}-${sec.label}`, size: textSize, align: 'center',
    p: { x: o.x + (u1 - u0) / 2, y: o.y - textSize * 2 }, layer: PROJ_LAYERS.label, ...tag,
  });
  return out;
}

/** 자르는 선: 모델을 가로지르는 1점 쇄선, 양 끝에 보는 방향 화살표와 이름. 세로 단면은 평면도, 가로 단면은 정면도에 */
function cuttingPlane(pm: PreparedMesh, sec: SectionInput, v: ViewName, T: (p: Pt) => Pt, ext: number, textSize: number, tag: { view: string }): Entity[] {
  // 보기 좌표에서 선 위 점 a, 선 방향 d, 보는 방향 n
  let a: Pt, d: Pt, n: Pt;
  if (sec.z !== undefined) {
    a = { x: 0, y: sec.z };
    d = { x: 1, y: 0 };
    n = { x: 0, y: -1 }; // 위에서 내려다봄
  } else {
    const b = sec.b!;
    a = sec.a!;
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    n = { x: -d.y, y: d.x };
  }
  const ts = pm.pos.map((p) => {
    const [u, w] = VIEWS[v](p);
    return (u - a.x) * d.x + (w - a.y) * d.y;
  });
  const t0 = Math.min(...ts) - ext * 2, t1 = Math.max(...ts) + ext * 2;
  const P = (t: number, k = 0): Pt => T({ x: a.x + d.x * t + n.x * k, y: a.y + d.y * t + n.y * k });
  const out: Entity[] = [{ id: newId(), type: 'line', a: P(t0), b: P(t1), layer: PROJ_LAYERS.center, ...tag }];
  const al = textSize * 1.6, ah = textSize * 0.6;
  for (const t of [t0, t1]) {
    const style = { layer: PROJ_LAYERS.visible, ...tag };
    out.push({ id: newId(), type: 'line', a: P(t), b: P(t, al), ...style });
    out.push({ id: newId(), type: 'line', a: P(t, al), b: P(t - ah * 0.5, al - ah), ...style });
    out.push({ id: newId(), type: 'line', a: P(t, al), b: P(t + ah * 0.5, al - ah), ...style });
    const q = P(t + (t === t0 ? -1 : 1) * textSize, al * 0.5);
    out.push({ id: newId(), type: 'text', text: sec.label, size: textSize, align: 'center', valign: 'middle', p: q, layer: PROJ_LAYERS.label, ...tag });
  }
  return out;
}
