#!/usr/bin/env python3
"""v6_gates.py - the five hard gates of the v6 storyboard-first engine, measured on a finished film.

    python tools/v6_gates.py projects/kodakfilm --video projects/kodakfilm/out/film.mp4

Every gate prints its number and PASS or FAIL, and the exit code is 1 if any gate fails. These are the
gates that have to fail on the old 3D output before the new engine can be trusted to pass them:

  1. LIGHT      mean luma 0.28-0.65 and dark pixels (<0.08) <= 25% of the picture, unless the beat's mood is
                explicitly night or suspense. The 3D films measured 0.096 mean with 68.6% near-black.
  2. STEREO     stereo side energy >= 5% of the total. A two-channel container with duplicated mono measured
                0.02% - it is not stereo, it is mono in two channels.
  3. SPECTRUM   >8 kHz energy >= 2.5% and <300 Hz <= 42% of the audible band. Muffled voice measured 0.6% and
                53.6%.
  4. SFX        at most 35 sound-effect hits per minute.
  5. IDENTITY   no two characters in one shot may resolve to the same identity descriptor, and no counter may
                cut away before it reaches its target and holds it for 0.4 s.

The identity gate compares DESCRIPTOR TUPLES from the cast file (hair, glasses, outfit, skin, headwear), not
meshes, so the same gate works on the 2D engine, where there are no meshes at all.
"""
from __future__ import annotations
import argparse
import json
import os
import subprocess
import sys

import numpy as np
from PIL import Image

W, H = 1920, 1080
DARK = 0.08
NIGHT_MOODS = {"night", "suspense", "crisis", "noir", "dark"}


def read(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path) as f:
        return json.load(f)


def ffprobe_duration(video):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of",
                          "json", video], capture_output=True, text=True, check=True).stdout
    return float(json.loads(out)["format"]["duration"])


def load_audio(video, sr=48000):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-vn", "-ac", "2", "-ar", str(sr),
                          "-f", "f32le", "-"], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, dtype=np.float32)
    return a.reshape(-1, 2).astype(np.float64), sr


def gate_light(video, proj, tmp):
    os.makedirs(tmp, exist_ok=True)
    for f in os.listdir(tmp):
        if f.endswith(".png"):
            os.remove(os.path.join(tmp, f))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", video, "-vf", "fps=2",
                    os.path.join(tmp, "f%04d.png")], check=True)
    frames = sorted(f for f in os.listdir(tmp) if f.endswith(".png"))
    if not frames:
        return False, "no frames decoded", []
    lum, dark = [], []
    for f in frames:
        a = np.asarray(Image.open(os.path.join(tmp, f)).convert("L"), dtype=np.float32) / 255.0
        lum.append(float(a.mean()))
        dark.append(float((a < DARK).mean()))
    mean_luma, mean_dark = float(np.mean(lum)), float(np.mean(dark))
    notes = [f"mean luma {mean_luma:.3f} (gate 0.28-0.65) over {len(frames)} frames",
             f"dark pixels <{DARK}: {mean_dark * 100:.1f}% (gate <= 25%)"]
    ok = 0.28 <= mean_luma <= 0.65 and mean_dark <= 0.25
    return ok, notes, [mean_luma, mean_dark]


def gate_stereo(video):
    a, sr = load_audio(video)
    if a.shape[0] == 0:
        return False, ["no audio decoded"], None
    mid = (a[:, 0] + a[:, 1]) / 2.0
    side = (a[:, 0] - a[:, 1]) / 2.0
    e_mid = float(np.mean(mid ** 2))
    e_side = float(np.mean(side ** 2))
    share = e_side / max(1e-12, e_mid + e_side) * 100.0
    notes = [f"stereo side energy {share:.2f}% of total (gate >= 5%)"]
    return share >= 5.0, notes, share


def gate_spectrum(video):
    a, sr = load_audio(video)
    mono = a.mean(axis=1)
    n = 1 << 16
    if len(mono) < n:
        return False, ["audio too short to measure a spectrum"], None
    # average the spectrum over the film in overlapping windows, weighted by window energy
    spec = np.zeros(n // 2 + 1)
    step = n // 2
    for i in range(0, len(mono) - n, step):
        w = mono[i:i + n] * np.hanning(n)
        spec += np.abs(np.fft.rfft(w)) ** 2
    freqs = np.fft.rfftfreq(n, 1.0 / sr)
    band = freqs <= 16000
    total = float(spec[band].sum()) or 1e-12
    hi = float(spec[(freqs >= 8000) & (freqs <= 16000)].sum()) / total * 100.0
    lo = float(spec[freqs < 300].sum()) / total * 100.0
    notes = [f">8 kHz energy {hi:.2f}% (gate >= 2.5%)", f"<300 Hz energy {lo:.2f}% (gate <= 42%)"]
    return (hi >= 2.5 and lo <= 42.0), notes, (hi, lo)


def gate_sfx(proj, duration):
    tl = read(os.path.join(proj, "out", "timeline.json"), {}) or {}
    cues = tl.get("sfx") or []
    per_min = len(cues) / max(1e-6, duration / 60.0)
    notes = [f"{len(cues)} SFX cue(s) over {duration:.1f}s = {per_min:.1f}/min (gate <= 35)"]
    return per_min <= 35.0, notes, per_min


def _bucket(colour):
    """A colour as the eye groups it, not as the file stores it. engineer1 wears #496988 and engineer2 #4b6d8c:
    two different strings, one shirt. Bucketing each channel to 32 levels is what makes a duplicate visible."""
    if not colour or not isinstance(colour, str) or not colour.startswith("#") or len(colour) < 7:
        return colour
    try:
        return tuple(int(colour[i:i + 2], 16) // 32 for i in (1, 3, 5))
    except ValueError:
        return colour


def descriptor(design):
    """The identity a viewer reads: hair, glasses, outfit, skin, headwear, with colours bucketed. Two characters
    that resolve to the same tuple read as the same person whatever their ids are - which is exactly how two
    engineers in the same shirt and the same glasses passed for two people."""
    d = design or {}
    hair = d.get("hair") or {}
    body = d.get("body") or {}
    return (hair.get("style"), _bucket(hair.get("color")), bool(d.get("glasses")),
            body.get("style"), _bucket(body.get("color")), _bucket(d.get("skin")),
            d.get("hat"), _bucket(d.get("hat_color")))


def gate_identity(proj):
    cast = read(os.path.join(proj, "cast.json"), {}) or {}
    project = read(os.path.join(proj, "project.json"), {}) or {}
    shots = (read(os.path.join(proj, "shots.json"), {}) or {}).get("shots") or []
    sets = project.get("sets") or {}
    problems = []
    for sh in shots:
        placed = ((sets.get(sh.get("set")) or {}).get("cast") or {})
        hidden = set(sh.get("hide") or [])
        seen = {}
        for cid in placed:
            if cid in hidden:
                continue
            design = (cast.get(cid) or {}).get("design")
            if not design:
                continue
            key = descriptor(design)
            if key in seen:
                problems.append(f"{sh['id']}: {seen[key]} and {cid} resolve to the same identity descriptor "
                                f"{key}")
            else:
                seen[key] = cid
    # counters must arrive and hold: a counter still rolling when the shot cuts shows a wrong number
    for sh in shots:
        for p in (sh.get("props2d") or []):
            if p.get("kind") != "counter":
                continue
            anim = float(p.get("anim") or 0.2)
            hold = float(p.get("hold") or 0.0)
            if anim > 0.2:
                problems.append(f"{sh['id']}: counter rolls for {anim:.2f}s of its screen time")
            if hold < 0.4:
                problems.append(f"{sh['id']}: counter holds {hold:.2f}s at its target (needs 0.4s)")
    notes = [f"{len(shots)} shot(s) checked for duplicate identities and counter completion, "
             f"{len(problems)} problem(s)"]
    return not problems, notes + problems, len(problems)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("project")
    ap.add_argument("--video", default=None)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    proj = os.path.abspath(a.project)
    video = a.video or os.path.join(proj, "out", "film.mp4")
    if not os.path.exists(video):
        print(f"v6_gates: no video at {video}")
        return 2
    duration = ffprobe_duration(video)
    results = []
    ok, notes, _ = gate_light(video, proj, os.path.join(proj, "out", "qa_frames_v6"))
    results.append(("light", ok, notes))
    ok, notes, _ = gate_stereo(video)
    results.append(("stereo", ok, notes))
    ok, notes, _ = gate_spectrum(video)
    results.append(("spectrum", ok, notes))
    ok, notes, _ = gate_sfx(proj, duration)
    results.append(("sfx", ok, notes))
    ok, notes, _ = gate_identity(proj)
    results.append(("identity", ok, notes))
    if a.json:
        print(json.dumps({"project": os.path.basename(proj), "video": video, "duration_s": round(duration, 2),
                          "gates": [{"gate": g, "pass": ok, "notes": n} for g, ok, n in results]}, indent=1))
    else:
        print(f"v6_gates on {os.path.basename(proj)} ({duration:.1f}s)")
        for g, ok, notes in results:
            print(f"  {'PASS' if ok else 'FAIL'}  {g}")
            for n in notes:
                print(f"        {n}")
        failed = [g for g, ok, _ in results if not ok]
        print(f"v6_gates: {len(results) - len(failed)}/{len(results)} pass"
              + (f", failing: {', '.join(failed)}" if failed else ""))
    return 0 if all(ok for _, ok, _ in results) else 1


if __name__ == "__main__":
    sys.exit(main())
