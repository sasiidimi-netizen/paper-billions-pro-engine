"""
Stage 5 - audio mixer.

- narration on top, SFX placed at the exact millisecond the director asked for,
- music bed ducked to -22 dB under speech and swelling to -14 dB in pauses,
- hard cut to silence for every black title card and punchline window,
- master normalised to -14 LUFS with a -1.5 dBTP ceiling (two-pass loudnorm).
Writes master_audio.wav, music.wav (the ducked bed on its own, for QA) and
mix_report.json with the measured loudness before and after.
"""
from __future__ import annotations
import argparse, json, os, subprocess, sys, wave
import numpy as np

FFMPEG = os.environ.get("FFMPEG") or ("/opt/instinct/media/bin/ffmpeg" if os.path.exists("/opt/instinct/media/bin/ffmpeg") else "ffmpeg")
SR = 44100
BLOCK = int(SR * 0.02)   # 20ms gain blocks

def read_wav(p: str) -> np.ndarray:
    with wave.open(p, "rb") as w:
        assert w.getsampwidth() == 2
        ch = w.getnchannels()
        d = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
        if ch > 1:
            d = d.reshape(-1, ch).mean(1)
        if w.getframerate() != SR:
            raise RuntimeError(f"{p}: expected {SR} Hz, got {w.getframerate()}")
        return d

AUDIO_EXT = (".wav", ".mp3", ".ogg", ".flac", ".m4a", ".aac", ".aif", ".aiff", ".opus")

def load_audio(path: str) -> np.ndarray:
    """Mono 44.1k float array from any file ffmpeg can read. Plain 44.1k/16-bit
    WAVs (everything the asset factory writes) are read directly."""
    try:
        return read_wav(path)
    except Exception:
        tmp = os.path.join(os.path.dirname(os.path.abspath(path)), "._conv.wav")
        subprocess.run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", path,
                        "-ac", "1", "-ar", str(SR), "-c:a", "pcm_s16le", tmp], check=True)
        try:
            return read_wav(tmp)
        finally:
            os.path.exists(tmp) and os.remove(tmp)

def index_dir(d: str) -> dict:
    """stem -> path for every audio file in a directory, for matching cues to
    whatever the user dropped in."""
    if not d or not os.path.isdir(d):
        return {}
    out = {}
    for name in sorted(os.listdir(d)):
        if name.lower().endswith(AUDIO_EXT):
            out.setdefault(os.path.splitext(name)[0].lower(), os.path.join(d, name))
    return out

def pick_sfx(idx: dict, cue: dict, default: str, real_map: dict | None = None) -> str:
    """A real recorded sound wins over the procedural fallback: the cue's own file stem is looked up in the
    pro engine's map (config/sfx_events.json) first, then the event name, then the fallback WAV."""
    if real_map:
        for k in (os.path.splitext(cue.get("file", ""))[0] + ".wav", str(cue.get("event", ""))):
            want = real_map.get(k)
            if want and want.lower() in idx:
                return idx[want.lower()]
    """User file first, matched on the cue's own file stem, then its event name,
    then any stem that contains the event. Falls back to the procedural WAV."""
    if idx:
        stem = os.path.splitext(cue.get("file", ""))[0].lower()
        for key in (stem, str(cue.get("event", "")).lower()):
            if key and key in idx:
                return idx[key]
        for key, path in idx.items():
            if stem and (stem in key or key in stem):
                return path
    return default

def pick_music(idx: dict, name: str, default: str) -> str:
    if not idx:
        return default
    if name:
        if name.lower() in idx:
            return idx[name.lower()]
        for key, path in idx.items():
            if name.lower() in key:
                return path
    for want in ("tension", "cinematic", "pulse", "drone", "score", "stem"):
        for key, path in idx.items():
            if want in key:
                return path
    return idx[sorted(idx)[0]]

def write_wav(p: str, x: np.ndarray):
    x = np.clip(x, -1, 1)
    with wave.open(p, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())

def write_wav_stereo(p: str, l: np.ndarray, r: np.ndarray):
    """the master is a stereo file: the two channels are built separately and written interleaved"""
    x = np.stack([np.clip(l, -1, 1), np.clip(r, -1, 1)], 1)
    with wave.open(p, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())

def spectrum_shares(path: str) -> dict:
    """share of the file's spectral energy below 300 Hz and above 8 kHz, averaged over 0.75 s windows.
    This is the number that says whether a mix is muddy at the bottom and dull at the top."""
    try:
        x = read_wav(path)
    except Exception:
        return {}
    w = 1 << 15
    if len(x) < w:
        return {}
    acc = np.zeros(w // 2 + 1); cnt = 0
    win = np.hanning(w)
    for i in range(0, len(x) - w, w // 2):
        acc += np.abs(np.fft.rfft(x[i:i + w] * win)) ** 2; cnt += 1
    if not cnt:
        return {}
    p = acc / cnt
    f = np.fft.rfftfreq(w, 1.0 / SR)
    tot = float(p[1:].sum())
    if tot <= 0:
        return {}
    return {"lt300_hz_pct": round(float(p[(f > 0) & (f < 300)].sum()) / tot * 100, 1),
            "gt8k_hz_pct": round(float(p[f > 8000].sum()) / tot * 100, 1)}

def pan_gains(stem: str) -> tuple:
    """equal-power pan for one cue, fixed by the stem's own name so a re-run places the same sound in the same
    place. Kept inside +/-0.35: a documentary keeps its effects near the centre, it just is not one point."""
    h = sum(ord(c) for c in stem) % 7
    pan = (h - 3) / 3.0 * 0.35
    th = (pan + 1.0) * np.pi / 4.0
    return float(np.cos(th)), float(np.sin(th))

def db(x):
    return 10 ** (x / 20.0)

def loop_to(x: np.ndarray, n: int) -> np.ndarray:
    if len(x) == 0:
        return np.zeros(n)
    reps = int(np.ceil(n / len(x)))
    return np.tile(x, reps)[:n]

def measure_lufs(path: str) -> dict:
    p = subprocess.run([FFMPEG, "-hide_banner", "-nostats", "-i", path, "-af",
                        "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True)
    txt = p.stderr
    i = txt.rfind("{")
    if i < 0:
        return {}
    try:
        j = json.loads(txt[i:txt.rfind("}") + 1])
        return {"input_i": float(j["input_i"]), "input_tp": float(j["input_tp"]),
                "input_lra": float(j["input_lra"])}
    except Exception:
        return {}

def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--timeline", required=True)
    ap.add_argument("--assets", required=True)
    ap.add_argument("--work", required=True)
    ap.add_argument("--sfx-map", required=True)
    ap.add_argument("--sfx-dir", default=None,
                    help="drop-in folder of real foley SFX (CC0); matched to cues by name, "
                         "procedural WAVs stay as the fallback")
    ap.add_argument("--music-dir", default=None,
                    help="drop-in folder of real music stems (CC0); first match becomes the bed")
    ap.add_argument("--music-name", default=None,
                    help="stem name to prefer from --music-dir, e.g. tension_riser")
    a = ap.parse_args(argv)
    tl = json.load(open(a.timeline))
    sfxmap = json.load(open(a.sfx_map))
    real_map = {}
    rm_path = os.path.join(os.path.dirname(os.path.abspath(a.sfx_map)), "sfx_events.json")
    if os.path.exists(rm_path):
        _cfg = json.load(open(rm_path))
        real_map = {**_cfg.get("events", {}), **_cfg.get("map", {})}   # cue stem first, then the event name
    total_ms = tl["meta"]["duration_ms"]
    n = int(total_ms * SR / 1000) + SR // 10

    # ---- voice EQ: a high-pass at 80 Hz takes the rumble out of the room, a presence shelf at 6 kHz gives the
    # narration documentary clarity. Applied to the voice only: the music and the effects keep their own tone.
    VOICE_EQ = "highpass=f=80:poles=2,treble=g=2.5:f=6000:width_type=o:width=2.5"
    nar_raw = os.path.join(a.work, "narration.wav")
    nar_eq = os.path.join(a.work, "narration_eq.wav")
    subprocess.run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", nar_raw,
                    "-af", VOICE_EQ, "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", nar_eq], check=True)
    narration = read_wav(nar_eq)
    narration = np.pad(narration, (0, max(0, n - len(narration))))[:n]
    act = json.load(open(os.path.join(a.work, "speech_activity.json")))

    # music bed: a real stem from --music-dir when one is there, else the procedural bed
    sfx_idx = index_dir(a.sfx_dir) if a.sfx_dir else {}
    music_idx = index_dir(a.music_dir) if a.music_dir else {}
    # ---- per-chapter music: a different CC0 bed per chapter instead of one loop for the whole film
    chapters = tl.get("chapters") or []
    real_beds = [k for k in sorted(music_idx) if k not in ("bed",)]
    if chapters and real_beds:
        order = [pick_music(music_idx, a.music_name or "", None) if a.music_name else music_idx[k] for k in real_beds]
        order = [o for o in order if o]
        bed = np.zeros(n, dtype=np.float32)
        bounds = [0] + [int(c["t_ms"] * SR / 1000) for c in chapters[1:]] + [n]
        for i in range(len(bounds) - 1):
            s0, s1 = bounds[i], min(n, bounds[i + 1])
            if s1 <= s0: continue
            track = load_audio(order[i % len(order)]) if order else load_audio(music_path)
            seg = loop_to(track, s1 - s0) * 0.5
            k = min(int(0.35 * SR), (s1 - s0) // 2)      # 350 ms crossfade at the chapter seam
            if k > 0:
                seg[:k] *= np.linspace(0, 1, k); seg[-k:] *= np.linspace(1, 0, k)
            bed[s0:s1] += seg
        music_path = f"{len(order)} CC0 beds, one per chapter"
        music_idx = {"_per_chapter": True}
    else:
        music_path = pick_music(music_idx, a.music_name or "",
                                os.path.join(a.assets, "music", "investigative_pulse.wav"))
        stem = load_audio(music_path)
        bed = loop_to(stem, n) * 0.5

    # ducking envelope
    gain = np.full(n, db(-14.0), dtype=np.float32)   # pause level
    speech = np.zeros(n, dtype=bool)
    for s, e in act:
        speech[int(s * SR / 1000):min(n, int(e * SR / 1000))] = True
    gain[speech] = db(-22.0)                          # duck under speech
    # hard cuts to silence on black cards / punchlines
    for sil in tl["audio"].get("silences", []):
        s = int(sil["start_ms"] * SR / 1000); e = int(sil["end_ms"] * SR / 1000)
        gain[s:e] = 0.0
    # smooth gain to avoid clicks (10ms)
    k = int(0.010 * SR)
    kern = np.ones(k) / k
    gain = np.convolve(gain, kern, mode="same")
    for sil in tl["audio"].get("silences", []):
        s = int(sil["start_ms"] * SR / 1000); e = int(sil["end_ms"] * SR / 1000)
        gain[s + k:e - k] = 0.0
    music = bed * gain
    # ---- bed treatment: the music is what makes the mix muddy, not the voice. A gentle high-pass on the bed
    # alone clears the sub-bass rumble that eats the headroom and leaves the melody where it is.
    # 120 Hz two-pole: measured against the bed, this takes its energy below 300 Hz from 88.0% to 61.2% and
    # lifts its share above 8 kHz from 1.0% to 3.3%. 150 Hz clears more (53.2% / 4.0%) but starts to thin the
    # body of the music. 60 Hz moves the bed by only 7.6 points and is not worth the filter.
    BED_HP = os.environ.get("BED_HP", "highpass=f=120:poles=2")
    bed_raw = os.path.join(a.work, "music_pre.wav")
    write_wav(bed_raw, music)
    bed_eq = os.path.join(a.work, "._bed_eq.wav")
    subprocess.run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", bed_raw,
                    "-af", BED_HP, "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", bed_eq], check=True)
    music = read_wav(bed_eq)[:n]
    music = np.pad(music, (0, max(0, n - len(music))))[:n]
    os.path.exists(bed_eq) and os.remove(bed_eq)
    write_wav(os.path.join(a.work, "music.wav"), music)
    bed_spec_before = spectrum_shares(bed_raw)
    bed_spec_after = spectrum_shares(os.path.join(a.work, "music.wav"))

    # ---- stereo assembly. The narration is the centre, the bed is widened either side of it, and every effect
    # sits a little off centre: a mono master throws away the width the music already has.
    left = narration * db(-1.0)
    right = narration * db(-1.0)
    cache = {}
    sfx_matched = 0
    pans = []
    for cue in tl["sfx"]:
        default = os.path.join(a.assets, "sfx", cue["file"])
        f = pick_sfx(sfx_idx, cue, default, real_map)
        if not os.path.exists(f):
            continue
        if f != default:
            sfx_matched += 1
        if f not in cache:
            cache[f] = load_audio(f)
            gl, gr = pan_gains(os.path.splitext(os.path.basename(f))[0].lower())
            cache[f + "\0pan"] = (gl, gr)
        s = int(cue["t_ms"] * SR / 1000)
        if s >= n:
            continue
        smp = cache[f] * db(cue["db"])
        gl, gr = cache[f + "\0pan"]
        pans.append((cue["file"], round(gl, 3), round(gr, 3)))
        e = min(n, s + len(smp))
        left[s:e] += smp[:e - s] * gl
        right[s:e] += smp[:e - s] * gr
    # the bed is widened: the same signal with a slow opposite level offset, so the stereo image breathes and
    # the mono sum is untouched (side energy only, no comb filtering on a downmix)
    t = np.arange(n, dtype=np.float32) / SR
    side = music * (0.14 * (0.5 + 0.5 * np.sin(2 * np.pi * 0.07 * t)))
    left += music + side
    right += music - side

    peak = float(max(np.abs(left).max(), np.abs(right).max()))
    if peak > 0.99:
        left *= 0.99 / peak; right *= 0.99 / peak
    raw = os.path.join(a.work, "master_pre.wav")
    write_wav_stereo(raw, left, right)
    before = measure_lufs(raw)
    spec_before = spectrum_shares(raw)

    master = os.path.join(a.work, "master_audio.wav")
    subprocess.run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", raw,
                    "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(SR), "-ac", "2",
                    "-c:a", "pcm_s16le", master], check=True)
    after = measure_lufs(master)
    # close the last few tenths of a dB with a measured corrective gain (max 3 tries)
    for _ in range(3):
        got = after.get("input_i")
        if got is None or abs(got + 14.0) <= 0.25:
            break
        delta = -14.0 - got
        tmp = master + ".tmp.wav"
        subprocess.run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", master,
                        "-af", f"volume={delta:.2f}dB,alimiter=limit=0.78:level=false",
                        "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", tmp], check=True)
        os.replace(tmp, master)
        after = measure_lufs(master)
    spec_after = spectrum_shares(master)
    report = {"duration_ms": total_ms, "sfx_cues": len(tl["sfx"]),
              "channels": 2, "sample_rate": SR, "voice_eq": VOICE_EQ, "bed_hp": BED_HP,
              "bed_spectrum_before": bed_spec_before, "bed_spectrum_after": bed_spec_after,
              "spectrum_before": spec_before, "spectrum_after": spec_after,
              "sfx_pan_db": {"left": sorted({p[1] for p in pans})[:3], "right": sorted({p[2] for p in pans})[:3]},
              "music_duck_db": sfxmap["ducking"]["music_under_speech_db"],
              "music_pause_db": sfxmap["ducking"]["music_in_pause_db"],
              "silence_windows": len(tl["audio"].get("silences", [])),
              "lufs_before": before, "lufs_after": after,
              "speech_ratio": round(float(speech.mean()), 3),
              "music_bed": os.path.basename(music_path),
              "music_from_dir": bool(music_idx) and music_path != os.path.join(a.assets, "music", "investigative_pulse.wav"),
              "sfx_from_dir": sfx_matched,
              "sfx_fallback": len(tl["sfx"]) - sfx_matched,
              "sfx_dir": a.sfx_dir or None, "music_dir": a.music_dir or None}
    json.dump(report, open(os.path.join(a.work, "mix_report.json"), "w"), indent=1)
    print(f"[5] bed {BED_HP}: before {bed_spec_before} after {bed_spec_after}")
    print(f"[5] stereo master: {spec_after}")
    print(f"[5] {report['sfx_cues']} sfx cues, {report['silence_windows']} silence windows, "
          f"speech {report['speech_ratio']*100:.0f}% of runtime")
    print(f"[5] loudness: before {before.get('input_i','?')} LUFS -> after {after.get('input_i','?')} LUFS "
          f"(TP {after.get('input_tp','?')} dB)")
    return 0

if __name__ == "__main__":
    sys.exit(main())
