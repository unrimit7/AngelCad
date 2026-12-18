// 모따기(C1)와 나사(M6) 지시 글자를 고른 선/원에서 계산
import { fmt, shapePts } from './geom';
import type { Entity, Pt } from './model';
import { dist } from './vec';

/** 미터 보통 나사: 호칭 지름, 피치, 탭 드릴 지름 (mm) */
export const METRIC_THREADS: [number, number, number][] = [
  [1.6, 0.35, 1.25], [2, 0.4, 1.6], [2.5, 0.45, 2.05], [3, 0.5, 2.5], [4, 0.7, 3.3], [5, 0.8, 4.2], [6, 1, 5],
  [8, 1.25, 6.8], [10, 1.5, 8.5], [12, 1.75, 10.2], [14, 2, 12], [16, 2, 14], [18, 2.5, 15.5], [20, 2.5, 17.5],
  [22, 2.5, 19.5], [24, 3, 21], [27, 3, 24], [30, 3.5, 26.5], [36, 4, 32], [42, 4.5, 37.5], [48, 5, 43],
];

/** 원 지름으로 나사 표기. 탭 드릴 지름(암나사 구멍의 실선 원)이나 호칭 지름과 맞으면 M 호칭, 아니면 null.
 *  3/4 호(나사산 가는 선)를 고르면 호칭 지름을 먼저 봄 (Ø5 는 M6 탭 드릴이자 M5 호칭) */
export function threadText(d: number, arc = false): string | null {
  const byNominal = () => METRIC_THREADS.find(([n]) => Math.abs(n - d) < 0.05);
  const byDrill = () => METRIC_THREADS.find(([, , drill]) => Math.abs(drill - d) < 0.1);
  const t = arc ? (byNominal() ?? byDrill()) : (byDrill() ?? byNominal());
  return t ? `M${t[0]}` : null;
}

/** 모따기 표기: 두 다리가 같으면(45°) C1, 아니면 1×2 */
export function chamferText(a: Pt, b: Pt, prec: number): string {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  if (Math.abs(dx - dy) <= 1e-6 * Math.max(1, dx)) return 'C' + fmt(dx, prec);
  return `${fmt(dx, prec)}×${fmt(dy, prec)}`;
}

/** 선 또는 연속선/사각형에서 p 에 가장 가까운 곧은 변 (끝점 두 개). 없으면 null */
export function nearestEdge(e: Entity, p: Pt): [Pt, Pt] | null {
  let segs: [Pt, Pt][] = [];
  if (e.type === 'line') segs = [[e.a, e.b]];
  else if (e.type === 'rect') {
    const pts = shapePts(e);
    segs = pts.map((q, i) => [q, pts[(i + 1) % pts.length]]);
  } else if (e.type === 'polyline') {
    // 둥근 구간은 빼고 곧은 구간만
    for (let i = 0; i + 1 < e.pts.length + (e.closed ? 1 : 0); i++) if (!(Math.abs(e.bulges?.[i] ?? 0) > 1e-9)) segs.push([e.pts[i], e.pts[(i + 1) % e.pts.length]]);
  }
  let best: [Pt, Pt] | null = null, bd = Infinity;
  for (const s of segs) {
    const d = dist(p, closestOnSeg(s[0], s[1], p));
    if (d < bd) [bd, best] = [d, s];
  }
  return best;
}

export function closestOnSeg(a: Pt, b: Pt, p: Pt): Pt {
  const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2)) : 0;
  return { x: a.x + vx * t, y: a.y + vy * t };
}
