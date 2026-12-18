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
  /** 만들다 뺀 것 (예: 모서리가 너무 커서 둥글리기를 못 함) */
  warnings: string[];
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

/** 도형 윤곽 상자의 가운데 */
function shapeCenter(e: Entity): Pt {
  const pts = outline(e);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/** 회전 축을 방향(v 세로, h 가로)과 도형 가운데에서 축까지 거리로. 기울어진 선을 축으로 골랐으면 dir 은 null.
 *  거리는 세로축이면 가운데에서 왼쪽(−x) 으로, 가로축이면 아래쪽(−y) 으로 잰 값 (음수면 반대쪽) */
export function axisOffset(e: Entity): { dir: 'v' | 'h' | null; dist: number } {
  const ax = e.axis ?? defaultAxis(e);
  const c = shapeCenter(e);
  if (Math.abs(ax.b.x - ax.a.x) < 1e-9) return { dir: 'v', dist: c.x - ax.a.x };
  if (Math.abs(ax.b.y - ax.a.y) < 1e-9) return { dir: 'h', dist: c.y - ax.a.y };
  return { dir: null, dist: 0 };
}

/** 축이 도형 끝(세로축은 왼쪽 끝, 가로축은 아래 끝)에 올 때의 거리 */
export function edgeDist(e: Entity, dir: 'v' | 'h'): number {
  const pts = outline(e);
  const vs = pts.map((p) => (dir === 'v' ? p.x : p.y));
  return (Math.max(...vs) - Math.min(...vs)) / 2;
}

/** 방향과 거리로 회전 축 만들기 (axisOffset 의 반대) */
export function axisAt(e: Entity, dir: 'v' | 'h', dist: number): { a: Pt; b: Pt } {
  const c = shapeCenter(e);
  return dir === 'v' ? { a: { x: c.x - dist, y: c.y }, b: { x: c.x - dist, y: c.y + 1 } } : { a: { x: c.x, y: c.y - dist }, b: { x: c.x + 1, y: c.y - dist } };
}

/** 회전 축이 없을 때 기본 축: 도형 왼쪽 끝을 지나는 세로선 */
export function defaultAxis(e: Entity): { a: Pt; b: Pt } {
  const pts = outline(e);
  const x = Math.min(...pts.map((p) => p.x));
  const y = Math.min(...pts.map((p) => p.y));
  return { a: { x, y }, b: { x, y: y + 1 } };
}

/** 도형 하나를 3D 솔리드로 (기울기 적용). 만들 수 없으면 null */
function solidOf(M: ManifoldToplevel, e: Entity, trash: { delete(): void }[], warnings: string[]): Manifold | null {
  const s = solidUpright(M, e, trash, warnings);
  const tilt = e.tilt ?? 0;
  if (!s || Math.abs(tilt) < 1e-9) return s;
  // 바닥 가운데를 중심으로: 기울일 방향을 +x 로 돌려놓고 y 축으로 기울인 뒤 되돌림 (윗부분이 그 방향으로 눕는다)
  const bb = s.boundingBox();
  const px = (bb.min[0] + bb.max[0]) / 2, py = (bb.min[1] + bb.max[1]) / 2, pz = bb.min[2];
  const dir = e.tiltDir ?? 0;
  const steps = [s.translate(-px, -py, -pz)];
  steps.push(steps[steps.length - 1].rotate(0, 0, -dir));
  steps.push(steps[steps.length - 1].rotate(0, tilt, 0));
  steps.push(steps[steps.length - 1].rotate(0, 0, dir));
  steps.push(steps[steps.length - 1].translate(px, py, pz));
  trash.push(...steps.slice(0, -1));
  return steps[steps.length - 1];
}

function solidUpright(M: ManifoldToplevel, e: Entity, trash: { delete(): void }[], warnings: string[]): Manifold | null {
  if (!isClosedShape(e)) return null;
  const z0 = e.elevation ?? 0;
  if (e.type === 'circle' && e.sphere) {
    const h = e.ballHeight && e.ballHeight > 0 ? e.ballHeight : 2 * e.r;
    const ball = M.Manifold.sphere(e.r, circleSegments(e.r));
    trash.push(ball);
    const s = ball.scale([1, 1, h / (2 * e.r)]);
    trash.push(s);
    return s.translate(e.c.x, e.c.y, z0 + h / 2);
  }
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
    let local = M.Manifold.revolve(cs, circleSegments(rmax), Math.min(360, e.revolve!));
    trash.push(local);
    // 회전 방향: 기본은 바닥면에서 위(+z)로, revolveDown 이면 아래로 (회전체 y 를 뒤집음)
    if (e.revolveDown) {
      local = local.mirror([0, 1, 0]);
      trash.push(local);
    }
    // 회전체의 x → n, y → 위(z), z(축) → u
    const m: Mat4 = [n.x, n.y, 0, 0, 0, 0, 1, 0, u.x, u.y, 0, 0, ax.a.x, ax.a.y, z0, 1];
    return local.transform(m);
  }
  const h = e.height ?? 0;
  if (h <= 0) return null;
  const top = e.edgeTop ?? 0, bot = e.edgeBottom ?? 0;
  if (top > 0 || bot > 0) {
    const s = edgedPrism(M, pts, z0, h, top, bot, e.edgeKind === 'chamfer', e.solidOp === 'cut');
    if (s) return s;
    warnings.push(`모서리 ${fmtMM(Math.max(top, bot))}mm 는 이 도형에 너무 커서 모서리 처리를 뺐어요`);
  }
  const cs: CrossSection = new M.CrossSection([pts.map((p) => [p.x, p.y] as [number, number])]);
  trash.push(cs);
  const ext = M.Manifold.extrude(cs, h);
  trash.push(ext);
  return ext.translate(0, 0, z0);
}

const fmtMM = (v: number) => String(Math.round(v * 100) / 100);

/** 높이에 따른 (z, 안으로 들어간 거리) 단면 목록: 아래 모서리 → 위 모서리 */
export function edgeRings(h: number, top: number, bot: number, chamfer: boolean): [number, number][] {
  const quarter = (r: number) => (chamfer ? 1 : Math.max(4, circleSegments(r) / 4));
  const rings: [number, number][] = [];
  if (bot > 0) {
    const K = quarter(bot);
    for (let k = 0; k <= K; k++) {
      const t = k / K;
      // 둥글게: 중심 (bot, bot) 반지름 bot 인 사분원. 모따기: 직선
      rings.push(chamfer ? [bot * t, bot * (1 - t)] : [bot - bot * Math.cos((t * Math.PI) / 2), bot - bot * Math.sin((t * Math.PI) / 2)]);
    }
  } else rings.push([0, 0]);
  if (top > 0) {
    const K = quarter(top);
    for (let k = 0; k <= K; k++) {
      const t = k / K;
      const ring: [number, number] = chamfer ? [h - top + top * t, top * t] : [h - top + top * Math.sin((t * Math.PI) / 2), top - top * Math.cos((t * Math.PI) / 2)];
      if (k === 0 && Math.abs(ring[0] - rings[rings.length - 1][0]) < 1e-9) continue;
      rings.push(ring);
    }
  } else rings.push([h, 0]);
  return rings;
}

/**
 * 윗면/아랫면 모서리를 둥글리거나 모따기한 돌출. 각 꼭짓점을 마이터 방향으로 안쪽(빼기 도형은 바깥쪽,
 * 구멍 입구가 넓어지게)으로 옮긴 단면을 층층이 이어 붙인다. 모서리가 너무 커서 단면이 뒤집히면 null
 */
function edgedPrism(M: ManifoldToplevel, pts: Pt[], z0: number, h: number, top: number, bot: number, chamfer: boolean, outward: boolean): Manifold | null {
  if (top + bot > h + 1e-9) return null;
  const n = pts.length;
  // 각 꼭짓점의 마이터 벡터 (바깥 법선 두 개의 평균을 꺾인 만큼 늘림)
  const nrm = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: (q.y - p.y) / L, y: -(q.x - p.x) / L };
  });
  const miter = pts.map((_, i) => {
    const a = nrm[(i + n - 1) % n], b = nrm[i];
    const k = 1 + a.x * b.x + a.y * b.y;
    if (k < 1e-6) return null;
    return { x: (a.x + b.x) / k, y: (a.y + b.y) / k };
  });
  if (miter.some((m) => !m)) return null;
  const sgn = outward ? 1 : -1;
  const ringAt = (d: number) => pts.map((p, i) => ({ x: p.x + sgn * d * miter[i]!.x, y: p.y + sgn * d * miter[i]!.y }));
  // 가장 많이 들어간 단면에서 변 방향이 뒤집히면 모서리가 너무 큼
  for (const d of [top, bot]) {
    if (d <= 0) continue;
    const r = ringAt(d);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if ((r[j].x - r[i].x) * (pts[j].x - pts[i].x) + (r[j].y - r[i].y) * (pts[j].y - pts[i].y) <= 1e-12) return null;
    }
  }
  const rings = edgeRings(h, top, bot, chamfer);
  const R = rings.length;
  const vp = new Float32Array(R * n * 3);
  rings.forEach(([z, d], j) => {
    ringAt(d).forEach((p, i) => vp.set([p.x, p.y, z0 + z], (j * n + i) * 3));
  });
  const tris: number[] = [];
  for (let j = 0; j < R - 1; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + ((i + 1) % n), c = b + n, d = a + n;
      tris.push(a, b, c, a, c, d);
    }
  }
  const cap = (j: number, up: boolean) => {
    const poly = ringAt(rings[j][1]).map((p) => [p.x, p.y] as [number, number]);
    for (const t of M.triangulate([poly])) {
      if (up) tris.push(j * n + t[0], j * n + t[1], j * n + t[2]);
      else tris.push(j * n + t[0], j * n + t[2], j * n + t[1]);
    }
  };
  cap(0, false);
  cap(R - 1, true);
  try {
    const mesh = new M.Mesh({ numProp: 3, vertProperties: vp, triVerts: new Uint32Array(tris) });
    const m = new M.Manifold(mesh);
    if (m.status() !== 'NoError' || m.volume() <= 0) {
      m.delete();
      return null;
    }
    return m;
  } catch {
    return null;
  }
}

/** 문서의 3D 도형을 모두 합치고(합치기) 빼서(빼기) 하나의 솔리드로 */
export function buildSolid(M: ManifoldToplevel, doc: CadDoc): SolidResult | null {
  const trash: { delete(): void }[] = [];
  try {
    const warnings: string[] = [];
    const add: Manifold[] = [];
    const cut: Manifold[] = [];
    for (const e of doc.entities) {
      if (!is3D(e) || !isVisible(doc, e)) continue;
      const s = solidOf(M, e, trash, warnings);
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
      warnings,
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

/** 단면: 자르는 선(도면 위 두 점)을 지나는 세로 평면으로 자른 결과 (단면 좌표) */
export interface SectionResult {
  /** 평면 뒤쪽(보는 사람 반대쪽)에 남은 반쪽. 좌표는 (선 방향 거리, 높이 z, 보는 사람 쪽 거리) */
  half: SolidMesh;
  /** 잘린 면 윤곽 (선 방향 거리, 높이). 구멍은 안쪽 고리 (짝홀 규칙) */
  polys: [number, number][][];
}

/**
 * 솔리드를 선 a→b 를 지나는 세로 평면으로 자른다. 보는 사람은 선의 오른쪽에서 왼쪽(선 방향의 왼쪽 법선 쪽)을
 * 바라보고, 그쪽 반이 남는다. 가로로 왼쪽→오른쪽 그은 선이면 정면에서 보는 것과 같다. 평면이 솔리드를 못 지나면 null
 */
export function sectionSolid(M: ManifoldToplevel, mesh: SolidMesh, a: Pt, b: Pt): SectionResult | null {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 1e-9) return null;
  const d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  const n = { x: -d.y, y: d.x };
  // 월드 → 단면 좌표: x' = d·(p-a), y' = z, z' = -n·(p-a) (행렬식 +1, 열 우선)
  return cutLocal(M, mesh, [d.x, 0, -n.x, 0, d.y, 0, -n.y, 0, 0, 1, 0, 0, -(d.x * a.x + d.y * a.y), 0, n.x * a.x + n.y * a.y, 1]);
}

/**
 * 솔리드를 높이 z 의 가로 평면(바닥과 나란함)으로 자른다. 위에서 내려다보고 아래쪽 반이 남는다.
 * 단면 좌표는 (x, y, z - 높이) 라서 평면도와 같은 방향. 평면이 솔리드를 못 지나면 null
 */
export function sectionSolidZ(M: ManifoldToplevel, mesh: SolidMesh, z: number): SectionResult | null {
  return cutLocal(M, mesh, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -z, 1]);
}

/** 단면 좌표로 옮긴 뒤 z'=0 에서 잘린 면과 z'<=0 반쪽 */
function cutLocal(M: ManifoldToplevel, mesh: SolidMesh, m: Mat4): SectionResult | null {
  const trash: { delete(): void }[] = [];
  try {
    const src = new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(mesh.positions), triVerts: Uint32Array.from(mesh.indices) }));
    trash.push(src);
    const local = src.transform(m);
    trash.push(local);
    const cs = local.slice(0);
    trash.push(cs);
    const polys = cs.toPolygons().map((p) => p.map((q) => [q[0], q[1]] as [number, number]));
    if (!polys.length) return null;
    const half = local.trimByPlane([0, 0, -1], 0); // z' <= 0 (평면 뒤쪽)
    trash.push(half);
    if (half.isEmpty()) return null;
    const g = half.getMesh();
    const np = g.numProp, nv = g.vertProperties.length / np;
    const positions = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = g.vertProperties[i * np + k];
    return { half: { positions, indices: new Uint32Array(g.triVerts) }, polys };
  } finally {
    for (const t of trash) t.delete();
  }
}
