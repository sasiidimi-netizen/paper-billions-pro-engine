#!/usr/bin/env python3
"""v6_measure.py - the measurements the gates and the reference analyser both use.

One code path, two users. v6_gates.py asks "does our film pass?" and refanalyse.py asks "how far is our film
from his reference?" - but both must be looking at a picture through the same eyes, or the comparison is an
argument rather than a measurement. So the numbers live here and nowhere else.

Nothing here assumes a frame size, a frame rate, a codec or a channel count: every film is probed first and the
analysis is scaled to what the file actually is. A 4K reference and a 1080p render come back on the same rows.

    from v6_measure import measure
    m = measure(video)
    m["luma"]["mean"], m["changes"]["per_min"], m["audio"]["side_share"]
"""
from __future__ import annotations
import json
import os
import shutil
import subprocess
import tempfile

import numpy as np
from PIL import Image

DARK = 0.08           # a pixel below this luma is "near black"
LUMA_FPS = 2.0        # frame rate for the luma and dark-share average
CUT_FPS = 8.0         # frame rate for change detection: finer than the 1.5-2.5s rhythm we are measuring
CUT_WIDTH = 320       # change detection runs on a small copy; a cut is a whole-frame event, not a detail


def probe(video):
    """What the file is, not what we expected it to be."""
    out = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams",
                          video], capture_output=True, text=True, check=True).stdout
    j = json.loads(out)
    v = next((s for s in j.get("streams", []) if s.get("codec_type") == "video"), {})
    a = next((s for s in j.get("streams", []) if s.get("codec_type") == "audio"), {})
    rate = v.get("avg_frame_rate") or "0/1"
    try:
        num, den = (int(x) for x in rate.split("/"))
        fps = num / den if den else 0.0
    except (ValueError, ZeroDivisionError):
        fps = 0.0
    return {
        "width": int(v.get("width") or 0),
        "height": int(v.get("height") or 0),
        "fps": round(fps, 3),
        "duration": float(j.get("format", {}).get("duration") or 0.0),
        "audio_channels": int(a.get("channels") or 0),
        "audio_sr": int(a.get("sample_rate") or 0),
    }


def frame_stats(video, tmp, fps=LUMA_FPS):
    """Mean luma and near-black share, averaged over the film at a fixed sampling rate.

    The frames are decoded at the file's own resolution: dark share is a property of the picture, and
    downscaling first would average a black edge into the wall behind it."""
    os.makedirs(tmp, exist_ok=True)
    for f in os.listdir(tmp):
        if f.endswith(".png"):
            os.remove(os.path.join(tmp, f))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", video, "-vf", f"fps={fps}",
                    os.path.join(tmp, "f%05d.png")], check=True)
    files = sorted(f for f in os.listdir(tmp) if f.endswith(".png"))
    if not files:
        return {"mean": None, "dark_share": None, "frames": 0, "paths": []}
    lum, dark = [], []
    for f in files:
        a = np.asarray(Image.open(os.path.join(tmp, f)).convert("L"), dtype=np.float32) / 255.0
        lum.append(float(a.mean()))
        dark.append(float((a < DARK).mean()))
    return {"mean": float(np.mean(lum)), "dark_share": float(np.mean(dark)),
            "frames": len(files), "paths": [os.path.join(tmp, f) for f in files],
            "luma_series": lum}


def palette(paths, k=6, sample=4000, seed=7):
    """The dominant colours as the eye groups them, with their share of the picture.

    Plain k-means on a deterministic sample, seeded, so the same film gives the same answer twice. Colours are
    reported in share order: the first entry is the film's ground, the rest are what it puts on top of it."""
    if not paths:
        return []
    px = []
    for p in paths[::max(1, len(paths) // 24)]:
        im = Image.open(p).convert("RGB")
        im.thumbnail((160, 160))
        px.append(np.asarray(im, dtype=np.float32).reshape(-1, 3))
    px = np.concatenate(px, axis=0)
    if len(px) > sample:
        rng = np.random.default_rng(seed)
        px = px[rng.choice(len(px), sample, replace=False)]
    # k-means++ init, fixed seed
    rng = np.random.default_rng(seed)
    cents = [px[rng.integers(len(px))]]
    for _ in range(k - 1):
        d = np.min(((px[:, None, :] - np.array(cents)[None, :, :]) ** 2).sum(axis=2), axis=1)
        probs = d / d.sum() if d.sum() else None
        cents.append(px[rng.choice(len(px), p=probs)] if probs is not None else px[rng.integers(len(px))])
    cents = np.array(cents, dtype=np.float32)
    for _ in range(12):
        d = ((px[:, None, :] - cents[None, :, :]) ** 2).sum(axis=2)
        lab = d.argmin(axis=1)
        for i in range(k):
            m = lab == i
            if m.any():
                cents[i] = px[m].mean(axis=0)
    share = np.array([(lab == i).mean() for i in range(k)])
    order = np.argsort(-share)
    return [{"hex": "#%02x%02x%02x" % tuple(int(round(c)) for c in cents[i]), "share": float(share[i])}
            for i in order]


def change_detector(video, fps=CUT_FPS, width=CUT_WIDTH):
    """Where the picture changes, and how often.

    A hard cut is a whole-frame jump; a visual change is a smaller jump - a character entering, a camera move, a
    card appearing. Both are measured on a small copy at a fixed frame rate, so a 24 fps reference and a 30 fps
    render are compared on the same clock. Gaps are what the rhythm is: changes per minute says how busy the film
    is, the share of gaps in the 1.5-2.5 s band says whether it breathes at the pace we are aiming for.
    """
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-vf", f"fps={fps},scale={width}:-2",
                          "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    if not raw:
        return {"frames": 0, "cuts": 0, "changes": 0, "per_min": None, "median_gap": None,
                "share_band": None, "events": []}
    # frame size follows from the scaled width and the file's aspect, so nothing is assumed about the source
    probe_info = probe(video)
    aspect = (probe_info["height"] / probe_info["width"]) if probe_info["width"] else 9 / 16
    fh = int(round(width * aspect / 2.0)) * 2
    fsize = width * fh * 3
    n = len(raw) // fsize
    frames = np.frombuffer(raw[:n * fsize], dtype=np.uint8).reshape(n, fh, width, 3).astype(np.float32) / 255.0
    small = frames[:, ::4, ::4, :]                       # 80x45 at width 320: cheap and still whole-frame
    d = np.abs(np.diff(small, axis=0)).mean(axis=(1, 2, 3))
    if len(d) == 0:
        return {"frames": n, "cuts": 0, "changes": 0, "per_min": None, "median_gap": None,
                "share_band": None, "events": []}
    med = float(np.median(d)) or 1e-6
    cut_thr = max(0.18, 6.0 * med)
    chg_thr = max(0.045, 2.5 * med)
    events = []
    for i, v in enumerate(d):
        if v >= chg_thr:
            kind = "cut" if v >= cut_thr else "change"
            t = (i + 1) / fps
            if events and t - events[-1]["t"] < 0.35:      # one event, not a fade counted frame by frame
                events[-1]["kind"] = "cut" if kind == "cut" else events[-1]["kind"]
                events[-1]["strength"] = max(events[-1]["strength"], float(v))
                continue
            events.append({"t": round(t, 2), "kind": kind, "strength": round(float(v), 3)})
    duration = probe_info["duration"] or (n / fps)
    gaps = np.diff([e["t"] for e in events]) if len(events) > 1 else np.array([])
    band = float(((gaps >= 1.5) & (gaps <= 2.5)).mean()) if len(gaps) else None
    return {
        "frames": n,
        "cuts": sum(1 for e in events if e["kind"] == "cut"),
        "changes": len(events),
        "per_min": len(events) / (duration / 60.0) if duration else None,
        "median_gap": float(np.median(gaps)) if len(gaps) else None,
        "share_band": band,
        "events": events,
    }


def load_audio(video, sr=48000):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-vn", "-ac", "2", "-ar", str(sr),
                          "-f", "f32le", "-"], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, dtype=np.float32)
    if a.size < 2:
        return np.zeros((0, 2)), sr
    return a[: (a.size // 2) * 2].reshape(-1, 2).astype(np.float64), sr


def audio_stats(video):
    """Stereo width and spectrum, from the decoded stereo pair.

    Side energy is the difference between the channels: a duplicated mono track measures about 0.02% and is not
    stereo however many channels the container declares. The spectrum is averaged over the film in overlapping
    windows, so one loud moment cannot set the number for the whole piece."""
    a, sr = load_audio(video)
    if a.shape[0] == 0:
        return {"side_share": None, "hi_share": None, "lo_share": None, "rms_db": None, "peak_db": None,
                "seconds": 0.0}
    mid = (a[:, 0] + a[:, 1]) / 2.0
    side = (a[:, 0] - a[:, 1]) / 2.0
    e_mid, e_side = float(np.mean(mid ** 2)), float(np.mean(side ** 2))
    mono = a.mean(axis=1)
    n = 1 << 16
    hi = lo = None
    if len(mono) >= n:
        spec = np.zeros(n // 2 + 1)
        for i in range(0, len(mono) - n, n // 2):
            spec += np.abs(np.fft.rfft(mono[i:i + n] * np.hanning(n))) ** 2
        freqs = np.fft.rfftfreq(n, 1.0 / sr)
        total = float(spec[freqs <= 16000].sum()) or 1e-12
        hi = float(spec[(freqs >= 8000) & (freqs <= 16000)].sum()) / total * 100.0
        lo = float(spec[freqs < 300].sum()) / total * 100.0
    rms = float(np.sqrt(np.mean(mono ** 2))) or 1e-12
    peak = float(np.max(np.abs(mono))) or 1e-12
    return {"side_share": e_side / max(1e-12, e_mid + e_side) * 100.0, "hi_share": hi, "lo_share": lo,
            "rms_db": 20 * np.log10(rms), "peak_db": 20 * np.log10(min(1.0, peak)),
            "seconds": len(mono) / sr}


def measure(video, tmp=None):
    """Everything, for one file."""
    info = probe(video)
    own_tmp = tmp or tempfile.mkdtemp(prefix="v6m_")
    try:
        lum = frame_stats(video, os.path.join(own_tmp, "luma"))
        out = {
            "video": video,
            "probe": info,
            "luma": {k: lum[k] for k in ("mean", "dark_share", "frames")},
            "palette": palette(lum["paths"]),
            "changes": change_detector(video),
            "audio": audio_stats(video),
        }
    finally:
        if tmp is None:
            shutil.rmtree(own_tmp, ignore_errors=True)
    return out
