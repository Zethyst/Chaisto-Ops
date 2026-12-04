#!/usr/bin/env python3
# SUPERSEDED by scripts/build_icons_from_art.py, which cuts the icon set from
# the brass SRH artwork in assets/brand/. Running this would draw the old
# code-generated hammer over it. Kept because it is the only record of how
# that mark was constructed.
"""
Generates every app-icon asset for Shri Ram Hardware from code — no binary
design source to keep in sync.

The mark is an upright claw hammer: a steel head over a two-tone handle, blue
at the collar and red down the grip, standing on a soft grey field. Modelled
with gradients rather than flat fill so it reads as a moulded object the way
the current crop of 3D tool icons do, and kept to one silhouette so it still
resolves at the 48px launcher size.

Run:  python3 scripts/generate_icons.py
"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Soft grey field, so the tool itself carries the colour.
BG_TOP = (240, 243, 245)
BG_BOTTOM = (202, 209, 216)

# Steel head: a bright top bevel falling to a shaded underside.
STEEL_LIGHT = (233, 237, 241)
STEEL_MID = (183, 191, 199)
STEEL_DARK = (131, 141, 151)

# Handle. The collar is blue, the grip red, as on the reference.
BLUE_MID = (58, 121, 190)
BLUE_EDGE = (28, 72, 125)
RED_MID = (218, 88, 55)
RED_EDGE = (155, 48, 26)

CREAM = (255, 255, 255, 255)       # silhouette colour for notification icons

S = 2048                           # master render size; everything downscales from here
U = S / 1024.0                     # one design unit (the glyph is drawn on a 1024 grid)


def u(v):
    return v * U


# ---------------------------------------------------------------- geometry ---

def circle_pts(cx, cy, r, steps=96):
    return [(cx + r * math.cos(2 * math.pi * i / steps),
             cy + r * math.sin(2 * math.pi * i / steps)) for i in range(steps)]


def poly(size, pts, fill=255):
    """Draw a polygon given on the 1024 grid onto an `size` mask."""
    sc = size / S
    return [(u(x) * sc, u(y) * sc) for x, y in pts]


# ------------------------------------------------------------------ glyphs ---
#
# All coordinates below are on a 1024x1024 design grid, centre (512, 512),
# hammer upright: head across the top, handle hanging straight down.

def face_mask(size):
    """The striking face: a flared block on the right, lighter than the bar."""
    m = Image.new('L', (size, size), 0)
    ImageDraw.Draw(m).polygon(poly(size, [
        (592, 240), (666, 226), (666, 418), (592, 404),
    ]), fill=255)
    return m


def head_mask(size):
    """Steel head — solid bar, flared face right, claw hooking down the left."""
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)

    # Main bar. Rectangular and deep, so it reads as a solid lump of steel and
    # keeps a flat underside — a circle cut here is what thinned it before.
    d.polygon(poly(size, [(396, 240), (600, 240), (600, 404), (396, 404)]), fill=255)

    # Claw, traced as one outline: along the top, down the right, then the
    # concave inner face sweeping to the tip, round the tip and back up the
    # outer edge. Drawn explicitly rather than cut from a circle so the curve
    # stays on the claw and never bites into the bar above it.
    d.polygon(poly(size, [
        (420, 240), (420, 404),
        (398, 442), (372, 480), (352, 518), (344, 558),
        (300, 562), (266, 500), (252, 422), (266, 342), (304, 288),
    ]), fill=255)

    # The split that makes it a claw rather than a spike.
    d.polygon(poly(size, [(298, 476), (320, 472), (330, 552), (308, 556)]), fill=0)

    m.paste(255, (0, 0), face_mask(size))
    return m


def handle_masks(size):
    """Collar and grip as separate masks so each can take its own colour."""
    sc = size / S

    def box(y0, y1, x0, x1, radius=0, bottom_round=False):
        m = Image.new('L', (size, size), 0)
        d = ImageDraw.Draw(m)
        xy = [u(x0) * sc, u(y0) * sc, u(x1) * sc, u(y1) * sc]
        if radius:
            d.rounded_rectangle(xy, radius=u(radius) * sc, fill=255)
            if not bottom_round:          # square the top back off
                d.rectangle([xy[0], xy[1], xy[2], xy[1] + u(radius) * sc], fill=255)
        else:
            d.rectangle(xy, fill=255)
        return m

    # Collar runs up under the head so there is no seam where they meet.
    collar = box(376, 590, 470, 556)
    # Grip widens very slightly towards the bottom and is rounded off.
    grip = box(582, 876, 464, 562, radius=30, bottom_round=True)
    return collar, grip


def glyph_mask(size):
    """The whole hammer as one silhouette — used for shadows and mono icons."""
    m = head_mask(size)
    collar, grip = handle_masks(size)
    m.paste(255, (0, 0), collar)
    m.paste(255, (0, 0), grip)
    return m


# -------------------------------------------------------------- composites ---

def vgrad(size, top, bottom, ease=1.0):
    strip = Image.new('RGB', (1, size))
    px = strip.load()
    for y in range(size):
        t = (y / max(1, size - 1)) ** ease
        px[0, y] = tuple(round(a + (b - a) * t) for a, b in zip(top, bottom))
    return strip.resize((size, size), Image.BILINEAR).convert('RGBA')


def cylinder(size, mid, edge, x0, x1, power=1.5):
    """Left-to-right shading that makes a straight shaft read as round.

    x0/x1 are the shaft's edges on the 1024 grid, so the highlight sits on the
    shaft itself rather than in the middle of the canvas.
    """
    strip = Image.new('RGB', (size, 1))
    px = strip.load()
    a, b = u(x0) * size / S, u(x1) * size / S
    for x in range(size):
        t = 0.0 if b <= a else (x - a) / (b - a)
        t = min(1.0, max(0.0, t))
        # Highlight a third of the way in, as a light from the upper left gives.
        d = abs(t - 0.34) / 0.66
        px[x, 0] = tuple(round(m + (e - m) * (d ** power)) for m, e in zip(mid, edge))
    return strip.resize((size, size), Image.BILINEAR).convert('RGBA')


def hammer(size):
    """The hammer, shaded, on transparency."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))

    head = head_mask(size)
    collar, grip = handle_masks(size)

    # Contact shadow first, so the tool sits on the field rather than floating.
    shadow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    shadow.paste((90, 102, 115, 110), (0, 0), glyph_mask(size))
    shadow = shadow.filter(ImageFilter.GaussianBlur(size * 0.016))
    img = Image.alpha_composite(
        img, shadow.transform(shadow.size, Image.AFFINE,
                              (1, 0, -size * 0.008, 0, 1, -size * 0.012)))

    img.paste(vgrad(size, STEEL_LIGHT, STEEL_DARK, ease=0.75), (0, 0), head)
    img.paste(vgrad(size, (247, 249, 251), STEEL_MID, ease=0.75), (0, 0), face_mask(size))
    img.paste(cylinder(size, BLUE_MID, BLUE_EDGE, 470, 556), (0, 0), collar)
    img.paste(cylinder(size, RED_MID, RED_EDGE, 462, 562), (0, 0), grip)

    # A bright bevel along the top of the head, which is what sells the metal.
    bevel = Image.new('L', (size, size), 0)
    ImageDraw.Draw(bevel).polygon(
        poly(size, [(338, 262), (666, 230), (666, 252), (340, 284)]), fill=255)
    lit = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    lit.paste((255, 255, 255, 115), (0, 0), bevel)
    img = Image.alpha_composite(img, lit.filter(ImageFilter.GaussianBlur(size * 0.008)))
    return img


def rounded_mask(size, radius_ratio=0.225):
    m = Image.new('L', (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle(
        [0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=255)
    return m


def circle_mask(size):
    m = Image.new('L', (size, size), 0)
    ImageDraw.Draw(m).ellipse([0, 0, size - 1, size - 1], fill=255)
    return m


def master(shape=None, glyph_scale=0.84):
    """Full icon at master resolution. `shape` masks the outside (None = full bleed)."""
    img = vgrad(S, BG_TOP, BG_BOTTOM, ease=0.9)

    inner = int(S * glyph_scale)
    g = hammer(S).resize((inner, inner), Image.LANCZOS)
    off = (S - inner) // 2
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    layer.paste(g, (off, off))
    img = Image.alpha_composite(img, layer)

    if shape is not None:
        out = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        out.paste(img, (0, 0), shape(S))
        img = out
    return img


def glyph_only(size, color=CREAM, scale=0.88):
    """Flat silhouette on transparency — Android notification icons."""
    inner = int(S * scale)
    g = glyph_mask(S).resize((inner, inner), Image.LANCZOS)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    img.paste(color, ((S - inner) // 2, (S - inner) // 2), g)
    return img.resize((size, size), Image.LANCZOS)


def colour_glyph(size, scale=0.66):
    """Shaded hammer on transparency — the Android adaptive foreground."""
    inner = int(S * scale)
    g = hammer(S).resize((inner, inner), Image.LANCZOS)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    img.paste(g, ((S - inner) // 2, (S - inner) // 2))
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
    fg = colour_glyph(S, scale=0.60)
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
