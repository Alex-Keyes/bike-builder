#!/usr/bin/env python3
"""
Photo -> Transparent Cutout PNG + Socket Metadata Extractor

Removes the studio/white background from a manufacturer frame photo with smooth
alpha feathering, crops tightly to the frame, saves `public/cutouts/<id>.png`,
and writes exact socket anchors to `src/data/frameCutouts.json`.

Usage:
  python3 pipeline/make_cutout.py --image <photo.jpg> --id bianchi-super-pista
"""
import argparse
import json
import math
import os
from PIL import Image, ImageFilter


def make_cutout(image_path: str, out_png: str):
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

    if max_x <= min_x or max_y <= min_y:
        raise RuntimeError("Could not detect foreground frame in image")

    cropped = img.crop((min_x, min_y, max_x + 1, max_y + 1))
    # Erode 1px + anti-alias alpha + un-premultiply edge RGB against bg to eliminate 100% of white fringe
    r_ch, g_ch, b_ch, a_ch = cropped.split()
    a_eroded = a_ch.filter(ImageFilter.MinFilter(3))
    a_smooth = a_eroded.filter(ImageFilter.GaussianBlur(radius=0.75))
    a_smooth = a_smooth.point(lambda v: 0 if v < 64 else min(255, int((v - 64) * 1.33)))
    cropped = Image.merge("RGBA", (r_ch, g_ch, b_ch, a_smooth))
    cpx = cropped.load()
    cw, ch = cropped.size
    for yy in range(ch):
        for xx in range(cw):
            rr, gg, bb_c, aa = cpx[xx, yy]
            if 0 < aa < 245:
                af = aa / 255.0
                rr = max(0, min(255, int((rr - (1.0 - af) * bg[0]) / af)))
                gg = max(0, min(255, int((gg - (1.0 - af) * bg[1]) / af)))
                bb_c = max(0, min(255, int((bb_c - (1.0 - af) * bg[2]) / af)))
                cpx[xx, yy] = (rr, gg, bb_c, aa)
    cw, ch = cropped.size
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    cropped.save(out_png, "PNG")

    # Detect 5 socket anchors in cropped [0..cw, 0..ch] space
    def median_y(x_lo, x_hi):
        ys = [
            y - min_y
            for y in range(min_y, max_y + 1)
            for x in range(max(min_x, x_lo), min(max_x + 1, x_hi))
            if mask[y][x]
        ]
        if not ys:
            return ch * 0.65
        ys.sort()
        return float(ys[len(ys) // 2])

    rear_dropout = {"x": round(cw * 0.012, 1), "y": round(median_y(min_x, min_x + int(cw * 0.04)), 1)}
    front_dropout = {"x": round(cw * 0.985, 1), "y": round(median_y(max_x - int(cw * 0.04), max_x + 1), 1)}

    # BB: lowest dense foreground cluster in [0.34..0.48] width
    bb_xs = [
        x - min_x
        for y in range(min_y + int(ch * 0.65), max_y + 1)
        for x in range(min_x + int(cw * 0.34), min_x + int(cw * 0.48))
        if mask[y][x]
    ]
    bb_x = sum(bb_xs) / len(bb_xs) if bb_xs else cw * 0.41
    bb = {"x": round(bb_x, 1), "y": round(ch * 0.96, 1)}

    # Seat tube top: highest foreground in [0.15..0.38] width
    st_pts = [
        (x - min_x, y - min_y)
        for y in range(min_y, min_y + int(ch * 0.15))
        for x in range(min_x + int(cw * 0.15), min_x + int(cw * 0.38))
        if mask[y][x]
    ]
    st_x = sum(p[0] for p in st_pts) / len(st_pts) if st_pts else cw * 0.30
    st_y = min(p[1] for p in st_pts) if st_pts else ch * 0.02
    seat_tube_top = {"x": round(st_x, 1), "y": round(st_y, 1)}

    # Head tube top: highest foreground in [0.65..0.85] width
    ht_pts = [
        (x - min_x, y - min_y)
        for y in range(min_y, min_y + int(ch * 0.35))
        for x in range(min_x + int(cw * 0.65), min_x + int(cw * 0.85))
        if mask[y][x]
    ]
    ht_y = min(p[1] for p in ht_pts) if ht_pts else ch * 0.15
    ht_top_xs = [p[0] for p in ht_pts if p[1] <= ht_y + 12]
    ht_x = sum(ht_top_xs) / len(ht_top_xs) if ht_top_xs else cw * 0.75
    head_tube_top = {"x": round(ht_x, 1), "y": round(ht_y, 1)}

    return {
        "width": cw,
        "height": ch,
        "anchors": {
            "rearDropout": rear_dropout,
            "frontDropout": front_dropout,
            "bb": bb,
            "seatTubeTop": seat_tube_top,
            "headTubeTop": head_tube_top,
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True)
    parser.add_argument("--id", required=True)
    args = parser.parse_args()

    out_png = f"public/cutouts/{args.id}.png"
    res = make_cutout(args.image, out_png)

    json_path = "src/data/frameCutouts.json"
    data = {}
    if os.path.exists(json_path):
        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)
    data[args.id] = {
        "url": f"/cutouts/{args.id}.png",
        **res,
    }
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    print(f"Saved cutout -> {out_png} ({res['width']}x{res['height']})")


if __name__ == "__main__":
    main()
