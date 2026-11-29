"""Generate KShell launcher icons (Android legacy + adaptive, store 512).

Design: minimalist terminal prompt ">_" in the OpenUsage rounded-capsule +
three-stop vibrant gradient language on a deep charcoal canvas (#171A1F ->
#0F1115; adaptive background #111316):
  - Upper chevron arm: indigo -> violet (#5575FF -> #7645F7)
  - Lower chevron arm: cyan -> electric blue (#2BD7FF -> #147EFF), overlapping
    the upper arm at the apex with a soft crease shadow
  - Cursor underscore: mint -> emerald (#49FFA8 -> #00BE8F)

All geometry is rendered procedurally with 2x supersampling (2048px master),
so output is crisp and deterministic across machines with zero font dependency.

Usage: python3 scripts/gen-icon.py [--badge alpha|beta|none]
"""
import argparse
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "apps" / "mobile" / "android" / "app" / "src" / "main" / "res"

BG_TOP = (23, 26, 31)        # #171A1F
BG_BOTTOM = (15, 17, 21)     # #0F1115

ARM_TOP_START = (0x55, 0x75, 0xFF)     # #5575FF
ARM_TOP_END = (0x76, 0x45, 0xF7)       # #7645F7
ARM_BOT_START = (0x2B, 0xD7, 0xFF)     # #2BD7FF
ARM_BOT_END = (0x14, 0x7E, 0xFF)       # #147EFF
CURSOR_START = (0x49, 0xFF, 0xA8)      # #49FFA8
CURSOR_END = (0x00, 0xBE, 0x8F)        # #00BE8F

BADGE_BG = (59, 130, 246, 255)
BADGE_FG = (255, 255, 255, 255)

BASE = 1024
SS = 2  # 2x supersampling for razor-sharp rotated capsule anti-aliasing


def lerp_rgb(c0: tuple[int, int, int], c1: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    t = max(0.0, min(1.0, t))
    return (
        round(c0[0] + (c1[0] - c0[0]) * t),
        round(c0[1] + (c1[1] - c0[1]) * t),
        round(c0[2] + (c1[2] - c0[2]) * t),
    )


def capsule_layer(
    canvas_size: int,
    p0: tuple[float, float],
    p1: tuple[float, float],
    thickness: float,
    c0: tuple[int, int, int],
    c1: tuple[int, int, int],
) -> Image.Image:
    """Render an anti-aliased rotated rounded capsule with linear gradient from p0 to p1."""
    x0, y0 = p0[0] * canvas_size, p0[1] * canvas_size
    x1, y1 = p1[0] * canvas_size, p1[1] * canvas_size
    dx, dy = x1 - x0, y1 - y0
    seg_len = math.hypot(dx, dy)
    w = thickness * canvas_size
    r = w / 2.0
    total_w = int(round(seg_len + w))
    total_h = int(round(w))

    # Build horizontal gradient capsule at native supersampled resolution.
    grad_row = Image.new("RGBA", (total_w, 1))
    for x in range(total_w):
        t = x / max(1, total_w - 1)
        grad_row.putpixel((x, 0), lerp_rgb(c0, c1, t) + (255,))
    grad = grad_row.resize((total_w, total_h), Image.NEAREST)

    mask = Image.new("L", (total_w, total_h), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, total_w - 1, total_h - 1], radius=r, fill=255)

    pill = Image.new("RGBA", (total_w, total_h), (0, 0, 0, 0))
    pill.paste(grad, (0, 0), mask)

    angle_deg = -math.degrees(math.atan2(dy, dx))
    rotated = pill.rotate(angle_deg, resample=Image.BICUBIC, expand=True)

    cx = (x0 + x1) / 2.0
    cy = (y0 + y1) / 2.0
    ox = int(round(cx - rotated.width / 2.0))
    oy = int(round(cy - rotated.height / 2.0))

    layer = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    layer.alpha_composite(rotated, (ox, oy))
    return layer


def draw_badge(layer: Image.Image, badge: str) -> None:
    """Optional channel badge in top-right corner for pre-release builds."""
    size = layer.width
    draw = ImageDraw.Draw(layer)
    box = 0.19
    left, top = 1.0 - box - 0.13, 0.13
    draw.rounded_rectangle(
        [left * size, top * size, (left + box) * size, (top + box) * size],
        radius=box * size * 0.28,
        fill=BADGE_BG,
    )
    px0, py0 = left * size, top * size
    side = box * size
    pad = side * 0.27
    x0, x1 = px0 + pad, px0 + side - pad
    y0, y1 = py0 + pad, py0 + side - pad
    xm = (x0 + x1) / 2
    line_w = max(2, int(side * 0.115))
    if badge == "alpha":
        draw.line([(x0, y1), (xm, y0), (x1, y1)], fill=BADGE_FG, width=line_w, joint="curve")
        cb_y = y0 + (y1 - y0) * 0.60
        inset = (x1 - x0) * 0.22
        draw.line([(x0 + inset, cb_y), (x1 - inset, cb_y)], fill=BADGE_FG, width=line_w)
    else:  # beta
        draw.line([(x0, y0), (x0, y1)], fill=BADGE_FG, width=line_w)
        r = (y1 - y0) * 0.28
        for cy in (y0 + r * 0.9, y1 - r * 0.9):
            draw.pieslice(
                [xm - r * 0.4, cy - r, xm + r * 1.6, cy + r],
                start=-90, end=90, fill=BADGE_FG,
            )


def glyph_layer(badge: str) -> Image.Image:
    """Transparent 1024x1024 master containing the '>_' modular capsule mark."""
    hi = BASE * SS
    thickness = 0.134

    # Coordinates in normalized [0..1] canvas space (centered around 0.50, 0.50).
    p_top = (0.275, 0.300)
    p_apex = (0.480, 0.488)
    p_bot = (0.275, 0.678)
    p_cur0 = (0.550, 0.678)
    p_cur1 = (0.740, 0.678)

    upper = capsule_layer(hi, p_top, p_apex, thickness, ARM_TOP_START, ARM_TOP_END)
    lower = capsule_layer(hi, p_apex, p_bot, thickness, ARM_BOT_START, ARM_BOT_END)
    cursor = capsule_layer(hi, p_cur0, p_cur1, thickness, CURSOR_START, CURSOR_END)

    # Subtle crease shadow cast by the lower cyan capsule onto the upper violet arm.
    shadow_alpha = lower.split()[3].filter(ImageFilter.GaussianBlur(radius=hi * 0.012))
    shadow = Image.new("RGBA", (hi, hi), (6, 8, 14, 0))
    shadow.putalpha(shadow_alpha.point(lambda a: int(a * 0.38)))
    clipped_shadow = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    clipped_shadow.paste(shadow, (0, 0), upper.split()[3])

    out = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    out.alpha_composite(upper)
    out.alpha_composite(clipped_shadow)
    out.alpha_composite(lower)
    out.alpha_composite(cursor)

    if badge != "none":
        draw_badge(out, badge)

    return out.resize((BASE, BASE), Image.LANCZOS)


def gradient_bg(size: int) -> Image.Image:
    col = Image.new("RGBA", (1, size))
    for y in range(size):
        t = y / max(1, size - 1)
        col.putpixel((0, y), lerp_rgb(BG_TOP, BG_BOTTOM, t) + (255,))
    return col.resize((size, size))


def rounded_mask(size: int, radius: int) -> Image.Image:
    hi = size * SS
    mask = Image.new("L", (hi, hi), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, hi - 1, hi - 1], radius=radius * SS, fill=255
    )
    return mask.resize((size, size), Image.LANCZOS)


def circle_mask(size: int) -> Image.Image:
    hi = size * SS
    mask = Image.new("L", (hi, hi), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, hi - 1, hi - 1], fill=255)
    return mask.resize((size, size), Image.LANCZOS)


def scaled(layer: Image.Image, factor: float) -> Image.Image:
    """Scale a layer around the canvas center (adaptive-icon safe zone)."""
    out = Image.new("RGBA", (BASE, BASE), (0, 0, 0, 0))
    size = int(round(BASE * factor))
    resized = layer.resize((size, size), Image.LANCZOS)
    offset = (BASE - size) // 2
    out.alpha_composite(resized, (offset, offset))
    return out


def write_png(img: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG", optimize=True)
    print(f"wrote {path.relative_to(ROOT)}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--badge", choices=["alpha", "beta", "none"], default="none",
        help="channel badge for pre-release builds")
    badge = parser.parse_args().badge

    glyph = glyph_layer(badge)
    square = gradient_bg(BASE)
    square.alpha_composite(glyph)
    # 68% scale sits cleanly inside Android's 66dp adaptive safe zone (108dp canvas).
    fg = scaled(glyph, 0.68)

    # ---- Android legacy launcher icons (squircle + round) ----
    densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for bucket, size in densities.items():
        s = square.resize((size, size), Image.LANCZOS)
        rounded = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        rounded.paste(s, (0, 0), rounded_mask(size, int(round(size * 0.22))))
        write_png(rounded, RES / bucket / "ic_launcher.png")
        round_img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        round_img.paste(s, (0, 0), circle_mask(size))
        write_png(round_img, RES / bucket / "ic_launcher_round.png")

    # ---- Android adaptive icon foreground layers (108dp canvas) ----
    adaptive = {
        "mipmap-mdpi": 108,
        "mipmap-hdpi": 162,
        "mipmap-xhdpi": 216,
        "mipmap-xxhdpi": 324,
        "mipmap-xxxhdpi": 432,
    }
    for bucket, size in adaptive.items():
        write_png(fg.resize((size, size), Image.LANCZOS), RES / bucket / "ic_launcher_foreground.png")

    # ---- Store / listing 512 ----
    write_png(square.resize((512, 512), Image.LANCZOS), ROOT / "assets" / "icon-512.png")
    print("done")


if __name__ == "__main__":
    main()
