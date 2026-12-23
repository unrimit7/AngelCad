// 조립 확인용 간단한 수레(본체 1, 샤프트 2, 바퀴 4)를 따로 떨어뜨려 놓은 AngelCAD(.mycad) 파일로 만드는 스크립트
// 실행: node scripts/make-assembly.mjs  → samples/assembly-cart.mycad
import { writeFileSync } from 'node:fs';

const P = (x, y) => ({ x, y });
const Z = 15;               // 샤프트 중심 높이 (바퀴 반지름과 같아 바퀴가 바닥에 닿음)
const SHAFT_R = 5;          // 샤프트 Ø10
const HOLE_R = 5.2;         // 구멍 Ø10.4 (지름 틈 0.4)
const CY = 25;              // 본체 폭의 가운데
const es = [];
const add = (id, layer, e) => es.push({ id, layer, ...e });

/** 세로(y) 축 회전체: 축 x=cx, 반지름 r0~r1, y0~y1. 왼쪽 절반은 2D 에서 온전히 보이도록 그린 선 */
function turned(id, layer, cx, r0, r1, y0, y1, extra = {}) {
  add(id, layer, {
    type: 'rect', a: P(cx + r0, y0), b: P(cx + r1, y1),
    elevation: Z, revolve: 360, axis: { a: P(cx, y0), b: P(cx, y1) }, ...extra,
  });
  add(`${id}-half`, layer, { type: 'rect', a: P(cx - r1, y0), b: P(cx - r0, y1), ...(extra.linetype ? { linetype: extra.linetype } : {}) });
}
/** 맞춤점: 조립할 때 서로 포개는 작은 원 */
const mark = (id, layer, x, y) => add(id, layer, { type: 'circle', c: P(x, y), r: 1.5 });
const label = (id, x, y, text) => add(id, '설명', { type: 'text', p: P(x, y), text, size: 4, align: 'center' });

// 본체 100×50×22. 구멍은 본체만 깎는다 (끼운 샤프트는 안 깎임)
add('body', '본체', { type: 'rect', a: P(0, 0), b: P(100, 50), elevation: 8, height: 22 });
[20, 80].forEach((x, i) => {
  turned(`hole${i + 1}`, '본체', x, 0, HOLE_R, -1, 51, { solidOp: 'cut', cutTargets: ['body'], linetype: 'hidden' });
  mark(`hole${i + 1}-mark`, '본체', x, CY);
});
label('t-body', 50, 23, '본체 (고정)');

// 샤프트 Ø10×76: 본체 오른쪽에
[[130, '@-110,0'], [180, '@-100,0']].forEach(([x, move], i) => {
  const id = `shaft${i + 1}`;
  turned(id, '샤프트', x, 0, SHAFT_R, CY - 38, CY + 38);
  mark(`${id}-mark`, '샤프트', x, CY);
  mark(`${id}-seat1`, '샤프트', x, -6);
  mark(`${id}-seat2`, '샤프트', x, 56);
  label(`t-${id}`, x, -24, `샤프트${i + 1}  ${move}`);
});

// 바퀴 Ø30×10, 구멍 Ø10.4: 본체 앞뒤에. 끼우면 본체와 1mm 틈
[[20, -60], [80, -60], [20, 110], [80, 110]].forEach(([x, y], i) => {
  const id = `wheel${i + 1}`;
  turned(id, '바퀴', x, HOLE_R, 15, y - 5, y + 5);
  mark(`${id}-mark`, '바퀴', x, y);
  label(`t-${id}`, x, y < 0 ? y - 14 : y + 10, `바퀴${i + 1}  @0,${y < 0 ? 54 : -54}`);
});

const layer = (name, color) => ({ name, color, linetype: 'continuous', visible: true });
writeFileSync('samples/assembly-cart.mycad', JSON.stringify({
  format: 'mycad', version: 1, units: 'mm', entities: es,
  dimStyle: { textSize: 3.5, arrowSize: 2.5, precision: 1, tolPrecision: 3 },
  layers: [layer('0', '#ffffff'), layer('본체', '#c0c0c0'), layer('샤프트', '#ffff00'), layer('바퀴', '#00ffff'), layer('설명', '#00ff00')],
  currentLayer: '0', ltScale: 1,
}, null, 1));
