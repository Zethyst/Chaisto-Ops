#!/usr/bin/env python3
"""
Builds every app-icon asset from one piece of artwork.

The previous icons were drawn in code by `generate_icons.py`. This takes a
supplied image instead — the brass SRH badge — and cuts the whole set from it,
so the icon can be changed by replacing one file and running this again.

Three things it does that a plain resize does not:

  * Finds the badge in the picture. The artwork arrived centred in a grey
    field with a drop shadow under it. The badge is the only saturated thing
    in the frame, so a saturation threshold isolates it and ignores both the
    field and the shadow, which are grey.

  * Fills the corners. Cropping a rounded badge to its bounding box leaves
    grey slivers in the four corners. Those are repainted in the badge's own
    border brown, so the icon is full bleed and the platform's mask has
    something to cut into rather than cutting into the artwork.

  * Keeps iOS opaque. An App Store icon with an alpha channel is rejected at
    submission, so the iOS set is flattened; only the Android round icon and
    the adaptive foreground keep transparency, which is what they need.

Usage:  python3 scripts/build_icons_from_art.py <artwork.png>
"""
import colorsys
import json
import os
import sys
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IOS_SET = os.path.join(ROOT, 'ios/chaisto/Images.xcassets/AppIcon.appiconset')
ANDROID_RES = os.path.join(ROOT, 'android/app/src/main/res')

# Android launcher icon sizes, in px, per density bucket.
ANDROID_DENSITIES = {
    'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192,
}
# An adaptive icon is 108dp with only the middle 72dp guaranteed visible, so
# the artwork is drawn at two thirds and the rest is breathing room the
# launcher may crop to any shape it likes.
ADAPTIVE_SAFE_FRACTION = 72 / 108


def find_badge(img, saturation_cut=0.18, step=4):
    """The bounding box of the only coloured thing in the frame."""
    px = img.load()
    w, h = img.size
    xs, ys = [], []
    for y in range(0, h, step):
        for x in range(0, w, step):
            r, g, b = [v / 255 for v in px[x, y]]
            if colorsys.rgb_to_hsv(r, g, b)[1] > saturation_cut:
                xs.append(x)
                ys.append(y)
    if not xs:
        raise SystemExit('No coloured artwork found — is the image blank?')
    return min(xs), min(ys), max(xs) + step, max(ys) + step


def corner_radius(img, box, saturation_cut=0.18):
    """How far down the left edge the badge takes the full width."""
    px = img.load()
    left, top, right, bottom = box
    for dy in range(0, (bottom - top) // 2):
        y = top + dy
        for x in range(left, right):
            r, g, b = [v / 255 for v in px[x, y]]
            if colorsys.rgb_to_hsv(r, g, b)[1] > saturation_cut:
                if x - left <= 2:
                    return dy
                break
    return int((right - left) * 0.17)


def border_colour(img, box):
    """The badge's own edge, for the corners and the adaptive background."""
    px = img.load()
    left, top, right, bottom = box
    mid = (top + bottom) // 2
    return px[left + 8, mid]


def squared_badge(img):
    """The badge alone, square, corners painted in its own border colour."""
    box = find_badge(img)
    radius = corner_radius(img, box)
    brown = border_colour(img, box)

    badge = img.crop(box)
    side = max(badge.size)
    # Centre it in a square of its border colour: a non-square crop would
    # otherwise stretch when resized to the square sizes every platform wants.
    canvas = Image.new('RGB', (side, side), brown)
    canvas.paste(badge, ((side - badge.width) // 2, (side - badge.height) // 2))

    # Repaint the four corners, which still hold the grey field.
    scale = side / (box[2] - box[0])
    mask = Image.new('L', (side, side), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, side - 1, side - 1], radius=int(radius * scale), fill=255,
    )
    filled = Image.new('RGB', (side, side), brown)
    filled.paste(canvas, (0, 0), mask)
    return filled, brown


def circular(img, size):
    """The round launcher icon, masked to a circle with alpha outside."""
    art = img.resize((size, size), Image.LANCZOS).convert('RGBA')
    mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(art, (0, 0), mask)
    return out


def adaptive_foreground(img, size):
    """The badge inside the safe zone, transparent around it."""
    inner = int(size * ADAPTIVE_SAFE_FRACTION)
    art = img.resize((inner, inner), Image.LANCZOS).convert('RGBA')
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    offset = (size - inner) // 2
    out.paste(art, (offset, offset), art)
    return out


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    source = Image.open(sys.argv[1]).convert('RGB')
    badge, brown = squared_badge(source)
    print(f'badge {badge.size[0]}px square, border #{brown[0]:02X}{brown[1]:02X}{brown[2]:02X}')

    # ── iOS ──────────────────────────────────────────────────────────────────
    manifest = json.load(open(os.path.join(IOS_SET, 'Contents.json')))
    wanted = {i['filename'] for i in manifest['images'] if i.get('filename')}
    for name in sorted(wanted):
        size = int(os.path.splitext(name)[0])
        # Flattened on purpose: alpha in an app icon fails App Store validation.
        badge.resize((size, size), Image.LANCZOS).save(
            os.path.join(IOS_SET, name), 'PNG', optimize=True,
        )
    print(f'iOS: {len(wanted)} icons')

    # ── Android ──────────────────────────────────────────────────────────────
    for bucket, size in ANDROID_DENSITIES.items():
        folder = os.path.join(ANDROID_RES, f'mipmap-{bucket}')
        os.makedirs(folder, exist_ok=True)
        badge.resize((size, size), Image.LANCZOS).save(
            os.path.join(folder, 'ic_launcher.png'), 'PNG', optimize=True)
        circular(badge, size).save(
            os.path.join(folder, 'ic_launcher_round.png'), 'PNG', optimize=True)
        # The adaptive foreground is drawn on the 108dp canvas, which is
        # 2.25× the nominal launcher size in every bucket.
        adaptive_foreground(badge, int(size * 2.25)).save(
            os.path.join(folder, 'ic_launcher_foreground.png'), 'PNG', optimize=True)
    print(f'Android: {len(ANDROID_DENSITIES)} densities × 3 files')

    # The adaptive background becomes the badge's border, so whatever shape
    # the launcher masks to is the icon's own brown rather than a grey plate.
    colour_xml = os.path.join(ANDROID_RES, 'values/ic_launcher_background.xml')
    with open(colour_xml, 'w') as fh:
        fh.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<resources>\n'
            '    <!-- The badge\'s own border, sampled by\n'
            '         scripts/build_icons_from_art.py. The adaptive foreground sits on\n'
            '         this, so a launcher masking to a circle cuts brown, not grey. -->\n'
            f'    <color name="ic_launcher_background">#{brown[0]:02X}{brown[1]:02X}{brown[2]:02X}</color>\n'
            '</resources>\n'
        )
    print('Android: adaptive background set')

    # ── In-app ───────────────────────────────────────────────────────────────
    # `BrandedLogoMark` shows this on the login screen, so it has to be the
    # same badge or the app would greet the shopkeeper with the old mark.
    in_app = os.path.join(ROOT, 'src/assets/app_icon.png')
    badge.resize((512, 512), Image.LANCZOS).save(in_app, 'PNG', optimize=True)
    print('In-app logo: src/assets/app_icon.png')


if __name__ == '__main__':
    main()
