# 시험용 기계 부품(플랜지) DXF 를 만드는 스크립트: python scripts/make-sample-dxf.py → samples/sample-flange.dxf
# AutoCAD/캐디안에서도 열리도록 R12(AC1009) 형식, 한글은 CP949(ANSI_949) 로 저장
import math
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'samples', 'sample-flange.dxf')
L = []


def g(code, v):
    if isinstance(v, float):
        v = f'{v:.6f}'.rstrip('0').rstrip('.') if '.' in f'{v:.6f}' else str(v)
    L.append(str(code))
    L.append(str(v))


def pt(base, p, z=True):
    g(base, float(p[0]))
    g(base + 10, float(p[1]))
    if z:
        g(base + 20, 0.0)


def ent(kind, layer, color=None, ltype=None):
    g(0, kind)
    g(8, layer)
    if ltype:
        g(6, ltype)
    if color is not None:
        g(62, color)


def line(a, b, layer, **k):
    ent('LINE', layer, **k)
    pt(10, a)
    pt(11, b)


def circle(c, r, layer, **k):
    ent('CIRCLE', layer, **k)
    pt(10, c)
    g(40, float(r))


def arc(c, r, a0, a1, layer, **k):
    ent('ARC', layer, **k)
    pt(10, c)
    g(40, float(r))
    g(50, float(a0))
    g(51, float(a1))


def text(p, h, s, layer, center=False, angle=0.0, **k):
    ent('TEXT', layer, **k)
    pt(10, p)
    g(40, float(h))
    g(1, s)
    if angle:
        g(50, float(angle))
    g(7, 'HANGUL')
    if center:
        g(72, 1)
        pt(11, p)


def solid(p1, p2, p3, layer):
    ent('SOLID', layer)
    pt(10, p1)
    pt(11, p2)
    pt(12, p3)
    pt(13, p3)


def polyline(pts, bulges, closed, layer, **k):
    ent('POLYLINE', layer, **k)
    g(66, 1)
    pt(10, (0, 0))
    g(70, 1 if closed else 0)
    for p, b in zip(pts, bulges):
        g(0, 'VERTEX')
        g(8, layer)
        pt(10, p)
        if b:
            g(42, float(b))
    g(0, 'SEQEND')
    g(8, layer)


# ---------- 치수 모양 (익명 블록 안에 들어갈 선, 화살표, 글자) ----------
ARROW, TXT = 2.5, 3.5


def arrow(tip, ux, uy, layer):
    bx, by = tip[0] - ux * ARROW, tip[1] - uy * ARROW
    nx, ny = -uy * ARROW * 0.3, ux * ARROW * 0.3
    solid(tip, (bx + nx, by + ny), (bx - nx, by - ny), layer)


def linear_dim_geom(p1, p2, horizontal, at):
    """p1, p2: 측정점, at: 치수선 위치(수평이면 y, 수직이면 x). 그리기 함수 목록과 치수선 끝점 반환"""
    if horizontal:
        d1, d2 = (p1[0], at), (p2[0], at)
    else:
        d1, d2 = (at, p1[1]), (at, p2[1])
    def draw(layer):
        for s, d in ((p1, d1), (p2, d2)):
            dx, dy = d[0] - s[0], d[1] - s[1]
            ln = math.hypot(dx, dy)
            ux, uy = dx / ln, dy / ln
            line((s[0] + ux, s[1] + uy), (d[0] + ux * 1.25, d[1] + uy * 1.25), layer)
        line(d1, d2, layer)
        dx, dy = d2[0] - d1[0], d2[1] - d1[1]
        ln = math.hypot(dx, dy)
        ux, uy = dx / ln, dy / ln
        arrow(d1, -ux, -uy, layer)
        arrow(d2, ux, uy, layer)
        m = ((d1[0] + d2[0]) / 2, (d1[1] + d2[1]) / 2)
        value = abs(p2[0] - p1[0]) if horizontal else abs(p2[1] - p1[1])
        if horizontal:
            text((m[0], m[1] + 1.2), TXT, f'{value:g}', layer, center=True)
        else:
            text((m[0] - 1.2, m[1]), TXT, f'{value:g}', layer, center=True, angle=90.0)
    return draw, d1, d2


# ---------- 도면 ----------
W, H, R = 120.0, 80.0, 10.0
CX, CY = 60.0, 40.0
BORE = 20.0
HOLES = [(15.0, 15.0), (105.0, 15.0), (105.0, 65.0), (15.0, 65.0)]
B90 = math.tan(math.radians(90) / 4)  # 90도 둥근 모서리 볼록값

dims = []  # (블록 이름, 그리기 함수, DIMENSION 엔티티 쓰기 함수)


def add_linear(p1, p2, horizontal, at):
    name = f'*D{len(dims) + 1}'
    draw, d1, d2 = linear_dim_geom(p1, p2, horizontal, at)
    def write():
        ent('DIMENSION', 'DIM')
        g(2, name)
        pt(10, d2)
        pt(11, ((d1[0] + d2[0]) / 2, (d1[1] + d2[1]) / 2))
        g(70, 0)
        g(1, '')
        pt(13, p1)
        pt(14, p2)
        g(50, 0.0 if horizontal else 90.0)
    dims.append((name, draw, write))


def add_diameter(c, r, deg):
    name = f'*D{len(dims) + 1}'
    a = math.radians(deg)
    ux, uy = math.cos(a), math.sin(a)
    p = (c[0] + ux * r, c[1] + uy * r)
    q = (c[0] - ux * r, c[1] - uy * r)
    def draw(layer):
        line(q, p, layer)
        arrow(p, ux, uy, layer)
        arrow(q, -ux, -uy, layer)
        text((c[0] + ux * r * 0.45 - uy * 1.5, c[1] + uy * r * 0.45 + ux * 1.5), TXT, f'%%c{2 * r:g}', layer, center=True, angle=deg)
    def write():
        ent('DIMENSION', 'DIM')
        g(2, name)
        pt(10, p)
        pt(11, (c[0] + ux * r * 0.45, c[1] + uy * r * 0.45))
        g(70, 3)
        g(1, '')
        pt(15, q)
        g(40, 0.0)
    dims.append((name, draw, write))


add_linear((0.0, R), (W, R), True, -15.0)          # 전체 가로 120
add_linear((W - R, 0.0), (W - R, H), False, W + 15)  # 전체 세로 80
add_linear(HOLES[3], HOLES[2], True, H + 12)        # 볼트 구멍 간격 90
add_linear(HOLES[1], HOLES[2], False, W + 7)        # 볼트 구멍 간격 50
add_diameter((CX, CY), BORE, 45.0)                  # 가운데 구멍 지름 40

# ---------- 머리말 ----------
g(0, 'SECTION'); g(2, 'HEADER')
g(9, '$ACADVER'); g(1, 'AC1009')
g(9, '$DWGCODEPAGE'); g(3, 'ANSI_949')
g(9, '$INSUNITS'); g(70, 4)
g(9, '$EXTMIN'); pt(10, (-20.0, -50.0))
g(9, '$EXTMAX'); pt(10, (150.0, 100.0))
g(9, '$LTSCALE'); g(40, 0.5)
g(0, 'ENDSEC')

# ---------- 표: 선 종류, 레이어, 글자 모양 ----------
g(0, 'SECTION'); g(2, 'TABLES')
LTYPES = [('CONTINUOUS', 'Solid line', []), ('CENTER', 'Center ____ _ ____ _', [12.0, -3.0, 2.0, -3.0]), ('HIDDEN', 'Hidden __ __ __', [4.0, -2.0])]
g(0, 'TABLE'); g(2, 'LTYPE'); g(70, len(LTYPES))
for name, desc, dash in LTYPES:
    g(0, 'LTYPE'); g(2, name); g(70, 0); g(3, desc); g(72, 65); g(73, len(dash)); g(40, float(sum(abs(d) for d in dash)))
    for d in dash:
        g(49, d)
g(0, 'ENDTAB')
LAYERS = [('0', 7, 'CONTINUOUS'), ('OUTLINE', 7, 'CONTINUOUS'), ('CENTER', 1, 'CENTER'), ('HIDDEN', 2, 'HIDDEN'), ('DIM', 4, 'CONTINUOUS'), ('TEXT', 3, 'CONTINUOUS')]
g(0, 'TABLE'); g(2, 'LAYER'); g(70, len(LAYERS))
for name, color, lt in LAYERS:
    g(0, 'LAYER'); g(2, name); g(70, 0); g(62, color); g(6, lt)
g(0, 'ENDTAB')
g(0, 'TABLE'); g(2, 'STYLE'); g(70, 2)
for name, font in (('STANDARD', 'txt'), ('HANGUL', 'malgun.ttf')):
    g(0, 'STYLE'); g(2, name); g(70, 0); g(40, 0.0); g(41, 1.0); g(50, 0.0); g(71, 0); g(42, 2.5); g(3, font); g(4, '')
g(0, 'ENDTAB')
g(0, 'ENDSEC')

# ---------- 블록: 볼트 구멍, 치수 ----------
g(0, 'SECTION'); g(2, 'BLOCKS')
g(0, 'BLOCK'); g(8, '0'); g(2, 'BOLT_HOLE'); g(70, 0); pt(10, (0.0, 0.0)); g(3, 'BOLT_HOLE')
circle((0.0, 0.0), 5.0, '0')  # 0 레이어: 삽입한 레이어를 따름
line((-8.0, 0.0), (8.0, 0.0), 'CENTER')
line((0.0, -8.0), (0.0, 8.0), 'CENTER')
g(0, 'ENDBLK'); g(8, '0')
for name, draw, _ in dims:
    g(0, 'BLOCK'); g(8, '0'); g(2, name); g(70, 1); pt(10, (0.0, 0.0)); g(3, name)
    draw('DIM')
    g(0, 'ENDBLK'); g(8, '0')
g(0, 'ENDSEC')

# ---------- 도형 ----------
g(0, 'SECTION'); g(2, 'ENTITIES')
# 외곽: 모서리 R10 둥근 판 (볼록값 있는 연속선)
outline = [(R, 0.0), (W - R, 0.0), (W, R), (W, H - R), (W - R, H), (R, H), (0.0, H - R), (0.0, R)]
polyline(outline, [0, B90, 0, B90, 0, B90, 0, B90], True, 'OUTLINE')
# 가운데 구멍과 뒷면 자리파기(숨은선)
circle((CX, CY), BORE, 'OUTLINE')
circle((CX, CY), 28.0, 'HIDDEN')
# 키 홈: 구멍 위쪽에 폭 8 깊이 4
line((CX - 4, CY + math.sqrt(BORE ** 2 - 16)), (CX - 4, CY + BORE + 4), 'OUTLINE')
line((CX - 4, CY + BORE + 4), (CX + 4, CY + BORE + 4), 'OUTLINE')
line((CX + 4, CY + BORE + 4), (CX + 4, CY + math.sqrt(BORE ** 2 - 16)), 'OUTLINE')
# 중심선과 볼트 구멍 피치원(호)
line((-8.0, CY), (W + 8, CY), 'CENTER')
line((CX, -8.0), (CX, H + 8), 'CENTER')
arc((CX, CY), 34.0, 200.0, 340.0, 'CENTER')
# 볼트 구멍 4개 (블록 삽입)
for p in HOLES:
    g(0, 'INSERT'); g(8, 'OUTLINE'); g(2, 'BOLT_HOLE'); pt(10, p)
# 치수
for _, _, write in dims:
    write()
# 글자 (한글), 색을 따로 준 글자 하나
text((0.0, -32.0), 5.0, '샘플 플랜지 (AngelCAD DXF 시험용)', 'TEXT')
text((0.0, -41.0), 3.5, '재질: SS400   두께: 10   구멍 4-%%c10 관통', 'TEXT', color=1)
text((W - 30, H - 6.0), 2.5, '뒷면 자리파기 %%c56', 'HIDDEN')
g(0, 'ENDSEC')
g(0, 'EOF')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w', encoding='cp949', newline='\r\n') as f:
    f.write('\n'.join(L) + '\n')
print(os.path.abspath(OUT))
