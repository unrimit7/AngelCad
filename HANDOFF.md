# AngelCAD 인수인계 (새 프로젝트에서 이어가기)

> 2026-12-15 앱 이름을 MyCAD → AngelCAD 로 변경. 폴더(D:\Tool\MyCAD), 파일 확장자 .mycad, 자동 저장 키는 호환을 위해 그대로 둠.

작성: 2026-12-15, MyMemo 프로젝트의 스레드에서 초안 제작

## 배경
- 사용자 요청: MyMemo 이미지 편집기는 불러온 이미지 편집만 되고 백지 새로 만들기가 없음. 백지에서 CAD 처럼 치수를 넣으며 설계하고 싶음. 가볍게, 가능하면 3D 도.
- 결정: MyMemo 와 분리된 별도 웹앱(PWA)으로 `D:\Tool\MyCAD` 에 만들고, 새 프로젝트에서 이어서 관리.

## 현재 상태 (초안 v0.1)
- 스택: Vite 8 + TypeScript (프레임워크 없음), three.js(3D 만, 동적 import), vite-plugin-pwa
- 빌드 크기: 2D 본체 JS 약 34KB, 3D 청크 약 590KB(3D 열 때만 로드)
- 테스트: `npm test` 17개 통과, `scripts/e2e.mjs` 브라우저 시나리오 통과 (그리기, 스냅 치수, 높이 입력, 3D 분할, 4종 내보내기, 자동 저장 복원)
- 배포: 배포 설정은 루트의 `github-pages-deploy.yml` 에 있음 (원격 도구로는 `.github` 폴더에 쓸 수 없어서). 저장소 만들 때 `.github/workflows/deploy.yml` 로 옮길 것. main push 시 GitHub Pages 배포. **GitHub 저장소는 아직 없음**.
- PC(D:\Tool\MyCAD)에는 파일만 복사됨. `npm install`, git init 은 아직 안 함.

## 파일 구조
- `src/model.ts` 문서/도형 타입 (좌표 mm, y 위쪽 +), .mycad 파싱
- `src/geom.ts` 기하 계산, 치수 모양 생성(`entityPrims`: 화면/SVG/DXF 공통), 선택 판정, 스냅, 좌표 입력 해석
- `src/main.ts` 화면, 도구 상태, 이벤트, 속성 패널, 파일 입출력, PNG 내보내기
- `src/view3d.ts` three.js 돌출 3D 보기, STL 내보내기
- `src/export.ts` SVG, DXF(R12, 치수는 선/글자로 분해, 한글은 \U+XXXX)
- `tests/geom.test.ts` 단위 테스트, `scripts/e2e.mjs` 브라우저 테스트

## 다음 후보 작업 (우선순위 제안)
1. GitHub 저장소 만들기 + Pages 배포 (사용자는 배포된 웹에서만 확인함)
2. 호(arc), 모깎기(fillet), 자르기(trim), 연장(extend), 간격띄우기(offset), 회전, 대칭
3. 레이어(색, 숨기기), 선 종류(중심선/숨은선)
4. 그립 편집 (선택한 도형의 끝점을 끌어서 수정)
5. 치수 자동 연동 (도형을 옮기면 치수도 따라가게)
6. DXF 불러오기
7. 3D: 회전체(revolve), 구멍(차집합), 3D 에서 선택/편집
8. MyMemo 연동: MyCAD 에서 만든 PNG/SVG 를 MyMemo 첨부로 보내기, 또는 MyMemo 에서 .mycad 첨부 미리보기

## 사용자 작업 방식 (MyMemo 에서 이어받은 것)
- 결과는 배포된 웹앱에서만 확인. 수정 후 테스트 → 빌드 → 커밋 → push 해서 배포한 뒤 확인 요청.
- 커밋은 주제별, conventional 메시지 (예: `feat(dim): ...`), 한국어 설명.
- PC 에서 작업하려면 Remote Control 로 `D:\Tool\MyCAD` 를 열어 `cmd.exe /c "npm test"` 식으로 실행.
