# Angel 시리즈(BtFileSync, MyMemo) 아이콘을 바탕으로 AngelCAD 아이콘을 만드는 스크립트: python scripts/make-angel-icon.py
# 원본 캐릭터 그림에서 옆 그림(파일, 폴더, 와이파이 등)을 지우고 CAD 그림(컴퍼스, 삼각자, 자, 톱니 등)으로 바꾼 뒤
# 빛나는 색을 하늘색에서 호박색으로 바꿔 다른 앱과 구분되게 함. 결과는 public/ 과 D:/Tool/AngelBrand/ 에 저장
import colorsys
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = 'D:/Tool/BtFileSync/assets/angel-bt-icon.png'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
BRAND = 'D:/Tool/AngelBrand'
S = 1024  # 작업 크기 (원본 512 의 2배, 좌표는 512 기준으로 적고 K 를 곱함)
K = S / 512

ACCENT = (255, 196, 92)   # 호박색 빛
CORE = (255, 244, 214)    # 빛의 가운데 (밝은 크림색)


def coons_fill(a: np.ndarray, soft: np.ndarray, x0, y0, x1, y1):
    """사각형 안을 테두리 색으로 부드럽게 채움 (배경의 옆 그림 지우기). 테두리 색은 흐리게 한 그림(soft)에서 가져와 줄무늬를 막음"""
    x0, y0, x1, y1 = [int(v * K) for v in (x0, y0, x1, y1)]
    top, bot = soft[y0, x0:x1 + 1].astype(float), soft[y1, x0:x1 + 1].astype(float)
    lef, rig = soft[y0:y1 + 1, x0].astype(float), soft[y0:y1 + 1, x1].astype(float)
    h, w = y1 - y0, x1 - x0
    v = np.linspace(0, 1, h + 1)[:, None, None]
    u = np.linspace(0, 1, w + 1)[None, :, None]
    c00, c10, c01, c11 = soft[y0, x0].astype(float), soft[y0, x1].astype(float), soft[y1, x0].astype(float), soft[y1, x1].astype(float)
    patch = (1 - v) * top[None] + v * bot[None] + (1 - u) * lef[:, None] + u * rig[:, None] \
        - ((1 - u) * (1 - v) * c00 + u * (1 - v) * c10 + (1 - u) * v * c01 + u * v * c11)
    # 원래 배경의 잔무늬 느낌을 살리려고 아주 약한 잡음을 더함
    noise = np.random.default_rng(1).normal(0, 1.6, patch.shape[:2])[..., None] * np.array([1, 1, 1, 0])
    a[y0:y1 + 1, x0:x1 + 1] = np.clip(patch + noise, 0, 255).astype(np.uint8)


def recolor_glow(im: Image.Image) -> Image.Image:
    """하늘색~초록 빛(채도 높고 밝은 부분)만 호박색 쪽으로 색상을 돌림"""
    a = np.asarray(im.convert('RGBA')).astype(float) / 255
    rgb = a[..., :3]
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    hsv = np.vectorize(colorsys.rgb_to_hsv, otypes=[float, float, float])
    h, s, v = hsv(rgb[..., 0], rgb[..., 1], rgb[..., 2])
    # 하늘색·민트(약 150~210도) 이면서 어느 정도 채도/밝기가 있는 곳
    w = np.clip((sat - 0.12) / 0.15, 0, 1) * np.clip((v - 0.6) / 0.12, 0, 1)
    w *= ((h * 360 > 140) & (h * 360 < 215)).astype(float)
    nh = (h - (150 / 360)) % 1.0  # 약 180도 → 30도(호박색)
    r2, g2, b2 = np.vectorize(colorsys.hsv_to_rgb, otypes=[float, float, float])(nh, np.minimum(1, s * 1.05), v)
    out = rgb * (1 - w[..., None]) + np.stack([r2, g2, b2], -1) * w[..., None]
    a[..., :3] = out
    return Image.fromarray((a * 255).astype(np.uint8), 'RGBA')


def glow_layer(draw_fn, blur=6):
    """선 그림에 빛 번짐을 더한 층"""
    base = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(base)
    draw_fn(d, ACCENT, 7)
    glow = base.filter(ImageFilter.GaussianBlur(blur * K / 2))
    core = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(core), CORE, 3)
    out = Image.alpha_composite(glow, glow)
    out = Image.alpha_composite(out, base)
    return Image.alpha_composite(out, core)


P = lambda x, y: (x * K, y * K)


def doodles(d: ImageDraw.ImageDraw, col, wd):
    w = int(wd * K / 2)
    L = lambda *pts: d.line([P(*p) for p in pts], fill=col, width=w, joint='curve')
    # 왼쪽: 삼각자 (파일 그림 자리)
    L((66, 278), (66, 232), (108, 278), (66, 278))
    L((74, 268), (74, 254), (88, 268), (74, 268))
    # 오른쪽: 육면체 와이어프레임 (폴더 자리)
    a, b, c, dd = (404, 248), (432, 248), (432, 276), (404, 276)
    o = (12, -12)
    sh = lambda p: (p[0] + o[0], p[1] + o[1])
    L(a, b, c, dd, a)
    L(sh(a), sh(b), sh(c))
    L(a, sh(a)); L(b, sh(b)); L(c, sh(c))
    # 왼쪽 위: 원과 중심선 (회로 자리)
    d.ellipse([P(140, 128), P(168, 156)], outline=col, width=w)
    L((134, 142), (174, 142)); L((154, 122), (154, 162))
    # 오른쪽 위: 컴퍼스 (와이파이 자리)
    L((368, 122), (354, 156)); L((368, 122), (382, 156))
    d.ellipse([P(364, 116), P(372, 124)], outline=col, width=w)
    d.arc([P(346, 140), P(390, 172)], 200, 340, fill=col, width=w)
    # 왼쪽 아래: 치수선 |<- ->| (와이파이 자리)
    L((150, 360), (150, 386)); L((186, 360), (186, 386)); L((150, 373), (186, 373))
    L((150, 373), (158, 368)); L((150, 373), (158, 378)); L((186, 373), (178, 368)); L((186, 373), (178, 378))
    # 오른쪽 아래: 톱니바퀴 (그래프 자리)
    cx, cy, r = 344, 368, 11
    d.ellipse([P(cx - r, cy - r), P(cx + r, cy + r)], outline=col, width=w)
    d.ellipse([P(cx - 4, cy - 4), P(cx + 4, cy + 4)], outline=col, width=w)
    for k in range(8):
        t = k * math.pi / 4
        L((cx + math.cos(t) * r, cy + math.sin(t) * r), (cx + math.cos(t) * (r + 6), cy + math.sin(t) * (r + 6)))
    # 오른쪽: 자 (화살표 자리)
    L((378, 338), (414, 338), (414, 352), (378, 352), (378, 338))
    for k, x in enumerate(range(382, 412, 5)):
        L((x, 338), (x, 343 if k % 2 else 346))


def held(d: ImageDraw.ImageDraw, col, wd):
    """가운데: 손에 든 설계도 판 위의 부품 그림 (블루투스 자리)"""
    w = int(wd * K / 2)
    L = lambda *pts: d.line([P(*p) for p in pts], fill=col, width=w, joint='curve')
    d.rounded_rectangle([P(262, 268), P(326, 342)], radius=6 * K, outline=col, width=w)
    d.ellipse([P(280, 286), P(308, 314)], outline=col, width=w)
    L((274, 300), (314, 300)); L((294, 280), (294, 320))
    L((276, 330), (312, 330)); L((276, 326), (276, 334)); L((312, 326), (312, 334))


def main():
    im = Image.open(SRC).convert('RGBA').resize((S, S), Image.LANCZOS)
    a = np.array(im)
    soft = np.array(im.filter(ImageFilter.GaussianBlur(5 * K)))
    for box in [(54, 224, 112, 286), (394, 222, 466, 284), (340, 114, 398, 164), (128, 116, 178, 168),
                (140, 350, 194, 394), (322, 344, 370, 392), (370, 324, 420, 366)]:
        coons_fill(a, soft, *box)
    im = recolor_glow(Image.fromarray(a, 'RGBA'))
    # 블루투스 표시를 가리는 반투명 판
    panel = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(panel).rounded_rectangle([P(258, 264), P(330, 346)], radius=8 * K, fill=(78, 60, 38, 225))
    im = Image.alpha_composite(im, panel.filter(ImageFilter.GaussianBlur(1.5 * K)))
    im = Image.alpha_composite(im, glow_layer(doodles))
    im = Image.alpha_composite(im, glow_layer(held, blur=8))

    os.makedirs(BRAND, exist_ok=True)
    pub = os.path.join(ROOT, 'public')
    big = im.resize((512, 512), Image.LANCZOS)
    big.save(os.path.join(BRAND, 'angelcad-icon-512.png'))
    big.save(os.path.join(pub, 'angel-icon-512.png'))
    im.resize((192, 192), Image.LANCZOS).save(os.path.join(pub, 'angel-icon-192.png'))
    im.resize((180, 180), Image.LANCZOS).save(os.path.join(pub, 'angel-apple-touch-icon.png'))
    im.resize((32, 32), Image.LANCZOS).save(os.path.join(pub, 'angel-favicon-32.png'))
    # 마스크용: 테두리 없이 가운데 그림만 크게 (안전 영역 80%)
    inner = big.crop((40, 40, 472, 472)).resize((512, 512), Image.LANCZOS)
    inner.save(os.path.join(pub, 'angel-icon-maskable-512.png'))
    sizes = [16, 24, 32, 48, 64, 128, 256]
    big.save(os.path.join(BRAND, 'angelcad.ico'), format='ICO', sizes=[(s, s) for s in sizes])
    print('ok')


if __name__ == '__main__':
    sys.exit(main())
