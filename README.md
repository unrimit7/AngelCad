# AngelCAD

브라우저에서 쓰는 가벼운 2D/3D CAD (PWA). 2D 화면은 의존성 없이 Canvas 로 그리고, 3D(three.js)는 3D 화면을 열 때만 불러온다.

## 실행

```
npm install
npm run dev      # 개발 서버
npm test         # 단위 테스트 (Vitest)
npm run build    # tsc + vite build + PWA
node scripts/e2e.mjs   # 빌드 후 실제 브라우저로 기본 흐름 확인 (Chrome/Edge 필요)
```

## 기능 (초안)

- 그리기: 선, 연속선(닫기), 사각형, 원, 호, 글자
- 치수: 선형(수평/수직 자동), 정렬, 반지름, 지름 / 글자·화살표 크기, 소수점 설정
- 입력: 클릭, 명령줄 좌표 `100,50`, 상대 `@100,50`, 극좌표 `100<30`, 길이만 `100`, 사각형은 `가로,세로`, 원은 반지름 숫자
- 보조: 그리드, 그리드 스냅(F9), 객체 스냅(F3: 끝점/중점/중심/사분점/교점), 직교(F8 또는 Shift)
- 편집: 선택(클릭, 상자/걸치기), 이동, 복사, 회전, 대칭, 확대/축소, 간격띄우기, 자르기, 연장, 모깎기, 분해, 결합, 삭제, 실행취소/다시실행, 속성 패널에서 숫자로 수정
- 명령: AutoCAD 단축 명령(L, PL, REC, C, A, RO, MI, SC, O, TR, EX, F, X, J …)을 치고 Space/Enter
- 3D: 닫힌 도형에 높이/바닥 Z 를 주면 돌출, 2D / 2D+3D / 3D 보기, 마우스 회전
- 파일: .mycad(JSON) 저장/열기, 자동 저장(localStorage), PNG/SVG/DXF(R12)/STL 내보내기
- 불러오기: DXF(ASCII/바이너리), DWG(LibreDWG 로 DXF 변환, DWG 를 열 때만 약 8MB 해석기를 내려받음), 끌어다 놓기

## 라이선스

GPL-3.0-or-later (LICENSE). DWG 불러오기에 쓰는 [libredwg-web](https://github.com/mlightcad/libredwg-web)(LibreDWG 기반)이 GPL-3.0 이라서 AngelCAD 도 GPL 로 공개한다.
