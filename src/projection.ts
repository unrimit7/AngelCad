// 3D 솔리드 메시에서 6방향 정투상도(외형선, 숨은선)를 만들어 2D 도형으로 배치한다 (제3각법)
import type { SolidMesh } from './solid';
import type { Entity, Pt } from './model';
import { newId } from './model';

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

export const PROJ_LAYERS = { visible: '외형선', hidden: '숨은선', label: '투상도 이름' } as const;

/**
 * 6방향 투상도를 제3각법으로 배치한 2D 도형. origin 은 좌측면도 왼쪽 아래 근처 (저면도 줄 아래).
 * 정면도를 가운데에 두고 위 평면도, 아래 저면도, 오른쪽 우측면도와 배면도, 왼쪽 좌측면도
 */
export function layoutViews(pm: PreparedMesh, origin: Pt, views: ViewName[] = ['front', 'top', 'right', 'left', 'back', 'bottom']): Entity[] {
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
  const out: Entity[] = [];
  for (const v of views) {
    const vb = viewBox(pm, v);
    const o = cellOf[v];
    const T = (p: Pt): Pt => ({ x: p.x - vb.u0 + o.x, y: p.y - vb.v0 + o.y });
    const tag = { view: v };
    for (const c of projectView(pm, v)) {
      const style = c.hidden ? { layer: PROJ_LAYERS.hidden } : { layer: PROJ_LAYERS.visible };
      if (c.kind === 'line') out.push({ id: newId(), type: 'line', a: T(c.a!), b: T(c.b!), ...style, ...tag });
      else if (c.kind === 'circle') out.push({ id: newId(), type: 'circle', c: T(c.c!), r: c.r!, ...style, ...tag });
      else out.push({ id: newId(), type: 'arc', c: T(c.c!), r: c.r!, a0: c.a0!, a1: c.a1!, ...style, ...tag });
    }
    out.push({
      id: newId(), type: 'text', text: VIEW_LABELS[v], size: textSize, align: 'center',
      p: { x: o.x + vb.w / 2, y: o.y - textSize * 2 }, layer: PROJ_LAYERS.label, ...tag,
    });
  }
  return out;
}
