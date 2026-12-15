# AngelCAD 인수인계 (새 프로젝트에서 이어가기)

> 2026-12-15 앱 이름을 MyCAD → AngelCAD 로 변경. 폴더(D:\Tool\MyCAD), 파일 확장자 .mycad, 자동 저장 키는 호환을 위해 그대로 둠.

작성: 2026-12-15, MyMemo 프로젝트의 스레드에서 초안 제작

## 배경
- 사용자 요청: MyMemo 이미지 편집기는 불러온 이미지 편집만 되고 백지 새로 만들기가 없음. 백지에서 CAD 처럼 치수를 넣으며 설계하고 싶음. 가볍게, 가능하면 3D 도.
- 결정: MyMemo 와 분리된 별도 웹앱(PWA)으로 `D:\Tool\MyCAD` 에 만들고, 새 프로젝트에서 이어서 관리.

## 현재 상태 (초안 v0.1)
- 스택: Vite 8 + TypeScript (프레임워크 없음), three.js(3D 만, 동적 import), vite-plugin-pwa
- 빌드 크기: 2D 본체 JS 약 34KB, 3D 청크 약 590KB(3D 열 때만 로드)
- 테스트: `npm test` 50개 통과 (2026-12-15 기준), `scripts/e2e.mjs` 브라우저 시나리오 통과 (그리기, 스냅 치수, 높이 입력, 3D 분할, 4종 내보내기, 자동 저장 복원)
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
- `src/view3d.ts` three.js 돌출 3D 보기, STL 내보내기
- `src/export.ts` SVG, DXF(R12, 치수는 선/글자로 분해, 한글은 \U+XXXX)
- `tests/geom.test.ts`, `tests/edit.test.ts` 단위 테스트, `scripts/e2e.mjs` 브라우저 테스트

## 다음 후보 작업 (우선순위 제안)
1. GitHub 저장소 만들기 + Pages 배포 (사용자는 배포된 웹에서만 확인함)
2. ~~호, 모깎기, 자르기, 연장, 간격띄우기, 회전, 대칭~~ → 2026-12-15 완료 (분해, 결합 포함). 남은 것: 모깎기는 선-선과 연속선 모서리만(선-호, 호-호 안 됨), 자르기/연장은 빠른 모드만(경계 직접 선택·울타리 선택 없음), 회전의 참조(R)·복사(C) 옵션 없음, 수평/수직 치수를 비스듬히 회전하면 정렬 치수로 바뀜
3. ~~레이어(색, 숨기기), 선 종류(중심선/숨은선)~~ → 2026-12-16 완료. 도형별 색/선 종류, 치수별 글자 크기 포함. 남은 것: 레이어 잠금, 선 두께, 사용자 선 종류
4. 그립 편집 (선택한 도형의 끝점을 끌어서 수정)
5. 치수 자동 연동 (도형을 옮기면 치수도 따라가게)
6. DXF 불러오기
7. 3D: 회전체(revolve), 구멍(차집합), 3D 에서 선택/편집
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
- 숨긴 레이어: 화면, 선택, 스냅, 자르기 경계, PNG/SVG/3D 에서 빠지고 DXF 에는 꺼진 레이어(음수 색)로 들어감
- DXF: TABLES(LTYPE, LAYER) 추가, 도형별 색은 가까운 AutoCAD 색 번호 1~9(62), 선 종류(6)
- 위쪽 레이어 선택 상자 = 새로 그릴 레이어, `LA` 명령 또는 레이어 버튼 = 레이어 관리 창
- 수정 명령(자르기, 간격띄우기, 분해, 결합, 모깎기 호)으로 새로 생긴 도형은 원본의 레이어/색/선 종류를 따름 (model.ts styleOf)
