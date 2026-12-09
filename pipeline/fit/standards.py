"""Interface standards used as hard constraints on the axis a side photo cannot see.

Values are typical outer dimensions for each standard, in millimetres. They bound
the lateral (z) size of every tube at its joints; the fit interpolates between them.
"""

BB_SHELLS = {
    # name: (shell width, shell outer diameter)
    "bsa-68": (68.0, 46.0),
    "bsa-73": (73.0, 46.0),
    "bb86": (86.5, 52.0),
    "bb30": (68.0, 52.0),
    "pf30": (68.0, 56.0),
    "t47-68": (68.0, 56.0),
    "t47-86": (86.5, 56.0),
}

AXLES = {
    # name: over-locknut spacing
    "qr-100": 100.0,
    "12x100": 100.0,
    "15x110": 110.0,
    "track-120": 120.0,
    "qr-130": 130.0,
    "qr-135": 135.0,
    "12x142": 142.0,
    "12x148": 148.0,
}

HEADSETS = {
    # name: (head tube outer width at top, at bottom)
    "1-straight": (32.0, 32.0),
    "1-1/8-straight": (36.0, 36.0),
    "1-1/8-integrated": (46.0, 46.0),
    "tapered-1.25": (46.0, 52.0),
    "tapered-1.5": (48.0, 58.0),
}

SEATPOSTS = {
    # name: seat tube outer width at the clamp
    "27.2": 31.8,
    "30.9": 34.9,
    "31.6": 35.0,
    "aero": 30.0,
}


def resolve(std: dict) -> dict:
    """Turn the named standards in a spec into the numbers the fit needs."""
    shell_w, shell_od = BB_SHELLS[std.get("bbShell", "bsa-68")]
    head_top, head_bottom = HEADSETS[std.get("headset", "1-1/8-integrated")]
    return {
        "bbShellWidth": shell_w,
        "bbShellOd": shell_od,
        "rearSpacing": AXLES[std.get("rearAxle", "qr-130")],
        "frontSpacing": AXLES[std.get("frontAxle", "qr-100")],
        "headTopWidth": head_top,
        "headBottomWidth": head_bottom,
        "seatTubeTopWidth": SEATPOSTS[std.get("seatpost", "27.2")],
        "maxTire": float(std.get("maxTireMm", 32)),
    }
