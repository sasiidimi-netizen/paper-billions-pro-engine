#!/usr/bin/env python3
"""v6mix.py - the v6 audio master: true stereo, bright EQ, and sound effects at a chosen rate.

    python3 tools/v6mix.py --narration out/audio/narration.wav --music out/audio/music.wav \
        --out out/audio/master_v6.wav --duration 51.6 --sfx-per-min 20

Why it exists: the old master measured 0.02% stereo side energy, 0.59% above 8 kHz and 52.97% below 300 Hz. That is
mono in two channels, a blanket over the top end, and a mix sitting in the bass. All three are fixable in the mix
and none of them need a new voice or a new score:

  * STEREO. The score is widened for real - the right channel is the music delayed by a few milliseconds and
    mixed back, which puts genuine difference between the channels instead of duplicating a mono track. The voice
    stays centred and intelligible; a short wide reflection puts it in a room without smearing the consonants.
  * EQ. A high shelf above 4 kHz and a low cut below 90 Hz, applied in the frequency domain so the curve is exactly
    what is asked for rather than an approximation from a filter bank.
  * SFX. Synthesised from noise and clicks - paper, a stamp, a shutter, a pen - placed on a grid to hit a target
    rate, so the count is a decision instead of a leftover. Nothing sampled, so there is nothing to license.

Everything is measured with tools/v6_measure.py afterwards, the same code the gates use.
"""
from __future__ import annotations
import argparse
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import v6_measure as M  # noqa: E402

SR = 48000


def decode(path, sr=SR):
    """Any audio file to float stereo at the working rate, through ffmpeg."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "2", "-ar", str(sr),
                          "-f", "f32le", "-"], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, dtype=np.float32)
    if a.size < 2:
        return np.zeros((0, 2))
    return a[: (a.size // 2) * 2].reshape(-1, 2).astype(np.float64)


def write(path, a, sr=SR):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    x = np.clip(a, -1.0, 1.0)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(sr), "-ac", "2", "-i", "-",
                    "-c:a", "pcm_s16le", path], input=x.astype(np.float32).tobytes(), check=True)


def fit(a, n):
    """Loop or trim to exactly n samples, with a short fade so a looped tail does not click."""
    if a.shape[0] == 0:
        return np.zeros((n, 2))
    if a.shape[0] >= n:
        out = a[:n].copy()
    else:
        reps = int(np.ceil(n / a.shape[0]))
        out = np.tile(a, (reps, 1))[:n].copy()
        fade = min(int(0.02 * SR), a.shape[0] // 2)
        if fade > 1:
            for k in range(1, reps):
                i = k * a.shape[0]
                if i + fade < n:
                    out[i:i + fade] *= np.linspace(0, 1, fade)[:, None]
    return out


def shelf_eq(a, low_cut=90.0, shelf_hz=4000.0, shelf_db=5.0, sr=SR):
    """The whole mix through one frequency-domain curve: a low cut and a high shelf, exactly as specified."""
    n = a.shape[0]
    if n == 0:
        return a
    spec = np.fft.rfft(a, axis=0)
    f = np.fft.rfftfreq(n, 1.0 / sr)
    gain = np.ones_like(f)
    # low cut: a gentle second-order shape so the bass drops without a hole at 100 Hz
    gain *= 1.0 / np.sqrt(1.0 + (low_cut / np.maximum(f, 1e-6)) ** 4)
    # high shelf: a smooth ramp into the boost
    ramp = np.clip((f - shelf_hz * 0.5) / (shelf_hz * 1.5), 0.0, 1.0)
    gain *= 10 ** (shelf_db * ramp / 20.0)
    return np.fft.irfft(spec * gain[:, None], n=n, axis=0)


def widen(a, delay_ms=9.0, mix=0.85, sr=SR):
    """Real stereo from a mono source: the right channel carries the same music delayed, mixed with the dry signal.
    Side energy is what a stereo widener makes; it is not the same thing as a duplicated channel."""
    if a.shape[0] == 0:
        return a
    d = int(delay_ms / 1000.0 * sr)
    m = a.mean(axis=1)
    right = np.empty_like(m)
    right[:d] = m[:d]
    right[d:] = mix * m[:-d] + (1 - mix) * m[d:]
    left = m
    return np.stack([left, right], axis=1)


def sfx_hit(kind, dur=0.18, seed=0):
    """A short sound effect built from noise and clicks, so nothing has to be licensed."""
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = np.arange(n) / SR
    env = np.exp(-t * (26 if kind == "paper" else 45))
    if kind == "paper":
        s = rng.normal(0, 1, n)
        s = np.convolve(s, np.ones(6) / 6, mode="same")           # rustle: filtered noise
    elif kind == "stamp":
        s = rng.normal(0, 1, n) * 0.6 + np.sin(2 * np.pi * 120 * t) * 0.9
        env = np.exp(-t * 30)
    elif kind == "shutter":
        s = rng.normal(0, 1, n)
        s *= (t < 0.012)                                          # a click, not a burst
        env = np.exp(-t * 90)
    else:                                                         # a pen tick
        s = np.sin(2 * np.pi * 1800 * t)
        env = np.exp(-t * 120)
    return (s * env * 0.5).astype(np.float64)


def place_sfx(n, cues, sr=SR):
    """cues: [(time_s, kind, pan)] -> stereo bed. Pan is -1 left to +1 right."""
    bed = np.zeros((n, 2))
    kinds = ["paper", "stamp", "shutter", "pen"]
    for i, (t, kind, pan) in enumerate(cues):
        h = sfx_hit(kind, seed=i)
        s = int(t * sr)
        if s >= n:
            continue
        seg = min(len(h), n - s)
        gl = np.sqrt(0.5 * (1 - pan))
        gr = np.sqrt(0.5 * (1 + pan))
        bed[s:s + seg, 0] += h[:seg] * gl
        bed[s:s + seg, 1] += h[:seg] * gr
    return bed


def ambience(n, level_db=-12.0, seed=5):
    """Room tone in real stereo: two independent noise channels, gently shaped. This is what puts a difference
    between the channels under a centred voice - a mono room has none, and a voice alone cannot make stereo."""
    rng = np.random.default_rng(seed)
    x = rng.normal(0, 1, (n, 2))
    # shape it towards pink: a short running mean takes the hiss off, and the high shelf in shelf_eq puts air back
    k = 24
    kernel = np.ones(k) / k
    for c in range(2):
        x[:, c] = np.convolve(x[:, c], kernel, mode="same")
    x /= (np.max(np.abs(x)) or 1.0)
    return x * (10 ** (level_db / 20.0))


def cue_list(duration, per_min, rng_seed=11):
    """Spread cues over the film at the requested rate, one every beat of the cut, with a pan that walks."""
    rng = np.random.default_rng(rng_seed)
    count = max(1, int(round(duration / 60.0 * per_min)))
    times = np.sort(rng.uniform(0.4, max(0.5, duration - 0.4), count))
    kinds = ["paper", "stamp", "shutter", "pen"]
    return [(float(t), kinds[i % len(kinds)], float(np.clip(rng.normal(0, 0.45), -0.9, 0.9)))
            for i, t in enumerate(times)]


def mix(narration, music, duration, sfx_per_min, voice_db=0.0, music_db=-6.0, sfx_db=-9.0,
        ambience_db=-12.0, shelf_db=8.0, low_cut=110.0):
    n = int(round(duration * SR))
    voice = fit(narration, n)
    score = widen(fit(music, n))
    cues = cue_list(duration, sfx_per_min)
    bed = place_sfx(n, cues)
    room = ambience(n, ambience_db)
    # the voice is centred, but a 12 ms wide reflection at low level keeps it from being a mono spike
    v = widen(voice, delay_ms=12.0, mix=0.18)
    mixdown = (v * (10 ** (voice_db / 20.0))
               + score * (10 ** (music_db / 20.0))
               + bed * (10 ** (sfx_db / 20.0))
               + room)
    out = shelf_eq(mixdown, low_cut=low_cut, shelf_db=shelf_db)
    peak = float(np.max(np.abs(out))) or 1.0
    if peak > 0.98:
        out *= 0.98 / peak
    return out, cues


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--narration", required=True)
    ap.add_argument("--music", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--duration", type=float, required=True)
    ap.add_argument("--sfx-per-min", type=float, default=20.0)
    ap.add_argument("--ambience-db", type=float, default=-12.0)
    ap.add_argument("--shelf-db", type=float, default=8.0)
    ap.add_argument("--low-cut", type=float, default=110.0)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    for p in (a.narration, a.music):
        if not os.path.exists(p):
            print(f"v6mix: no such file {p}")
            return 2
    out, cues = mix(decode(a.narration), decode(a.music), a.duration, a.sfx_per_min,
                    ambience_db=a.ambience_db, shelf_db=a.shelf_db, low_cut=a.low_cut)
    write(a.out, out)
    st = M.audio_stats(a.out)
    per_min = len(cues) / (a.duration / 60.0)
    if a.json:
        import json
        print(json.dumps({"out": a.out, "sfx_cues": len(cues), "sfx_per_min": per_min, **st}, indent=1))
    else:
        print(f"v6mix: {a.out}  {a.duration:.1f}s  {len(cues)} SFX = {per_min:.1f}/min")
        print(f"  stereo side energy {st['side_share']:.2f}% (gate >= 8%)")
        print(f"  >8 kHz {st['hi_share']:.2f}% (gate >= 2.5%)   <300 Hz {st['lo_share']:.2f}% (gate <= 42%)")
        print(f"  RMS {st['rms_db']:.1f} dBFS   peak {st['peak_db']:.1f} dBFS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
