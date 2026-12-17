"""CAST SLOTS - where a generated person can stand in a set and still read.

The cast builder used to put people where the set's own cast stands, which is a guess about a camera it never
looked through. This solves it the other way round: for each set, walk a grid of positions in front of that
set's own camera, project the head through every camera preset the set answers, and keep only the positions
where the head is inside the safe frame at a readable size. The result is data, config/set_slots.json, which
pipeline/4_shot_briefs.py reads before it falls back to guessing.

    python3 tools/cast_slots.py                  # solve and write config/set_slots.json
    python3 tools/cast_slots.py --show desk den  # print the table for those sets
"""
from __future__ import annotations
import json
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pipeline"))
from importlib import import_module
B = import_module("4_shot_briefs")

W, H = 1280, 720
CH, FOOT = 1536, 1500          # the character canvas: head radius and eye line are in its pixels
MARGIN = 0.06                  # safe margin, fraction of frame width/height
MIN_FRAC, MAX_FRAC = 0.065, 0.38  # head height as a fraction of frame height: just inside the gate's own limits
HEAD_R, HEAD_Y = 205, 560      # the generated cast's own design numbers


def project(cam, p):
    pos, look, fov = cam["pos"], cam["look"], cam["fov"]
    sub = lambda a, b: [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
    dot = lambda a, b: a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    cross = lambda a, b: [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    nrm = lambda a: (lambda l: [v / l for v in a])(math.hypot(*a) or 1)
    f = nrm(sub(look, pos)); r = nrm(cross(f, [0, 1, 0])); u = cross(r, f)
    tanY = math.tan(fov * math.pi / 360); aspect = W / H
    v = sub(p, pos); z = dot(v, f)
    if z <= 0.02:
        return None
    nx = dot(v, r) / (z * tanY * aspect); ny = dot(v, u) / (z * tanY)
    return [(nx * 0.5 + 0.5) * W, (0.5 - ny * 0.5) * H]


def head_box(cam, pos_xyz, worldH=1.72):
    x, y, z = pos_xyz
    cy = y + worldH * (FOOT - HEAD_Y) / CH
    r = worldH * HEAD_R / CH
    pts = [project(cam, [x - r, cy + r, z]), project(cam, [x + r, cy + r, z]),
           project(cam, [x - r, cy - r, z]), project(cam, [x + r, cy - r, z])]
    if any(p is None for p in pts):
        return None
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def fits(cam, pos_xyz):
    b = head_box(cam, pos_xyz)
    if not b:
        return None
    l, t, r, bo = b
    if l < MARGIN * W or r > W - MARGIN * W or t < MARGIN * H or bo > H - MARGIN * H:
        return None
    frac = (bo - t) / H
    if not (MIN_FRAC <= frac <= MAX_FRAC):
        return None
    return frac


def solve(name):
    """Grid-search standable ground positions in front of this set's lens, scored by preset coverage."""
    presets = [B.cam_for(name, p) for p in B.PRESETS]
    pos0, look0, _ = B.SETS[name]["cam"]
    dx, dz = look0[0] - pos0[0], look0[2] - pos0[2]
    n = math.hypot(dx, dz) or 1
    ux, uz = dx / n, dz / n                      # unit vector from the lens toward what it is pointed at
    cand = []
    for dist in [i * 0.5 for i in range(4, 21)]:          # 2.0 .. 10.0 m in front of the lens
        bx, bz = pos0[0] + ux * dist, pos0[2] + uz * dist
        for off in [i * 0.25 for i in range(-10, 11)]:     # sideways off the centre line, +/- 2.5 m
            cand.append((round(bx - uz * off, 2), 0.0, round(bz + ux * off, 2)))
    scored = []
    for c in cand:
        fr = [fits(cam, c) for cam in presets]
        ok = sum(1 for f in fr if f)
        if not ok:
            continue
        frs = [f for f in fr if f]
        comfort = sum(abs(f - 0.20) for f in frs) / len(frs)   # closest to a comfortable medium shot
        scored.append((ok, -comfort, c, fr))
    if not scored:
        return None
    best = max(s[0] for s in scored)
    scored = [s for s in scored if s[0] == best]
    scored.sort(key=lambda s: s[1])
    chosen = []
    for ok, _, c, fr in scored:
        if all(math.hypot(c[0] - o["pos"][0], c[2] - o["pos"][2]) > 0.9 for o in chosen):
            chosen.append({"pos": [c[0], 0.0, c[2]], "rotY": -0.14 if c[0] < pos0[0] else 0.14,
                           "frac": [round(f, 3) if f else None for f in fr]})
        if len(chosen) >= 4:
            break
    return {"presets_ok": best, "presets_total": len(B.PRESETS), "slots": chosen}


def main():
    only = sys.argv[2:] if len(sys.argv) > 2 and sys.argv[1] == "--show" else None
    out = {"_note": "Per-set standable slots, solved by tools/cast_slots.py: each position keeps a generated "
                    "person's head inside the safe frame, at a readable size, in every camera preset the set "
                    "answers. pos is world metres (y = the floor), rotY faces them at the set. Regenerate after "
                    "moving a set's camera or its own cast.", "sets": {}}
    rows = []
    for name in sorted(B.SETS):
        if name in getattr(B, "NO_CAST_SETS", set()):
            continue
        r = solve(name)
        if not r:
            rows.append(f"{name:12s} no position fits every preset")
            continue
        out["sets"][name] = {"presets_ok": r["presets_ok"], "slots": r["slots"]}
        rows.append(f"{name:12s} {r['presets_ok']}/{r['presets_total']} presets, {len(r['slots'])} slots: " +
                    ", ".join(f"({s['pos'][0]:.2f},{s['pos'][2]:.2f})" for s in r["slots"]))
    if only:
        rows = [r for r in rows if r.split()[0] in only]
    print("\n".join(rows))
    if not only:
        os.makedirs("config", exist_ok=True)
        json.dump(out, open("config/set_slots.json", "w"), indent=1)
        print(f"wrote config/set_slots.json ({len(out['sets'])} sets)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
