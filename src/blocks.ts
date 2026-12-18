// 블록(자주 쓰는 형상): 고른 도형을 블록으로 만들고, 다시 정의하고, 다른 도면에서도 쓰게 브라우저에 저장
import { translateEntity } from './geom';
import { cloneEntity, newId, parseDoc, type CadDoc, type Entity, type InsertEnt, type Pt } from './model';

export interface BlockDef {
  name: string;
  /** 블록 좌표 (기준점이 0,0) */
  ents: Entity[];
}

/** 고른 도형을 기준점 base 가 0,0 이 되게 옮긴 블록 도형 (투상도/시트 표시와 치수 연동은 뺌) */
export function blockEntities(doc: CadDoc, ids: Set<string>, base: Pt): Entity[] {
  return doc.entities
    .filter((e) => ids.has(e.id))
    .map((src) => {
      const e = translateEntity(cloneEntity(src), { x: -base.x, y: -base.y });
      delete e.view;
      delete e.sheet;
      if (e.type === 'dim' || e.type === 'rdim') delete e.assoc;
      return e;
    });
}

/** 고른 도형을 블록 삽입 하나로 바꿈 (AutoCAD BLOCK 의 '블록으로 변환'). 같은 이름의 다른 삽입도 새 모양으로 */
export function makeBlock(doc: CadDoc, ids: Set<string>, base: Pt, name: string): InsertEnt {
  const ents = blockEntities(doc, ids, base);
  const first = doc.entities.find((e) => ids.has(e.id));
  const ins: InsertEnt = { id: newId(), type: 'insert', name, p: { ...base }, ents, ...(first?.layer ? { layer: first.layer } : {}) };
  const at = doc.entities.findIndex((e) => ids.has(e.id));
  doc.entities = doc.entities.filter((e) => !ids.has(e.id));
  redefine(doc, name, ents);
  doc.entities.splice(Math.max(0, Math.min(at, doc.entities.length)), 0, ins);
  return ins;
}

/** 도면 안 같은 이름 블록 삽입을 모두 새 모양으로 */
export function redefine(doc: CadDoc, name: string, ents: Entity[]) {
  for (const e of doc.entities) if (e.type === 'insert' && e.name === name) e.ents = ents.map(cloneEntity);
}

/** 도면에 쓰인 블록 정의 (이름마다 처음 것) */
export function docBlocks(doc: CadDoc): BlockDef[] {
  const m = new Map<string, Entity[]>();
  for (const e of doc.entities) if (e.type === 'insert' && !m.has(e.name)) m.set(e.name, e.ents);
  return [...m].map(([name, ents]) => ({ name, ents }));
}

/** 새 블록 이름: 블록1, 블록2, … 중 안 쓴 것 */
export function nextBlockName(names: string[]): string {
  let k = 1;
  while (names.includes(`블록${k}`)) k++;
  return `블록${k}`;
}

/** 블록 정의를 삽입 도형으로 (p 에, 새 id) */
export function newInsert(def: BlockDef, p: Pt, id = newId()): InsertEnt {
  return { id, type: 'insert', name: def.name, p: { ...p }, ents: def.ents.map(cloneEntity) };
}

const KEY = 'angelcad.blocks';
/** 다른 도면에서도 쓰는 블록 모음 (브라우저 저장) */
export function loadLibrary(): BlockDef[] {
  try {
    return validDefs(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return [];
  }
}
/** 저장 공간이 모자라면 false */
export function saveLibrary(lib: BlockDef[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(lib));
    return true;
  } catch {
    return false;
  }
}
export function putLibrary(def: BlockDef) {
  saveLibrary([...loadLibrary().filter((b) => b.name !== def.name), def]);
}

function validDefs(v: unknown): BlockDef[] {
  return Array.isArray(v) ? v.filter((b) => b && typeof b.name === 'string' && b.name && Array.isArray(b.ents)) : [];
}

const FORMAT = 'angelcad-blocks';
/** 블록 모음 파일 (다른 PC·브라우저로 옮기기용) 내용 */
export function libraryFile(lib: BlockDef[]): string {
  return JSON.stringify({ format: FORMAT, version: 1, blocks: lib }, null, 1);
}

/** 블록 모음 파일 또는 .mycad 도면 글에서 블록 정의를 꺼냄. 둘 다 아니면 오류 */
export function blocksFromJson(text: string): BlockDef[] {
  const v = JSON.parse(text);
  if (v && v.format === FORMAT) return validDefs(v.blocks);
  return docBlocks(parseDoc(text));
}

/** 블록 모음에 더하기. replace 면 같은 이름은 새 것으로, 아니면 없는 이름만. 저장 실패면 ok false */
export function mergeLibrary(defs: BlockDef[], replace: boolean): { added: number; replaced: number; ok: boolean } {
  const lib = loadLibrary();
  let added = 0, replaced = 0;
  for (const d of defs) {
    const i = lib.findIndex((b) => b.name === d.name);
    if (i < 0) {
      lib.push({ name: d.name, ents: d.ents.map(cloneEntity) });
      added++;
    } else if (replace) {
      lib[i] = { name: d.name, ents: d.ents.map(cloneEntity) };
      replaced++;
    }
  }
  const ok = added + replaced === 0 || saveLibrary(lib);
  return { added, replaced, ok };
}
