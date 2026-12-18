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


  4. UNLABELLED NUMBER.  A number on screen is labelled from its first frame. A counter with no label is a
     defect, not texture.

  6. CLIPPED TEXT.  A sign board is a fixed width and the lettering has to fit inside it. Every sign in a
     description is re-measured in the brush alphabet by the engine's own fitting law (tools/textfit.mjs), so this
     fails on a frame that was already drawn: it reads the description, not the pixels. A board whose string cannot
     fit even at the minimum lettering fails, and so does a fit check that could not run.

  5. GROUND COVERAGE.  Of the ground - everything in the picture outside the figure cards - at least 35% must sit above
     0.06 luma. The old rule here was a mean-luma band of 0.28-0.45 and it is retired: it passed the frame with the worst
     figure-to-ground contrast and failed the two that read best, because it measures how bright a frame is on average and
     a dark ground is exactly what it rejects - which is also what the target has. What it was trying to catch is a lit
     figure standing in a void, and that is a fact about the ground, not the average.
     The figure boxes come from the rig's own transform, projected to screen (a billboard of worldH at the figure's
     position, facing the camera, 1024x1536 canvas), never from the brightest pixels in the frame: a figure in shadow is
     not the brightest thing in its shot, and a box found that way makes the coverage number meaningless.
     Figure-to-ground contrast is printed and NOT gated. Once every boundary carries a line, a figure separates from its
     ground by the line rather than by being brighter than it, so a contrast gate would fail correct frames.
     A still that cannot be read fails. A shot with no figure in it prints that it has none and coverage does not apply.
"""
from __future__ import annotations
import argparse, json, os, re, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FF = os.environ.get("FFMPEG", "ffmpeg")
if not os.path.exists(FF):
    FF = "ffmpeg"

PEOPLE = ("worker", "workers", "woman", "women", "girl", "girls", "employee", "employees", "people", "men",
          "man", "staff", "crew", "painter", "painters", "clerk", "clerks", "family", "families", "crowd")
# There is no set table any more. The coverage gate existed to stop a beat being shown in a room that cannot
# contain it; with the rooms deleted it has nothing to check against, so it refuses rather than passing a frame it
# cannot certify. A gate that reads nothing must fail.
WORKPLACES = {}
SET_PLACES = {}
_NO_SET_TABLE = ("config/set_contents.json is gone: the set library was deleted and no scene generator exists yet. "
                 "Coverage of a beat cannot be certified, so this check fails.")


def workplace_in(text):
    """(kind, the word that named it) for the first workplace the beat names, or None."""
    for kind, words in WORKPLACES.items():
        for w in words:
            if re.search(r"\b" + re.escape(w) + r"\b", text):
                return kind, w
    return None


BLACK_CEIL = 0.02           # luma below this counts as black, for the budget below
BLACK_MIN_SHARE = 0.15      # the share of an interior or night picture that must be black. Reference frames: 0.232 to
                            # 0.362. Our own interior shot with the grade at lift 0: 0.223. The same shot with the
                            # 0.02 lift that shipped in the still path: 0.076. The floor sits 0.074 above the defect
                            # and 0.073 below our good frame - symmetric, and both sides measured rather than chosen.
TORSO_FILL_MIN = 126.0 / 255.0  # the darkest fill a figure's torso may have. The reference's own worst frame is 126.4,
                                # so this is their floor and not a round number chosen for comfort: across their three
                                # frames no torso fill goes below 126, and their ink at 1/255 has 125+ units of contrast
                                # to sit against on every side. Ours reached 81 on a brown coat and 38 on a worst frame.
INK_MAX = 8.0 / 255.0           # the ink line is drawn after the grade at 1/255; anything at or below this is the line
                                # and not a fill, so it cannot set the fill's minimum.
GROUND_LIT = 0.06           # luma at or above this counts as ground that carries light
GROUND_MIN = 0.35           # share of the ground that must carry light. Reference frames: 0.446 and 0.479. A lit figure
                            # in an unlit room: 0.243. The threshold sits in the middle of that gap, not on a principle.
CARD_ASPECT = 1024.0 / 1536.0   # the figure card's canvas, so a billboard of worldH is this wide
LIFT_DEFAULT = 0.0          # the grade's lift default, reported (never applied) by rule 5: see the lift line.
                            # It is 0 in the engine since 8c7984c; this number only fills in for a shot that
                            # names no grade at all, and a gate that reports a default the engine no longer has
                            # is a gate agreeing with itself.
MAX_BLACK_SEGMENT = 0.3
MAX_BLACK_SHARE = 0.02


TEXTFIT = os.path.join(ROOT, "tools", "textfit.mjs")


def sign_entries(desc, prefix=""):
    """One entry per sign board in a description: the string, the size the engine would ask for, the face width."""
    out = []
    for i, it in enumerate((desc or {}).get("items") or []):
        if not isinstance(it, dict) or it.get("type") != "sign":
            continue
        w, h = it.get("w"), it.get("h")
        if not w or not h:
            continue
        ch = round(1024 * h / w)
        out.append({"field": "%sitems[%d].text on a sign board %sx%s m" % (prefix, i, w, h),
                    "text": it.get("text") or "", "size": ch * (it.get("text_fill") or 0.55), "maxW": 1024})
    return out


def check_text(entries):
    """Rule 6. Ask the engine's own fit law whether each board's string fits. Returns failures."""
    if not entries:
        return []
    node = shutil.which("node") or "node"
    try:
        r = subprocess.run([node, TEXTFIT], input=json.dumps(entries), capture_output=True, text=True, timeout=120)
    except Exception as e:
        return ["TEXT: the fit check could not run (%s), so no board can be certified" % e]
    try:
        rows = json.loads(r.stdout)
    except Exception:
        tail = (r.stderr or "no output").strip().splitlines()[-1][:200]
        return ["TEXT: the fit check printed nothing readable (%s), so no board can be certified" % tail]
    fails = []
    for row in rows:
        if row.get("ok"):
            print("  text  %-46s %-18s ink %6.1f px of a %6.1f px box, scale %.2f"
                  % (row.get("field", ""), json.dumps(row.get("text", "")), row.get("width", 0),
                     row.get("box", 0), row.get("scale", 1)))
        else:
            print("  text  %-46s %-18s DOES NOT FIT" % (row.get("field", ""), json.dumps(row.get("text", ""))))
            fails.append("TEXT: " + row.get("error", "a sign's text does not fit its board"))
    return fails


def content_box(img, desc):
    """The picture inside the letterbox bars. A bar is black by design, so measuring the whole frame would read a
    0.128-per-side letterbox as a quarter of the frame gone dark and fail a perfectly lit picture."""
    bar = 0.128 if not desc else desc.get("letterbox", 0.128)
    if not bar:
        return img
    h = img.size[1]
    top = int(round(h * float(bar)))
    return img.crop((0, top, img.size[0], h - top))


def still_mean_luma(png, desc=None):
    """Mean luma of a still under both weightings.

    BT.601 (0.299/0.587/0.114) is what the engine's shaders and the rest of these tools use; BT.709
    (0.2126/0.7152/0.0722) is what a modern player, a colour-managed viewer and any second opinion will report.
    On a warm frame the two disagree by up to four points, which is enough to sit inside the band on one and
    below the floor on the other, so the band is checked against both and the lower one decides.
    """
    import numpy as np
    from PIL import Image
    img = content_box(Image.open(png).convert("RGB"), desc)
    a = np.asarray(img, dtype=float) / 255.0
    l601 = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
    l709 = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
    return float(l601.mean()), float(l709.mean())


def declares_dark(desc):
    """True only when the description itself says this beat is night or a dark interior."""
    if not desc:
        return False
    if desc.get("dark") is True:
        return True
    if str(desc.get("mood", "")).lower() in ("night", "dark"):
        return True
    g = desc.get("grade") or {}
    if isinstance(g, dict) and (g.get("night") is True or g.get("dark") is True):
        return True
    return False


def figure_boxes(desc, cam, w, h):
    """The figure cards, projected to screen pixels from the rig's own transform.

    A card is a billboard of worldH standing at the figure's `at`, facing the camera, drawn on a 1024x1536 canvas, so its
    world width is worldH * 1024/1536. Projecting its four corners through the shot's camera gives the box. Nothing here
    reads the picture, which is the point: the brightest pixels in a shot are not the figure when the figure is in shadow,
    and a box found that way makes the coverage number meaningless.
    """
    import numpy as np
    if not desc or not cam:
        return []
    to_px = project_cam(cam, w, h)
    if not to_px:
        return []
    pos = np.array(cam.get("pos", [0, 1.5, 3.5]), float)
    look = np.array(cam.get("look", [0, 1.2, 0]), float)
    fwd = look - pos
    n = np.linalg.norm(fwd)
    if n < 1e-6:
        return []
    fwd /= n
    right = np.cross(fwd, np.array([0.0, 1.0, 0.0]))
    rn = np.linalg.norm(right)
    if rn < 1e-6:
        return []
    right /= rn
    out = []
    for f in (desc.get("figures") or []):
        at = f.get("at") or [0, 0, 0]
        H = float(f.get("h") or 1.65)
        hw = 0.5 * H * CARD_ASPECT
        pts = []
        for dy in (0.0, H):
            for dx in (-hw, hw):
                q = to_px([at[0] + right[0] * dx, (at[1] or 0) + dy, at[2] + right[2] * dx])
                if q:
                    pts.append(q)
        if len(pts) < 4:
            continue
        xs = [q[0] for q in pts]
        ys = [q[1] for q in pts]
        out.append({"id": f.get("id", "?"), "box": [min(xs), min(ys), max(xs), max(ys)]})
    return out


def ground_stats(png, desc, cam, w, h):
    """Coverage of the ground and the figure/ground contrast, both measured outside the figure cards."""
    import numpy as np
    from PIL import Image
    # MEASURED ON THE FULL FRAME, because the figure boxes are in full-frame pixels. The letterbox bars are then cut
    # out of the ground by finding the picture band, not by cropping the image and leaving the boxes behind in the old
    # coordinate space - which is what a crop plus a projection does if you are not careful, and it silently measures a
    # box 92 px away from the figure.
    a = np.asarray(Image.open(png).convert("RGB"), dtype=float) / 255.0
    L = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
    rowmax = L.max(axis=1)
    band = np.where(rowmax > 0.02)[0]
    pic = np.zeros(L.shape, dtype=bool)
    if len(band):
        pic[band[0]:band[-1] + 1, :] = True
    else:
        pic[:, :] = True
    boxes = figure_boxes(desc, cam, w, h)
    mask = np.zeros(L.shape, dtype=bool)
    figvals = []
    torsos = []
    for b in boxes:
        x0, y0, x1, y1 = [int(round(v)) for v in b["box"]]
        x0, x1 = max(0, x0), min(L.shape[1], x1)
        y0, y1 = max(0, y0), min(L.shape[0], y1)
        if x1 - x0 < 2 or y1 - y0 < 2:
            continue
        mask[y0:y1, x0:x1] = True
        figvals.append(float(L[y0:y1, x0:x1].mean()))
        # THE TORSO: the middle 40% of the box width, 45-72% of its height. The coat between the arms, above the legs and
        # below the chin. A whole-box minimum would be the hair or the trousers, which are allowed to be dark - what is
        # not allowed is the plate a figure's body is drawn on going dark, because that is where the line has nothing to
        # read against.
        tw0 = x0 + int(round((x1 - x0) * 0.30)); tw1 = x0 + int(round((x1 - x0) * 0.70))
        th0 = y0 + int(round((y1 - y0) * 0.45)); th1 = y0 + int(round((y1 - y0) * 0.72))
        if tw1 - tw0 > 5 and th1 - th0 > 5:
            # THE LINE IS NOT A FILL, AND NEITHER IS ITS ANTIALIASING. Excluding only pixels at or below the ink value
            # leaves the one- and two-pixel ramp where the line meets the fill, which measured 8.0/255 on every figure
            # and would have failed every frame in the film. So the ink is dilated by two pixels and everything inside
            # that band is dropped before the minimum is taken.
            t = L[th0:th1, tw0:tw1]
            ink = t <= INK_MAX
            grown = ink.copy()
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    grown |= np.roll(np.roll(ink, dy, axis=0), dx, axis=1)
            rest = t[~grown]
            # THE PLATE, NOT THE REGION. A box is a billboard, and the drawn body inside it is narrower than the box, so
            # a plain minimum over the torso band measures the background between two figures - it read 8.3/255 on a
            # figure whose plate is at 111. What is being asserted is the plate's own darkest point, so the plate is
            # found first: the modal luma of the region, then the minimum within 8 units of it.
            if rest.size >= 200:
                hist, edges = np.histogram(rest * 255.0, bins=256, range=(0, 256))
                mode = float(np.argmax(hist))
                plate = rest[np.abs(rest * 255.0 - mode) <= 8]
                if plate.size >= 50:
                    torsos.append(float(plate.min()))
    ground = L[~mask & pic].ravel() if mask.any() else L[pic].ravel()
    return {"figures": len(boxes),
            "boxes_found": len(figvals),
            "coverage": float((ground >= GROUND_LIT).mean()),
            "ground_mean": float(ground.mean()),
            "ground_p50": float(np.median(ground)),
            "figure_mean": (float(np.mean(figvals)) if figvals else None),
            "torso_min": (float(min(torsos)) if torsos else None),
            "torsos": len(torsos),
            "contrast": (float(np.mean(figvals) / max(1e-4, ground.mean())) if figvals else None)}


def black_budget(png, desc):
    """The share of the picture below BLACK_CEIL luma, measured inside the letterbox bars."""
    import numpy as np
    from PIL import Image
    img = content_box(Image.open(png).convert("RGB"), desc)
    a = np.asarray(img, dtype=float) / 255.0
    L = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
    return float((L < BLACK_CEIL).mean())


def check_frame(png, desc, cam, w, h):
    """Rule 5 on one frame. Ground coverage gates; figure/ground contrast is printed and does not."""
    if not os.path.exists(png):
        return ["GROUND: cannot read %s, so coverage cannot be certified" % png]
    name = os.path.basename(png)
    # ---- THE INK FLOOR AS A SHARE, NOT AN EXTREME. The picture minimum is not a usable assertion: the ink line is
    # drawn after the grade at 1/255, so there is essentially always a pixel at 1/255 whatever else the frame does, and
    # the extreme is exactly where this bug never lives. The black budget measures how much of the picture is black,
    # and a global floor lifts all of it at once.
    # WHY THE PERCENTILE IS NOT THE ASSERTION: measured, the surface p1 (ink excluded) is 1.1/255 at lift 0 and 3.6 at
    # the 0.02 lift that shipped in the still path - while the reference's own surface p1 is 3.8. No p1 threshold
    # passes the reference and fails a 0.02 lift, because the reference is as dark as our lifted frame. So the
    # percentile is printed and never gated.
    # WHY THE BUDGET IS SCOPED: a shot that is legitimately bright across the whole picture - a daylight exterior -
    # has a low black share with no lift at all, and a flat floor would fail a good frame. So it gates where a dark
    # surface belongs (a room, or a set declared dark) and prints elsewhere. If this ever has to become one rule for
    # every shot, the right instrument is not a pixel measure at all: it is the grade's own lift value read from the
    # render state, which catches the parameter rather than the picture.
    fails = []
    try:
        bb = black_budget(png, desc or {})
    except Exception as e:
        fails.append("BLACK BUDGET: cannot measure %s (%s), so the black budget cannot be certified"
                     % (name, e))
        bb = None
    if bb is not None:
        scoped = bool((desc or {}).get("walls")) or bool((desc or {}).get("dark"))
        print("  black   %s  %.3f of the picture below %.2f luma%s"
              % (name, bb, BLACK_CEIL, "" if scoped else "   (printed, not gated: not an interior)"))
        if scoped and bb < BLACK_MIN_SHARE:
            fails.append("BLACK BUDGET: only %.3f of the picture is black (below %.2f luma); the floor is %.2f for an "
                         "interior or a night set. A floor or a lift in the grade raises every dark pixel at once, and "
                         "this is the number that sees it. Lower the grade's lift or its floor, or declare the set "
                         "outside the rule if it is genuinely a bright frame" % (bb, BLACK_CEIL, BLACK_MIN_SHARE))
    try:
        g = ground_stats(png, desc, cam, w, h)
    except Exception as e:
        return fails + ["GROUND: cannot measure %s (%s)" % (name, e)]
    if g["figures"] == 0:
        print("  ground  %s  no figure in this shot: coverage does not apply" % name)
        return fails
    if g["boxes_found"] == 0:
        return fails + ["GROUND: %s has figures in the description but not one of their boxes lands in the frame, so "
                        "coverage cannot be certified" % name]
    con = "%.2fx" % g["contrast"] if g["contrast"] is not None else "n/a"
    print("  ground  %s  coverage %.1f%% of the ground at or above %.2f luma (floor %.0f%%)   figure/ground %s "
          "(printed, not gated)" % (name, g["coverage"] * 100, GROUND_LIT, GROUND_MIN * 100, con))
    # ---- FIGURE FILL: a figure's plate must never go dark. Dark shapes are the set; light shapes are the people.
    # This is a gate and not a clamp on purpose: the engine can enforce the band, but it cannot decide what a character
    # wears. A fill that is genuinely dark at source - a brown coat at 81 - cannot be fixed by nudging a palette entry,
    # so it has to fail here, loudly, and the colour gets decided once on the side that chose it.
    if g.get("torso_min") is None:
        fails.append("FIGURE FILL: %s has %d figure(s) in the description but no torso could be measured inside %d of "
                     "their boxes, so the fill cannot be certified" % (name, g["figures"], g.get("torsos", 0)))
    else:
        print("  fill    %s  torso minimum %.1f/255 (floor %.0f/255)" % (name, g["torso_min"] * 255, TORSO_FILL_MIN * 255))
        if g["torso_min"] < TORSO_FILL_MIN:
            fails.append("FIGURE FILL: the darkest torso pixel is %.0f/255 and the floor is %.0f/255. The reference never "
                         "lets a figure's plate below that on any side, and a plate that dark gives the ink line almost "
                         "nothing to read against. Raise the figure's body colour, or give the design a lighter tone"
                         % (g["torso_min"] * 255, TORSO_FILL_MIN * 255))
    if g["coverage"] < GROUND_MIN:
        fails.append("GROUND: only %.1f%% of the ground carries light (at or above %.2f luma); the floor is %.0f%%. "
                     "A lit figure standing on an unlit ground is the fault this catches: light the room, do not light "
                     "the figure brighter than the room it stands in"
                     % (g["coverage"] * 100, GROUND_LIT, GROUND_MIN * 100))
    return fails


def check_still(png, desc_path):
    """Rule 5 on a still passed on the command line: the description supplies the camera and the figures."""
    if not os.path.exists(png):
        return ["GROUND: cannot read %s, so coverage cannot be certified" % png]
    desc = None
    if desc_path:
        try:
            desc = json.load(open(desc_path))
        except Exception as e:
            return ["GROUND: cannot read description %s (%s), so coverage cannot be certified" % (desc_path, e)]
    if not desc:
        return ["GROUND: no description was given, so the figure boxes and the camera are unknown and coverage cannot "
                "be certified"]
    w = int(desc.get("size", [1920, 1080])[0]) if isinstance(desc.get("size"), (list, tuple)) else 1920
    h = int(desc.get("size", [1920, 1080])[1]) if isinstance(desc.get("size"), (list, tuple)) else 1080
    return check_frame(png, desc, desc.get("camera"), w, h)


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
    ap.add_argument("--project", default=None)
    ap.add_argument("--still", default=None, help="a rendered frame to check against the luma band (rule 5)")
    ap.add_argument("--desc", default=None, help="the scene description that produced --still")
    ap.add_argument("--video", default=None)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    if a.still and not a.project:
        # a still on its own: rules 5 and 6 are what can be checked without a cut
        print("framegate: rules 5 and 6 on %s" % os.path.basename(a.still))
        fails = check_still(a.still, a.desc)
        if a.desc:
            try:
                fails += check_text(sign_entries(json.load(open(a.desc))))
            except Exception as e:
                fails.append("TEXT: could not read the description (%s), so no board can be certified" % e)
        for f in fails:
            print("FAIL " + f)
        if a.json:
            print(json.dumps({"still": a.still, "desc": a.desc, "failures": fails,
                              "verdict": "FAIL" if fails else "PASS"}))
        print("PASS luma band and text fit" if not fails else "FAIL")
        sys.exit(1 if fails else 0)
    if not a.project:
        print("framegate: give --project, or --still for a single frame")
        sys.exit(2)
    proj = os.path.abspath(a.project)
    P = json.load(open(os.path.join(proj, "project.json")))
    shots = json.load(open(os.path.join(proj, "shots.json")))["shots"]
    W, H = P.get("size") or [1920, 1080]
    fps = P.get("fps", 30)
    sets = P.get("sets") or {}
    errors, notes = [], []
    for name, st in sets.items():
        if isinstance(st, dict) and st.get("desc"):
            errors += check_text(sign_entries(st["desc"], prefix="%s: " % name))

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

    # ---- 5b. THE LIFT, ON EVERY SHOT, WITH NO VERDICT ATTACHED
    # Rule 5 has only ever run on a single still handed to it on the command line, so the film has never had this number
    # per shot and there has been no way to ask "is it two shots or all of them". It prints here for every shot that has
    # a frame on disk: the mean as delivered, the lift the grade applied, and the same mean with that lift taken back out
    # ((mean - lift) / (1 - lift)). Nothing here can fail. It exists to make the list visible in one pass.
    frdir = os.path.join(proj, "out", "frames")
    have = {}
    if os.path.isdir(frdir):
        for fn in sorted(os.listdir(frdir)):
            mm = re.match(r"f(\d+)\.(png|jpg)$", fn)
            if mm:
                have[int(mm.group(1))] = os.path.join(frdir, fn)
    print("  lift: the grade's constant, per shot (no verdict changed)")
    lift_rows = []
    for s in shots:
        sid = s.get("id", "?")
        if not have:
            print("    %-8s no frames on disk, nothing to measure" % sid)
            continue
        f0 = int(round(float(s.get("start", 0.0)) * fps))
        pick = min(have, key=lambda k: abs(k - f0))
        st = sets.get(s.get("set")) or {}
        descp = st.get("desc") if isinstance(st, dict) else None
        try:
            m601, m709 = still_mean_luma(have[pick], descp)
        except Exception as e:
            print("    %-8s cannot read %s (%s)" % (sid, os.path.basename(have[pick]), e))
            continue
        dark = declares_dark(descp) or bool(s.get("dark"))
        g = (descp or {}).get("grade") or {}
        lift = 0.0 if dark else float(g.get("lift", LIFT_DEFAULT))
        den = max(1e-6, 1.0 - lift)
        n601, n709 = (m601 - lift) / den, (m709 - lift) / den
        lift_rows.append({"shot": sid, "frame": pick, "mean": round(m709, 4), "lift": round(lift, 3),
                          "mean_without_lift": round(n709, 4)})
        print("    %-8s f%05d  mean %.4f  lift %.3f  mean without it %.4f%s"
              % (sid, pick, m709, lift, n709, "  (declared dark)" if dark else ""))
        # and rule 5 on the same frame, so one pass gives coverage beside the lift
        st_desc = sets.get(s.get("set")) or {}
        st_desc = st_desc.get("desc") if isinstance(st_desc, dict) else None
        cam = (s.get("cam") or (st_desc or {}).get("camera"))
        try:
            errors += check_frame(have[pick], st_desc, cam, W, H)
        except Exception as e:
            errors.append("GROUND: cannot measure %s (%s)" % (os.path.basename(have[pick]), e))

    # ---- 2. coverage: a sentence that names people or a workplace has to show them
    # the gate has to say out loud what it looked at: a coverage check that silently skips every shot prints
    # the same PASS as one that read all of them, and a contents table that failed to load looks identical
    if not SET_PLACES or not WORKPLACES:
        errors.append("coverage: the set contents table did not load, so coverage could not be checked")
    cov_shots = cov_places = cov_people = 0
    for s in shots:
        # a card counts too: a typed caption that names people and sits on black is the worst case of both
        # faults at once, and it must not be skipped just because it carries no set
        # a typing card carries its words in segs (each a typed line), a picture shot in its subtitle
        segs = " ".join(str(seg[0]) for seg in (s.get("segs") or []) if seg)
        text = (s.get("subtitle") or s.get("text") or segs or "").lower()
        if not text:
            continue
        if s.get("type") == "card" and not s.get("set"):
            # a card with no room behind it is the worst case of both faults: a caption over black
            named = [w for w in PEOPLE if re.search(r"\b" + w + r"\b", text)]
            if named:
                errors.append(f"{s['id']}: the caption says {named[0]!r} over a card with no shot behind it")
            continue
        # a card that carries a room is a picture with words on it, and it is checked like one
        cast = ((sets.get(s.get("set")) or {}).get("cast")) or {}
        figures = [c for c in cast if not str(c).startswith("obj_")]
        named_people = [w for w in PEOPLE if re.search(r"\b" + w + r"\b", text)]
        cov_shots += 1
        cov_people += 1 if named_people else 0
        if named_people and not figures:
            errors.append(f"{s['id']}: the beat says {named_people[0]!r} and the shot has no person in it "
                          f"(set {s.get('set')!r})")
        # the room has to contain the workplace the sentence names: benches and dials for a factory floor, a
        # desk for an office. A person standing in an unrelated room is not coverage of the thing named.
        named_place = workplace_in(text)
        if named_place:
            kind, word = named_place
            cov_places += 1
            setname = s.get("set") or ""
            if kind not in SET_PLACES.get(setname, set()):
                errors.append(f"{s['id']}: the beat says {word!r} and the shot is {setname!r}, which has no "
                              f"{kind} in it" + ("" if figures else " and nobody standing in it"))

    notes.append(f"coverage: {cov_shots} shot(s) read against their own beat sentence, {cov_places} naming a "
                 f"workplace and {cov_people} naming people, from config/set_contents.json "
                 f"({len(WORKPLACES)} workplaces, {len(SET_PLACES)} sets)")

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
