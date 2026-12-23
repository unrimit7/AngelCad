import './style.css';
import {
  baselineShift, cloneEntity, textEm, textWidth, DEFAULT_COLOR, effStyle, is3D, isClosedShape, isVisible, LINETYPES, remapSolidRefs, newDoc, newId, PALETTE, paperColor, parseDoc, TOL_MODES,
  type CadDoc, type DimTol, type GSym, type GTolEnt, type Entity, type InsertEnt, type Linetype, type Pt, type SheetSpec, type SectionSpec,
} from './model';
import {
  boxSelect, dist, docBBox, entityPrims, findSnap, nearestSnap, orthoSnap, fmt, hitTest, mid, ortho, parseCoord,
  snapToGrid, sub, translateEntity, dimValue, devTexts, trackAngles, trackSnap, type BBox, type Prim, type SnapPt,
  type TrackResult, type TrackSource,
} from './geom';
import { BOM_COLS, GSYMS } from './gtol';
import { fitDeviations } from './iso286';
import { chamferText, closestOnSeg, nearestEdge, threadText } from './callout';
import { blocksFromJson, docBlocks, libraryFile, loadLibrary, makeBlock, mergeLibrary, newInsert, nextBlockName, putLibrary, saveLibrary, type BlockDef } from './blocks';
import {
  arc3, arcCSE, asPolyline, explodeEntity, extendEntity, filletAll, filletLines, filletVertex, joinEntities, mirror, offsetEntity,
  baseElevation, pickOn, parseRatio, rotation, scaling, setBaseElevation, sharedVertex, transformEntity, trimEntity, type Xform,
} from './edit';
import { hangulToKeys } from './hangul';
import { gripsOf, moveGrip } from './grip';
import { attachRadDim, syncAssoc } from './assoc';
import { addMissingLayers, loadClip, makeClip, pasteClip, saveClip, type Clip } from './clip';
import { decodeDXF, parseDXF, sniffKind } from './dxf';
import { dxfBytes, toDXF, toSVG } from './export';
import type { View3D } from './view3d';
import { axisAt, axisOffset, edgeDist } from './solid';
import { APP_VERSION, checkForUpdate, setupInstall, setupUpdates } from './pwa';

type Tool =
  | 'select' | 'line' | 'polyline' | 'rect' | 'circle' | 'arc' | 'text' | 'dim' | 'adim' | 'rdim' | 'ddim'
  | 'move' | 'copy' | 'rotate' | 'mirror' | 'scale' | 'offset' | 'trim' | 'extend' | 'fillet' | 'explode' | 'join' | 'paste' | 'copybase' | 'gtol' | 'datum' | 'rough' | 'note' | 'chamdim' | 'thread' | 'balloon' | 'bom' | 'block' | 'insertblk';

const TOOL_NAMES: Record<Tool, string> = {
  select: '선택', line: '선', polyline: '연속선', rect: '사각형', circle: '원', arc: '호', text: '글자',
  dim: '선형 치수', adim: '정렬 치수', rdim: '반지름 치수', ddim: '지름 치수', move: '이동', copy: '복사',
  rotate: '회전', mirror: '대칭', scale: '확대/축소', offset: '간격띄우기', trim: '자르기', extend: '연장', fillet: '모깎기', explode: '분해', join: '결합', paste: '붙여넣기', copybase: '기준점 복사', gtol: '기하공차', datum: '데이텀', rough: '표면 거칠기', note: '지시선', chamdim: '모따기 표기', thread: '나사 표기', balloon: '풍선', bom: '부품표', block: '블록 만들기', insertblk: '블록 삽입',
};

/** 명령어 (AutoCAD 단축 명령과 같게). 치고 Space/Enter */
const COMMANDS: Record<string, Tool | 'erase' | 'fit' | 'layers' | 'views' | 'sheet' | 'section' | 'insert' | 'loft'> = {
  l: 'line', line: 'line', pl: 'polyline', p: 'polyline', rec: 'rect', r: 'rect', c: 'circle', ci: 'circle', a: 'arc', arc: 'arc',
  t: 'text', dt: 'text', d: 'dim', dli: 'dim', dal: 'adim', dra: 'rdim', ddi: 'ddim', tol: 'gtol', tolerance: 'gtol', datum: 'datum', copybase: 'copybase',
  rough: 'rough', le: 'note', leader: 'note', qleader: 'note', dch: 'chamdim', chamferdim: 'chamdim', dth: 'thread', thread: 'thread', balloon: 'balloon', bal: 'balloon', bom: 'bom', b: 'block', block: 'block', i: 'insert', insert: 'insert',
  m: 'move', co: 'copy', cp: 'copy', ro: 'rotate', mi: 'mirror', sc: 'scale', scale: 'scale', o: 'offset', tr: 'trim', ex: 'extend', f: 'fillet',
  x: 'explode', j: 'join', e: 'erase', z: 'fit', la: 'layers', vb: 'views', viewbase: 'views', sheet: 'sheet', sec: 'section', section: 'section', loft: 'loft',
};
/** 명령 전에 객체를 먼저 골라야 하는 명령 */
const NEEDS_SEL: Tool[] = ['move', 'copy', 'rotate', 'mirror', 'scale', 'explode', 'join', 'copybase', 'block'];

const AUTOSAVE_KEY = 'mycad.autosave.v1';
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

// ---------------- 상태 ----------------
let doc: CadDoc = loadAutosave() ?? newDoc();
let selection = new Set<string>();
let tool: Tool = 'select';
let pts: Pt[] = []; // 현재 명령에서 찍은 점들
let pickedCircle: Entity | null = null;
let picking = false; // 명령 전에 객체를 고르는 중 (Enter 로 확정)
let arcCenter = false; // 호: 중심점부터 입력
let offsetDist = 10; // 마지막 간격띄우기 거리
let offsetAsk = true; // 간격띄우기: 거리 입력 단계
let offsetTarget: Entity | null = null;
let filletR = 0; // 모깎기 반지름
let filletAskR = false;
let filletPoly = false; // 모깎기: 연속선 전체 모서리
let filletFirst: { e: Entity; p: Pt } | null = null;
/** 확대/축소: 길이를 지정할 변(원은 지름). 있으면 숫자는 비율이 아니라 그 변의 새 길이 */
let scaleRef: { name: string; len: number; prims: Prim[] } | null = null;
let scaleTwoPts = false; // 확대/축소: 두 점으로 길이 재는 중
let mirrorAsk = false; // 대칭: 원본 삭제 여부 묻는 중
/** 마지막으로 쓴 기하공차 틀 내용 (다음 틀의 기본값) */
/** 마지막 표면 거칠기 (다음 기호 기본값) */
let lastRough: Pick<GTolEnt, 'rough' | 'text'> = { rough: 'remove', text: 'Ra 1.6' };
/** 모따기/나사 표기에서 고른 도형으로 만든 글자 (놓을 곳 클릭 전) */
let calloutText = '';
/** 블록 삽입 도구가 놓을 블록 */
let pendingBlock: BlockDef | null = null;
let lastGtol: Pick<GTolEnt, 'sym' | 'tol' | 'dia' | 'mod' | 'datums'> = { sym: 'position', tol: '0.05', dia: true, datums: ['A'] };
let clip: Clip | null = null; // Ctrl+C/X 로 담은 도형 (localStorage 에도 저장)
let pasting: Clip | null = null; // 붙여넣기 중인 내용
/** 그립 편집 중: base 는 잡은 그립 위치, items 는 그 위치에 그립이 있는 선택 도형들 */
let gripDrag: { base: Pt; items: { id: string; ref: string }[]; start: Pt; moved: boolean } | null = null;
const view = { cx: 0, cy: 0, scale: 3 }; // scale: 화면 px / mm
const toggles = { grid: true, gridSnap: false, osnap: true, ortho: false, polar: false, otrack: true };
/** 극좌표 추적 각도 단위(도) */
const POLAR_INC = 45;
/** 객체 스냅 추적: 커서를 잠시 올려 획득한 점(최대 7개), 지금 맞춘 추적선 */
let acquired: Pt[] = [];
let track: TrackResult | null = null;
let acqAt: Pt | null = null;
let acqTimer = 0;
let cursor: Pt = { x: 0, y: 0 }; // 스냅 적용된 커서 (world)
let rawCursor: Pt = { x: 0, y: 0 };
let mouseScreen: Pt | null = null;
let snap: SnapPt | null = null;
let shiftDown = false;
let ctrlDown = false; // Ctrl: 객체 위 가까운 점, Ctrl+Shift: 수평/수직으로 객체와 만나는 점
let boxStart: { s: Pt; w: Pt } | null = null;
let panning: { sx: number; sy: number; cx: number; cy: number } | null = null;
let lastTool: Tool | null = null; // Enter/Space 로 다시 실행할 마지막 명령
const undoStack: string[] = [];
const redoStack: string[] = [];
let fileHandle: FileSystemFileHandle | null = null;
let view3d: View3D | null = null;
let viewMode: '2d' | 'split' | '3d' = '2d';
/** 터치 화면용 모양(큰 버튼, 키패드). 처음엔 기기에 맞춰 자동, 위쪽 '터치' 버튼으로 바꾸면 기억 */
const TOUCH_UI_KEY = 'angelcad.touchUI';
let touchUI = localStorage.getItem(TOUCH_UI_KEY) ? localStorage.getItem(TOUCH_UI_KEY) === 'on' : matchMedia('(pointer: coarse)').matches;
/** 마지막 입력이 손가락이었는지 (잡히는 거리를 넓힘) */
let lastTouch = false;
/** 손가락 하나로 누르고 있는 중. 점은 뗄 때 찍음 (그동안 돋보기로 손가락 아래를 보여줌) */
let touchTap: { id: number; s: Pt; moved: boolean; grip: boolean } | null = null;
/** 화면 px 거리: 손가락이면 넓게 */
const tpx = (n: number) => (lastTouch ? n * 2.2 : n);

const canvas = $<HTMLCanvasElement>('#canvas');
const ctx = canvas.getContext('2d')!;
const cmd = $<HTMLInputElement>('#cmd');
const promptEl = $('#prompt');
const dyn = $('#dyn');

// ---------------- 좌표 변환 ----------------
function toScreen(p: Pt): Pt {
  return { x: (p.x - view.cx) * view.scale + canvas.clientWidth / 2, y: canvas.clientHeight / 2 - (p.y - view.cy) * view.scale };
}
function toWorld(s: Pt): Pt {
  return { x: (s.x - canvas.clientWidth / 2) / view.scale + view.cx, y: (canvas.clientHeight / 2 - s.y) / view.scale + view.cy };
}

/** 화면에 보이는 그리드 간격 (1, 2, 5 × 10^n mm, 최소 10px) */
function gridStep(): number {
  const minWorld = 10 / view.scale;
  const p = Math.pow(10, Math.floor(Math.log10(minWorld)));
  for (const k of [1, 2, 5, 10]) if (p * k >= minWorld) return p * k;
  return p * 10;
}

// ---------------- 기록 ----------------
function snapshot(): string {
  return JSON.stringify(doc);
}
function commit(mutate: () => void) {
  undoStack.push(snapshot());
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
  const before = new Map(doc.entities.map((e) => [e.id, JSON.stringify(e)]));
  mutate();
  syncAssoc(doc, before);
  changed();
}
function undo() {
  const s = undoStack.pop();
  if (!s) return toast('더 이상 되돌릴 수 없어요');
  redoStack.push(snapshot());
  doc = JSON.parse(s);
  selection.clear();
  changed();
}
function redo() {
  const s = redoStack.pop();
  if (!s) return;
  undoStack.push(snapshot());
  doc = JSON.parse(s);
  selection.clear();
  changed();
}
function changed() {
  try {
    localStorage.setItem(AUTOSAVE_KEY, snapshot());
  } catch {
    /* 저장 공간 부족 시 무시 */
  }
  for (const id of [...selection]) {
    const e = doc.entities.find((x) => x.id === id);
    if (!e || !isVisible(doc, e)) selection.delete(id);
  }
  renderLayerSel();
  renderProps();
  view3d?.update(doc);
  draw();
}
function loadAutosave(): CadDoc | null {
  try {
    const s = localStorage.getItem(AUTOSAVE_KEY);
    return s ? parseDoc(s) : null;
  } catch {
    return null;
  }
}
/** 기하공차 틀/데이텀 기호를 놓고 골라서 속성창에서 바로 고치게 */
function placeGtol(p: Pt, tip?: Pt) {
  const e = newGtol(p, tip);
  addEntity(e);
  setTool('select');
  selection.add(e.id);
  renderProps();
  draw();
}

/** 도면의 풍선 품번 (보이는 레이어) */
const balloonLabels = () => visEnts().flatMap((e) => (e.type === 'gtol' && e.kind === 'balloon' && e.label ? [e.label] : []));

/** 풍선 품번으로 부품표 행. 이미 있는 표의 같은 품번 행 내용은 그대로, 풍선이 없는 행도 남김 */
function bomRowsFromBalloons(old?: GTolEnt): string[][] {
  const rows = new Map((old?.rows ?? []).map((r) => [r[0], r]));
  for (const l of balloonLabels()) if (!rows.has(l)) rows.set(l, [l, '', '', '1', '']);
  return [...rows.values()].sort((a, b) => a[0].localeCompare(b[0], 'ko', { numeric: true }));
}

const hit2 = (tip: Pt, p: Pt) => (dist(tip, p) > 1e-9 ? tip : undefined);

/** 모따기/나사 표기: 클릭한 선이나 원으로 글자와 지시선 끝 */
function calloutPick(p: Pt): { text: string; tip: Pt } | null {
  if (tool === 'chamdim') {
    const e = pickEntity(p, (x) => x.type === 'line' || x.type === 'polyline' || x.type === 'rect');
    const edge = e && nearestEdge(e, p);
    return edge ? { text: chamferText(edge[0], edge[1], doc.dimStyle.precision), tip: closestOnSeg(edge[0], edge[1], p) } : null;
  }
  const e = pickEntity(p, (x) => x.type === 'circle' || x.type === 'arc');
  if (e?.type !== 'circle' && e?.type !== 'arc') return null;
  const d = e.r * 2;
  const a = Math.atan2(p.y - e.c.y, p.x - e.c.x);
  return { text: threadText(d, e.type === 'arc') ?? `M${fmt(d, doc.dimStyle.precision)}`, tip: { x: e.c.x + e.r * Math.cos(a), y: e.c.y + e.r * Math.sin(a) } };
}

function newGtol(p: Pt, tip?: Pt, id = newId()): GTolEnt {
  const base = { id, type: 'gtol' as const, p: { ...p }, ...(tip ? { tip: { ...tip } } : {}) };
  if (tool === 'balloon') {
    // 아직 안 쓴 가장 작은 품번
    const used = new Set(balloonLabels());
    let k = 1;
    while (used.has(String(k))) k++;
    return { ...base, kind: 'balloon', label: String(k) };
  }
  if (tool === 'bom') return { id, type: 'gtol', kind: 'bom', p: { ...p }, rows: bomRowsFromBalloons(doc.entities.find((e) => e.type === 'gtol' && e.kind === 'bom') as GTolEnt | undefined) };
  if (tool === 'rough') return { ...base, kind: 'rough', ...structuredClone(lastRough) };
  if (tool === 'note' || tool === 'chamdim' || tool === 'thread') return { ...base, kind: 'note', text: calloutText || '주석' };
  if (tool === 'datum') {
    // 아직 안 쓴 데이텀 글자 (A, B, C, ...)
    const used = new Set(doc.entities.flatMap((e) => (e.type === 'gtol' && e.kind === 'datum' ? [e.label] : [])));
    const label = 'ABCDEFGHJKLMNPRSTUVWXYZ'.split('').find((c) => !used.has(c)) ?? 'A';
    return { ...base, kind: 'datum', label };
  }
  return { ...base, kind: 'frame', ...structuredClone(lastGtol) };
}

function addEntity(e: Entity) {
  if (!e.layer && doc.currentLayer !== '0') e.layer = doc.currentLayer;
  commit(() => doc.entities.push(e));
}

// ---------------- 도구 ----------------
function setTool(t: Tool) {
  tool = t;
  acquired = [];
  if (t !== 'select') lastTool = t;
  pts = [];
  calloutText = '';
  pickedCircle = null;
  boxStart = null;
  picking = false;
  arcCenter = false;
  offsetAsk = true;
  offsetTarget = null;
  filletAskR = false;
  filletPoly = false;
  filletFirst = null;
  mirrorAsk = false;
  scaleRef = null;
  scaleTwoPts = false;
  gripDrag = null;
  document.querySelectorAll<HTMLButtonElement>('#tools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  if (NEEDS_SEL.includes(t)) picking = selection.size === 0;
  else if (t !== 'select') selection.clear();
  cmd.value = '';
  updatePrompt();
  renderProps();
  draw();
  if (!picking && (t === 'explode' || t === 'join')) runOnSelection();
}

/** 분해/결합: 고른 객체에 바로 실행 */
function runOnSelection() {
  const sel = doc.entities.filter((e) => selection.has(e.id));
  if (tool === 'explode') {
    const parts = new Map<string, Entity[]>();
    for (const e of sel) {
      const r = explodeEntity(e, doc.dimStyle);
      if (r) parts.set(e.id, r);
    }
    if (parts.size) commit(() => { doc.entities = doc.entities.flatMap((e) => parts.get(e.id) ?? [e]); });
    toast(parts.size ? `${parts.size}개를 분해했어요` : '분해할 수 있는 도형이 없어요 (사각형, 연속선, 치수만 돼요)');
  } else if (tool === 'join') {
    const r = joinEntities(sel);
    if (r.add.length) commit(() => { doc.entities = [...doc.entities.filter((e) => !r.remove.includes(e.id)), ...r.add]; });
    toast(r.add.length ? `${r.remove.length}개를 ${r.add.length}개로 결합했어요` : '끝점이 맞닿은 선/호/열린 연속선이 없어요');
  }
  selection.clear();
  setTool('select');
}

/** 고른 닫힌 도형들을 바닥 Z 순으로 이어 로프트 하나로 (가장 낮은 도형이 로프트, 나머지는 단면) */
function makeLoft() {
  const shapes = doc.entities.filter((e) => selection.has(e.id) && isClosedShape(e));
  if (shapes.length < 2) return toast('로프트: 바닥 Z 가 서로 다른 닫힌 도형(사각형, 원, 닫힌 연속선)을 2개 이상 먼저 고르세요');
  const sorted = [...shapes].sort((a, b) => (a.elevation ?? 0) - (b.elevation ?? 0));
  if (sorted.some((e, i) => i > 0 && (e.elevation ?? 0) - (sorted[i - 1].elevation ?? 0) < 1e-6)) return toast('로프트: 단면마다 바닥 Z 를 다르게 넣으세요 (예: 0, 20, 40)');
  const [head, ...rest] = sorted;
  commit(() => {
    // 단면은 2D 로 (돌출·회전체·구 설정을 지움). 맨 아래 도형의 합치기/빼기, 쉘, 기울기는 로프트에 그대로
    for (const e of sorted) {
      for (const k of ['height', 'revolve', 'revolveDown', 'axis', 'sphere', 'ballHeight', 'edgeTop', 'edgeBottom', 'edgeKind', 'loft'] as const) delete e[k];
    }
    head.loft = rest.map((e) => e.id);
  });
  selection = new Set([head.id]);
  changed();
  toast(`로프트: 단면 ${sorted.length}개를 이었어요. 3D 보기에서 확인하세요`);
}

/** 고른 객체를 f 로 바꾼 새 id 복사본들. 같이 복사한 도형 사이의 빼기 대상·로프트 단면은 복사본끼리 잇고, 나머지 빼기 대상은 원본 그대로 */
function copySelected(f: (e: Entity) => Entity): Entity[] {
  const src = doc.entities.filter((e) => selection.has(e.id));
  const ids = new Map(src.map((e) => [e.id, newId()]));
  const out = src.map((e) => ({ ...f(e), id: ids.get(e.id)! }));
  remapSolidRefs(out, ids);
  return out;
}

/** 고른 객체를 pts[0] 기준으로 k 배. 3D 부품의 바닥 Z(고른 것 중 가장 낮은 살)는 그대로 */
const scaleXform = (k: number) => scaling(pts[0], k, baseElevation(doc.entities.filter((e) => selection.has(e.id) && is3D(e))));

/** 확대/축소에 넣은 숫자를 배율로: 변을 골랐으면 새 길이 ÷ 지금 길이, 아니면 그대로 비율 */
function scaleFactor(raw: string): number | null {
  const v = parseRatio(raw);
  return v && v / (scaleRef?.len ?? 1);
}

/** 확대/축소에서 길이를 지정할 변: 곧은 변은 길이, 원은 지름, 호는 반지름, 치수는 그 값 */
function pickScaleRef(p: Pt): typeof scaleRef {
  const e = pickEntity(p, (x) => isShape(x) || x.type === 'dim' || x.type === 'rdim');
  if (!e) return null;
  if (e.type === 'dim' || e.type === 'rdim') return { name: '치수', len: dimValue(e), prims: entityPrims(e, doc.dimStyle) };
  if (e.type === 'circle') return { name: '지름', len: e.r * 2, prims: entityPrims(e, doc.dimStyle) };
  if (e.type === 'arc') return { name: '반지름', len: e.r, prims: entityPrims(e, doc.dimStyle) };
  const s = nearestEdge(e, p);
  return s && { name: '변 길이', len: dist(s[0], s[1]), prims: [{ kind: 'seg', a: s[0], b: s[1] }] };
}

/** 고른 객체에 회전/대칭/확대·축소 적용. keep 이면 원본을 두고 새로 만듦 */
function applyXform(x: Xform, keep: boolean) {
  commit(() => {
    if (keep) doc.entities.push(...copySelected((e) => transformEntity(cloneEntity(e), x)));
    else doc.entities = doc.entities.map((e) => (selection.has(e.id) ? transformEntity(e, x) : e));
  });
}

function finishMirror(erase: boolean) {
  applyXform(mirror(pts[0], pts[1]), !erase);
  selection.clear();
  setTool('select');
}

/** 켜진 레이어의 도형만 */
const visEnts = () => doc.entities.filter((e) => isVisible(doc, e));

const isShape = (e: Entity) => e.type === 'line' || e.type === 'polyline' || e.type === 'rect' || e.type === 'circle' || e.type === 'arc';

/** 커서 아래의 도형 (위에 그린 것 먼저) */
function pickEntity(p: Pt, ok: (e: Entity) => boolean = () => true): Entity | null {
  const tol = tpx(6) / view.scale;
  return visEnts().reverse().find((e) => ok(e) && hitTest(e, p, tol, doc.dimStyle)) ?? null;
}

/** 도형을 직접 클릭하는 단계인지 (스냅 없이 고르는 상자 커서) */
function objPickMode(): boolean {
  return picking || ['trim', 'extend', 'fillet', 'explode', 'join'].includes(tool) || (tool === 'offset' && !offsetAsk && !offsetTarget) || (tool === 'scale' && pts.length === 1 && !scaleRef && !scaleTwoPts);
}

function replaceEntity(id: string, ...withEnts: Entity[]) {
  const i = doc.entities.findIndex((x) => x.id === id);
  if (i >= 0) doc.entities.splice(i, 1, ...withEnts);
}

// ---------------- 그립 편집 ----------------
const GRIP_PX = 7; // 그립 상자 크기와 잡히는 거리 (화면 px)
const MAX_GRIP_ENTS = 200;

/** 그립을 보여줄 도형 (선택 도구에서 고른 것) */
function gripEnts(): Entity[] {
  if (tool !== 'select' || picking || !selection.size || selection.size > MAX_GRIP_ENTS) return [];
  return visEnts().filter((e) => selection.has(e.id));
}

/** 화면 점 s 근처의 그립 위치 */
function gripAt(s: Pt): Pt | null {
  let best: Pt | null = null, bd = tpx(GRIP_PX);
  for (const e of gripEnts()) {
    for (const g of gripsOf(e)) {
      const d = dist(toScreen(g.p), s);
      if (d <= bd) [bd, best] = [d, g.p];
    }
  }
  return best;
}

/** 그립을 잡음: 같은 위치에 그립이 있는 선택 도형을 함께 편집 (맞닿은 끝점 같이 늘이기) */
function startGrip(base: Pt, s: Pt) {
  const items: { id: string; ref: string }[] = [];
  const tol = 1e-6 * Math.max(1, Math.abs(base.x), Math.abs(base.y));
  for (const e of gripEnts()) {
    const g = gripsOf(e).find((x) => dist(x.p, base) <= tol);
    if (g) items.push({ id: e.id, ref: g.ref });
  }
  gripDrag = { base, items, start: s, moved: false };
  promptEl.textContent = '그립: 새 위치 클릭 또는 끌어 놓기 (@x,y 입력 가능, Esc 취소)';
}

function gripPreview(p: Pt): Entity[] {
  if (!gripDrag) return [];
  return gripDrag.items.flatMap(({ id, ref }) => {
    const e = doc.entities.find((x) => x.id === id);
    return e ? [moveGrip(e, ref, p)] : [];
  });
}

function finishGrip(p: Pt) {
  if (!gripDrag) return;
  const moved = gripPreview(p);
  const same = dist(p, gripDrag.base) < 1e-12;
  gripDrag = null;
  if (moved.length && !same) commit(() => { for (const e of moved) replaceEntity(e.id, e); });
  updatePrompt();
}

function cancelGrip() {
  gripDrag = null;
  updatePrompt();
  draw();
}

function filletClick() {
  const e = pickEntity(rawCursor, (x) => x.type === 'line' || x.type === 'polyline' || x.type === 'rect');
  if (!e) return toast('선, 연속선, 사각형을 클릭하세요');
  if (filletPoly) {
    const r = filletAll(e, filletR);
    if (!r || !r.count) return toast(filletR > 0 ? '둥글게 할 수 있는 모서리가 없어요' : '반지름을 먼저 정하세요 (R 입력)');
    commit(() => replaceEntity(e.id, r.pl));
    toast(`모서리 ${r.count}개를 둥글게 했어요`);
    return setTool('select');
  }
  if (!filletFirst) {
    filletFirst = { e, p: rawCursor };
    return;
  }
  const f = filletFirst;
  filletFirst = null;
  if (f.e.id === e.id) {
    const pl = asPolyline(e);
    if (!pl) return toast('서로 다른 두 선을 클릭하세요');
    const v = sharedVertex(pl, pickOn(pl, f.p)!.i, pickOn(pl, rawCursor)!.i);
    if (v === null) return toast('이웃한 두 변을 클릭하세요');
    const r = filletVertex(pl, v, filletR);
    if (typeof r === 'string') return toast(r);
    commit(() => replaceEntity(e.id, r));
  } else if (f.e.type === 'line' && e.type === 'line') {
    const r = filletLines(f.e, f.p, e, rawCursor, filletR);
    if (typeof r === 'string') return toast(r);
    commit(() => {
      replaceEntity(r.l1.id, r.l1);
      replaceEntity(r.l2.id, r.l2);
      if (r.arc) doc.entities.push(r.arc);
    });
  } else return toast('선끼리, 또는 같은 연속선/사각형의 이웃한 두 변을 고르세요');
  setTool('select');
}

function updatePrompt() {
  const n = pts.length;
  let p = '명령:';
  if (picking) {
    promptEl.textContent = `${TOOL_NAMES[tool]}: 객체 선택 후 Enter (선택 ${selection.size}개)`;
    return;
  }
  const r3 = (v: number) => fmt(v, 3);
  switch (tool) {
    case 'select': p = '선택: 클릭 또는 드래그 (오른쪽→왼쪽 드래그는 걸치기)'; break;
    case 'line': p = n === 0 ? '선: 첫 점' : '선: 다음 점 (길이 입력 가능, Enter/Esc 종료)'; break;
    case 'polyline': p = n === 0 ? '연속선: 첫 점' : '연속선: 다음 점 (C 입력: 닫기, Enter 종료)'; break;
    case 'rect': p = n === 0 ? '사각형: 첫 모서리' : '사각형: 반대 모서리 (가로,세로 입력 가능)'; break;
    case 'circle': p = n === 0 ? '원: 중심점' : '원: 반지름 (숫자 입력 가능)'; break;
    case 'arc':
      p = arcCenter
        ? ['호: 중심점', '호: 시작점', '호: 끝점 (반시계 방향)'][n]
        : ['호: 시작점 또는 [중심(C)]', '호: 두 번째 점', '호: 끝점'][n];
      break;
    case 'rotate': p = n === 0 ? '회전: 기준점' : '회전: 각도 (숫자 입력 가능, 반시계 +)'; break;
    case 'mirror':
      p = mirrorAsk ? '대칭: 원본을 지울까요? [예(Y)/아니오(N)] <N>' : n === 0 ? '대칭: 대칭선 첫 점' : '대칭: 대칭선 둘째 점';
      break;
    case 'scale':
      p = n === 0 ? '확대/축소: 기준점 (이 점은 제자리에 있어요)'
        : scaleRef ? `확대/축소: 지금 ${scaleRef.name} ${r3(scaleRef.len)}, 새 길이 입력`
        : scaleTwoPts ? `확대/축소: 길이를 잴 ${n === 1 ? '첫' : '둘째'} 점`
        : '확대/축소: 길이를 정할 변·원·치수 클릭 [두 점(R)], 또는 비율 입력 (2, 0.5, 1/2)';
      break;
    case 'offset':
      p = offsetAsk ? `간격띄우기: 거리 입력 또는 두 점 클릭 <${r3(offsetDist)}>`
        : offsetTarget ? '간격띄우기: 띄울 쪽 클릭'
        : `간격띄우기 (${r3(offsetDist)}): 객체 클릭 (Enter 끝)`;
      break;
    case 'trim': p = '자르기: 지울 부분 클릭 (Shift+클릭은 연장, Enter 끝)'; break;
    case 'extend': p = '연장: 늘일 끝 쪽 클릭 (Shift+클릭은 자르기, Enter 끝)'; break;
    case 'fillet':
      p = filletAskR ? `모깎기: 반지름 입력 <${r3(filletR)}>`
        : filletPoly ? '모깎기: 모든 모서리를 둥글게 할 연속선/사각형 클릭'
        : filletFirst ? '모깎기: 둘째 선 클릭'
        : `모깎기 (반지름 ${r3(filletR)}): 첫 선 클릭 또는 [반지름(R) 연속선(P)]`;
      break;
    case 'text': p = n === 0 ? '글자: 위치 클릭' : '글자: 내용 입력 후 Enter'; break;
    case 'dim':
    case 'adim': p = n === 0 ? '치수: 첫 점' : n === 1 ? '치수: 둘째 점' : '치수: 치수선 위치'; break;
    case 'rdim':
    case 'ddim': p = pickedCircle ? '치수: 표시할 방향 클릭' : '치수: 원이나 호를 클릭'; break;
    case 'move':
    case 'copy': p = n === 0 ? `${TOOL_NAMES[tool]}: 기준점` : `${TOOL_NAMES[tool]}: 목적점 (@x,y 입력 가능)`; break;
    case 'chamdim':
    case 'thread':
      p = n === 0 ? (tool === 'chamdim' ? '모따기 표기: 모따기 선 클릭' : '나사 표기: 나사 구멍(탭 드릴 또는 호칭 지름 원) 클릭') : `${TOOL_NAMES[tool]} ${calloutText}: 글자 놓을 곳 클릭`;
      break;
    case 'block': p = '블록 만들기: 기준점 클릭 (x,y 입력 가능, 삽입할 때 이 점이 커서에 와요)'; break;
    case 'insertblk': p = `블록 삽입 '${pendingBlock?.name ?? ''}': 삽입점 클릭 (x,y 입력 가능, Esc 취소)`; break;
    case 'bom': p = '부품표: 오른쪽 아래 모서리 클릭 (풍선 품번으로 행이 채워져요, 표제란 위에 두면 좋아요)'; break;
    case 'balloon':
    case 'rough':
    case 'note':
    case 'gtol':
    case 'datum':
      p = n === 0 ? `${TOOL_NAMES[tool]}: 가리킬 곳(지시선 끝) 클릭` : `${TOOL_NAMES[tool]}: ${tool === 'gtol' ? '틀' : tool === 'note' ? '글자' : tool === 'balloon' ? '풍선' : '기호'} 놓을 곳 클릭 (Enter 는 지시선 없이 그 자리에)`;
      break;
    case 'paste': p = `붙여넣기: 삽입점 (${pasting?.ents.length ?? 0}개, 기준은 ${pasting?.picked ? '복사할 때 고른 점' : '왼쪽 아래'}, x,y 입력 가능, Esc 취소)`; break;
    case 'copybase': p = '기준점 복사: 기준점 클릭 (x,y 입력 가능, 붙여넣을 때 이 점이 커서에 옴)'; break;
  }
  promptEl.textContent = p;
}

/** 점 하나가 입력됐을 때 (클릭이나 좌표 입력) */
function pushPoint(p: Pt) {
  if (picking) return;
  acquired = [];
  const last = pts[pts.length - 1];
  switch (tool) {
    case 'line':
      if (last) addEntity({ id: newId(), type: 'line', a: last, b: p });
      pts.push(p);
      break;
    case 'polyline':
      if (pts.length >= 3 && dist(p, pts[0]) < tpx(8) / view.scale) {
        finishPolyline(true);
        return;
      }
      pts.push(p);
      break;
    case 'rect':
      if (last) {
        if (Math.abs(p.x - last.x) > 1e-9 && Math.abs(p.y - last.y) > 1e-9) addEntity({ id: newId(), type: 'rect', a: last, b: p });
        pts = [];
      } else pts.push(p);
      break;
    case 'circle':
      if (last) {
        const r = dist(last, p);
        if (r > 1e-9) addEntity({ id: newId(), type: 'circle', c: last, r });
        pts = [];
      } else pts.push(p);
      break;
    case 'text':
      pts = [p];
      cmd.focus();
      break;
    case 'chamdim':
    case 'thread':
      if (!last) {
        const hit = calloutPick(rawCursor);
        if (!hit) return toast(tool === 'chamdim' ? '모따기 선(직선)을 클릭하세요' : '원이나 호를 클릭하세요');
        calloutText = hit.text;
        pts.push(hit.tip);
        updatePrompt();
      } else placeGtol(p, hit2(last, p));
      return;
    case 'bom':
      placeGtol(p);
      return;
    case 'block':
      defineBlock(p);
      return;
    case 'insertblk': {
      if (!pendingBlock) return setTool('select');
      const ins = newInsert(pendingBlock, p);
      addEntity(ins);
      setTool('select');
      selection = new Set([ins.id]);
      renderProps();
      draw();
      return;
    }
    case 'balloon':
    case 'rough':
    case 'note':
    case 'gtol':
    case 'datum':
      if (!last) pts.push(p);
      else placeGtol(p, dist(last, p) > 1e-9 ? last : undefined);
      return;
    case 'dim':
    case 'adim':
      if (pts.length < 2) pts.push(p);
      else {
        addEntity({ id: newId(), type: 'dim', kind: tool === 'adim' ? 'aligned' : linearKind(pts[0], pts[1], p), a: pts[0], b: pts[1], pos: p });
        pts = [];
      }
      break;
    case 'rdim':
    case 'ddim':
      if (!pickedCircle) {
        const tol = tpx(6) / view.scale;
        pickedCircle =visEnts().reverse().find((e) => (e.type === 'circle' || e.type === 'arc') && hitTest(e, rawCursor, tol, doc.dimStyle)) ?? null;
        if (!pickedCircle) toast('원이나 호를 클릭하세요');
      } else if (pickedCircle.type === 'circle' || pickedCircle.type === 'arc') {
        const c = pickedCircle.c;
        const d: Entity = { id: newId(), type: 'rdim', kind: tool === 'rdim' ? 'radius' : 'diameter', c: { ...c }, r: pickedCircle.r, angle: Math.atan2(p.y - c.y, p.x - c.x) };
        addEntity(attachRadDim(d, pickedCircle));
        pickedCircle = null;
      }
      break;
    case 'arc':
      pts.push(p);
      if (pts.length === 3) {
        const a = arcCenter ? arcCSE(pts[0], pts[1], pts[2]) : arc3(pts[0], pts[1], pts[2]);
        if (a) addEntity(a);
        else toast('세 점이 한 줄에 있어서 호를 만들 수 없어요');
        setTool('select');
        return;
      }
      break;
    case 'rotate':
      if (!last) pts.push(p);
      else {
        applyXform(rotation(last, Math.atan2(p.y - last.y, p.x - last.x)), false);
        selection.clear();
        setTool('select');
        return;
      }
      break;
    case 'mirror':
      if (mirrorAsk) break;
      if (last && dist(last, p) < 1e-9) break;
      pts.push(p);
      if (pts.length === 2) mirrorAsk = true;
      break;
    case 'scale':
      if (!last) pts.push(p);
      else if (scaleRef) toast('새 길이를 숫자로 입력하세요');
      else if (scaleTwoPts) {
        if (pts.length === 1) pts.push(p);
        else if (dist(last, p) > 1e-9) {
          scaleRef = { name: '두 점 거리', len: dist(last, p), prims: [{ kind: 'seg', a: last, b: p }] };
          pts.length = 1;
        }
      } else {
        const r = pickScaleRef(rawCursor);
        if (r && r.len > 1e-9) scaleRef = r;
        else toast('변, 원, 호, 치수를 클릭하거나 비율을 입력하세요 (두 점 사이 길이는 R)');
      }
      break;
    case 'offset':
      if (offsetAsk) {
        pts.push(p);
        if (pts.length === 2) {
          if (dist(pts[0], pts[1]) > 1e-9) {
            offsetDist = dist(pts[0], pts[1]);
            offsetAsk = false;
          }
          pts = [];
        }
      } else if (!offsetTarget) {
        offsetTarget = pickEntity(rawCursor, isShape);
        if (!offsetTarget) toast('선, 원, 호, 사각형, 연속선을 클릭하세요');
      } else {
        const o = offsetEntity(offsetTarget, offsetDist, rawCursor);
        if (o) addEntity(o);
        else toast('이 거리로는 안쪽에 만들 수 없어요');
        offsetTarget = null;
      }
      break;
    case 'trim':
    case 'extend': {
      const e = pickEntity(rawCursor, isShape);
      if (!e) break;
      if ((tool === 'extend') !== shiftDown) {
        const r = extendEntity(visEnts(), e, rawCursor);
        if (r) commit(() => replaceEntity(e.id, r));
        else toast('늘일 수 있는 경계가 없어요');
      } else {
        const r = trimEntity(visEnts(), e, rawCursor);
        if (r) commit(() => replaceEntity(e.id, ...r));
        else toast('여기는 자를 수 없어요 (원은 교점이 2개 이상 있어야 해요)');
      }
      break;
    }
    case 'fillet':
      filletClick();
      if (tool !== 'fillet') return;
      break;
    case 'move':
    case 'copy':
      if (!last) pts.push(p);
      else {
        const d = sub(p, last);
        commit(() => {
          if (tool === 'move') doc.entities = doc.entities.map((e) => (selection.has(e.id) ? translateEntity(e, d) : e));
          else {
            doc.entities.push(...copySelected((e) => translateEntity(cloneEntity(e), d)));
          }
        });
        if (tool === 'move') {
          pts = [];
          setTool('select');
          return;
        }
        // 복사는 같은 기준점으로 계속
      }
      break;
    case 'copybase': {
      const c = makeClip(doc, selection, p);
      setTool('select');
      if (c) storeClip(c, false);
      return;
    }
    case 'paste': {
      if (!pasting) return setTool('select');
      const c = pasting;
      const ents = pasteClip(c, p, doc.entities);
      commit(() => {
        addMissingLayers(doc, c.layers);
        doc.entities.push(...ents);
      });
      setTool('select');
      selection = new Set(ents.map((e) => e.id));
      renderProps();
      draw();
      return;
    }
    default:
      break;
  }
  updatePrompt();
  draw();
}

function linearKind(a: Pt, b: Pt, pos: Pt): 'horizontal' | 'vertical' {
  const inX = pos.x > Math.min(a.x, b.x) && pos.x < Math.max(a.x, b.x);
  const inY = pos.y > Math.min(a.y, b.y) && pos.y < Math.max(a.y, b.y);
  if (inX && !inY) return 'horizontal';
  if (inY && !inX) return 'vertical';
  // 둘 다 밖이거나 안이면 더 먼 쪽 기준
  const dy = Math.abs(pos.y - (a.y + b.y) / 2) - Math.abs(b.y - a.y) / 2;
  const dx = Math.abs(pos.x - (a.x + b.x) / 2) - Math.abs(b.x - a.x) / 2;
  return dy >= dx ? 'horizontal' : 'vertical';
}

function finishPolyline(closed: boolean) {
  if (pts.length >= 2) addEntity({ id: newId(), type: 'polyline', pts: [...pts], closed: closed && pts.length >= 3 });
  pts = [];
  updatePrompt();
  draw();
}

/** Enter / Space / 오른쪽 클릭: 현재 명령 끝내기 (AutoCAD 처럼). 명령이 없으면 repeat 일 때 마지막 명령 다시 실행 */
function finishCommand(repeat = true) {
  if (gripDrag) return cancelGrip();
  if (picking) {
    if (!selection.size) return setTool('select');
    picking = false;
    if (tool === 'explode' || tool === 'join') return runOnSelection();
    updatePrompt();
    draw();
    return;
  }
  if (tool === 'offset' && offsetAsk) {
    offsetAsk = false;
    pts = [];
    updatePrompt();
    return;
  }
  if (tool === 'fillet' && filletAskR) {
    filletAskR = false;
    updatePrompt();
    return;
  }
  if (tool === 'mirror' && mirrorAsk) return finishMirror(false);
  if (['gtol', 'datum', 'rough', 'note', 'balloon'].includes(tool) && pts.length === 1) return placeGtol(pts[0]);
  if (tool === 'select') {
    if (repeat && lastTool) setTool(lastTool);
    return;
  }
  if (tool === 'polyline') finishPolyline(false);
  setTool('select');
}

function cancel() {
  if (gripDrag) return cancelGrip();
  if (tool === 'select') {
    selection.clear();
    renderProps();
  }
  setTool('select');
}

/** 추적선이 잡혀 있을 때 숫자 하나: 추적 기준점에서 추적선 방향으로 그 길이 */
function trackDist(raw: string): Pt | null {
  if (!track || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(raw)) return null;
  const l = parseFloat(raw);
  return { x: track.from.x + track.dir.x * l, y: track.from.y + track.dir.y * l };
}

/** 명령줄 Enter */
function submitCmd() {
  const raw = cmd.value.trim();
  cmd.value = '';
  // 입력 후에는 캔버스로 돌아가 단축키가 바로 먹게
  canvas.focus();
  if (tool === 'text' && pts.length === 1) {
    if (raw) addEntity({ id: newId(), type: 'text', p: pts[0], text: raw, size: doc.dimStyle.textSize });
    pts = [];
    updatePrompt();
    canvas.focus();
    return;
  }
  if (!raw) return finishCommand();
  if (gripDrag) {
    const gp = trackDist(raw) ?? parseCoord(raw, gripDrag.base, cursor);
    if (gp) return finishGrip(gp);
    return toast(`그립: 좌표를 입력하세요 (@x,y, 길이<각도, 길이)`);
  }
  const key = hangulToKeys(raw).toLowerCase();
  const isNum = /^[-+]?(\d+\.?\d*|\.\d+)$/.test(raw);
  const back = () => { updatePrompt(); draw(); };
  if (tool === 'polyline' && key === 'c') return finishPolyline(true);
  if (tool === 'arc' && pts.length === 0 && key === 'c') { arcCenter = true; return back(); }
  if (tool === 'mirror' && mirrorAsk) return finishMirror(key === 'y' || raw === '예');
  if (tool === 'rotate' && pts.length === 1 && !picking && isNum) {
    applyXform(rotation(pts[0], (parseFloat(raw) * Math.PI) / 180), false);
    selection.clear();
    return setTool('select');
  }
  if (tool === 'scale' && pts.length === 1 && !picking) {
    if (key === 'r' && !scaleRef) { scaleTwoPts = true; return back(); }
    const k = scaleTwoPts && !scaleRef ? null : scaleFactor(raw);
    if (k) {
      applyXform(scaleXform(k), false);
      selection.clear();
      return setTool('select');
    }
    if (!scaleTwoPts || scaleRef) return toast(scaleRef ? '새 길이는 0 보다 큰 숫자로 입력하세요' : '비율은 0 보다 큰 숫자로 입력하세요 (예: 2, 0.5, 1/2)');
  }
  if (tool === 'offset' && offsetAsk && isNum) {
    if (parseFloat(raw) > 0) { offsetDist = parseFloat(raw); offsetAsk = false; pts = []; }
    return back();
  }
  if (tool === 'fillet') {
    if (filletAskR && isNum) { filletR = Math.max(0, parseFloat(raw)); filletAskR = false; return back(); }
    if (key === 'r') { filletAskR = true; return back(); }
    if (key === 'p') { filletPoly = true; filletFirst = null; return back(); }
  }
  const last = pts[pts.length - 1] ?? null;
  // 원: 숫자 하나는 반지름
  if (tool === 'circle' && last && /^[\d.]+$/.test(raw)) {
    const r = parseFloat(raw);
    if (r > 0) addEntity({ id: newId(), type: 'circle', c: last, r });
    pts = [];
    updatePrompt();
    return;
  }
  // 사각형: 첫 점 다음의 "가로,세로" 는 상대값
  if (tool === 'rect' && last && /^[-\d.]+,[-\d.]+$/.test(raw)) {
    const [w, h] = raw.split(',').map(parseFloat);
    return pushPoint({ x: last.x + w, y: last.y + h });
  }
  const p = trackDist(raw) ?? parseCoord(raw, last, cursor);
  if (p) {
    pushPoint(p);
    return;
  }
  // 명령어 (AutoCAD 단축 명령)
  const t = COMMANDS[key];
  if (t === 'erase') {
    if (selection.size) deleteSelection();
    else toast('지울 객체를 먼저 선택하세요');
  } else if (t === 'fit') fitView();
  else if (t === 'layers') openLayers();
  else if (t === 'views') void makeViews();
  else if (t === 'sheet') void openSheet();
  else if (t === 'section') void makeViews(true);
  else if (t === 'insert') openBlockDlg();
  else if (t === 'loft') makeLoft();
  else if (t) setTool(t);
  else toast(`알 수 없는 명령: ${raw}`);
}

// ---------------- 커서/스냅 ----------------
/** 스냅점 q 위에 0.35초 머물면 추적점 획득/해제 (AutoCAD OTRACK) */
function armAcquire(q: Pt | null) {
  if (q && acqAt && dist(q, acqAt) < 1e-9) return;
  clearTimeout(acqTimer);
  acqAt = q;
  if (!q) return;
  acqTimer = window.setTimeout(() => {
    if (!acqAt) return;
    const i = acquired.findIndex((a) => dist(a, acqAt!) < 1e-9);
    if (i >= 0) acquired.splice(i, 1);
    else {
      acquired.push(acqAt);
      if (acquired.length > 7) acquired.shift();
    }
    draw();
  }, 350);
}

function updateCursor(screen: Pt) {
  mouseScreen = screen;
  rawCursor = toWorld(screen);
  let p = rawCursor;
  snap = null;
  const last = gripDrag ? gripDrag.base : pts[pts.length - 1];
  const pointInput = !!gripDrag || (tool !== 'select' && !objPickMode());
  if (ctrlDown && pointInput) {
    // Ctrl 맞춤은 다른 스냅보다 우선
    const tol = 15 / view.scale;
    const s = shiftDown && last ? orthoSnap(visEnts(), last, rawCursor, tol) : nearestSnap(visEnts(), rawCursor, tol);
    if (s) {
      snap = s;
      p = s.p;
    }
  }
  if (!snap && toggles.osnap && pointInput) {
    const s = findSnap(visEnts(), rawCursor, tpx(10) / view.scale);
    if (s) {
      snap = s;
      p = s.p;
    }
  }
  // 스냅점 위에 잠시 머물면 추적점으로 획득 (다시 머물면 해제)
  armAcquire(snap && pointInput && toggles.otrack && snap.kind !== 'near' && snap.kind !== 'ortho' ? snap.p : null);
  track = null;
  const lineTool = !!last && (!!gripDrag || ['line', 'polyline', 'move', 'copy', 'rotate', 'mirror'].includes(tool));
  const orthoOn = lineTool && (toggles.ortho || shiftDown);
  if (!snap && pointInput) {
    const sources: TrackSource[] = toggles.otrack ? acquired.map((a) => ({ p: a, angles: trackAngles(toggles.polar ? POLAR_INC : 90) })) : [];
    if (toggles.polar && lineTool && !orthoOn) sources.push({ p: last!, angles: trackAngles(POLAR_INC) });
    const tol = tpx(8) / view.scale;
    if (orthoOn) {
      const o = ortho(last!, p);
      track = trackSnap(visEnts(), sources, p, tol, { o: last!, ang: o.y === last!.y ? 0 : Math.PI / 2 });
    } else if (sources.length) track = trackSnap(visEnts(), sources, p, tol);
    if (track) p = track.p;
  }
  if (!snap && !track && toggles.gridSnap) p = snapToGrid(p, gridStep());
  if (!snap && !track && orthoOn) p = ortho(last!, p);
  cursor = p;
  $('#coords').textContent = `${fmt(p.x, 2)}, ${fmt(p.y, 2)}`;
}

// ---------------- 그리기 ----------------
const COLORS = { bg: '#1e2229', ent: '#e6eaef', dim: '#6cc8ff', sel: '#ffb020', prev: '#7dffa8', grid: '#2a3038', grid2: '#353d48', axisX: '#7a3b3b', axisY: '#3b7a4a', solid: '#9fd0ff' };

/** 선 종류의 대시를 화면 px 로. 너무 촘촘하면 실선 */
/** 글자 가로 배율: 불러온 글자는 원래 폭(tw)에 맞추되, 앞뒤 빈칸 등으로 너무 늘거나 줄지 않게 폭 비율의 0.6~1.4 배 */
function fitScale(p: { text: string; size: number; wf?: number; tw?: number }, k: number, measured: number): number {
  const wf = p.wf ?? 1;
  if (!p.tw || !(measured > 0)) return wf;
  const s = (p.tw * p.size * wf * k) / measured;
  return Math.min(wf * 1.4, Math.max(wf * 0.6, s));
}

function screenDash(dash: number[], k: number): number[] {
  const d = dash.map((v) => v * k);
  return d.length && d.reduce((a, b) => a + b, 0) >= 6 ? d : [];
}

/** 화면에 그릴 도형 색: 기본(흰색)이면 종류별 기본 색 */
function screenColor(e: Entity): string {
  const c = effStyle(doc, e).color;
  if (c.toLowerCase() !== DEFAULT_COLOR) return c;
  const isDim = e.type === 'dim' || e.type === 'rdim' || e.type === 'gtol';
  return isDim ? COLORS.dim : isClosedShape(e) && (e.height ?? 0) > 0 ? COLORS.solid : COLORS.ent;
}

function drawPrims(prims: Prim[], color: string, dashed = false, dash: number[] = []) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.2;
  ctx.setLineDash(dashed ? [6, 4] : dash);
  for (const p of prims) {
    if (p.kind === 'seg') {
      const a = toScreen(p.a), b = toScreen(p.b);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    } else if (p.kind === 'circle') {
      const c = toScreen(p.c);
      ctx.beginPath();
      ctx.arc(c.x, c.y, p.r * view.scale, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === 'poly') {
      ctx.beginPath();
      p.pts.forEach((q, i) => {
        const s = toScreen(q);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      if (p.closed) ctx.closePath();
      if (p.fill) ctx.fill();
      else ctx.stroke();
    } else {
      const s = toScreen(p.p);
      const px = p.size * view.scale;
      if (px < 2) continue;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(-p.angle);
      ctx.font = `${textEm(p.text, p.size) * view.scale}px 'Malgun Gothic', sans-serif`;
      ctx.textAlign = p.align;
      ctx.textBaseline = 'alphabetic';
      // 불러온 글자는 원래 도면의 글자 폭(tw)에 맞춰 가로로 늘이거나 줄임
      const sx = fitScale(p, view.scale, ctx.measureText(p.text).width);
      if (isFinite(sx) && sx > 0 && sx !== 1) ctx.scale(sx, 1);
      ctx.fillText(p.text, 0, -baselineShift(p.valign, p.size) * view.scale);
      ctx.restore();
    }
  }
  ctx.setLineDash([]);
}

function drawGrid(w: number, h: number) {
  const step = gridStep();
  const tl = toWorld({ x: 0, y: 0 });
  const br = toWorld({ x: w, y: h });
  const major = step * 5;
  ctx.lineWidth = 1;
  for (const [s, color] of [[step, COLORS.grid], [major, COLORS.grid2]] as [number, string][]) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (let x = Math.floor(tl.x / s) * s; x <= br.x; x += s) {
      const sx = Math.round(toScreen({ x, y: 0 }).x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    for (let y = Math.floor(br.y / s) * s; y <= tl.y; y += s) {
      const sy = Math.round(toScreen({ x: 0, y }).y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();
  }
  const o = toScreen({ x: 0, y: 0 });
  ctx.strokeStyle = COLORS.axisX;
  ctx.beginPath();
  ctx.moveTo(0, o.y);
  ctx.lineTo(w, o.y);
  ctx.stroke();
  ctx.strokeStyle = COLORS.axisY;
  ctx.beginPath();
  ctx.moveTo(o.x, 0);
  ctx.lineTo(o.x, h);
  ctx.stroke();
}

function previewEntity(): Entity | null {
  const last = pts[pts.length - 1];
  const c = cursor;
  const id = 'preview';
  switch (tool) {
    case 'line':
      return last ? { id, type: 'line', a: last, b: c } : null;
    case 'polyline':
      return pts.length ? { id, type: 'polyline', pts: [...pts, c], closed: false } : null;
    case 'rect':
      return last ? { id, type: 'rect', a: last, b: c } : null;
    case 'circle':
      return last ? { id, type: 'circle', c: last, r: dist(last, c) } : null;
    case 'arc':
      if (pts.length === 1) return { id, type: 'line', a: pts[0], b: c };
      if (pts.length === 2) return (arcCenter ? arcCSE(pts[0], pts[1], c) : arc3(pts[0], pts[1], c)) ?? { id, type: 'line', a: pts[1], b: c };
      return null;
    case 'dim':
    case 'adim':
      if (pts.length === 1) return { id, type: 'line', a: pts[0], b: c };
      if (pts.length === 2) return { id, type: 'dim', kind: tool === 'adim' ? 'aligned' : linearKind(pts[0], pts[1], c), a: pts[0], b: pts[1], pos: c };
      return null;
    case 'rdim':
    case 'ddim':
      if (pickedCircle?.type === 'circle' || pickedCircle?.type === 'arc') {
        const cc = pickedCircle.c;
        return { id, type: 'rdim', kind: tool === 'rdim' ? 'radius' : 'diameter', c: cc, r: pickedCircle.r, angle: Math.atan2(c.y - cc.y, c.x - cc.x) };
      }
      return null;
    case 'bom':
      return newGtol(c, undefined, id);
    case 'insertblk':
      return pendingBlock ? newInsert(pendingBlock, c, id) : null;
    case 'gtol':
    case 'datum':
    case 'rough':
    case 'note':
    case 'balloon':
    case 'chamdim':
    case 'thread':
      return pts.length === 1 ? newGtol(c, dist(pts[0], c) > 1e-9 ? pts[0] : undefined, id) : null;
    default:
      return null;
  }
}

function draw() {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, w, h);
  if (toggles.grid) drawGrid(w, h);

  for (const e of visEnts()) {
    const sel = selection.has(e.id);
    drawPrims(entityPrims(e, doc.dimStyle), sel ? COLORS.sel : screenColor(e), sel, screenDash(effStyle(doc, e).dash, view.scale));
  }

  // 이동/복사 미리보기
  if ((tool === 'move' || tool === 'copy') && pts.length === 1) {
    const d = sub(cursor, pts[0]);
    for (const e of doc.entities) if (selection.has(e.id)) drawPrims(entityPrims(translateEntity(e, d), doc.dimStyle), COLORS.prev, true);
    drawPrims([{ kind: 'seg', a: pts[0], b: cursor }], COLORS.prev, true);
  }
  // 붙여넣기 미리보기: 기준점(왼쪽 아래)이 커서에
  if (tool === 'paste' && pasting) {
    const d = sub(cursor, pasting.base);
    for (const e of pasting.ents) drawPrims(entityPrims(translateEntity(e, d), doc.dimStyle), COLORS.prev, true);
  }
  // 회전/대칭/확대·축소 미리보기
  const ghost = (x: Xform) => {
    for (const e of doc.entities) if (selection.has(e.id)) drawPrims(entityPrims(transformEntity(e, x), doc.dimStyle), COLORS.prev, true);
  };
  if (!picking && tool === 'rotate' && pts.length === 1) {
    ghost(rotation(pts[0], Math.atan2(cursor.y - pts[0].y, cursor.x - pts[0].x)));
    drawPrims([{ kind: 'seg', a: pts[0], b: cursor }], COLORS.prev, true);
  }
  if (!picking && tool === 'mirror' && (pts.length === 1 || mirrorAsk)) {
    const b = mirrorAsk ? pts[1] : cursor;
    if (dist(pts[0], b) > 1e-9) ghost(mirror(pts[0], b));
    drawPrims([{ kind: 'seg', a: pts[0], b }], COLORS.prev, true);
  }
  if (!picking && tool === 'scale' && pts.length === 1) {
    const k = scaleTwoPts && !scaleRef ? null : scaleFactor(cmd.value);
    if (k) ghost(scaleXform(k));
    if (scaleRef) drawPrims(scaleRef.prims, COLORS.prev);
  }
  if (tool === 'scale' && pts.length === 2) drawPrims([{ kind: 'seg', a: pts[1], b: cursor }], COLORS.prev, true);
  if (tool === 'offset' && offsetTarget) {
    drawPrims(entityPrims(offsetTarget, doc.dimStyle), COLORS.sel, true);
    const o = offsetEntity(offsetTarget, offsetDist, rawCursor);
    if (o) drawPrims(entityPrims(o, doc.dimStyle), COLORS.prev);
  }
  if (tool === 'offset' && offsetAsk && pts.length === 1) drawPrims([{ kind: 'seg', a: pts[0], b: cursor }], COLORS.prev, true);
  if (filletFirst) drawPrims(entityPrims(filletFirst.e, doc.dimStyle), COLORS.sel, true);
  const pv = previewEntity();
  if (pv) drawPrims(entityPrims(pv, doc.dimStyle), COLORS.prev);
  if (pickedCircle) drawPrims(entityPrims(pickedCircle, doc.dimStyle), COLORS.sel, true);

  // 그립과 그립 편집 미리보기
  if (gripDrag) {
    for (const e of gripPreview(cursor)) drawPrims(entityPrims(e, doc.dimStyle), COLORS.prev);
    drawPrims([{ kind: 'seg', a: gripDrag.base, b: cursor }], COLORS.prev, true);
  }
  const hover = !gripDrag && mouseScreen ? gripAt(mouseScreen) : null;
  for (const e of gripEnts()) {
    for (const g of gripsOf(e)) {
      const s = toScreen(g.p);
      const hot = gripDrag && dist(g.p, gripDrag.base) < 1e-9;
      ctx.fillStyle = hot ? '#ff3b3b' : hover && dist(g.p, hover) < 1e-9 ? '#ff8fb0' : '#2f7bff';
      ctx.strokeStyle = '#e6eaef';
      ctx.lineWidth = 1;
      const h = (touchUI ? GRIP_PX * 0.9 : GRIP_PX / 2) + 0.5;
      ctx.fillRect(s.x - h, s.y - h, h * 2, h * 2);
      ctx.strokeRect(s.x - h, s.y - h, h * 2, h * 2);
    }
  }

  // 선택 상자
  if (boxStart && mouseScreen) {
    const s = boxStart.s;
    const crossing = mouseScreen.x < s.x;
    ctx.setLineDash(crossing ? [5, 4] : []);
    ctx.strokeStyle = crossing ? '#7dffa8' : '#4ea1ff';
    ctx.fillStyle = crossing ? 'rgba(125,255,168,0.08)' : 'rgba(78,161,255,0.08)';
    ctx.fillRect(s.x, s.y, mouseScreen.x - s.x, mouseScreen.y - s.y);
    ctx.strokeRect(s.x, s.y, mouseScreen.x - s.x, mouseScreen.y - s.y);
    ctx.setLineDash([]);
  }

  // 추적점(+)과 추적선(점선)
  if (acquired.length || track) {
    ctx.strokeStyle = '#7dffa8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const a of acquired) {
      const s = toScreen(a);
      ctx.moveTo(s.x - 5, s.y);
      ctx.lineTo(s.x + 5, s.y);
      ctx.moveTo(s.x, s.y - 5);
      ctx.lineTo(s.x, s.y + 5);
    }
    ctx.stroke();
    if (track) {
      const c = toScreen(track.p);
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      for (const l of track.lines) {
        // 기준점에서 커서를 지나 화면 끝까지
        const o = toScreen(l.o);
        const d = { x: c.x - o.x, y: c.y - o.y };
        const n = Math.hypot(d.x, d.y);
        const u = n > 1e-6 ? { x: d.x / n, y: d.y / n } : { x: Math.cos(l.ang), y: -Math.sin(l.ang) };
        ctx.moveTo(o.x, o.y);
        ctx.lineTo(c.x + u.x * 4000, c.y + u.y * 4000);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(c.x - 4, c.y - 4);
      ctx.lineTo(c.x + 4, c.y + 4);
      ctx.moveTo(c.x + 4, c.y - 4);
      ctx.lineTo(c.x - 4, c.y + 4);
      ctx.stroke();
    }
  }

  // 스냅 표시
  if (snap) {
    const s = toScreen(snap.p);
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const r = 6;
    if (snap.kind === 'end') ctx.rect(s.x - r, s.y - r, r * 2, r * 2);
    else if (snap.kind === 'mid') {
      ctx.moveTo(s.x, s.y - r);
      ctx.lineTo(s.x + r, s.y + r);
      ctx.lineTo(s.x - r, s.y + r);
      ctx.closePath();
    } else if (snap.kind === 'center') ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    else if (snap.kind === 'near') {
      // 모래시계 (AutoCAD 근처점 표시)
      ctx.moveTo(s.x - r, s.y - r);
      ctx.lineTo(s.x + r, s.y - r);
      ctx.lineTo(s.x - r, s.y + r);
      ctx.lineTo(s.x + r, s.y + r);
      ctx.closePath();
    } else if (snap.kind === 'ortho') {
      // 직각 표시
      ctx.moveTo(s.x - r, s.y - r);
      ctx.lineTo(s.x - r, s.y + r);
      ctx.lineTo(s.x + r, s.y + r);
      ctx.moveTo(s.x - r, s.y);
      ctx.lineTo(s.x, s.y);
      ctx.lineTo(s.x, s.y + r);
    } else if (snap.kind === 'quad') {
      ctx.moveTo(s.x, s.y - r);
      ctx.lineTo(s.x + r, s.y);
      ctx.lineTo(s.x, s.y + r);
      ctx.lineTo(s.x - r, s.y);
      ctx.closePath();
    } else {
      ctx.moveTo(s.x - r, s.y - r);
      ctx.lineTo(s.x + r, s.y + r);
      ctx.moveTo(s.x + r, s.y - r);
      ctx.lineTo(s.x - r, s.y + r);
    }
    ctx.stroke();
  }

  // 십자 커서
  if (mouseScreen) {
    const s = toScreen(cursor);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const box = !gripDrag && (tool === 'select' || objPickMode());
    const L = box ? 8 : 22;
    ctx.moveTo(s.x - L, s.y + 0.5);
    ctx.lineTo(s.x + L, s.y + 0.5);
    ctx.moveTo(s.x + 0.5, s.y - L);
    ctx.lineTo(s.x + 0.5, s.y + L);
    ctx.stroke();
    if (box) ctx.strokeRect(s.x - 4, s.y - 4, 8, 8);
  }
  updateDyn();
  drawLoupe();
}

const loupe = $<HTMLCanvasElement>('#loupe');
const LOUPE = 128; // 돋보기 지름 (css px)
const LOUPE_ZOOM = 2;

/** 손가락으로 누르는 동안 손가락 아래를 확대해 위쪽에 보여줌 */
function drawLoupe() {
  if (!touchTap || boxStart || !mouseScreen) {
    loupe.style.display = 'none';
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  const n = Math.round(LOUPE * dpr);
  if (loupe.width !== n) loupe.width = loupe.height = n;
  const g = loupe.getContext('2d')!;
  const src = LOUPE / LOUPE_ZOOM;
  g.fillStyle = COLORS.bg;
  g.fillRect(0, 0, n, n);
  g.drawImage(canvas, (mouseScreen.x - src / 2) * dpr, (mouseScreen.y - src / 2) * dpr, src * dpr, src * dpr, 0, 0, n, n);
  // 손가락 위쪽에. 위 끝에 닿으면 옆에 (아래는 손에 가려서)
  const w = canvas.clientWidth;
  let top = mouseScreen.y - LOUPE - 60;
  let left = mouseScreen.x - LOUPE / 2;
  if (top < 4) {
    top = Math.max(4, mouseScreen.y - LOUPE / 2);
    left = mouseScreen.x - LOUPE - 50 >= 4 ? mouseScreen.x - LOUPE - 50 : mouseScreen.x + 50;
  }
  loupe.style.left = `${Math.max(4, Math.min(w - LOUPE - 4, left))}px`;
  loupe.style.top = `${top}px`;
  loupe.style.display = 'block';
}

/** 커서 옆 길이/각도 표시 */
function updateDyn() {
  const last = gripDrag ? gripDrag.base : pts[pts.length - 1];
  if (mouseScreen && track && !picking && !mirrorAsk && dist(track.from, cursor) > 1e-9) {
    // 추적 중: 추적 기준점에서의 거리와 각도 (숫자를 치면 그 거리)
    const d = sub(cursor, track.from);
    let ang = (Math.atan2(d.y, d.x) * 180) / Math.PI;
    if (ang < 0) ang += 360;
    const what = track.hit ? '추적 교차' : track.lines.length > 1 ? '추적 교점' : last && dist(track.from, last) < 1e-9 ? (toggles.polar ? '극좌표' : '직교') : '추적';
    dyn.textContent = `${what}: ${fmt(Math.hypot(d.x, d.y), doc.dimStyle.precision)} < ${fmt(ang, 1)}°`;
    dyn.style.display = 'block';
    dyn.style.left = `${lastTouch ? 8 : mouseScreen.x + 18}px`;
    dyn.style.top = `${lastTouch ? canvas.clientHeight - 32 : mouseScreen.y + 18}px`;
    return;
  }
  if (!mouseScreen || !last || picking || mirrorAsk || (!gripDrag && !['line', 'polyline', 'rect', 'circle', 'move', 'copy', 'rotate', 'mirror', 'offset'].includes(tool))) {
    dyn.style.display = 'none';
    return;
  }
  const d = sub(cursor, last);
  const p = doc.dimStyle.precision;
  let text: string;
  if (tool === 'rect') text = `가로 ${fmt(Math.abs(d.x), p)} × 세로 ${fmt(Math.abs(d.y), p)}`;
  else if (tool === 'circle') text = `R ${fmt(Math.hypot(d.x, d.y), p)}`;
  else {
    let ang = (Math.atan2(d.y, d.x) * 180) / Math.PI;
    if (ang < 0) ang += 360;
    text = `길이 ${fmt(Math.hypot(d.x, d.y), p)}  ∠ ${fmt(ang, 1)}°`;
  }
  dyn.textContent = text;
  dyn.style.display = 'block';
  // 손가락이면 가려지지 않게 화면 왼쪽 아래에 (위쪽은 찾기 창, 메뉴 막대 자리)
  dyn.style.left = `${lastTouch ? 8 : mouseScreen.x + 18}px`;
  dyn.style.top = `${lastTouch ? canvas.clientHeight - 32 : mouseScreen.y + 18}px`;
}

function fitView() {
  const bb = docBBox(doc);
  const w = canvas.clientWidth || 800;
  const h = canvas.clientHeight || 600;
  if (!bb) {
    view.cx = 50;
    view.cy = 50;
    view.scale = Math.min(w, h) / 140;
  } else {
    const bw = Math.max(bb.maxX - bb.minX, 1);
    const bh = Math.max(bb.maxY - bb.minY, 1);
    view.cx = (bb.minX + bb.maxX) / 2;
    view.cy = (bb.minY + bb.maxY) / 2;
    view.scale = Math.min(w / bw, h / bh) * 0.85;
  }
  draw();
}

// ---------------- 속성 패널 ----------------
function renderProps() {
  const el = $('#props');
  const sel = doc.entities.filter((e) => selection.has(e.id));
  if (sel.length === 0) {
    el.innerHTML = `<h4>${TOOL_NAMES[tool]}</h4>
      <div class="muted">
        도형 ${doc.entities.length}개<br/><br/>
        ${touchUI ? `<b>터치</b><br/>
        · 한 손가락: 누른 채 움직이면 돋보기가 손가락 아래를 보여줘요. 손을 떼는 곳에 점이 찍혀요<br/>
        · 두 손가락: 끌면 화면 이동, 벌리기/오므리기로 확대/축소<br/>
        · 선택: 도형을 누르면 선택에 더하고, 다시 누르면 빠져요. 빈 곳을 끌면 상자 선택<br/>
        · 아래 <b>확인</b>은 Enter, <b>취소</b>는 Esc, <b>123</b>은 숫자 키패드 (길이, 좌표 입력)<br/>
        · 명령어나 C, R 같은 옵션은 키패드의 <b>ABC</b>로 입력해요<br/><br/>` : ''}
        <b>사용법</b><br/>
        · 마우스: 휠 확대/축소, 가운데 버튼 드래그 화면 이동<br/>
        · 터치패드: 두 손가락 쓸기 화면 이동, 벌리기/오므리기 확대/축소<br/>
        · 명령: AutoCAD 처럼 명령어를 치고 Space/Enter (예: <kbd>L</kbd> Space). 한글 자판 상태여도 돼요<br/>
        · Enter/Space: 입력 확정, 명령 끝내기, 명령이 없으면 마지막 명령 다시 실행<br/>
        · 오른쪽 클릭: 명령 끝내기, Esc: 취소<br/>
        · 그리면서 숫자를 치면 길이로 입력돼요 (예: <kbd>100</kbd> Enter)<br/>
        · <kbd>@50,20</kbd> 상대좌표, <kbd>100&lt;30</kbd> 길이&lt;각도<br/>
        · Shift: 수평/수직 고정<br/>
        · Ctrl: 마우스 근처 선/원/호 위의 가장 가까운 점에 맞춤<br/>
        · Ctrl+Shift: 수평/수직으로 가다가 마우스 근처 객체와 만나는 점에 맞춤<br/>
        · 그립: 도형을 선택하면 파란 점이 보여요. 끌거나 클릭해서 끝점 늘이기, 가운데·중심으로 옮기기, 원 사분점으로 반지름 바꾸기 (좌표 입력 가능)<br/>
        · 치수는 도형 점에 붙어서, 도형을 옮기거나 늘이면 따라가요<br/>
        · 열기에서 DXF, DWG 파일도 불러올 수 있어요. 파일을 화면에 끌어다 놓아도 열려요<br/><br/>
        <b>3D</b><br/>
        · 사각형/원/닫힌 연속선을 선택하고 <b>높이</b>를 입력하면 돌출돼요. 위의 <b>2D+3D</b>나 <b>3D</b>로 확인하세요.<br/>
        · <b>빼기</b>로 바꾼 도형은 겹친 솔리드에서 파내요. 관통 구멍은 같은 높이, 홈은 <b>바닥 Z</b>를 올려서<br/>
        · <b>모서리</b>: 돌출 도형의 윗면/아랫면 모서리를 둥글게(반지름) 또는 모따기(길이)로. 빼기 도형에 쓰면 구멍 입구가 넓어져요(카운터싱크)<br/>
        · <b>회전체</b>: 단면을 선과 함께 선택하고 방식을 회전체로 고르면 그 선을 축으로 돌려요<br/>
        · 내보내기의 <b>STL</b>, <b>3MF</b>는 mm 단위 3D 프린트 파일이에요. 닫힌 솔리드인지 확인해서 알려 줘요<br/>
        · <b>도면 시트</b>(SHEET): A4/A3/A2 테두리와 표제란을 투상도 둘레에 축척대로 그려요. 내보내기의 <b>PDF</b>는 인쇄 창에서 'PDF로 저장'을 고르면 종이 크기 그대로 저장돼요<br/>
        · <b>단면도</b>(SEC): 자를 선을 긋고 골라서 누르면 단면 A-A 를 해칭과 함께 그려요. 스케치·평면도의 선은 세로로 자르고(선이 왼쪽→오른쪽이면 앞에서 본 단면), 정면도·측면도의 가로선은 그 높이에서 가로로 잘라 위에서 본 단면이 돼요. 아무것도 안 고르면 세로/가로와 높이를 고르는 창이 떠요<br/>
        · <b>투상도</b>(VB): 3D 솔리드를 정면도·평면도·우측면도·좌측면도·배면도·저면도로 그려 오른쪽에 놓아요 (제3각법, 가려진 모서리는 숨은선). 선/원/호라서 바로 치수를 넣을 수 있어요. 다시 누르면 새 형상으로 바꿔 그려요<br/><br/>
        <b>단축키</b><br/>
        <b>그리기</b> L 선 · PL 연속선 · REC 사각형 · C 원 · A 호 · T 글자<br/>
        <b>치수</b> D(DLI) 선형 · DAL 정렬 · DRA 반지름 · DDI 지름 · TOL 기하공차 · DATUM 데이텀 · ROUGH 표면 거칠기 · DCH 모따기(C1) · DTH 나사(M6) · LE 지시선 글자 · BALLOON 품번 풍선 · BOM 부품표<br/>
        <b>블록</b> B 만들기 · I 넣기<br/>
        <b>수정</b> M 이동 · CO 복사 · RO 회전 · MI 대칭 · SC 확대/축소(기준점 → 변·원·치수 클릭 후 새 길이, 또는 바로 비율 2, 0.5, 1/2. 3D 높이도 같은 비율) · O 간격띄우기 · TR 자르기 · EX 연장 · F 모깎기 · X 분해 · J 결합 · E 삭제<br/>
        <b>클립보드</b> Ctrl+C 복사 · Ctrl+Shift+C(COPYBASE) 기준점 골라 복사 · Ctrl+X 잘라내기 · Ctrl+V 붙여넣기 (기준점, 없으면 고른 도형의 왼쪽 아래가 커서에 와요. 클릭하거나 좌표 입력, 다른 도면에도 붙여요. 터치 모드는 아래 복사/붙여넣기 버튼)<br/>
        <b>보기</b> Z 전체보기 · LA 레이어 · Ctrl+F 글자 찾기 · <b>넓게</b> 버튼은 메뉴를 숨기고 도면만 크게 (위 오른쪽 <b>메뉴</b>로 되돌리기)<br/><br/>
        <b>색·선 종류</b> 도형을 선택하면 오른쪽에서 레이어, 색, 선 종류를 바꿀 수 있어요. 치수는 글자 크기도 따로 바꿀 수 있어요<br/><br/>
        <b>공차</b> 치수를 고르면 오른쪽 <b>공차</b>에서 ± 대칭, 위/아래 편차, 한계 치수, 이론적 정확 치수(상자), 끼워맞춤 기호(H7, g6)를 넣어요. 모든 치수의 기본값은 <b>치수 설정</b>에서<br/>
        <b>기하공차</b>(TOL): 가리킬 곳을 클릭하고 틀 자리를 클릭하면 위치도 틀이 생겨요. 오른쪽에서 기호, 공차, Ø, Ⓜ, 데이텀을 바꿔요. <b>데이텀</b>(DATUM)은 기준면에 A, B, C 기호를 붙여요<br/>
        <b>표면 거칠기</b>(ROUGH): 가리킬 면 클릭 → 기호 자리 클릭 (Enter 는 면 위에 바로). <b>모따기</b>(DCH): 모따기 선을 클릭하면 C1 처럼, <b>나사</b>(DTH): 탭 드릴 원(Ø5)이나 호칭 원(Ø6)을 클릭하면 M6 처럼 글자가 생겨요. 오른쪽에서 '4-M6 깊이 10' 처럼 고쳐요<br/>
        <b>풍선</b>(BALLOON): 부품 안쪽 클릭 → 풍선 자리 클릭, 품번은 1, 2, 3 … 자동. <b>부품표</b>(BOM): 오른쪽 아래 모서리를 클릭하면 풍선 품번으로 행이 생겨요. 표를 골라 오른쪽 '내용 편집'에서 품명, 재질, 수량을 적어요<br/>
        <b>블록</b>(B): 도형을 고르고 B → 기준점 클릭 → 이름. 고른 도형이 블록 하나로 바뀌고 브라우저에 저장돼 다른 도면에서도 I 로 넣어요. 같은 이름으로 다시 만들면 도면의 같은 블록이 모두 바뀌어요. DXF 로 내보내면 CAD 블록(INSERT)으로 나가요<br/><br/>
        버전 ${APP_VERSION} (왼쪽 위 AngelCAD 를 누르면 새 버전 확인)
      </div>`;
    return;
  }
  const fields: string[] = [];
  const num = (key: string, label: string, v: number, ro = false) =>
    fields.push(`<div class="field"><label>${label}</label><input data-k="${key}" type="number" step="any" value="${+v.toFixed(4)}" ${ro ? 'readonly' : ''}/></div>`);
  let title = `${sel.length}개 선택`;
  if (sel.length === 1) {
    const e = sel[0];
    switch (e.type) {
      case 'line':
        title = '선';
        num('a.x', '시작 X', e.a.x); num('a.y', '시작 Y', e.a.y); num('b.x', '끝 X', e.b.x); num('b.y', '끝 Y', e.b.y);
        num('len', '길이', dist(e.a, e.b));
        num('ang', '각도(°)', (Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x) * 180) / Math.PI);
        break;
      case 'rect':
        title = '사각형';
        num('rx', 'X', Math.min(e.a.x, e.b.x)); num('ry', 'Y', Math.min(e.a.y, e.b.y));
        num('rw', '가로', Math.abs(e.b.x - e.a.x)); num('rh', '세로', Math.abs(e.b.y - e.a.y));
        break;
      case 'arc':
        title = '호';
        num('c.x', '중심 X', e.c.x); num('c.y', '중심 Y', e.c.y); num('r', '반지름', e.r);
        num('a0d', '시작각(°)', (e.a0 * 180) / Math.PI); num('a1d', '끝각(°)', (e.a1 * 180) / Math.PI);
        break;
      case 'circle':
        title = '원';
        num('c.x', '중심 X', e.c.x); num('c.y', '중심 Y', e.c.y); num('r', '반지름', e.r); num('dia', '지름', e.r * 2);
        break;
      case 'polyline':
        title = `연속선 (점 ${e.pts.length}개)`;
        fields.push(`<div class="field"><label>닫기</label><input data-k="closed" type="checkbox" ${e.closed ? 'checked' : ''}/></div>`);
        break;
      case 'text':
        title = '글자';
        fields.push(`<div class="field"><label>내용</label><input data-k="text" value="${e.text.replace(/"/g, '&quot;')}"/></div>`);
        num('size', '크기', e.size); num('p.x', 'X', e.p.x); num('p.y', 'Y', e.p.y); num('angd', '각도(°)', ((e.angle ?? 0) * 180) / Math.PI);
        break;
      case 'dim':
        title = { horizontal: '수평 치수', vertical: '수직 치수', aligned: '정렬 치수' }[e.kind];
        num('dimText', '글자 크기', e.textSize ?? doc.dimStyle.textSize);
        fields.push(`<div class="field"><label>도형 연동</label><span class="muted">${e.assoc?.a && e.assoc?.b ? '양 끝' : e.assoc ? '한쪽 끝' : '없음'}</span></div>`);
        break;
      case 'insert':
        title = `블록 '${escHtml(e.name)}' (도형 ${e.ents.length}개)`;
        num('p.x', 'X', e.p.x); num('p.y', 'Y', e.p.y); num('angd', '각도(°)', ((e.angle ?? 0) * 180) / Math.PI); num('scale', '배율', e.scale ?? 1);
        fields.push(`<div class="field"><label></label><span class="muted">고치려면 X(분해) 후 다시 B 로 같은 이름 블록을 만들면 모두 바뀌어요</span></div>`);
        break;
      case 'rdim':
        title = e.kind === 'radius' ? '반지름 치수' : '지름 치수';
        num('dimText', '글자 크기', e.textSize ?? doc.dimStyle.textSize);
        fields.push(`<div class="field"><label>도형 연동</label><span class="muted">${e.assoc ? '있음' : '없음'}</span></div>`);
        break;
    }
  }
  // 레이어, 색, 선 종류 (선택한 모든 도형에 적용)
  const first = sel[0];
  const field = (label: string, html: string) => fields.push(`<div class="field"><label>${label}</label>${html}</div>`);
  const opt = (v: string, label: string, on: boolean) => `<option value="${escHtml(v)}"${on ? ' selected' : ''}>${escHtml(label)}</option>`;
  if (sel.length === 1 && first.type === 'gtol') {
    const g = first;
    title = { datum: '데이텀 기호', frame: '기하공차', rough: '표면 거칠기', note: '지시선 글자', balloon: '품번 풍선', bom: '부품표' }[g.kind];
    if (g.kind === 'balloon') field('품번', `<input data-k="gNum" value="${escHtml(g.label ?? '')}"/>`);
    else if (g.kind === 'bom') {
      field('행', `<span>${g.rows?.length ?? 0}개</span>`);
      field('', `<button data-act="bom-edit">내용 편집</button>`);
      field('', `<button data-act="bom-sync" title="풍선 품번 중 표에 없는 것을 행으로 추가">풍선 품번 추가</button>`);
    } else if (g.kind === 'datum') field('글자', `<input data-k="gLabel" value="${escHtml(g.label ?? '')}"/>`);
    else if (g.kind === 'rough') {
      field('가공', `<select data-k="gRough">${opt('any', '√ 가공 무관', (g.rough ?? 'any') === 'any')}${opt('remove', '제거 가공 (막대)', g.rough === 'remove')}${opt('keep', '제거 금지 (원)', g.rough === 'keep')}</select>`);
      field('값', `<input data-k="gText" value="${escHtml(g.text ?? '')}" placeholder="예: Ra 1.6"/>`);
    } else if (g.kind === 'note') field('글자', `<input data-k="gText" value="${escHtml(g.text ?? '')}" placeholder="예: C1, 4-M6 깊이 10"/>`);
    else {
      field('기호', `<select data-k="gSym">${(Object.keys(GSYMS) as GSym[]).map((k) => opt(k, GSYMS[k], (g.sym ?? 'position') === k)).join('')}</select>`);
      field('공차', `<input data-k="gTol" value="${escHtml(g.tol ?? '')}" placeholder="예: 0.05"/>`);
      field('Ø (원통 공차역)', `<input data-k="gDia" type="checkbox" ${g.dia ? 'checked' : ''}/>`);
      field('재료 조건', `<select data-k="gMod">${opt('', '없음', !g.mod)}${opt('M', 'Ⓜ 최대 실체', g.mod === 'M')}${opt('L', 'Ⓛ 최소 실체', g.mod === 'L')}</select>`);
      field('데이텀', `<input data-k="gDatums" value="${escHtml((g.datums ?? []).join(', '))}" placeholder="예: A, B, C"/>`);
    }
    num('dimText', '글자 크기', g.textSize ?? doc.dimStyle.textSize);
    field('지시선', g.tip ? `<button data-act="gtol-noleader">지시선 없애기</button>` : `<span class="muted">없음</span>`);
  }
  // 치수 공차 (고른 치수 모두에 적용)
  if (first.type === 'dim' || first.type === 'rdim') {
    const own = first.tol, eff = own ?? doc.dimStyle.tol;
    const mode = eff?.mode ?? 'none';
    fields.push(`<div class="sec"><h4>공차</h4></div>`);
    field('종류', `<select data-k="tolMode">${opt('', `기본 따름 (${TOL_MODES[doc.dimStyle.tol?.mode ?? 'none']})`, !own)}${(Object.keys(TOL_MODES) as DimTol['mode'][]).map((m) => opt(m, TOL_MODES[m], own?.mode === m)).join('')}</select>`);
    // 끼워맞춤 기호를 표에서 찾으면 편차는 자동 (읽기 전용)
    const auto = eff?.fit ? fitDeviations(eff.fit, dimValue(first)) : null;
    if (mode === 'sym') num('tolUpper', '공차 ±', Math.abs(auto?.upper ?? eff?.upper ?? 0), !!auto);
    if (mode === 'dev' || mode === 'limits') {
      num('tolUpper', '위 편차', auto?.upper ?? eff?.upper ?? 0, !!auto);
      num('tolLower', '아래 편차', auto?.lower ?? eff?.lower ?? 0, !!auto);
    }
    field('끼워맞춤', `<input data-k="tolFit" placeholder="예: H7, g6" value="${escHtml(eff?.fit ?? '')}"/>`);
    if (eff?.fit) fields.push(`<div class="field"><label></label><span class="muted">${auto ? `ISO 286 표: ${devTexts(auto.upper, auto.lower, 3).join(' / ')}` : '표에 없는 기호라 편차는 직접 입력'}</span></div>`);
  }
  fields.push(`<div class="sec"><h4>속성</h4></div>`);
  field('레이어', `<select data-k="layer">${doc.layers.map((l) => opt(l.name, l.name, l.name === (first.layer ?? '0'))).join('')}</select>`);
  const col = first.color?.toLowerCase();
  const colOpts = [
    opt('', '레이어 따름', !col),
    ...PALETTE.map((p) => opt(p.hex, p.name, col === p.hex)),
    col && !PALETTE.some((p) => p.hex === col) ? opt(col, `사용자 ${col}`, true) : '',
  ];
  field('색', `<div class="colrow"><select data-k="color">${colOpts.join('')}</select><input type="color" data-k="color" title="직접 고르기" value="${effStyle(doc, first).color}"/></div>`);
  if (sel.some((e) => e.type !== 'dim' && e.type !== 'rdim' && e.type !== 'text' && e.type !== 'gtol')) {
    const lts = (Object.keys(LINETYPES) as Linetype[]).map((k) => opt(k, LINETYPES[k].name, first.linetype === k));
    field('선 종류', `<select data-k="linetype">${opt('', '레이어 따름', !first.linetype)}${lts.join('')}</select>`);
  }
  const solids = sel.filter(isClosedShape);
  if (solids.length) {
    const s0 = solids[0];
    const loft = !!s0.loft?.length;
    const rev = !loft && (s0.revolve ?? 0) > 0;
    const ball = !loft && s0.type === 'circle' && !!s0.sphere;
    const ballOpt = solids.every((e) => e.type === 'circle') ? opt('sphere', '구 (공)', ball) : '';
    fields.push(`<div class="sec"><h4>3D</h4></div>`);
    field('방식', `<select data-k="solidKind">${opt('extrude', '돌출', !rev && !ball && !loft)}${opt('revolve', '회전체', rev)}${ballOpt}${loft ? opt('loft', '로프트', true) : ''}</select>`);
    field('종류', `<select data-k="solidOp">${opt('', '합치기 (살)', s0.solidOp !== 'cut')}${opt('cut', '빼기 (구멍, 홈)', s0.solidOp === 'cut')}</select>`);
    if (loft) {
      field('단면', `<span class="muted">${s0.loft!.length + 1}개 (바닥 Z 순으로 이어짐)</span>`);
      fields.push(`<div class="sec"><button data-act="loft-select">단면 모두 고르기</button> <button data-act="loft-clear">로프트 풀기</button></div>`);
      fields.push(`<div class="field"><span class="muted wide">단면 도형의 모양이나 바닥 Z 를 바꾸면 로프트도 바뀌어요. 점처럼 아주 작은 원(지름 0.001 미만)은 뾰족한 끝이 돼요</span></div>`);
    } else if (ball) {
      const d = s0.type === 'circle' ? s0.r * 2 : 0;
      field('지름', `<span class="muted">${Math.round(d * 1000) / 1000} (원의 지름)</span>`);
      num('ballHeight', '공 높이', s0.ballHeight || d);
      fields.push(`<div class="field"><span class="muted wide">공 높이가 지름보다 작으면 눌린 공, 크면 길쭉한 공</span></div>`);
    } else if (rev) {
      num('revolve', '회전 각도(°)', s0.revolve ?? 360);
      if ((s0.revolve ?? 360) < 360) field('회전 방향', `<select data-k="revolveDown">${opt('', '바닥에서 위로', !s0.revolveDown)}${opt('down', '바닥에서 아래로', !!s0.revolveDown)}</select>`);
      const ao = axisOffset(s0);
      if (ao.dir) {
        field('축 방향', `<select data-k="axisDir">${opt('v', '세로 (↕)', ao.dir === 'v')}${opt('h', '가로 (↔)', ao.dir === 'h')}</select>`);
        num('axisDist', '축 거리', ao.dist);
        fields.push(`<div class="field"><span class="muted wide">축 거리는 도형 가운데에서 축까지 (세로축은 왼쪽, 가로축은 아래쪽이 +). 반지름보다 크면 가운데가 뚫린 도넛, 작으면 오목한 곳이 작아지고, 0 이면 공</span></div>`);
      } else field('회전 축', `<span class="muted">지정한 선 (기울어짐)</span>`);
      if (sel.some((e) => e.type === 'line')) fields.push(`<div class="sec"><button data-act="axis-from-line">선택한 선을 회전 축으로</button></div>`);
      else fields.push(`<div class="field"><span class="muted wide">선을 축으로 쓰려면 도형과 선을 함께 선택하세요</span></div>`);
    } else {
      num('height', '높이', s0.height ?? 0);
      field('모서리', `<select data-k="edgeKind">${opt('', '둥글게', s0.edgeKind !== 'chamfer')}${opt('chamfer', '모따기', s0.edgeKind === 'chamfer')}</select>`);
      num('edgeTop', '윗면 모서리', s0.edgeTop ?? 0);
      num('edgeBottom', '아랫면 모서리', s0.edgeBottom ?? 0);
    }
    if (s0.solidOp !== 'cut') {
      num('shell', '쉘 두께', s0.shell ?? 0);
      if (s0.shell) field('열린 면', `<select data-k="shellOpen">${opt('', '없음 (속만 빔)', !s0.shellOpen)}${opt('top', '윗면', s0.shellOpen === 'top')}${opt('bottom', '아랫면', s0.shellOpen === 'bottom')}</select>`);
      fields.push(`<div class="field"><span class="muted wide">쉘: 두께만 남기고 속을 비움 (0 이면 꽉 참). 윗면을 열면 컵·그릇·상자가 돼요</span></div>`);
    }
    num('elevation', '바닥 Z', baseElevation(solids));
    if (solids.some((e) => (e.elevation ?? 0) !== (s0.elevation ?? 0))) fields.push(`<div class="field"><span class="muted wide">바닥 Z: 고른 살(합치기) 도형 중 가장 낮은 값. 바꾸면 모두 같은 만큼 올라가거나 내려가요 (서로 높이 차는 그대로)</span></div>`);
    num('tilt', '기울기(°)', s0.tilt ?? 0);
    if (s0.tilt) {
      num('tiltDir', '기울 방향(°)', s0.tiltDir ?? 0);
      fields.push(`<div class="field"><span class="muted wide">기울 방향: 윗부분이 눕는 쪽. 0 오른쪽, 90 뒤(위쪽), 180 왼쪽, 270 앞(아래쪽). 바닥 가운데를 중심으로 기울어요</span></div>`);
    }
    // 빼기 대상: 함께 고른 살만 깎게
    const cuts = solids.filter((e) => e.solidOp === 'cut');
    const bodies = solids.filter((e) => e.solidOp !== 'cut' && is3D(e));
    if (cuts.length) {
      fields.push(`<div class="sec"><h4>빼기 대상</h4></div>`);
      const tg = cuts[0].cutTargets;
      field('깎는 살', `<span class="muted">${tg?.length ? `고른 살 ${tg.length}개만` : '겹치는 모든 살'}</span>`);
      const btns = [
        bodies.length ? `<button data-act="cut-target-set">함께 고른 살만 깎기</button>` : '',
        tg?.length ? `<button data-act="cut-target-show">대상 보기</button> <button data-act="cut-target-all">모든 살 깎기로</button>` : '',
      ].filter(Boolean);
      if (btns.length) fields.push(`<div class="sec">${btns.join(' ')}</div>`);
      if (!bodies.length) fields.push(`<div class="field"><span class="muted wide">정한 살만 깎으려면 빼기 도형과 깎을 살(예: 관의 바깥 원)을 함께 선택하고 '함께 고른 살만 깎기'를 누르세요. 그 안에 따로 넣은 공 같은 살은 안 깎여요</span></div>`);
    }
    if (solids.length >= 2 && !loft) fields.push(`<div class="sec"><button data-act="loft-make">로프트로 잇기</button></div><div class="field"><span class="muted wide">로프트: 바닥 Z 가 다른 닫힌 도형들을 낮은 것부터 차례로 이어 솔리드 하나로 (명령 LOFT)</span></div>`);
  }
  fields.push(`<div class="sec"><button data-act="delete">삭제</button></div>`);
  el.innerHTML = `<h4>${title}</h4>${fields.join('')}`;
}

const escHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function applyProp(key: string, input: HTMLInputElement) {
  const v = parseFloat(input.value);
  const sel = doc.entities.filter((e) => selection.has(e.id));
  if (!sel.length) return;
  commit(() => {
    if (key === 'layer' || key === 'color' || key === 'linetype') {
      const val = input.value;
      for (const e of sel) {
        if (key === 'layer') {
          if (val === '0') delete e.layer;
          else e.layer = val;
        } else if (!val) {
          delete e[key];
          if (key === 'linetype') delete e.dash;
        } else if (key === 'color') e.color = val.toLowerCase();
        else if (e.type !== 'dim' && e.type !== 'rdim' && e.type !== 'text' && e.type !== 'gtol') {
          e.linetype = val as Linetype;
          delete e.dash; // 불러온 도면의 대시 모양 대신 고른 선 종류로
        }
      }
      return;
    }
    if (key === 'tolMode' || key === 'tolUpper' || key === 'tolLower' || key === 'tolFit') {
      for (const e of sel) {
        if (e.type !== 'dim' && e.type !== 'rdim') continue;
        if (key === 'tolMode' && !input.value) {
          delete e.tol;
          continue;
        }
        // 기본 공차를 따르던 치수는 그 값을 복사해서 고침
        const t: DimTol = e.tol ?? { ...(doc.dimStyle.tol ?? { mode: 'none' }) };
        if (key === 'tolMode') t.mode = input.value as DimTol['mode'];
        else if (key === 'tolFit') {
          if (input.value.trim()) t.fit = input.value.trim();
          else delete t.fit;
          // 표에서 편차를 찾으면 '없음'은 위/아래 편차로 바꿔 바로 보이게
          if (t.fit && t.mode === 'none' && fitDeviations(t.fit, dimValue(e))) t.mode = 'dev';
        } else if (!isNaN(v)) t[key === 'tolUpper' ? 'upper' : 'lower'] = t.mode === 'sym' ? Math.abs(v) : v;
        e.tol = t;
      }
      return;
    }
    if (key.startsWith('g') && sel[0].type === 'gtol') {
      const g = sel[0], val = input.value.trim();
      if (key === 'gLabel') g.label = val.toUpperCase() || 'A';
      else if (key === 'gSym') g.sym = val as GSym;
      else if (key === 'gTol') g.tol = val;
      else if (key === 'gDia') g.dia = input.checked || undefined;
      else if (key === 'gMod') g.mod = (val || undefined) as GTolEnt['mod'];
      else if (key === 'gNum') g.label = val || '1';
      else if (key === 'gRough') g.rough = val as GTolEnt['rough'];
      else if (key === 'gText') g.text = input.value;
      else if (key === 'gDatums') g.datums = val.toUpperCase().split(/[\s,|]+/).filter(Boolean);
      for (const k of ['dia', 'mod'] as const) if (g[k] === undefined) delete g[k];
      if (g.kind === 'rough') lastRough = { rough: g.rough, text: g.text };
      if (g.kind === 'frame') lastGtol = structuredClone({ sym: g.sym, tol: g.tol, dia: g.dia, mod: g.mod, datums: g.datums });
      return;
    }
    if (key === 'dimText') {
      for (const e of sel) {
        if (e.type !== 'dim' && e.type !== 'rdim' && e.type !== 'gtol') continue;
        if (v > 0) e.textSize = v;
        else delete e.textSize;
      }
      return;
    }
    if (key === 'tilt' || key === 'tiltDir') {
      if (isNaN(v)) return;
      for (const e of sel) {
        if (!isClosedShape(e)) continue;
        if (key === 'tiltDir') e.tiltDir = ((v % 360) + 360) % 360;
        else if (Math.abs(v) > 1e-9) e.tilt = Math.max(-180, Math.min(180, v));
        else {
          delete e.tilt;
          delete e.tiltDir;
        }
      }
      return;
    }
    if (key === 'ballHeight') {
      for (const e of sel) {
        if (e.type !== 'circle' || !e.sphere) continue;
        if (v > 0 && Math.abs(v - 2 * e.r) > 1e-9) e.ballHeight = v;
        else delete e.ballHeight;
      }
      return;
    }
    if (key === 'axisDir' || key === 'axisDist') {
      for (const e of sel) {
        if (!isClosedShape(e) || !((e.revolve ?? 0) > 0)) continue;
        const cur = axisOffset(e);
        const dir = key === 'axisDir' ? (input.value as 'v' | 'h') : cur.dir ?? 'v';
        // 방향을 바꾸면 새 방향의 기본(도형 끝)으로
        const dist = key === 'axisDist' ? v : edgeDist(e, dir);
        if (!isNaN(dist)) e.axis = axisAt(e, dir, dist);
      }
      return;
    }
    if (key === 'edgeKind' || key === 'edgeTop' || key === 'edgeBottom') {
      for (const e of sel) {
        if (!isClosedShape(e)) continue;
        if (key === 'edgeKind') {
          if (input.value === 'chamfer') e.edgeKind = 'chamfer';
          else delete e.edgeKind;
        } else if (!isNaN(v)) {
          if (v > 0) e[key] = v;
          else delete e[key];
        }
      }
      // 3D 화면이 열려 있으면 바뀐 모양으로 계산된 뒤 너무 큰 모서리를 알림
      setTimeout(() => {
        const w = view3d?.solid()?.warnings;
        if (w?.length) toast(w[0]);
      });
      return;
    }
    if (key === 'solidKind' || key === 'solidOp' || key === 'revolve' || key === 'revolveDown') {
      const line = sel.find((e) => e.type === 'line');
      for (const e of sel) {
        if (!isClosedShape(e)) continue;
        if (key === 'solidOp') {
          if (input.value === 'cut') e.solidOp = 'cut';
          else delete e.solidOp;
        } else if (key === 'revolveDown') {
          if (input.value === 'down') e.revolveDown = true;
          else delete e.revolveDown;
        } else if (key === 'revolve') {
          if (!isNaN(v)) e.revolve = Math.min(360, Math.max(1, v));
        } else if (input.value === 'loft') {
          continue;
        } else if (input.value === 'sphere') {
          if (e.type !== 'circle') continue;
          delete e.loft;
          e.sphere = true;
          delete e.revolve;
          delete e.revolveDown;
          delete e.axis;
        } else if (input.value === 'revolve') {
          delete e.sphere;
          delete e.loft;
          e.revolve = 360;
          if (line?.type === 'line') e.axis = { a: { ...line.a }, b: { ...line.b } };
        } else {
          delete e.revolve;
          delete e.revolveDown;
          delete e.axis;
          delete e.sphere;
          delete e.loft;
        }
      }
      return;
    }
    if (key === 'shell' || key === 'shellOpen') {
      for (const e of sel) {
        if (!isClosedShape(e) || e.solidOp === 'cut') continue;
        if (key === 'shellOpen') {
          if (input.value === 'top' || input.value === 'bottom') e.shellOpen = input.value;
          else delete e.shellOpen;
        } else if (!isNaN(v)) {
          if (v > 0) e.shell = v;
          else {
            delete e.shell;
            delete e.shellOpen;
          }
        }
      }
      setTimeout(() => {
        const w = view3d?.solid()?.warnings;
        if (w?.length) toast(w[0]);
      });
      return;
    }
    if (key === 'elevation') {
      if (isNaN(v)) return;
      setBaseElevation(sel.filter(isClosedShape), v);
      return;
    }
    if (key === 'height') {
      if (isNaN(v)) return;
      for (const e of sel) if (isClosedShape(e)) e.height = Math.max(0, v);
      return;
    }
    const e = sel[0];
    if (key === 'closed' && e.type === 'polyline') e.closed = input.checked;
    else if (key === 'text' && e.type === 'text') {
      e.text = input.value;
      delete e.tw;
    }
    else if (isNaN(v)) return;
    else if (e.type === 'line') {
      if (key === 'len' || key === 'ang') {
        const L = key === 'len' ? v : dist(e.a, e.b);
        const A = key === 'ang' ? (v * Math.PI) / 180 : Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x);
        e.b = { x: e.a.x + L * Math.cos(A), y: e.a.y + L * Math.sin(A) };
      } else setPath(e, key, v);
    } else if (e.type === 'rect') {
      const x = Math.min(e.a.x, e.b.x), y = Math.min(e.a.y, e.b.y);
      const w = Math.abs(e.b.x - e.a.x), h = Math.abs(e.b.y - e.a.y);
      const n = { x, y, w, h, [key.slice(1)]: v };
      e.a = { x: n.x, y: n.y };
      e.b = { x: n.x + Math.max(n.w, 1e-6), y: n.y + Math.max(n.h, 1e-6) };
    } else if (e.type === 'circle') {
      if (key === 'r' && v > 0) e.r = v;
      else if (key === 'dia' && v > 0) e.r = v / 2;
      else setPath(e, key, v);
    } else if (e.type === 'arc') {
      if (key === 'r' && v > 0) e.r = v;
      else if (key === 'a0d') e.a0 = (v * Math.PI) / 180;
      else if (key === 'a1d') e.a1 = (v * Math.PI) / 180;
      else setPath(e, key, v);
    } else if (e.type === 'insert') {
      if (key === 'angd') e.angle = (v * Math.PI) / 180;
      else if (key === 'scale' && v > 0) e.scale = v;
      else setPath(e, key, v);
    } else if (e.type === 'text') {
      if (key === 'size' && v > 0) e.size = v;
      else if (key === 'angd') e.angle = (v * Math.PI) / 180;
      else setPath(e, key, v);
    }
  });
}

function setPath(obj: unknown, path: string, v: number) {
  const [a, b] = path.split('.');
  const o = obj as Record<string, Record<string, number>>;
  if (b && o[a]) o[a][b] = v;
}

// ---------------- 파일 ----------------
function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function saveDoc() {
  const text = JSON.stringify(doc, null, 1);
  const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> };
  try {
    if (w.showSaveFilePicker) {
      if (!fileHandle) {
        fileHandle = await w.showSaveFilePicker({ suggestedName: '도면.mycad', types: [{ description: 'AngelCAD 도면', accept: { 'application/json': ['.mycad'] } }] });
      }
      const ws = await fileHandle.createWritable();
      await ws.write(text);
      await ws.close();
      toast(`저장했어요: ${fileHandle.name}`);
      return;
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') return;
  }
  download('도면.mycad', text, 'application/json');
}

function openText(text: string, handle: FileSystemFileHandle | null = null) {
  try {
    const d = parseDoc(text);
    commit(() => {
      doc = d;
    });
    fileHandle = handle;
    selection.clear();
    fitView();
    // 도면에 든 블록을 이 브라우저의 블록 모음에도 (같은 이름이 이미 있으면 그대로 둠)
    const { added } = mergeLibrary(docBlocks(d), false);
    toast(added ? `도면을 열었어요 (블록 ${added}개를 블록 모음에 추가)` : '도면을 열었어요');
  } catch (e) {
    toast((e as Error).message);
  }
}

/** 파일 열기: DXF/DWG 는 불러와서 새 도면으로 (저장은 .mycad 로), 나머지는 AngelCAD 도면 */
async function openFile(f: File, handle: FileSystemFileHandle | null = null) {
  let buf = await f.arrayBuffer();
  const kind = sniffKind(new TextDecoder('latin1').decode(buf.slice(0, 64)), f.name);
  if (kind === 'doc') return openText(new TextDecoder().decode(buf), handle);
  try {
    if (kind === 'DWG') {
      // DWG 해석기(약 8MB)는 DWG 를 열 때만 내려받음
      toast('DWG 를 읽는 중이에요… (처음 한 번은 해석기를 내려받아요)');
      buf = await (await import('./dwg')).dwgToDxf(buf);
    }
    const { doc: d, skipped, blocks } = parseDXF(decodeDXF(buf));
    commit(() => {
      doc = d;
    });
    fileHandle = null;
    selection.clear();
    fitView();
    fileBlocks = blocks;
    fileBlocksFrom = f.name;
    const sk = Object.entries(skipped).map(([k, n]) => `${k} ${n}`).join(', ');
    toast(`${kind} 를 불러왔어요 (도형 ${d.entities.length}개${sk ? `, 못 불러온 것: ${sk}` : ''}${blocks.length ? `. 블록 ${blocks.length}개는 '블록 넣기' 창에서 모음에 저장할 수 있어요` : ''})`);
  } catch (e) {
    toast(`파일을 열 수 없어요: ${(e as Error).message}`);
  }
}

function exportPNG() {
  const bb = docBBox(doc);
  if (!bb) return toast('그린 도형이 없어요');
  const m = 10;
  const ww = bb.maxX - bb.minX + m * 2, hh = bb.maxY - bb.minY + m * 2;
  const k = Math.min(8, 4000 / Math.max(ww, hh));
  const c = document.createElement('canvas');
  c.width = Math.ceil(ww * k);
  c.height = Math.ceil(hh * k);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  // 임시로 뷰를 바꿔 같은 그리기 코드 재사용
  const saved = { ...view };
  const savedCtx = ctx;
  const S = (p: Pt) => ({ x: (p.x - bb.minX + m) * k, y: (bb.maxY + m - p.y) * k });
  g.lineWidth = Math.max(1, k * 0.3);
  for (const e of visEnts()) {
    const st = effStyle(doc, e);
    g.strokeStyle = g.fillStyle = paperColor(st.color);
    g.setLineDash(st.dash.map((v) => v * k));
    for (const p of entityPrims(e, doc.dimStyle)) {
      g.beginPath();
      if (p.kind === 'seg') {
        const a = S(p.a), b = S(p.b);
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      } else if (p.kind === 'circle') {
        const cc = S(p.c);
        g.arc(cc.x, cc.y, p.r * k, 0, Math.PI * 2);
        g.stroke();
      } else if (p.kind === 'poly') {
        p.pts.forEach((q, i) => (i ? g.lineTo(S(q).x, S(q).y) : g.moveTo(S(q).x, S(q).y)));
        if (p.closed) g.closePath();
        if (p.fill) g.fill();
        else g.stroke();
      } else {
        const s = S(p.p);
        g.save();
        g.translate(s.x, s.y);
        g.rotate(-p.angle);
        g.font = `${textEm(p.text, p.size) * k}px 'Malgun Gothic', sans-serif`;
        g.textAlign = p.align;
        const sx = fitScale(p, k, g.measureText(p.text).width);
        if (isFinite(sx) && sx > 0 && sx !== 1) g.scale(sx, 1);
        g.fillText(p.text, 0, -baselineShift(p.valign, p.size) * k);
        g.restore();
      }
    }
  }
  Object.assign(view, saved);
  void savedCtx;
  c.toBlob((b) => b && download('도면.png', b, 'image/png'));
}

/** 3D 프린트 파일 내보내기: 합치기/빼기한 솔리드가 닫혀 있는지 확인하고 크기를 알려 줌 */
async function exportPrint(kind: 'stl' | '3mf') {
  if (!doc.entities.some(is3D)) return toast('높이가 있거나 회전체인 3D 도형이 없어요');
  const v = await ensure3D();
  v.update(doc);
  const r = v.solid();
  if (!r) return toast('합치기 도형이 없어요 (빼기 도형만 있어요)');
  const [{ isWatertight }, { to3MF, toSTL }] = await Promise.all([import('./solid'), import('./meshfile')]);
  if (kind === '3mf') download('도면.3mf', to3MF(r.mesh), 'model/3mf');
  else download('도면.stl', toSTL(r.mesh), 'model/stl');
  const sz = r.box.max.map((m, i) => fmt(m - r.box.min[i], 1)).join(' × ');
  const ok = r.status === 'NoError' && isWatertight(r.mesh);
  toast(`${ok ? '닫힌 솔리드 확인' : '주의: 열린 곳이 있어 프린트가 안 될 수 있어요'} · ${sz} mm · 부피 ${fmt(r.volume / 1000, 2)} cm³` + (r.parts > 1 ? ` · 떨어진 덩어리 ${r.parts}개` : '') + (r.warnings.length ? ` · ${r.warnings[0]}` : ''));
}

/** 3D 솔리드에서 6방향 투상도를 만들어 도면 오른쪽에 놓는다 (이전 투상도는 지우고 다시) */
async function makeViews(sectionCmd = false) {
  if (!doc.entities.some(is3D)) return toast('높이가 있거나 회전체인 3D 도형이 없어요');
  const v = await ensure3D();
  v.update(doc);
  const r = v.solid();
  if (!r) return toast('합치기 도형이 없어요 (빼기 도형만 있어요)');
  const { prepareMesh, layoutViews, axesOf, sectionFromViewLine, PROJ_LAYERS } = await import('./projection');
  const pm = prepareMesh(r.mesh);
  // 단면: 단면도 명령이면 고른 선(스케치, 평면도, 정면도·측면도 위)으로 정하거나, 안 고르면 창에서 세로/가로를 고름
  let section = doc.section;
  let msg = '';
  if (sectionCmd) {
    const line = doc.entities.find((e) => selection.has(e.id) && e.type === 'line');
    if (line?.type === 'line') {
      const hasViews = !!doc.viewOrigin && doc.entities.some((e) => e.view);
      const got = hasViews ? sectionFromViewLine(pm, doc.viewOrigin!, line.a, line.b, line.view) : null;
      if (typeof got === 'string') return toast(got);
      if (!got && line.view) return toast('단면도 칸 말고 평면도, 정면도, 측면도나 스케치 위의 선을 골라 주세요');
      section = got ?? { a: { ...line.a }, b: { ...line.b } };
    } else {
      const pick = await askSection(r.box, section);
      if (pick === null) return;
      if (pick === 'remove') {
        section = undefined;
        msg = '단면도를 뺐어요';
      } else section = pick;
    }
  }
  let secIn: import('./projection').SectionInput | undefined;
  if (section) {
    const { loadManifold, sectionSolid, sectionSolidZ } = await import('./solid');
    const M = await loadManifold();
    const cut = 'z' in section ? sectionSolidZ(M, r.mesh, section.z) : sectionSolid(M, r.mesh, section.a, section.b);
    if (cut) secIn = { half: prepareMesh(cut.half), polys: cut.polys, ...section, label: 'A' };
    else {
      msg = 'z' in section ? '그 높이에는 솔리드가 없어 단면도를 뺐어요' : '자르는 선이 솔리드를 지나지 않아 단면도를 뺐어요';
      section = undefined;
    }
  }
  commit(() => {
    if (section) doc.section = section;
    else delete doc.section;
    const had = doc.entities.some((e) => e.view);
    doc.entities = doc.entities.filter((e) => !e.view);
    const want: [string, Linetype][] = [
      [PROJ_LAYERS.visible, 'continuous'], [PROJ_LAYERS.hidden, 'hidden'], [PROJ_LAYERS.center, 'center'],
      [PROJ_LAYERS.hatch, 'continuous'], [PROJ_LAYERS.label, 'continuous'],
    ];
    for (const [name, linetype] of want) {
      const l = doc.layers.find((x) => x.name === name);
      if (!l) doc.layers.push({ name, color: DEFAULT_COLOR, linetype, visible: true });
      else l.visible = true;
    }
    if (!had || !doc.viewOrigin) {
      const bb = docBBox(doc);
      // 나중에 도면 시트를 둘러도 스케치가 종이에 덜 걸리게 넉넉히 띄움
      const gap = bb ? Math.max(60, (bb.maxX - bb.minX) * 0.5) : 0;
      doc.viewOrigin = bb ? { x: bb.maxX + gap, y: bb.minY } : { x: 0, y: 0 };
    }
    doc.entities.push(...layoutViews(pm, doc.viewOrigin, { axes: axesOf(doc), section: secIn }));
  });
  fitView();
  toast(msg || (secIn
    ? secIn.z !== undefined
      ? `높이 ${fmt(secIn.z, 2)} mm 에서 가로로 자른 단면 A-A 를 평면도 오른쪽에 그렸어요 (정면도에 자르는 선)`
      : '단면 A-A 를 평면도 오른쪽에 그렸어요. 자를 곳을 바꾸려면 평면도나 정면도에 선을 긋고 골라서 다시 단면도'
    : '투상도를 그렸어요 (외형선, 숨은선, 중심선). 치수 도구로 바로 치수를 넣을 수 있어요'));
}

/** 단면도 창: 세로(평면도 가운데, 앞에서 봄) 또는 가로(높이, 위에서 봄)를 고름. 취소는 null */
function askSection(box: { min: number[]; max: number[] }, cur: SectionSpec | undefined): Promise<SectionSpec | 'remove' | null> {
  const dlg = $<HTMLDialogElement>('#secDlg');
  const f = dlg.querySelector('form')!;
  const dir = f.elements.namedItem('dir') as HTMLSelectElement;
  const z = f.elements.namedItem('z') as HTMLInputElement;
  const z0 = box.min[2], z1 = box.max[2];
  dlg.querySelector<HTMLElement>('[data-sec="range"]')!.textContent = `${fmt(z0, 2)} ~ ${fmt(z1, 2)}`;
  dir.value = cur && 'z' in cur ? 'h' : 'v';
  z.value = cur && 'z' in cur ? String(cur.z) : fmt((z0 + z1) / 2, 2);
  z.oninput = () => { dir.value = 'h'; };
  dlg.querySelector<HTMLButtonElement>('button[value="remove"]')!.hidden = !cur;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((res) => {
    dlg.onclose = () => {
      if (dlg.returnValue === 'remove') return res('remove');
      if (dlg.returnValue !== 'ok') return res(null);
      if (dir.value === 'h') {
        const h = parseFloat(z.value);
        if (!Number.isFinite(h)) {
          toast('자를 높이를 숫자로 넣어 주세요');
          return res(null);
        }
        return res({ z: h });
      }
      if (cur && 'a' in cur) return res(cur);
      const cy = (box.min[1] + box.max[1]) / 2;
      res({ a: { x: box.min[0], y: cy }, b: { x: box.max[0], y: cy } });
    };
  });
}

/** 도면 시트(테두리, 표제란) 설정 창. 적용하면 투상도(없으면 도면 전체) 둘레에 축척대로 그림 */
async function openSheet() {
  const S = await import('./sheet');
  const dlg = $<HTMLDialogElement>('#sheetDlg');
  const f = dlg.querySelector('form')!;
  const el = (k: string) => f.elements.namedItem(k) as HTMLInputElement & HTMLSelectElement;
  const old = doc.sheet;
  el('scale').innerHTML = `<option value="">자동</option>` + S.SCALES.map((v) => `<option value="${v}">${S.scaleText(v)}</option>`).join('');
  el('size').value = old?.size ?? 'A3';
  el('portrait').value = old?.portrait ? '1' : '';
  el('scale').value = old ? String(old.scale) : '';
  const t = old?.title ?? { name: '', number: '', material: '', qty: '1', author: '', date: new Date().toISOString().slice(0, 10) };
  for (const k of ['name', 'number', 'material', 'qty', 'author', 'date'] as const) el(k).value = t[k];
  dlg.returnValue = '';
  dlg.showModal();
  dlg.onclose = () => {
    if (dlg.returnValue === 'remove') {
      if (doc.sheet) commit(() => { doc.entities = doc.entities.filter((e) => !e.sheet); delete doc.sheet; });
      return;
    }
    if (dlg.returnValue !== 'ok') return;
    const base = { size: el('size').value as 'A4' | 'A3' | 'A2', portrait: el('portrait').value === '1' };
    const rest = doc.entities.filter((e) => !e.sheet && isVisible(doc, e));
    const views = rest.filter((e) => e.view);
    const bb = docBBox({ ...doc, entities: views.length ? views : rest }) ?? { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    const scale = parseFloat(el('scale').value) || S.fitScale(bb.maxX - bb.minX, bb.maxY - bb.minY, base);
    const same = old && old.size === base.size && !!old.portrait === base.portrait && old.scale === scale;
    const spec: SheetSpec = {
      ...base, scale,
      origin: same ? old.origin : S.sheetOrigin(bb, { ...base, scale }),
      title: { name: el('name').value, number: el('number').value, material: el('material').value, qty: el('qty').value, author: el('author').value, date: el('date').value },
    };
    if (!spec.portrait) delete spec.portrait;
    commit(() => {
      doc.entities = doc.entities.filter((e) => !e.sheet);
      if (!doc.layers.some((l) => l.name === S.SHEET_LAYER)) doc.layers.push({ name: S.SHEET_LAYER, color: DEFAULT_COLOR, linetype: 'continuous', visible: true });
      if (el('fitText').checked) {
        doc.dimStyle.textSize = 3.5 * scale;
        doc.dimStyle.arrowSize = 3 * scale;
        doc.ltScale = scale;
      }
      doc.sheet = spec;
      doc.entities.push(...S.sheetEntities(spec));
    });
    fitView();
    toast(`도면 시트 ${spec.size} ${S.scaleText(scale)}. 내보내기 → PDF 로 인쇄/저장할 수 있어요`);
  };
}

/** 도면 시트를 종이 크기 그대로 인쇄 창으로 (PDF로 저장 선택) */
async function exportPDF() {
  const sh = doc.sheet;
  if (!sh) {
    toast('먼저 위쪽 도면 시트 버튼으로 종이와 표제란을 만드세요');
    return openSheet();
  }
  const { paperSize, sheetBox } = await import('./sheet');
  const [pw, ph] = paperSize(sh);
  const svg = toSVG(doc, { box: sheetBox(sh), scale: sh.scale }).replace(/^<\?xml[^>]*>\s*/, '');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${sh.title.name || '도면'}</title><style>@page{size:${pw}mm ${ph}mm;margin:0}html,body{margin:0}svg{display:block;width:${pw}mm;height:${ph}mm}</style></head><body>${svg}</body></html>`;
  const fr = document.createElement('iframe');
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  fr.onload = () => {
    fr.contentWindow?.focus();
    fr.contentWindow?.print();
    setTimeout(() => fr.remove(), 60000);
  };
  fr.srcdoc = html;
  document.body.append(fr);
  toast(`인쇄 창에서 대상을 'PDF로 저장'으로 고르세요 (${sh.size} ${pw}×${ph}mm, 여백 없음)`);
}

async function ensure3D(): Promise<View3D> {
  if (!view3d) {
    const { open3D } = await import('./view3d');
    view3d = await open3D($('#view3d'), doc);
  }
  return view3d;
}

async function setViewMode(m: '2d' | 'split' | '3d') {
  viewMode = m;
  document.querySelectorAll<HTMLButtonElement>('#viewmode button').forEach((b) => b.classList.toggle('on', b.dataset.view === m));
  $('#view2d').hidden = m === '3d';
  $('#view3d').hidden = m === '2d';
  if (m !== '2d') {
    const v = await ensure3D();
    v.resize();
    if (!doc.entities.some(is3D)) toast('사각형/원을 선택하고 오른쪽 패널에서 높이를 넣으면 3D로 돌출돼요');
  }
  requestAnimationFrame(() => (m === '3d' ? undefined : fitView()));
}

let toastTimer = 0;
function toast(msg: string) {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t!.style.opacity = '0'), 2600);
}

function deleteSelection() {
  if (!selection.size) return;
  commit(() => {
    doc.entities = doc.entities.filter((e) => !selection.has(e.id));
  });
  selection.clear();
  renderProps();
}

/** Ctrl+C / Ctrl+X: 고른 도형을 담기 (cut 이면 지움) */
function copySelection(cut: boolean) {
  const c = selection.size ? makeClip(doc, selection) : null;
  if (!c) return toast(`${cut ? '잘라낼' : '복사할'} 객체를 먼저 선택하세요`);
  storeClip(c, cut);
}

function storeClip(c: Clip, cut: boolean) {
  clip = c;
  saveClip(c);
  if (cut) deleteSelection();
  toast(`${c.ents.length}개를 ${cut ? '잘라냈어요' : '복사했어요'} (${document.body.classList.contains('touch') ? '붙여넣기 버튼' : 'Ctrl+V'} 로 붙여넣기)`);
}

/** Ctrl+V: 커서를 따라다니는 미리보기, 클릭(또는 좌표 입력)한 곳에 붙여넣기 */
function startPaste() {
  const c = loadClip() ?? clip;
  if (!c) return toast('붙여넣을 내용이 없어요 (먼저 Ctrl+C)');
  if (gripDrag) cancelGrip();
  pasting = c;
  setTool('paste');
}

function toggle(k: keyof typeof toggles) {
  toggles[k] = !toggles[k];
  // 직교와 극좌표는 함께 켜지지 않음 (AutoCAD 와 같음)
  const other: keyof typeof toggles | null = k === 'ortho' ? 'polar' : k === 'polar' ? 'ortho' : null;
  if (other && toggles[k]) toggles[other] = false;
  if (k === 'otrack' && !toggles[k]) acquired = [];
  for (const t of [k, other]) if (t) document.querySelectorAll<HTMLButtonElement>(`[data-toggle="${t}"]`).forEach((b) => b.classList.toggle('on', toggles[t]));
  draw();
}

// ---------------- 이벤트 ----------------
function screenPt(ev: PointerEvent | WheelEvent | MouseEvent): Pt {
  const r = canvas.getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
}

const touches = new Map<number, Pt>();
let pinch: { d: number; c: Pt; scale: number; world: Pt } | null = null;

canvas.addEventListener('pointerdown', (ev) => {
  canvas.focus();
  canvas.setPointerCapture(ev.pointerId);
  const s = screenPt(ev);
  if (ev.pointerType === 'touch') {
    lastTouch = true;
    touches.set(ev.pointerId, s);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      const c = mid(a, b);
      pinch = { d: dist(a, b), c, scale: view.scale, world: toWorld(c) };
      boxStart = null;
      // 두 손가락이면 화면 이동/확대: 첫 손가락으로 하던 것은 없던 일로
      if (touchTap?.grip && gripDrag) cancelGrip();
      touchTap = null;
      draw();
      return;
    }
    if (touches.size === 1) touchDown(s, ev.pointerId);
    return;
  }
  lastTouch = false;
  if (ev.button === 1) {
    panning = { sx: s.x, sy: s.y, cx: view.cx, cy: view.cy };
    ev.preventDefault();
    return;
  }
  if (ev.button === 2) {
    finishCommand(false);
    return;
  }
  if (ev.button !== 0) return;
  // 그립 편집: 잡은 상태에서 클릭하면 그 자리로
  if (gripDrag) {
    updateCursor(s);
    finishGrip(cursor);
    return;
  }
  const g = !ev.shiftKey && !ev.ctrlKey ? gripAt(s) : null;
  if (g) {
    startGrip(g, s);
    updateCursor(s);
    draw();
    return;
  }
  updateCursor(s);
  if (tool === 'select' || picking) {
    const tol = 6 / view.scale;
    const hit = visEnts().reverse().find((e) => hitTest(e, rawCursor, tol, doc.dimStyle));
    if (hit && picking) {
      // 명령 중 객체 고르기: 클릭하면 추가, Shift+클릭은 빼기
      if (ev.shiftKey) selection.delete(hit.id);
      else selection.add(hit.id);
      updatePrompt();
      draw();
    } else if (hit) {
      if (ev.shiftKey || ev.ctrlKey) {
        if (selection.has(hit.id)) selection.delete(hit.id);
        else selection.add(hit.id);
      } else {
        selection.clear();
        selection.add(hit.id);
      }
      renderProps();
      draw();
    } else {
      if (!picking && !ev.shiftKey && !ev.ctrlKey) selection.clear();
      boxStart = { s, w: rawCursor };
      renderProps();
    }
    return;
  }
  pushPoint(cursor);
  // 글자 도구처럼 명령줄로 포커스를 옮긴 경우, 마우스 기본 동작이 포커스를 캔버스로 되돌리지 않게
  if (document.activeElement === cmd) ev.preventDefault();
});

canvas.addEventListener('pointermove', (ev) => {
  const s = screenPt(ev);
  // 다른 창에 다녀오면 keyup 을 놓칠 수 있어 마우스 이벤트의 실제 상태로 맞춤
  shiftDown = ev.shiftKey;
  ctrlDown = ev.ctrlKey;
  lastTouch = ev.pointerType === 'touch';
  if (ev.pointerType === 'touch' && touches.has(ev.pointerId)) {
    touches.set(ev.pointerId, s);
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()];
      const c = mid(a, b);
      view.scale = Math.max(1e-4, Math.min(1e4, pinch.scale * (dist(a, b) / pinch.d)));
      // 손가락 중심의 world 점이 화면 중심 c 에 오게
      view.cx = pinch.world.x - (c.x - canvas.clientWidth / 2) / view.scale;
      view.cy = pinch.world.y + (c.y - canvas.clientHeight / 2) / view.scale;
      draw();
      return;
    }
  }
  if (ev.pointerType === 'touch') {
    if (touchTap?.id !== ev.pointerId) return; // 확대 뒤 남은 손가락 등은 무시
    if (!touchTap.moved && dist(s, touchTap.s) > 8) {
      touchTap.moved = true;
      // 선택 중 빈 곳에서 끌면 상자 선택
      if ((tool === 'select' || picking) && !gripDrag) boxStart = { s: touchTap.s, w: toWorld(touchTap.s) };
    }
  }
  if (panning) {
    view.cx = panning.cx - (s.x - panning.sx) / view.scale;
    view.cy = panning.cy + (s.y - panning.sy) / view.scale;
  }
  if (gripDrag && dist(s, gripDrag.start) > 4) gripDrag.moved = true;
  updateCursor(s);
  draw();
});

/** 손가락 하나가 닿음: 그립 위면 잡고, 나머지(점 찍기, 선택)는 뗄 때 처리 */
function touchDown(s: Pt, id: number) {
  updateCursor(s);
  let grip = false;
  if (!gripDrag) {
    const g = gripAt(s);
    if (g) {
      startGrip(g, s);
      grip = true;
    }
  }
  touchTap = { id, s, moved: false, grip };
  draw();
}

/** 손가락을 뗌 */
function touchUp(ev: PointerEvent) {
  const t = touchTap;
  if (!t || t.id !== ev.pointerId) return draw();
  touchTap = null;
  if (ev.type === 'pointercancel') {
    boxStart = null;
    return draw();
  }
  if (boxStart) return; // 상자 선택은 아래 공통 처리
  updateCursor(screenPt(ev));
  if (t.grip) {
    // 그립을 끌어 놓았으면 그 자리로, 그냥 눌렀으면 잡은 채로 다음 터치를 기다림
    if (gripDrag?.moved) finishGrip(cursor);
  } else if (gripDrag) finishGrip(cursor);
  else if (tool === 'select' || picking) {
    // 누르면 선택에 더하고, 이미 고른 것은 빼기 (Shift 가 없어서). 빈 곳은 선택 해제
    const hit = pickEntity(rawCursor);
    if (hit) {
      if (selection.has(hit.id)) selection.delete(hit.id);
      else selection.add(hit.id);
    } else if (!picking) selection.clear();
    if (picking) updatePrompt();
    renderProps();
  } else pushPoint(cursor);
  draw();
}

function endPointer(ev: PointerEvent) {
  touches.delete(ev.pointerId);
  if (pinch) {
    if (touches.size < 2) pinch = null;
    return;
  }
  if (ev.pointerType === 'touch') touchUp(ev);
  panning = null;
  // 그립을 끌어 놓았으면 끝. 제자리 클릭이면 다음 클릭까지 잡은 상태 유지 (AutoCAD 방식)
  if (gripDrag?.moved && ev.type === 'pointerup') finishGrip(cursor);
  if (boxStart && mouseScreen) {
    const s = boxStart.s;
    if (Math.abs(mouseScreen.x - s.x) > 4 || Math.abs(mouseScreen.y - s.y) > 4) {
      const w = rawCursor;
      const box: BBox = { minX: Math.min(boxStart.w.x, w.x), maxX: Math.max(boxStart.w.x, w.x), minY: Math.min(boxStart.w.y, w.y), maxY: Math.max(boxStart.w.y, w.y) };
      const windowMode = mouseScreen.x > s.x;
      for (const e of visEnts()) if (boxSelect(e, box, windowMode, doc.dimStyle)) selection.add(e.id);
    }
    boxStart = null;
    if (picking) updatePrompt();
    renderProps();
    draw();
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', (ev) => {
  // 손가락은 떼면 leave 가 오지만 미리보기(고무줄 선)는 계속 보여야 함
  if (ev.pointerType === 'touch') return;
  mouseScreen = null;
  draw();
});
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
/** 휠 이벤트가 터치패드 두 손가락 쓸기인지 추정. 한 번 터치패드로 보이면 이어지는 이벤트도 잠시 같은 것으로 본다 */
let trackpadUntil = 0;
function isTrackpadScroll(ev: WheelEvent): boolean {
  if (ev.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return false; // 줄/페이지 단위는 마우스 휠
  const legacy = (ev as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
  const looksPad =
    (ev.deltaX !== 0 && !ev.shiftKey) || // 가로 성분 (Shift+휠은 마우스도 가로로 옴)
    !Number.isInteger(ev.deltaY) || // 소수 이동량
    (legacy !== undefined && ev.deltaY !== 0 && legacy === -3 * ev.deltaY); // Chrome/Safari 터치패드 특징
  const now = performance.now();
  if (looksPad) trackpadUntil = now + 300;
  return now < trackpadUntil;
}

canvas.addEventListener(
  'wheel',
  (ev) => {
    ev.preventDefault();
    const s = screenPt(ev);
    // 터치패드 두 손가락 쓸기: 화면 이동
    if (!ev.ctrlKey && isTrackpadScroll(ev)) {
      view.cx += ev.deltaX / view.scale;
      view.cy -= ev.deltaY / view.scale;
      updateCursor(s);
      draw();
      return;
    }
    // 터치패드 핀치(브라우저가 ctrlKey 를 붙여 보냄)는 더 민감하게, 마우스 휠은 기존 배율
    const factor = ev.ctrlKey ? Math.exp(-ev.deltaY * 0.01) : Math.pow(1.0015, -ev.deltaY);
    const before = toWorld(s);
    view.scale = Math.max(1e-4, Math.min(1e4, view.scale * factor));
    const after = toWorld(s);
    view.cx += before.x - after.x;
    view.cy += before.y - after.y;
    updateCursor(s);
    draw();
  },
  { passive: false },
);

window.addEventListener('keydown', (ev) => {
  const t = ev.target as HTMLElement;
  const inCmd = t === cmd;
  const inOther = !inCmd && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
  if (ev.key === 'Shift' || ev.key === 'Control') {
    if (ev.key === 'Shift') shiftDown = true;
    else ctrlDown = true;
    if (mouseScreen) updateCursor(mouseScreen);
    draw();
  }
  if (document.querySelector('dialog[open]')) return; // 대화상자 안의 키는 그대로
  if (ev.ctrlKey || ev.metaKey) {
    const k = ev.key.toLowerCase();
    if (k === 's') { ev.preventDefault(); void saveDoc(); }
    else if (k === 'o') { ev.preventDefault(); $<HTMLInputElement>('#fileInput').click(); }
    else if (k === 'f' || ev.code === 'KeyF') { ev.preventDefault(); openFind(); }
    else if (!inOther && !inCmd && k === 'z') { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); }
    else if (!inOther && !inCmd && k === 'y') { ev.preventDefault(); redo(); }
    else if (!inOther && !inCmd && ev.shiftKey && (k === 'c' || ev.code === 'KeyC')) { ev.preventDefault(); setTool('copybase'); }
    else if (!inOther && !inCmd && (k === 'c' || k === 'x' || ev.code === 'KeyC' || ev.code === 'KeyX')) { ev.preventDefault(); copySelection(k === 'x' || ev.code === 'KeyX'); }
    else if (!inOther && !inCmd && (k === 'v' || ev.code === 'KeyV')) { ev.preventDefault(); startPaste(); }
    else if (!inOther && !inCmd && k === 'a') { ev.preventDefault(); visEnts().forEach((e) => selection.add(e.id)); renderProps(); draw(); }
    return;
  }
  const fkeys: Record<string, keyof typeof toggles> = { F3: 'osnap', F7: 'grid', F8: 'ortho', F9: 'gridSnap', F10: 'polar', F11: 'otrack' };
  if (fkeys[ev.key]) {
    ev.preventDefault();
    toggle(fkeys[ev.key]);
    return;
  }
  if (inOther) return;
  // Space 는 Enter 와 같음 (글자 내용 입력 중에만 띄어쓰기)
  const textEntry = tool === 'text' && pts.length === 1;
  const isEnter = ev.key === 'Enter' || (ev.key === ' ' && !textEntry);
  if (ev.key === ' ' && ev.repeat && !textEntry) { ev.preventDefault(); return; }
  if (inCmd) {
    if (isEnter) { ev.preventDefault(); submitCmd(); }
    else if (ev.key === 'Escape') { cmd.value = ''; cmd.blur(); cancel(); }
    return;
  }
  if (ev.key === 'Escape') return cancel();
  if (isEnter) { ev.preventDefault(); return finishCommand(); }
  if (ev.key === 'Delete' || ev.key === 'Backspace') return deleteSelection();
  // 명령어·숫자·좌표 글자는 명령줄로 (AutoCAD 처럼 치고 Space/Enter). 한글 입력 상태도 받음
  if (/^[a-zA-Z\d@.,<\-\u3131-\u3163]$/.test(ev.key) || ev.key === 'Process') {
    cmd.focus();
    return; // 기본 동작으로 글자가 입력됨
  }
});
window.addEventListener('keyup', (ev) => {
  if (ev.key === 'Shift' || ev.key === 'Control') {
    if (ev.key === 'Shift') shiftDown = false;
    else ctrlDown = false;
    if (mouseScreen) updateCursor(mouseScreen);
    draw();
  }
});

document.addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest('button');
  document.querySelectorAll('.dropdown.open').forEach((d) => {
    if (!b || !d.contains(b) || b.dataset.act) d.classList.remove('open');
  });
  if (!b) return;
  if (b.parentElement?.classList.contains('dropdown')) {
    const dd = b.parentElement;
    dd.classList.toggle('open');
    const r = b.getBoundingClientRect();
    const m = dd.querySelector<HTMLElement>('.menu')!;
    m.style.left = `${r.left}px`;
    m.style.top = `${r.bottom + 2}px`;
    return;
  }
  if (b.dataset.key) return pressKey(b.dataset.key);
  if (b.dataset.tool) return setTool(b.dataset.tool as Tool);
  if (b.dataset.toggle) return toggle(b.dataset.toggle as keyof typeof toggles);
  if (b.dataset.view) return void setViewMode(b.dataset.view as '2d' | 'split' | '3d');
  switch (b.dataset.act) {
    case 'new':
      if (doc.entities.length && !confirm('지금 도면을 지우고 새로 시작할까요? (실행취소로 되돌릴 수 있어요)')) return;
      commit(() => { doc = newDoc(); });
      fileHandle = null;
      selection.clear();
      fitView();
      break;
    case 'open': {
      const w = window as unknown as { showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandle[]> };
      if (w.showOpenFilePicker) {
        w.showOpenFilePicker({
          types: [
            { description: 'AngelCAD 도면, DXF, DWG', accept: { 'application/json': ['.mycad', '.json'], 'application/dxf': ['.dxf'], 'application/acad': ['.dwg'] } },
          ],
        })
          .then(async ([h]) => openFile(await h.getFile(), h))
          .catch(() => undefined);
      } else $<HTMLInputElement>('#fileInput').click();
      break;
    }
    case 'save': void saveDoc(); break;
    case 'export-svg': download('도면.svg', toSVG(doc), 'image/svg+xml'); break;
    case 'export-dxf': download('도면.dxf', dxfBytes(toDXF(doc)), 'application/dxf'); break;
    case 'export-png': exportPNG(); break;
    case 'export-stl':
    case 'export-3mf':
      void exportPrint(b.dataset.act === 'export-3mf' ? '3mf' : 'stl');
      break;
    case 'axis-from-line': {
      const sel = doc.entities.filter((e) => selection.has(e.id));
      const line = sel.find((e) => e.type === 'line');
      if (line?.type !== 'line') break;
      commit(() => {
        for (const e of sel) if (isClosedShape(e)) Object.assign(e, { revolve: e.revolve || 360, axis: { a: { ...line.a }, b: { ...line.b } } });
      });
      break;
    }
    case 'loft-make': makeLoft(); break;
    case 'loft-select': {
      const h = doc.entities.find((e) => selection.has(e.id) && e.loft?.length);
      if (h) selection = new Set([h.id, ...h.loft!.filter((id) => doc.entities.some((e) => e.id === id))]);
      changed();
      break;
    }
    case 'loft-clear': {
      const hs = doc.entities.filter((e) => selection.has(e.id) && e.loft?.length);
      if (hs.length) commit(() => hs.forEach((e) => delete e.loft));
      break;
    }
    case 'cut-target-set': {
      const sel = doc.entities.filter((e) => selection.has(e.id) && isClosedShape(e));
      const cuts = sel.filter((e) => e.solidOp === 'cut');
      const bodies = sel.filter((e) => e.solidOp !== 'cut' && is3D(e)).map((e) => e.id);
      if (!cuts.length || !bodies.length) break;
      commit(() => cuts.forEach((e) => (e.cutTargets = [...bodies])));
      toast(`빼기 도형 ${cuts.length}개가 고른 살 ${bodies.length}개만 깎아요`);
      break;
    }
    case 'cut-target-show': {
      const c = doc.entities.find((e) => selection.has(e.id) && e.cutTargets?.length);
      if (c) selection = new Set(c.cutTargets!.filter((id) => doc.entities.some((e) => e.id === id)));
      changed();
      break;
    }
    case 'cut-target-all': {
      const cs = doc.entities.filter((e) => selection.has(e.id) && e.cutTargets);
      if (cs.length) commit(() => cs.forEach((e) => delete e.cutTargets));
      break;
    }
    case 'undo': undo(); break;
    case 'copy-clip': copySelection(false); break;
    case 'bom-edit': openBomDlg(); break;
    case 'insert-block': openBlockDlg(); break;
    case 'bom-sync': {
      const g = doc.entities.find((e) => selection.has(e.id) && e.type === 'gtol' && e.kind === 'bom');
      if (g?.type === 'gtol') commit(() => (g.rows = bomRowsFromBalloons(g)));
      renderProps();
      break;
    }
    case 'paste-clip': startPaste(); break;
    case 'redo': redo(); break;
    case 'fit': fitView(); break;
    case 'delete': deleteSelection(); break;
    case 'gtol-noleader': {
      const g = doc.entities.find((e) => selection.has(e.id) && e.type === 'gtol');
      if (g?.type === 'gtol') commit(() => delete g.tip);
      break;
    }
    case 'settings': openSettings(); break;
    case 'layers': openLayers(); break;
    case 'views': void makeViews(); break;
    case 'section': void makeViews(true); break;
    case 'sheet': void openSheet(); break;
    case 'export-pdf': void exportPDF(); break;
    case 'touchui': setTouchUI(!touchUI, true); break;
    case 'keypad': {
      const k = $('#keypad');
      k.hidden = !k.hidden;
      b.classList.toggle('on', !k.hidden);
      break;
    }
    case 'props': document.body.classList.toggle('props-open'); break;
    case 'hideui': document.body.classList.toggle('hide-ui'); break;
    case 'find': openFind(); break;
  }
});

// ---------------- 메뉴 숨기기: 숨긴 동안 위쪽 작은 막대에 명령 안내를 보여줌 ----------------
new MutationObserver(() => ($('#floatPrompt').textContent = promptEl.textContent)).observe(promptEl, { childList: true, characterData: true, subtree: true });

// ---------------- 글자 찾기 (Ctrl+F) ----------------
const findBar = $('#findBar');
const findInput = $<HTMLInputElement>('#findInput');
let findHits: string[] = [];
let findIdx = -1;

function openFind() {
  findBar.hidden = false;
  findInput.focus();
  findInput.select();
  if (findInput.value) runFind();
}

function closeFind() {
  findBar.hidden = true;
  canvas.focus();
}

/** 켜진 레이어의 글자 중 찾는 말이 들어간 것 (대소문자 무시), 위에서 아래, 왼쪽에서 오른쪽 순 */
function runFind() {
  const q = findInput.value.trim().toLowerCase();
  const hits = q ? visEnts().filter((e) => e.type === 'text' && e.text.toLowerCase().includes(q)) : [];
  hits.sort((a, b) => (a.type === 'text' && b.type === 'text' ? b.p.y - a.p.y || a.p.x - b.p.x : 0));
  findHits = hits.map((e) => e.id);
  findIdx = -1;
  if (findHits.length) gotoFind(1);
  else $('#findCount').textContent = q ? '없음' : '';
}

/** 다음(+1)/이전(-1) 찾은 글자로 화면을 옮기고 선택 */
function gotoFind(step: number) {
  if (!findHits.length) return;
  findIdx = (findIdx + step + findHits.length) % findHits.length;
  const e = doc.entities.find((x) => x.id === findHits[findIdx]);
  if (e?.type !== 'text') return;
  const a = e.angle ?? 0, w = textWidth(e.text, e.size, e.wf);
  view.cx = e.p.x + (Math.cos(a) * w) / 2 - (Math.sin(a) * e.size) / 2;
  view.cy = e.p.y + (Math.sin(a) * w) / 2 + (Math.cos(a) * e.size) / 2;
  // 글자가 너무 작게 보이면 읽을 수 있게 확대
  if (e.size * view.scale < 14) view.scale = 24 / e.size;
  selection.clear();
  selection.add(e.id);
  $('#findCount').textContent = `${findIdx + 1}/${findHits.length}`;
  renderProps();
  draw();
}

cmd.addEventListener('input', () => { if (tool === 'scale') draw(); }); // 확대/축소 미리보기
findInput.addEventListener('input', runFind);
findInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    ev.preventDefault();
    if (findIdx < 0) runFind();
    else gotoFind(ev.shiftKey ? -1 : 1);
  } else if (ev.key === 'Escape') closeFind();
});
findBar.addEventListener('click', (ev) => {
  const k = (ev.target as HTMLElement).closest('button')?.dataset.find;
  if (k === 'next' || k === 'prev') gotoFind(k === 'next' ? 1 : -1);
  else if (k === 'close') closeFind();
});

/** 화면 키패드와 확인/취소 버튼 */
function pressKey(k: string) {
  if (k === 'enter') return submitCmd(); // 빈 칸이면 Enter 처럼 명령 끝내기/다시 실행
  if (k === 'esc') {
    cmd.value = '';
    cmd.blur();
    return cancel();
  }
  if (k === 'back') cmd.value = cmd.value.slice(0, -1);
  else if (k === 'abc') return cmd.focus(); // 휴대폰 자판이 뜸
  else cmd.value += k;
  draw();
}

function setTouchUI(on: boolean, remember = false) {
  touchUI = on;
  if (remember) localStorage.setItem(TOUCH_UI_KEY, on ? 'on' : 'off');
  document.body.classList.toggle('touch', on);
  if (!on) document.body.classList.remove('props-open');
  document.querySelectorAll('[data-act="touchui"]').forEach((b) => b.classList.toggle('on', on));
  renderProps();
  requestAnimationFrame(() => draw());
}

// 파일을 창에 끌어다 놓으면 열기 (.mycad, .json, .dxf)
window.addEventListener('dragover', (ev) => {
  if (!ev.dataTransfer?.types.includes('Files')) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'copy';
  document.body.classList.add('dropping');
});
window.addEventListener('dragleave', (ev) => {
  if (!ev.relatedTarget) document.body.classList.remove('dropping');
});
window.addEventListener('drop', (ev) => {
  document.body.classList.remove('dropping');
  const f = ev.dataTransfer?.files[0];
  if (!f) return;
  ev.preventDefault();
  if (!/\.(mycad|json|dxf|dwg)$/i.test(f.name)) return toast('AngelCAD 도면(.mycad), DXF, DWG 파일만 열 수 있어요');
  void openFile(f);
});

$<HTMLInputElement>('#fileInput').addEventListener('change', async (ev) => {
  const f = (ev.target as HTMLInputElement).files?.[0];
  if (f) await openFile(f);
  (ev.target as HTMLInputElement).value = '';
});

$('#props').addEventListener('change', (ev) => {
  const i = ev.target as HTMLInputElement;
  if (i.dataset.k) applyProp(i.dataset.k, i);
});

// ---------------- 레이어 ----------------
/** 위쪽의 현재 레이어 고르기 */
function renderLayerSel() {
  const sel = $<HTMLSelectElement>('#layerSel');
  sel.innerHTML = doc.layers.map((l) => `<option value="${escHtml(l.name)}">${escHtml(l.name)}${l.visible ? '' : ' (숨김)'}</option>`).join('');
  sel.value = doc.currentLayer;
  if (($<HTMLDialogElement>('#layerDlg')).open) renderLayerTable();
}

function renderLayerTable() {
  const tb = $('#layerTable').querySelector('tbody')!;
  tb.innerHTML = doc.layers
    .map((l, i) => {
      const lts = (Object.keys(LINETYPES) as Linetype[])
        .map((k) => `<option value="${k}"${l.linetype === k ? ' selected' : ''}>${LINETYPES[k].name}</option>`)
        .join('');
      return `<tr data-i="${i}">
        <td><input type="radio" name="curLayer" data-f="current"${doc.currentLayer === l.name ? ' checked' : ''}/></td>
        <td><input type="text" data-f="name" value="${escHtml(l.name)}"${l.name === '0' ? ' readonly title="0 레이어는 이름을 바꿀 수 없어요"' : ''}/></td>
        <td><input type="color" data-f="color" value="${l.color}"/></td>
        <td><select data-f="linetype">${lts}</select></td>
        <td><input type="checkbox" data-f="visible"${l.visible ? ' checked' : ''}/></td>
        <td>${l.name === '0' ? '' : '<button data-lact="del">삭제</button>'}</td>
      </tr>`;
    })
    .join('');
  $<HTMLInputElement>('#ltScale').value = String(doc.ltScale);
}

function openLayers() {
  renderLayerTable();
  $<HTMLDialogElement>('#layerDlg').showModal();
}

$('#layerTable').addEventListener('change', (ev) => {
  const t = ev.target as HTMLInputElement;
  const i = Number(t.closest('tr')?.dataset.i);
  const l = doc.layers[i];
  if (!l) return;
  const f = t.dataset.f;
  if (f === 'name') {
    const name = t.value.trim();
    if (name === l.name) return;
    if (!name || doc.layers.some((x) => x.name === name)) {
      toast(name ? '같은 이름의 레이어가 있어요' : '이름을 입력하세요');
      t.value = l.name;
      return;
    }
    const old = l.name;
    commit(() => {
      doc.layers[i].name = name;
      for (const e of doc.entities) if (e.layer === old) e.layer = name;
      if (doc.currentLayer === old) doc.currentLayer = name;
    });
  } else if (f === 'current') commit(() => (doc.currentLayer = l.name));
  else if (f === 'color') commit(() => (doc.layers[i].color = t.value.toLowerCase()));
  else if (f === 'linetype') commit(() => {
    doc.layers[i].linetype = t.value as Linetype;
    delete doc.layers[i].dash;
  });
  else if (f === 'visible') commit(() => (doc.layers[i].visible = t.checked));
});

// ---------------- 블록 ----------------
/** B: 고른 도형을 기준점 p 의 블록으로 바꾸고 블록 모음에도 저장 */
function defineBlock(p: Pt) {
  const names = [...docBlocks(doc).map((b) => b.name), ...loadLibrary().map((b) => b.name)];
  const name = prompt('블록 이름', nextBlockName(names))?.trim();
  if (!name) return setTool('select');
  if (names.includes(name) && !confirm(`'${name}' 블록이 이미 있어요. 새 모양으로 바꿀까요? (도면의 같은 블록도 모두 바뀌어요)`)) return;
  let ins: InsertEnt | null = null;
  const ids = new Set(selection);
  commit(() => (ins = makeBlock(doc, ids, p, name)));
  putLibrary({ name, ents: ins!.ents });
  setTool('select');
  selection = new Set([ins!.id]);
  renderProps();
  draw();
  toast(`'${name}' 블록을 만들었어요 (I 로 다른 도면에도 넣을 수 있어요)`);
}

/** 블록 넣기 창의 '파일에서 가져오기'로 읽었거나 열어 둔 DXF 의 블록 (모음에 저장 전) */
let fileBlocks: BlockDef[] = [];
let fileBlocksFrom = '';

/** I: 블록 고르기 창 (이 도면의 블록 + 저장된 블록 + 가져온 파일의 블록) */
function openBlockDlg() {
  const inDoc = docBlocks(doc), lib = loadLibrary();
  const seen = new Set<string>();
  const all: (BlockDef & { src: string })[] = [];
  const add = (list: BlockDef[], src: string) => {
    for (const b of list) if (!seen.has(b.name)) seen.add(b.name), all.push({ ...b, src });
  };
  add(inDoc, '이 도면');
  add(lib, '저장됨');
  add(fileBlocks, escHtml(fileBlocksFrom || '파일'));
  $('#blockList').innerHTML = all.length
    ? all.map((b, i) => {
        const saved = lib.some((l) => l.name === b.name);
        const act = saved ? '<button data-kact="forget" title="저장된 블록 모음에서 빼기 (도면은 그대로)">모음에서 빼기</button>' : '<button data-kact="keep" title="이 브라우저의 블록 모음에 저장 (다른 도면에서도 쓰게)">모음에 저장</button>';
        return `<tr data-i="${i}"><td>${escHtml(b.name)}</td><td class="muted">${b.src} · 도형 ${b.ents.length}개</td><td><button data-kact="insert" class="primary">넣기</button></td><td>${act}</td></tr>`;
      }).join('')
    : '<tr><td class="muted">블록이 없어요. 도형을 고르고 B 로 만들거나, 아래 \'파일에서 가져오기\'로 불러와요</td></tr>';
  const unsaved = all.filter((b) => !lib.some((l) => l.name === b.name)).length;
  $('#blockSaveAll').hidden = unsaved < 2;
  blockChoices = all;
  const dlg = $<HTMLDialogElement>('#blockDlg');
  if (!dlg.open) dlg.showModal();
}
let blockChoices: BlockDef[] = [];

/** 블록 모음을 파일로 내려받기 (다른 PC·브라우저에서 '파일에서 가져오기'로 읽음) */
function exportLibrary() {
  const lib = loadLibrary();
  if (!lib.length) return toast('저장된 블록이 없어요');
  download('AngelCAD-블록모음.json', libraryFile(lib), 'application/json');
  toast(`블록 ${lib.length}개를 파일로 내보냈어요`);
}

/** 블록 모음 파일(.json)은 바로 모음에 더하고, .mycad/DXF/DWG 는 블록을 목록에 보여 줌 */
async function importBlocks(f: File) {
  try {
    let buf = await f.arrayBuffer();
    const kind = sniffKind(new TextDecoder('latin1').decode(buf.slice(0, 64)), f.name);
    if (kind === 'doc') {
      const text = new TextDecoder().decode(buf);
      const defs = blocksFromJson(text);
      if (!defs.length) return toast('이 파일에는 블록이 없어요');
      if (JSON.parse(text).format !== 'mycad') {
        // 블록 모음 파일: 통째로 가져오기
        const names = new Set(loadLibrary().map((b) => b.name));
        const dup = defs.filter((d) => names.has(d.name)).length;
        const replace = dup > 0 && confirm(`같은 이름 블록 ${dup}개가 이미 있어요. 가져온 것으로 바꿀까요? (취소하면 기존 것을 둠)`);
        const r = mergeLibrary(defs, replace);
        if (!r.ok) return toast('브라우저 저장 공간이 모자라 블록을 저장하지 못했어요');
        toast(`블록 모음에 ${r.added}개 추가${r.replaced ? `, ${r.replaced}개 바꿈` : ''}`);
        return openBlockDlg();
      }
      fileBlocks = defs;
    } else {
      if (kind === 'DWG') {
        toast('DWG 를 읽는 중이에요… (처음 한 번은 해석기를 내려받아요)');
        buf = await (await import('./dwg')).dwgToDxf(buf);
      }
      fileBlocks = parseDXF(decodeDXF(buf)).blocks;
      if (!fileBlocks.length) return toast('이 파일에는 블록 정의가 없어요');
    }
    fileBlocksFrom = f.name;
    toast(`블록 ${fileBlocks.length}개를 읽었어요. '넣기' 또는 '모음에 저장'을 눌러요`);
    openBlockDlg();
  } catch (e) {
    toast(`블록을 읽을 수 없어요: ${(e as Error).message}`);
  }
}
$<HTMLInputElement>('#blockFile').addEventListener('change', (ev) => {
  const inp = ev.target as HTMLInputElement;
  const f = inp.files?.[0];
  inp.value = '';
  if (f) importBlocks(f);
});
$('#blockDlg').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest('button');
  const act = b?.dataset.kact;
  if (!act) return;
  const def = blockChoices[Number(b!.closest('tr')?.dataset.i)];
  if (act === 'close') $<HTMLDialogElement>('#blockDlg').close();
  else if (act === 'export') exportLibrary();
  else if (act === 'import') $<HTMLInputElement>('#blockFile').click();
  else if (act === 'saveall') {
    const r = mergeLibrary(blockChoices, false);
    toast(r.ok ? `블록 ${r.added}개를 모음에 저장했어요` : '브라우저 저장 공간이 모자라 저장하지 못했어요');
    openBlockDlg();
  } else if (act === 'keep' && def) {
    if (!mergeLibrary([def], false).ok) toast('브라우저 저장 공간이 모자라 저장하지 못했어요');
    openBlockDlg();
  }
  else if (act === 'insert' && def) {
    $<HTMLDialogElement>('#blockDlg').close();
    if (gripDrag) cancelGrip();
    pendingBlock = def;
    setTool('insertblk');
  } else if (act === 'forget' && def) {
    saveLibrary(loadLibrary().filter((x) => x.name !== def.name));
    openBlockDlg();
  }
});

// ---------------- 부품표 편집 ----------------
let bomTarget: GTolEnt | null = null;
function openBomDlg() {
  const g = doc.entities.find((e) => selection.has(e.id) && e.type === 'gtol' && e.kind === 'bom');
  if (g?.type !== 'gtol') return;
  bomTarget = g;
  renderBomTable(structuredClone(g.rows ?? []));
  $<HTMLDialogElement>('#bomDlg').showModal();
}
function renderBomTable(rows: string[][]) {
  $('#bomTable thead').innerHTML = `<tr>${BOM_COLS.map(([h]) => `<th>${h}</th>`).join('')}<th></th></tr>`;
  $('#bomTable tbody').innerHTML = rows
    .map((r) => `<tr>${BOM_COLS.map((_, c) => `<td><input type="text" value="${escHtml(r[c] ?? '')}" class="c${c}"/></td>`).join('')}<td><button data-bact="del" title="행 삭제">✕</button></td></tr>`)
    .join('');
}
const bomRowsInDlg = () => [...document.querySelectorAll<HTMLTableRowElement>('#bomTable tbody tr')].map((tr) => [...tr.querySelectorAll('input')].map((i) => i.value.trim()));
$('#bomDlg').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest('button');
  const act = b?.dataset.bact;
  if (!act) return;
  if (act === 'del') b!.closest('tr')!.remove();
  else if (act === 'add') {
    const rows = bomRowsInDlg();
    const nums = rows.map((r) => Number(r[0])).filter((n) => Number.isFinite(n));
    rows.push([String((nums.length ? Math.max(...nums) : 0) + 1), '', '', '1', '']);
    renderBomTable(rows);
  } else if (act === 'ok') {
    const g = bomTarget, rows = bomRowsInDlg();
    if (g && doc.entities.includes(g)) commit(() => (g.rows = rows));
    $<HTMLDialogElement>('#bomDlg').close();
    renderProps();
    draw();
  } else if (act === 'cancel') $<HTMLDialogElement>('#bomDlg').close();
});

$('#layerDlg').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest('button');
  const act = b?.dataset.lact;
  if (act === 'close') $<HTMLDialogElement>('#layerDlg').close();
  else if (act === 'add') {
    let k = 1;
    while (doc.layers.some((l) => l.name === `레이어${k}`)) k++;
    commit(() => doc.layers.push({ name: `레이어${k}`, color: DEFAULT_COLOR, linetype: 'continuous', visible: true }));
  } else if (act === 'del') {
    const i = Number(b!.closest('tr')?.dataset.i);
    const l = doc.layers[i];
    const n = doc.entities.filter((e) => e.layer === l.name).length;
    if (n && !confirm(`'${l.name}' 레이어의 도형 ${n}개는 0 레이어로 옮겨요. 삭제할까요?`)) return;
    commit(() => {
      for (const e of doc.entities) if (e.layer === l.name) delete e.layer;
      doc.layers.splice(i, 1);
      if (doc.currentLayer === l.name) doc.currentLayer = '0';
    });
  }
});

$<HTMLInputElement>('#ltScale').addEventListener('change', (ev) => {
  const v = parseFloat((ev.target as HTMLInputElement).value);
  if (v > 0) commit(() => (doc.ltScale = v));
});

$<HTMLSelectElement>('#layerSel').addEventListener('change', (ev) => {
  const v = (ev.target as HTMLSelectElement).value;
  commit(() => (doc.currentLayer = v));
  canvas.focus();
});

function openSettings() {
  const dlg = $<HTMLDialogElement>('#settingsDlg');
  const f = dlg.querySelector('form')!;
  const inp = (k: string) => f.elements.namedItem(k) as HTMLInputElement;
  for (const k of ['textSize', 'arrowSize', 'precision', 'tolPrecision'] as const) inp(k).value = String(doc.dimStyle[k]);
  const t = doc.dimStyle.tol;
  const modeSel = f.elements.namedItem('tolMode') as HTMLSelectElement;
  modeSel.innerHTML = (Object.keys(TOL_MODES) as DimTol['mode'][]).map((m) => `<option value="${m}"${(t?.mode ?? 'none') === m ? ' selected' : ''}>${TOL_MODES[m]}</option>`).join('');
  inp('tolUpper').value = String(t?.upper ?? 0);
  inp('tolLower').value = String(t?.lower ?? 0);
  inp('tolFit').value = t?.fit ?? '';
  dlg.returnValue = '';
  dlg.showModal();
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    const get = (k: string) => parseFloat((f.elements.namedItem(k) as HTMLInputElement).value);
    const ts = get('textSize'), as = get('arrowSize'), pr = get('precision');
    commit(() => {
      if (ts > 0) doc.dimStyle.textSize = ts;
      if (as > 0) doc.dimStyle.arrowSize = as;
      if (pr >= 0 && pr <= 6) doc.dimStyle.precision = Math.round(pr);
      const tp = get('tolPrecision');
      if (tp >= 0 && tp <= 6) doc.dimStyle.tolPrecision = Math.round(tp);
      const mode = modeSel.value as DimTol['mode'], fit = inp('tolFit').value.trim();
      const up = get('tolUpper') || 0, lo = get('tolLower') || 0;
      if (mode === 'none' && !fit) delete doc.dimStyle.tol;
      else doc.dimStyle.tol = { mode, upper: mode === 'sym' ? Math.abs(up) : up, lower: lo, ...(fit ? { fit } : {}) };
    });
  };
}

// 파일 탐색기에서 .mycad 로 열기 (설치된 PWA)
const lq = (window as unknown as { launchQueue?: { setConsumer: (f: (p: { files: FileSystemFileHandle[] }) => void) => void } }).launchQueue;
lq?.setConsumer(async (params) => {
  const h = params.files[0];
  if (h) await openFile(await h.getFile(), h);
});

new ResizeObserver(() => draw()).observe(canvas);
Object.entries(toggles).forEach(([k, v]) => document.querySelectorAll(`[data-toggle="${k}"]`).forEach((b) => b.classList.toggle('on', v)));
setTouchUI(touchUI);
// 휴대폰 파일 선택 창은 .dxf/.dwg/.mycad 종류를 몰라서 accept 가 있으면 그 파일들이 흐리게 나와 고를 수 없음
if (matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent)) {
  $('#fileInput').removeAttribute('accept');
  $('#blockFile').removeAttribute('accept');
}
// 새 버전: 막 열었을 때(아직 아무것도 안 그림)는 바로 적용, 작업 중이면 '업데이트' 버튼
setupUpdates(() => tool !== 'select' || undoStack.length > 0 || !!gripDrag, toast);
setupInstall($('#installBtn'), toast);
$('.brand').addEventListener('click', () => {
  toast(`AngelCAD ${APP_VERSION} · 새 버전 확인 중…`);
  checkForUpdate();
});
setTool('select');
renderLayerSel();
fitView();
void viewMode;
// 테스트용 핸들
(window as unknown as { __mycad: unknown }).__mycad = { get doc() { return doc; }, selection: () => [...selection], selectIds: (ids: string[]) => { selection = new Set(ids); renderProps(); draw(); }, view, toScreen };
