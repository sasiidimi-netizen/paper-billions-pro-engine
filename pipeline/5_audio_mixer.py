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

    narration = read_wav(os.path.join(a.work, "narration.wav"))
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
    write_wav(os.path.join(a.work, "music.wav"), music)

    # sfx
    mix = narration.copy() * db(-1.0)
    cache = {}
    sfx_matched = 0
    for cue in tl["sfx"]:
        default = os.path.join(a.assets, "sfx", cue["file"])
        f = pick_sfx(sfx_idx, cue, default, real_map)
        if not os.path.exists(f):
            continue
        if f != default:
            sfx_matched += 1
        if f not in cache:
            cache[f] = load_audio(f)
        s = int(cue["t_ms"] * SR / 1000)
        if s >= n:
            continue
        smp = cache[f] * db(cue["db"])
        e = min(n, s + len(smp))
        mix[s:e] += smp[:e - s]
    mix += music

    peak = float(np.abs(mix).max())
    if peak > 0.99:
        mix *= 0.99 / peak
    raw = os.path.join(a.work, "master_pre.wav")
    write_wav(raw, mix)
    before = measure_lufs(raw)

    master = os.path.join(a.work, "master_audio.wav")
    subprocess.run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", raw,
                    "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(SR), "-ac", "1",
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
                        "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", tmp], check=True)
        os.replace(tmp, master)
        after = measure_lufs(master)
    report = {"duration_ms": total_ms, "sfx_cues": len(tl["sfx"]),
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
    print(f"[5] {report['sfx_cues']} sfx cues, {report['silence_windows']} silence windows, "
          f"speech {report['speech_ratio']*100:.0f}% of runtime")
    print(f"[5] loudness: before {before.get('input_i','?')} LUFS -> after {after.get('input_i','?')} LUFS "
          f"(TP {after.get('input_tp','?')} dB)")
    return 0

if __name__ == "__main__":
    sys.exit(main())
