# AngelCAD 인수인계 (새 프로젝트에서 이어가기)

> 2026-12-15 앱 이름을 MyCAD → AngelCAD 로 변경. 폴더(D:\Tool\MyCAD), 파일 확장자 .mycad, 자동 저장 키는 호환을 위해 그대로 둠.

작성: 2026-12-15, MyMemo 프로젝트의 스레드에서 초안 제작

## 배경
- 사용자 요청: MyMemo 이미지 편집기는 불러온 이미지 편집만 되고 백지 새로 만들기가 없음. 백지에서 CAD 처럼 치수를 넣으며 설계하고 싶음. 가볍게, 가능하면 3D 도.
- 결정: MyMemo 와 분리된 별도 웹앱(PWA)으로 `D:\Tool\MyCAD` 에 만들고, 새 프로젝트에서 이어서 관리.

## 현재 상태 (초안 v0.1)
- 스택: Vite 8 + TypeScript (프레임워크 없음), three.js(3D 만, 동적 import), vite-plugin-pwa
- 빌드 크기: 2D 본체 JS 약 34KB, 3D 청크 약 590KB(3D 열 때만 로드)
- 테스트: `npm test` 188개 통과 (2026-12-18 기준), `scripts/e2e.mjs` 브라우저 시나리오 통과 (그리기, 스냅 치수, 높이 입력, 3D 분할, 4종 내보내기, 자동 저장 복원, 편집 명령, 레이어, 그립, 치수 연동, DXF 불러오기)
- 배포: 배포 설정은 루트의 `github-pages-deploy.yml` 에 있음 (원격 도구로는 `.github` 폴더에 쓸 수 없어서). 저장소 만들 때 `.github/workflows/deploy.yml` 로 옮길 것. main push 시 GitHub Pages 배포. **GitHub 저장소는 아직 없음**.
- PC(D:\Tool\MyCAD)에는 파일만 복사됨. `npm install`, git init 은 아직 안 함.

## 파일 구조
- `src/model.ts` 문서/도형 타입 (좌표 mm, y 위쪽 +), .mycad 파싱
- `src/vec.ts` 점/벡터 기본 연산
- `src/curve.ts` 도형을 선분/호 조각(Curve)으로 나눠 교점·매개변수·볼록값(bulge) 계산
- `src/edit.ts` 수정 명령 계산 (호, 자르기, 연장, 간격띄우기, 모깎기, 회전, 대칭, 분해, 결합). 화면과 분리된 순수 함수
- `src/hangul.ts` 한글 자판 상태로 친 명령어를 영문 키로 변환
- `src/geom.ts` 기하 계산, 치수 모양 생성(`entityPrims`: 화면/SVG/DXF 공통), 선택 판정, 스냅, 좌표 입력 해석
- `src/main.ts` 화면, 도구 상태, 이벤트, 속성 패널, 파일 입출력, PNG 내보내기
- `src/view3d.ts` three.js 3D 보기 (솔리드는 solid.ts 결과를 그림)
- `src/solid.ts` manifold-3d(WASM, 3D 열 때만 로드)로 돌출/회전체를 합치고 빼서 닫힌 솔리드 메시로, 물샐틈 검사
- `src/meshfile.ts` 솔리드 메시를 STL(바이너리), 3MF(압축 없는 zip, mm)로
- `src/export.ts` SVG, DXF(R12, 치수는 선/글자로 분해, 한글은 \U+XXXX)
- `src/grip.ts` 그립 위치·편집, `src/assoc.ts` 치수 연동, `src/dxf.ts` DXF 불러오기
- `src/gtol.ts` 기하공차 틀/데이텀 기호를 그리기 요소로 (기호는 글꼴 대신 선/원)
- `tests/*.test.ts` 단위 테스트, `scripts/e2e.mjs` 브라우저 테스트

## 다음 후보 작업 (우선순위 제안)
1. GitHub 저장소 만들기 + Pages 배포 (사용자는 배포된 웹에서만 확인함)
2. ~~호, 모깎기, 자르기, 연장, 간격띄우기, 회전, 대칭~~ → 2026-12-15 완료 (분해, 결합 포함). 남은 것: 모깎기는 선-선과 연속선 모서리만(선-호, 호-호 안 됨), 자르기/연장은 빠른 모드만(경계 직접 선택·울타리 선택 없음), 회전의 참조(R)·복사(C) 옵션 없음, 수평/수직 치수를 비스듬히 회전하면 정렬 치수로 바뀜
3. ~~레이어(색, 숨기기), 선 종류(중심선/숨은선)~~ → 2026-12-16 완료. 도형별 색/선 종류, 치수별 글자 크기 포함. 남은 것: 레이어 잠금, 선 두께, 사용자 선 종류
4. ~~그립 편집~~ → 2026-12-16 완료. 남은 것: 그립 위에서 Space 로 이동/회전/축척 전환(AutoCAD 그립 모드), 여러 그립 동시 선택
5. ~~치수 자동 연동~~ → 2026-12-16 완료. 남은 것: 복사(CO)하면 복사본 치수는 복사된 도형 자리에 그립이 있을 때만 다시 붙음, 이동·그립 끄는 중 미리보기에서는 치수가 아직 안 따라감
6. ~~DXF 불러오기~~ → 2026-12-16 완료. 남은 것: HATCH, 3D 메시, DIMENSION 을 AngelCAD 치수로 되살리기(지금은 블록 모양을 선/글자로), 바이너리 DXF, DWG
7. ~~3D: 회전체, 구멍(차집합)~~ → 2026-12-16 완료 (3MF 내보내기 포함). 돌출 윗면/아랫면 모서리 둥글리기·모따기도 완료. 남은 것: 세로 모서리는 2D 모깎기(F)로, 3D 에서 선택/편집, 면에 스케치, 회전체 모서리 처리
8. MyMemo 연동: MyCAD 에서 만든 PNG/SVG 를 MyMemo 첨부로 보내기, 또는 MyMemo 에서 .mycad 첨부 미리보기

## 명령 입력 방식 (2026-12-15 변경)
- AutoCAD 처럼 명령어를 치고 Space/Enter. 한 글자도 바로 실행되지 않음 (예: `L` Space)
- 명령어: L 선, PL 연속선, REC 사각형, C 원, A 호, T 글자, D/DLI 선형치수, DAL 정렬치수, DRA 반지름, DDI 지름, M 이동, CO 복사, RO 회전, MI 대칭, O 간격띄우기, TR 자르기, EX 연장, F 모깎기, X 분해, J 결합, E 삭제, Z 전체보기
- 바뀐 단축키: A 는 정렬치수 → 호, O 는 복사 → 간격띄우기 (AutoCAD 와 맞춤)
- 연속선에 둥근 구간이 있으면 `bulges` 배열(tan(중심각/4))로 저장. DXF 로는 ARC / 볼록값(42) 으로 나감
- 그리면서 Ctrl: 마우스 근처 선/원/호 위의 가장 가까운 점에 맞춤. Ctrl+Shift: 직전 점에서 수평/수직으로 가다 마우스 근처 객체와 만나는 점에 맞춤 (geom.ts 의 nearestSnap, orthoSnap). 다른 스냅보다 우선
- 위쪽 보기 버튼 "분할" 은 "2D+3D" 로 이름 변경 (합치기의 반대로 오해해서)

## 사용자 작업 방식 (MyMemo 에서 이어받은 것)
- 결과는 배포된 웹앱에서만 확인. 수정 후 테스트 → 빌드 → 커밋 → push 해서 배포한 뒤 확인 요청.
- 커밋은 주제별, conventional 메시지 (예: `feat(dim): ...`), 한국어 설명.
- PC 에서 작업하려면 Remote Control 로 `D:\Tool\MyCAD` 를 열어 `cmd.exe /c "npm test"` 식으로 실행.

## 레이어, 색, 선 종류 (2026-12-16)
- 문서: `layers`(이름, 색, 선 종류, 보이기), `currentLayer`, `ltScale`. 예전 파일은 parseDoc 에서 0 레이어 하나로 채움
- 도형: `layer`(없으면 '0'), `color`(#rrggbb, 없으면 레이어 따름), `linetype`(없으면 레이어 따름). 치수·글자는 항상 실선
- 치수 `textSize`: 그 치수만의 글자 크기. entityPrims 에서 치수 설정 대신 씀
- 흰색(#ffffff)은 화면에서는 종류별 기본 색(치수 하늘색 등), PNG/SVG 에서는 검정
- 선 종류 대시는 mm 단위 (model.ts LINETYPES) × ltScale. 화면에서 너무 촘촘하면 실선
- 불러온 DXF/DWG 는 LTYPE 표의 실제 대시 모양을 `dash`(레이어, 도형)에 mm 로 저장. LTSCALE × 단위 × 도형별 축척(48)을 미리 곱하고 doc.ltScale 은 1. BYBLOCK 은 INSERT 의 선 종류를 따름. 속성창/레이어 창에서 선 종류를 바꾸면 dash 는 지워지고 기본 모양으로. DXF 내보내기는 dash 모양마다 HIDDEN_1, CENTER_2 같은 선 종류를 만들어 그대로 씀 (도형별 축척은 모양에 들어가 있어 48 은 안 씀)
- 숨긴 레이어: 화면, 선택, 스냅, 자르기 경계, PNG/SVG/3D 에서 빠지고 DXF 에는 꺼진 레이어(음수 색)로 들어감
- DXF: TABLES(LTYPE, LAYER) 추가, 도형별 색은 가까운 AutoCAD 색 번호 1~9(62), 선 종류(6)
- 위쪽 레이어 선택 상자 = 새로 그릴 레이어, `LA` 명령 또는 레이어 버튼 = 레이어 관리 창
- 수정 명령(자르기, 간격띄우기, 분해, 결합, 모깎기 호)으로 새로 생긴 도형은 원본의 레이어/색/선 종류를 따름 (model.ts styleOf)

## 그립 편집 (2026-12-16, src/grip.ts)
- `gripsOf(e)`: 도형별 그립 이름(ref)과 위치. 선 a/b/mid, 사각형 c0~c3(모서리) e0~e3(변 가운데) ctr, 연속선 v{i}(꼭짓점) s{i}(구간 가운데), 원 ctr/q0~q3, 호 s/e/m/ctr, 글자 p, 치수 a/b/pos, 반지름 치수 ctr/tip
- `moveGrip(e, ref, p)`: 끝점은 늘이기, mid/ctr 는 옮기기, 원 사분점은 반지름, 호 끝/가운데는 나머지 두 그립을 지나는 호, 연속선 곧은 구간 가운데는 구간 이동, 둥근 구간 가운데는 볼록값 변경
- main.ts `gripDrag`: 선택 도구에서 선택한 도형(200개까지)의 그립 표시. 끌어 놓기 또는 클릭→클릭. 같은 자리에 그립이 있는 선택 도형은 함께 편집. 스냅·직교·좌표 입력(@x,y) 적용, Esc/Enter/오른쪽 클릭 취소

## 치수 자동 연동 (2026-12-16, src/assoc.ts)
- 치수에 `assoc` 저장. 선형 치수 `{ a?: {id, ref}, b?: {id, ref} }` (ref 는 그립 이름), 반지름/지름 치수는 원/호 id 문자열
- main.ts `commit()` 이 수정 전 도형 JSON 을 기억했다가 `syncAssoc` 로 맞춤. 붙은 도형이 바뀌면 측정점이 따라가고, 양 끝이 같은 만큼 움직이면 치수선도 같이 움직임
- 도형은 그대로인데 치수만 어긋나면(치수만 이동) 그 자리의 다른 도형 점에 다시 붙이고, 없으면 연동을 끊음. 새로 만들거나 고친 치수도 그 자리의 그립 점에 자동으로 붙음
- 연속선 꼭짓점 번호(v{i})가 바뀌는 수정(모깎기 등)은 다른 점에 붙을 수 있음. 새 id 로 바뀌는 수정(자르기, 분해)은 같은 자리에 그립이 있으면 다시 붙음

## DXF 불러오기 (2026-12-16, src/dxf.ts)
- `parseDXF(text)` → `{ doc, skipped }`. 열기 버튼/Ctrl+O/설치 앱 파일 연결에서 .dxf 면 `openFile` 이 불러와 새 도면으로 (fileHandle 은 비워서 저장은 .mycad 로)
- `decodeDXF`: UTF-8 이 아니면 CP949(euc-kr)로 읽음
- 블록 안 0 레이어 도형은 삽입 레이어, 색 0(BYBLOCK)은 삽입 색을 따름. 원 반지름은 비균일 배율이면 근사
- TEXT 정렬, MTEXT 붙는 점은 왼쪽 아래 기준으로 근사 (글자 폭 0.6×높이 가정, geom.ts 와 같음)

## DWG 불러오기 (2026-12-16, src/dwg.ts)
- `@mlightcad/libredwg-web`(GPL-3.0) 의 `dwg_write_dxf` 로 DWG → DXF 바이트로 바꾼 뒤 기존 `parseDXF` 로 읽음. 그래서 앱 전체를 GPL-3.0-or-later 로 바꿈 (LICENSE, 2026-12-16 사용자 동의: 어차피 공개 프로그램)
- main.ts `openFile`: 파일 앞 6바이트가 `AC10xx` 면 확장자와 상관없이 DWG 로 봄 (캐디안 뷰어는 DXF 로 저장해도 DWG 를 씀). `import('./dwg')` 로 DWG 를 열 때만 JS 청크(약 200KB)와 wasm(약 7.9MB, gzip 2MB)을 받음. wasm 은 PWA 미리 저장(precache)에 안 들어감
- 사용자 캐디안 도면(3.3MB, AC1032)으로 확인: 도형 7838개, 한글 정상, 해치 73개는 아직 못 읽음
- 바이너리 DXF 는 `binaryToText` 로 ASCII 로 바꿔 읽음

## 터치 모드 (2026-12-16, 휴대폰·태블릿)
- 같은 웹앱 안의 모드 (안드로이드 전용 앱이 아님). `(pointer: coarse)` 기기에서 자동으로 켜지고, 위쪽 '터치' 버튼으로 켜고 끔 (localStorage `angelcad.touchUI` 에 기억). body 에 `touch` 클래스
- 손가락 입력은 모드와 상관없이 `pointerType === 'touch'` 로 처리 (main.ts `touchDown`/`touchUp`): 한 손가락은 뗄 때 점을 찍거나 선택, 누르는 동안 돋보기(`#loupe`, 2배)가 손가락 아래를 보여줌. 두 손가락은 이동/확대 (그 사이 첫 손가락 동작은 취소)
- 선택: 탭은 선택에 더하기/빼기 (Shift 대신), 빈 곳 탭은 해제, 빈 곳 끌기는 상자 선택(기존 선택에 더함)
- 손가락일 때 잡히는 거리 2.2배 (`tpx`): 선택, 스냅, 그립, 연속선 닫기. 터치 모드에선 그립 상자도 크게
- 아래쪽: 확인(Enter)/취소(Esc)/123(키패드) 버튼, 실행취소, 속성(좁은 화면에서 오른쪽에 덮어 열림). 키패드 `#keypad` 의 ABC 는 명령줄에 포커스를 줘 휴대폰 자판을 띄움
- 테스트: `node scripts/e2e-touch.mjs` (390×780 휴대폰 화면, CDP 터치 이벤트). `--shot 경로` 로 화면 캡처
- 남은 것: 길게 누르기 메뉴, 3D 보기 터치 안내 문구, 가로 화면 최적화
- 새 버전 (2026-12-16, src/pwa.ts): registerType 'prompt' + 직접 registerSW. 열 때/앱으로 돌아올 때/30분마다 확인. 실행취소 기록이 없고 선택 도구면 바로 적용(다시 열고 알림), 아니면 '지금 업데이트' 막대. 버전 `__APP_VERSION__`(빌드 날짜-커밋, ANGEL_VERSION 으로 덮어쓰기)은 사용법 패널 맨 아래. 테스트 `node scripts/e2e-update.mjs`
- 휴대폰 파일 선택: accept 가 있으면 안드로이드 선택 창이 DXF/DWG 를 숨겨 폴더가 비어 보임. 터치 기기/모바일 UA 에선 accept 를 빼고, 종류는 dxf.ts `sniffKind` 로 내용 보고 판단
- 2026-12-16 수정: 새 서비스 워커는 skipWaiting/clientsClaim (vite.config workbox 에 직접. injectRegister false 면 autoUpdate 만으론 안 켜짐). 'prompt' 방식은 옛 버전 탭이 새 워커를 기다리게 해서 탭을 다 닫기 전엔 안 바뀌었음. pwa.ts 는 controllerchange 때 다시 열기(작업 중이면 버튼)
- 앱 설치 버튼 `#installBtn`: beforeinstallprompt(크롬, 삼성 인터넷)이 오면 보임, 아이폰은 방법 안내. 사용자 휴대폰 브라우저는 크롬이 아님(삼성 인터넷으로 추정)
- 메뉴 숨기기 (2026-12-16): 위쪽 '넓게' → body.hide-ui, 도면만 화면 가득. `#floatBar`(명령 안내는 #prompt 를 MutationObserver 로 복사, 확인/취소는 터치 모드만)의 '메뉴'로 되돌림. 저장 안 함
- 글자 찾기: Ctrl+F(한글 자판은 ev.code KeyF) 또는 '찾기' → `#findBar`. 켜진 레이어의 text 도형만 (치수 글자는 아님), 위→아래, 왼→오 순. 찾으면 화면 가운데로 옮기고 14px 보다 작으면 24px 로 확대, 선택

## 글자 맞춤 정렬 (2026-12-16)
- TextEnt 에 align(left/center/right), valign(base/bottom/middle/top), wf(폭 비율). p 는 맞춤점. DXF TEXT 72/73/11/41, MTEXT 71 을 그대로 가져오고 내보낼 때도 씀
- 그리기는 canvas textAlign + baselineShift(model.ts) 로 맞춤점 기준이라 글꼴 폭이 달라도 표 칸 가운데에 맞음. 72=3/5(맞춤/채움)은 두 점 가운데로 근사
- MTEXT 의 \p...; 문단 서식은 지움 (\P 만 줄바꿈)
- 글자 모양: 불러온 STYLE 표를 doc.textStyles(이름, 글꼴 파일, bigfont)로, 글자는 style 이름을 기억. DXF 로 저장할 때 원래 글꼴(ROMANS.shx 등)로 써서 캐디안에서 원본과 같은 폭으로 보이게. 글꼴 파일이 비어 있으면 확장 데이터의 TTF 이름(Gulim→gulim.ttc). 한글 이름은 STYLE_n 으로. 한글 글자도 원래 글자 모양 그대로 (whgtxt.shx 등 bigfont)
- 글자 크기: CAD 글자 높이 = 대문자(한글은 글자) 높이. 화면 글꼴 크기는 textEm(model.ts)으로 키움 (맑은 고딕 대문자 0.72em, 한글 0.85em). 캐드 글꼴(shx) 자체를 그리는 것은 아직 안 함
- 캐디안(뷰어)은 TEXT 의 정렬점(11)으로 다시 맞추지 않고 시작점(10)을 그대로 그림. 그래서 불러온 글자는 원래 10/11 사이로 잰 실제 폭을 TextEnt.tw 로 기억해 저장 때 10 을 원본과 똑같이 계산, 화면에서도 그 폭에 맞춰 가로 배율(0.6~1.4×wf). 글자를 고치면 tw 지움
- DXF 의 글자 내용(코드 1, 3)은 앞뒤 빈칸을 자르지 않음 (가운데 맞춤 위치의 일부)
- DXF 파일 바이트: toDXF 는 \U+XXXX 글, main 의 내보내기에서 dxfBytes 로 CP949 바이트로 바꿔 저장 ($DWGCODEPAGE ANSI_949). 캐디안이 \U+ 한글을 bigfont 와 다른 폭으로 그려 위치가 밀리던 것 방지

## 3D 솔리드, 3D 프린트 (2026-12-16)
- 도형 속성: `solidOp: 'cut'`(빼기, 없으면 합치기), `revolve`(회전 각도°, 있으면 돌출 대신 회전체), `axis`(회전 축 두 점, 없으면 도형 왼쪽 끝 세로선). 이동/회전/대칭하면 axis 도 같이 움직임
- 계산: 보이는 3D 도형 중 합치기를 모두 union, 빼기를 모두 union 한 뒤 difference. 순서 없음 (빼기는 모든 살에서 빠짐)
- 회전체는 축이 도면 평면(바닥 Z) 위에 누운 채로 돌림. 그래서 축 아래로도 형상이 생김 (바닥에 놓으려면 바닥 Z 를 반지름만큼 올림)
- 원은 둘레 0.5mm 마다 한 조각(48~256)
- 내보내기 STL/3MF 는 같은 솔리드. 내보낼 때 manifold 상태 + 모서리 짝 검사로 '닫힌 솔리드 확인', 크기, 부피, 떨어진 덩어리 수를 알림
- PWA 오프라인 캐시에 manifold wasm(약 600KB)만 넣음. libredwg wasm(7.9MB)은 2MB 제한 넘어서 뺌
- 모서리 (2026-12-16): `edgeTop`/`edgeBottom`(mm, 둥글게면 반지름, 모따기면 길이), `edgeKind: 'chamfer'`(없으면 둥글게). solid.ts edgedPrism 이 꼭짓점을 마이터 방향으로 옮긴 단면을 층층이 이어 메시를 직접 만듦 (꺾인 모서리는 CAD 처럼 마이터로 만남). 빼기 도형은 바깥쪽으로 넓혀 구멍 입구 모따기(카운터싱크)가 됨. 단면 변이 뒤집힐 만큼 크면 모서리 처리 없이 돌출하고 warnings 로 알림

## 투상도와 도면 시트 (2026-12-16)
- `src/projection.ts`: 솔리드 메시(buildSolid 결과)에서 6방향 정투상도. 꼭짓점을 합친 뒤 모서리마다 두 면 법선이 20° 넘게 꺾이면(날카로운 모서리) 또는 보는 방향 기준 앞/뒤/옆 면 경계(윤곽)면 선으로. 선 위 점마다 화면 격자에 넣은 삼각형으로 깊이 비교해 숨은선을 나누고(이분법으로 경계), 같은 직선 위 조각을 합치며 외형선과 겹친 숨은선은 지움(mergeSegs). 짧은 조각 사슬은 원/호로 맞춤(fitCurves: 조각 길이가 고르고 같은 쪽으로 꺾일 때만)
- 보기 좌표: top (x,y), front (x,z), right (y,z), left (-y,z), back (-x,z), bottom (x,-y). 제3각법 배치 (정면도 가운데, 위 평면도, 아래 저면도, 왼쪽 좌측면도, 오른쪽 우측면도·배면도)
- main.ts `makeViews` (투상도 버튼, VB): 외형선/숨은선/투상도 이름 레이어, 도형에 `view` 표시. 다시 만들면 `view` 도형만 지우고 `doc.viewOrigin` 같은 자리에 그림 (사용자 치수는 남음, 연동은 끊길 수 있음). 탄젠트 모서리(둥근 모서리와 평면 경계)는 안 그림. 중심선은 아직 없음
- `src/sheet.ts`: `doc.sheet`(종이 A4/A3/A2, 세로, 축척=도면mm/종이mm, 시트 왼쪽 아래 점, 표제란). 도형은 `sheet` 표시, 도면틀 레이어. 테두리 여백 10, 중심 마크, 표제란 140×40 (도면명, 도번, 척도, 재질, 투상법, 수량, 단위, 작성, 날짜). 자동 축척은 투상도(없으면 전체)가 표제란 위 빈 곳의 85% 에 들어가는 가장 큰 축척. '치수 글자·점선을 종이에 맞춤' 은 dimStyle(3.5/3 × 축척)과 ltScale(=축척)을 바꿈
- PDF: 내보내기 → PDF. toSVG(doc, {box, scale}) 로 시트 범위만 종이 mm 크기 SVG(시트 밖에 걸친 도형은 뺌)를 숨은 iframe 에 넣고 @page 크기 지정해 print(). 사용자가 인쇄 창에서 'PDF로 저장'. 한글 글꼴 때문에 직접 PDF 파일을 만들지 않음. DXF 는 시트 도형도 보통 도형이라 그대로 나감
- 중심선 (2026-12-18): projection.ts `axesOf(doc)` 가 돌출한 원(세로 축)과 회전체(누운 축)를 축으로 모아 `centerLines` 로 보기마다 축이 보는 방향이면 십자(반지름+ext), 아니면 축선(양끝 ext). 같은 자리 십자는 큰 반지름 하나, 한 줄 위 축선은 mergeSegs 로 하나. 중심선 레이어(center 선 종류)
- 단면도 (2026-12-18): 단면도 버튼/SEC. 고른 선(스케치의 line, 투상도 선은 안 됨)으로 `doc.section` 을 정하고, 안 고르면 솔리드 가운데 가로선, 이미 있으면 뺌. solid.ts `sectionSolid` 가 메시를 Manifold 로 되살려 단면 좌표(x'=선 방향, y'=z, z'=-n·(p-a), n=선의 왼쪽 법선)로 옮긴 뒤 slice(0) 로 잘린 면, trimByPlane 으로 뒤쪽 반. 단면도는 평면도 오른쪽 자리, 숨은선 없음, 잘린 면은 `hatchLines`(45°, 짝홀) 로 해칭 레이어. 평면도에 자르는 선(쇄선)과 보는 방향(+n) 화살표, 'A' 글자. 단면 하나만
- 가로 단면 (2026-12-18): `doc.section` 은 `SectionSpec` = `{a,b}`(세로) 또는 `{z}`(가로). 선 없이 단면도를 누르면 `#secDlg`(세로/가로, 높이, 단면 빼기). solid.ts `sectionSolidZ` 는 (x, y, z-높이) 좌표로 잘라 아래 반, 단면도는 평면도와 같은 방향. 자르는 선은 정면도에 가로 쇄선 + 아래 화살표. projection.ts `sectionFromViewLine` 이 투상도 칸(선 가운데 기준, `viewFrames`) 위 선을 자르는 곳으로: 평면도 선=세로, 정면도·측면도 가로선=높이, 세로선=x 또는 y 고정 세로 평면, 비스듬하면 안내
- 남은 것: 보기 고르기(6개 중 일부), 투상도별 축척/이동, 선 굵기(외형선 굵게), 표제란 회사명/결재란


## 복사·붙여넣기 (2026-12-18, src/clip.ts)
- Ctrl+C 복사, Ctrl+X 잘라내기, Ctrl+V 붙여넣기 (AutoCAD COPYCLIP/PASTECLIP 처럼). 한글 자판이어도 ev.code 로 받음. 명령줄·입력칸 안에서는 브라우저 기본 동작
- 기준점은 고른 도형 범위(치수 글자 포함)의 왼쪽 아래. 붙여넣기는 'paste' 도구: 커서를 따라 미리보기, 클릭 또는 좌표 입력한 곳에 놓고 붙인 도형을 선택. Esc/오른쪽 클릭 취소, Enter 로 다시 붙여넣기
- 내용은 localStorage `angelcad.clipboard` 에도 저장해 다른 탭·새 도면에도 붙음. 없는 레이어는 같이 만들어 줌
- 새 id 로 만들고, 치수 연동은 같이 붙인 도형 사이만 남김. 투상도/시트 표시(view, sheet)는 지워 보통 도형으로
- 기준점 복사 (2026-12-18): Ctrl+Shift+C 또는 COPYBASE → 'copybase' 도구(NEEDS_SEL, 고른 게 없으면 먼저 고르기) → 클릭/좌표 입력한 점이 기준. `makeClip(doc, ids, base)` 의 Clip.picked 로 붙여넣기 안내 문구가 바뀜
- 터치 모드 아래쪽 '복사'(기준은 왼쪽 아래)/'붙여넣기' 버튼 (data-act copy-clip/paste-clip). 휴대폰 폭에서는 아래 줄이 넘쳐 옆으로 밀어야 보임
- 남은 것: 원래 좌표에 붙여넣기, 시스템 클립보드(다른 프로그램)와 주고받기

## 치수 공차와 기하공차 (2026-12-18)
- 치수 공차: 치수(dim, rdim)의 `tol: DimTol` { mode: none/sym/dev/limits/basic, upper, lower(부호 있는 편차, ISO es/ei), fit(H7 등) }. 없으면 `dimStyle.tol`(치수 설정의 기본 공차)을 따름. 치수별 '없음'이 기본값보다 우선
- 그리기: geom.ts `dimLabelPrims`. sym 은 `20±0.1` 한 글자, dev 는 값 오른쪽 맞춤 + 편차 두 줄(글자 0.7배, TOL_FAC)을 왼쪽 맞춤으로 겹쳐서 글꼴 폭이 달라도 안 겹침. limits 는 최대/최소 두 줄, basic 은 글자 둘레 상자. 편차는 같은 소수 자리로 맞추고 0 은 부호 없이 (devTexts). `dimStyle.tolPrecision`(기본 3)
- 속성창 '공차' 칸은 고른 치수 모두에 적용. 기본 따르던 치수를 고치면 기본값을 복사해서 고침
- 기하공차: 새 도형 `gtol` (kind frame/datum). frame 은 p 가 틀 왼쪽 가운데, sym(14가지), tol 글자, dia(Ø), mod(M/L), datums. datum 은 p 가 글자 상자 가운데, label. tip 은 지시선 끝 (틀은 화살표, 데이텀은 밑변이 면 위인 검은 삼각형). 항상 가로 (회전/대칭은 위치만)
- 명령 TOL/TOLERANCE, DATUM: 가리킬 곳 클릭 → 놓을 곳 클릭 (Enter 는 지시선 없이). 놓으면 선택돼 속성창에서 기호·공차·데이텀을 고침. 마지막 틀 내용은 다음 틀 기본값. 데이텀 글자는 안 쓴 다음 글자
- 내보내기: 모두 Prim 이라 SVG/PDF/DXF 에 선과 글자로 나감 (DXF 의 TOLERANCE 엔티티는 아님). DXF 불러오기의 TOLERANCE 는 아직 못 읽음
- 끼워맞춤 자동 편차 (2026-12-18, src/iso286.ts): `fitDeviations(fit, size)` 가 IT1~18 표와 기초 편차 표(0~500mm, 구멍 A~H/JS/K/M/N/P~U, 축 a~h/js/j5~7/k/m/n/p~u)로 위/아래 편차(mm). geom.ts `dimLabelPrims` 가 그릴 때마다 계산해서 치수 길이가 바뀌어도 따라감 (표에 있으면 저장된 upper/lower 보다 우선). 속성창에서 끼워맞춤을 넣으면 '없음'은 '위/아래 편차'로 바뀌고 편차 칸은 읽기 전용, 아래에 'ISO 286 표: +0.021 / 0' 표시. 한계 치수 모드에서도 씀. H7/g6 같은 조합 표기, 구멍 J, 축 v~zc, 500mm 초과는 안 됨 (편차 직접 입력)
- 남은 것: 복합 틀(두 줄), 지시선 꺾기, DXF TOLERANCE 읽기/쓰기

## 표면 거칠기, 모따기·나사 표기, 지시선 글자 (2026-12-18)
- gtol 도형의 kind 를 늘림: `rough`(표면 거칠기), `note`(지시선 글자). 이동/그립/분해/내보내기는 기하공차와 같은 길(gtolPrims)
- rough: p 는 V 꼭짓점(면에 닿는 곳), 짧은 다리 1.4h, 긴 다리 3h (ISO 1302). `rough` any(√)/remove(막대)/keep(원), `text` 값(Ra 1.6)은 긴 다리 끝 가로선 아래. 지시선이 있으면 p→tip 화살표. 마지막 값은 다음 기호 기본값(lastRough)
- note: tip(화살표) → p(꺾는 점) → 가로선 위 `text`. 글자는 tip 반대쪽으로
- 명령: ROUGH 거칠기, LE/LEADER/QLEADER 지시선 글자(기본 '주석'), DCH/CHAMFERDIM 모따기, DTH/THREAD 나사. 모두 가리킬 곳 → 놓을 곳 (Enter 는 지시선 없이). 놓으면 선택돼 속성창에서 글자 고침
- src/callout.ts: `chamferText`(45° 면 C1, 아니면 1×2), `threadText(d, arc)` 미터 보통 나사 표(M1.6~M48). 원은 탭 드릴 지름을 먼저(Ø5→M6), 호(3/4 나사산 선)는 호칭 지름을 먼저(Ø6→M6). 표에 없으면 M+지름. 모따기는 선, 사각형, 연속선의 곧은 구간
- 남은 것: 나사 깊이·개수 자동(4-M6 깊이 10 은 직접 입력), 거칠기 기호를 면 방향으로 돌리기(지금은 늘 위로), 지시선 꺾는 점 여러 개

## 품번 풍선과 부품표 (2026-12-18)
- gtol kind `balloon`: p 는 원 가운데(반지름 1.6h, 품번 글자 1.2h), tip 은 부품 안쪽(검은 점). label 이 품번, 새 풍선은 안 쓴 가장 작은 번호. 명령 BALLOON/BAL
- gtol kind `bom`: p 는 표 오른쪽 아래 모서리, `rows` [품번, 품명, 재질, 수량, 비고]. 제목 줄이 맨 아래, 위로 품번 순 (표제란 위에 쌓는 방식). 칸 너비 gtol.ts BOM_COLS(3.5 기준 15/45/30/15/25mm, 글자 크기에 비례), 줄 높이 2h. 명령 BOM: 한 번 클릭. 행은 보이는 풍선 품번으로 (이미 표가 있으면 그 내용을 이어받음)
- 속성창 '내용 편집' → #bomDlg 표에서 고침(행 추가/삭제), '풍선 품번 추가' 는 표에 없는 풍선 품번만 행으로 더함. 풍선 번호를 바꿔도 표는 자동으로 안 바뀜
- 남은 것: 표 하나 이상일 때 구분, 풍선 번호 다시 매기기, 수량 자동 세기, 표제란과 자동 맞춤(지금은 클릭한 자리), CSV 내보내기

## 블록 (2026-12-18, src/blocks.ts)
- 새 도형 `insert`(InsertEnt): name, p(삽입점), angle, flip, `ents`(블록 좌표, 기준점 0,0). 정의를 삽입마다 들고 있어서 화면/선택/내보내기가 도형 하나만 보고 됨. 같은 이름은 같은 모양으로 유지 (`redefine`)
- 변환: curve.ts `insertMap` (블록 x 를 flip 이면 뒤집고 angle 회전 후 p 로). curvesOf/snapPoints 가 블록 안 도형을 도면 좌표로 내줘서 스냅, 교점, 자르기 경계가 됨. 그리기는 geom.ts `insertPrims` (대칭이어도 글자는 안 뒤집고 맞춤만 좌우 바꿈). 회전/대칭은 edit.ts 에서 angle/flip 만 바꿈. 분해(X)는 블록 안 도형을 실제 도형으로(원래 레이어/색)
- 블록 안 도형은 삽입의 색/선 종류로 그려짐 (도형별 색 무시). 3D(돌출)에는 안 들어감
- B/BLOCK: 고르기 → 기준점 → 이름(prompt). 고른 도형이 삽입 하나로 바뀌고, 같은 이름이 있으면 물어보고 모두 새 모양으로. localStorage `angelcad.blocks` 블록 모음에도 저장
- I/INSERT 또는 왼쪽 '블록 넣기': #blockDlg 에 이 도면 블록 + 저장된 블록, '넣기' → 'insertblk' 도구로 클릭/좌표 입력. '모음에서 빼기'
- 속성창: X, Y, 각도. DXF: BLOCKS 섹션(이름이 영문/숫자가 아니면 BLOCK_n) + INSERT(대칭은 x 배율 -1). 다시 불러오면 dxf.ts 가 INSERT 를 풀어서 보통 도형으로
- 다른 PC 로 옮기기 (2026-12-18): .mycad 는 삽입마다 정의를 들고 있어 블록이 파일에 들어 있음. .mycad 를 열면 그 블록 중 모음에 없는 이름을 자동으로 모음에 추가 (mergeLibrary, 같은 이름은 그대로). 블록 넣기 창 '모음 내보내기' → `AngelCAD-블록모음.json` ({format:'angelcad-blocks', version:1, blocks}), '파일에서 가져오기'(#blockFile): 모음 파일은 바로 합치기(같은 이름은 물어보고 바꿈), .mycad/DXF/DWG 는 블록을 목록에 '파일 이름' 출처로 보여 주고 행별 '모음에 저장' / '모두 모음에 저장'. DXF 를 열 때도 그 블록이 이 목록에 들어감 (자동 저장은 안 함: 캐드 도면은 블록이 수백 개라 localStorage 5MB 가 참)
- parseDXF 결과 `blocks`: '*' 로 시작하지 않는 블록 정의를 기준점 0,0 블록 좌표로. 우리가 내보낸 DXF 는 한글 블록 이름이 BLOCK_n 으로 바뀌어 있음
- 테스트: `node scripts/e2e-blocks.mjs` (두 브라우저 사이 내보내기/가져오기, .mycad 열기, DXF 블록 저장)
- 남은 것: 블록 편집기(분해 없이 고치기), 배율, 속성(ATTRIB), DXF 불러올 때 블록으로 되살리기, 블록 미리보기 그림

## 다른 프로젝트용 파일 생성 지침 (2026-12-18)
- `docs/ANGELCAD_FILE_GUIDE.md`: 이 저장소 없이 모양 설명만으로 .mycad 를 만들게 하는 지침 (Claude 스킬 형식 frontmatter, name: angelcad-file). 형식이나 도형 필드를 바꾸면 이 문서도 같이 고칠 것
