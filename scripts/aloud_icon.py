#!/usr/bin/env python3
"""Draw the Aloud app icon.

The glyph is the app's whole idea in one mark: lines of text, with the line
being spoken lit up and carrying a sound wave out of it — highlight and audio
as the same object, which is exactly what a speech mark is. Run it after
changing the palette:

    python3 scripts/aloud_icon.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

SIZE = 1024
OUT = Path(__file__).resolve().parents[1] / "apps/ios-aloud/Aloud/Resources/Assets.xcassets/AppIcon.appiconset/icon-1024.png"

BACKGROUND_TOP = (34, 28, 22)
BACKGROUND_BOTTOM = (12, 11, 13)
ACCENT = (249, 175, 74)
TEXT = (236, 234, 229)
MUTED = (96, 96, 104)


def vertical_gradient(size, top, bottom):
    image = Image.new("RGB", (1, size), top)
    draw = ImageDraw.Draw(image)
    for y in range(size):
        t = y / max(1, size - 1)
        draw.point((0, y), fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))
    return image.resize((size, size))


def bar(draw, x, y, width, height, fill):
    draw.rounded_rectangle((x, y, x + width, y + height), radius=height / 2, fill=fill)


def main():
    image = vertical_gradient(SIZE, BACKGROUND_TOP, BACKGROUND_BOTTOM).convert("RGBA")

    # The lit line gets a bloom behind it, so the eye lands there first.
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(glow).rounded_rectangle(
        (168, 498, 700, 594), radius=48, fill=ACCENT + (110,)
    )
    image.alpha_composite(glow.filter(ImageFilter.GaussianBlur(46)))

    draw = ImageDraw.Draw(image)

    # Four lines of text; the third is the one being spoken.
    bar(draw, 190, 340, 500, 46, TEXT + (255,))
    bar(draw, 190, 436, 604, 46, MUTED + (255,))
    bar(draw, 190, 520, 386, 52, ACCENT + (255,))
    bar(draw, 190, 616, 470, 46, MUTED + (255,))

    # The spoken line leaves the page as sound. Heights stay inside the band
    # between the neighbouring lines so the mark reads as one object.
    for index, height in enumerate((70, 130, 94, 150, 104)):
        x = 626 + index * 54
        bar(draw, x, 546 - height / 2, 26, height, ACCENT + (255 if index % 2 else 190,))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    image.convert("RGB").save(OUT)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
