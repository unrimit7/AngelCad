// 사진 속 힌지형 플라스틱 함(아래 함, 윗뚜껑, 고정 바)을 AngelCAD(.mycad) 파일로 만드는 스크립트
// 실행: node scripts/make-enclosure.mjs  → samples/enclosure-box.mycad
import { writeFileSync } from 'node:fs';

const B = Math.tan(Math.PI / 8); // 90° 호의 bulge
let n = 0;
const id = () => `enc${(++n).toString(36)}`;
const P = (x, y) => ({ x, y });

/** 모서리가 둥근 사각형 (반시계) */
function rrect(x0, y0, x1, y1, r, extra = {}) {
  return {
    id: id(), type: 'polyline', closed: true,
    pts: [P(x0 + r, y0), P(x1 - r, y0), P(x1, y0 + r), P(x1, y1 - r), P(x1 - r, y1), P(x0 + r, y1), P(x0, y1 - r), P(x0, y0 + r)],
    bulges: [0, B, 0, B, 0, B, 0, B],
    ...extra,
  };
}
const rect = (x0, y0, x1, y1, extra = {}) => ({ id: id(), type: 'rect', a: P(x0, y0), b: P(x1, y1), ...extra });
const circle = (x, y, r, extra = {}) => ({ id: id(), type: 'circle', c: P(x, y), r, ...extra });
/** X 방향 원통: 축 (x0~x1, y), 높이 z, 반지름 r */
const cylX = (x0, x1, y, z, r, extra = {}) => ({
  id: id(), type: 'rect', a: P(x0, y), b: P(x1, y + r), elevation: z, revolve: 360, axis: { a: P(x0, y), b: P(x1, y) }, ...extra,
});
const text = (x, y, s, layer) => ({ id: id(), type: 'text', p: P(x, y), text: s, size: 8, layer });

// ---- 치수 (추정, mm) ----
const L = 300, W = 200;      // 바깥 가로, 세로
const HB = 130, HL = 30;     // 아래 함 높이, 뚜껑 높이
const T = 3, R = 10;         // 벽 두께, 바깥 모서리 반지름
const LATCH_X = [50, 210], LATCH_W = 40;

const es = [];
// ===== 아래 함 =====
const box = { layer: '아래 함' };
es.push(rrect(0, 0, L, W, R, { ...box, height: HB, edgeBottom: 3 }));
// 윗부분 테두리 띠 (뚜껑이 얹히는 턱)
es.push(rrect(-2, -2, L + 2, W + 2, R + 2, { ...box, height: 15, elevation: HB - 20 }));
// 속 비우기: 네 구석에 나사 기둥(반지름 9)을 남기도록 구석을 오목하게
const pr = 9, i0 = T, i1x = L - T, i1y = W - T;
es.push({
  id: id(), type: 'polyline', closed: true, ...box, solidOp: 'cut', elevation: T, height: HB,
  pts: [P(i0 + pr, i0), P(i1x - pr, i0), P(i1x, i0 + pr), P(i1x, i1y - pr), P(i1x - pr, i1y), P(i0 + pr, i1y), P(i0, i1y - pr), P(i0, i0 + pr)],
  bulges: [0, -B, 0, -B, 0, -B, 0, -B],
});
// 구석 나사 구멍 (M3, 깊이 25)
for (const [x, y] of [[i0 + 4, i0 + 4], [i1x - 4, i0 + 4], [i1x - 4, i1y - 4], [i0 + 4, i1y - 4]]) {
  es.push(circle(x, y, 1.8, { ...box, solidOp: 'cut', elevation: HB - 25, height: 30 }));
}
// 뒤쪽 힌지 마디 2개
for (const x of [40, 220]) {
  es.push(rect(x, W - 2, x + 40, W + 5, { ...box, elevation: HB - 10, height: 10 }));
  es.push(cylX(x, x + 40, W + 5, HB - 5, 5, box));
  es.push(cylX(x - 5, x + 45, W + 5, HB - 5, 2, { ...box, solidOp: 'cut' }));
}
// 앞쪽 고정 바 축 받침 2개
for (const x of LATCH_X) {
  es.push(rect(x, -5, x + LATCH_W, 2, { ...box, elevation: 90, height: 10 }));
  es.push(cylX(x, x + LATCH_W, -5, 95, 5, box));
  es.push(cylX(x - 5, x + LATCH_W + 5, -5, 95, 2, { ...box, solidOp: 'cut' }));
}
// 왼쪽 옆면 케이블 글랜드 (PG16 정도)
es.push(cylX(-5, 5, W / 2, 65, 10, { ...box, solidOp: 'cut' }));
es.push(cylX(-22, 0, W / 2, 65, 13, box));
es.push(cylX(-30, 5, W / 2, 65, 6, { ...box, solidOp: 'cut' }));

// ===== 윗뚜껑 (힌지를 펴서 함 뒤쪽에 안쪽이 위로 보이게 놓음) =====
const lid = { layer: '윗뚜껑' };
const ly0 = W + 20, ly1 = ly0 + W;
es.push(rrect(0, ly0, L, ly1, R, { ...lid, height: HL, edgeBottom: 4 }));
es.push(rrect(T, ly0 + T, L - T, ly1 - T, R - T, { ...lid, solidOp: 'cut', elevation: T, height: HL + 10 }));
// 토글 스위치 구멍 Ø12.2: BZ1~16 두 줄(엇갈림) + 전원 1개
for (let i = 0; i < 8; i++) {
  es.push(circle(45 + 27 * i, ly1 - 60, 6.1, { ...lid, solidOp: 'cut', elevation: -1, height: 10 }));
  es.push(circle(58.5 + 27 * i, ly1 - 28, 6.1, { ...lid, solidOp: 'cut', elevation: -1, height: 10 }));
}
es.push(circle(280, ly1 - 44, 6.1, { ...lid, solidOp: 'cut', elevation: -1, height: 10 }));
// 힌지 마디 (함의 마디 사이에 끼움)
for (const x of [85, 175]) {
  es.push(rect(x, ly0 - 7, x + 40, ly0 + 2, { ...lid, elevation: HL - 10, height: 10 }));
  es.push(cylX(x, x + 40, ly0 - 7, HL - 5, 5, lid));
  es.push(cylX(x - 5, x + 45, ly0 - 7, HL - 5, 2, { ...lid, solidOp: 'cut' }));
}
// 고정 바가 걸리는 턱 (앞쪽 = 펼친 상태에서 먼 쪽)
for (const x of LATCH_X) es.push(rect(x, ly1 - 2, x + LATCH_W, ly1 + 4, { ...lid, elevation: HL - 12, height: 8 }));

// ===== 고정 바 2개 (눕혀서 함 앞쪽에 놓음) =====
const bar = { layer: '고정 바' };
for (const x of LATCH_X) {
  const x1 = x + LATCH_W, y0 = -100, y1 = -40;
  es.push(rrect(x, y0, x1, y1, 3, { ...bar, height: 4, edgeTop: 1 }));
  es.push(cylX(x, x1, y0, 6, 6, bar));                              // 축 마디
  es.push(cylX(x - 1, x1 + 1, y0, 6, 2.2, { ...bar, solidOp: 'cut' })); // 축 구멍
  es.push(rect(x, y1 - 6, x1, y1, { ...bar, height: 9, edgeTop: 1 }));  // 걸쇠 갈고리
  for (const y of [-72, -66, -60]) es.push(rect(x + 6, y, x1 - 6, y + 2, { ...bar, elevation: 4, height: 1.5 })); // 손잡이 홈줄
}

// 부품 이름
es.push(text(100, 80, '아래 함 300x200x130', '부품명'));
es.push(text(100, ly0 + 100, '윗뚜껑 300x200x30', '부품명'));
es.push(text(90, -125, '고정 바 40x60 (2개)', '부품명'));

const doc = {
  format: 'mycad', version: 1, units: 'mm', entities: es,
  dimStyle: { textSize: 5, arrowSize: 3, precision: 1, tolPrecision: 3 },
  layers: [
    { name: '0', color: '#ffffff', linetype: 'continuous', visible: true },
    { name: '아래 함', color: '#c0c0c0', linetype: 'continuous', visible: true },
    { name: '윗뚜껑', color: '#00ffff', linetype: 'continuous', visible: true },
    { name: '고정 바', color: '#ffff00', linetype: 'continuous', visible: true },
    { name: '부품명', color: '#00ff00', linetype: 'continuous', visible: true },
  ],
  currentLayer: '0', ltScale: 1,
};
writeFileSync(new URL('../samples/enclosure-box.mycad', import.meta.url), JSON.stringify(doc, null, 1));
console.log('entities', es.length);
