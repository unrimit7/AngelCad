// Ctrl+C/X/V 클립보드: 고른 도형을 기준점(왼쪽 아래)과 함께 담고, 새 id 로 붙여넣기
import { entityBBox, translateEntity } from './geom';
import { cloneEntity, is3D, newId, remapSolidRefs, type CadDoc, type Entity, type Layer, type Pt } from './model';

export interface Clip {
  ents: Entity[];
  /** 도형이 쓰는 레이어 정의 (다른 도면에 붙일 때 없는 레이어를 만들기 위해) */
  layers: Layer[];
  /** 붙여넣을 때 커서에 오는 점: 고른 도형 범위의 왼쪽 아래 (AutoCAD COPYCLIP 과 같음) */
  base: Pt;
  /** 기준점을 직접 고른 복사 (Ctrl+Shift+C, AutoCAD COPYBASE) */
  picked?: boolean;
}

/** 고른 도형을 클립보드 내용으로. base 를 주면 그 점이 기준점. 고른 게 없으면 null */
export function makeClip(doc: CadDoc, ids: Set<string>, base?: Pt): Clip | null {
  const ents = doc.entities.filter((e) => ids.has(e.id)).map(cloneEntity);
  if (!ents.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  for (const e of ents) {
    const bb = entityBBox(e, doc.dimStyle);
    if (!bb) continue;
    minX = Math.min(minX, bb.minX);
    minY = Math.min(minY, bb.minY);
  }
  if (!isFinite(minX)) return null;
  const names = new Set(ents.map((e) => e.layer ?? '0'));
  const layers = doc.layers.filter((l) => names.has(l.name)).map((l) => ({ ...l }));
  return base ? { ents, layers, base: { ...base }, picked: true } : { ents, layers, base: { x: minX, y: minY } };
}

/** 클립보드 도형을 base 가 at 에 오게 옮긴 새 도형들. 치수 연동은 같이 붙여넣은 도형 끼리만 남김. into 는 붙여넣을 도면의 도형들 (빼기 대상이 거기 있는지 봄) */
export function pasteClip(clip: Clip, at: Pt, into: Entity[] = []): Entity[] {
  const d = { x: at.x - clip.base.x, y: at.y - clip.base.y };
  const ids = new Map(clip.ents.map((e) => [e.id, newId()]));
  const out = clip.ents.map((src) => {
    const e = translateEntity(cloneEntity(src), d);
    e.id = ids.get(src.id)!;
    // 투상도/시트 조각을 붙인 것은 보통 도형 (다시 만들 때 지워지지 않게)
    delete e.view;
    delete e.sheet;
    if (e.type === 'dim' && e.assoc) {
      const a = e.assoc.a && ids.has(e.assoc.a.id) ? { ...e.assoc.a, id: ids.get(e.assoc.a.id)! } : undefined;
      const b = e.assoc.b && ids.has(e.assoc.b.id) ? { ...e.assoc.b, id: ids.get(e.assoc.b.id)! } : undefined;
      if (a || b) e.assoc = { ...(a && { a }), ...(b && { b }) };
      else delete e.assoc;
    } else if (e.type === 'rdim' && e.assoc) {
      if (ids.has(e.assoc)) e.assoc = ids.get(e.assoc)!;
      else delete e.assoc;
    }
    return e;
  });
  remapSolidRefs(out, ids);
  // 이 도면에 없는 빼기 대상은 뺌. 남는 대상이 없을 때 대상을 지우면 겹치는 살을 모두 깎으므로,
  // 살을 같이 붙이면 그 살이 사라지지 않게 원래 대상을 그대로 둠 (아무것도 안 깎음)
  const have = new Set([...into, ...out].map((e) => e.id));
  const withBody = out.some((e) => is3D(e) && e.solidOp !== 'cut');
  for (const e of out) {
    const live = e.cutTargets?.filter((id) => have.has(id));
    if (live?.length) e.cutTargets = live;
    else if (!withBody) delete e.cutTargets;
  }
  return out;
}

/** 붙여넣을 도면에 없는 레이어를 추가 */
export function addMissingLayers(doc: CadDoc, layers: Layer[]) {
  for (const l of layers) if (!doc.layers.some((x) => x.name === l.name)) doc.layers.push({ ...l });
}

/** 다른 탭/도면 사이에서도 붙여넣을 수 있게 저장 */
const KEY = 'angelcad.clipboard';
export function saveClip(clip: Clip) {
  try {
    localStorage.setItem(KEY, JSON.stringify(clip));
  } catch {
    /* 저장 공간 부족 시 이 탭 안에서만 */
  }
}
export function loadClip(): Clip | null {
  try {
    const s = localStorage.getItem(KEY);
    const c = s ? (JSON.parse(s) as Clip) : null;
    return c && Array.isArray(c.ents) && c.ents.length && c.base ? c : null;
  } catch {
    return null;
  }
}
