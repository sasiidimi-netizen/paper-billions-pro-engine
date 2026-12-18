#!/usr/bin/env python3
"""craft_measure.py <video> [--out DIR] [--width 160]

Measures the production craft of a finished film from the file itself: where it cuts, how long each
shot runs, what kind of cut joins what, how much of the picture moves and how, whether a shot settles
before it is cut away, and whether cuts land on speech.

This is the instrument behind docs/references/11-production-craft.md. It is run on the reference to
get the numbers in that document and on our own render to check it. It reads a video and nothing else:
it has no opinion about the narration's words, the music's beats, or why a shot exists.

What it cannot measure is listed in --limitations, and in the document.
"""
import argparse, csv, json, subprocess as sp, sys
from pathlib import Path

import numpy as np

FFMPEG = "ffmpeg"
FFPROBE = "ffprobe"

LIMITATIONS = """\
WHAT THIS CANNOT MEASURE, and a person has to judge instead:

1. Why a cut lands where it does. This tool measures whether a cut falls within 0.15 s of a rise in
   the mixed audio's energy. A film's audio is narration + music + foley mixed to one track; a rise is
   a syllable, a beat, an impact or a door, and nothing in the file says which. So "cuts on a word",
   "cuts on a beat" and "cuts on an action" are indistinguishable here. The tool reports the rate and
   the chance rate, and the gap between them. Whether the cut is on the word the narrator is saying is
   a judgement made by watching with the narration's own word times beside the cut list.

2. What moves, as opposed to how much. Global drift is measured (phase correlation) and the change
   left after removing it is measured. The tool cannot say whether that residual is a character, a
   prop, rain, or a light flicker. It measures changed area and change magnitude, not identity.

3. Whether an action resolves. The tool measures whether the picture is still changing in a shot's
   last three frames, which is the difference between a shot that settles and a shot that is cut away
   from mid-motion. It cannot tell a resolving action from a world that never stops moving (rain,
   particles) - that shows up as "still moving at the cut" even when the action inside it did finish.

4. Whether the frame reads. Sharpness, contrast, where the brightest cluster sits and how much of the
   frame changes are all measured, and none of them is the same thing as a subject you can see. A
   person looks at the stills.

5. Anything about intent, casting, story or sound design beyond the two audio measures above.
"""


def run(cmd, **kw):
    return sp.run(cmd, check=True, **kw)


def probe(path):
    out = run([FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries",
               "stream=width,height,r_frame_rate,avg_frame_rate,nb_frames,duration",
               "-show_entries", "format=duration", "-of", "json", str(path)],
              capture_output=True, text=True).stdout
    d = json.loads(out)
    st = d["streams"][0]
    num, den = (st.get("avg_frame_rate") or st["r_frame_rate"]).split("/")
    fps = float(num) / float(den)
    has_audio = sp.run([FFPROBE, "-v", "error", "-select_streams", "a:0", "-show_entries",
                        "stream=index", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True).stdout.strip() != ""
    return {
        "width": int(st["width"]), "height": int(st["height"]), "fps": round(fps, 4),
        "duration_s": float(d["format"]["duration"]),
        "frames": int(st.get("nb_frames") or round(float(d["format"]["duration"]) * fps)),
        "has_audio": has_audio,
    }


def frame_times(path, expect):
    """Every frame's own presentation time. A screen recording is often variable-rate, and a duration
    counted in frames divided by an average fps is then wrong for every shot."""
    out = sp.run([FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries",
                  "frame=pts_time", "-of", "csv=p=0", str(path)],
                 capture_output=True, text=True).stdout
    vals = [x.strip().rstrip(",") for x in out.replace("\n", ",").split(",")]
    t = np.array([float(x) for x in vals if x and x != "N/A"], dtype=float)
    if len(t) < 2:
        return None
    t = t - t[0]
    if abs(len(t) - expect) > max(2, 0.01 * expect):
        print(f"note: {len(t)} frame timestamps vs {expect} decoded frames; using the timestamps",
              flush=True)
    return t


def decode_rgb(path, w, h):
    """Yield every frame as a float32 h x w x 3 array, scaled to w x h, 0..255.

    Colour, not grey. Two shots of the same brightness but a different colour are a cut, and a
    grey-difference measure cannot see one - which is the defect that made the 2 fps luma count in
    config/style_tokens.json an unreliable instrument in the first place.
    """
    p = sp.Popen([FFMPEG, "-v", "error", "-i", str(path), "-vf",
                  f"scale={w}:{h}:flags=area,format=rgb24", "-f", "rawvideo", "-"],
                 stdout=sp.PIPE, bufsize=10 ** 8)
    n = w * h * 3
    try:
        while True:
            buf = p.stdout.read(n)
            if len(buf) < n:
                break
            yield np.frombuffer(buf, np.uint8).reshape(h, w, 3).astype(np.float32)
    finally:
        p.stdout.close()
        p.wait()


def phase_shift(prev, cur):
    """Dominant global translation from prev to cur, in pixels (dx, dy)."""
    a = prev - prev.mean()
    b = cur - cur.mean()
    A = np.fft.rfft2(a)
    B = np.fft.rfft2(b)
    R = A * np.conj(B)
    R /= (np.abs(R) + 1e-9)
    c = np.fft.irfft2(R, s=prev.shape)
    h, w = prev.shape
    i = int(np.argmax(c))
    dy, dx = divmod(i, w)
    if dy > h // 2:
        dy -= h
    if dx > w // 2:
        dx -= w
    return dx, dy


def to_gray(f):
    return f @ np.array([0.299, 0.587, 0.114], np.float32)


def frame_metrics(prev, cur, prev_g, cur_g):
    d = float(np.abs(cur - prev).mean())
    dx, dy = phase_shift(prev_g, cur_g)
    shifted = np.roll(np.roll(cur_g, dy, axis=0), dx, axis=1)
    # ignore the wrapped edge rows/cols when measuring what the shift did not explain
    pad = max(2, abs(dx) + 1), max(2, abs(dy) + 1)
    core = (slice(pad[1], -pad[1]), slice(pad[0], -pad[0]))
    resid = float(np.abs(cur_g[core] - shifted[core]).mean())
    changed = float((np.abs(cur_g - prev_g) > 8).mean())
    return d, resid, dx, dy, changed, float(cur_g.mean()), float(np.percentile(cur_g, 95))


def audio_envelope(path, hop=0.01):
    """RMS envelope at 10 ms hops, 8 kHz mono, from the mixed track."""
    p = sp.Popen([FFMPEG, "-v", "error", "-i", str(path), "-ac", "1", "-ar", "8000",
                  "-f", "f32le", "-"], stdout=sp.PIPE)
    raw = p.stdout.read()
    p.wait()
    x = np.frombuffer(raw, np.float32)
    hop_n = int(8000 * hop)
    n = len(x) // hop_n
    x = x[:n * hop_n].reshape(n, hop_n)
    return np.sqrt((x ** 2).mean(axis=1)), hop


def rolling_median(x, half):
    """Median over a +/-half window, edges clamped. Vectorised: a python loop here is the whole cost."""
    if len(x) == 0:
        return np.zeros(0)
    padded = np.pad(x, half, mode="edge")
    view = np.lib.stride_tricks.sliding_window_view(padded, 2 * half + 1)
    return np.median(view, axis=1)


def rolling_percentile(x, half, q):
    padded = np.pad(x, half, mode="edge")
    view = np.lib.stride_tricks.sliding_window_view(padded, 2 * half + 1)
    return np.percentile(view, q, axis=1)


def speech_onsets(env, hop):
    """Rises in the audio energy: a frame whose energy clears the local floor by 6 dB."""
    db = 20 * np.log10(env + 1e-6)
    win = max(1, int(0.4 / hop))
    floor = rolling_percentile(db, win, 20)
    rise = (db - floor) > 6.0
    onsets = np.flatnonzero(rise[1:] & ~rise[:-1]) * hop
    return onsets


def classify(metrics, i, fps, thr, hint):
    """Label the boundary at frame i from the window around it."""
    d = metrics["d"]
    med = metrics["med"]
    lo, hi = max(0, i - int(0.3 * fps)), min(len(d), i + int(0.3 * fps) + 1)
    luma = metrics["luma"][lo:hi]
    if luma.min() < 14:
        return "through black"
    if luma.max() > 242:
        return "through white"
    drift = (np.abs(metrics["dx"][lo:hi]).mean() + np.abs(metrics["dy"][lo:hi]).mean())
    if hint == "ramp":
        # a run of changing frames with the whole picture sliding is a camera move, not a transition
        if drift > thr["whip_px"]:
            return None
        # a ramp with one dominant frame is either a dissolve or a cut that smeared over two frames.
        # It is reported as ambiguous rather than rounded to whichever threshold it happened to cross.
        run = d[lo:hi]
        if run.sum() > 0 and run.max() / run.sum() > 0.75:
            return "ambiguous (cut or dissolve)"
        return "dissolve or ramp"
    if drift > thr["whip_px"]:
        return "whip or fast pan"
    # a step whose neighbours are themselves busy is a cut or a very fast dissolve; say both
    if med[i] > 0 and min(d[max(0, i - 1)], d[min(len(d) - 1, i + 1)]) > 1.2 * med[i]:
        return "ambiguous (cut or dissolve)"
    return "hard cut"


def rhythm(durations, short=2.0):
    """Is a short shot more likely to follow a short shot? Independence is the null."""
    is_short = durations < short
    p_short = float(is_short.mean())
    pairs = list(zip(is_short, is_short[1:]))
    after_short = [b for a, b in pairs if a]
    p_after = float(np.mean(after_short)) if after_short else float("nan")
    runs, cur = [], 1
    for a, b in zip(is_short, is_short[1:]):
        if a == b:
            cur += 1
        else:
            runs.append((bool(a), cur)); cur = 1
    runs.append((bool(is_short[-1]), cur))
    return {
        "p_short": round(p_short, 3),
        "p_short_after_short": round(p_after, 3),
        "clustering": round(p_after / p_short, 2) if p_short else None,
        "longest_run_short": max((n for sh, n in runs if sh), default=0),
        "longest_run_long": max((n for sh, n in runs if not sh), default=0),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--out", default=None, help="output directory (default: beside the video)")
    ap.add_argument("--width", type=int, default=160, help="analysis width in px (default 160)")
    ap.add_argument("--limitations", action="store_true", help="print what this cannot measure and exit")
    args = ap.parse_args()
    if args.limitations:
        print(LIMITATIONS)
        return

    src = Path(args.video)
    out = Path(args.out or (src.parent / (src.stem + "_craft")))
    out.mkdir(parents=True, exist_ok=True)

    info = probe(src)
    fps = info["fps"]
    w = args.width
    h = int(round(w * info["height"] / info["width"] / 2)) * 2
    print(f"{src.name}: {info['width']}x{info['height']} @ {fps:g} fps, {info['duration_s']:.2f} s, "
          f"analysed at {w}x{h}", flush=True)

    # ---- pass 1: every frame
    d, resid, dxs, dys, changed, luma, p95 = ([] for _ in range(7))
    prev = prev_g = None
    for k, g in enumerate(decode_rgb(src, w, h)):
        gg = to_gray(g)
        if prev is not None:
            dm, rm, ddx, ddy, ch, lm, pm = frame_metrics(prev, g, prev_g, gg)
            d.append(dm); resid.append(rm); dxs.append(ddx); dys.append(ddy)
            changed.append(ch); luma.append(lm); p95.append(pm)
        prev, prev_g = g, gg
    d = np.array(d); resid = np.array(resid); dxs = np.array(dxs, float); dys = np.array(dys, float)
    changed = np.array(changed); luma = np.array(luma); p95 = np.array(p95)
    frames = len(d) + 1
    if frames < 10:
        sys.exit("too few frames decoded")
    # frame i of the film == sample i-1 of the per-pair arrays
    pts = frame_times(src, frames)
    if pts is not None and len(pts) >= frames:
        t = pts[:frames]
        # a variable-rate recording: the true shot lengths come from the timestamps, not the frame count
        gaps = np.diff(t)
        if gaps.size and (np.percentile(gaps, 95) > 1.6 * np.median(gaps)):
            print(f"note: variable frame timing (median {np.median(gaps)*1000:.1f} ms, "
                  f"p95 {np.percentile(gaps,95)*1000:.1f} ms); durations use the timestamps", flush=True)
        use_pts = True
    else:
        t = np.arange(frames) / fps
        use_pts = False

    # ---- cut detection
    # A cut is a STEP: the frame-to-frame change jumps and the frames on both sides are ordinary for
    # their own shot. That is what separates a cut from a fast pan, which changes a lot on every frame
    # and would otherwise register as a cut on every frame of the move.
    win = int(round(1.0 * fps))
    med = rolling_median(d, win)
    spike = d / (med + 0.5)
    nb = np.maximum(np.r_[d[0], d[:-1]], np.r_[d[1:], d[-1]])
    step = (d >= 3.0) & (spike >= 2.5) & (d >= 1.6 * nb)
    hot = d >= np.maximum(2.0, 2.0 * med)
    cuts, kinds = [], []
    i = 0
    while i < len(d):
        if hot[i] and not step[i]:
            j = i
            while j + 1 < len(d) and (hot[j + 1] or (j - i < 2 and d[j + 1] > 1.5)):
                j += 1
            if j - i >= 2:
                mid = i + int(np.argmax(d[i:j + 1]))
                cuts.append(mid); kinds.append("ramp")
                i = j + 1
                continue
            i += 1
            continue
        if step[i]:
            if cuts and i - cuts[-1] <= max(3, int(0.12 * fps)):
                if d[i] > d[cuts[-1]]:
                    cuts[-1] = i
                i += 1
                continue
            cuts.append(i); kinds.append("step")
        i += 1
    at = lambda i: float(t[min(max(i, 0), frames - 1)])   # noqa: E731  frame index -> its own time
    cut_t = [at(c + 1) for c in cuts]

    # ---- shots
    bounds = [0] + [c + 1 for c in cuts] + [frames]
    shots = []
    for a, b in zip(bounds, bounds[1:]):
        if b - a < 2:
            continue
        sl = slice(a - 1 if a > 0 else 0, b - 1)
        sd = d[sl]; sr = resid[sl]
        shots.append({
            "index": len(shots) + 1,
            "start_s": round(at(a), 3),
            "end_s": round(at(b) if b < frames else t[-1] + (t[-1] - t[-2] if len(t) > 1 else 1 / fps), 3),
            "dur_s": round((at(b) if b < frames else t[-1] + (t[-1] - t[-2] if len(t) > 1 else 1 / fps)) - at(a), 3),
            "change_mean": round(float(sd.mean()), 3),
            "change_median": round(float(np.median(sd)), 3),
            "residual_median": round(float(np.median(sr)), 3),
            "drift_px_s": round(float(np.median(np.hypot(dxs[sl], dys[sl]))) * info["width"] / w * fps, 1),
            "changed_area_share": round(float(changed[sl].mean()), 4),
            "still_share": round(float((sd < 0.4).mean()), 3),
            "luma_mean": round(float(luma[sl].mean()), 1),
            "luma_p95": round(float(p95[sl].mean()), 1),
            "start_motion_ratio": round(float(sd[:3].mean() / (sd.mean() + 1e-6)), 3),
            "end_motion_ratio": round(float(sd[-3:].mean() / (sd.mean() + 1e-6)), 3),
            "is_card": bool((luma[sl] < 12).mean() > 0.6),
        })
    durations = np.array([s["dur_s"] for s in shots])

    # ---- transitions
    thr = {"whip_px": 6.0}
    trans = []
    kept = []
    for c, hint in zip(cuts, kinds):
        kind = classify({"d": d, "luma": luma, "dx": dxs, "dy": dys, "med": med}, c, fps, thr, hint)
        if kind is None:            # a camera move, not a boundary
            continue
        kept.append(c)
        trans.append({"at_s": round(at(c + 1), 3), "kind": kind})
    cuts = kept

    # ---- cut grammar: was the outgoing shot still moving?
    on_motion = 0
    for s, c in zip(shots, cuts):
        idx = s["index"] - 1
        if idx < len(shots) - 1:
            nxt = shots[idx + 1]
            if s["end_motion_ratio"] > 1.2 and nxt["start_motion_ratio"] > 1.2:
                on_motion += 1
    # ---- movement mix
    drift_thr = 25.0     # px/s at native width
    resid_thr = 0.8      # 0..255 mean abs change left after removing global drift
    cam = sum(1 for s in shots if s["drift_px_s"] >= drift_thr)
    world = sum(1 for s in shots if s["residual_median"] >= resid_thr)
    still = sum(1 for s in shots if s["drift_px_s"] < drift_thr and s["residual_median"] < resid_thr
                and s["change_median"] < 0.4)

    # ---- on twos: within a shot that moves, are the changes in every-other-frame pairs?
    twos = 0
    moving_shots = 0
    for a, b in zip(bounds, bounds[1:]):
        sl = slice(max(0, a - 1), max(1, b - 1))
        sd = d[sl]
        if len(sd) < 8 or np.median(sd) < 0.3:
            continue
        moving_shots += 1
        if (sd < 0.15).mean() > 0.35:
            twos += 1

    # ---- narration vs cut: are cuts closer to a rise in the audio than chance?
    audio = {}
    if info["has_audio"]:
        env, hop = audio_envelope(src)
        onsets = speech_onsets(env, hop)
        rng = np.random.default_rng(7)
        rnd = rng.uniform(0, info["duration_s"], 20000)
        def near(xs):
            if len(onsets) == 0 or len(xs) == 0:
                return float("nan")
            idx = np.searchsorted(onsets, xs)
            idx = np.clip(idx, 1, len(onsets) - 1)
            dist = np.minimum(np.abs(xs - onsets[idx]), np.abs(xs - onsets[idx - 1]))
            return float((dist <= 0.15).mean())
        audio = {
            "onsets_per_min": round(len(onsets) / info["duration_s"] * 60, 1),
            "cuts_near_onset": round(near(np.array(cut_t)), 4),
            "chance_near_onset": round(near(rnd), 4),
        }
        audio["enrichment"] = (round(audio["cuts_near_onset"] / audio["chance_near_onset"], 2)
                               if audio["chance_near_onset"] else None)

    summary = {
        "source": src.name, "info": info,
        "timing": {"uses_frame_timestamps": bool(use_pts),
                   "median_frame_gap_ms": round(float(np.median(np.diff(t))) * 1000, 2)},
        "shots": len(shots),
        "cuts": len(cuts),
        "cuts_per_min": round(len(cuts) / info["duration_s"] * 60, 2),
        "shot_length_s": {
            "median": round(float(np.median(durations)), 3),
            "mean": round(float(durations.mean()), 3),
            "p10": round(float(np.percentile(durations, 10)), 3),
            "p25": round(float(np.percentile(durations, 25)), 3),
            "p75": round(float(np.percentile(durations, 75)), 3),
            "p90": round(float(np.percentile(durations, 90)), 3),
            "p99": round(float(np.percentile(durations, 99)), 3),
            "min": round(float(durations.min()), 3),
            "max": round(float(durations.max()), 3),
            "share_under_1s": round(float((durations < 1).mean()), 4),
            "share_1_to_2s": round(float(((durations >= 1) & (durations < 2)).mean()), 4),
            "share_2_to_3s": round(float(((durations >= 2) & (durations < 3)).mean()), 4),
            "share_3_to_5s": round(float(((durations >= 3) & (durations < 5)).mean()), 4),
            "share_over_5s": round(float((durations >= 5).mean()), 4),
            "time_share_under_1s": round(float(durations[durations < 1].sum() / durations.sum()), 4),
            "time_share_over_5s": round(float(durations[durations >= 5].sum() / durations.sum()), 4),
        },
        "transitions": {k: sum(1 for x in trans if x["kind"] == k)
                        for k in sorted({x["kind"] for x in trans})},
        "ambiguous_boundaries": sum(1 for x in trans if x["kind"].startswith("ambiguous")),
        "ambiguous_share": round(sum(1 for x in trans if x["kind"].startswith("ambiguous"))
                                 / max(1, len(trans)), 4),
        "cut_grammar": {
            "both_sides_moving": on_motion,
            "share_both_sides_moving": round(on_motion / max(1, len(cuts)), 3),
            "settled_before_cut": sum(1 for s in shots[:-1] if s["end_motion_ratio"] < 0.5),
            "share_settled_before_cut": round(sum(1 for s in shots[:-1]
                                                 if s["end_motion_ratio"] < 0.5) / max(1, len(shots) - 1), 3),
        },
        "movement": {
            "camera_moves": cam, "camera_share": round(cam / max(1, len(shots)), 3),
            "residual_moves": world, "residual_share": round(world / max(1, len(shots)), 3),
            "essentially_still": still, "still_share": round(still / max(1, len(shots)), 3),
            "changed_area_median": round(float(np.median([s["changed_area_share"] for s in shots])), 4),
            "changed_area_p90": round(float(np.percentile([s["changed_area_share"] for s in shots], 90)), 4),
            "drift_px_s_median": round(float(np.median([s["drift_px_s"] for s in shots])), 1),
        },
        "rhythm": rhythm(durations, 2.0),
        "cards": {"shots": sum(1 for s in shots if s["is_card"]),
                  "share_of_shots": round(sum(1 for s in shots if s["is_card"]) / max(1, len(shots)), 3),
                  "share_of_time": round(sum(s["dur_s"] for s in shots if s["is_card"]) / durations.sum(), 3)},
        "moving_shots": moving_shots,
        "moving_shots_on_twos": twos,
        "twos_share_of_moving": round(twos / max(1, moving_shots), 3),
        "audio": audio,
        "luma": {"mean": round(float(luma.mean()), 1), "p10": round(float(np.percentile(luma, 10)), 1),
                 "p90": round(float(np.percentile(luma, 90)), 1),
                 "black_frame_share": round(float((luma < 10).mean()), 4)},
    }

    (out / "craft_report.json").write_text(json.dumps(
        {"summary": summary, "shot_list": shots, "transition_list": trans}, indent=1))
    with (out / "shots.csv").open("w", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=list(shots[0].keys()))
        wr.writeheader(); wr.writerows(shots)

    print(json.dumps(summary, indent=1))
    print(f"\nwrote {out/'craft_report.json'} and {out/'shots.csv'}")


if __name__ == "__main__":
    main()
