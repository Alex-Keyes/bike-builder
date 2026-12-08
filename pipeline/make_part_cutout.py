#!/usr/bin/env python3
"""
Generic Component Photo -> Transparent Paper-Doll Cutout PNG + Pivot Metadata

Usage:
  python3 pipeline/make_part_cutout.py --image <photo> --category saddle --id race --anchor-x 0.5 --anchor-y 0.85
"""
import argparse
import json
import math
import os
from PIL import Image, ImageFilter


def make_part_cutout(image_path: str, out_png: str):
    img = Image.open(image_path).convert("RGBA")
    w, h = img.size
    px = img.load()

    corners = [px[2, 2], px[w - 3, 2], px[2, h - 3], px[w - 3, h - 3]]
    has_alpha = any(c[3] < 40 for c in corners)
    bg = tuple(sum(c[i] for c in corners) / 4 for i in range(3))

    min_x, max_x, min_y, max_y = w, 0, h, 0
    mask = [[False] * w for _ in range(h)]

    if not has_alpha:
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                d = math.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2)
                if d <= 18:
                    px[x, y] = (r, g, b, 0)
                elif d < 36:
                    alpha = int(((d - 18) / 18.0) * 255)
                    px[x, y] = (r, g, b, alpha)
                    if alpha > 120:
                        mask[y][x] = True
                else:
                    mask[y][x] = True
    else:
        for y in range(h):
            for x in range(w):
                if px[x, y][3] > 120:
                    mask[y][x] = True

    for y in range(h):
        for x in range(w):
            if mask[y][x]:
                if x < min_x: min_x = x
                if x > max_x: max_x = x
                if y < min_y: min_y = y
                if y > max_y: max_y = y

    cropped = img.crop((min_x, min_y, max_x + 1, max_y + 1))
    r_ch, g_ch, b_ch, a_ch = cropped.split()
    a_smooth = a_ch.filter(ImageFilter.GaussianBlur(radius=0.85))
    a_smooth = a_smooth.point(lambda v: 0 if v < 32 else min(255, int((v - 32) * 1.16)))
    cropped = Image.merge("RGBA", (r_ch, g_ch, b_ch, a_smooth))

    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    cropped.save(out_png, "PNG")
    return cropped.size


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True)
    parser.add_argument("--category", required=True, help="e.g. saddle, crank, wheel, bar")
    parser.add_argument("--id", required=True, help="e.g. race, leather, 1x, fixed")
    parser.add_argument("--anchor-x", type=float, default=0.5, help="Normalized pivot X [0..1]")
    parser.add_argument("--anchor-y", type=float, default=0.5, help="Normalized pivot Y [0..1]")
    args = parser.parse_args()

    key = f"{args.category}:{args.id}"
    out_png = f"public/cutouts/parts/{args.category}-{args.id}.png"
    cw, ch = make_part_cutout(args.image, out_png)

    json_path = "src/data/partCutouts.json"
    data = {}
    if os.path.exists(json_path):
        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)
    data[key] = {
        "url": f"/cutouts/parts/{args.category}-{args.id}.png",
        "width": cw,
        "height": ch,
        "anchorX": args.anchor_x,
        "anchorY": args.anchor_y,
    }
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    print(f"Saved part cutout -> {out_png} ({cw}x{ch}) as {key}")


if __name__ == "__main__":
    main()
