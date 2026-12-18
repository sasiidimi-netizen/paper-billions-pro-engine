#!/usr/bin/env python3
"""word_track.py <project> --text "..." [--speaker dot] [--voice en-US-AndrewNeural] [--start 0.6] [--fps 24]

Speak one line with edge-tts, keep its real word boundaries, and write the two files the engine reads:
  out/timeline/voice.json   lines with start/end and per-word, per-character times
  out/timeline/visemes.json {lineId: {speaker, f0, shapes}} - one mouth shape per frame, keyed by LINE

  Keyed by line, not by speaker: a film has many lines and one speaker can say eight of them. A speaker-keyed file
  lip-syncs exactly one line and leaves the rest flat, which looks identical to a figure that is not speaking.

The mouth shapes come from the spelling rules in tools/visemes.py, so a vowel opens the mouth and a closure (m/b/p)
closes it, and a gap between words closes it too. No aligner is needed because edge-tts reports where every word starts.
"""
import argparse, asyncio, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from visemes import DIG, SINGLE  # the same spelling -> shape rules the shipped pack used

WEIGHT = {"a": 1.35, "e": 1.2, "i": 1.15, "o": 1.3, "u": 1.15, "y": 1.0, "m": 1.1, "n": 1.0, "l": 1.0, "r": 1.0,
          "s": 0.95, "f": 0.9, "h": 0.8, "t": 0.75, "d": 0.75, "k": 0.7, "p": 0.65, "b": 0.65, "g": 0.7, "c": 0.7}


def char_times(word, t0, t1):
    letters = [c for c in word]
    ws = [WEIGHT.get(c.lower(), 0.85) for c in letters]
    tot = sum(ws) or 1
    out, t = [], t0
    for c, w in zip(letters, ws):
        d = (t1 - t0) * w / tot
        out.append((c, round(t, 4), round(t + d, 4)))
        t += d
    return out


def shapes_for(chars):
    s = "".join(c for c, _, _ in chars).lower()
    out, i = [], 0
    while i < len(chars):
        c = s[i]
        if not c.isalpha():
            i += 1; continue
        if s[i:i + 3] == "igh":
            out.append(("D", chars[i][1], chars[i + 2][2])); i += 3; continue
        dg = s[i:i + 2]
        if dg in DIG and i + 1 < len(chars):
            out.append((DIG[dg], chars[i][1], chars[i + 1][2])); i += 2; continue
        if c == "e" and i == len(s.rstrip(".,?!\"'")) - 1 and i > 1:
            i += 1; continue
        out.append((SINGLE.get(c, "A"), chars[i][1], chars[i][2])); i += 1
    return out


async def speak(text, voice, out_mp3):
    import edge_tts
    words = []
    comm = edge_tts.Communicate(text, voice, boundary="WordBoundary")
    with open(out_mp3, "wb") as fh:
        async for ch in comm.stream():
            if ch["type"] == "audio":
                fh.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                words.append({"w": ch["text"], "t": ch["offset"] / 1e7, "d": ch["duration"] / 1e7})
    return words


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("project")
    ap.add_argument("--text", required=True)
    ap.add_argument("--speaker", default="dot")
    ap.add_argument("--line", default="L1", help="line id this track belongs to (the engine looks visemes up by line)")
    ap.add_argument("--voice", default="en-US-AndrewNeural")
    ap.add_argument("--start", type=float, default=0.6, help="when the line starts in the shot, seconds")
    ap.add_argument("--fps", type=int, default=24)
    a = ap.parse_args()
    os.makedirs(os.path.join(a.project, "out", "timeline"), exist_ok=True)
    mp3 = os.path.join(a.project, "out", "narration.mp3")
    words = asyncio.run(speak(a.text, a.voice, mp3))
    if not words:
        sys.exit("error: edge-tts returned no word boundaries")
    # characters inside each word, then mouth shapes from the spelling
    chars, shapes = [], []
    for w in words:
        t0, t1 = a.start + w["t"], a.start + w["t"] + w["d"]
        ct = char_times(w["w"], t0, t1)
        chars += [{"c": c, "start": s, "end": e} for c, s, e in ct]
        shapes += shapes_for(ct)
    end = a.start + max(w["t"] + w["d"] for w in words)
    line = {"id": a.line, "speaker": a.speaker, "text": a.text, "start": a.start, "end": round(end, 4),
            "words": [{"w": w["w"], "start": round(a.start + w["t"], 4), "end": round(a.start + w["t"] + w["d"], 4)} for w in words],
            "chars": chars}
    json.dump({"lines": [line]}, open(os.path.join(a.project, "out", "timeline", "voice.json"), "w"), indent=1)
    # one shape per frame, from the first frame of the line to a beat after it ends
    f0 = int(a.start * a.fps)
    f1 = int(end * a.fps) + 4
    seq = ["X"] * (f1 - f0)
    for shape, s, e in shapes:
        for f in range(int(s * a.fps), max(int(s * a.fps) + 1, int(e * a.fps))):
            i = f - f0
            if 0 <= i < len(seq):
                seq[i] = shape
    json.dump({a.line: {"speaker": a.speaker, "f0": f0, "shapes": seq}}, open(os.path.join(a.project, "out", "timeline", "visemes.json"), "w"), indent=1)
    counts = {}
    for s in seq: counts[s] = counts.get(s, 0) + 1
    print(f"line {a.line} ({a.speaker}) {a.start:.2f}-{end:.2f}s, {len(words)} words, {len(seq)} frames of mouth from {f0}, shapes {counts}")


if __name__ == "__main__":
    main()
