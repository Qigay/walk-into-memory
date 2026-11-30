#!/usr/bin/env python3
"""Write a synthetic courtyard splat for the Quest WebXR client.

No photograph, no ML Sharp weights: a floor, a wall, a tree, a bush and a
person-shaped blob, encoded as SPZ v2 (the same layout as pipeline/wim/spz.py)
plus a walk-into-memory.scene JSON sidecar.

Scene coordinates are y-down / z-forward, matching the pipeline. The SPZ
payload stores the Niantic right-up-back frame (y and z flipped).
"""

import gzip
import json
import math
import random
import struct
from pathlib import Path

MAGIC = 0x5053474E
FRACTIONAL_BITS = 12
SH_C0 = 0.28209479177387814

W, H, F = 768, 1024, 1100.0
CAMERA_HEIGHT = 1.55


def _u8(value):
    return max(0, min(255, int(round(value))))


def encode_spz(points):
    """points: iterable of (x, y, z, r, g, b, opacity, scale) in the y-down frame."""
    n = len(points)
    positions = bytearray()
    alphas = bytearray()
    colors = bytearray()
    scales = bytearray()
    rotations = bytearray()
    limit = (2 ** 23) / (2 ** FRACTIONAL_BITS)
    for x, y, z, r, g, b, opacity, scale in points:
        stored = (x, -y, -z)
        for coord in stored:
            if abs(coord) >= limit:
                raise ValueError(f"coordinate {coord} exceeds the SPZ range")
            quantized = int(round(coord * (2 ** FRACTIONAL_BITS)))
            if quantized < 0:
                quantized += 1 << 24
            positions += bytes((quantized & 255, (quantized >> 8) & 255, (quantized >> 16) & 255))
        alphas.append(_u8(opacity * 255))
        for channel in (r, g, b):
            dc = (channel - 0.5) / SH_C0
            colors.append(_u8(dc * 0.15 * 255 + 127.5))
        log_scale = math.log(max(scale, 1e-4))
        byte = _u8((log_scale + 10) * 16)
        scales += bytes((byte, byte, byte))
        # Identity quaternion in the stored frame: xyz = 0, w = 1.
        rotations += bytes((128, 128, 128))
    header = struct.pack("<IIIBBBB", MAGIC, 2, n, 0, FRACTIONAL_BITS, 0, 0)
    return gzip.compress(header + positions + alphas + colors + scales + rotations, mtime=0)


def decode_spz(data):
    raw = gzip.decompress(data)
    magic, version, n, sh, fb, flags, _reserved = struct.unpack_from("<IIIBBBB", raw, 0)
    if magic != MAGIC or version != 2:
        raise ValueError(f"unexpected SPZ header {magic:#x} version {version}")
    off = 16
    xyz = []
    for i in range(n):
        coords = []
        for axis in range(3):
            b0, b1, b2 = raw[off + (i * 3 + axis) * 3 : off + (i * 3 + axis) * 3 + 3]
            value = b0 | (b1 << 8) | (b2 << 16)
            if value & 0x800000:
                value -= 0x1000000
            coords.append(value / (2 ** fb))
        sx, sy, sz = coords
        xyz.append((sx, -sy, -sz))
    return {"count": n, "sh": sh, "flags": flags, "xyz": xyz}


def project(x, y, z):
    ax = 2 * F / W
    ay = 2 * F / H
    return ax * x / z, ay * y / z


def build_points(seed=7):
    rng = random.Random(seed)
    points = []
    person = []

    def add(x, y, z, color, opacity, scale, bucket=None):
        jitter = tuple(min(1, max(0, c + rng.uniform(-0.03, 0.03))) for c in color)
        item = (x, y, z, *jitter, opacity, scale * rng.uniform(0.85, 1.15))
        points.append(item)
        if bucket is not None:
            bucket.append(item)

    for _ in range(30000):
        x = rng.uniform(-1.7, 1.7)
        z = rng.uniform(0.45, 3.7)
        grass = abs(x) > 0.45
        color = (0.28, 0.52, 0.22) if grass else (0.48, 0.40, 0.30)
        add(x, CAMERA_HEIGHT + rng.uniform(-0.01, 0.01), z, color, 0.85, 0.035)

    for _ in range(14000):
        add(
            rng.uniform(-1.75, 1.75),
            rng.uniform(-0.35, CAMERA_HEIGHT),
            3.55 + rng.uniform(-0.02, 0.02),
            (0.72, 0.66, 0.55),
            0.9,
            0.04,
        )

    for _ in range(8000):
        # Green canopy, left of the person and tall enough for the wind weight.
        dx, dy, dz = rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)
        norm = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
        radius = rng.random() ** 0.5
        add(
            -1.45 + dx / norm * radius * 0.42,
            -0.35 + dy / norm * radius * 0.55,
            3.05 + dz / norm * radius * 0.35,
            (0.18, 0.58, 0.16),
            0.88,
            0.04,
        )

    for _ in range(7000):
        dx, dy, dz = rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)
        norm = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
        radius = rng.random() ** 0.5
        add(
            1.2 + dx / norm * radius * 0.42,
            0.85 + dy / norm * radius * 0.35,
            2.35 + dz / norm * radius * 0.35,
            (0.22, 0.5, 0.18),
            0.88,
            0.038,
        )

    for _ in range(6500):
        add(
            -0.15 + rng.gauss(0, 0.1),
            rng.uniform(0.15, CAMERA_HEIGHT),
            2.05 + rng.gauss(0, 0.06),
            (0.18, 0.32, 0.72),
            0.95,
            0.02,
            person,
        )
    for _ in range(1800):
        add(
            -0.15 + rng.gauss(0, 0.055),
            rng.gauss(-0.05, 0.08),
            2.05 + rng.gauss(0, 0.05),
            (0.78, 0.58, 0.42),
            0.96,
            0.018,
            person,
        )
    return points, person


def _box(coords, pad, clip):
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    x0, x1 = min(xs) - pad, max(xs) + pad
    y0, y1 = min(ys) - pad, max(ys) + pad
    if clip is not None:
        x0, x1, y0, y1 = (max(-clip, min(clip, c)) for c in (x0, x1, y0, y1))
    return [round(c, 4) for c in (x0, x1, y0, y1)]


def make_sidecar(person):
    projected = [project(p[0], p[1], p[2]) for p in person]
    edge_box = _box(projected, 0.03, 0.78)
    still = _box(projected, 0.03, None)
    depth = max(p[2] for p in person) + 1.0
    ax = 2 * F / W
    ay = 2 * F / H
    # Identity camera: the synthetic scene is already in the y-down camera frame.
    matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1]
    edge = [*matrix, 0, 0, 0, round(ax, 6), 0, round(ay, 6), 0, *edge_box, 1.02, 0, 0, 0]
    if len(edge) != 24:
        raise ValueError(f"edge frame has {len(edge)} floats")
    return {
        "format": "walk-into-memory.scene",
        "version": 1,
        "cameraHeight": CAMERA_HEIGHT,
        "imageSize": [W, H],
        "edgeFrame": edge,
        "wind": {
            "ground": CAMERA_HEIGHT,
            "up": -1.0,
            "stillBox": still,
            "stillDepth": round(depth, 3),
        },
        "note": "Synthetic courtyard generated by webxr/scripts/make_sample.py. No photograph.",
    }


def main():
    root = Path(__file__).resolve().parents[1] / "public" / "samples"
    root.mkdir(parents=True, exist_ok=True)
    points, person = build_points()
    payload = encode_spz(points)
    decoded = decode_spz(payload)
    if decoded["count"] != len(points):
        raise SystemExit("round-trip count mismatch")
    floor = [p for p in decoded["xyz"] if abs(p[1] - CAMERA_HEIGHT) < 0.03 and p[2] > 0.4]
    if len(floor) < 1000:
        raise SystemExit("floor points did not survive the SPZ round trip")
    sidecar = make_sidecar(person)
    tree = project(-1.45, -0.35, 3.05)
    bush = project(1.2, 0.85, 2.35)
    still = sidecar["wind"]["stillBox"]
    for name, uv in (("tree", tree), ("bush", bush)):
        inside = still[0] <= uv[0] <= still[1] and still[2] <= uv[1] <= still[3]
        if inside:
            raise SystemExit(f"{name} projects inside the wind-free box {still}: {uv}")
    spz_path = root / "synthetic-courtyard.spz"
    json_path = root / "synthetic-courtyard.json"
    spz_path.write_bytes(payload)
    json_path.write_text(json.dumps(sidecar, indent=1) + "\n")
    notice = root / "SYNTHETIC.txt"
    notice.write_text(
        "synthetic-courtyard.spz and synthetic-courtyard.json are generated\n"
        "by webxr/scripts/make_sample.py (seed 7). They contain no photograph\n"
        "and no Apple ML Sharp data. The scene is a floor, a wall, a tree, a\n"
        "bush and a person-shaped blob, licensed with the rest of this project\n"
        "(MIT). Regenerate with: python3 webxr/scripts/make_sample.py\n"
    )
    print(f"wrote {spz_path} ({decoded['count']} splats, {len(payload)} bytes)")
    print(f"wrote {json_path}")


if __name__ == "__main__":
    main()
