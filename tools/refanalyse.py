#!/usr/bin/env python3
"""refanalyse.py - our film and a reference film, measured through the same code path, printed as one table.

    python tools/refanalyse.py --ours projects/kodakfilm/out/film.mp4 --ref /path/to/reference.mp4
    python tools/refanalyse.py --ours projects/kodakfilm/out/film.mp4          # table with the reference blank

Why this exists: every argument about look so far has been taste against taste. A reference film turns the target
into numbers - how bright it is, how much of it is near black, what its palette actually is, how often the picture
changes, and whether its sound is really stereo. This tool reads a reference through exactly the measurements the
five hard gates use (tools/v6_measure.py), so "we are at 0.59 and they are at 0.71" is one instrument talking,
not two.

What it will not do: it does not copy anything. The numbers describe the target; the art has to be ours.

    --json      the same numbers as one object, for a log
    --project   a project directory, to add the SFX-per-minute row from its timeline.json
    --selftest  prove the change detector can see a cut before trusting it on a film: build four 2-second
                shots, and require exactly three cuts at 2.0 / 4.0 / 6.0 s. A detector that reports nothing
                looks identical to a detector that cannot report, and this film is the only thing that tells
                the two apart.
"""
from __future__ import annotations
import argparse
import json
import os
import sys

import v6_measure as M


def sfx_per_min(project, duration):
    """SFX count is a property of our timeline, not of a picture, so a reference has no number here."""
    if not project:
        return None
    p = os.path.join(project, "out", "timeline.json")
    if not os.path.exists(p):
        return None
    try:
        with open(p) as f:
            cues = (json.load(f) or {}).get("sfx") or []
    except (OSError, ValueError):
        return None
    return len(cues) / max(1e-6, duration / 60.0)


def row(label, ours, ref, fmt="{:.2f}"):
    def f(v):
        if v is None:
            return "-"
        if isinstance(v, str):
            return v
        return fmt.format(v)
    return label, f(ours), f(ref)


def build_rows(ours, ref, project):
    o, r = ours, ref
    rows = []
    rows.append(("duration s", f"{o['probe']['duration']:.2f}",
                 f"{r['probe']['duration']:.2f}" if r else "-"))
    rows.append(("frame size", f"{o['probe']['width']}x{o['probe']['height']}",
                 f"{r['probe']['width']}x{r['probe']['height']}" if r else "-"))
    rows.append(("fps", f"{o['probe']['fps']:.2f}", f"{r['probe']['fps']:.2f}" if r else "-"))
    rows.append(("audio", f"{o['probe']['audio_channels']}ch {o['probe']['audio_sr']}Hz",
                 f"{r['probe']['audio_channels']}ch {r['probe']['audio_sr']}Hz" if r else "-"))
    rows.append(row("frames measured", o["luma"]["frames"], r["luma"]["frames"] if r else None, "{:.0f}"))
    rows.append(row("mean luma", o["luma"]["mean"], r["luma"]["mean"] if r else None, "{:.3f}"))
    rows.append(row("near-black share %", (o["luma"]["dark_share"] or 0) * 100,
                    (r["luma"]["dark_share"] or 0) * 100 if r else None, "{:.1f}"))
    rows.append(("palette top 5",
                 ", ".join(f"{p['hex']} {p['share']*100:.0f}%" for p in o["palette"][:5]),
                 ", ".join(f"{p['hex']} {p['share']*100:.0f}%" for p in r["palette"][:5]) if r else "-"))
    rows.append(row("hard cuts", o["changes"]["cuts"], r["changes"]["cuts"] if r else None, "{:.0f}"))
    rows.append(row("all visual changes", o["changes"]["changes"], r["changes"]["changes"] if r else None,
                    "{:.0f}"))
    rows.append(row("changes / min", o["changes"]["per_min"], r["changes"]["per_min"] if r else None, "{:.1f}"))
    rows.append(row("median hold s", o["changes"]["median_gap"], r["changes"]["median_gap"] if r else None,
                    "{:.2f}"))
    rows.append(row("holds in 1.5-2.5s %",
                    (o["changes"]["share_band"] or 0) * 100, (r["changes"]["share_band"] or 0) * 100 if r else None,
                    "{:.0f}"))
    rows.append(row("stereo side energy %", o["audio"]["side_share"], r["audio"]["side_share"] if r else None,
                    "{:.2f}"))
    rows.append(row(">8 kHz share %", o["audio"]["hi_share"], r["audio"]["hi_share"] if r else None, "{:.2f}"))
    rows.append(row("<300 Hz share %", o["audio"]["lo_share"], r["audio"]["lo_share"] if r else None, "{:.2f}"))
    rows.append(row("RMS dBFS", o["audio"]["rms_db"], r["audio"]["rms_db"] if r else None, "{:.1f}"))
    rows.append(row("peak dBFS", o["audio"]["peak_db"], r["audio"]["peak_db"] if r else None, "{:.1f}"))
    s = sfx_per_min(project, o["probe"]["duration"])
    rows.append(row("SFX / min (our timeline)", s, None, "{:.1f}"))
    return rows


def print_table(rows, ours_name, ref_name):
    w0 = max(len(r[0]) for r in rows) + 2
    w1 = max(len(r[1]) for r in rows) + 2
    w2 = max(len(r[2]) for r in rows) + 2
    line = "-" * (w0 + w1 + w2)
    print(f"{'':<{w0}}{ours_name:<{w1}}{ref_name:<{w2}}")
    print(line)
    for a, b, c in rows:
        print(f"{a:<{w0}}{b:<{w1}}{c:<{w2}}")
    print(line)


def selftest():
    """The detector must find the cuts in a film whose cuts are known, or its silence on a real film means nothing."""
    import subprocess
    import tempfile
    tmp = tempfile.mkdtemp(prefix="refselftest_")
    clip = os.path.join(tmp, "cuttest.mp4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error",
                    "-f", "lavfi", "-i", "color=c=0xf2e6cf:s=1280x720:d=2",
                    "-f", "lavfi", "-i", "color=c=0x1a2b3c:s=1280x720:d=2",
                    "-f", "lavfi", "-i", "color=c=0xd94f2b:s=1280x720:d=2",
                    "-f", "lavfi", "-i", "color=c=0xf7f3e8:s=1280x720:d=2",
                    "-filter_complex", "[0:v][1:v][2:v][3:v]concat=n=4:v=1:a=0[v]",
                    "-map", "[v]", "-r", "30", clip], check=True)
    r = M.change_detector(clip)
    times = [e["t"] for e in r["events"]]
    ok = r["cuts"] == 3 and len(times) == 3 and all(abs(t - x) < 0.15 for t, x in zip(times, [2.0, 4.0, 6.0]))
    print(f"selftest: 4 shots of 2s, expected 3 cuts at 2.0/4.0/6.0s, found {r['cuts']} cut(s) at {times}")
    print(f"selftest: changes/min {r['per_min']:.1f} (expected 22.5), median hold {r['median_gap']:.2f}s")
    print("selftest: PASS" if ok else "selftest: FAIL - the detector cannot see a cut, so its numbers on a film are not evidence")
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ours", default=None)
    ap.add_argument("--ref", default=None)
    ap.add_argument("--project", default=None, help="project dir, for the SFX row")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.ours:
        print("refanalyse: --ours is required unless you are running --selftest")
        return 2
    for p in [a.ours] + ([a.ref] if a.ref else []):
        if not os.path.exists(p):
            print(f"refanalyse: no video at {p}")
            return 2
    ours = M.measure(a.ours)
    ref = M.measure(a.ref) if a.ref else None
    rows = build_rows(ours, ref, a.project)
    if a.json:
        print(json.dumps({"ours": ours, "ref": ref,
                          "rows": [{"row": x, "ours": y, "ref": z} for x, y, z in rows]}, indent=1))
    else:
        print_table(rows, os.path.basename(a.ours), os.path.basename(a.ref) if a.ref else "(reference not supplied)")
        if not a.ref:
            print("The reference column is blank because no reference file was given. Everything in the left")
            print("column is measured the same way it will be measured on his film, so the two land on the same rows.")
        else:
            print("Both columns: same code path (tools/v6_measure.py), luma at 2 fps at the file's own size,")
            print("changes on a 320 px copy at 8 fps, audio from the decoded stereo pair at 48 kHz.")
        print("Cut vs change is a strength split: a shot change on a dark, low-contrast film can land in the")
        print("change band instead of the cut band. 'All visual changes' and 'changes / min' are the rows to")
        print("compare across two films; the cut count is there because a bright graphic film separates cleanly.")
    return 0


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    sys.exit(main())
