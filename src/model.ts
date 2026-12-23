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
  /** 3D 에서 다른 솔리드와 합칠지(기본) 뺄지(구멍, 홈) */
  solidOp?: 'cut';
  /** 회전체 각도(°). 있으면 돌출 대신 axis 를 축으로 회전 */
  revolve?: number;
  /** 원을 구(공)로. 공 아래쪽이 바닥 Z 에 닿음 (원만 의미 있음) */
  sphere?: true;
  /** 구의 높이(z 방향 지름). 지름보다 작으면 눌린 공, 크면 길쭉한 공. 없으면 지름과 같음 */
  ballHeight?: number;
  /** 솔리드를 바닥 가운데를 중심으로 기울이는 각도(°). 0 이면 똑바로 */
  tilt?: number;
  /** 기울어지는 쪽 (도면 위 각도 °, 0 오른쪽, 90 위쪽(+Y)). 윗부분이 이쪽으로 눕는다 */
  tiltDir?: number;
  /** 360° 보다 작은 회전체가 바닥면에서 아래로 돌아가면 true (기본은 위로) */
  revolveDown?: true;
  /** 회전 축 (도면 위 두 점). 없으면 도형 왼쪽 끝 세로선 */
  axis?: { a: Pt; b: Pt };
  /** 돌출 윗면/아랫면 모서리 크기(mm). 둥글게면 반지름, 모따기면 길이 */
  edgeTop?: number;
  edgeBottom?: number;
  /** 모서리 처리 방식. 없으면 둥글게 */
  edgeKind?: 'chamfer';
  /** 빼기 도형이 깎을 살(합치기 도형) id. 없으면 겹치는 모든 살을 깎음 */
  cutTargets?: string[];
  /** 쉘: 살을 이 두께(mm)만 남기고 속을 비움. 없으면 꽉 찬 솔리드 */
  shell?: number;
  /** 쉘의 열린 면 (윗면/아랫면). 없으면 사방이 막힌 빈 속 */
  shellOpen?: 'top' | 'bottom';
  /** 로프트: 이 도형(맨 아래 단면)에서 이어 갈 다른 단면 도형 id. 각 단면의 높이는 그 도형의 바닥 Z */
  loft?: string[];
  /** 레이어 이름. 없으면 '0' */
  layer?: string;
  /** 색 (#rrggbb). 없으면 레이어 색 */
  color?: string;
  /** 선 종류. 없으면 레이어 선 종류 */
  linetype?: Linetype;
  /** 불러온 도면의 실제 대시 모양 (mm, 선/빈칸 번갈아). 있으면 선 종류의 기본 모양 대신 씀 */
  dash?: number[];
  /** 3D 에서 만든 투상도의 조각이면 그 보기 이름 (투상도를 다시 만들 때 지움) */
  view?: string;
  /** 도면 시트(테두리, 표제란)의 조각이면 true (시트를 다시 만들 때 지움) */
  sheet?: true;
}

/** 도면 시트: 종이 크기와 축척, 시트 왼쪽 아래 점(도면 좌표), 표제란 내용 */
export interface SheetSpec {
  size: 'A4' | 'A3' | 'A2';
  portrait?: boolean;
  /** 도면 mm ÷ 종이 mm (2 = 1:2) */
  scale: number;
  origin: Pt;
  title: { name: string; number: string; material: string; qty: string; author: string; date: string };
}

export type Linetype = 'continuous' | 'center' | 'hidden';

/** 선 종류별 대시 패턴 (mm, 선/빈칸 번갈아). 실선은 빈 배열 */
export const LINETYPES: Record<Linetype, { name: string; dxf: string; dash: number[] }> = {
  continuous: { name: '실선', dxf: 'CONTINUOUS', dash: [] },
  center: { name: '중심선', dxf: 'CENTER', dash: [12, 3, 2, 3] },
  hidden: { name: '숨은선', dxf: 'HIDDEN', dash: [4, 2] },
};

export interface Layer {
  name: string;
  color: string;
  linetype: Linetype;
  visible: boolean;
  /** 불러온 도면의 실제 대시 모양 (mm). 있으면 선 종류의 기본 모양 대신 씀 */
  dash?: number[];
}

/** 기본 색 (흰색: 화면에서는 기본 색, 흰 종이에서는 검정) */
export const DEFAULT_COLOR = '#ffffff';

/** 기본 색 목록 (AutoCAD 색 번호 1~9 와 같은 색) */
export const PALETTE: { aci: number; hex: string; name: string }[] = [
  { aci: 1, hex: '#ff0000', name: '빨강' },
  { aci: 2, hex: '#ffff00', name: '노랑' },
  { aci: 3, hex: '#00ff00', name: '초록' },
  { aci: 4, hex: '#00ffff', name: '하늘' },
  { aci: 5, hex: '#0000ff', name: '파랑' },
  { aci: 6, hex: '#ff00ff', name: '자홍' },
  { aci: 7, hex: '#ffffff', name: '흰색/검정' },
  { aci: 8, hex: '#808080', name: '회색' },
  { aci: 9, hex: '#c0c0c0', name: '밝은 회색' },
];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** 가장 가까운 AutoCAD 색 번호 (DXF 용) */
export function nearestAci(hex: string): number {
  const c = rgb(hex);
  let best = 7, bd = Infinity;
  for (const p of PALETTE) {
    const q = rgb(p.hex);
    const d = (c[0] - q[0]) ** 2 + (c[1] - q[1]) ** 2 + (c[2] - q[2]) ** 2;
    if (d < bd) [bd, best] = [d, p.aci];
  }
  return best;
}

/** 흰 종이에 출력할 때의 색: 흰색은 검정으로 */
export function paperColor(hex: string): string {
  return hex.toLowerCase() === DEFAULT_COLOR ? '#000000' : hex;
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
  /** p 가 글자의 어디인지: 가로(기본 왼쪽), 세로(기본 글자 바닥선). CAD 의 맞춤 정렬과 같음 */
  align?: TextAlign;
  valign?: TextVAlign;
  /** 폭 비율 (기본 1) */
  wf?: number;
  /** 글자 모양 이름 (doc.textStyles) */
  style?: string;
  /** 불러온 도면에서 잰 실제 글자 폭 ÷ (크기 × 폭 비율). 글자를 고치면 지움 */
  tw?: number;
}
export type TextAlign = 'left' | 'center' | 'right';
/** base: 글자 바닥선, bottom: 아래로 내려간 획 끝, middle: 글자 높이 가운데, top: 글자 위 */
export type TextVAlign = 'base' | 'bottom' | 'middle' | 'top';

const isCJK = (ch: string) => ch.codePointAt(0)! >= 0x2e80;

/** CAD 의 글자 높이는 대문자(한글은 글자) 높이라서, 브라우저 글꼴 크기(em)는 그보다 크게.
 *  맑은 고딕: 대문자 0.72em, 한글 0.85em */
export function textEm(text: string, size: number): number {
  for (const ch of text) if (isCJK(ch)) return size / 0.85;
  return size / 0.72;
}

/** 글자 폭 어림 (도면 단위): 한글/한자는 1em, 나머지는 0.55em */
export function textWidth(text: string, size: number, wf = 1): number {
  let w = 0;
  for (const ch of text) w += isCJK(ch) ? 1 : 0.55;
  return w * textEm(text, size) * wf;
}

/** 세로 맞춤점에서 글자 바닥선까지 (글자 위쪽 방향, 도면 단위) */
export function baselineShift(v: TextVAlign | undefined, size: number): number {
  return v === 'bottom' ? size / 3 : v === 'middle' ? -size / 2 : v === 'top' ? -size : 0;
}

/** 치수가 붙은 도형의 점: 도형 id 와 그 도형의 그립 이름 (grip.ts) */
export interface PtRef {
  id: string;
  ref: string;
}

/** 치수 공차 (AutoCAD 의 DIMTOL/DIMLIM 처럼).
 *  sym: 20±0.1, dev: 20 뒤에 위/아래 편차를 겹쳐 씀, limits: 최대/최소 치수를 겹쳐 씀,
 *  basic: 이론적으로 정확한 치수 (네모 상자, 기하공차와 함께 씀).
 *  upper/lower 는 부호 있는 편차 (구멍 H7 Ø20 이면 +0.021 / 0, 축 g6 이면 -0.007 / -0.020).
 *  fit 은 치수 값 뒤에 붙는 끼워맞춤 기호 (H7, g6 등) */
export interface DimTol {
  mode: 'none' | 'sym' | 'dev' | 'limits' | 'basic';
  upper?: number;
  lower?: number;
  fit?: string;
}

export const TOL_MODES: Record<DimTol['mode'], string> = { none: '없음', sym: '± 대칭', dev: '위/아래 편차', limits: '한계 치수', basic: '이론적 정확 치수 (상자)' };

/** 선형 치수: a, b 는 측정점, pos 는 치수선이 지나가는 점 */
export interface DimEnt extends Base {
  type: 'dim';
  kind: 'horizontal' | 'vertical' | 'aligned';
  a: Pt;
  b: Pt;
  pos: Pt;
  /** 이 치수만의 글자 크기. 없으면 치수 설정 값 */
  textSize?: number;
  /** 측정점이 붙은 도형 점 (도형이 바뀌면 치수가 따라감) */
  assoc?: { a?: PtRef; b?: PtRef };
  /** 이 치수만의 공차. 없으면 치수 설정의 기본 공차 */
  tol?: DimTol;
}

/** 반지름/지름 치수 */
export interface RadDimEnt extends Base {
  type: 'rdim';
  kind: 'radius' | 'diameter';
  c: Pt;
  r: number;
  angle: number; // 라디안
  /** 이 치수만의 글자 크기. 없으면 치수 설정 값 */
  textSize?: number;
  /** 붙은 원/호 id (원이 바뀌면 치수가 따라감) */
  assoc?: string;
  /** 이 치수만의 공차. 없으면 치수 설정의 기본 공차 */
  tol?: DimTol;
}

export type GSym =
  | 'straightness' | 'flatness' | 'circularity' | 'cylindricity' | 'profileLine' | 'profileSurface'
  | 'parallelism' | 'perpendicularity' | 'angularity' | 'position' | 'concentricity' | 'symmetry' | 'runout' | 'totalRunout';

/** 기하공차. frame: 형상 공차 기입 틀 (p 는 틀 왼쪽 가운데), datum: 데이텀 기호 (p 는 글자 상자 가운데).
 *  tip 은 지시선 끝 (틀은 화살표, 데이텀은 검은 삼각형) */
export interface GTolEnt extends Base {
  type: 'gtol';
  /** frame 기하공차 틀, datum 데이텀 기호, rough 표면 거칠기 기호, note 지시선 글자 (모따기 C1, 나사 M6 등),
   *  balloon 품번 풍선 (label 이 품번), bom 부품표 (p 는 오른쪽 아래 모서리, rows) */
  kind: 'frame' | 'datum' | 'rough' | 'note' | 'balloon' | 'bom';
  p: Pt;
  tip?: Pt;
  sym?: GSym;
  /** 공차 값 글자 (예: 0.05) */
  tol?: string;
  /** 공차 앞에 Ø (원통 공차역) */
  dia?: boolean;
  /** 재료 조건: M 최대 실체, L 최소 실체 */
  mod?: 'M' | 'L';
  /** 데이텀 (예: ['A', 'B']) */
  datums?: string[];
  /** 데이텀 기호의 글자 */
  label?: string;
  /** 표면 거칠기의 가공 방법: any 가공 무관(√), remove 제거 가공(막대), keep 제거 금지(원) */
  rough?: 'any' | 'remove' | 'keep';
  /** 표면 거칠기 값(예: Ra 1.6) 또는 지시선 글자 */
  text?: string;
  /** 부품표 행: [품번, 품명, 재질, 수량, 비고] */
  rows?: string[][];
  /** 글자 크기. 없으면 치수 설정 값 */
  textSize?: number;
}

/** 블록 삽입: 블록 도형(기준점이 0,0 인 블록 좌표)을 p 에 놓음. 대칭(flip)은 블록 x 를 뒤집은 뒤 angle 만큼 회전.
 *  같은 이름의 삽입은 같은 모양 (블록을 다시 정의하면 모두 바뀜) */
export interface InsertEnt extends Base {
  type: 'insert';
  name: string;
  p: Pt;
  angle?: number;
  flip?: boolean;
  /** 배율. 없으면 1 */
  scale?: number;
  ents: Entity[];
}

export type Entity = LineEnt | PolylineEnt | RectEnt | CircleEnt | ArcEnt | TextEnt | DimEnt | RadDimEnt | GTolEnt | InsertEnt;

export interface DimStyle {
  textSize: number;
  arrowSize: number;
  precision: number;
  /** 공차 소수점 자리수 */
  tolPrecision: number;
  /** 기본 공차 (공차를 따로 정하지 않은 치수에 씀) */
  tol?: DimTol;
}

/** 단면 자르는 곳: 세로(도면 위 선 a→b 를 지나는 세로 평면) 또는 가로(높이 z) */
export type SectionSpec = { a: Pt; b: Pt } | { z: number };

export interface CadDoc {
  format: 'mycad';
  version: 1;
  units: 'mm';
  entities: Entity[];
  dimStyle: DimStyle;
  layers: Layer[];
  /** 새로 그리는 도형이 들어갈 레이어 */
  currentLayer: string;
  /** 선 종류 축척 (대시 길이 배율) */
  ltScale: number;
  /** 불러온 도면의 글자 모양 (DXF 로 저장할 때 원래 글꼴로 나가게) */
  textStyles?: TextStyle[];
  /** 투상도를 놓은 자리 (다시 만들 때 같은 자리에 그려 사용자가 넣은 치수가 맞게) */
  viewOrigin?: Pt;
  /** 단면도를 자르는 곳. 세로 단면은 도면 위 두 점(세로 평면), 가로 단면은 높이 z(바닥과 나란한 평면). 투상도를 다시 만들 때 함께 그림 */
  section?: SectionSpec;
  /** 도면 시트 (PDF 로 내보낼 종이) */
  sheet?: SheetSpec;
}

/** 글자 모양: 이름과 CAD 글꼴 파일 (shx, ttf) */
export interface TextStyle {
  name: string;
  font: string;
  bigfont?: string;
}

export function newDoc(): CadDoc {
  return {
    format: 'mycad',
    version: 1,
    units: 'mm',
    entities: [],
    dimStyle: { textSize: 5, arrowSize: 3, precision: 1, tolPrecision: 3 },
    layers: [{ name: '0', color: DEFAULT_COLOR, linetype: 'continuous', visible: true }],
    currentLayer: '0',
    ltScale: 1,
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
  const layers: Layer[] = Array.isArray(raw.layers) && raw.layers.length ? raw.layers : base.layers;
  if (!layers.some((l) => l.name === '0')) layers.unshift(base.layers[0]);
  const current = layers.some((l) => l.name === raw.currentLayer) ? raw.currentLayer : '0';
  return {
    ...base,
    entities: raw.entities,
    dimStyle: { ...base.dimStyle, ...(raw.dimStyle ?? {}) },
    layers,
    currentLayer: current,
    ltScale: raw.ltScale > 0 ? raw.ltScale : 1,
    ...(Array.isArray(raw.textStyles) ? { textStyles: raw.textStyles } : {}),
    ...((raw.section?.a && raw.section?.b) || Number.isFinite(raw.section?.z) ? { section: raw.section } : {}),
    ...(raw.sheet && raw.sheet.scale > 0 && raw.sheet.origin ? { sheet: raw.sheet } : {}),
    ...(raw.viewOrigin && isFinite(raw.viewOrigin.x) && isFinite(raw.viewOrigin.y) ? { viewOrigin: raw.viewOrigin } : {}),
  };
}

export function layerOf(doc: CadDoc, e: Entity): Layer {
  const name = e.layer ?? '0';
  return doc.layers.find((l) => l.name === name) ?? doc.layers[0];
}

/** 레이어가 켜져 있는 도형인지 */
export function isVisible(doc: CadDoc, e: Entity): boolean {
  return layerOf(doc, e).visible;
}

/** 레이어를 따르는 값까지 풀어 쓴 실제 색, 선 종류, 대시(mm, 선 종류 축척 적용). 치수는 항상 실선 */
export function effStyle(doc: CadDoc, e: Entity): { color: string; linetype: Linetype; dash: number[] } {
  const l = layerOf(doc, e);
  const color = e.color ?? l.color;
  if (e.type === 'dim' || e.type === 'rdim' || e.type === 'text' || e.type === 'gtol') return { color, linetype: 'continuous', dash: [] };
  const linetype = e.linetype ?? l.linetype;
  const base = e.dash ?? (e.linetype ? LINETYPES[e.linetype].dash : (l.dash ?? LINETYPES[l.linetype].dash));
  return { color, linetype, dash: base.map((v) => v * doc.ltScale) };
}

/** 레이어, 색, 선 종류만 뽑기 (수정 명령으로 새로 생긴 도형이 원본을 따르게) */
export function styleOf(e: Entity): Pick<Base, 'layer' | 'color' | 'linetype' | 'dash'> {
  const o: Pick<Base, 'layer' | 'color' | 'linetype' | 'dash'> = {};
  if (e.layer) o.layer = e.layer;
  if (e.color) o.color = e.color;
  if (e.linetype) o.linetype = e.linetype;
  if (e.dash) o.dash = [...e.dash];
  return o;
}

/** 3D 로 돌출 가능한 닫힌 도형인지 */
export function isClosedShape(e: Entity): e is RectEnt | CircleEnt | PolylineEnt {
  if (e.type === 'rect' || e.type === 'circle') return true;
  // 점 2개라도 호 구간이 있으면 닫힌 모양 (반원: 호 + 지름선을 결합한 것)
  return e.type === 'polyline' && e.closed && (e.pts.length >= 3 || (e.pts.length === 2 && !!e.bulges?.some((b) => Math.abs(b) > 1e-9)));
}

/** 3D 화면에 바닥 선으로 그릴 2D 도형인가: 치수·글자·기호, 투상도, 도면 시트는 종이 위 주석이라 빼고, 솔리드도 뺌 */
export function isFlat3D(e: Entity): boolean {
  if (e.view || e.sheet || is3D(e)) return false;
  return !(e.type === 'dim' || e.type === 'rdim' || e.type === 'text' || e.type === 'gtol');
}

/** 3D 솔리드가 되는 도형 (높이가 있거나 회전체, 구) */
export function is3D(e: Entity): boolean {
  return isClosedShape(e) && ((e.height ?? 0) > 0 || (e.revolve ?? 0) > 0 || (e.type === 'circle' && !!e.sphere) || !!e.loft?.length);
}

/**
 * 복사해서 id 가 바뀐 도형들의 빼기 대상·로프트 단면 id 를 새 id 로. 같이 복사되지 않은 대상은
 * keepOthers 면 원래 id 그대로(같은 도면 안 복사), 아니면 뺌(다른 도면에 붙여넣기). 단면이 다 같이 복사되지 않은 로프트는 풂
 */
export function remapSolidRefs(es: Entity[], ids: Map<string, string>, keepOthers: boolean): void {
  for (const e of es) {
    if (e.cutTargets) {
      const t = e.cutTargets.map((id) => ids.get(id) ?? (keepOthers ? id : '')).filter(Boolean);
      if (t.length) e.cutTargets = t;
      else delete e.cutTargets;
    }
    if (e.loft) {
      if (e.loft.every((id) => ids.has(id))) e.loft = e.loft.map((id) => ids.get(id)!);
      else delete e.loft;
    }
  }
}
