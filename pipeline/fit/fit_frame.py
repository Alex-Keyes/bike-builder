#!/usr/bin/env python3
"""Fit a parametric tube-graph frame to a manufacturer side photo.

Input is a job JSON written by pipeline/fit_frame.mjs: chart-solved node
positions for every size, named interface standards, and one or more cutout
photos. Output is a metric, socketed GLB per size, one texture per colourway,
a frame-graph JSON that records every fitted parameter, and a gate report.

Method
  1. Align   chart skeleton -> photo, by maximising how well tube centrelines
             sit on the ridges of the mask's distance transform. Every chart
             size is tried; the best-scoring one is the size in the photo.
  2. Measure each tube's centreline and in-plane width from the mask edges.
  3. Depth   lateral widths come from interface standards at the joints,
             optionally nudged by a generative mesh used only as a prior.
  4. Loft    superellipse sections along each centreline -> mesh with UVs.
  5. Texture unwrap each tube, project the photo, fill the hidden half.
  6. Gate    render the mesh back over the photo and score it.
  7. Sizes   re-solve the graph for every other chart row.
"""
import argparse
import json
import math
import os
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage, optimize

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from standards import resolve as resolve_standards  # noqa: E402

N_ST = 49  # stations along each tube
RING = 20  # vertices around each section
STRIP_T = 65  # samples across a tube in the unwrapped photo strip
ATLAS = 2048
EDGE_INSET = 0.93  # stay off the antialiased silhouette edge when sampling paint

KIND = {
    # kind: (max plausible in-plane width mm, fallback half-width mm)
    "main": (100.0, 18.0),
    "head": (130.0, 25.0),
    "stay": (46.0, 8.0),
    "fork": (100.0, 14.0),
    "post": (60.0, 13.0),
}

GATE = {"minIoU": 0.88, "maxSkeletonP95Mm": 14.0, "maxWheelbaseErrMm": 3.0}


# ----------------------------------------------------------------------------
# Photo + transform
# ----------------------------------------------------------------------------
class Photo:
    def __init__(self, path):
        arr = np.asarray(Image.open(path).convert("RGBA")).astype(np.float32)
        self.path = path
        self.rgb = arr[..., :3]
        self.alpha = arr[..., 3]
        self.mask = self.clean_mask(self.alpha > 128)
        self.h, self.w = self.mask.shape
        self.dt = ndimage.distance_transform_edt(self.mask).astype(np.float32)
        self.maskf = self.mask.astype(np.float32)

    @staticmethod
    def clean_mask(raw):
        """Background removal leaves pinholes where paint is close to the backdrop colour.

        Close them and fill any enclosed gap far smaller than a frame triangle, so tube edges
        are measured at the real silhouette rather than at speckle.
        """
        mask = ndimage.binary_closing(raw, structure=np.ones((5, 5), dtype=bool), border_value=0)
        mask |= raw
        holes, count = ndimage.label(~mask)
        if count:
            sizes = ndimage.sum(np.ones_like(holes), holes, index=np.arange(1, count + 1))
            small = np.nonzero(sizes < 0.004 * mask.size)[0] + 1
            mask |= np.isin(holes, small)
        # Drop stray specks that are not part of the frame.
        blobs, count = ndimage.label(mask)
        if count > 1:
            sizes = ndimage.sum(np.ones_like(blobs), blobs, index=np.arange(1, count + 1))
            mask = np.isin(blobs, np.nonzero(sizes > 0.02 * sizes.max())[0] + 1)
        return mask

    @staticmethod
    def sample(img, pts, order=1):
        return ndimage.map_coordinates(img, [pts[:, 1], pts[:, 0]], order=order, mode="constant", cval=0.0)


class Xf:
    """mm (BB origin, y up) -> photo px. p = [sx, sy, rot, tx, ty]."""

    def __init__(self, p):
        self.p = np.asarray(p, dtype=float)
        sx, sy, r, tx, ty = self.p
        c, s = math.cos(r), math.sin(r)
        self.A = np.array([[c * sx, s * sy], [s * sx, -c * sy]])
        self.Ainv = np.linalg.inv(self.A)
        self.t = np.array([tx, ty])
        self.scale = math.sqrt(abs(sx * sy))

    def to_px(self, mm):
        return np.atleast_2d(mm) @ self.A.T + self.t

    def to_mm(self, px):
        return (np.atleast_2d(px) - self.t) @ self.Ainv.T


def unit(v):
    return v / max(1e-9, float(np.linalg.norm(v)))


def perp(v):
    return np.array([-v[1], v[0]])


def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(e0, e1, x):
    t = np.clip((np.asarray(x, dtype=float) - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ----------------------------------------------------------------------------
# 1. Global alignment
# ----------------------------------------------------------------------------
def skeleton(n):
    ht = lambda t: lerp(n["headTop"], n["headBottom"], t)
    return [
        (n["bb"], n["seatTubeTop"], 1.0),
        (n["bb"], n["rearAxle"], 1.0),
        (n["headTop"], n["headBottom"], 1.0),
        (n["bb"], ht(0.8), 1.0),
        (n["headBottom"], n["frontAxle"], 0.6),
        (n["seatCluster"], ht(0.15), 0.4),
    ]


def outside_probes(n, has_post):
    probes = [
        n["rearAxle"] + unit(n["rearAxle"] - n["bb"]) * 32.0,
        n["frontAxle"] + unit(n["frontAxle"] - n["headBottom"]) * 32.0,
        n["bb"] + np.array([0.0, -48.0]),
        n["headTop"] + unit(n["headTop"] - n["headBottom"]) * 48.0,
    ]
    if not has_post:
        probes.append(n["seatTubeTop"] + unit(n["seatTubeTop"] - n["bb"]) * 40.0)
    return np.array(probes)


def align_score(p, photo, segs_mm, probes_mm):
    sx, sy = p[0], p[1]
    if sx <= 0.05 or sy <= 0.05:
        return -1e3
    xf = Xf(p)
    cap = 25.0 * xf.scale
    ts = np.linspace(0.06, 0.94, 36)[:, None]
    total = 0.0
    for a, b, w in segs_mm:
        pts = xf.to_px(a + (b - a) * ts)
        total += w * float(np.mean(np.minimum(photo.sample(photo.dt, pts), cap))) / cap
    total -= 0.6 * float(np.sum(photo.sample(photo.maskf, xf.to_px(probes_mm))))
    total -= 20.0 * (sx / sy - 1.0) ** 2
    return total


def align(photo, nodes, anchors, has_post):
    segs = skeleton(nodes)
    probes = outside_probes(nodes, has_post)
    wb = nodes["frontAxle"][0] - nodes["rearAxle"][0]
    ys, xs = np.nonzero(photo.mask)
    starts = []
    if anchors:
        r = np.array([anchors["rearDropout"]["x"], anchors["rearDropout"]["y"]])
        f = np.array([anchors["frontDropout"]["x"], anchors["frontDropout"]["y"]])
        starts.append((np.linalg.norm(f - r) / wb, math.atan2(f[1] - r[1], f[0] - r[0]), r))
    # Anchor-free start: assume the dropouts span most of the mask's width.
    x0, x1 = xs.min(), xs.max()
    low = ys > np.percentile(ys, 70)
    starts.append(((x1 - x0) * 0.97 / wb, 0.0, np.array([x0 + 0.015 * (x1 - x0), np.median(ys[low])])))

    best = (-1e9, None)
    for s0, rot0, rear_px in starts:
        for ks in (0.95, 1.0, 1.05):
            for dr in (-0.03, 0.0, 0.03):
                s, rot = s0 * ks, rot0 + dr
                xf0 = Xf([s, s, rot, 0, 0])
                t = rear_px - xf0.to_px(nodes["rearAxle"])[0]
                p0 = np.array([s, s, rot, t[0], t[1]])
                res = optimize.minimize(
                    lambda p: -align_score(p, photo, segs, probes),
                    p0,
                    method="Nelder-Mead",
                    options={
                        "maxiter": 700,
                        "xatol": 1e-4,
                        "fatol": 1e-6,
                        "initial_simplex": p0 + np.vstack([np.zeros(5), np.diag([0.02 * s, 0.02 * s, 0.01, 6.0, 6.0])]),
                    },
                )
                if -res.fun > best[0]:
                    best = (-res.fun, res.x)
    return best


def edge_score(p, photo, tubes):
    """Sharper objective once tube widths are known: just inside every edge is frame, just outside is not."""
    if p[0] <= 0.05 or p[1] <= 0.05:
        return -1e3
    xf = Xf(p)
    total = 0.0
    for t in tubes:
        v = t["valid"]
        if t.get("oneSided") or v.sum() < 5:
            continue
        a, b = t["chord"]
        n = perp(unit(b - a))
        cen = (a + (b - a) * np.linspace(0, 1, N_ST)[:, None] + t["c"][:, None] * n)[v]
        hw = t["hw"][v][:, None]
        for sign in (1.0, -1.0):
            inner = photo.sample(photo.maskf, xf.to_px(cen + sign * 0.8 * hw * n))
            outer = photo.sample(photo.maskf, xf.to_px(cen + sign * (hw + 2.5) * n))
            total += float(np.mean(inner) - np.mean(outer))
    return total - 20.0 * (p[0] / p[1] - 1.0) ** 2


def refine(photo, p, tubes):
    p = np.asarray(p, dtype=float)
    simplex = p + np.vstack([np.zeros(5), np.diag([0.01 * p[0], 0.01 * p[1], 0.004, 3.0, 3.0])])
    res = optimize.minimize(
        lambda q: -edge_score(q, photo, tubes),
        p,
        method="Nelder-Mead",
        options={"maxiter": 900, "xatol": 1e-5, "fatol": 1e-7, "initial_simplex": simplex},
    )
    return res.x if -res.fun >= edge_score(p, photo, tubes) else p


# ----------------------------------------------------------------------------
# 2. Tube graph + measurement
# ----------------------------------------------------------------------------
def default_tubes(spec):
    stay_lo = 0.45 if spec.get("droppedSeatstays") else 0.7
    tubes = [
        {"id": "seatTube", "a": {"node": "bb"}, "b": {"node": "seatTubeTop"}, "kind": "main", "decal": True},
        {"id": "headTube", "a": {"node": "headTop"}, "b": {"node": "headBottom"}, "kind": "head", "oneSided": "front"},
        {"id": "downTube", "a": {"node": "bb"}, "b": {"on": "headTube", "range": [0.4, 1.0]}, "kind": "main", "decal": True},
        {
            "id": "topTube",
            "a": {"on": "seatTube", "range": [0.55, 1.0]},
            "b": {"on": "headTube", "range": [0.0, 0.6]},
            "kind": "main",
            "decal": True,
        },
        {"id": "seatStay", "a": {"node": "rearAxle"}, "b": {"on": "seatTube", "range": [stay_lo, 1.0]}, "kind": "stay", "paired": True},
        {"id": "chainStay", "a": {"node": "bb"}, "b": {"node": "rearAxle"}, "kind": "stay", "paired": True, "decal": True},
        {"id": "fork", "a": {"node": "headBottom"}, "b": {"node": "frontAxle"}, "kind": "fork", "paired": True, "decal": True},
    ]
    if "seatpost" in spec.get("aux", []):
        tubes.append({"id": "seatpost", "a": {"node": "seatTubeTop"}, "b": {"extendFrom": "seatTube"}, "kind": "post", "aux": True})
    return tubes


def line_score(photo, xf, a, b):
    cap = 25.0 * xf.scale
    ts = np.linspace(0.12, 0.88, 40)[:, None]
    pts = xf.to_px(a + (b - a) * ts)
    inside = photo.sample(photo.maskf, pts)
    return float(np.mean(np.minimum(photo.sample(photo.dt, pts), cap))) / cap - 0.8 * float(np.mean(inside < 0.5))


def resolve_ends(photo, xf, nodes, tubes):
    """Turn node / slide / extend end specs into mm endpoints. Slides are searched on the photo."""
    chord = {}

    def fixed(end):
        return nodes[end["node"]] if "node" in end else None

    def candidates(end):
        base = chord[end["on"]]
        lo, hi = end["range"]
        ts = np.arange(lo, hi + 1e-9, 0.01)
        return ts, [lerp(base[0], base[1], t) for t in ts]

    pending = list(tubes)
    guard = 0
    while pending and guard < 50:
        guard += 1
        t = pending.pop(0)
        deps = [e.get("on") or e.get("extendFrom") for e in (t["a"], t["b"])]
        if any(d and d not in chord for d in deps):
            pending.append(t)
            continue
        a, b = fixed(t["a"]), fixed(t["b"])
        if "extendFrom" in t["b"]:
            base = chord[t["b"]["extendFrom"]]
            d = unit(base[1] - base[0])
            steps = np.arange(0.0, 600.0, 1.0)
            inside = photo.sample(photo.maskf, xf.to_px(a + d * steps[:, None])) > 0.5
            # Walk outward until the mask has been empty for 6 mm.
            run = ndimage.uniform_filter1d(inside.astype(float), 6, origin=-2)
            gone = np.nonzero(run < 0.01)[0]
            length = float(steps[gone[0]]) if len(gone) else 0.0
            b = a + d * max(10.0, length)
        elif a is None and b is None:
            ta, ca = candidates(t["a"])
            tb, cb = candidates(t["b"])
            best = (-1e9, 0, 0)
            for i in range(0, len(ca), 2):
                for j in range(0, len(cb), 2):
                    s = line_score(photo, xf, ca[i], cb[j])
                    if s > best[0]:
                        best = (s, i, j)
            a, b = ca[best[1]], cb[best[2]]
            t["a"]["t"], t["b"]["t"] = float(ta[best[1]]), float(tb[best[2]])
        elif a is None or b is None:
            key = "a" if a is None else "b"
            other = b if a is None else a
            ts, cands = candidates(t[key])
            scores = [line_score(photo, xf, c, other) for c in cands]
            k = int(np.argmax(scores))
            t[key]["t"] = float(ts[k])
            if a is None:
                a = cands[k]
            else:
                b = cands[k]
        chord[t["id"]] = (np.array(a, dtype=float), np.array(b, dtype=float))
    return chord


def measure_tube(photo, xf, a, b, kind, one_sided=None):
    """Centre offset c(s) and half-width a(s) in mm, from the mask edges either side of the chord."""
    max_w, fallback = KIND[kind]
    d = unit(b - a)
    n = perp(d)
    s = np.linspace(0.0, 1.0, N_ST)
    centres_mm = a + (b - a) * s[:, None]
    step = 0.5 / xf.scale  # half a pixel, in mm
    reach = max_w * 0.5 + 14.0
    ks = np.arange(-reach, reach + step, step)
    zero = int(np.argmin(np.abs(ks)))
    c = np.zeros(N_ST)
    hw = np.full(N_ST, np.nan)
    for i in range(N_ST):
        pts = xf.to_px(centres_mm[i] + ks[:, None] * n)
        m = photo.sample(photo.maskf, pts) > 0.5
        if not m[zero]:
            near = np.nonzero(m & (np.abs(ks) < 9.0))[0]
            if not len(near):
                continue
            k0 = int(near[np.argmin(np.abs(ks[near]))])
        else:
            k0 = zero
        lo = k0
        while lo > 0 and m[lo - 1]:
            lo -= 1
        hi = k0
        while hi < len(ks) - 1 and m[hi + 1]:
            hi += 1
        if one_sided:
            # Other tubes join the rear face, so the front face is the reliable edge. Use the rear
            # edge only where it is plausibly the tube's own; otherwise mirror the front.
            plus_front = n[0] > 0
            f_edge, r_edge = (hi, lo) if plus_front else (lo, hi)
            if not 0 < f_edge < len(ks) - 1:
                continue
            f, r = abs(ks[f_edge]), abs(ks[r_edge])
            if not 0 < r_edge < len(ks) - 1 or r > 1.5 * f:
                r = f
            c[i] = (1 if plus_front else -1) * (f - r) / 2
            hw[i] = (f + r) / 2
            continue
        if lo == 0 or hi == len(ks) - 1 or ks[hi] - ks[lo] > max_w:
            continue
        c[i] = (ks[hi] + ks[lo]) / 2
        hw[i] = (ks[hi] - ks[lo]) / 2
    valid = ~np.isnan(hw)
    if valid.sum() >= 5:
        # Reject stations that swallowed a neighbouring tube.
        med = np.median(hw[valid])
        valid &= ~(hw > 1.9 * med)
    if valid.sum() < 5:
        return s, np.zeros(N_ST), np.full(N_ST, fallback), np.zeros(N_ST, dtype=bool)
    c = np.interp(s, s[valid], c[valid])
    hw = np.interp(s, s[valid], hw[valid])
    c = ndimage.gaussian_filter1d(ndimage.median_filter(c, 5, mode="nearest"), 1.5, mode="nearest")
    hw = ndimage.gaussian_filter1d(ndimage.median_filter(hw, 5, mode="nearest"), 1.5, mode="nearest")
    return s, c, np.maximum(hw, 3.0), valid


# ----------------------------------------------------------------------------
# 3. Depth from standards (+ optional generative prior)
# ----------------------------------------------------------------------------
def load_glb_positions(path):
    data = open(path, "rb").read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20 : 20 + jlen])
    bin0 = data[20 + jlen + 8 :]
    out = []

    def node_matrix(nd):
        if "matrix" in nd:
            return np.array(nd["matrix"], dtype=float).reshape(4, 4).T
        m = np.eye(4)
        if "scale" in nd:
            m = np.diag(list(nd["scale"]) + [1.0]) @ m
        if "rotation" in nd:
            x, y, z, w = nd["rotation"]
            r = np.array(
                [
                    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
                ]
            )
            rm = np.eye(4)
            rm[:3, :3] = r
            m = rm @ m
        if "translation" in nd:
            tm = np.eye(4)
            tm[:3, 3] = nd["translation"]
            m = tm @ m
        return m

    def walk(idx, parent):
        nd = gltf["nodes"][idx]
        m = parent @ node_matrix(nd)
        if "mesh" in nd:
            for prim in gltf["meshes"][nd["mesh"]]["primitives"]:
                acc = gltf["accessors"][prim["attributes"]["POSITION"]]
                bv = gltf["bufferViews"][acc["bufferView"]]
                off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
                stride = bv.get("byteStride", 12)
                raw = np.frombuffer(bin0, dtype=np.uint8, count=stride * acc["count"], offset=off)
                pos = raw.reshape(acc["count"], stride)[:, :12].copy().view(np.float32).reshape(-1, 3)
                out.append(pos.astype(float) @ m[:3, :3].T + m[:3, 3])
        for ch in nd.get("children", []):
            walk(ch, m)

    for root in gltf["scenes"][gltf.get("scene", 0)]["nodes"]:
        walk(root, np.eye(4))
    return np.vstack(out)


def depth_prior(path, photo, xf, fitted):
    """Lateral/in-plane width ratio per single tube, measured on a generative image-to-3D mesh.

    The mesh is trusted for nothing else: it is registered to the photo's mask and only the
    relative thickness of each tube is read off it.
    """
    try:
        v = load_glb_positions(path)
    except Exception as exc:  # unreadable prior is not fatal
        return {"used": False, "reason": f"could not read prior: {exc}"}
    ext = v.max(0) - v.min(0)
    order = np.argsort(-ext)  # longest axis = length, then height, then width
    v = v[:, order]
    ys, xs = np.nonzero(photo.mask)
    sel = np.random.default_rng(0).choice(len(xs), size=min(4000, len(xs)), replace=False)
    mask_mm = xf.to_mm(np.stack([xs[sel], ys[sel]], 1).astype(float))
    lo, hi = mask_mm.min(0), mask_mm.max(0)
    best = (-1.0, None)
    for fx in (1, -1):
        for fy in (1, -1):
            w = v * np.array([fx, fy, 1.0])
            wlo, whi = w.min(0), w.max(0)
            sc = (hi - lo) / (whi[:2] - wlo[:2])
            xy = (w[:, :2] - wlo[:2]) * sc + lo
            score = float(np.mean(photo.sample(photo.maskf, xf.to_px(xy)) > 0.5))
            if score > best[0]:
                best = (score, (xy, (w[:, 2] - np.median(w[:, 2])) * float(np.mean(sc))))
    score, (xy, z) = best
    if score < 0.6:
        return {"used": False, "reason": f"prior does not register to the photo (overlap {score:.2f})"}
    ratios = {}
    for t in fitted:
        if t["kind"] != "main" or t.get("paired"):
            continue
        a, b = t["chord"]
        d = unit(b - a)
        rel = xy - a
        along = rel @ d / np.linalg.norm(b - a)
        across = np.abs(rel @ perp(d))
        hw = float(np.median(t["hw"][N_ST // 3 : 2 * N_ST // 3]))
        pick = (along > 0.35) & (along < 0.65) & (across < hw + 4.0)
        if pick.sum() < 30:
            continue
        zext = (np.percentile(z[pick], 96) - np.percentile(z[pick], 4)) / 2
        ratios[t["id"]] = float(zext / hw)
    return {"used": True, "overlap": score, "rawRatios": ratios}


def end_half_width(end, std, lat):
    if "node" in end:
        return {
            "bb": 0.45 * std["bbShellWidth"],
            "headTop": std["headTopWidth"] / 2,
            "headBottom": std["headBottomWidth"] / 2,
            "seatTubeTop": std["seatTubeTopWidth"] / 2,
        }.get(end["node"])
    base = end.get("on") or end.get("extendFrom")
    if base in lat:
        t = end.get("t", 1.0)
        return 0.94 * float(np.interp(t, np.linspace(0, 1, N_ST), lat[base]))
    return None


def lateral_profiles(tubes, std, section, prior):
    """Half-width along z for every tube, plus the z offset of each paired member."""
    s = np.linspace(0, 1, N_ST)
    lat, zoff, used = {}, {}, {}
    order = sorted(tubes, key=lambda t: 0 if t["id"] in ("seatTube", "headTube") else 1)
    for t in order:
        hw = t["hw"]
        kind = t["kind"]
        if kind == "head":
            lat[t["id"]] = lerp(std["headTopWidth"] / 2, std["headBottomWidth"] / 2, s)
        elif kind == "post":
            lat[t["id"]] = np.full(N_ST, std["seatTubeTopWidth"] / 2 - 2.0)
        elif kind == "main":
            if section == "round":
                lat[t["id"]] = hw.copy()
                continue
            ea = end_half_width(t["a"], std, lat) or float(hw[0])
            eb = end_half_width(t["b"], std, lat) or float(hw[-1])
            ratio = 0.8
            raw = (prior or {}).get("rawRatios", {}).get(t["id"])
            if raw is not None:
                # The prior may move the mid-span ratio, but only inside what the standards allow.
                ratio = float(np.clip(raw, 0.55, 1.2))
                used[t["id"]] = {"raw": round(raw, 3), "applied": round(ratio, 3)}
            mid = ratio * float(np.median(hw[N_ST // 3 : 2 * N_ST // 3]))
            mid = min(mid, max(ea, eb))
            prof = lerp(ea, eb, s) + 4 * s * (1 - s) * (mid - (ea + eb) / 2)
            lat[t["id"]] = np.clip(prof, 6.0, None)
        elif kind == "stay":
            if section == "round":
                b = np.minimum(hw, 11.0)
            elif t["id"] == "chainStay":
                b = lerp(10.0, 6.5, s)
            else:
                b = lerp(6.0, 7.0, s)
            lat[t["id"]] = b
            dropout = std["rearSpacing"] / 2 + 3.5
            if "node" in t["a"] and t["a"]["node"] == "bb":
                zoff[t["id"]] = lerp(std["bbShellWidth"] / 2 - b[0] - 1.0, dropout, smoothstep(0.0, 1.0, s) * 0.5 + s * 0.5)
            else:
                # Seat stays: dropout width at the axle, tyre clearance at the top.
                top = std["maxTire"] / 2 + 5.0 + b[-1]
                zoff[t["id"]] = lerp(dropout, top, s)
        elif kind == "fork":
            b = hw.copy() if section == "round" else lerp(9.0, 6.5, s)
            b = np.minimum(b, 12.0)
            lat[t["id"]] = b
            crown = std["maxTire"] / 2 + 6.0 + b[0]
            zoff[t["id"]] = lerp(crown, std["frontSpacing"] / 2 + 3.5, smoothstep(0.1, 1.0, s))
    return lat, zoff, used


# ----------------------------------------------------------------------------
# 4. Mesh
# ----------------------------------------------------------------------------
class MeshBuilder:
    def __init__(self):
        self.v, self.n, self.uv, self.i = [], [], [], []
        self.count = 0

    def add(self, v, uv, tris):
        v = np.asarray(v, dtype=float)
        tris = np.asarray(tris, dtype=np.int64)
        fn = np.cross(v[tris[:, 1]] - v[tris[:, 0]], v[tris[:, 2]] - v[tris[:, 0]])
        nrm = np.zeros_like(v)
        for k in range(3):
            np.add.at(nrm, tris[:, k], fn)
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
        self.v.append(v)
        self.n.append(nrm)
        self.uv.append(np.asarray(uv, dtype=float))
        self.i.append(tris + self.count)
        self.count += len(v)

    def arrays(self):
        return np.vstack(self.v), np.vstack(self.n), np.vstack(self.uv), np.vstack(self.i)


def section_cs(n_exp):
    th = np.linspace(0.0, 2 * math.pi, RING + 1)
    c, s = np.cos(th), np.sin(th)
    e = 2.0 / n_exp
    return th, np.sign(c) * np.abs(c) ** e, np.sign(s) * np.abs(s) ** e


def loft(mb, centres, hw, lat, zc, s_vals, rect, n_exp, swatch_uv):
    """Sweep a superellipse along a planar centreline. centres: Kx2 mm, zc: K lateral offsets."""
    k = len(centres)
    tang = np.gradient(centres, axis=0)
    tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-9)
    nrm = np.stack([-tang[:, 1], tang[:, 0]], 1)
    _, cc, ss = section_cs(n_exp)
    xy = centres[:, None, :] + nrm[:, None, :] * (hw[:, None, None] * cc[None, :, None])
    z = zc[:, None] + lat[:, None] * ss[None, :]
    v = np.concatenate([xy, z[..., None]], 2).reshape(-1, 3)
    u0, v0, uw, vh = rect
    uu = (u0 + uw * s_vals)[:, None] + np.zeros((1, RING + 1))
    vv = (v0 + vh * np.linspace(0, 1, RING + 1))[None, :] + np.zeros((k, 1))
    uv = np.stack([uu, vv], 2).reshape(-1, 2)
    idx = np.arange(k * (RING + 1)).reshape(k, RING + 1)
    a, b, c, d = idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]
    tris = np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)])
    # Make the winding face outward whichever way the centreline runs.
    p = v[tris]
    fn = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    cen = np.concatenate([centres, zc[:, None]], 1)
    out = p.mean(1) - cen[np.clip(tris[:, 0] // (RING + 1), 0, k - 1)]
    if np.sum(np.einsum("ij,ij->i", fn, out)) < 0:
        tris = tris[:, ::-1]
    mb.add(v, uv, tris)
    # End caps
    for end, flip in ((0, False), (k - 1, True)):
        ring = v[idx[end, :-1]]
        centre = np.array([[centres[end, 0], centres[end, 1], zc[end]]])
        cv = np.vstack([centre, ring])
        ct = np.array([[0, 1 + j, 1 + (j + 1) % RING] for j in range(RING)])
        fnc = np.cross(cv[ct[0, 1]] - cv[ct[0, 0]], cv[ct[0, 2]] - cv[ct[0, 0]])
        outward = np.append(-tang[end] if end == 0 else tang[end], 0.0)
        if np.dot(fnc, outward) < 0:
            ct = ct[:, ::-1]
        mb.add(cv, np.tile(swatch_uv, (len(cv), 1)), ct)


def disc(mb, centre_xy, radius, z0, z1, swatch_uv):
    th = np.linspace(0, 2 * math.pi, RING, endpoint=False)
    ring = np.stack([centre_xy[0] + radius * np.cos(th), centre_xy[1] + radius * np.sin(th)], 1)
    v = np.vstack([np.c_[ring, np.full(RING, z0)], np.c_[ring, np.full(RING, z1)]])
    tris = []
    for j in range(RING):
        k = (j + 1) % RING
        tris += [[j, k, RING + k], [j, RING + k, RING + j]]
    mb.add(v, np.tile(swatch_uv, (len(v), 1)), tris)
    for zz, flip in ((z0, True), (z1, False)):
        cv = np.vstack([[centre_xy[0], centre_xy[1], zz], np.c_[ring, np.full(RING, zz)]])
        ct = [[0, 1 + (j + 1) % RING, 1 + j] if flip else [0, 1 + j, 1 + (j + 1) % RING] for j in range(RING)]
        mb.add(cv, np.tile(swatch_uv, (len(cv), 1)), ct)


def atlas_layout(tubes):
    heights = {"main": 300, "head": 200, "fork": 300, "stay": 150, "post": 100}
    rects, y = {}, 0
    for t in tubes:
        h = heights[t["kind"]]
        rects[t["id"]] = (0, y, ATLAS, h)
        y += h
    rects["_swatch"] = (0, y, ATLAS, ATLAS - y)
    return rects


def tube_centres(t):
    a, b = t["chord"]
    n = perp(unit(b - a))
    s = np.linspace(0, 1, N_ST)
    return a + (b - a) * s[:, None] + t["c"][:, None] * n


def build_mesh(tubes, nodes, std, section, lat, zoff, rects, include_aux):
    mb = MeshBuilder()
    n_exp = 2.0 if section == "round" else 2.6
    s = np.linspace(0, 1, N_ST)
    sw = rects["_swatch"]
    swatch = np.array([(sw[0] + sw[2] * 0.5) / ATLAS, (sw[1] + sw[3] * 0.5) / ATLAS])
    for t in tubes:
        if t.get("aux") and not include_aux:
            continue
        r = rects[t["id"]]
        rect = (r[0] / ATLAS, r[1] / ATLAS, r[2] / ATLAS, r[3] / ATLAS)
        cen = tube_centres(t)
        hw, b = t["hw"], lat[t["id"]]
        exp = 2.0 if t["kind"] in ("stay", "head", "post") else n_exp
        if not t.get("paired"):
            loft(mb, cen, hw, b, np.zeros(N_ST), s, rect, exp, swatch)
            continue
        z = zoff[t["id"]]
        if t["kind"] == "fork":
            # Crown: one wide centred section that hands over to the two blades.
            k = max(4, int(N_ST * 0.2))
            wide = lerp(std["headBottomWidth"] / 2, z[:k] + b[:k], smoothstep(0.0, 0.55, s[:k] / s[k - 1]))
            loft(mb, cen[:k], hw[:k], wide, np.zeros(k), s[:k], rect, 2.4, swatch)
            j = max(2, int(N_ST * 0.1))
            for side in (1, -1):
                loft(mb, cen[j:], hw[j:], b[j:], side * z[j:], s[j:], rect, exp, swatch)
        else:
            for side in (1, -1):
                loft(mb, cen, hw, b, side * z, s, rect, exp, swatch)
    # Bottom bracket shell and dropout faces: sized by standards, not by the photo.
    disc(mb, nodes["bb"], std["bbShellOd"] / 2 + 2.0, -std["bbShellWidth"] / 2, std["bbShellWidth"] / 2, swatch)
    for name, spacing in (("rearAxle", std["rearSpacing"]), ("frontAxle", std["frontSpacing"])):
        for side in (1, -1):
            z0 = side * spacing / 2
            disc(mb, nodes[name], 11.0, min(z0, z0 + side * 7.0), max(z0, z0 + side * 7.0), swatch)
    return mb.arrays()


# ----------------------------------------------------------------------------
# 5. Texture
# ----------------------------------------------------------------------------
def unwrap_strip(photo, xf, t, width):
    """Photo resampled into tube coordinates: rows = across the tube, cols = along it."""
    a, b = t["chord"]
    n = perp(unit(b - a))
    s = np.linspace(0, 1, width)
    c = np.interp(s, np.linspace(0, 1, N_ST), t["c"])
    hw = np.interp(s, np.linspace(0, 1, N_ST), t["hw"])
    centre = a + (b - a) * s[:, None] + c[:, None] * n
    tt = np.linspace(1.0, -1.0, STRIP_T) * EDGE_INSET
    pts_mm = centre[None, :, :] + (tt[:, None] * hw[None, :])[..., None] * n
    px = xf.to_px(pts_mm.reshape(-1, 2))
    rgb = np.stack([photo.sample(photo.rgb[..., k], px) for k in range(3)], 1).reshape(STRIP_T, width, 3)
    valid = (photo.sample(photo.maskf, px) > 0.98).reshape(STRIP_T, width)
    if not valid.any():
        return None
    if not valid.all():
        idx = ndimage.distance_transform_edt(~valid, return_distances=False, return_indices=True)
        rgb = rgb[idx[0], idx[1]]
    # Flatten the studio lighting gradient across the tube so the result behaves like paint, not a photo.
    lum = rgb @ np.array([0.299, 0.587, 0.114])
    prof = ndimage.gaussian_filter1d(np.median(lum, axis=1), 4.0, mode="nearest")
    gain = np.clip(np.mean(prof) / np.maximum(prof, 1.0), 0.7, 1.6)
    return np.clip(rgb * gain[:, None, None], 0, 255)


def bake_texture(photo, xf, tubes, rects, out_path):
    atlas = np.zeros((ATLAS, ATLAS, 3), dtype=np.float32)
    ys, xs = np.nonzero(photo.mask)
    base = np.median(photo.rgb[ys, xs], axis=0) if len(ys) else np.array([128.0, 128.0, 128.0])
    atlas[:] = base
    for t in tubes:
        x0, y0, w, h = rects[t["id"]]
        strip = unwrap_strip(photo, xf, t, w)
        if strip is None:
            continue
        exp = 2.0 if t["kind"] in ("stay", "head", "post") else 2.6
        th = 2 * math.pi * (np.arange(h) + 0.5) / h
        cc = np.sign(np.cos(th)) * np.abs(np.cos(th)) ** (2.0 / exp)
        rows = np.clip(np.round((1.0 - cc) / 2 * (STRIP_T - 1)).astype(int), 0, STRIP_T - 1)
        block = strip[rows]
        back = np.sin(th) < 0
        if t.get("decal") and back.any():
            # The far side is a mirror image, so lettering would read backwards. Reversing the
            # middle of the tube along its length restores it; the ends stay put so paint breaks
            # at the joints remain where they are.
            u = np.linspace(0, 1, w)
            wgt = (smoothstep(0.08, 0.2, u) * (1 - smoothstep(0.8, 0.92, u)))[None, :, None]
            block[back] = block[back] * (1 - wgt) + block[back][:, ::-1] * wgt
        atlas[y0 : y0 + h, x0 : x0 + w] = block
    Image.fromarray(atlas.astype(np.uint8)).save(out_path, quality=90, subsampling=0)
    return [int(round(v)) for v in base]


# ----------------------------------------------------------------------------
# 6. Gate
# ----------------------------------------------------------------------------
def render_silhouette(photo, xf, verts, tris):
    img = Image.new("L", (photo.w, photo.h), 0)
    draw = ImageDraw.Draw(img)
    px = xf.to_px(verts[:, :2])
    for tri in tris:
        draw.polygon([tuple(px[k]) for k in tri], fill=255)
    return np.asarray(img) > 0


def gate(photo, xf, verts, tris, tubes, wheelbase_err, overlay_path):
    model = render_silhouette(photo, xf, verts, tris)
    inter = float(np.sum(model & photo.mask))
    union = float(np.sum(model | photo.mask))
    dev = np.concatenate([np.abs(t["c"][t["valid"]]) for t in tubes if t["valid"].any()] or [np.zeros(1)])
    metrics = {
        "iou": round(inter / max(1.0, union), 4),
        "photoCovered": round(inter / max(1.0, float(photo.mask.sum())), 4),
        "modelInsidePhoto": round(inter / max(1.0, float(model.sum())), 4),
        "skeletonMeanMm": round(float(np.mean(dev)), 2),
        "skeletonP95Mm": round(float(np.percentile(dev, 95)), 2),
        "wheelbaseErrMm": None if wheelbase_err is None else round(float(wheelbase_err), 2),
        "measuredStations": round(float(np.mean(np.concatenate([t["valid"] for t in tubes]))), 3),
        "pxPerMm": round(xf.scale, 3),
        "anisotropy": round(float(xf.p[0] / xf.p[1]), 4),
    }
    fails = []
    if metrics["iou"] < GATE["minIoU"]:
        fails.append(f"silhouette IoU {metrics['iou']} < {GATE['minIoU']}")
    if metrics["skeletonP95Mm"] > GATE["maxSkeletonP95Mm"]:
        fails.append(f"tube centrelines sit up to {metrics['skeletonP95Mm']} mm off the chart skeleton")
    if wheelbase_err is not None and abs(wheelbase_err) > GATE["maxWheelbaseErrMm"]:
        fails.append(f"solved wheelbase is {wheelbase_err:+.1f} mm off the chart")
    metrics["pass"] = not fails
    metrics["failures"] = fails
    if overlay_path:
        over = np.full((photo.h, photo.w, 3), 245, dtype=np.float32)
        over[photo.mask] = photo.rgb[photo.mask] * 0.45 + 140
        over[model & ~photo.mask] = [230, 60, 60]  # model where the photo has nothing
        over[photo.mask & ~model] = [50, 110, 235]  # photo the model does not cover
        Image.fromarray(over.astype(np.uint8)).save(overlay_path, quality=85)
    return metrics


# ----------------------------------------------------------------------------
# GLB
# ----------------------------------------------------------------------------
def write_glb(path, verts_mm, normals, uv, tris, texture_uri, sockets_mm, name):
    pos = (verts_mm / 1000.0).astype(np.float32)
    nrm = normals.astype(np.float32)
    tex = uv.astype(np.float32)
    small = len(pos) < 65535
    idx = tris.astype(np.uint16 if small else np.uint32).reshape(-1)
    chunks, views, offset = [], [], 0
    for arr, target in ((pos, 34962), (nrm, 34962), (tex, 34962), (idx, 34963)):
        raw = arr.tobytes()
        pad = (-len(raw)) % 4
        views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(raw), "target": target})
        chunks.append(raw + b"\x00" * pad)
        offset += len(raw) + pad
    nodes = [{"name": "Frame", "mesh": 0}]
    for sname, p in sockets_mm.items():
        nodes.append({"name": f"Socket_{sname}", "translation": [p[0] / 1000.0, p[1] / 1000.0, 0.0]})
    gltf = {
        "asset": {"version": "2.0", "generator": "bike-builder fit_frame.py"},
        "scene": 0,
        "scenes": [{"name": name, "nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": [{"name": name, "primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}, "indices": 3, "material": 0}]}],
        "materials": [
            {
                "name": "FramePaint",
                "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0.1, "roughnessFactor": 0.38},
            }
        ],
        "textures": [{"source": 0, "sampler": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "images": [{"uri": texture_uri}],
        "buffers": [{"byteLength": offset}],
        "bufferViews": views,
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(pos), "type": "VEC3", "min": pos.min(0).tolist(), "max": pos.max(0).tolist()},
            {"bufferView": 1, "componentType": 5126, "count": len(nrm), "type": "VEC3"},
            {"bufferView": 2, "componentType": 5126, "count": len(tex), "type": "VEC2"},
            {"bufferView": 3, "componentType": 5123 if small else 5125, "count": len(idx), "type": "SCALAR"},
        ],
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * ((-len(js)) % 4)
    body = b"".join(chunks)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(body)))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(body), 0x004E4942) + body)
    return len(tris)


# ----------------------------------------------------------------------------
# 7. Size morph
# ----------------------------------------------------------------------------
def describe_end(end, chords):
    """Record a slide as a distance from the nearer end of its base tube, which survives resizing."""
    if "on" not in end:
        return end
    a, b = chords[end["on"]]
    length = float(np.linalg.norm(b - a))
    t = end["t"]
    if t >= 0.5:
        return {"on": end["on"], "from": "b", "mm": round((1 - t) * length, 2), "t": t}
    return {"on": end["on"], "from": "a", "mm": round(t * length, 2), "t": t}


def rechord(tubes, nodes, photo_tubes):
    """Chords for another size: nodes move, slide distances and post length stay as measured."""
    chord = {}
    for t in tubes:
        ends = []
        for key in ("a", "b"):
            e = t["ends"][key]
            if "node" in e:
                ends.append(nodes[e["node"]])
            elif "on" in e:
                a, b = chord[e["on"]]
                d = unit(b - a)
                ends.append(a + d * e["mm"] if e["from"] == "a" else b - d * e["mm"])
            else:
                a, b = chord[e["extendFrom"]]
                ends.append(ends[0] + unit(b - a) * e["length"])
        chord[t["id"]] = (np.array(ends[0], dtype=float), np.array(ends[1], dtype=float))
    return chord


# ----------------------------------------------------------------------------
# Driver
# ----------------------------------------------------------------------------
def np_nodes(nodes):
    return {k: np.array([v["x"], v["y"]], dtype=float) for k, v in nodes.items()}


def fit_tubes(photo, xf, nodes, spec):
    tubes = json.loads(json.dumps(spec.get("tubes") or default_tubes(spec)))
    chord = resolve_ends(photo, xf, nodes, tubes)
    for t in tubes:
        a, b = chord[t["id"]]
        _, c, hw, valid = measure_tube(photo, xf, a, b, t["kind"], t.get("oneSided"))
        t.update(chord=(a, b), c=c, hw=hw, valid=valid)
        t["ends"] = {"a": describe_end(t["a"], chord), "b": describe_end(t["b"], chord)}
        if "extendFrom" in t["b"]:
            t["ends"]["b"] = {"extendFrom": t["b"]["extendFrom"], "length": round(float(np.linalg.norm(b - a)), 2)}
    return tubes


def app_nodes(nodes, chord):
    out = {k: {"x": round(float(v[0]), 2), "y": round(float(v[1]), 2)} for k, v in nodes.items()}
    if "topTube" in chord:
        out["seatCluster"] = {"x": round(float(chord["topTube"][0][0]), 2), "y": round(float(chord["topTube"][0][1]), 2)}
    if "seatStay" in chord:
        out["seatstayJoin"] = {"x": round(float(chord["seatStay"][1][0]), 2), "y": round(float(chord["seatStay"][1][1]), 2)}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--job", required=True)
    args = ap.parse_args()
    job = json.load(open(args.job))
    spec = job["spec"]
    fid = spec["id"]
    std = resolve_standards(spec.get("standards", {}))
    section = spec.get("tubeSection", "round")
    has_post = "seatpost" in spec.get("aux", [])
    out_dir = job["outDir"]
    fits_dir = job["fitsDir"]
    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(fits_dir, exist_ok=True)

    cutouts = job["cutouts"]
    primary = Photo(cutouts[0]["path"])

    # 1. Align every chart size; the best score identifies the size in the photo.
    size_scores = {}
    best = (-1e9, None, None)
    forced = spec.get("photoSize")
    for size, solved in job["sizes"].items():
        if forced and size != forced:
            continue
        nodes = np_nodes(solved["nodes"])
        score, p = align(primary, nodes, cutouts[0].get("anchors"), has_post)
        size_scores[size] = round(float(score), 4)
        if score > best[0]:
            best = (score, size, p)
    _, photo_size, p = best
    xf = Xf(p)
    nodes = np_nodes(job["sizes"][photo_size]["nodes"])
    print(f"[{fid}] photo matches size {photo_size} (scores {size_scores})")

    # 2. Measure
    tubes = fit_tubes(primary, xf, nodes, spec)
    # Re-register against the measured edges, then measure once more on the tighter alignment.
    xf = Xf(refine(primary, xf.p, tubes))
    tubes = fit_tubes(primary, xf, nodes, spec)

    # 3. Depth
    prior = None
    if spec.get("depthPrior") and os.path.exists(spec["depthPrior"]):
        prior = depth_prior(spec["depthPrior"], primary, xf, tubes)
    lat, zoff, prior_used = lateral_profiles(tubes, std, section, prior)

    # 4-6. Mesh, textures and gate for the photographed size
    rects = atlas_layout(tubes)
    colourways, gates = {}, {}
    for k, cut in enumerate(cutouts):
        photo = primary if k == 0 else Photo(cut["path"])
        cxf, ctubes = xf, tubes
        if k > 0:
            # Other colourways are different photographs, often from a slightly different angle.
            # Each is registered and measured on its own, so its paint is unwrapped from where its
            # tubes really are, then applied to the one shared mesh.
            _, cp = align(photo, nodes, cut.get("anchors"), has_post)
            ctubes = fit_tubes(photo, Xf(cp), nodes, spec)
            cxf = Xf(refine(photo, cp, ctubes))
            ctubes = fit_tubes(photo, cxf, nodes, spec)
        tex_name = f"{cut['colourway']}.jpg"
        base = bake_texture(photo, cxf, ctubes, rects, os.path.join(out_dir, tex_name))
        v, _, _, tr = build_mesh(ctubes, nodes, std, section, lat, zoff, rects, include_aux=True)
        gates[cut["colourway"]] = gate(
            photo, cxf, v, tr, ctubes, job["sizes"][photo_size].get("wheelbaseErrorMm"), os.path.join(fits_dir, f"{fid}-{cut['colourway']}-overlay.jpg")
        )
        colourways[cut["colourway"]] = {"url": f"{job['urlBase']}/{tex_name}", "cutoutId": cut["id"], "baseColor": "#%02x%02x%02x" % tuple(base)}
        g = gates[cut["colourway"]]
        print(f"[{fid}] {cut['colourway']}: IoU {g['iou']}  skeleton p95 {g['skeletonP95Mm']} mm  {'PASS' if g['pass'] else 'FAIL ' + '; '.join(g['failures'])}")

    # 7. Every size from the same fitted graph
    default_tex = f"{cutouts[0]['colourway']}.jpg"
    sizes_out = {}
    for size, solved in job["sizes"].items():
        sn = np_nodes(solved["nodes"])
        chord = rechord(tubes, sn, tubes)
        sized = [dict(t, chord=chord[t["id"]]) for t in tubes]
        v, n, uv, tr = build_mesh(sized, sn, std, section, lat, zoff, rects, include_aux=False)
        glb = f"{size}.glb"
        sockets = {"BB": sn["bb"], "RearAxle": sn["rearAxle"], "FrontAxle": sn["frontAxle"], "HeadTop": sn["headTop"], "SeatTubeTop": sn["seatTubeTop"], "ForkCrown": sn["forkCrown"]}
        ntri = write_glb(os.path.join(out_dir, glb), v, n, uv, tr, default_tex, sockets, f"{fid}-{size}")
        sizes_out[size] = {
            "url": f"{job['urlBase']}/{glb}",
            "nodes": app_nodes(sn, chord),
            "stackMm": round(solved["stackMm"], 1),
            "reachMm": round(solved["reachMm"], 1),
            "wheelbaseMm": round(solved["wheelbaseMm"], 1),
            "triangles": ntri,
        }

    primary_gate = gates[cutouts[0]["colourway"]]
    result = {
        "id": fid,
        "source": "photo-fit",
        "photoSize": photo_size,
        "sizeScores": size_scores,
        "sizes": sizes_out,
        "colourways": colourways,
        "defaultColourway": cutouts[0]["colourway"],
        "gate": primary_gate,
        "gates": gates,
    }
    graph = {
        "id": fid,
        "photoSize": photo_size,
        "section": section,
        "standards": std,
        "depthPrior": dict(prior or {"used": False, "reason": "none supplied"}, applied=prior_used),
        "transform": {"sx": xf.p[0], "sy": xf.p[1], "rot": xf.p[2], "tx": xf.p[3], "ty": xf.p[4]},
        "tubes": [
            {
                "id": t["id"],
                "kind": t["kind"],
                "paired": bool(t.get("paired")),
                "aux": bool(t.get("aux")),
                "ends": t["ends"],
                "lengthMm": round(float(np.linalg.norm(t["chord"][1] - t["chord"][0])), 1),
                "measured": round(float(np.mean(t["valid"])), 3),
                "centreOffsetMm": [round(float(x), 2) for x in t["c"]],
                "halfWidthMm": [round(float(x), 2) for x in t["hw"]],
                "halfDepthMm": [round(float(x), 2) for x in lat[t["id"]]],
                "lateralOffsetMm": [round(float(x), 2) for x in zoff[t["id"]]] if t["id"] in zoff else None,
            }
            for t in tubes
        ],
        "gates": gates,
    }
    json.dump(graph, open(os.path.join(fits_dir, f"{fid}.framegraph.json"), "w"), indent=1)
    json.dump(result, open(job["resultPath"], "w"), indent=2)


if __name__ == "__main__":
    main()
