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

  5. LUMA BAND.  A still's mean luma must sit inside 0.28-0.45. A beat that is genuinely night, or a genuinely
     dark interior, may go below the floor only when its description says so: "dark": true, "mood": "night", or
     grade.night. Nothing else exempts it. A still that cannot be read fails.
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


LUMA_FLOOR = 0.28
LUMA_CEIL = 0.45
LUMA_DARK_FLOOR = 0.06      # a shot that declares night may go under the band, not to nothing
LIFT_DEFAULT = 0.13         # the grade's lift default, reported (never applied) by rule 5: see the lift line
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


def check_still(png, desc_path):
    """Rule 5. Returns a list of failures; empty means the still is inside the band."""
    fails = []
    if not os.path.exists(png):
        return ["LUMA: cannot read %s, so the band cannot be certified" % png]
    desc = None
    if desc_path:
        try:
            desc = json.load(open(desc_path))
        except Exception as e:
            return ["LUMA: cannot read description %s (%s), so the band cannot be certified" % (desc_path, e)]
    m601, m709 = still_mean_luma(png, desc)
    dark = declares_dark(desc)
    lo = min(m601, m709)
    hi = max(m601, m709)
    ok = (lo >= LUMA_FLOOR or (dark and lo >= LUMA_DARK_FLOOR)) and hi <= LUMA_CEIL
    print("  luma  %s  bt601 mean %.4f  bt709 mean %.4f  band %.2f-%.2f%s  (measured inside the letterbox)"
          % (os.path.basename(png), m601, m709, LUMA_FLOOR, LUMA_CEIL, "  (declared dark)" if dark else ""))
    # WHAT THE LIFT IS DOING TO THIS SHOT. The grade adds a constant to every pixel: out = lift + in * (1 - lift), with a
    # default lift of 0.13 for any shot that has not declared night. That term alone decides whether a frame sits inside
    # the band, so this prints the same mean with the lift taken back out: in = (out - lift) / (1 - lift). It changes no
    # verdict. It is here so the list of shots that are compensating for the lift - and by how much - is one pass away
    # instead of an argument. A shot whose unlifted mean is below the floor is a shot that only passes because of the
    # lift; a shot far above the floor is one the lift is not holding up.
    _g = desc.get("grade") if isinstance(desc, dict) else None
    _lift = 0.0 if dark else float((_g or {}).get("lift", LIFT_DEFAULT))
    _den = max(1e-6, 1.0 - _lift)
    _n601, _n709 = (m601 - _lift) / _den, (m709 - _lift) / _den
    _flag = "  <-- only inside the band because of the lift" if (not dark and min(_n601, _n709) < LUMA_FLOOR) else ""
    print("  lift  %.3f  mean without it: bt601 %.4f  bt709 %.4f  (band %.2f-%.2f, floor missed by %.4f)%s"
          % (_lift, _n601, _n709, LUMA_FLOOR, LUMA_CEIL, max(0.0, LUMA_FLOOR - min(_n601, _n709)), _flag))
    if not ok:
        if dark and lo < LUMA_DARK_FLOOR:
            why = "declared dark but %.4f is under the dark floor %.2f - a frame with no light in it is not a night frame" % (lo, LUMA_DARK_FLOOR)
        elif lo < LUMA_FLOOR and not dark:
            why = "below the floor (bt709 %.4f)" % m709 if m709 < LUMA_FLOOR else "below the floor"
        else:
            why = "above the ceiling (bt709 %.4f)" % m709
        fails.append("LUMA: %s is %s; the band is %.2f-%.2f unless the description declares night or a dark "
                     "interior" % (os.path.basename(png), why, LUMA_FLOOR, LUMA_CEIL))
    return fails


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
        print("    %-8s f%05d  mean %.4f  lift %.3f  mean without it %.4f  (band floor %.2f%s)"
              % (sid, pick, m709, lift, n709, LUMA_FLOOR, ", declared dark" if dark else ""))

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
