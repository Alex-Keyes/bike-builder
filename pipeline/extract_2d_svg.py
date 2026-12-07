#!/usr/bin/env python3
"""
Photo -> Exact 2D Vector SVG Frame Silhouette Extractor (Pure Python + Pillow)

Segments a clean side-profile frame photo, traces outer + inner triangle contours,
simplifies them with Ramer-Douglas-Peucker, and outputs a normalized SVG path
(fill-rule="evenodd") into `src/data/framePaths.json`.

Usage:
  python3 pipeline/extract_2d_svg.py --image <photo.jpg> --id bianchi-super-pista
"""
import argparse
import json
import math
import os
from PIL import Image


def rdp(points, eps):
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    denom = math.hypot(dx, dy)
    max_d, idx = -1.0, 0
    for i in range(1, len(points) - 1):
        p = points[i]
        d = math.hypot(p[0] - a[0], p[1] - a[1]) if denom == 0 else abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / denom
        if d > max_d:
            max_d, idx = d, i
    if max_d > eps:
        left = rdp(points[: idx + 1], eps)
        right = rdp(points[idx:], eps)
        return left[:-1] + right
    return [a, b]


def trace_contours(mask, w, h):
    """Find outer and inner boundary contours using border-pixel Moore-Neighbor tracing."""
    # Pad mask by 1px
    pad = [[False] * (w + 2) for _ in range(h + 2)]
    for y in range(h):
        for x in range(w):
            pad[y + 1][x + 1] = mask[y][x]

    visited = set()
    contours = []
    # 8-connected clockwise neighbors
    dirs = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]

    for y in range(1, h + 1):
        for x in range(1, w + 1):
            if pad[y][x] and not pad[y][x - 1] and (x, y) not in visited:
                contour = []
                cx, cy = x, y
                back_dir = 4  # came from left
                steps = 0
                while steps < 25000:
                    contour.append((cx - 1, cy - 1))
                    visited.add((cx, cy))
                    found = False
                    start_dir = (back_dir + 1) % 8
                    for i in range(8):
                        d = (start_dir + i) % 8
                        nx, ny = cx + dirs[d][0], cy + dirs[d][1]
                        if 0 <= nx < w + 2 and 0 <= ny < h + 2 and pad[ny][nx]:
                            back_dir = (d + 4) % 8
                            cx, cy = nx, ny
                            found = True
                            break
                    steps += 1
                    if not found or (cx == x and cy == y and steps > 3):
                        break
                if len(contour) >= 24:
                    contours.append(contour)
    return contours


def extract_svg_path(image_path: str):
    img = Image.open(image_path).convert("RGBA")
    max_w = 480
    scale = min(1.0, max_w / img.width)
    w = max(1, int(img.width * scale))
    h = max(1, int(img.height * scale))
    small = img.resize((w, h), Image.Resampling.LANCZOS)
    px = small.load()

    corners = [px[2, 2], px[w - 3, 2], px[2, h - 3], px[w - 3, h - 3]]
    has_alpha = any(c[3] < 40 for c in corners)
    bg = tuple(sum(c[i] for c in corners) / 4 for i in range(3))

    mask = [[False] * w for _ in range(h)]
    min_x, max_x, min_y, max_y = w, 0, h, 0
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            fg = (a > 120) if has_alpha else (math.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2) > 26)
            if fg:
                mask[y][x] = True
                if x < min_x: min_x = x
                if x > max_x: max_x = x
                if y < min_y: min_y = y
                if y > max_y: max_y = y

    bw = max(1, max_x - min_x)
    bh = max(1, max_y - min_y)

    # Trace outer contour (foreground)
    outer_contours = trace_contours(mask, w, h)
    outer_contours.sort(key=len, reverse=True)
    outer = outer_contours[:1]

    # Trace inner triangle holes (background inside bounding box)
    inv_mask = [[False] * w for _ in range(h)]
    for y in range(min_y + 2, max_y - 2):
        for x in range(min_x + 2, max_x - 2):
            inv_mask[y][x] = not mask[y][x]
    hole_contours = trace_contours(inv_mask, w, h)
    # Keep holes that don't touch the outer bounding box border
    holes = []
    for c in hole_contours:
        xs = [p[0] for p in c]
        ys = [p[1] for p in c]
        if min(xs) > min_x + 4 and max(xs) < max_x - 4 and min(ys) > min_y + 4 and max(ys) < max_y - 4:
            if len(c) >= 40:
                holes.append(c)
    holes.sort(key=len, reverse=True)
    holes = holes[:3]

    # Normalize to [0..1000, 0..1000*(bh/bw)]
    norm_w = 1000.0
    norm_h = round(1000.0 * (bh / bw), 1)
    parts = []
    for poly in outer + holes:
        pts = [((p[0] - min_x) / bw * norm_w, (p[1] - min_y) / bw * norm_w) for p in poly]
        simp = rdp(pts, 2.2)
        if len(simp) >= 3:
            d = f"M {simp[0][0]:.1f} {simp[0][1]:.1f} " + " ".join(f"L {p[0]:.1f} {p[1]:.1f}" for p in simp[1:]) + " Z"
            parts.append(d)

    anchors = detect_anchors(mask, min_x, max_x, min_y, max_y, bw, norm_w, norm_h)

    return {
        "width": norm_w,
        "height": norm_h,
        "path": " ".join(parts),
        "contourCount": len(parts),
        "anchors": anchors,
    }


def detect_anchors(mask, min_x, max_x, min_y, max_y, bw, norm_w, norm_h):
    """Detect 5 normalized anchor sockets on the traced frame silhouette."""
    fg_pts = []
    for y in range(min_y, max_y + 1):
        ny = (y - min_y) / bw * norm_w
        row = mask[y]
        for x in range(min_x, max_x + 1):
            if row[x]:
                nx = (x - min_x) / bw * norm_w
                fg_pts.append((nx, ny))

    def centroid(pts, fallback):
        if not pts:
            return {"x": round(fallback[0], 1), "y": round(fallback[1], 1)}
        cx = sum(p[0] for p in pts) / len(pts)
        cy = sum(p[1] for p in pts) / len(pts)
        return {"x": round(cx, 1), "y": round(cy, 1)}

    # 1. rearDropout: leftmost lower-left tip
    rear_cands = [p for p in fg_pts if p[0] < 220 and p[1] > norm_h * 0.40]
    if rear_cands:
        min_rx = min(p[0] for p in rear_cands)
        rear_cands = [p for p in rear_cands if p[0] <= min_rx + 18]
    rear_dropout = centroid(rear_cands, (40.0, norm_h * 0.78))

    # 2. frontDropout: lowest right-side tip
    front_cands = [p for p in fg_pts if p[0] > 720 and p[1] > norm_h * 0.50]
    if front_cands:
        max_fy = max(p[1] for p in front_cands)
        front_cands = [p for p in front_cands if p[1] >= max_fy - 18]
    front_dropout = centroid(front_cands, (940.0, norm_h * 0.78))

    # 3. bb: lowest point in middle-left/center region
    bb_cands = [p for p in fg_pts if 250 <= p[0] <= 600]
    if bb_cands:
        max_by = max(p[1] for p in bb_cands)
        bb_cands = [p for p in bb_cands if p[1] >= max_by - 18]
    bb = centroid(bb_cands, (400.0, norm_h * 0.85))

    # 4. seatTubeTop: highest point in seat-tube region
    st_cands = [p for p in fg_pts if 150 <= p[0] <= 500 and p[1] < norm_h * 0.50]
    if st_cands:
        min_sy = min(p[1] for p in st_cands)
        st_cands = [p for p in st_cands if p[1] <= min_sy + 18]
    seat_tube_top = centroid(st_cands, (300.0, norm_h * 0.12))

    # 5. headTubeTop: highest point in head-tube region
    ht_cands = [p for p in fg_pts if 550 <= p[0] <= 920 and p[1] < norm_h * 0.50]
    if ht_cands:
        min_hy = min(p[1] for p in ht_cands)
        ht_cands = [p for p in ht_cands if p[1] <= min_hy + 18]
    head_tube_top = centroid(ht_cands, (740.0, norm_h * 0.14))

    return {
        "rearDropout": rear_dropout,
        "frontDropout": front_dropout,
        "bb": bb,
        "seatTubeTop": seat_tube_top,
        "headTubeTop": head_tube_top,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True)
    parser.add_argument("--id", required=True)
    parser.add_argument("--out", default="src/data/framePaths.json")
    args = parser.parse_args()

    res = extract_svg_path(args.image)
    data = {}
    if os.path.exists(args.out):
        with open(args.out, "r", encoding="utf-8") as f:
            data = json.load(f)
    data[args.id] = {
        "width": res["width"],
        "height": res["height"],
        "path": res["path"],
        "anchors": res["anchors"],
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    print(f"Extracted 2D SVG path for {args.id} ({res['contourCount']} contours, {len(res['path'])} chars) -> {args.out}")


if __name__ == "__main__":
    main()
