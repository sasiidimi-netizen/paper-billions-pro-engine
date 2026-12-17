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
"""
from __future__ import annotations
import argparse, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FF = os.environ.get("FFMPEG", "ffmpeg")
if not os.path.exists(FF):
    FF = "ffmpeg"

PEOPLE = ("engineer", "engineers", "boss", "bosses", "executive", "executives", "manager", "managers",
          "chemist", "chemists", "technician", "technicians", "clerk", "clerks", "trader", "traders",
          "worker", "workers", "woman", "women", "girl", "girls", "employee", "employees", "people", "men",
          "man", "staff", "crew", "painter", "painters", "clerk", "clerks", "family", "families", "crowd")
# what each set actually contains, from one table the router reads too: a beat that names a workplace may only
# be shown in a room that has that workplace in it. Naming a factory over a skyline is not a caption problem, it
# is a missing set, and this is the check that says so instead of passing a room that is merely not it.
_CONTENTS = {}
try:
    _cp = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config", "set_contents.json")
    _CONTENTS = json.load(open(_cp))
except Exception:
    _CONTENTS = {}
WORKPLACES = _CONTENTS.get("workplaces") or {}
SET_PLACES = {k: set((v or {}).get("places") or []) for k, v in (_CONTENTS.get("sets") or {}).items()}


def workplaces_in(text):
    """Every workplace the beat names, as (kind, the word that named it). A sentence can name two - "cameras
    went digital and then into phones" names a bench and a phone - and checking only the first one lets the
    second go missing from the picture."""
    out = []
    for kind, words in WORKPLACES.items():
        for w in words:
            if re.search(r"\b" + re.escape(w) + r"\b", text):
                out.append((kind, w))
                break
    return out


def workplace_in(text):
    """(kind, the word that named it) for the first workplace the beat names, or None."""
    found = workplaces_in(text)
    return found[0] if found else None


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
        named_places = workplaces_in(text)
        if named_places:
            cov_places += 1
            setname = s.get("set") or ""
            for kind, word in named_places:
                if kind not in SET_PLACES.get(setname, set()):
                    errors.append(f"{s['id']}: the beat says {word!r} and the shot is {setname!r}, which has no "
                                  f"{kind} in it" + ("" if figures else " and nobody standing in it"))

    recognised = cov_places + cov_people
    pct = round(100.0 * recognised / cov_shots) if cov_shots else 0
    notes.append(f"coverage: {cov_shots} shot(s) read against their own beat sentence, {cov_places} naming a "
                 f"workplace and {cov_people} naming people, from config/set_contents.json "
                 f"({len(WORKPLACES)} workplaces, {len(SET_PLACES)} sets)")
    notes.append(f"coverage vocabulary: {recognised} of {cov_shots} shot(s) carried a workplace or person word "
                 f"the table knows ({pct}%)")
    # A gate that recognises nothing passes every shot by looking at none of them, and that is how a film about
    # Kodak's engineer, bosses, film, phones and bankruptcy went through with every set wrong. Blind is a
    # failure, not a pass.
    if cov_shots >= 8 and recognised == 0:
        errors.append(f"coverage: none of {cov_shots} shots carried a workplace or person word the table knows, "
                      f"so the coverage check read nothing; add the words this script uses to "
                      f"config/set_contents.json")
    elif cov_shots >= 8 and pct < 34:
        errors.append(f"coverage: only {recognised} of {cov_shots} shots ({pct}%) carried a word the table knows, "
                      f"so most of this film went unchecked")

    # ---- 3b. the framing guard: a fit that walked the lens far from the room's own camera is a named failure
    ff = os.path.join(proj, "out", "framing_failures.json")
    if os.path.exists(ff):
        try:
            for line in (json.load(open(ff)).get("failures") or []):
                errors.append("framing: " + line)
        except Exception:
            errors.append("framing: out/framing_failures.json exists but could not be read")

    # ---- 3c. the camera the picture is actually rendered with. The briefs fit measures project.json's cast; a
    # set is free to place a figure where it likes, so a fit solved for an actor who is not standing there signs
    # off a frame with the head cut off. out/render_measure.json is what the page built: real figure positions,
    # the post-refit camera, and any refit that walked past its ceiling.
    rm = os.path.join(proj, "out", "render_measure.json")
    if os.path.exists(rm):
        try:
            M = json.load(open(rm))
        except Exception:
            M = None
            errors.append("refit: out/render_measure.json exists but could not be read")
        if M:
            sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pipeline"))
            import cast_builder
            W, H = 1920, 1080
            # The refit's own numbers are recorded but not a gate failure on their own. Its measurement runs at
            # build time and has been measured disagreeing with the frame: it reads a figure at 87% of frame height
            # in a shot that renders at 33%. The authoritative judgement of a frame is figcheck, which measures the
            # frame the film draws. A refit that actually hurt the picture still fails there.
            for line in (M.get("refitFail") or []):
                notes.append(f"refit (build-time measurement, judged by figcheck not by this line): {line}")
            byid = {s["id"]: s for s in shots}
            # the WORST frame in each shot, not the first: a shot clean at frame 0 with a head through the wall at
            # frame 400 has to fail. Every rendered frame carries its own camera and figure positions.
            worst = {}
            for fid, e in sorted((M.get("figsAt") or {}).items(), key=lambda kv: int(kv[0])):
                sid = e.get("shot")
                for f in (e.get("figs") or []):
                    hb = cast_builder.head_box(e.get("cam") or {}, f.get("pos") or [0, 0, 0], f.get("worldH") or 1.7, W=W, H=H)
                    if not hb:
                        continue
                    m = min(hb[0], W - hb[2], hb[1], H - hb[3]) / W
                    if sid not in worst or m < worst[sid][0]:
                        worst[sid] = (m, int(fid), f.get("cid"), hb)
            for sid, (m, fid, cid, hb) in sorted(worst.items()):
                if m < 0:
                    errors.append(f"framing: {sid}: {cid}'s head is cut by the frame at frame {fid} "
                                  f"(head box {int(hb[0])},{int(hb[1])}-{int(hb[2])},{int(hb[3])}), the worst frame in the shot")
            for line in (M.get("rules") or {}).values():
                errors.append("placement: " + line)
            if worst:
                notes.append("framing: worst-frame head margin per shot read from "
                             + ", ".join(f"{k} {v[0] * 100:.0f}%" for k, v in sorted(worst.items())))
            for sid, cam in (M.get("cam") or {}).items():
                figs = (M.get("figs") or {}).get(sid) or []
                if not figs:
                    continue
                for f in figs:
                    hb = cast_builder.head_box(cam, f.get("pos") or [0, 0, 0], f.get("worldH") or 1.7, W=W, H=H)
                    if not hb:
                        errors.append(f"refit: {sid}: {f.get('cid')} does not project at the rendered camera")
                        continue
                    hl, ht, hr, hbot = hb
                    if hl < 0 or hr > W or ht < 0 or hbot > H:
                        errors.append(f"refit: {sid}: {f.get('cid')}'s head is cut by the frame at the camera "
                                      f"the film renders with (head box {int(hl)},{int(ht)}-{int(hr)},{int(hbot)})")
            notes.append(f"refit: {len(M.get('cam') or {})} shot camera(s) read from the page, "
                         f"{len(M.get('refitFail') or [])} refit(s) past the ceiling")
    else:
        notes.append("refit: no out/render_measure.json; the framing numbers are the briefs' own, not the page's")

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
