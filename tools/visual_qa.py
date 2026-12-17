#!/usr/bin/env python3
"""visual_qa.py - the gate a film has to pass before it is sent to anyone.

    python tools/visual_qa.py projects/starlink --video projects/starlink/out/film.mp4

It checks the film at two levels, because the defects that got through before lived in the data the
renderer was handed, not in the encoder:

  data level (out/timeline/shots.json + shots.json + out/timeline.json)
    1. banned text   - no canned caption from an earlier film ("ONE ORDER", "THE CURVE", "Knight") and no
                       sentence sliced into a label (a caption of more than 3 words is a sentence).
    2. real numbers  - every counter, chart and gauge carries a number that the beat actually says. The
                       placeholder values the engine used to roll (0 -> 100, 0 -> 1000000, 0.1 -> 0.86) and
                       the canned chart series fail here.
    3. fitted text   - a lower third or caption box is wide enough for the text it holds, and no text runs
                       past the safe area of the frame.
    4. no blank cards - a polaroid must carry a real image, a receipt must carry real lines.
    5. topic match   - a film whose topic has its own visual family must spend most of its shots in that
                       family (a space film may not live in the boardroom).

  frame level (the encoded mp4, one frame per second)
    6. frames exist, none is blank, and no bright text touches the edge of the frame (clipped text).

Exit code 0 = pass, 1 = fail. Every failure is printed with the shot id and the reason, so it is a build
gate and not a suggestion.
"""
from __future__ import annotations
import argparse
import json
import os
import subprocess
import sys

# canned captions from the label pools: never allowed in any film
BANNED_TEXT = [
    "ONE ORDER", "ONE BAD DAY", "TOTAL: ALL OF IT", "THE PRICE", "THE PEAK", "THE FALL", "THE CURVE",
    "THE BET", "THE BILL", "THE SALE", "THE NUMBER", "WEIGH IT", "WORTH IT", "ON THE SCALES",
    "IT BREAKS", "PUMP IT", "MORE AIR",
]
# names from the two reference films: a leak only if this film's own script never says them
FOREIGN_NAMES = ["KNIGHT", "BARINGS", "LEESON", "LONDON, A BANK"]
# values the old compiler rolled when a beat carried no number
PLACEHOLDER = {
    ("counter", 100), ("counter", 1000000), ("gauge", 0.86), ("gauge", 0.82), ("gauge", 0.9),
}
CANNED_SERIES = [[8, 14, 11, 22, 30, 26, 44, 60, 52, 78, 96], [10, 18, 26, 22, 40, 62, 90, 78, 120],
                 [8, 12, 10, 18, 26, 24, 38, 52, 49, 71, 96]]
def _families():
    """The brief compiler owns the family table; the gate reads it so the two can never drift apart."""
    try:
        import importlib.util as _u
        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        spec = _u.spec_from_file_location("_briefs", os.path.join(here, "pipeline", "4_shot_briefs.py"))
        mod = _u.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return [(tuple(k), tuple(v)) for k, v in mod.TOPIC_FAMILIES]
    except Exception as e:                                   # never silently pass: say why
        print(f"visual QA: could not load the family table from pipeline/4_shot_briefs.py ({e})")
        return [((("satellite", "starlink", "space", "rocket", "orbit", "spacex", "mars", "moon", "nasa",
                   "asteroid", "telescope", "launch", "cosmos", "planet")),
                 ("orbit", "satellite", "rocket", "earth"))]


TOPIC_FAMILIES = _families()
SAFE_MARGIN = 40          # px of frame the text must stay inside
MAX_TAG_WORDS = 3


def load(path):
    with open(path) as f:
        return json.load(f)


def topic_family(topic):
    low = (topic or "").lower()
    for keys, sets_ in TOPIC_FAMILIES:
        if any(k in low for k in keys):
            return sets_
    return None


def text_width(text, size, font_path=None):
    """Approximate the drawn width of a caption. The engine draws in its own hand font; this measures with a
    proportional font of the same size, which is close enough to catch a box that is too small."""
    try:
        from PIL import ImageFont
    except Exception:
        return len(text) * size * 0.62
    f = None
    for cand in (font_path, "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                 "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        if cand and os.path.exists(cand):
            try:
                f = ImageFont.truetype(cand, int(size))
                break
            except Exception:
                continue
    if f is None:
        return len(text) * size * 0.62
    box = f.getbbox(text)
    return box[2] - box[0]


def check_data(project, errors, notes):
    """Read the briefs the renderer was handed (project/shots.json) and the resolved timeline
    (out/timeline/shots.json). The props live in the briefs; the frame ranges live in the timeline."""
    briefs_path = os.path.join(project, "shots.json")
    if not os.path.exists(briefs_path):
        errors.append(f"no briefs at {briefs_path}: run the briefs stage first")
        return []
    briefs = {b["id"]: b for b in load(briefs_path)["shots"]}
    resolved = load(os.path.join(project, "out", "timeline", "shots.json"))["shots"]
    src = load(os.path.join(project, "out", "timeline.json"))
    topic = (src.get("meta") or {}).get("topic", "")
    fam = topic_family(topic)
    notes.append(f"topic: {topic!r} -> family {fam or 'none'}")

    own_script = ""
    try:
        own_script = json.dumps(load(os.path.join(project, "out", "script.json"))).upper()
    except Exception:
        pass
    W = 1920
    pics = [s for s in resolved if s.get("type", "pic") == "pic"]
    fam_shots = 0
    for s in resolved:
        sid = s.get("id")
        brief = briefs.get(sid, {})
        props = brief.get("props2d") or []
        setname = brief.get("set") or s.get("set")
        if s.get("type", "pic") == "pic" and fam and setname in fam:
            fam_shots += 1
        for p in props:
            kind = p.get("kind")
            label = str(p.get("text") or p.get("name") or "")
            up = label.upper()
            for bad in BANNED_TEXT:
                if bad in up:
                    errors.append(f"{sid} {kind}: canned caption {bad!r} (text {label!r})")
            for bad in FOREIGN_NAMES:
                if bad in up and bad not in own_script:
                    errors.append(f"{sid} {kind}: a name from another film leaked in ({bad!r})")
            if kind in ("tagcaption", "lowerthird") and len(label.split()) > MAX_TAG_WORDS:
                errors.append(f"{sid} {kind}: caption is a sentence, not a tag ({label!r})")
            if kind in ("counter", "chart", "gauge"):
                if kind == "chart":
                    series = p.get("series") or []
                    if not series:
                        errors.append(f"{sid} chart: no series")
                    elif series in CANNED_SERIES:
                        errors.append(f"{sid} chart: canned placeholder series {series}")
                else:
                    to = p.get("to")
                    if to is None:
                        errors.append(f"{sid} {kind}: no target value")
                    elif (kind, to) in PLACEHOLDER:
                        errors.append(f"{sid} {kind}: placeholder value {to}")
                    elif kind == "counter" and to in (0, 1):
                        errors.append(f"{sid} counter: value {to} is not a number the film says")
                    # the number has to arrive early and hold: a counter still rolling late in its screen time
                    # shows a wrong number, and a viewer reads the number, not the intent
                    if kind == "counter" and (p.get("anim") or 0.2) > 0.2:
                        errors.append(f"{sid} counter: rolls for {p.get('anim')} of its screen time; "
                                      f"a number has to land in the first fifth and hold")
            if kind == "lowerthird":
                name, sub = str(p.get("name") or ""), str(p.get("sub") or "")
                box = p.get("w")
                if box:
                    need = max(text_width(name, p.get("size", 44)), text_width(sub, p.get("size", 44) * 0.55)) + 52
                    if need > box + 1:
                        errors.append(f"{sid} lowerthird: text needs {need:.0f}px, box is {box}px ({name!r})")
                for t, size in ((name, p.get("size", 44)), (sub, p.get("size", 44) * 0.55)):
                    if p.get("x", 0) + text_width(t, size) + SAFE_MARGIN > W:
                        errors.append(f"{sid} lowerthird: text runs past the right safe area ({t!r})")
            if kind == "tagcaption":
                box = p.get("w") or 1240
                need = text_width(label, p.get("size", 64)) + 56
                if need > box:
                    errors.append(f"{sid} tagcaption: text needs {need:.0f}px, box is {box}px ({label!r})")
            if kind == "polaroid" and not p.get("img"):
                errors.append(f"{sid} polaroid: no image content")
            if kind == "receipt" and not (p.get("lines") or []):
                errors.append(f"{sid} receipt: no real lines")

    if fam:
        share = fam_shots / max(1, len(pics))
        notes.append(f"topic family shots: {fam_shots}/{len(pics)} = {share * 100:.0f}%")
        if share < 0.6:
            errors.append(f"topic mismatch: {share * 100:.0f}% of picture shots are in the topic's own family "
                          f"{fam} (needs 60%)")
    return resolved


def check_frames(video, outdir, errors, notes, cards=()):
    from PIL import Image
    import numpy as np
    os.makedirs(outdir, exist_ok=True)
    for f in os.listdir(outdir):
        if f.endswith(".png"):
            os.remove(os.path.join(outdir, f))
    ff = os.environ.get("FFMPEG", "ffmpeg")
    subprocess.run([ff, "-y", "-loglevel", "error", "-i", video, "-vf", "fps=1", os.path.join(outdir, "f%03d.png")],
                   check=True)
    frames = sorted(f for f in os.listdir(outdir) if f.endswith(".png"))
    if not frames:
        errors.append("no frames extracted from the film")
        return 0
    notes.append(f"frames at 1 fps: {len(frames)}")
    for f in frames:
        im = Image.open(os.path.join(outdir, f)).convert("L")
        a = np.asarray(im, dtype=np.float32)
        sec = int(f[1:4]) - 1
        in_card = any(c["in"] - 1.2 <= sec < c["out"] + 1.2 for c in cards)
        if a.mean() < 6 and not in_card:
            errors.append(f"{f}: frame is blank (mean luminance {a.mean():.1f})")
        # bright text touching the edge = clipped text
        bright = a > 225
        m = 6
        edge = np.concatenate([bright[:m, :].ravel(), bright[-m:, :].ravel(),
                               bright[:, :m].ravel(), bright[:, -m:].ravel()])
        if edge.mean() > 0.002:
            errors.append(f"{f}: bright pixels on the frame edge ({edge.mean() * 100:.1f}% of the border)")
    return len(frames)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("project")
    ap.add_argument("--video", default=None, help="the encoded mp4; without it only the data checks run")
    ap.add_argument("--frames-dir", default=None, help="where to write the 1 fps frames")
    a = ap.parse_args(argv)
    errors, notes = [], []
    shots = check_data(a.project, errors, notes)
    # propcheck is the assertion a frame cannot argue with: a year prop holds one value on every frame, and a
    # typing card is finished before its shot ends. It reads the engine's own counterValue, so it cannot drift.
    try:
        r = subprocess.run(["node", "tools/propcheck.mjs", a.project], capture_output=True, text=True, timeout=120)
        for line in r.stdout.strip().splitlines():
            if line.startswith("FAIL"):
                errors.append("propcheck: " + line[5:].strip())
        notes.append("propcheck: " + (r.stdout.strip().splitlines() or ["no output"])[-1])
        if r.returncode != 0 and not any("propcheck:" in e for e in errors):
            errors.append("propcheck exited %d: %s" % (r.returncode, (r.stderr or r.stdout).strip()[:200]))
    except Exception as e:                                    # no node, no gate: say so rather than pass silently
        errors.append("propcheck did not run: %s" % e)
    cards = [{"in": s.get("start", 0), "out": s.get("end", 0)} for s in shots if s.get("type") == "card"]
    if a.video:
        if not os.path.exists(a.video):
            errors.append(f"video not found: {a.video}")
        else:
            check_frames(a.video, a.frames_dir or os.path.join(a.project, "out", "qa"), errors, notes, cards)
    print("visual QA")
    for n in notes:
        print(f"  . {n}")
    if errors:
        print(f"FAIL: {len(errors)} problem(s)")
        for e in errors[:80]:
            print(f"  !! {e}")
        if len(errors) > 80:
            print(f"  ... and {len(errors) - 80} more")
        return 1
    print("PASS: no canned labels, no placeholder numbers, no clipped text, no blank cards, topic matches")
    return 0


if __name__ == "__main__":
    sys.exit(main())
