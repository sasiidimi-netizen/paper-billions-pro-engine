#!/usr/bin/env python3
"""framegate.py : the four picture faults that shipped in the first proof film.

    framegate.py --project projects/radiumfilm              # data + frames from out/frames
    framegate.py --project projects/radiumfilm --video out/film.mp4
    framegate.py --project projects/radiumfilm --json

Every rule here is generic: it names no film, no company and no topic.

  1. BLACK.  A caption renders over the live shot, never on a black bed. Black is only a hard cut between
     chapters: at most 0.3s per segment, and at most 2% of the runtime in total. Measured with ffmpeg's
     blackdetect on the encoded film when a video is given, otherwise by measuring the rendered frames.

  2. COVERAGE.  A sentence that names people or a workplace has to show them. If a beat says "workers",
     "women", "the factory", "the plant", the shot it plays on must have a figure in it (and for a workplace
     word, a set that is a workplace rather than a skyline). The subject words are read from the beat text.

  3. FRAMING.  No character may be cut by the frame edge: the projected body box of every figure in every
     shot must sit inside the frame with a margin.

  4. UNLABELLED NUMBER.  A number on screen is labelled from its first frame. A counter with no label is a
     defect, not texture.
"""
from __future__ import annotations
import argparse, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FF = os.environ.get("FFMPEG", "ffmpeg")
if not os.path.exists(FF):
    FF = "ffmpeg"

PEOPLE = ("worker", "workers", "woman", "women", "girl", "girls", "employee", "employees", "people", "men",
          "man", "staff", "crew", "painter", "painters", "clerk", "clerks", "family", "families", "crowd")
WORKPLACE = {"factory": ("factory", "plant", "workshop", "mill", "floor", "dairy", "lab"),
             "plant": ("factory", "plant", "workshop", "mill", "floor", "dairy", "lab"),
             "office": ("office", "desk", "boardroom", "court"),
             "court": ("court", "boardroom"),
             "lab": ("lab", "desk", "server", "workshop"),
             "shop": ("shop", "market", "restaurant", "dairy", "counter"),
             "market": ("market", "shop", "dairy", "restaurant", "counter")}
MAX_BLACK_SEGMENT = 0.3
MAX_BLACK_SHARE = 0.02


def project_cam(cam, w, h):
    import numpy as np
    pos = np.array(cam.get("pos", [0, 1.5, 3.5]), float)
    look = np.array(cam.get("look", [0, 1.2, 0]), float)
    fwd = look - pos
    n = np.linalg.norm(fwd)
    if n < 1e-6:
        return None
    fwd /= n
    right = np.cross(fwd, np.array([0.0, 1.0, 0.0]))
    rn = np.linalg.norm(right)
    if rn < 1e-6:
        return None
    right /= rn
    up = np.cross(right, fwd)
    t = np.tan(__import__("math").radians(float(cam.get("fov", 46))) / 2.0)
    aspect = w / float(h)

    def to_px(p):
        d = np.array(p, float) - pos
        z = float(np.dot(d, fwd))
        if z <= 0.01:
            return None
        x = float(np.dot(d, right)) / (z * t * aspect)
        y = float(np.dot(d, up)) / (z * t)
        return ((x + 1) / 2 * w, (1 - y) / 2 * h)
    return to_px


def black_segments(video):
    out = subprocess.run([FF, "-hide_banner", "-i", video, "-vf", "blackdetect=d=0.05:pix_th=0.10",
                          "-an", "-f", "null", "-"], capture_output=True, text=True).stderr
    segs = []
    for m in re.finditer(r"black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)", out):
        segs.append((float(m.group(1)), float(m.group(2)), float(m.group(3))))
    dur = subprocess.run([FF, "-hide_banner", "-i", video], capture_output=True, text=True).stderr
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", dur)
    total = (int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))) if m else 0.0
    return segs, total


def black_from_frames(frames_dir, fps):
    """No encoded film yet: measure the rendered frames instead, one sample per frame."""
    import numpy as np
    files = sorted(f for f in os.listdir(frames_dir) if f.endswith((".jpg", ".png")))
    segs, cur = [], None
    for i, f in enumerate(files):
        raw = subprocess.run([FF, "-v", "error", "-i", os.path.join(frames_dir, f), "-vf", "scale=64:36",
                              "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True).stdout
        dark = bool(raw) and max(raw) < 26
        t = i / float(fps)
        if dark and cur is None:
            cur = t
        elif not dark and cur is not None:
            segs.append((cur, t, t - cur)); cur = None
    if cur is not None:
        segs.append((cur, len(files) / float(fps), len(files) / float(fps) - cur))
    return segs, len(files) / float(fps)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--video", default=None)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    proj = os.path.abspath(a.project)
    P = json.load(open(os.path.join(proj, "project.json")))
    shots = json.load(open(os.path.join(proj, "shots.json")))["shots"]
    W, H = P.get("size") or [1920, 1080]
    fps = P.get("fps", 30)
    sets = P.get("sets") or {}
    errors, notes = [], []

    # ---- 1. black
    video = a.video or (os.path.join(proj, "out", "film.mp4") if os.path.exists(os.path.join(proj, "out", "film.mp4")) else None)
    if video and os.path.exists(video):
        segs, total = black_segments(video)
        src = os.path.basename(video)
    else:
        fr = os.path.join(proj, "out", "frames")
        if not os.path.isdir(fr):
            errors.append("black: no film and no frames to measure")
            segs, total = [], 0.0
        else:
            segs, total = black_from_frames(fr, fps)
        src = "frames"
    black_total = sum(s[2] for s in segs)
    for (s0, s1, d) in segs:
        if d > MAX_BLACK_SEGMENT + 1e-6:
            errors.append(f"black: {d:.2f}s of black at {s0:.2f}s..{s1:.2f}s (a cut may hold black for "
                          f"{MAX_BLACK_SEGMENT}s, a caption may not sit on black at all)")
    if total and black_total / total > MAX_BLACK_SHARE:
        errors.append(f"black: {black_total:.2f}s of black in {total:.2f}s is {100 * black_total / total:.1f}% "
                      f"of the film (limit {int(MAX_BLACK_SHARE * 100)}%)")
    notes.append(f"black: {len(segs)} segment(s), {black_total:.2f}s of {total:.2f}s, from {src}")

    # ---- 2. coverage: a sentence that names people or a workplace has to show them
    for s in shots:
        # a card counts too: a typed caption that names people and sits on black is the worst case of both
        # faults at once, and it must not be skipped just because it carries no set
        # a typing card carries its words in segs (each a typed line), a picture shot in its subtitle
        segs = " ".join(str(seg[0]) for seg in (s.get("segs") or []) if seg)
        text = (s.get("subtitle") or s.get("text") or segs or "").lower()
        if not text:
            continue
        if s.get("type") == "card":
            named = [w for w in PEOPLE if re.search(r"\b" + w + r"\b", text)]
            if named:
                errors.append(f"{s['id']}: the caption says {named[0]!r} over a card with no shot behind it")
            continue
        cast = ((sets.get(s.get("set")) or {}).get("cast")) or {}
        figures = [c for c in cast if not str(c).startswith("obj_")]
        named_people = [w for w in PEOPLE if re.search(r"\b" + w + r"\b", text)]
        if named_people and not figures:
            errors.append(f"{s['id']}: the beat says {named_people[0]!r} and the shot has no person in it "
                          f"(set {s.get('set')!r})")
        for word, vocab in WORKPLACE.items():
            if re.search(r"\b" + word + r"\b", text):
                setname = (s.get("set") or "")
                if not any(v in setname for v in vocab) and not figures:
                    errors.append(f"{s['id']}: the beat names a {word!r} and the shot is {setname!r} with nobody in it")
                break

    # ---- 3. framing: no character cut by the frame edge
    for s in shots:
        if s.get("type") == "card":
            continue
        cam = s.get("cam") or {}
        to_px = project_cam(cam, W, H)
        cast = ((sets.get(s.get("set")) or {}).get("cast")) or {}
        if not to_px:
            continue
        for cid, c in cast.items():
            if str(cid).startswith("obj_"):
                continue
            pos = c.get("pos") or [0, 0, 0]
            hgt = float(c.get("worldH") or 1.65)
            top = to_px([pos[0], hgt, pos[2]])
            bot = to_px([pos[0], 0.0, pos[2]])
            if not top or not bot:
                continue
            half = 0.30 * abs(bot[1] - top[1])
            x0, x1 = top[0] - half, top[0] + half
            y0, y1 = top[1], bot[1]
            if x0 < 0 or x1 > W or y0 < 0 or y1 > H:
                errors.append(f"{s['id']}: {cid} is cut by the frame edge (box {x0:.0f},{y0:.0f}..{x1:.0f},{y1:.0f} "
                              f"in {W}x{H})")

    # ---- 4. unlabelled numbers
    for s in shots:
        for p in (s.get("props2d") or []):
            if p.get("kind") == "counter" and not str(p.get("text") or "").strip():
                errors.append(f"{s['id']}: a counter shows {p.get('to')} with no label")

    report = {"project": os.path.basename(proj), "ok": not errors, "notes": notes, "errors": errors}
    if a.json:
        print(json.dumps(report, indent=1))
    else:
        for n in notes:
            print("  . " + n)
        for e in errors:
            print("  ! " + e)
        print(f"framegate: {'PASS' if not errors else f'{len(errors)} finding(s)'}")
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
