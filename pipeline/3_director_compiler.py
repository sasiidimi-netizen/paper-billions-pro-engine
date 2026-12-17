"""
Stage 3 - director compiler.

Turns beats + word timestamps into timeline.json: a strict shot list where every
cut, prop trigger, title card and SFX lands on a spoken word, no shot exceeds
4.0s (hook shots target 0.8-1.5s, measured from the reference), and the physical
prop rule is honoured per beat (competing numbers -> ScaleProp, threshold breach
-> DestructibleBeam, time series -> ChartTrack/Stage3DTrack, spend -> ReceiptMachine
or CheckWriter, counter -> CounterBoard, inspection -> GaugeProp).
"""
from __future__ import annotations
import argparse, json, math, sys

import os as _os
MAX_SHOT_MS = 4000
HOOK_SHOT_MS = int(_os.environ.get("PB_HOOK_MS", 1400))      # the open stays snappy, but not one-second snappy
TARGET_SHOT_MS = int(_os.environ.get("PB_TARGET_MS", 2200))  # ~27 cuts/min at this length
MIN_SHOT_MS = 1000
BOUND_FLOOR_MS = 950     # a boundary this soon after the last cut is still worth taking
SOFT_SHOT_MS = int(_os.environ.get("PB_SOFT_MS", 2600))   # a shot may run this long before a cut is forced
HOOK_SOFT_MS = int(_os.environ.get("PB_HOOK_SOFT_MS", 1600))
NOCUT_MS = int(_os.environ.get("PB_NOCUT_MS", 3600))   # ceiling for a stretch with no clause boundary   # nothing shorter than a second: the first cut must land in 1.0-2.4 s


def _move_schedule(n=100):
    """The reference's camera mix as a sequence that stays in ratio over any prefix: 50 push-ins,
    28 pans (14 lateral, 14 vertical drift), 14 static holds, 8 pull-backs. Each category is spread
    evenly across its own stride and the four are merged by position, so shot 5 and shot 90 both see
    the same mix. A lumpy schedule is what put two pull-backs in the first seventeen shots."""
    items = []
    for k, c in MOVE_WEIGHTS:
        for j in range(c):
            items.append(((j + 0.5) / c, k))
    items.sort()
    return [k for _, k in items]


MOVE_WEIGHTS = [("push_in", 50), ("pan_lr", 14), ("pan_ud", 14), ("static", 14), ("pull_back", 8)]
MOVE_SCHEDULE = _move_schedule()

STAGE_CYCLE = ["Stage25D", "Stage25D", "Stage3DTrack", "Stage25D", "SplitScreen3Col",
               "Stage25D", "Stage3DVault", "Stage25D"]
TRANS_CYCLE = ["cut", "WhipPan", "push_in", "NestedZoomOut", "WhipPan", "cut", "NestedZoomOut"]
ROOMS = ["office", "street", "vault", "screen", "dinner", "skyline"]

# What a beat is about decides the room. The old table sent any beat containing "he", "she" or "company" to
# dinner, so a business story played out in a restaurant; "screen" covers the online half of a modern one.
ROOM_BY_MEANING = [
    (("secret", "nobody", "hidden", "buried", "bank", "vault", "ledger", "bankrupt", "debt", "loss"), "vault"),
    (("crowd", "street", "queue", "everyone", "city", "people", "store", "stores", "shop", "shops",
      "customers", "traffic"), "street"),
    (("website", "online", "stream", "streaming", "app", "server", "servers", "data", "screen",
      "subscription", "subscriptions", "subscribers", "digital", "internet"), "screen"),
    (("price", "market", "number", "worth", "value", "record", "peak", "dollars", "million", "billion",
      "offer", "offered", "sold", "sell", "buy", "bought", "deal", "company", "companies", "business"), "office"),
    (("lord", "king", "duke", "minister", "dinner", "party", "married", "family", "supper"), "dinner"),
    (("end", "gone", "never", "again", "last", "after"), "skyline"),
]

def pick_room(text: str, prev_room, i: int) -> str:
    """A set is chosen by what the beat is about, not by a fixed cycle. A cycle
    repeats every five shots and reads as a loop; the reference motivates the set."""
    low = (text or "").lower()
    for keys, room in ROOM_BY_MEANING:
        if any(k in low for k in keys) and room != prev_room:
            return room
    for k in range(len(ROOMS)):
        room = ROOMS[(i + k) % len(ROOMS)]
        if room != prev_room:
            return room
    return ROOMS[i % len(ROOMS)]

def snap(ms, words, floor_ms):
    best, bestd = ms, 10 ** 9
    for w in words:
        d = abs(w["start_ms"] - ms)
        if d < bestd and w["start_ms"] > floor_ms:
            best, bestd = w["start_ms"], d
    return best


CLAUSE_MARKS = ".?!,;:"


def clause_bounds(words):
    """Every word start a cut may land on: the first word of the film, then the first word
    after a clause mark. editcheck measures cut-on-word against this same set, so the
    director aims at the targets the check measures instead of at any word boundary."""
    b = [words[0]["start_ms"]] if words else []
    for a, w in zip(words, words[1:]):
        if a["word"].rstrip()[-1:] in CLAUSE_MARKS:
            b.append(w["start_ms"])
    return sorted(set(b))


def nearest(bounds, ms, lo, hi):
    best = None
    for b in bounds:
        if b < lo or b > hi:
            continue
        if best is None or abs(b - ms) < abs(best - ms):
            best = b
    return best


def split_span(span, words, hook, bounds, tol_ms=None):
    """Cut a beat into shots that land on clause boundaries.

    Positions come from the boundaries that exist, not from an even split of the beat: the
    boundary nearest the target length wins, and when a stretch carries no boundary the shot
    runs longer (up to the soft cap, then the 4 s ceiling) instead of cutting mid-phrase. The
    hook is allowed a shorter cap so the open stays lively, but it still prefers a boundary,
    which is why cuts land on clause and sentence starts instead of on arbitrary words."""
    start, end = span["start_ms"], span["end_ms"]
    dur = end - start
    if dur <= MAX_SHOT_MS:
        return [(start, end)]
    target = HOOK_SHOT_MS if hook else TARGET_SHOT_MS
    soft = min(HOOK_SOFT_MS if hook else SOFT_SHOT_MS, MAX_SHOT_MS)
    cuts = [start]
    cur = start
    while end - cur > soft:
        hi = min(cur + soft, end - MIN_SHOT_MS)
        cands = [b for b in bounds if cur + MIN_SHOT_MS <= b <= hi]
        if not cands:
            cands = [b for b in bounds if cur + MIN_SHOT_MS <= b <= hi]
        if cands:
            b = min(cands, key=lambda x: (abs(x - (cur + target)), -x))
        else:
            hi2 = min(cur + max(soft, min(NOCUT_MS, MAX_SHOT_MS)), end - MIN_SHOT_MS)
            wide = [b for b in bounds if cur + BOUND_FLOOR_MS <= b <= hi2]
            if wide:
                b = max(wide)
            else:
                # no clause boundary within the 4 s ceiling: run the shot as long as the
                # ceiling allows and cut on a word start there, instead of adding a second
                # mid-phrase cut. Fewer arbitrary cuts is the point.
                b = snap(hi2, words, cur + MIN_SHOT_MS)
                if not (cur + MIN_SHOT_MS < b <= hi2):
                    b = hi2
        b = int(b)
        if len(cuts) == 1:
            # the opening cut must land at or after MIN_SHOT_MS: a clause boundary a few
            # milliseconds early still reads as on-word, so the shot is nudged, not moved
            b = max(b, cur + MIN_SHOT_MS)
        b = min(b, end - 300)
        if b <= cur + 400:
            break
        cuts.append(b)
        cur = b
    cuts.append(end)
    return [(cuts[i], cuts[i + 1]) for i in range(len(cuts) - 1) if cuts[i + 1] - cuts[i] > 300]


def short_label(text: str) -> str:
    """A prop caption is a label, not a sentence: keep the number or the first
    two words, never a full narration line."""
    import re as _re
    m = _re.search(r"(?:\$|£|€|¥|ƒ)\s?\d[\d,.]*\s?(?:billion|million|trillion|thousand)?|\d[\d,.]*\s?(?:guilders|dollars|%)", text)
    if m:
        return m.group(0)[:18]
    words = text.split()
    return " ".join(words[:2]).strip(".,").upper()[:18]

import beatnum as NUM

def throttle_sfx(sfx, chapters):
    """The film had 67 cues in 42.8 s, 1.57 a second: a tick on every cut, a shutter on every frame that moved.
    His spec: tick and shutter fire only on a major beat or a reveal, and no stem repeats inside 0.45 s of
    itself. Everything else is left alone, so the effects that mark real events still play."""
    ch_starts = {c["t_ms"] for c in chapters}
    out, last = [], {}
    for cue in sorted(sfx, key=lambda c: c["t_ms"]):
        stem = cue.get("file", "")
        if stem in ("tick.wav", "shutter.wav"):
            major = cue["t_ms"] in ch_starts or cue.get("event") in ("counter_land", "reveal", "chapter")
            if not major:
                continue
        prev = last.get(stem)
        if prev is not None and cue["t_ms"] - prev < 450:
            continue
        last[stem] = cue["t_ms"]
        out.append(cue)
    return out


DATA_PROPS = ("CounterBoard", "ChartTrack", "GaugeProp", "ReceiptMachine", "CheckWriter",
              "ScaleProp", "DestructibleBeam", "BalloonProp")


def prop_data(kind, text):
    """The numbers this beat actually says, bound to the prop.

    There is no placeholder and no label pool any more: a data prop either carries the beat's own
    number or it does not appear. That is the fix for "THE PRICE 73 -> 100" and for the canned
    captions ("THE CURVE", "THE PEAK", "ONE BAD DAY") that leaked into every film."""
    nums = NUM.parse(text)
    if not nums:
        return None
    return {"value": nums[0].value, "unit": nums[0].unit, "label": nums[0].text,
            "nums": [{"value": n.value, "unit": n.unit, "text": n.text, "noun": n.noun} for n in nums]}


def hook_words(text, lo=3, hi=6):
    """The short hook a black card carries: three to six words of the beat it belongs to.

    A card is a stamp, not a sentence: it says the beat's key phrase while the voice says the rest. It
    never stops mid-clause, because the cut is chosen here.
    """
    t = " ".join((text or "").split())
    if not t:
        return ""
    words = t.split()
    tail = {"the", "a", "an", "of", "to", "and", "in", "on", "that", "which", "had", "has", "have",
            "for", "with", "at", "by", "as", "its", "their", "his", "her", "it", "was", "were", "is",
            "own", "owns", "bought", "buy", "sold", "sell", "joined", "join", "poured", "pour", "stopped",
            "stop", "collected", "collect", "processed", "process", "goes", "go", "could", "can", "made",
            "make", "built", "build", "took", "take", "gave", "give", "said", "say", "kept", "keep"}
    best = ""
    for n in range(hi, lo - 1, -1):
        if n > len(words):
            continue
        cand = words[:n]
        while len(cand) > lo and cand[-1].lower().strip(",.;:") in tail:
            cand.pop()
        if len(cand) < lo:
            continue
        best = " ".join(cand)
        joined = " ".join(words[:n])
        j = joined.find(", ")
        if 0 < j <= 46 and len(joined[:j].split()) >= lo:
            best = joined[:j]
        break
    return best.rstrip(" ,.;:-")

def clip_words(text: str, limit: int) -> str:
    """Cut a caption at a word boundary. A hard character slice leaves the last
    word half-drawn on screen, which reads as a rendering fault, not a caption."""
    t = " ".join((text or "").split())
    if len(t) <= limit:
        return t
    cut = t[:limit].rsplit(" ", 1)[0].rstrip(" ,.;:-")
    tail = {"was", "is", "are", "were", "the", "a", "an", "of", "to", "and", "in", "on",
            "that", "which", "had", "has", "have", "for", "with", "at", "by", "as", "its"}
    words = cut.split()
    while len(words) > 2 and words[-1].lower().strip(",.;:") in tail:
        words.pop()
    out = " ".join(words) or t[:limit]
    # A card that stops mid-clause reads as a cut-off sentence ("...bought their milk at low"). If the sentence
    # breaks at a comma or colon inside the limit, end the card there instead: a whole clause, not a fragment.
    head = t[:len(out)]
    for mark in (", ", "; ", ": ", " - ", " -- "):
        j = head.rfind(mark)
        if j >= max(10, int(limit * 0.25)):
            return head[:j].rstrip(" ,.;:-")
    return out

def word_at(ms, words):
    for w in words:
        if w["start_ms"] >= ms:
            return w["word"]
    return ""

def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--script", required=True)
    ap.add_argument("--spans", required=True)
    ap.add_argument("--words", required=True)
    ap.add_argument("--tokens", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--demo", action="store_true")
    ap.add_argument("--res", default="1080p", choices=["1080p", "4k"])
    a = ap.parse_args(argv)

    script = json.load(open(a.script))
    spans = json.load(open(a.spans))
    wj = json.load(open(a.words))
    words = wj["words"]
    tokens = json.load(open(a.tokens))
    W, H = (1920, 1080) if a.res == "1080p" else (3840, 2160)
    fps = tokens["motion"]["fps"]
    total = wj["duration_ms"]
    if a.demo:
        total = min(total, 31500)

    BOUNDS = clause_bounds(words)
    shots, sfx, cards = [], [], []
    idx = 0
    cycle = 0
    prev_prop = None
    prev_room = None
    cast_i = 0
    CAST = ["CHAR_AUTHORITY", "CHAR_INSIDER", "CHAR_ANALYST"]
    FALLBACK = ["GaugeProp", "ReceiptMachine", "ChartTrack", "ScaleProp"]
    for sp in spans:
        if sp["start_ms"] >= total:
            break
        end_clip = min(sp["end_ms"], total)
        if sp["kind"] == "black_card":
            cards.append({"id": f"card{idx}", "text": sp["text"], "in_ms": sp["start_ms"],
                          "out_ms": end_clip, "style": "brush"})
            shots.append({"id": f"s{idx:03d}", "start_ms": sp["start_ms"], "end_ms": end_clip,
                          "act": 1, "stage": "BlackTitleCard", "room": "none",
                          "transition": "BlackTitleCard",
                          "camera": {"move": "static", "scale": 1.0},
                          "subtitle": sp["text"], "props": [], "overlays": [], "characters": []})
            sfx.append({"t_ms": sp["start_ms"], "file": "thud_slam.wav", "db": -8.0, "event": "black_card"})
            idx += 1
            continue
        act = 1
        chapter_title = script["acts"][0].get("title", "")
        for x in script["acts"]:
            if any(b["id"] == sp["id"] for b in x["beats"]):
                act = x["act"]
                chapter_title = x.get("title", "")
        hook = act == 1
        for (s0, s1) in split_span(sp, words, hook, BOUNDS):
            if s0 >= total:
                break
            s1 = min(s1, total)
            stage = STAGE_CYCLE[cycle % len(STAGE_CYCLE)]
            trans = "cut" if idx == 0 else TRANS_CYCLE[cycle % len(TRANS_CYCLE)]
            if hook and idx > 0:
                trans = "WhipPan" if cycle % 3 == 1 else "cut"
            room = pick_room(sp.get("text", ""), prev_room, idx)
            props = []
            hints = list((sp.get("on_screen") or {}).get("props", []))
            # never repeat the same prop in two consecutive shots
            if hints and hints[0]["kind"] == prev_prop:
                pool = [k for k in FALLBACK if k != prev_prop]
                alt = pool[cycle % len(pool)]
                hints = [dict(hints[0], kind=alt)]
            PHYSICAL = ("ScaleProp", "GaugeProp", "ReceiptMachine", "DestructibleBeam",
                        "BalloonProp", "CheckWriter")
            if room in ("street", "skyline"):
                hints = [h for h in hints if h["kind"] not in PHYSICAL]
                if not hints and prop_data("ChartTrack", sp.get("text", "")):
                    hints = [{"kind": "ChartTrack", "position": "center"}]
            for p in hints:
                beat_text = p.get("text") or sp.get("text", "")
                data = prop_data(p["kind"], beat_text) if p["kind"] in DATA_PROPS else None
                if p["kind"] in DATA_PROPS and not data:
                    continue          # no number in this beat: the prop does not appear at all
                pr = {"kind": p["kind"], "id": f"{sp['id']}_{p['kind']}_{idx}",
                      "in_ms": s0 + 60, "out_ms": s1 - 40,
                      "position": p.get("position", "center")}
                if data:
                    pr["text"] = data["label"]
                    pr["value"] = data["value"]
                    pr["unit"] = data["unit"]
                    pr["nums"] = data["nums"]
                if p.get("series"):
                    pr["series"] = p["series"]
                pr["impact_ms"] = min(s1 - 200, s0 + max(300, (s1 - s0) // 2))
                pr["accent"] = tokens["color"]["accent_red"] if p["kind"] == "DestructibleBeam" else tokens["color"]["accent_mustard"]
                props.append(pr)
                sfx.append({"t_ms": pr["in_ms"], "file": "pop.wav", "db": -10.0, "event": "prop_enter"})
                if p["kind"] in ("DestructibleBeam", "ScaleProp", "BalloonProp"):
                    # only the physical props land with weight; the rest must not thud
                    sfx.append({"t_ms": pr["impact_ms"], "file": "thud_slam.wav", "db": -7.0, "event": "prop_impact"})
                    sfx.append({"t_ms": pr["impact_ms"] + 60, "file": "dust_puff.wav", "db": -14.0, "event": "prop_impact"})
                if p["kind"] == "CounterBoard":
                    # one tick where the number lands, not six as it rolls: a tick on every frame of a counter is
                    # the sound of a slot machine, and the roll itself already reads as movement
                    sfx.append({"t_ms": pr["in_ms"] + 5 * 90, "file": "tick.wav", "db": -13.0, "event": "counter_land"})
                if p["kind"] == "CheckWriter":
                    sfx.append({"t_ms": pr["in_ms"], "file": "pen_write.wav", "db": -10.0, "event": "check_writer"})
            overlays = []
            if cycle % 5 == 2:
                overlays.append({"kind": "LowerThird", "id": f"lt{idx}",
                                 "in_ms": s0 + 120, "out_ms": min(s1, s0 + 2200),
                                 "name": chapter_title.upper()[:26] or "CHAPTER",
                                 "pose": "hold",
                                 "sub": script["topic"][:44].upper()})
            # (no PolaroidSnap: the engine has no photo content to put in one, and a blank grey card
            #  reads as a rendering fault. Overlays now carry text only.)
            if cycle % 6 == 5:
                overlays.append({"kind": "SpeedParticles", "id": f"sp{idx}", "in_ms": s0,
                                 "out_ms": s1, "mode": "speedlines"})
            chars = []
            if sp.get("voice", "narrator") == "narrator" and stage == "Stage25D" and cycle % 3 == 2:
                # rooms are populated in the reference: a non-speaking character stands in
                who = CAST[cast_i % len(CAST)]
                cast_i += 1
                chars.append({"id": who, "name": who.replace("CHAR_", "").title(), "voice": who,
                              "pose": ["point", "cross", "hold"][cast_i % 3],
                              "x_pct": 26 if cycle % 2 == 0 else 74,
                              "head": f"heads/{who.lower()}_closed.png",
                              "glasses": cycle % 5 == 0, "shades": False, "lip_sync": False,
                              "lines": []})
            if sp.get("voice", "narrator") != "narrator":
                chars.append({"id": sp["voice"], "name": sp["voice"].replace("CHAR_", "").title(),
                              "voice": sp["voice"], "x_pct": 34 if idx % 2 == 0 else 66,
                              "head": f"heads/{sp['voice'].lower()}_closed.png",
                              "glasses": False, "shades": False, "lip_sync": True,
                              "lines": [{"text": sp["text"], "start_ms": s0, "end_ms": s1}]})
            mv = MOVE_SCHEDULE[cycle % len(MOVE_SCHEDULE)]
            cam = {"move": mv, "scale": 1.08 if mv == "push_in" else 1.0}
            if stage == "Stage3DTrack" and mv == "push_in":
                cam = {"move": "spline", "scale": 1.0,
                       "spline": [[0, 1.2, 4.2], [0.6, 1.0, 3.0], [0.2, 0.8, 2.2]]}
            if stage == "Stage3DVault" and mv == "push_in":
                cam = {"move": "orbit", "scale": 1.0}
            shots.append({"id": f"s{idx:03d}", "start_ms": s0, "end_ms": s1, "act": act,
                          "stage": stage if stage != "SplitScreen3Col" else "Stage25D",
                          "room": room, "transition": trans, "camera": cam,
                          "subtitle": clip_words(sp.get("text", ""), 110),
                          "props": props, "overlays": overlays, "characters": chars,
                          # a three-column split needs three things to show; with fewer
                          # props its columns are empty panels, so it stays a single room
                          "splits": (["stage", "chart", "counter"]
                                     if stage == "SplitScreen3Col" and len(props) >= 3 else [])})
            if trans == "WhipPan":
                sfx.append({"t_ms": s0, "file": "whoosh_whip.wav", "db": -7.0, "event": "transition"})
            if trans == "NestedZoomOut":
                sfx.append({"t_ms": s0, "file": "whoosh_whip.wav", "db": -11.0, "event": "transition"})
            sfx.append({"t_ms": s0, "file": "tick.wav", "db": -17.0, "event": "beat_cut"})
            if not props and not chars and sp.get("kind") != "black_card":
                # a bare room with nothing in it reads as a mistake, not a choice
                who = CAST[cast_i % len(CAST)]
                cast_i += 1
                chars.append({"id": who, "name": who.replace("CHAR_", "").title(), "voice": who,
                              "pose": ["point", "cross", "hold"][cast_i % 3],
                              "x_pct": 30 if cast_i % 2 == 0 else 70,
                              "head": f"heads/{who.lower()}_closed.png",
                              "glasses": cast_i % 4 == 0, "shades": False, "lip_sync": False,
                              "lines": []})
            elif stage in ("Stage25D", "SplitScreen3Col") and not chars:
                # a room beat that carries only a prop still needs a person in it:
                # an empty stage with a floating number reads as an unfinished shot
                who = CAST[cast_i % len(CAST)]
                cast_i += 1
                chars.append({"id": who, "name": who.replace("CHAR_", "").title(), "voice": who,
                              "pose": ["hold", "point", "cross"][cast_i % 3],
                              "x_pct": 26 if cast_i % 2 == 0 else 74,
                              "head": f"heads/{who.lower()}_closed.png",
                              "glasses": cast_i % 4 == 0, "shades": False, "lip_sync": False,
                              "lines": []})
            if props:
                prev_prop = props[0]["kind"]
            prev_room = room
            idx += 1
            cycle += 1

    # Rhythm shape measured from the reference: the hooks cut fast, the body settles.
    # A short body shot is a stub, so fold it into the shot before it rather than
    # leaving the cut faster than the reference's own mean.
    BODY_MIN_MS = 1000        # only a true stub gets absorbed
    BODY_MERGED_MAX = 2400    # and the result must not become a long take
    kept = []
    for sh in sorted(shots, key=lambda x: x["start_ms"]):
        prev = kept[-1] if kept else None
        mergeable = (prev is not None
                     and prev.get("stage") != "BlackTitleCard"
                     and sh.get("stage") != "BlackTitleCard"
                     and prev.get("act") == sh.get("act")
                     and not prev.get("_merged")
                     and (sh["end_ms"] - sh["start_ms"]) < BODY_MIN_MS
                     and (sh["end_ms"] - prev["start_ms"]) <= BODY_MERGED_MAX)
        if mergeable:
            prev["end_ms"] = sh["end_ms"]
            prev["_merged"] = True
            continue
        kept.append(sh)
    shots = kept

    # Typing cards: the reference types a card every few seconds of runtime. The script only
    # supplies its own black cards, which left both example films under the 3.2-5.0/min band,
    # so picture shots are converted to cards (the narration keeps playing over them) until the
    # rate is inside it. Converting keeps the timeline and the audio untouched.
    dur_s = max(1e-6, total / 1000.0)
    CARD_TARGET_PER_MIN = float(_os.environ.get("PB_CARDS_PER_MIN", 4.0))
    have = sum(1 for s in shots if s.get("stage") == "BlackTitleCard")
    want = max(have, int(round(CARD_TARGET_PER_MIN * dur_s / 60.0)))
    pics = [i for i, s in enumerate(shots) if s.get("stage") != "BlackTitleCard"]
    need = min(want - have, len(pics) - 1)
    if need > 0:
        step = len(pics) / float(need)
        picks = [pics[min(len(pics) - 1, int(step * (k + 0.5)))] for k in range(need)]
        seen = {clip_words(x.get("subtitle") or "", 46) for x in shots if x.get("stage") == "BlackTitleCard"}
        for i in picks:
            # a card carries the beat's own words once: if this shot's words are already on a card, take the
            # nearest shot whose words are new, so no two cards repeat and none shows a fragment twice
            chosen, txt = None, ""
            for d in (0, 1, -1, 2, -2, 3, -3):
                j = i + d
                if not (0 <= j < len(shots)) or shots[j].get("stage") == "BlackTitleCard":
                    continue
                cand = clip_words(shots[j].get("subtitle") or "", 46)
                if len(cand) >= 14 and cand not in seen:
                    chosen, txt = shots[j], cand
                    break
            if chosen is None:
                continue
            seen.add(txt)
            sh = chosen
            sh["stage"] = "BlackTitleCard"
            sh["transition"] = "cut"
            sh["room"] = "none"
            sh["props"], sh["overlays"], sh["characters"], sh["splits"] = [], [], [], []
            # a card line the script declares wins over the hook the compiler would invent: the author's words.
            # The line belongs to the beat this shot sits in, so it is looked up by time, not by loop variable.
            declared = ""
            for _sp in spans:
                if _sp["start_ms"] <= sh["start_ms"] < _sp["end_ms"]:
                    declared = (_sp.get("card") or "").strip()
                    break
            sh["subtitle"] = declared or hook_words(txt) or txt
            sh["card_declared"] = bool(declared)
            sh["camera"] = {"move": "static", "scale": 1.0}

    for s in shots:
        s.pop("_merged", None)
    shots = [s for s in shots if s["start_ms"] < total]
    for s in shots:
        s["end_ms"] = min(s["end_ms"], total)
    shots.sort(key=lambda s: s["start_ms"])
    for i, s in enumerate(shots):
        if i + 1 < len(shots):
            s["end_ms"] = shots[i + 1]["start_ms"]
    sfx = sorted([x for x in sfx if 0 <= x["t_ms"] < total], key=lambda x: x["t_ms"])
    cards = [c for c in cards if c["in_ms"] < total]

    chapters = []
    for a_ in script["acts"]:
        t = next((s["start_ms"] for s in shots if s["act"] == a_["act"]), 0)
        chapters.append({"t_ms": t, "title": a_["title"]})

    before_throttle = len(sfx)
    sfx = throttle_sfx(sfx, chapters)

    timeline = {
        "meta": {"topic": script["topic"], "fps": fps, "width": W, "height": H,
                 "duration_ms": total, "demo": bool(a.demo),
                 "style_tokens": "config/style_tokens.json",
                 "resolution_label": a.res},
        "audio": {"master": "audio/master_audio.wav", "music": "audio/music.wav",
                  "narration": "audio/narration.wav", "words": "audio/words.json",
                  "lufs": tokens["audio"]["master_lufs"],
                  "silences": [{"start_ms": c["in_ms"], "end_ms": c["out_ms"]} for c in cards]
                               + [{"start_ms": x["start_ms"], "end_ms": x["end_ms"]} for x in shots
                                  if x.get("stage") == "BlackTitleCard"]},
        "shots": shots, "sfx": sfx, "title_cards": cards, "chapters": chapters,
    }
    json.dump(timeline, open(a.out, "w"), indent=1)
    print(f"[3] {len(shots)} shots over {total/1000:.2f}s  "
          f"(mean {sum(s['end_ms']-s['start_ms'] for s in shots)/max(1,len(shots))/1000:.2f}s, "
          f"max {max((s['end_ms']-s['start_ms']) for s in shots)/1000:.2f}s), "
          f"{len(sfx)} sfx cues (from {before_throttle} before the throttle), {len(cards)} title cards")
    long = [s for s in shots if s["end_ms"] - s["start_ms"] > MAX_SHOT_MS + 1]
    print(f"[3] shots over {MAX_SHOT_MS}ms: {len(long)}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
