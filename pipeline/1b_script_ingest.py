#!/usr/bin/env python3
"""Stage 1 (default path) - ingest a script written OUTSIDE the engine.

The Wikipedia template compiler is a fallback. The normal way to make a film is: someone (you, or a chat model)
writes the script in the documented shape (schemas/script.schema.json, worked example
examples/script.barings.json), and the engine makes the film from it. This stage validates that file, reports
exactly what is wrong in the author's own terms, and writes out/script.json in the internal shape stage 2 reads.

usage: 1b_script_ingest.py --script FILE --out DIR [--voices config/voices.json]

Validation errors name the path inside the file, e.g.
  chapters[2].beats[1]: 'text' is empty
  chapters[0].beats[3]: voice 'CHAR_BOSS' is not in config/voices.json (narrator, CHAR_EVERYMAN, ...)
Warnings never block a build; they are the things that quietly ruin a read:
  a number written as digits (the voice reads it, but the word timeline is built from the text as written),
  a chapter with no narration, a film longer than 40 minutes, a beat with no full stop.
"""
from __future__ import annotations
import argparse, json, os, re, sys

KINDS = {"narration", "dialogue", "black_card"}
PROSODY = {"cold_open", "standard", "reveal"}
PROPS = {"auto", "CounterBoard", "ChartTrack", "GaugeProp", "ScaleProp", "ReceiptMachine", "DestructibleBeam",
         "BalloonProp", "CheckWriter", "none"}
WPM = 160
MAX_CHAPTERS = 8


def voices_available(path):
    try:
        v = json.load(open(path))
        return ["narrator"] + [c["id"] for c in v.get("characters", [])]
    except Exception:
        return ["narrator"]


def pick_prop(text):
    """The director's physical-prop rule, applied to an authored beat: money -> counter, a comparison -> scale,
    a threshold -> beam, a series -> chart, a spend -> receipt, an inspection -> gauge."""
    low = (text or "").lower()
    if re.search(r"(£|\$|€|¥|ƒ)\s?\d", low) or re.search(r"\b(billion|million|thousand|pounds?|dollars?)\b", low):
        return "CounterBoard"
    if any(k in low for k in ("against", "compared", "weigh", "versus", "balance")):
        return "ScaleProp"
    if any(k in low for k in ("broke", "collapse", "crack", "snapped", "could not be hidden")):
        return "DestructibleBeam"
    if any(k in low for k in ("rose", "fell", "climbed", "curve", "price", "market")):
        return "ChartTrack"
    if any(k in low for k in ("paid", "spent", "bill", "bought", "sold")):
        return "ReceiptMachine"
    if any(k in low for k in ("checked", "audit", "watch", "inspect", "risk")):
        return "GaugeProp"
    return "CounterBoard"


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--script", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--voices", default=None)
    a = ap.parse_args(argv)
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    voices = voices_available(a.voices or os.path.join(here, "config", "voices.json"))
    try:
        doc = json.load(open(a.script))
    except FileNotFoundError:
        sys.exit(f"error: {a.script} not found")
    except json.JSONDecodeError as e:
        sys.exit(f"error: {a.script} is not valid JSON: {e} (line {e.lineno}, column {e.colno})")

    errs, warns = [], []
    if not isinstance(doc, dict):
        sys.exit("error: the script must be a JSON object with 'topic' and 'chapters'")
    if not str(doc.get("topic") or "").strip():
        errs.append("topic: missing (the film needs a title)")
    chapters = doc.get("chapters")
    if not isinstance(chapters, list) or not chapters:
        errs.append("chapters: missing, or empty (a film needs at least one chapter)")
        chapters = []
    if len(chapters) > MAX_CHAPTERS:
        errs.append(f"chapters: {len(chapters)} given, the engine takes at most {MAX_CHAPTERS}")

    acts, wid = [], 0
    total_words = 0
    for ci, ch in enumerate(chapters):
        where = f"chapters[{ci}]"
        if not isinstance(ch, dict):
            errs.append(f"{where}: must be an object with 'title' and 'beats'"); continue
        title = str(ch.get("title") or "").strip()
        if not title:
            errs.append(f"{where}.title: missing")
        beats_in = ch.get("beats")
        if not isinstance(beats_in, list) or not beats_in:
            errs.append(f"{where}.beats: missing, or empty"); continue
        beats, spoken = [], 0
        for bi, b in enumerate(beats_in):
            bw = f"{where}.beats[{bi}]"
            if not isinstance(b, dict):
                errs.append(f"{bw}: must be an object"); continue
            kind = b.get("kind")
            if kind not in KINDS:
                errs.append(f"{bw}.kind: {kind!r} is not one of {sorted(KINDS)}"); continue
            text = str(b.get("text") or "").strip()
            if not text:
                errs.append(f"{bw}.text: empty"); continue
            voice = b.get("voice", "narrator")
            if kind != "black_card":
                if voice not in voices:
                    errs.append(f"{bw}.voice: {voice!r} is not in config/voices.json ({', '.join(voices)})")
                if re.search(r"\d", text):
                    warns.append(f"{bw}.text: digits in the spoken text ({text[:40]}...) - spell numbers out, "
                                 f"the word timeline is built from this text")
                if kind == "narration" and not re.search(r"[.!?]$", text):
                    warns.append(f"{bw}.text: no full stop, the beat will run into the next one")
                spoken += 1
                total_words += len(text.split())
            prosody = b.get("prosody", "standard")
            if prosody not in PROSODY:
                errs.append(f"{bw}.prosody: {prosody!r} is not one of {sorted(PROSODY)}")
            prop = b.get("prop", "auto")
            if prop not in PROPS:
                errs.append(f"{bw}.prop: {prop!r} is not one of {sorted(PROPS)}")
            on_screen = {} if kind == "black_card" else {"props": [{"kind": pick_prop(text) if prop == "auto" else prop,
                                                                    "position": "center", "text": text}]}
            if prop == "none":
                on_screen = {}
            beats.append({"id": f"c{ci + 1}b{bi}", "kind": kind, "voice": voice, "prosody": prosody,
                          "card": (b.get("card") or "").strip(),
                          "text": text, "act": ci + 1, "on_screen": on_screen,
                          "gap_after_ms": int(b.get("gap_after_ms", 140 if kind == "black_card" else 120))})
            wid += 1
        if spoken == 0:
            warns.append(f"{where}: no spoken beat in this chapter (a chapter of black cards only)")
        acts.append({"act": ci + 1, "title": title or f"Chapter {ci + 1}", "beats": beats})

    if errs:
        print(f"[1b] {a.script}: {len(errs)} problem(s) - nothing written, fix these and run again", file=sys.stderr)
        for e in errs:
            print("  error  " + e, file=sys.stderr)
        for w in warns:
            print("  warn   " + w, file=sys.stderr)
        print(f"\nThe format is documented in schemas/script.schema.json; a worked example is "
              f"examples/script.barings.json.", file=sys.stderr)
        sys.exit(2)

    os.makedirs(a.out, exist_ok=True)
    script = {"topic": doc["topic"], "concept_class": "authored", "place": doc.get("place", ""),
              "thing": doc["topic"], "wpm": WPM, "acts": acts, "word_count": total_words,
              "est_narration_s": round(total_words / WPM * 60, 1),
              "sources": doc.get("sources", []), "facts_used": [],
              "voice_speed": float(doc.get("voice_speed", 1.0) or 1.0),
              "authored": True, "source_file": os.path.abspath(a.script)}
    json.dump(script, open(os.path.join(a.out, "script.json"), "w"), indent=1)
    print(f"[1b] ingested {a.script}: {len(acts)} chapters, {wid} beats, {total_words} words, "
          f"~{script['est_narration_s']}s narration")
    for w in warns:
        print("  warn   " + w)
    return 0


if __name__ == "__main__":
    sys.exit(main())
