#!/usr/bin/env python3
"""Draw the Sing app icon (1024x1024 PNG) — a gradient tile with a mic glyph.

Pure numpy + zlib, no image libraries. Shapes are signed-distance fields so the
edges come out anti-aliased.

usage: python3 scripts/app_icon.py
"""
import os
import struct
import zlib

import numpy as np

N = 1024
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   'apps', 'ios', 'Sing', 'Resources', 'Assets.xcassets',
                   'AppIcon.appiconset', 'icon-1024.png')

y, x = np.mgrid[0:N, 0:N].astype(np.float64)


def cover(dist, softness=1.5):
    """SDF (negative inside) -> coverage in 0..1."""
    return np.clip(0.5 - dist / softness, 0.0, 1.0)


def rounded_rect(cx, cy, hw, hh, r):
    dx = np.abs(x - cx) - (hw - r)
    dy = np.abs(y - cy) - (hh - r)
    ax, ay = np.maximum(dx, 0), np.maximum(dy, 0)
    return np.hypot(ax, ay) + np.minimum(np.maximum(dx, dy), 0) - r


def ring(cx, cy, radius, thickness):
    return np.abs(np.hypot(x - cx, y - cy) - radius) - thickness / 2


def blend(base, coverage, color):
    a = coverage[..., None]
    return base * (1 - a) + np.array(color, dtype=np.float64) * a


# background: violet -> pink diagonal gradient with a soft top-left glow
t = np.clip((x + y * 1.4) / (N * 2.2), 0, 1)[..., None]
top = np.array([0.38, 0.24, 0.92])      # violet
bottom = np.array([1.00, 0.37, 0.63])   # pink
img = top * (1 - t) + bottom * t
glow = np.exp(-(((x - N * 0.24) ** 2 + (y - N * 0.2) ** 2) / (2 * (N * 0.42) ** 2)))
img = np.clip(img + glow[..., None] * 0.16, 0, 1)

WHITE = (1.0, 1.0, 1.0)
cx = N / 2

# mic capsule
img = blend(img, cover(rounded_rect(cx, N * 0.40, N * 0.105, N * 0.20, N * 0.105)), WHITE)
# pickup arc (lower half of a ring)
arc = ring(cx, N * 0.44, N * 0.215, N * 0.052)
arc = np.where(y > N * 0.44, arc, np.maximum(arc, N * 0.44 - y))
img = blend(img, cover(arc), WHITE)
# stem + base
img = blend(img, cover(rounded_rect(cx, N * 0.715, N * 0.026, N * 0.055, N * 0.026)), WHITE)
img = blend(img, cover(rounded_rect(cx, N * 0.775, N * 0.135, N * 0.028, N * 0.028)), WHITE)

# sound waves either side of the arc
for i, r in enumerate([0.30, 0.375]):
    w = ring(cx, N * 0.44, N * r, N * 0.030)
    w = np.maximum(w, np.abs(y - N * 0.44) - N * 0.13)   # keep the side sections only
    img = blend(img, cover(w) * (0.55 - 0.18 * i), WHITE)

rgb = (np.clip(img, 0, 1) * 255).astype(np.uint8)

raw = b''.join(b'\x00' + rgb[row].tobytes() for row in range(N))


def chunk(tag, data):
    return (struct.pack('>I', len(data)) + tag + data
            + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))


png = (b'\x89PNG\r\n\x1a\n'
       + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 2, 0, 0, 0))
       + chunk(b'IDAT', zlib.compress(raw, 9))
       + chunk(b'IEND', b''))

with open(OUT, 'wb') as f:
    f.write(png)
print(f'wrote {OUT}  ({len(png) / 1024:.0f} KB)')
