// 그립 편집: 선택한 도형의 끝점·중간점·중심·사분점 위치와, 그립을 옮겼을 때 바뀐 도형을 계산
import type { DimEnt, Entity, Pt } from './model';
import { arc3 } from './edit';
import { normAng } from './curve';
import { add, dist, dot, mid, mul, norm, perp, polar, sub } from './vec';
import { translateEntity } from './geom';

export interface Grip {
  /** 도형 안에서 그립을 가리키는 이름 (예: 'a', 'v2', 'q1') */
  ref: string;
  p: Pt;
}

/** 치수선의 가운데 (치수선 위치 그립) */
function dimLineMid(d: DimEnt): Pt {
  if (d.kind === 'horizontal') return { x: (d.a.x + d.b.x) / 2, y: d.pos.y };
  if (d.kind === 'vertical') return { x: d.pos.x, y: (d.a.y + d.b.y) / 2 };
  const n = perp(norm(sub(d.b, d.a)));
  return add(mid(d.a, d.b), mul(n, dot(sub(d.pos, d.a), n)));
}

const arcMidAng = (a0: number, a1: number) => a0 + (normAng(a1 - a0) || Math.PI * 2) / 2;

export function gripsOf(e: Entity): Grip[] {
  switch (e.type) {
    case 'line':
      return [{ ref: 'a', p: e.a }, { ref: 'b', p: e.b }, { ref: 'mid', p: mid(e.a, e.b) }];
    case 'rect': {
      const c = [{ x: e.a.x, y: e.a.y }, { x: e.b.x, y: e.a.y }, { x: e.b.x, y: e.b.y }, { x: e.a.x, y: e.b.y }];
      return [
        ...c.map((p, i) => ({ ref: `c${i}`, p })),
        ...c.map((p, i) => ({ ref: `e${i}`, p: mid(p, c[(i + 1) % 4]) })),
        { ref: 'ctr', p: mid(e.a, e.b) },
      ];
    }
    case 'polyline': {
      const n = e.pts.length;
      const out: Grip[] = e.pts.map((p, i) => ({ ref: `v${i}`, p }));
      const segs = e.closed && n > 2 ? n : n - 1;
      for (let i = 0; i < segs; i++) {
        const a = e.pts[i], b = e.pts[(i + 1) % n];
        const bulge = e.bulges?.[i] ?? 0;
        // 둥근 구간의 가운데: 현의 가운데에서 바깥쪽으로 (현/2)·bulge 만큼
        const p = bulge ? sub(mid(a, b), mul(perp(sub(b, a)), bulge / 2)) : mid(a, b);
        out.push({ ref: `s${i}`, p });
      }
      return out;
    }
    case 'circle':
      return [{ ref: 'ctr', p: e.c }, ...[0, 1, 2, 3].map((k) => ({ ref: `q${k}`, p: polar(e.c, e.r, (k * Math.PI) / 2) }))];
    case 'arc':
      return [
        { ref: 's', p: polar(e.c, e.r, e.a0) },
        { ref: 'e', p: polar(e.c, e.r, e.a1) },
        { ref: 'm', p: polar(e.c, e.r, arcMidAng(e.a0, e.a1)) },
        { ref: 'ctr', p: e.c },
      ];
    case 'text':
      return [{ ref: 'p', p: e.p }];
    case 'dim':
      return [{ ref: 'a', p: e.a }, { ref: 'b', p: e.b }, { ref: 'pos', p: dimLineMid(e) }];
    case 'rdim':
      return [{ ref: 'ctr', p: e.c }, { ref: 'tip', p: polar(e.c, e.r, e.angle) }];
    case 'gtol':
      return e.tip ? [{ ref: 'p', p: e.p }, { ref: 'tip', p: e.tip }] : [{ ref: 'p', p: e.p }];
    case 'insert':
      return [{ ref: 'p', p: e.p }];
  }
}

/** 세 점 a → p → b 를 지나는 구간의 볼록값 (p 가 현 위에 있으면 0) */
export function bulgeThrough(a: Pt, p: Pt, b: Pt): number {
  const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const u = sub(a, p), v = sub(b, p);
  if (Math.abs(c) < 1e-12 || dist(a, p) < 1e-12 || dist(b, p) < 1e-12) return 0;
  const phi = Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)))));
  const k = 1 / Math.tan(phi / 2);
  // p 가 a→b 의 오른쪽이면 반시계(+)
  return c < 0 ? k : -k;
}

/** 그립 ref 를 p 로 옮긴 도형. 바꿀 수 없으면 원래 도형 */
export function moveGrip(e: Entity, ref: string, p: Pt): Entity {
  const g = gripsOf(e).find((x) => x.ref === ref);
  if (!g) return e;
  const d = sub(p, g.p);
  const P = { x: p.x, y: p.y };
  switch (e.type) {
    case 'line':
      if (ref === 'a') return { ...e, a: P };
      if (ref === 'b') return { ...e, b: P };
      return translateEntity(e, d);
    case 'rect': {
      const a = { ...e.a }, b = { ...e.b };
      if (ref === 'ctr') return translateEntity(e, d);
      const i = Number(ref.slice(1));
      if (ref[0] === 'c') {
        // 모서리: 0(a.x,a.y) 1(b.x,a.y) 2(b.x,b.y) 3(a.x,b.y)
        if (i === 0 || i === 3) a.x = p.x; else b.x = p.x;
        if (i === 0 || i === 1) a.y = p.y; else b.y = p.y;
      } else {
        // 변: 0 아래(a.y) 1 오른쪽(b.x) 2 위(b.y) 3 왼쪽(a.x)
        if (i === 0) a.y = p.y;
        else if (i === 1) b.x = p.x;
        else if (i === 2) b.y = p.y;
        else a.x = p.x;
      }
      return { ...e, a, b };
    }
    case 'polyline': {
      const n = e.pts.length;
      const i = Number(ref.slice(1));
      const pts = e.pts.map((q) => ({ ...q }));
      if (ref[0] === 'v') {
        pts[i] = P;
        return { ...e, pts };
      }
      const j = (i + 1) % n;
      if (e.bulges?.[i]) {
        // 둥근 구간: 양 끝은 두고 끈 점을 지나게
        const bulges = [...e.bulges];
        bulges[i] = bulgeThrough(pts[i], p, pts[j]);
        return { ...e, bulges };
      }
      // 곧은 구간: 구간 전체를 옮김
      pts[i] = add(pts[i], d);
      pts[j] = add(pts[j], d);
      return { ...e, pts };
    }
    case 'circle':
      if (ref === 'ctr') return translateEntity(e, d);
      return dist(e.c, p) > 1e-9 ? { ...e, r: dist(e.c, p) } : e;
    case 'arc': {
      if (ref === 'ctr') return translateEntity(e, d);
      const s = polar(e.c, e.r, e.a0), en = polar(e.c, e.r, e.a1), m = polar(e.c, e.r, arcMidAng(e.a0, e.a1));
      // 나머지 두 그립은 그대로 두고 세 점을 지나는 호로
      const r = ref === 's' ? arc3(P, m, en) : ref === 'e' ? arc3(s, m, P) : arc3(s, P, en);
      return r ? { ...e, c: r.c, r: r.r, a0: r.a0, a1: r.a1 } : e;
    }
    case 'text':
      return { ...e, p: P };
    case 'dim':
      if (ref === 'a') return { ...e, a: P };
      if (ref === 'b') return { ...e, b: P };
      return { ...e, pos: P };
    case 'rdim':
      if (ref === 'ctr') return translateEntity(e, d);
      return dist(e.c, p) > 1e-9 ? { ...e, angle: Math.atan2(p.y - e.c.y, p.x - e.c.x) } : e;
    case 'gtol':
      return ref === 'tip' ? { ...e, tip: P } : { ...e, p: P };
    case 'insert':
      return { ...e, p: P };
  }
}
