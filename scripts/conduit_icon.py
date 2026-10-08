#!/usr/bin/env python3
"""Draw the Conduit app icon.

The glyph is the app's whole idea in one mark: traffic arrives on one path and
the rule engine splits it — one branch proxied (accent), one branch direct
(muted). Run it after changing the palette:

    python3 scripts/conduit_icon.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

SIZE = 1024
OUT = Path(__file__).resolve().parents[1] / "apps/ios-conduit/Conduit/Resources/Assets.xcassets/AppIcon.appiconset/icon-1024.png"

BACKGROUND_TOP = (18, 24, 44)
BACKGROUND_BOTTOM = (9, 11, 22)
ACCENT = (60, 200, 170)
ACCENT_ALT = (82, 128, 255)
MUTED = (118, 126, 148)


def vertical_gradient(size, top, bottom):
    image = Image.new("RGB", (1, size), top)
    draw = ImageDraw.Draw(image)
    for y in range(size):
        t = y / max(1, size - 1)
        draw.point((0, y), fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))
    return image.resize((size, size))


def rounded_line(draw, points, width, fill):
    draw.line(points, fill=fill, width=width, joint="curve")
    radius = width // 2
    for x, y in (points[0], points[-1]):
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=fill)


def main():
    image = vertical_gradient(SIZE, BACKGROUND_TOP, BACKGROUND_BOTTOM)
    draw = ImageDraw.Draw(image, "RGBA")

    # A soft accent bloom behind the mark.
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((180, 150, 860, 830), fill=ACCENT_ALT + (46,))
    image = Image.alpha_composite(image.convert("RGBA"), glow.filter(ImageFilter.GaussianBlur(120)))
    draw = ImageDraw.Draw(image, "RGBA")

    stroke = 74
    junction = (470, 512)

    # The inbound path.
    rounded_line(draw, [(196, 512), junction], stroke, (236, 240, 250, 255))

    # The proxied branch, curving up and away.
    rounded_line(draw, [junction, (628, 512), (700, 440), (700, 300), (828, 300)], stroke, ACCENT + (255,))

    # The direct branch, continuing down.
    rounded_line(draw, [junction, (628, 512), (700, 584), (700, 724), (828, 724)], stroke, MUTED + (255,))

    # The decision point itself.
    radius = 66
    draw.ellipse((junction[0] - radius, junction[1] - radius, junction[0] + radius, junction[1] + radius),
                 fill=(12, 16, 30, 255), outline=ACCENT_ALT + (255,), width=18)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    image.convert("RGB").save(OUT)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
