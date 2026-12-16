# AngelCAD 인수인계 (새 프로젝트에서 이어가기)

> 2026-12-15 앱 이름을 MyCAD → AngelCAD 로 변경. 폴더(D:\Tool\MyCAD), 파일 확장자 .mycad, 자동 저장 키는 호환을 위해 그대로 둠.

작성: 2026-12-15, MyMemo 프로젝트의 스레드에서 초안 제작

## 배경
- 사용자 요청: MyMemo 이미지 편집기는 불러온 이미지 편집만 되고 백지 새로 만들기가 없음. 백지에서 CAD 처럼 치수를 넣으며 설계하고 싶음. 가볍게, 가능하면 3D 도.
- 결정: MyMemo 와 분리된 별도 웹앱(PWA)으로 `D:\Tool\MyCAD` 에 만들고, 새 프로젝트에서 이어서 관리.

## 현재 상태 (초안 v0.1)
- 스택: Vite 8 + TypeScript (프레임워크 없음), three.js(3D 만, 동적 import), vite-plugin-pwa
- 빌드 크기: 2D 본체 JS 약 34KB, 3D 청크 약 590KB(3D 열 때만 로드)
- 테스트: `npm test` 92개 통과 (2026-12-16 기준), `scripts/e2e.mjs` 브라우저 시나리오 통과 (그리기, 스냅 치수, 높이 입력, 3D 분할, 4종 내보내기, 자동 저장 복원, 편집 명령, 레이어, 그립, 치수 연동, DXF 불러오기)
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
