---
name: angelcad-file
description: AngelCAD(웹 CAD) 도면 파일(.mycad, JSON)을 모양 설명만 보고 직접 만들어 주는 지침. "AngelCAD 형식으로", ".mycad 파일로", "AngelCAD 에서 열 수 있게" 같은 요청으로 2D 도면, 3D 솔리드(돌출, 구멍, 회전체, 구, 기울기, 모서리 둥글리기), 치수·공차·기호, 여러 부품을 담은 파일을 만들 때 쓴다.
---

# AngelCAD 도면 파일(.mycad) 만들기 지침

이 문서 하나만 보고 AngelCAD 에서 바로 열리는 `.mycad` 파일을 만들 수 있게 정리했다.
AngelCAD 는 브라우저에서 도는 2D/3D CAD 이고, `.mycad` 는 UTF-8 JSON 텍스트 파일이다.
사용자는 만든 파일을 AngelCAD 의 '열기' 단추로 열거나 창에 끌어다 놓는다.

## 0. 작업 순서

1. 설명에서 부품, 크기(mm), 구멍, 모서리 처리, 조립 관계를 뽑는다. 빠진 치수는 상식적인 값으로 정하고, 정한 값을 답에 적는다.
2. 부품마다 레이어를 하나씩 만든다.
3. 부품을 도면 평면(XY) 위에 서로 떨어뜨려 놓는다 (6장 참고).
4. 각 부품을 '합치기 솔리드 + 빼기 솔리드' 로 쪼갠다.
5. 필요하면 치수, 글자를 더한다.
6. 9장 확인 목록으로 검사한 뒤 `이름.mycad` 로 저장한다. 파일 내용은 JSON 만 (주석, 끝 쉼표 금지).

## 1. 파일 구조

```json
{
  "format": "mycad",
  "version": 1,
  "units": "mm",
  "entities": [],
  "dimStyle": { "textSize": 5, "arrowSize": 3, "precision": 1, "tolPrecision": 3 },
  "layers": [ { "name": "0", "color": "#ffffff", "linetype": "continuous", "visible": true } ],
  "currentLayer": "0",
  "ltScale": 1
}
```

| 필드 | 필수 | 뜻 |
|---|---|---|
| `format` | 예 | 항상 `"mycad"`. 다르면 열리지 않는다 |
| `version` | 예 | 항상 `1` |
| `units` | 예 | 항상 `"mm"`. 다른 단위는 없다. 인치 설명은 mm 로 바꿔서 넣는다 |
| `entities` | 예 | 도형 배열 (2장) |
| `dimStyle` | 권장 | 치수 모양. `textSize` 글자 높이(mm), `arrowSize` 화살표(mm), `precision` 치수 소수 자리, `tolPrecision` 공차 소수 자리. 선택 `tol` 은 모든 치수의 기본 공차 (5장) |
| `layers` | 권장 | 레이어 배열. 이름 `"0"` 레이어는 반드시 있어야 한다 (없으면 앱이 앞에 넣음) |
| `currentLayer` | 권장 | 새로 그릴 도형이 들어갈 레이어 이름. `layers` 에 있는 이름 |
| `ltScale` | 권장 | 점선 대시 길이 배율. 보통 `1` |

다음 필드는 앱이 버튼으로 만드는 것이라 **직접 넣지 않는다**: `viewOrigin`, `section`, `sheet`, `textStyles`. 도형의 `view`, `sheet`, `dash` 도 넣지 않는다.

## 2. 좌표와 단위

- 길이는 모두 mm. 숫자는 JSON 숫자 (문자열 `"10"` 아님).
- 도면 평면은 XY. **y 는 위쪽이 +** (CAD 관례, 화면 좌표와 반대). 원점 위치는 자유지만 부품을 원점 근처에 두면 보기 좋다.
- 3D 의 높이는 z. 도형의 바닥 높이는 `elevation`, 돌출 높이는 `height`.
- **각도 단위가 필드마다 다르다**.
  - 라디안: `arc.a0/a1`, `text.angle`, `rdim.angle`, `insert.angle`
  - 도(°): `revolve`, `tilt`, `tiltDir`

## 3. 도형 (entities)

모든 도형의 공통 필드.

| 필드 | 필수 | 뜻 |
|---|---|---|
| `id` | 예 | 파일 안에서 겹치지 않는 문자열. 예 `"p1"`, `"box-hole3"` |
| `type` | 예 | `line`, `polyline`, `rect`, `circle`, `arc`, `text`, `dim`, `rdim`, `gtol`, `insert` |
| `layer` | 아니오 | 레이어 이름. 없으면 `"0"`. `layers` 에 없는 이름이면 첫 레이어로 취급되니 반드시 선언한다 |
| `color` | 아니오 | `"#rrggbb"`. 없으면 레이어 색 |
| `linetype` | 아니오 | `"continuous"`, `"center"`, `"hidden"` 중 하나. 없으면 레이어 선 종류. 치수·글자·기호는 항상 실선 |

### 3.1 line 선
```json
{ "id": "l1", "type": "line", "a": { "x": 0, "y": 0 }, "b": { "x": 50, "y": 0 } }
```

### 3.2 rect 사각형 (축에 나란한 사각형)
`a`, `b` 는 서로 마주 보는 두 꼭짓점 (어느 쪽이 먼저여도 됨). 너비·높이가 0 이면 안 된다.
```json
{ "id": "r1", "type": "rect", "a": { "x": 0, "y": 0 }, "b": { "x": 100, "y": 60 } }
```
기울어진 사각형은 `polyline` 4점으로 만든다.

### 3.3 circle 원
```json
{ "id": "c1", "type": "circle", "c": { "x": 50, "y": 30 }, "r": 5 }
```

### 3.4 arc 호 (열린 곡선, 3D 안 됨)
중심 `c`, 반지름 `r`, `a0` 에서 `a1` 까지 **반시계 방향**, 라디안. 0 은 +x 방향, π/2 는 +y 방향.
```json
{ "id": "a1", "type": "arc", "c": { "x": 0, "y": 0 }, "r": 10, "a0": 0, "a1": 1.5707963 }
```

### 3.5 polyline 연속선 (둥근 구간 가능)
```json
{ "id": "pl1", "type": "polyline", "closed": true,
  "pts": [ { "x": 0, "y": 0 }, { "x": 40, "y": 0 }, { "x": 40, "y": 20 }, { "x": 0, "y": 20 } ] }
```
- `closed` 필수 (true/false). 3D 로 만들려면 `true`, 점은 3개 이상 (점 2개는 둥근 구간이 있을 때만, 예 반원).
- 처음 점을 끝에 다시 넣지 않는다 (닫힘은 `closed` 가 처리).
- 변이 서로 꼬이면 안 된다 (자기 교차 금지).
- `bulges` (선택): 구간 i (`pts[i]` → `pts[i+1]`, 닫혔으면 마지막은 `pts[n-1]` → `pts[0]`) 의 볼록값 = **tan(중심각/4)**. `0` 은 직선, `+` 는 반시계로 도는 호, `−` 는 시계로 도는 호.
  - 길이: 닫힌 연속선은 `pts.length` 개, 열린 연속선은 `pts.length - 1` 개.
  - 자주 쓰는 값: 90° 호 `0.41421356`, 180° 반원 `1`, 60° `0.26794919`, 45° `0.19891237`, 30° `0.13165250`.
- **둥근 모서리(세로 모서리 필렛) 만드는 법**: 모서리 꼭짓점 하나를 두 점(모서리에서 반지름 r 만큼 떨어진 접점)으로 바꾸고 그 사이 구간에 볼록값을 준다. 점을 **반시계(CCW) 순서**로 넣으면 바깥으로 볼록한 둥근 모서리는 `+0.41421356` 이다 (점을 시계 순서로 넣었다면 `−`).

반지름 5 둥근 모서리 사각형 80×50 (점 반시계 순서).
```json
{ "id": "rr", "type": "polyline", "closed": true,
  "pts": [ {"x":5,"y":0},{"x":75,"y":0},{"x":80,"y":5},{"x":80,"y":45},{"x":75,"y":50},{"x":5,"y":50},{"x":0,"y":45},{"x":0,"y":5} ],
  "bulges": [0,0.41421356,0,0.41421356,0,0.41421356,0,0.41421356] }
```

### 3.6 text 글자
```json
{ "id": "t1", "type": "text", "p": { "x": 0, "y": -15 }, "text": "베이스 판 100x60x10", "size": 5 }
```
- `size` 글자 높이(mm, 대문자/한글 높이).
- 선택: `angle` (라디안), `align` (`"left"` 기본, `"center"`, `"right"`), `valign` (`"base"` 기본 글자 바닥선, `"bottom"`, `"middle"`, `"top"`), `wf` 폭 비율 (기본 1).
- 글자는 3D 에 들어가지 않는다 (도면 위 주석).

### 3.7 dim 선형 치수
`a`, `b` 는 재는 두 점, `pos` 는 치수선이 지나가는 점. 값은 앱이 자동으로 계산해 쓴다 (글자를 따로 넣지 않음).
- `kind: "horizontal"` 은 x 거리, 치수선 높이는 `pos.y`.
- `kind: "vertical"` 은 y 거리, 치수선 위치는 `pos.x`.
- `kind: "aligned"` 는 a-b 직선 거리, 치수선은 a-b 와 나란하게 `pos` 를 지남.
```json
{ "id": "d1", "type": "dim", "kind": "horizontal", "a": {"x":0,"y":0}, "b": {"x":100,"y":0}, "pos": {"x":50,"y":-12} }
```
선택: `textSize` (이 치수만의 글자 크기), `tol` (5장). `assoc` (도형과 연동)은 넣지 않아도 된다.
치수선은 도형에서 `textSize × 2` 이상 떨어뜨린다.

### 3.8 rdim 반지름/지름 치수
```json
{ "id": "d2", "type": "rdim", "kind": "diameter", "c": {"x":50,"y":30}, "r": 5, "angle": 0.785398 }
```
`kind`: `"radius"` (R5) 또는 `"diameter"` (Ø10). `c`, `r` 은 잴 원/호와 같게, `angle` 은 지시선 방향(라디안). 선택 `textSize`, `tol`, `assoc` (원의 id 문자열).

### 3.9 gtol 기호 (기하공차, 데이텀, 거칠기, 지시선 글자, 풍선, 부품표)
공통: `kind`, `p` (놓는 점), `tip` (지시선 끝, 선택), `textSize` (선택).

| kind | p 의 뜻 | 주요 필드 |
|---|---|---|
| `frame` 기하공차 틀 | 틀 왼쪽 가운데 | `sym`, `tol` (문자열 `"0.05"`), `dia` (true 면 Ø), `mod` (`"M"`/`"L"`), `datums` (`["A","B"]`) |
| `datum` 데이텀 기호 | 글자 상자 가운데 | `label` (`"A"`). `tip` 은 면 위 점 (검은 삼각형) |
| `rough` 표면 거칠기 | V 꼭짓점 (면에 닿는 곳) | `rough` (`"any"` √, `"remove"` 제거 가공, `"keep"` 제거 금지), `text` (`"Ra 1.6"`) |
| `note` 지시선 글자 | 꺾는 점 | `text` (`"C1"`, `"4-M6 깊이 10"`), `tip` 화살표 끝 |
| `balloon` 품번 풍선 | 원 가운데 | `label` (`"1"`), `tip` 부품 안쪽 점 |
| `bom` 부품표 | 표 오른쪽 아래 모서리 | `rows`: `[["1","베이스","AL6061","1",""], ...]` (품번, 품명, 재질, 수량, 비고) |

`sym` 값: `straightness`, `flatness`, `circularity`, `cylindricity`, `profileLine`, `profileSurface`, `parallelism`, `perpendicularity`, `angularity`, `position`, `concentricity`, `symmetry`, `runout`, `totalRunout`.

```json
{ "id": "g1", "type": "gtol", "kind": "frame", "p": {"x":120,"y":40}, "tip": {"x":100,"y":40}, "sym": "flatness", "tol": "0.05" }
```

### 3.10 insert 블록 삽입
블록 도형 `ents` (기준점 0,0 인 블록 좌표)를 `p` 에 놓는다. `angle` 회전(라디안), `flip` 좌우 대칭, `scale` 배율(없으면 1). 같은 `name` 의 삽입은 `ents` 가 똑같아야 한다. `ents` 안 도형의 `id` 도 겹치지 않게. 블록은 3D 에 들어가지 않으므로 반복되는 2D 기호(볼트 머리 표시 등)에만 쓴다.
```json
{ "id": "i1", "type": "insert", "name": "볼트표시", "p": {"x":10,"y":10},
  "ents": [ {"id":"b1","type":"circle","c":{"x":0,"y":0},"r":3}, {"id":"b2","type":"line","a":{"x":-4,"y":0},"b":{"x":4,"y":0}} ] }
```

## 4. 3D 솔리드 속성

3D 가 되는 도형은 **닫힌 도형만**: `rect`, `circle`, `closed: true` 인 `polyline`. 아래 속성 중 하나가 있어야 3D 가 된다: `height > 0`, `revolve > 0`, (원) `sphere: true`, `loft`(단면 id 목록).
`line`, `arc`, 열린 연속선, `text`, 치수, 기호, 블록은 3D 에 안 들어간다.

| 필드 | 단위 | 뜻 |
|---|---|---|
| `height` | mm | 위(+z)로 돌출하는 높이 |
| `elevation` | mm | 바닥 z (없으면 0). 음수 가능 |
| `solidOp` | | `"cut"` 이면 빼기 (구멍, 홈, 속 파기). 없으면 합치기 |
| `edgeTop` / `edgeBottom` | mm | 돌출의 윗면/아랫면 둘레 모서리 처리 크기 (둥글게면 반지름, 모따기면 길이) |
| `edgeKind` | | `"chamfer"` 면 모따기. 없으면 둥글게 |
| `revolve` | ° | 돌출 대신 회전체. 360 이하 |
| `axis` | | 회전 축 `{ "a": Pt, "b": Pt }` (도면 위 두 점). 없으면 도형의 가장 왼쪽 x 를 지나는 세로선 |
| `revolveDown` | | `true` 면 360° 미만 회전이 아래쪽으로 돈다 (기본은 위로) |
| `sphere` | | 원만. `true` 면 구(공). 공 아래쪽이 `elevation` 에 닿음 |
| `ballHeight` | mm | 구의 z 방향 지름. 없으면 지름과 같음 (작으면 눌린 공) |
| `tilt` | ° | 솔리드를 바닥 가운데를 중심으로 기울임 |
| `tiltDir` | ° | 기울어지는 쪽 (도면 위 방향, 0 은 +x, 90 은 +y). 윗부분이 그쪽으로 눕는다 |
| `cutTargets` | | 빼기 도형만. 깎을 합치기 도형 id 목록. 없으면 겹치는 모든 합치기 도형을 깎음 |
| `shell` | mm | 합치기 도형만. 이 두께만 남기고 속을 비움 (쉘) |
| `shellOpen` | | `"top"` / `"bottom"` 이면 그 면을 뚫음 (컵, 그릇, 상자). 없으면 속만 빈 닫힌 솔리드 |
| `loft` | | 이 도형(맨 아래 단면)에서 이어 갈 다른 닫힌 도형 id 목록. 각 단면 높이는 그 도형의 `elevation` |

### 4.1 합치기와 빼기 규칙 (가장 중요)
앱은 파일 전체에서 **보이는(레이어 `visible: true`) 합치기 솔리드를 모두 합치고**, **빼기 솔리드도 모두 합친 뒤 한 번에 뺀다**. 순서와 레이어는 상관없다.
- `cutTargets` 가 없는 빼기 도형은 **모든 부품**에서 빠진다. 다른 부품과 겹치는 자리에 빼기를 두면 그 부품도 깎인다.
- `cutTargets` 가 있으면 그 합치기 도형들에서만 빠진다. 관(바깥 원) 안에 공을 넣으려면 안쪽 빼기 원에 `"cutTargets": ["관 바깥 원 id"]` 를 주면 공은 안 깎인다. 대상 id 가 파일에 없으면 아무것도 안 깎는다.
- 대상 없는 빼기로 빼낸 자리에는 다시 채울 수 없다. 구멍 안에 핀이 필요하면 빼기에 `cutTargets` 를 주거나 핀을 다른 부품으로 떼어 놓는다.
- 서로 닿거나 겹치는 합치기 솔리드는 한 덩어리가 된다. 따로 떨어진 부품으로 두려면 사이를 띄운다.

### 4.2 관통 구멍
구멍(빼기)은 솔리드보다 위아래로 조금씩 길게 한다. 면이 딱 겹치면 얇은 막이 남을 수 있다.
판 두께 10, 바닥 0 이면 구멍은 `"elevation": -1, "height": 12`.
막힌 구멍(깊이 6, 윗면에서)은 `"elevation": 4, "height": 7` (윗면 10 위로 1 나감).

### 4.3 속이 빈 상자 (껍데기)
바깥 합치기 + 안쪽 빼기. 바닥 두께 t 이면 안쪽 빼기의 `elevation` 은 t, `height` 는 바깥 높이보다 1 이상 크게 해서 윗면이 열리게.

### 4.4 회전체
- 단면(닫힌 도형)을 도면 평면 위 `axis` 를 축으로 돌린다. 축은 **바닥 높이 `elevation` 에 누운 채로** 있다 (축이 z 로 서 있지 않음).
- 단면은 축의 한쪽에만 있어야 한다 (축을 넘으면 안 됨). 축 위에 닿는 것은 된다.
- 360° 회전체는 축 아래로도 형상이 생긴다. 반지름 R 회전체를 바닥(z=0)에 올리려면 `elevation` 을 R 로.
- 360° 미만은 도면 평면에서 위(+z)로 돈다 (`revolveDown: true` 면 아래로).
- 예: 축 지름 20, 길이 80 을 x 방향으로 눕히기 → `rect` a(0,0) b(80,10), `revolve: 360`, `axis: {a:(0,0), b:(80,0)}`, `elevation: 10`.
- 세로로 선 원기둥은 회전체 대신 `circle` + `height` 가 간단하다.

### 4.5 모서리 둥글리기·모따기
- `edgeTop`, `edgeBottom` 은 **돌출(height)에만** 쓴다 (회전체, 구에는 안 됨).
- 값은 도형의 가장 좁은 폭의 절반보다, 그리고 `height` 의 절반보다 작게 (둘 다 쓰면 합이 height 보다 작게). 너무 크면 앱이 모서리 처리를 빼고 경고한다.
- 빼기 도형에 쓰면 바깥으로 넓어져 구멍 입구 모따기(카운터싱크)가 된다. 이때는 빼기의 윗면을 판 윗면과 **같은 높이**로 맞춘다 (판 두께 6 이면 `"elevation": -1, "height": 7, "edgeTop": 1.5, "edgeKind": "chamfer"`). 위로 넘치게 하면 모따기가 판 위 허공에 생긴다.
- 세로 모서리(위에서 보이는 꼭짓점)를 둥글게 하려면 3.5 의 bulges 로 윤곽 자체를 둥글게 만든다.

### 4.6 쉘 (속 비우기)
- 합치기 도형에 `shell`(두께)을 주면 바깥 모양은 그대로 두고 속을 비운다. 돌출, 구, 로프트, 360° 회전체에 된다.
- `shellOpen: "top"` 이면 윗면이 뚫린 컵·상자, `"bottom"` 이면 아랫면이 뚫림. 둥근 모서리(edgeTop/edgeBottom)는 안쪽도 (반지름 − 두께)로 둥글어진다.
- 두께가 도형 폭이나 높이의 절반 이상이면 앱이 속을 비우지 않고 경고한다.
- 예: 40×20×10 윗면 열린 상자, 두께 2 → `rect` a(0,0) b(40,20), `"height": 10, "shell": 2, "shellOpen": "top"`.

### 4.7 로프트 (높이가 다른 단면 잇기)
- 맨 아래 단면 도형에 `loft: [다음 단면 id, ...]` 를 준다. 단면들은 `elevation` 순으로 이어지고, 높이가 모두 달라야 한다. 단면 도형에는 `height`/`revolve`/`sphere` 를 주지 않는다 (2D 그대로).
- 사각형 → 원, 작은 사각형 → 큰 사각형 → 작은 사각형(높이 방향 마름모) 같은 모양을 만든다. 단면의 점 수가 달라도 앱이 같게 나눠 잇는다.
- 지름 0.001 미만의 아주 작은 원은 점으로 보고 뾰족한 끝(뿔 꼭짓점)이 된다. 맨 아래나 맨 위 단면에만 쓸 수 있다.
- 예: 바닥 Ø0 → 높이 15 에서 40×40 → 높이 40 에서 점인 마름모 → 맨 아래 `rect` a(-5,-5) b(5,5) `"loft": ["m","t"]`, `{"id":"m","type":"rect","a":{"x":-20,"y":-20},"b":{"x":20,"y":20},"elevation":15}`, `{"id":"t","type":"circle","c":{"x":0,"y":0},"r":0.0001,"elevation":40}`.

### 4.8 원 분할
원은 둘레 약 0.5mm 마다 한 조각으로 그린다. 지름 1mm 아래 구멍은 피한다.

## 5. 공차 (dim, rdim 의 `tol`)

```json
"tol": { "mode": "dev", "upper": 0.021, "lower": 0, "fit": "H7" }
```
| mode | 표시 |
|---|---|
| `none` | 공차 없음 (기본 공차가 있어도 이 치수는 없음) |
| `sym` | `20±0.1` (`upper` 만 씀) |
| `dev` | 값 뒤에 위/아래 편차 두 줄 (`upper`, `lower` 는 부호 있는 편차) |
| `limits` | 최대/최소 치수 두 줄 |
| `basic` | 이론적 정확 치수 (상자) |

`fit` 은 끼워맞춤 기호 (`"H7"`, `"g6"`). 구멍 A~H/JS/K/M/N/P~U, 축 a~h/js/j5~7/k/m/n/p~u, 0~500mm 는 앱이 ISO 286 표로 편차를 자동 계산해 `upper/lower` 보다 우선한다. 그 밖은 `upper/lower` 를 직접 넣는다.

## 6. 레이어, 색, 선 종류, 부품 나누기

레이어 형식.
```json
{ "name": "베이스", "color": "#c0c0c0", "linetype": "continuous", "visible": true }
```
- `color` 는 소문자 `#rrggbb`. 흰색 `#ffffff` 은 화면에서 기본색, 종이 출력에서 검정. 추천 색: `#ff0000` 빨강, `#ffff00` 노랑, `#00ff00` 초록, `#00ffff` 하늘, `#0000ff` 파랑, `#ff00ff` 자홍, `#808080` 회색, `#c0c0c0` 밝은 회색.
- `linetype`: `continuous` 실선, `center` 중심선, `hidden` 숨은선. 이 셋 말고는 없다.
- `visible: false` 레이어는 화면, 3D, 내보내기에서 빠진다.

**여러 부품을 한 파일에 넣을 때** (예: 함과 뚜껑, 브래킷 2개).
1. 부품마다 레이어를 만들고, 부품의 모든 도형(합치기, 빼기)을 그 레이어에 넣는다. 사용자가 레이어를 끄고 켜서 부품별로 보거나 STL 로 내보낼 수 있다.
2. 부품을 XY 평면에 **나란히 떨어뜨려 놓는다** (3D 프린트 판 위처럼). 부품 사이 간격은 20mm 이상. 어느 부품의 빼기 도형도 다른 부품의 범위(위에서 본 사각 범위)와 겹치지 않게 한다 (4.1).
3. 모든 부품은 바닥을 z=0 근처에 둔다. 조립 상태로 위에 쌓지 않는다 (닿으면 한 덩어리가 되고, 빼기가 서로 깎는다). 뚜껑은 프린트하기 좋게 뒤집어 놓아도 된다. 조립 관계는 글자로 적는다.
4. 같은 부품을 2개 만들 때는 도형을 복사해 좌표만 옮기고 id 를 새로 짓는다.
5. 부품 이름 글자는 별도 레이어(예 `부품명`)에 두고, 부품 아래(앞쪽, y 가 작은 쪽)에 놓는다.

## 7. 최소 예제: 구멍 4개 있는 둥근 모서리 판

판 80×50×8, 세로 모서리 R5, 윗면 모서리 R1, Ø6 관통 구멍 4개 (모서리에서 8mm).

```json
{
  "format": "mycad", "version": 1, "units": "mm",
  "entities": [
    { "id": "plate", "type": "polyline", "closed": true, "layer": "판",
      "pts": [ {"x":5,"y":0},{"x":75,"y":0},{"x":80,"y":5},{"x":80,"y":45},{"x":75,"y":50},{"x":5,"y":50},{"x":0,"y":45},{"x":0,"y":5} ],
      "bulges": [0,0.41421356,0,0.41421356,0,0.41421356,0,0.41421356],
      "height": 8, "edgeTop": 1 },
    { "id": "h1", "type": "circle", "c": {"x":8,"y":8},  "r": 3, "layer": "판", "solidOp": "cut", "elevation": -1, "height": 10 },
    { "id": "h2", "type": "circle", "c": {"x":72,"y":8}, "r": 3, "layer": "판", "solidOp": "cut", "elevation": -1, "height": 10 },
    { "id": "h3", "type": "circle", "c": {"x":72,"y":42},"r": 3, "layer": "판", "solidOp": "cut", "elevation": -1, "height": 10 },
    { "id": "h4", "type": "circle", "c": {"x":8,"y":42}, "r": 3, "layer": "판", "solidOp": "cut", "elevation": -1, "height": 10 },
    { "id": "dw", "type": "dim", "kind": "horizontal", "a": {"x":0,"y":0}, "b": {"x":80,"y":0}, "pos": {"x":40,"y":-12}, "layer": "치수" },
    { "id": "dh", "type": "dim", "kind": "vertical", "a": {"x":80,"y":0}, "b": {"x":80,"y":50}, "pos": {"x":92,"y":25}, "layer": "치수" },
    { "id": "dd", "type": "rdim", "kind": "diameter", "c": {"x":72,"y":42}, "r": 3, "angle": 0.785398, "layer": "치수" }
  ],
  "dimStyle": { "textSize": 3.5, "arrowSize": 2.5, "precision": 1, "tolPrecision": 3 },
  "layers": [
    { "name": "0", "color": "#ffffff", "linetype": "continuous", "visible": true },
    { "name": "판", "color": "#c0c0c0", "linetype": "continuous", "visible": true },
    { "name": "치수", "color": "#00ffff", "linetype": "continuous", "visible": true }
  ],
  "currentLayer": "판",
  "ltScale": 1
}
```

## 8. 여러 부품 예제: 작은 상자와 뚜껑

상자 바깥 80×50×30 (벽 2, 바닥 2, 아래 모서리 R2), 뚜껑 80×50×3 판 + 안쪽으로 들어가는 턱(높이 4, 두께 2, 틈 0.2) + Ø6 구멍. 뚜껑은 턱이 위로 오게 뒤집어 y=70 위에 놓았다. 상자의 속 빼기(y 2~48)는 뚜껑 범위(y 70~120)와 겹치지 않고, 뚜껑 턱 빼기도 상자와 겹치지 않는다.

```json
{
  "format": "mycad", "version": 1, "units": "mm",
  "entities": [
    { "id": "box-out", "type": "rect", "a": {"x":0,"y":0}, "b": {"x":80,"y":50}, "layer": "상자", "height": 30, "edgeBottom": 2 },
    { "id": "box-in",  "type": "rect", "a": {"x":2,"y":2}, "b": {"x":78,"y":48}, "layer": "상자", "solidOp": "cut", "elevation": 2, "height": 30 },

    { "id": "lid-plate", "type": "rect", "a": {"x":0,"y":70}, "b": {"x":80,"y":120}, "layer": "뚜껑", "height": 3, "edgeBottom": 1 },
    { "id": "lid-lip",   "type": "rect", "a": {"x":2.2,"y":72.2}, "b": {"x":77.8,"y":117.8}, "layer": "뚜껑", "elevation": 3, "height": 4 },
    { "id": "lid-lip-in","type": "rect", "a": {"x":4.2,"y":74.2}, "b": {"x":75.8,"y":115.8}, "layer": "뚜껑", "solidOp": "cut", "elevation": 3, "height": 5 },
    { "id": "lid-hole",  "type": "circle", "c": {"x":40,"y":95}, "r": 3, "layer": "뚜껑", "solidOp": "cut", "elevation": -1, "height": 10 },

    { "id": "t-box", "type": "text", "p": {"x":40,"y":-10}, "text": "상자 80x50x30", "size": 4, "align": "center", "layer": "부품명" },
    { "id": "t-lid", "type": "text", "p": {"x":40,"y":126}, "text": "뚜껑 (턱이 위로, 뒤집어 조립)", "size": 4, "align": "center", "layer": "부품명" }
  ],
  "dimStyle": { "textSize": 3.5, "arrowSize": 2.5, "precision": 1, "tolPrecision": 3 },
  "layers": [
    { "name": "0", "color": "#ffffff", "linetype": "continuous", "visible": true },
    { "name": "상자", "color": "#c0c0c0", "linetype": "continuous", "visible": true },
    { "name": "뚜껑", "color": "#00ffff", "linetype": "continuous", "visible": true },
    { "name": "부품명", "color": "#00ff00", "linetype": "continuous", "visible": true }
  ],
  "currentLayer": "상자",
  "ltScale": 1
}
```
결과는 떨어진 솔리드 2덩어리 (상자, 뚜껑).

## 9. 확인 목록 (저장 전에 하나씩)

- [ ] 최상위 `format: "mycad"`, `version: 1`, `units: "mm"`, `entities` 배열이 있다.
- [ ] `layers` 에 `"0"` 이 있고, 모든 도형의 `layer` 가 `layers` 에 선언돼 있다. `currentLayer` 도 선언된 이름이다.
- [ ] 모든 `id` 가 파일 전체(블록 `ents` 포함)에서 겹치지 않는다.
- [ ] 숫자는 숫자형, 색은 `#rrggbb`, `linetype` 은 세 값 중 하나다.
- [ ] 각도 단위를 맞게 썼다 (호·글자·치수·블록은 라디안, revolve/tilt/tiltDir 은 도).
- [ ] 3D 도형은 닫힌 도형이고, `height > 0` 또는 `revolve > 0` 또는 `sphere` 다. rect 는 면적이 0 이 아니다.
- [ ] polyline: 끝점을 반복하지 않았고, 자기 교차가 없고, `bulges` 길이가 맞다 (닫힘 n, 열림 n−1).
- [ ] 관통 구멍·속 파기 빼기는 솔리드 위아래로 1mm 이상 넘친다 (카운터싱크 구멍의 윗면만 예외, 4.5).
- [ ] 빼기 도형이 다른 부품과 겹치지 않는다. 따로여야 할 부품끼리 닿지 않는다 (간격 20mm 이상).
- [ ] 회전체 단면이 축 한쪽에만 있고, 360° 회전체는 `elevation` 으로 바닥 위에 올렸다.
- [ ] `edgeTop`/`edgeBottom` 이 좁은 폭 절반, 높이 절반보다 작다.
- [ ] 치수 `pos` 가 도형과 겹치지 않게 떨어져 있다.
- [ ] `viewOrigin`, `section`, `sheet`, `view`, `dash` 를 넣지 않았다.
- [ ] JSON 이 문법상 맞다 (주석, 끝 쉼표 없음). UTF-8 로 저장했다.

코드를 돌릴 수 있으면 아래 스크립트로 검사한다 (`node check-mycad.mjs 파일.mycad`). 오류가 없으면 `OK` 를 찍는다.

```js
// .mycad 파일 구조를 검사하는 스크립트
import { readFileSync } from 'node:fs';
const d = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const err = [];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const pt = (p) => p && num(p.x) && num(p.y);
if (d.format !== 'mycad' || d.version !== 1 || d.units !== 'mm' || !Array.isArray(d.entities)) err.push('최상위 형식');
const layers = new Set((d.layers ?? []).map((l) => l.name));
if (!layers.has('0')) err.push('레이어 0 없음');
for (const l of d.layers ?? []) {
  if (!/^#[0-9a-f]{6}$/.test(l.color)) err.push(`레이어 ${l.name} 색`);
  if (!['continuous', 'center', 'hidden'].includes(l.linetype)) err.push(`레이어 ${l.name} 선 종류`);
}
const ids = new Set();
const check = (e, where) => {
  const at = `${where}${e.id ?? '?'}(${e.type})`;
  if (typeof e.id !== 'string' || ids.has(e.id)) err.push(`${at}: id 없음/중복`);
  ids.add(e.id);
  if (e.layer !== undefined && !layers.has(e.layer)) err.push(`${at}: 없는 레이어 ${e.layer}`);
  if (e.color !== undefined && !/^#[0-9a-f]{6}$/.test(e.color)) err.push(`${at}: 색`);
  const ok = {
    line: () => pt(e.a) && pt(e.b),
    rect: () => pt(e.a) && pt(e.b) && e.a.x !== e.b.x && e.a.y !== e.b.y,
    circle: () => pt(e.c) && num(e.r) && e.r > 0,
    arc: () => pt(e.c) && num(e.r) && e.r > 0 && num(e.a0) && num(e.a1),
    polyline: () => Array.isArray(e.pts) && e.pts.every(pt) && typeof e.closed === 'boolean'
      && (!e.bulges || e.bulges.length === (e.closed ? e.pts.length : e.pts.length - 1)),
    text: () => pt(e.p) && typeof e.text === 'string' && num(e.size) && e.size > 0,
    dim: () => ['horizontal', 'vertical', 'aligned'].includes(e.kind) && pt(e.a) && pt(e.b) && pt(e.pos),
    rdim: () => ['radius', 'diameter'].includes(e.kind) && pt(e.c) && num(e.r) && num(e.angle),
    gtol: () => ['frame', 'datum', 'rough', 'note', 'balloon', 'bom'].includes(e.kind) && pt(e.p),
    insert: () => typeof e.name === 'string' && pt(e.p) && Array.isArray(e.ents),
  }[e.type];
  if (!ok) err.push(`${at}: 모르는 type`); else if (!ok()) err.push(`${at}: 필드 오류`);
  const solid = (e.height ?? 0) > 0 || (e.revolve ?? 0) > 0 || e.sphere;
  if (solid && !(e.type === 'rect' || e.type === 'circle' || (e.type === 'polyline' && e.closed))) err.push(`${at}: 닫힌 도형만 3D`);
  if (e.revolve > 360) err.push(`${at}: revolve 360 초과`);
  if (e.type === 'insert') e.ents?.forEach((x) => check(x, `${e.id}/`));
};
d.entities.forEach((e) => check(e, ''));
console.log(err.length ? err.join('\n') : 'OK');
```

## 10. 답할 때

- 파일을 첨부(또는 저장)하고, 정한 치수와 가정(빠진 값을 어떻게 정했는지), 부품별 레이어 이름을 짧게 적는다.
- 사용법 안내: AngelCAD 에서 열기(또는 파일을 창에 끌어다 놓기) → 위쪽 '3D' 또는 '2D+3D' 로 솔리드 확인 → 레이어를 끄고 켜서 부품별로 보기 → 내보내기에서 STL/3MF/DXF/PDF.
- 앱이 아직 못 하는 것: 블록과 글자는 3D 에 안 들어감, 회전체·구에는 모서리 처리 없음, 빼낸 자리에 다시 더하기 없음, 면 위에 스케치 없음.
