// 닫힌 도형을 돌출/회전해 합치고 빼서 3D 프린트용 닫힌 솔리드(메시)를 만든다 (manifold-3d 사용)
import type { ManifoldToplevel, Manifold, CrossSection, Mat4 } from 'manifold-3d';
import type { CadDoc, Entity, Pt } from './model';
import { is3D, isClosedShape, isVisible } from './model';
import { rectPts, shapePts } from './geom';

export interface SolidMesh {
  /** 꼭짓점 좌표 x,y,z (mm) */
  positions: Float32Array;
  /** 삼각형 꼭짓점 번호 (반시계 = 바깥쪽) */
  indices: Uint32Array;
}

export interface SolidResult {
  mesh: SolidMesh;
  /** 부피 mm³ */
  volume: number;
  box: { min: [number, number, number]; max: [number, number, number] };
  /** 서로 떨어진 덩어리 수 */
  parts: number;
  /** manifold 상태 ('NoError' 이면 물샐틈없는 닫힌 솔리드) */
  status: string;
}

/** 원을 나눌 조각 수: 둘레 0.5mm 마다 하나, 48~256 (4의 배수) */
export function circleSegments(r: number): number {
  const n = Math.min(256, Math.max(48, Math.ceil((2 * Math.PI * r) / 0.5)));
  return Math.ceil(n / 4) * 4;
}

/** 도형의 바깥 윤곽 (반시계) */
export function outline(e: Entity): Pt[] {
  let pts: Pt[];
  if (e.type === 'circle') {
    const n = circleSegments(e.r);
    pts = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return { x: e.c.x + e.r * Math.cos(a), y: e.c.y + e.r * Math.sin(a) };
    });
  } else pts = e.type === 'rect' ? rectPts(e.a, e.b) : shapePts(e);
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    area += p.x * q.y - q.x * p.y;
  }
  return area < 0 ? [...pts].reverse() : pts;
}

/** 회전 축이 없을 때 기본 축: 도형 왼쪽 끝을 지나는 세로선 */
export function defaultAxis(e: Entity): { a: Pt; b: Pt } {
  const pts = outline(e);
  const x = Math.min(...pts.map((p) => p.x));
  const y = Math.min(...pts.map((p) => p.y));
  return { a: { x, y }, b: { x, y: y + 1 } };
}

/** 도형 하나를 3D 솔리드로. 만들 수 없으면 null */
function solidOf(M: ManifoldToplevel, e: Entity, trash: { delete(): void }[]): Manifold | null {
  if (!isClosedShape(e)) return null;
  const z0 = e.elevation ?? 0;
  const pts = outline(e);
  if ((e.revolve ?? 0) > 0) {
    const ax = e.axis ?? defaultAxis(e);
    const L = Math.hypot(ax.b.x - ax.a.x, ax.b.y - ax.a.y);
    if (L < 1e-9) return null;
    let u = { x: (ax.b.x - ax.a.x) / L, y: (ax.b.y - ax.a.y) / L };
    // 축에서 도형 쪽으로 향하는 수직 방향 n. (n, 위, u) 가 오른손 좌표가 되도록 u 방향을 고름
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length - ax.a.x;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length - ax.a.y;
    let n = { x: -u.y, y: u.x };
    if (n.x * cx + n.y * cy < 0) {
      n = { x: -n.x, y: -n.y };
      u = { x: -u.x, y: -u.y };
    }
    // 단면 좌표: x = 축에서 떨어진 거리, y = 축 방향 위치
    let prof = pts.map((p) => [(p.x - ax.a.x) * n.x + (p.y - ax.a.y) * n.y, (p.x - ax.a.x) * u.x + (p.y - ax.a.y) * u.y] as [number, number]);
    let area = 0;
    for (let i = 0; i < prof.length; i++) area += prof[i][0] * prof[(i + 1) % prof.length][1] - prof[(i + 1) % prof.length][0] * prof[i][1];
    if (area < 0) prof = prof.reverse();
    const cs = new M.CrossSection([prof]);
    trash.push(cs);
    const rmax = Math.max(...prof.map((p) => p[0]));
    const local = M.Manifold.revolve(cs, circleSegments(rmax), Math.min(360, e.revolve!));
    trash.push(local);
    // 회전체의 x → n, y → 위(z), z(축) → u
    const m: Mat4 = [n.x, n.y, 0, 0, 0, 0, 1, 0, u.x, u.y, 0, 0, ax.a.x, ax.a.y, z0, 1];
    return local.transform(m);
  }
  const h = e.height ?? 0;
  if (h <= 0) return null;
  const cs: CrossSection = new M.CrossSection([pts.map((p) => [p.x, p.y] as [number, number])]);
  trash.push(cs);
  const ext = M.Manifold.extrude(cs, h);
  trash.push(ext);
  return ext.translate(0, 0, z0);
}

/** 문서의 3D 도형을 모두 합치고(합치기) 빼서(빼기) 하나의 솔리드로 */
export function buildSolid(M: ManifoldToplevel, doc: CadDoc): SolidResult | null {
  const trash: { delete(): void }[] = [];
  try {
    const add: Manifold[] = [];
    const cut: Manifold[] = [];
    for (const e of doc.entities) {
      if (!is3D(e) || !isVisible(doc, e)) continue;
      const s = solidOf(M, e, trash);
      if (!s) continue;
      trash.push(s);
      (e.solidOp === 'cut' ? cut : add).push(s);
    }
    if (!add.length) return null;
    let r = M.Manifold.union(add);
    trash.push(r);
    if (cut.length) {
      const c = M.Manifold.union(cut);
      trash.push(c);
      r = M.Manifold.difference(r, c);
      trash.push(r);
    }
    if (r.isEmpty()) return null;
    const g = r.getMesh();
    const np = g.numProp;
    const nv = g.vertProperties.length / np;
    const positions = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = g.vertProperties[i * np + k];
    const bb = r.boundingBox();
    const pieces = r.decompose();
    pieces.forEach((p) => p.delete());
    return {
      mesh: { positions, indices: new Uint32Array(g.triVerts) },
      volume: r.volume(),
      box: { min: [...bb.min] as [number, number, number], max: [...bb.max] as [number, number, number] },
      parts: pieces.length,
      status: r.status(),
    };
  } finally {
    for (const t of trash) t.delete();
  }
}

/** 메시가 물샐틈없는지 직접 확인: 모든 모서리를 정확히 두 삼각형이 반대 방향으로 공유 */
export function isWatertight(m: SolidMesh): boolean {
  const edges = new Map<string, number>();
  const t = m.indices;
  if (!t.length) return false;
  for (let i = 0; i < t.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = t[i + k], b = t[i + ((k + 1) % 3)];
      const key = `${a},${b}`;
      if (edges.has(key)) return false; // 같은 방향 모서리가 두 번 = 뒤집히거나 겹침
      edges.set(key, 1);
    }
  }
  for (const key of edges.keys()) {
    const [a, b] = key.split(',');
    if (!edges.has(`${b},${a}`)) return false;
  }
  return true;
}

let loading: Promise<ManifoldToplevel> | null = null;
/** manifold-3d WASM 을 한 번만 불러온다 */
export function loadManifold(locateFile?: () => string): Promise<ManifoldToplevel> {
  loading ??= import('manifold-3d').then(async ({ default: Module }) => {
    const M = await Module(locateFile ? { locateFile } : undefined);
    M.setup();
    return M;
  });
  return loading;
}
