// 치수 자동 연동: 치수를 도형 점에 붙이고, 도형이 바뀌면 치수를 따라 옮김
import type { CadDoc, DimEnt, Entity, Pt, PtRef, RadDimEnt } from './model';
import { gripsOf } from './grip';
import { add, dist, sub } from './vec';

const isGeom = (e: Entity) => e.type !== 'dim' && e.type !== 'rdim' && e.type !== 'text' && e.type !== 'gtol';
const close = (a: Pt, b: Pt) => dist(a, b) <= 1e-6 * Math.max(1, Math.abs(a.x), Math.abs(a.y));

/** 점 p 에 그립이 있는 도형 점 (위에 그린 도형 먼저) */
export function findPtRef(ents: Entity[], p: Pt): PtRef | undefined {
  for (let i = ents.length - 1; i >= 0; i--) {
    const e = ents[i];
    if (!isGeom(e)) continue;
    const g = gripsOf(e).find((x) => close(x.p, p));
    if (g) return { id: e.id, ref: g.ref };
  }
  return undefined;
}

export function refPoint(ents: Entity[], r: PtRef): Pt | null {
  const e = ents.find((x) => x.id === r.id);
  return e ? (gripsOf(e).find((g) => g.ref === r.ref)?.p ?? null) : null;
}

/** 새 반지름/지름 치수를 원/호에 붙임 */
export function attachRadDim(d: RadDimEnt, target: Entity | null): RadDimEnt {
  return target && (target.type === 'circle' || target.type === 'arc') ? { ...d, assoc: target.id } : d;
}

/** c, r 이 같은 원/호 */
function findRound(ents: Entity[], c: Pt, r: number): string | undefined {
  return ents.find((t) => (t.type === 'circle' || t.type === 'arc') && close(t.c, c) && Math.abs(t.r - r) <= 1e-9 * Math.max(1, r))?.id;
}

/**
 * 수정 뒤에 치수를 도형에 맞춤. before 는 수정 전 도형들의 JSON (id → 문자열)
 *  - 붙은 도형이 바뀌었으면 측정점을 따라 옮김 (양 끝이 같이 옮겨지면 치수선도 같이)
 *  - 붙은 도형은 그대로인데 치수점이 어긋났거나(치수만 이동/복사), 도형이 지워졌으면
 *    그 자리에 있는 다른 도형 점에 다시 붙이고, 없으면 연동을 끊음
 *  - 새로 만들었거나 고친 치수(그립 등)는 그 자리의 도형 점에 붙임
 */
export function syncAssoc(doc: CadDoc, before: Map<string, string>) {
  const byId = new Map(doc.entities.map((e) => [e.id, e]));
  const changed = (id: string) => before.get(id) !== JSON.stringify(byId.get(id));
  doc.entities = doc.entities.map((e) => {
    if (e.type === 'dim' && (e.assoc || changed(e.id))) {
      const assoc = { ...e.assoc };
      const pts: Record<'a' | 'b', Pt> = { a: e.a, b: e.b };
      const moved: Pt[] = [];
      for (const k of ['a', 'b'] as const) {
        const r = assoc[k];
        const p = r && byId.has(r.id) ? refPoint(doc.entities, r) : null;
        if (r && p && changed(r.id)) {
          moved.push(sub(p, pts[k]));
          pts[k] = p;
        } else if (!(r && p && close(p, pts[k])) && (r || changed(e.id))) {
          const nr = findPtRef(doc.entities, pts[k]);
          if (nr) assoc[k] = nr;
          else delete assoc[k];
        }
      }
      // 양 끝이 같은 만큼 옮겨졌으면 (도형 이동) 치수선도 같이
      const pos = moved.length === 2 && close(moved[0], moved[1]) ? add(e.pos, moved[0]) : e.pos;
      const out: DimEnt = { ...e, a: pts.a, b: pts.b, pos };
      if (assoc.a || assoc.b) out.assoc = assoc;
      else delete out.assoc;
      return out;
    }
    if (e.type === 'rdim' && e.assoc) {
      const t = byId.get(e.assoc);
      if (t && (t.type === 'circle' || t.type === 'arc')) {
        if (changed(t.id)) return { ...e, c: { ...t.c }, r: t.r };
        if (close(t.c, e.c) && Math.abs(t.r - e.r) <= 1e-9 * Math.max(1, e.r)) return e;
      }
      const out: RadDimEnt = { ...e, assoc: findRound(doc.entities, e.c, e.r) };
      if (!out.assoc) delete out.assoc;
      return out;
    }
    return e;
  });
}

