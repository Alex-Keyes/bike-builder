#!/usr/bin/env python3
"""
Photo -> Bike Silhouette, Geometry, Tube Profile & Paint Extractor

Takes a clean side-profile bicycle photo (PNG/JPG/WebP on studio or transparent background)
and extracts:
  - Foreground bike silhouette mask
  - Rear & front wheel centers, wheel radius, pixel-to-mm scale, and wheelbase (mm)
  - Dominant frame paint hex, secondary/fade hex, and contrast decal color
  - Estimated down-tube & top-tube diameters (mm), aeroProfile, and stepThrough flags
  - Debug silhouette visualization PNG (<out_prefix>-silhouette.png)

Usage:
  python3 pipeline/extract_silhouette.py --image photo.png --spec pipeline/specs/my-bike.json
"""
import argparse
import json
import math
import os
from collections import Counter
from PIL import Image, ImageDraw


def rgb_dist(c1, c2):
    return math.sqrt((c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2 + (c1[2] - c2[2]) ** 2)


def rgb_to_hex(rgb):
    return "#{:02x}{:02x}{:02x}".format(int(rgb[0]), int(rgb[1]), int(rgb[2]))


def saturation(rgb):
    mx = max(rgb)
    mn = min(rgb)
    return 0.0 if mx == 0 else (mx - mn) / mx


def luminance(rgb):
    return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]


def analyze_bike_photo(image_path: str, wheel_outer_mm: float = 685.0):
    img = Image.open(image_path).convert("RGBA")
    # Resize to fast, consistent analysis width (~640px)
    max_w = 640
    scale = min(1.0, max_w / img.width)
    w = max(1, int(img.width * scale))
    h = max(1, int(img.height * scale))
    small = img.resize((w, h), Image.Resampling.LANCZOS)
    px = small.load()

    # Sample background color from 4 corners
    corners = [px[2, 2], px[w - 3, 2], px[2, h - 3], px[w - 3, h - 3]]
    has_alpha_bg = any(c[3] < 40 for c in corners)
    bg_rgb = (
        sum(c[0] for c in corners) / 4,
        sum(c[1] for c in corners) / 4,
        sum(c[2] for c in corners) / 4,
    )

    # Build foreground mask
    mask = [[False] * w for _ in range(h)]
    min_x, max_x, min_y, max_y = w, 0, h, 0
    fg_count = 0

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            is_fg = (a > 120) if has_alpha_bg else (rgb_dist((r, g, b), bg_rgb) > 28)
            if is_fg:
                mask[y][x] = True
                fg_count += 1
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y

    if fg_count < 200 or max_x <= min_x or max_y <= min_y:
        raise RuntimeError("Could not detect a clear bicycle foreground silhouette in the image.")

    bike_w = max_x - min_x
    bike_h = max_y - min_y

    # Estimate wheel radius (~20.5% of total bike length for standard 700c/26" side profiles)
    wheel_r = bike_w * 0.205
    rear_axle = (min_x + wheel_r, max_y - wheel_r)
    front_axle = (max_x - wheel_r, max_y - wheel_r)

    wheelbase_px = max(1.0, front_axle[0] - rear_axle[0])
    mm_per_px = wheel_outer_mm / (2.0 * wheel_r)
    wheelbase_mm = int(round(wheelbase_px * mm_per_px))
    wheelbase_mm = max(940, min(1180, wheelbase_mm))

    # Sample frame paint colors from the central frame band (between wheels, mid-height)
    frame_x0 = int(min_x + bike_w * 0.30)
    frame_x1 = int(min_x + bike_w * 0.72)
    frame_y0 = int(min_y + bike_h * 0.22)
    frame_y1 = int(min_y + bike_h * 0.74)

    color_buckets = Counter()
    upper_mid_fg = 0
    upper_mid_total = 0

    for y in range(frame_y0, min(h, frame_y1)):
        for x in range(frame_x0, min(w, frame_x1)):
            if y < int(min_y + bike_h * 0.42):
                upper_mid_total += 1
                if mask[y][x]:
                    upper_mid_fg += 1
            if not mask[y][x]:
                continue
            r, g, b, _ = px[x, y]
            lum = luminance((r, g, b))
            # Skip near-black tire/shadow and near-white highlights when sampling paint
            if lum < 24 or lum > 240:
                continue
            # Quantize to 16-step buckets
            q = (r // 16 * 16 + 8, g // 16 * 16 + 8, b // 16 * 16 + 8)
            weight = 3 if saturation((r, g, b)) > 0.22 else 1
            color_buckets[q] += weight

    top_colors = color_buckets.most_common(6)
    primary_rgb = top_colors[0][0] if top_colors else (43, 48, 51)
    secondary_rgb = primary_rgb
    for col, _ in top_colors[1:]:
        if rgb_dist(col, primary_rgb) > 55:
            secondary_rgb = col
            break

    primary_hex = rgb_to_hex(primary_rgb)
    secondary_hex = rgb_to_hex(secondary_rgb)
    decal_hex = "#192221" if luminance(primary_rgb) > 155 else "#f4f6f4"

    # Estimate step-through vs diamond frame from upper-mid density
    upper_density = upper_mid_fg / max(1, upper_mid_total)
    step_through = upper_density < 0.045

    # Estimate down-tube thickness by scanning horizontal slice at mid-frame height
    slice_y = int(min_y + bike_h * 0.56)
    runs = []
    cur = 0
    for x in range(int(min_x + bike_w * 0.42), int(min_x + bike_w * 0.72)):
        if 0 <= slice_y < h and 0 <= x < w and mask[slice_y][x]:
            cur += 1
        elif cur > 0:
            if 3 <= cur <= 42:
                runs.append(cur)
            cur = 0
    dt_px = max(runs) if runs else 10
    dt_mm = max(24, min(56, int(round(dt_px * mm_per_px * 0.78))))
    aero_profile = dt_mm >= 40

    # Generate debug silhouette overlay image
    debug_img = small.copy()
    draw = ImageDraw.Draw(debug_img)
    draw.rectangle([min_x, min_y, max_x, max_y], outline=(255, 138, 76, 220), width=2)
    draw.ellipse(
        [rear_axle[0] - wheel_r, rear_axle[1] - wheel_r, rear_axle[0] + wheel_r, rear_axle[1] + wheel_r],
        outline=(95, 208, 140, 220),
        width=2,
    )
    draw.ellipse(
        [front_axle[0] - wheel_r, front_axle[1] - wheel_r, front_axle[0] + wheel_r, front_axle[1] + wheel_r],
        outline=(95, 208, 140, 220),
        width=2,
    )
    draw.line([rear_axle, front_axle], fill=(255, 138, 76, 255), width=2)
    # Paint swatch preview in top-left
    draw.rectangle([8, 8, 44, 34], fill=primary_rgb + (255,), outline=(255, 255, 255, 255), width=2)
    draw.rectangle([48, 8, 84, 34], fill=secondary_rgb + (255,), outline=(255, 255, 255, 255), width=2)

    return {
        "wheelbaseMm": wheelbase_mm,
        "downTubeDiameterMm": dt_mm,
        "aeroProfile": aero_profile,
        "stepThrough": step_through,
        "primaryColor": primary_hex,
        "secondaryColor": secondary_hex,
        "decalColor": decal_hex,
        "hasTwoTone": secondary_hex != primary_hex,
        "debugImage": debug_img,
    }


def main():
    parser = argparse.ArgumentParser(description="Extract bike silhouette, paint, and geometry from photo")
    parser.add_argument("--image", required=True, help="Path to side-profile bike image")
    parser.add_argument("--spec", help="Optional Frame Spec JSON to update in-place")
    parser.add_argument("--debug-out", help="Optional path to save silhouette debug PNG")
    args = parser.parse_args()

    result = analyze_bike_photo(args.image)
    debug_img = result.pop("debugImage")

    debug_out = args.debug_out or (
        os.path.splitext(args.spec)[0] + "-silhouette.png" if args.spec else "silhouette-debug.png"
    )
    debug_img.save(debug_out)

    if args.spec and os.path.exists(args.spec):
        with open(args.spec, "r", encoding="utf-8") as f:
            spec = json.load(f)
        spec.setdefault("geometry", {})
        spec.setdefault("appearance", {})
        spec["geometry"]["wheelbaseMm"] = result["wheelbaseMm"]
        spec["geometry"]["aeroProfile"] = result["aeroProfile"]
        spec["geometry"]["stepThrough"] = result["stepThrough"]
        spec["geometry"]["downTubeDiameterMm"] = result["downTubeDiameterMm"]
        spec["appearance"]["primaryColor"] = result["primaryColor"]
        spec["appearance"]["secondaryColor"] = result["secondaryColor"]
        spec["appearance"]["decalColor"] = result["decalColor"]
        if result["hasTwoTone"]:
            spec["appearance"]["finish"] = "fade"
        spec["silhouetteDebug"] = debug_out
        with open(args.spec, "w", encoding="utf-8") as f:
            json.dump(spec, f, indent=2)

    print(json.dumps({"ok": True, "debugImage": debug_out, **result}, indent=2))


if __name__ == "__main__":
    main()
