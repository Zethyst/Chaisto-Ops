#!/usr/bin/env python3
"""
Generates every app-icon asset for Shree Ram Hardware from code — no binary
design source to keep in sync.

The mark is a crossed hammer and spanner in cream on the brand amber gradient:
the universal shopfront symbol for a hardware store, and simple enough to stay
readable at the 48px launcher size.

Run:  python3 scripts/generate_icons.py
"""
import math
import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Brand amber, matching COLORS.primary / primaryDark in src/constants/index.ts.
GRADIENT_TOP = (224, 167, 92)      # #E0A75C
GRADIENT_BOTTOM = (138, 92, 25)    # #8A5C19
CREAM = (255, 248, 236, 255)       # #FFF8EC

S = 2048                           # master render size; everything downscales from here
U = S / 1024.0                     # one design unit (the glyph is drawn on a 1024 grid)


def u(v):
    return v * U


# ---------------------------------------------------------------- geometry ---

def rotate(points, degrees, cx, cy):
    r = math.radians(degrees)
    cos, sin = math.cos(r), math.sin(r)
    return [
        ((x - cx) * cos - (y - cy) * sin + cx, (x - cx) * sin + (y - cy) * cos + cy)
        for x, y in points
    ]


def rect_pts(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def circle_pts(cx, cy, r, steps=96):
    return [
        (cx + r * math.cos(2 * math.pi * i / steps), cy + r * math.sin(2 * math.pi * i / steps))
        for i in range(steps)
    ]


def tapered(x0, y0, x1, y1, top_w, bottom_w):
    """A vertical bar that narrows from `bottom_w` at y1 to `top_w` at y0."""
    return [(x0 - 0, y0), (x1, y0), (x1 + (bottom_w - top_w) / 2, y1),
            (x0 - (bottom_w - top_w) / 2, y1)]


# ------------------------------------------------------------------ glyphs ---

def spanner_mask(size, expand=0):
    """Combination spanner: open jaw at one end, ring at the other."""
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)
    sc = size / S
    cx = cy = size / 2
    ang = -38

    def put(pts, value=255):
        d.polygon([(x * sc, y * sc) for x, y in rotate(pts, ang, cx / sc, cy / sc)],
                  fill=value, outline=value if expand else None,
                  width=int(expand * sc) if expand else 0)

    # Handle, slightly waisted in the middle like a real spanner.
    put(rect_pts(cx / sc - u(44), cy / sc - u(250), cx / sc + u(44), cy / sc + u(255)))
    # Open-jaw head.
    put(circle_pts(cx / sc, cy / sc - u(300), u(118)))
    # Ring head.
    put(circle_pts(cx / sc, cy / sc + u(300), u(104)))

    # Punch the openings out of both heads (never dilated — the holes stay holes).
    hole = ImageDraw.Draw(m)

    def cut(pts):
        hole.polygon([(x * sc, y * sc) for x, y in rotate(pts, ang, cx / sc, cy / sc)], fill=0)

    cut(circle_pts(cx / sc, cy / sc - u(300), u(58)))
    # Jaw opening: a slot from the hole out through the top of the head.
    cut(rect_pts(cx / sc - u(50), cy / sc - u(470), cx / sc + u(50), cy / sc - u(300)))
    cut(circle_pts(cx / sc, cy / sc + u(300), u(54)))
    return m


def hammer_mask(size, expand=0):
    """Claw hammer, crossed the other way."""
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)
    sc = size / S
    cx = cy = size / 2
    ang = 42
    X, Y = cx / sc, cy / sc

    def put(pts):
        d.polygon([(x * sc, y * sc) for x, y in rotate(pts, ang, X, Y)],
                  fill=255, outline=255 if expand else None,
                  width=int(expand * sc) if expand else 0)

    # Handle: wider at the grip, tapering towards the head.
    put(tapered(X - u(38), Y - u(230), X + u(38), Y + u(360), u(76), u(108)))
    # Neck joining handle to head.
    put(rect_pts(X - u(60), Y - u(300), X + u(60), Y - u(210)))
    # Head: chamfered bar, flared striking face on the right, claw on the left.
    put([
        (X - u(150), Y - u(342)), (X + u(130), Y - u(342)), (X + u(182), Y - u(300)),
        (X + u(182), Y - u(250)), (X + u(130), Y - u(208)), (X - u(150), Y - u(208)),
        (X - u(214), Y - u(246)), (X - u(214), Y - u(304)),
    ])

    # Claw: one circle bitten out of the underside of the left end leaves the
    # downward hook. Cut last and never dilated, so the halo pass keeps it.
    cut = ImageDraw.Draw(m)
    cut.polygon([(x * sc, y * sc) for x, y in rotate(
        circle_pts(X - u(286), Y - u(188), u(132)), ang, X, Y)], fill=0)
    return m


def glyph_mask(size):
    """Both tools, with the hammer floated clear of the spanner by a hairline gap."""
    spanner = spanner_mask(size)
    hammer = hammer_mask(size)
    halo = hammer_mask(size, expand=34)

    mask = Image.new('L', (size, size), 0)
    mask.paste(spanner, (0, 0), spanner)
    # Knock the halo out of the spanner so the crossing reads as two objects.
    mask.paste(0, (0, 0), halo)
    mask.paste(255, (0, 0), hammer)
    return mask


# -------------------------------------------------------------- composites ---

def gradient(size):
    strip = Image.new('RGB', (1, size))
    px = strip.load()
    for y in range(size):
        t = y / max(1, size - 1)
        # Eased so the lighter top half gets more room.
        t = t ** 0.88
        px[0, y] = tuple(
            round(a + (b - a) * t) for a, b in zip(GRADIENT_TOP, GRADIENT_BOTTOM)
        )
    return strip.resize((size, size), Image.BILINEAR).convert('RGBA')


def rounded_mask(size, radius_ratio=0.225):
    m = Image.new('L', (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle(
        [0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=255)
    return m


def circle_mask(size):
    m = Image.new('L', (size, size), 0)
    ImageDraw.Draw(m).ellipse([0, 0, size - 1, size - 1], fill=255)
    return m


def master(shape=None, glyph_scale=0.70):
    """Full icon at master resolution. `shape` masks the outside (None = full bleed)."""
    img = gradient(S)

    g = glyph_mask(S)
    inner = int(S * glyph_scale)
    g = g.resize((inner, inner), Image.LANCZOS)
    off = (S - inner) // 2
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    layer.paste(CREAM, (off, off), g)
    img = Image.alpha_composite(img, layer)

    if shape is not None:
        out = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        out.paste(img, (0, 0), shape(S))
        img = out
    return img


def glyph_only(size, color=(255, 255, 255, 255), scale=0.88):
    """White silhouette on transparency — Android notification icons."""
    inner = int(S * scale)
    g = glyph_mask(S).resize((inner, inner), Image.LANCZOS)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    img.paste(color, ((S - inner) // 2, (S - inner) // 2), g)
    return img.resize((size, size), Image.LANCZOS)


def save(img, path, size):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.resize((size, size), Image.LANCZOS).save(path, 'PNG', optimize=True)
    print(f'  {os.path.relpath(path, ROOT)}  {size}x{size}')


# ------------------------------------------------------------------- build ---

ANDROID_DENSITIES = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
NOTIFICATION_DENSITIES = {'mdpi': 24, 'hdpi': 36, 'xhdpi': 48, 'xxhdpi': 72, 'xxxhdpi': 96}
# Every filename referenced by ios/<app>/Images.xcassets/AppIcon.appiconset/Contents.json
IOS_SIZES = [16, 20, 29, 32, 40, 48, 50, 55, 57, 58, 60, 64, 66, 72, 76, 80, 87, 88,
             92, 100, 102, 108, 114, 120, 128, 144, 152, 167, 172, 180, 196, 216,
             234, 258, 256, 512, 1024]


def main():
    res = os.path.join(ROOT, 'android/app/src/main/res')
    ios_icons = os.path.join(ROOT, 'ios/chaisto/Images.xcassets/AppIcon.appiconset')

    print('Android launcher icons')
    rounded = master(shape=rounded_mask)
    circular = master(shape=circle_mask)
    for density, size in ANDROID_DENSITIES.items():
        save(rounded, os.path.join(res, f'mipmap-{density}/ic_launcher.png'), size)
        save(circular, os.path.join(res, f'mipmap-{density}/ic_launcher_round.png'), size)

    print('Android adaptive foreground (108dp canvas, 72dp safe zone)')
    # The glyph has to live inside the middle 2/3 or the launcher mask crops it.
    fg = glyph_only(S, color=CREAM, scale=0.62)
    for density, size in ANDROID_DENSITIES.items():
        save(fg, os.path.join(res, f'mipmap-{density}/ic_launcher_foreground.png'),
             round(size * 108 / 48))

    print('Android notification icon (white silhouette)')
    silhouette = glyph_only(S, color=(255, 255, 255, 255), scale=0.9)
    for density, size in NOTIFICATION_DENSITIES.items():
        save(silhouette, os.path.join(res, f'drawable-{density}/ic_notification.png'), size)

    print('iOS app icon (full bleed — iOS applies its own mask)')
    square = master(shape=None)
    for size in IOS_SIZES:
        save(square, os.path.join(ios_icons, f'{size}.png'), size)

    print('In-app logo mark')
    save(rounded, os.path.join(ROOT, 'src/assets/app_icon.png'), 512)

    print('\nDone.')


if __name__ == '__main__':
    main()
