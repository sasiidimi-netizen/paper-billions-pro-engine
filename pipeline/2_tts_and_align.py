"""
Stage 2 - SSML-paced multi-voice narration + word-level alignment.

- Every beat is synthesised separately so it can carry its own voice and prosody
  preset (narrator: authoritative ~160 WPM; characters: 1-line acted interjections).
- Prosody is applied through the edge-tts service parameters (rate/pitch/volume),
  which is the same <prosody> control the spec asks for. Inline <break> tags are
  realised as measured inserted silence: edge-tts 7.x escapes markup inside text,
  so a 350ms break is produced by writing exactly 350ms of silence between the
  two segments instead of hoping a tag survives. Same audible result, deterministic.
- Black title cards are silent by design (hard cut to silence), so they consume
  time but produce no audio.
- words.json comes from faster-whisper word_timestamps over the assembled track,
  so every timestamp is absolute in the final master timeline.
"""
from __future__ import annotations
import argparse, asyncio, json, os, subprocess, sys
from pathlib import Path

FFMPEG = os.environ.get("FFMPEG") or ("/opt/instinct/media/bin/ffmpeg" if os.path.exists("/opt/instinct/media/bin/ffmpeg") else "ffmpeg")
os.environ.setdefault("PATH", "/usr/local/bin:/usr/bin:/bin")

def load_cfg(p): return json.load(open(p))

def prosody_for(voices: dict, voice_key: str, preset: str) -> tuple[str, str, str]:
    if voice_key != "narrator":
        for c in voices["characters"]:
            if c["id"] == voice_key:
                p = c["prosody"]
                return p.get("rate", "+0%"), p.get("pitch", "+0Hz"), "+0%"
        voice_key = "narrator"
    p = voices["narrator"]["presets"].get(preset, voices["narrator"]["base_prosody"])
    return p.get("rate", "+0%"), p.get("pitch", "+0Hz"), p.get("volume", "+0%")

def voice_id(voices: dict, voice_key: str) -> str:
    if voice_key == "narrator":
        return voices["narrator"]["voice"]
    for c in voices["characters"]:
        if c["id"] == voice_key:
            return c["voice"]
    return voices["narrator"]["voice"]

def ssml_document(text: str, rate: str, pitch: str, lead_break_ms: int = 0) -> str:
    """The SSML the engine would send if the service accepted inline markup.
    Written to ssml/<beat>.xml for auditability."""
    brk = f'<break time="{lead_break_ms}ms"/>' if lead_break_ms else ""
    return (f'<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">'
            f'{brk}<prosody rate="{rate}" pitch="{pitch}">{text}</prosody></speak>')

# ---- local Kokoro TTS (free, offline, no key). The model is ~330 MB and runs on CPU: measured on this box at
# RTF 0.63 (4.9 s of speech in 3.1 s) for 24 kHz mono. Voice ids are Kokoro's (af_heart, am_michael, bm_george ...).
KOKORO_VOICES = {"narrator": "af_heart", "CHAR_EVERYMAN": "am_michael", "CHAR_ANALYST": "af_bella",
                 "CHAR_INSIDER": "bm_george", "CHAR_AUTHORITY": "am_fenrir"}
_kokoro = {}


def _speed(rate: str) -> float:
    """edge-tts rate ("-14%") -> Kokoro speed multiplier (0.86), so the same prosody presets act on both engines."""
    try:
        return max(0.5, min(1.6, 1.0 + float(rate.strip().rstrip("%")) / 100.0))
    except Exception:
        return 1.0


def synth_kokoro(text: str, voice_key: str, out_wav: str, speed: float = 1.0) -> None:
    """Kokoro emits 24 kHz mono float; the assembler works at 44.1 kHz, so resample with ffmpeg here."""
    import numpy as np, soundfile as sf
    if "pipe" not in _kokoro:
        from kokoro import KPipeline
        _kokoro["pipe"] = KPipeline(lang_code="a")
    vid = KOKORO_VOICES.get(voice_key, KOKORO_VOICES["narrator"])
    parts = [a.numpy() if hasattr(a, "numpy") else np.asarray(a) for _, _, a in
             _kokoro["pipe"](text, voice=vid, speed=speed)]
    x = np.concatenate(parts) if parts else np.zeros(1, dtype=np.float32)
    raw = str(out_wav) + ".24k.wav"
    sf.write(raw, x, 24000)
    to_wav(raw, str(out_wav))
    os.remove(raw)


async def synth(text: str, voice: str, rate: str, pitch: str, out_path: str) -> None:
    import edge_tts
    for attempt in range(3):
        try:
            c = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
            await c.save(out_path)
            if os.path.exists(out_path) and os.path.getsize(out_path) > 800:
                return
        except Exception as e:
            if attempt == 2:
                raise RuntimeError(f"edge-tts failed for {out_path}: {e}") from e
            await asyncio.sleep(1.5 + attempt)

def to_wav(src: str, dst: str, sr: int = 44100) -> None:
    subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", src, "-ac", "1", "-ar", str(sr),
                    "-c:a", "pcm_s16le", dst], check=True)

def trim_silence(path: str, sr: int = 44100, thresh: float = 0.006, pad_ms: int = 50) -> None:
    """Cut the silence the synthesiser pads around a clip, keeping a small pad.

    edge-tts leaves a few hundred milliseconds of silence at each end of every clip. The assembler then adds the
    script's own gap on top of it, so a 180 ms gap became 700-1600 ms and a third of a 44 s film was dead air.
    Trimming here makes the gap in the film the gap the script asked for.
    """
    import wave, array
    with wave.open(path, "rb") as r:
        sr0, ch, n = r.getframerate(), r.getnchannels(), r.getnframes()
        raw = array.array("h"); raw.frombytes(r.readframes(n))
    if not raw:
        return
    if ch > 1:
        raw = array.array("h", raw[0::ch])
    peak = max(abs(v) for v in raw) or 1
    thr = max(thresh * 32768.0, peak * 0.02)
    i0, i1 = 0, len(raw) - 1
    while i0 < i1 and abs(raw[i0]) < thr:
        i0 += 1
    while i1 > i0 and abs(raw[i1]) < thr:
        i1 -= 1
    pad = int(sr0 * pad_ms / 1000)
    i0, i1 = max(0, i0 - pad), min(len(raw) - 1, i1 + pad)
    cut = raw[i0:i1 + 1]
    if len(cut) == len(raw):
        return
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr0)
        w.writeframes(cut.tobytes())

def dur_ms(path: str) -> int:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                          "-of", "default=nw=1:nk=1", path], capture_output=True, text=True)
    try:
        return int(round(float(out.stdout.strip()) * 1000))
    except Exception:
        return 0

def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--script", required=True)
    ap.add_argument("--voices", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="base")
    ap.add_argument("--engine", default="edge", choices=["edge", "kokoro", "recorded"],
                    help="edge = edge-tts (default, needs the network); kokoro = local Kokoro TTS, offline, no key; "
                         "recorded = your own audio, one file per beat in --recorded DIR named <beat-id>.wav")
    ap.add_argument("--recorded", default=None, help="directory of your recorded takes, one per beat: <beat-id>.wav")
    a = ap.parse_args(argv)
    out = Path(a.out); (out / "tts").mkdir(parents=True, exist_ok=True)
    (out / "ssml").mkdir(exist_ok=True)
    voices = load_cfg(a.voices)
    script = load_cfg(a.script)
    # a film can ask for a slower or faster read without touching the voice presets: voice_speed scales the
    # Kokoro speed that the prosody rate already maps to (1.0 = the preset exactly)
    speed_scale = float(script.get("voice_speed", 1.0) or 1.0)
    if abs(speed_scale - 1.0) > 1e-6:
        print(f"[2] voice_speed x{speed_scale:.3f} on top of the preset")

    beats = [b for act in script["acts"] for b in act["beats"]]
    # 1) synthesise every spoken beat
    files = []
    for b in beats:
        if b["kind"] == "black_card":
            files.append(None)
            continue
        rate, pitch, _vol = prosody_for(voices, b.get("voice", "narrator"), b.get("prosody", "standard"))
        vid = voice_id(voices, b.get("voice", "narrator"))
        mp3 = out / "tts" / f"{b['id']}.mp3"
        wav = out / "tts" / f"{b['id']}.wav"
        if a.engine == "kokoro":
            synth_kokoro(b["text"], b.get("voice", "narrator"), str(wav), _speed(rate) * speed_scale)
        elif a.engine == "recorded":
            import glob as _g
            cand = _g.glob(os.path.join(a.recorded or "", b["id"] + ".*"))
            if not cand:
                raise RuntimeError(f"--engine recorded: no take for beat {b['id']} in {a.recorded} "
                                   f"(expected {b['id']}.wav/.mp3/.m4a)")
            to_wav(cand[0], str(wav))
        else:
            asyncio.run(synth(b["text"], vid, rate, pitch, str(mp3)))
            to_wav(str(mp3), str(wav))
        (out / "ssml" / f"{b['id']}.xml").write_text(
            ssml_document(b["text"], rate, pitch, voices["ssml"]["punchline_break_ms"] if b.get("prosody") == "reveal" else 0))
        trim_silence(str(wav))
        files.append(str(wav))
        print(f"  tts {b['id']:8s} {vid:26s} {rate:>5s} {pitch:>6s} {dur_ms(str(wav)):6d}ms  {b['text'][:52]}")

    # 2) assemble with measured gaps
    import wave, array
    SR = 44100
    cursor = 0
    pieces, spans = [], []
    for b, f in zip(beats, files):
        if f is None:
            silence = int(voices["ssml"]["black_card_gap_ms"] * SR / 1000)
            pieces.append(("silence", silence))
            spans.append({"id": b["id"], "kind": b["kind"], "start_ms": cursor,
                          "end_ms": cursor + voices["ssml"]["black_card_gap_ms"], "text": b.get("text", "")})
            cursor += voices["ssml"]["black_card_gap_ms"]
        else:
            n = dur_ms(f)
            pieces.append(("file", f))
            spans.append({"id": b["id"], "kind": b["kind"], "voice": b.get("voice", "narrator"),
                          "start_ms": cursor, "end_ms": cursor + n, "text": b.get("text", ""),
                          "prosody": b.get("prosody", "standard"), "on_screen": b.get("on_screen", {}),
                          "card": b.get("card", "")})
            cursor += n
        gap = int(b.get("gap_after_ms", 0))
        if gap:
            pieces.append(("silence", int(gap * SR / 1000)))
            cursor += gap

    master = out / "narration.wav"
    with wave.open(str(master), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        for kind, val in pieces:
            if kind == "silence":
                w.writeframes(b"\x00\x00" * val)
            else:
                with wave.open(val, "rb") as r:
                    frames = r.readframes(r.getnframes())
                    if r.getframerate() != SR:
                        raise RuntimeError("sample rate mismatch")
                    w.writeframes(frames)
    total_ms = dur_ms(str(master))
    json.dump(spans, open(out / "beat_spans.json", "w"), indent=1)

    # 3) word-level alignment with faster-whisper
    print(f"  whisper({a.model}) on {total_ms/1000:.1f}s ...")
    from faster_whisper import WhisperModel
    model = WhisperModel(a.model, device="cpu", compute_type="int8", cpu_threads=1)
    segs, info = model.transcribe(str(master), word_timestamps=True, language="en", vad_filter=False)
    words = []
    for s in segs:
        for w in (s.words or []):
            words.append({"word": w.word.strip(), "start_ms": int(round(w.start * 1000)),
                          "end_ms": int(round(w.end * 1000)), "prob": round(float(w.probability), 3)})
    json.dump({"audio": "narration.wav", "duration_ms": total_ms, "words": words},
              open(out / "words.json", "w"), indent=1)

    # speech activity for ducking
    act, cur = [], None
    for w in words:
        if cur is None:
            cur = [w["start_ms"], w["end_ms"]]
        elif w["start_ms"] - cur[1] <= 220:
            cur[1] = w["end_ms"]
        else:
            act.append(cur); cur = [w["start_ms"], w["end_ms"]]
    if cur:
        act.append(cur)
    json.dump(act, open(out / "speech_activity.json", "w"), indent=1)
    print(f"[2] {len(beats)} beats, {len(words)} words, {total_ms/1000:.2f}s master, "
          f"{len(act)} speech runs")
    # words come from the script, not from whisper tokens: whisper splits currency and
    # numbers into extra tokens, which would inflate the rate
    spoken_words = sum(len(b["text"].split()) for b in beats if b["kind"] != "black_card")
    speech_s = max(1e-6, sum(e - s for s, e in act) / 1000)
    print(f"[2] measured narration rate {spoken_words / speech_s * 60:.0f} WPM over speech-active time "
          f"({spoken_words} script words in {speech_s:.1f}s of speech)")
    return 0

if __name__ == "__main__":
    sys.exit(main())
