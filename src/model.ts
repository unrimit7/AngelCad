// AngelCAD 문서 모델. 좌표 단위는 mm, y축은 위쪽이 + (CAD 관례)

export interface Pt {
  x: number;
  y: number;
}

interface Base {
  id: string;
  /** 3D 돌출 높이 (닫힌 도형만 의미 있음, 0 이면 2D) */
  height?: number;
  /** 3D 바닥 높이 (z) */
  elevation?: number;
}

export interface LineEnt extends Base {
  type: 'line';
  a: Pt;
  b: Pt;
}

export interface PolylineEnt extends Base {
  type: 'polyline';
  pts: Pt[];
  closed: boolean;
  /** 구간 i(pts[i]→pts[i+1]) 의 볼록 정도 tan(중심각/4). 0 이면 직선, + 면 반시계 호. 없으면 모두 직선 */
  bulges?: number[];
}

export interface RectEnt extends Base {
  type: 'rect';
  a: Pt;
  b: Pt;
}

export interface CircleEnt extends Base {
  type: 'circle';
  c: Pt;
  r: number;
}

/** 호: 중심 c, 반지름 r, a0 에서 a1 까지 반시계 방향 (라디안) */
export interface ArcEnt extends Base {
  type: 'arc';
  c: Pt;
  r: number;
  a0: number;
  a1: number;
}

export interface TextEnt extends Base {
  type: 'text';
  p: Pt;
  text: string;
  size: number;
  /** 회전 각도 (라디안) */
  angle?: number;
}

/** 선형 치수: a, b 는 측정점, pos 는 치수선이 지나가는 점 */
export interface DimEnt extends Base {
  type: 'dim';
  kind: 'horizontal' | 'vertical' | 'aligned';
  a: Pt;
  b: Pt;
  pos: Pt;
}

/** 반지름/지름 치수 */
export interface RadDimEnt extends Base {
  type: 'rdim';
  kind: 'radius' | 'diameter';
  c: Pt;
  r: number;
  angle: number; // 라디안
}

export type Entity = LineEnt | PolylineEnt | RectEnt | CircleEnt | ArcEnt | TextEnt | DimEnt | RadDimEnt;

export interface DimStyle {
  textSize: number;
  arrowSize: number;
  precision: number;
}

export interface CadDoc {
  format: 'mycad';
  version: 1;
  units: 'mm';
  entities: Entity[];
  dimStyle: DimStyle;
}

export function newDoc(): CadDoc {
  return {
    format: 'mycad',
    version: 1,
    units: 'mm',
    entities: [],
    dimStyle: { textSize: 5, arrowSize: 3, precision: 1 },
  };
}

let idCounter = 0;
export function newId(): string {
  idCounter += 1;
  return `e${Date.now().toString(36)}${idCounter.toString(36)}`;
}

export function cloneEntity<T extends Entity>(e: T): T {
  return JSON.parse(JSON.stringify(e)) as T;
}

export function parseDoc(text: string): CadDoc {
  const raw = JSON.parse(text);
  if (!raw || raw.format !== 'mycad' || !Array.isArray(raw.entities)) {
    throw new Error('AngelCAD 파일 형식이 아닙니다.');
  }
  const base = newDoc();
  return {
    ...base,
    entities: raw.entities,
    dimStyle: { ...base.dimStyle, ...(raw.dimStyle ?? {}) },
  };
}

/** 3D 로 돌출 가능한 닫힌 도형인지 */
export function isClosedShape(e: Entity): e is RectEnt | CircleEnt | PolylineEnt {
  return e.type === 'rect' || e.type === 'circle' || (e.type === 'polyline' && e.closed && e.pts.length >= 3);
}
