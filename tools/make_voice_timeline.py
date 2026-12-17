#!/usr/bin/env python3
"""make_voice_timeline.py <project> : the bridge between the Python narration and the three.js engine.

The engine wants out/timeline/voice.json: every spoken line with its absolute start/end in the master track, plus
per-WORD and per-CHARACTER times (words drive the cuts, characters drive the mouths). The Python side produces
out/narration.wav (edge-tts takes joined with measured gaps), out/beat_spans.json (one span per beat) and
out/words.json (faster-whisper word timestamps over the assembled master).

This tool buckets the whisper words into their beats by time, keeps the beat's own script text as the authority for
what was said (whisper mangles currency and numbers), and spreads each word's character times across its span in
proportion to the letters, weighted so vowels take longer than consonants. The mouth shapes come from those letters
plus the track's own loudness (tools/visemes.py), which is the same rule the shipped pack used on ElevenLabs
character timestamps.

Writes out/voice.wav (a copy of the narration the viseme and mix tools read) and out/timeline/voice.json.
"""
import json, os, re, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from common import Project, FF, die  # noqa: E402

# the director names voices; the engine names cast members, and a mouth only moves for a cast member it knows.
VOICE_TO_CAST = {"narrator": "narrator", "CHAR_EVERYMAN": "dot", "CHAR_ANALYST": "dot",
                 "CHAR_INSIDER": "tech", "CHAR_AUTHORITY": "gus"}

VOWELS = set("aeiouy")
# rough duration weights per character: a vowel is held, a stop is not
WEIGHT = {"a": 1.35, "e": 1.2, "i": 1.15, "o": 1.3, "u": 1.15, "y": 1.0, "m": 1.1, "n": 1.0, "l": 1.0, "r": 1.0,
          "s": 0.95, "f": 0.9, "h": 0.8, "t": 0.75, "d": 0.75, "k": 0.7, "p": 0.65, "b": 0.65, "g": 0.7, "c": 0.7}


def norm(w):
    return re.sub(r"[^a-z0-9']", "", w.lower())


def char_times(text, t0, t1):
    """[(char, start, end)] for one word, spread over its span."""
    if not text:
        return []
    ws = [WEIGHT.get(c.lower(), 1.0) for c in text]
    tot = sum(ws) or 1.0
    out, acc = [], 0.0
    for c, w in zip(text, ws):
        a = t0 + (t1 - t0) * acc / tot
        acc += w
        b = t0 + (t1 - t0) * acc / tot
        out.append({"c": c, "start": round(a, 3), "end": round(b, 3)})
    return out


def main():
    if len(sys.argv) < 2:
        die(__doc__)
    P = Project(sys.argv[1])
    spans = json.load(open(P.o("beat_spans.json")))
    words = json.load(open(P.o("words.json")))["words"]
    master = P.o("narration.wav")
    if not os.path.exists(master):
        die("no out/narration.wav: run pipeline/2_tts_and_align.py first")

    spoken = [s for s in spans if s.get("kind") != "black_card"]
    lines = []
    for sp in spoken:
        a, b = sp["start_ms"] / 1000.0, sp["end_ms"] / 1000.0
        # whisper words that fall inside this beat, clipped to it
        got = []
        for w in words:
            ws, we = w["start_ms"] / 1000.0, w["end_ms"] / 1000.0
            mid = (ws + we) / 2.0
            if a - 0.02 <= mid <= b + 0.02:
                got.append({"text": w["word"], "start": max(a, ws), "end": min(b, we)})
        if not got:
            # a beat whisper returned nothing for (very short interjection): spread the script words evenly
            toks = sp["text"].split()
            step = (b - a) / max(1, len(toks))
            got = [{"text": t, "start": a + i * step, "end": a + (i + 1) * step} for i, t in enumerate(toks)]
        # match whisper tokens to the script text so the engine's "@ws" lookups find the words the script wrote
        script_toks = sp["text"].split()
        if len(script_toks) == len(got):
            for g, t in zip(got, script_toks):
                g["text"] = t
        lines.append({
            "id": sp["id"], "speaker": VOICE_TO_CAST.get(sp.get("voice", "narrator"), "narrator"),
            "start": round(a, 3), "end": round(b, 3),
            "words": [{"text": g["text"], "start": round(g["start"], 3), "end": round(g["end"], 3)} for g in got],
            "chars": [c for g in got for c in char_times(g["text"], g["start"], g["end"])],
        })

    shutil.copyfile(master, P.o("voice.wav"))
    out = {"lines": lines}
    json.dump(out, open(os.path.join(P.tl, "voice.json"), "w"), indent=1)
    nw = sum(len(l["words"]) for l in lines)
    print(f"[voice] {len(lines)} lines, {nw} words, "
          f"{lines[-1]['end'] - lines[0]['start']:.2f}s -> out/timeline/voice.json")
    print(f"[voice] out/voice.wav <- out/narration.wav")
    return 0


if __name__ == "__main__":
    sys.exit(main())
