# -*- coding: utf-8 -*-
"""生成「文章精读」桌面应用图标：assets/icon.ico（多尺寸）、assets/icon.png（512）、assets/tray.png（32）。"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "assets")
os.makedirs(OUT, exist_ok=True)
S = 1024  # 先画大图再缩小

img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 圆角底色
bg = (168, 65, 44, 255)       # --accent #a8412c
bg2 = (140, 52, 34, 255)
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=bg)
# 内部纸张
paper = (255, 253, 249, 255)
m = int(S * 0.15)
d.rounded_rectangle([m, m, S - m, S - m], radius=int(S * 0.12), fill=paper)
# 横线（文章行）
line = (214, 205, 190, 255)
y0 = int(S * 0.27)
for i, wf in enumerate((0.52, 0.62, 0.44)):
    yy = y0 + i * int(S * 0.105)
    x1 = int(S * 0.24)
    x2 = x1 + int(S * wf * 0.62)
    d.rounded_rectangle([x1, yy, x2, yy + int(S * 0.045)], radius=int(S * 0.022), fill=line)

# 单词 "Aa" + 黄色荧光笔底
font = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", int(S * 0.33))
txt = "Aa"
tb = d.textbbox((0, 0), txt, font=font)
tw, th = tb[2] - tb[0], tb[3] - tb[1]
tx = (S - tw) // 2 - tb[0]
ty = int(S * 0.50)
# 荧光笔底条
d.rounded_rectangle([tx + tb[0] - int(S * 0.02), ty + th + int(S * 0.045) - tb[1],
                     tx + tb[0] + tw + int(S * 0.02), ty + th + int(S * 0.045) + int(S * 0.03)],
                    radius=int(S * 0.03), fill=(255, 229, 138, 255))
d.text((tx, ty), txt, font=font, fill=bg)

img.save(os.path.join(OUT, "icon.png"))

# 多尺寸 ICO
ico_sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)]
ico_path = os.path.join(OUT, "icon.ico")
img.resize((256, 256), Image.LANCZOS).save(ico_path, format="ICO", sizes=ico_sizes)

# 托盘图标（32 / 多次缩小保证清晰）
img.resize((32, 32), Image.LANCZOS).save(os.path.join(OUT, "tray.png"))
img.resize((16, 16), Image.LANCZOS).save(os.path.join(OUT, "tray16.png"))
print("icons written to", OUT)
