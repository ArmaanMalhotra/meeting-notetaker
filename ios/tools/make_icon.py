"""Draws the placeholder app icon (1024x1024, opaque RGB PNG) with only the standard library.
Replace App/Assets.xcassets/AppIcon.appiconset/AppIcon.png with a real design once the app has a name."""
import math, struct, sys, zlib

N = 1024
def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
TOP, BOT = (255, 159, 67), (238, 82, 83)          # warm orange → coral
PAPER, LINE, INK = (255, 250, 240), (226, 214, 196), (238, 82, 83)

def in_round_rect(x, y, x0, y0, x1, y1, r):
    if x < x0 or x > x1 or y < y0 or y > y1: return False
    cx = min(max(x, x0 + r), x1 - r); cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r

def sparkle(x, y, cx, cy, s):
    dx, dy = abs(x - cx) / s, abs(y - cy) / s
    return dx ** 0.5 + dy ** 0.5 <= 1.0           # 4-point astroid star

rows = []
for y in range(N):
    row = bytearray([0])
    bg = lerp(TOP, BOT, y / (N - 1))
    for x in range(N):
        c = bg
        if in_round_rect(x, y, 262, 212, 762, 832, 56):
            c = PAPER
            for ly in (402, 492, 582, 672):
                if ly <= y <= ly + 14 and 332 <= x <= (692 if ly != 672 else 552):
                    c = LINE
            if in_round_rect(x, y, 332, 300, 600, 330, 15):
                c = INK
        if sparkle(x, y, 720, 250, 120):
            c = (255, 255, 255)
        row += bytes(c)
    rows.append(bytes(row))

def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", N, N, 8, 2, 0, 0, 0)) \
    + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
open(sys.argv[1], "wb").write(png)
