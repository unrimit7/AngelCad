// 도면 시트: 종이 크기(A4/A3/A2) 테두리, 중심 마크, 표제란을 도면 좌표에 축척대로 그린다
import type { Entity, Pt, SheetSpec } from './model';
import { newId } from './model';

/** 종이 크기 (가로로 놓은 mm) */
export const PAPERS: Record<SheetSpec['size'], [number, number]> = {
  A4: [297, 210],
  A3: [420, 297],
  A2: [594, 420],
};

/** 쓸 수 있는 축척 (도면 mm ÷ 종이 mm). 2 는 1:2, 0.5 는 2:1 */
export const SCALES = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];

export const scaleText = (s: number) => (s >= 1 ? `1:${Math.round(s * 100) / 100}` : `${Math.round((1 / s) * 100) / 100}:1`);

export const SHEET_LAYER = '도면틀';
/** 테두리 여백 (KS: A2~A4 는 10mm) */
const MARGIN = 10;
/** 표제란 크기 (종이 mm) */
export const TB_W = 140, TB_H = 40;

export function paperSize(s: Pick<SheetSpec, 'size' | 'portrait'>): [number, number] {
  const [w, h] = PAPERS[s.size];
  return s.portrait ? [h, w] : [w, h];
}

/** 그림이 표제란 위 빈 곳에 들어가는 가장 작은(크게 보이는) 축척 */
export function fitScale(w: number, h: number, sheet: Pick<SheetSpec, 'size' | 'portrait'>): number {
  const [pw, ph] = paperSize(sheet);
  const uw = (pw - MARGIN * 2) * 0.85, uh = (ph - MARGIN * 2 - TB_H) * 0.85;
  return SCALES.find((s) => w / s <= uw && h / s <= uh) ?? SCALES[SCALES.length - 1];
}

/** 그림 범위(도면 좌표)를 종이의 표제란 위 빈 곳 가운데에 오게 하는 시트 왼쪽 아래 점 */
export function sheetOrigin(box: { minX: number; minY: number; maxX: number; maxY: number }, sheet: Pick<SheetSpec, 'size' | 'portrait' | 'scale'>): Pt {
  const [pw, ph] = paperSize(sheet);
  const s = sheet.scale;
  const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
  // 쓸 곳: 테두리 안, 표제란 위
  const ux = pw / 2, uy = MARGIN + TB_H + (ph - MARGIN * 2 - TB_H) / 2;
  return { x: cx - ux * s, y: cy - uy * s };
}

/** 시트가 차지하는 도면 범위 */
export function sheetBox(sheet: SheetSpec) {
  const [pw, ph] = paperSize(sheet);
  return { minX: sheet.origin.x, minY: sheet.origin.y, maxX: sheet.origin.x + pw * sheet.scale, maxY: sheet.origin.y + ph * sheet.scale };
}

/** 시트의 테두리, 중심 마크, 표제란 도형 (모두 sheet 표시, 도면틀 레이어) */
export function sheetEntities(sheet: SheetSpec): Entity[] {
  const [pw, ph] = paperSize(sheet);
  const s = sheet.scale, O = sheet.origin;
  const P = (x: number, y: number): Pt => ({ x: O.x + x * s, y: O.y + y * s });
  const tag = { layer: SHEET_LAYER, sheet: true as const };
  const out: Entity[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number) => out.push({ id: newId(), type: 'line', a: P(x1, y1), b: P(x2, y2), ...tag });
  const text = (x: number, y: number, t: string, size: number) => {
    if (t) out.push({ id: newId(), type: 'text', p: P(x, y), text: t, size: size * s, align: 'center', valign: 'middle', ...tag });
  };
  // 종이 끝(재단선)과 윤곽선
  out.push({ id: newId(), type: 'rect', a: P(0, 0), b: P(pw, ph), ...tag });
  out.push({ id: newId(), type: 'rect', a: P(MARGIN, MARGIN), b: P(pw - MARGIN, ph - MARGIN), ...tag });
  // 중심 마크: 네 변 가운데에서 윤곽선 안쪽 5mm 까지
  line(pw / 2, 0, pw / 2, MARGIN + 5);
  line(pw / 2, ph, pw / 2, ph - MARGIN - 5);
  line(0, ph / 2, MARGIN + 5, ph / 2);
  line(pw, ph / 2, pw - MARGIN - 5, ph / 2);
  // 표제란: 오른쪽 아래, 5줄 × 8mm. 칸: 이름 20 | 값 50 | 이름 20 | 값 50
  const x0 = pw - MARGIN - TB_W, y0 = MARGIN, x1 = pw - MARGIN, y1 = MARGIN + TB_H;
  const rh = TB_H / 5;
  const cols = [x0, x0 + 20, x0 + 70, x0 + 90, x1];
  line(x0, y0, x0, y1);
  line(x0, y1, x1, y1);
  for (let r = 1; r < 5; r++) line(x0, y0 + r * rh, x1, y0 + r * rh);
  line(cols[1], y0, cols[1], y1);
  for (const c of [cols[2], cols[3]]) line(c, y0, c, y1 - rh); // 맨 위 줄(도면명)은 한 칸
  const t = sheet.title;
  const rows: [string, string, string, string][] = [
    ['도면명', t.name, '', ''],
    ['도번', t.number, '척도', scaleText(s)],
    ['재질', t.material, '투상법', '3각법'],
    ['수량', t.qty, '단위', 'mm'],
    ['작성', t.author, '날짜', t.date],
  ];
  rows.forEach(([l1, v1, l2, v2], i) => {
    const yc = y1 - rh * (i + 0.5);
    text((cols[0] + cols[1]) / 2, yc, l1, 2.5);
    if (i === 0) text((cols[1] + cols[4]) / 2, yc, v1, 4);
    else {
      text((cols[1] + cols[2]) / 2, yc, v1, 3);
      text((cols[2] + cols[3]) / 2, yc, l2, 2.5);
      text((cols[3] + cols[4]) / 2, yc, v2, 3);
    }
  });
  return out;
}
