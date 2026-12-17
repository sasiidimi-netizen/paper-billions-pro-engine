#!/usr/bin/env python3
"""Stage 4 - SHOT BRIEFS: the director's cut sheet compiled into records the three.js engine renders.

This is the seam between the two codebases, and it is the one place where the merge had to invent something.
paper-billions-engine's stage 3 emits timeline.json: shots with a Remotion stage, a room name, a camera move,
React props and overlays. animated-money-docs renders shots as {set, cam, move, act, cue, fg, tag, counter} and
resolves them into frames itself. So this stage does not translate Remotion props into three.js props - it
RE-DIRECTS: every timeline shot becomes a shot brief for a real three.js set, with the engine's own grammar
(camera, move, acting keys on the voice, set cues), and the reference's data-prop vocabulary is drawn by the
engine's brush-ink overlay (engine/js/props2d.js) instead of by React SVG.

What survives from the director: cut times (every cut still lands on a word), act/chapter structure, the
per-beat prop hint, the black title cards, the SFX cue list (stage 5 consumes it), and the "no empty shot" rule.
What is dropped: stage names, React prop kinds, room names, transition kinds, x_pct character placement,
generated head PNGs. Those are reported in out/timeline/briefs.json so the difference is auditable.

usage: 4_shot_briefs.py --timeline out/timeline.json --project DIR [--size 960x540]
"""
from __future__ import annotations
import argparse, json, math, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import beatnum as NUM

# ---------------------------------------------------------------- set table
# Every set here places cast members and has a foreground group, so no shot is an empty room.
# cam: (pos, look, fov) for a medium two-shot; close-ups are derived from it.
# The metaphor templates in engine/js/sets/metaphors.js. They carry no foreground group and no stock cast of their
# own: a template is a shape the narration calls for, not a room with people in it.
METAPHOR_META = {
    "metaphor_tankflow":   {"cast": {}, "cam": ([0.0, 1.55, 3.55], [0, 1.15, 0.0], 46), "fg": None},
    # hero framing: the idea is the biggest thing on screen, so the camera sits close and low on the stack
    "metaphor_papertower": {"cast": {}, "cam": ([0.0, 1.30, 2.45], [0, 1.30, 0.0], 44), "fg": None},
    "metaphor_clubdoor":   {"cast": {}, "cam": ([0.0, 1.6, 3.6], [0, 1.35, -0.6], 48), "fg": None},
    "metaphor_tornsplit":  {"cast": {}, "cam": ([0.0, 1.5, 3.3], [0, 1.2, -0.3], 46), "fg": None},
    "metaphor_cabletrace": {"cast": {}, "cam": ([0.0, 1.5, 3.4], [0, 1.1, -0.4], 46), "fg": None},
}

# A metaphor answers a narration pattern, and only that pattern. The words are what a beat says, not what a
# company's story says: a film that matches nothing gets a plain room rather than a metaphor shoehorned in.
METAPHOR_RULES = [
    ("metaphor_tankflow", ("flow", "flows", "flowed", "drain", "drains", "drained", "fill", "fills", "filled",
                           "empty", "empties", "emptied", "pour", "poured", "leak", "leaks", "leaked", "tank",
                           "reservoir", "run dry", "runs dry", "supply")),
    ("metaphor_papertower", ("pile", "piles", "piled", "stack", "stacks", "stacked", "debt", "debts", "owe",
                             "owed", "owes", "scale", "scales", "scaled", "weigh", "weighs", "mountain of",
                             "grows", "grew", "growth", "the number", "a number", "the figure", "the sum",
                             "more of it", "more and more", "bigger", "adds up", "added up")),
    ("metaphor_clubdoor", ("gate", "gated", "blacklist", "blacklisted", "ban", "bans", "banned", "door", "entry",
                           "admit", "admitted", "refuse", "refused", "barred", "locked out", "members only")),
    ("metaphor_tornsplit", ("split", "splits", "split in two", "compare", "compared", "versus", "before and after",
                            "two halves", "divide", "divided", "half", "halves", "cut in two")),
    ("metaphor_cabletrace", ("trace", "traces", "traced", "network", "route", "routes", "routed", "wire", "wires",
                             "wiring", "follow the line", "follow the money", "trail", "chain", "thread",
                             "led to", "leads to", "where it came from", "connected", "connection")),
]
METAPHOR_CAP = 0.18          # a metaphor is punctuation, not a room the film lives in

SETS = {
    "desk": {"cast": {"dot": {"pos": [-0.2, 0, 0.3], "worldH": 1.52}}, "cam": ([0.15, 1.34, 2.35], [0, 1.12, 0.15], 44), "fg": "deskFgWide"},
    "den": {"cast": {"dot": {"pos": [-0.55, 0, -0.55], "worldH": 1.62}, "gus": {"pos": [0.62, 0, -0.75], "worldH": 1.78}}, "cam": ([0.05, 1.52, 3.05], [0, 1.2, -0.35], 46), "fg": "denFgTwo"},
    "server": {"cast": {"tech": {"pos": [0, 0, 0], "worldH": 1.7}}, "cam": ([0.45, 1.42, 2.6], [0, 1.12, -0.5], 46), "fg": "srvFgTech"},
    "vault": {"cast": {"gus": {"pos": [0.55, 0, 0.85], "worldH": 1.78}, "dot": {"pos": [-0.85, 0, 0.6], "worldH": 1.62}}, "cam": ([0.1, 1.5, 3.35], [0, 1.14, 0.2], 46), "fg": "vaultFgTable"},
    # one bench room that reads as a factory floor, a dial floor, a watch atelier or a paint bench: two benches,
    # a row of dials, paint pots and brushes, tools on the wall, and people standing at the benches
    # the two bench hands stand close enough that an over-the-shoulder preset can hold both whole; at a metre
    # apart the camera had to retreat to fit them and the bench went small in a lot of empty floor
    # the hands stand at the long bench, behind it, so the bench is the thing they work at rather than a plank
    # in front of them; a person between the two benches is cut at the waist by the front one
    # the hands stand in FRONT of the long bench, not behind it: behind it, at a low camera, only their heads
    # clear the bench top and the top plane of the bench fills the frame as a blank band
    "workshop": {"cast": {"worker": {"pos": [-1.00, 0, -0.42], "worldH": 1.72},
                          "painter": {"pos": [1.10, 0, -0.48], "worldH": 1.66}},
                 # the camera sits low and close so the bench and the hands at it fill the frame's height
                 "cam": ([0.0, 1.15, 2.45], [0, 0.96, -0.90], 50), "fg": None,
                 "camPresets": {"wide": {"pos": [0.0, 1.18, 2.45], "look": [0, 1.14, -0.90], "fov": 50},
                                # the over-shoulder aims a little above the bench line: aimed at 1.06 it left a
                                # quarter of the frame empty above the head, which the composition gate measures
                                # aimed at 1.06 the head sat at 47% of frame height with a quarter of the frame empty
                                # above it; aiming LOWER lifts the head in the frame, which is the fix
                                # aimed at the room's own cast, which stood at x=-2.0 behind bench B; the crew now
                                # stands in the open floor at x=-0.55, so the over-shoulder looks there instead
                                "over_shoulder": {"pos": [1.00, 1.45, 1.30], "look": [-0.55, 0.92, -0.30], "fov": 42},
                                "close": {"pos": [-0.35, 1.14, 0.30], "look": [-0.60, 1.06, -0.85], "fov": 38}}},
    "boardroom": {"cast": {"dot": {"pos": [-0.9, 0, 1.15], "worldH": 1.62}, "gus": {"pos": [1.0, 0, 1.0], "worldH": 1.78}}, "cam": ([0.0, 1.54, 3.7], [0, 1.18, 0.6], 46), "fg": "boardFgWide"},
    "restaurant": {"cast": {"dot": {"pos": [-0.62, 0, 0.42], "worldH": 1.62}, "gus": {"pos": [0.7, 0, 0.38], "worldH": 1.78}}, "cam": ([0.0, 1.5, 3.25], [0, 1.14, 0.2], 46), "fg": "restFgTwo",
                   # the over-shoulder aims below the head so the head sits in the upper part of the frame
                   "camPresets": {"over_shoulder": {"pos": [0.62, 1.62, 2.09], "look": [-0.10, 0.98, 0.20], "fov": 40}}},
    "stage": {"cast": {"dot": {"pos": [-0.75, 0, -0.4], "worldH": 1.62}, "gus": {"pos": [0.95, 0, -0.6], "worldH": 1.78}}, "cam": ([0.0, 1.56, 3.45], [0, 1.2, -0.3], 48), "fg": "stageFgWide"},
    "map_room": {"cast": {"gus": {"pos": [-0.5, 0, 0.7], "worldH": 1.78}, "dot": {"pos": [1.5, 0, 0.5], "worldH": 1.62}}, "cam": ([0.35, 1.5, 3.35], [0.3, 1.14, 0.4], 46), "fg": "mapFgTable"},
    # the court carries its own over-shoulder: the generic preset walks the lens to z=-0.35, which is one metre in
    # front of a witness standing at the bar, and the figure fills the frame with his head through the top edge.
    # This room is deep, so its over-shoulder sits back at the bench and looks down the room.
    "court": {"cast": {}, "cam": ([-0.7, 1.75, 0.9], [0, 1.6, -2.4], 50), "fg": "courtFgTable",
              # placed, not nudged: the lens sits back where the room's own depth allows and aims 0.12 m below the witness's
              # head so the head lands in the upper part of the frame with room above it through a 5% push
              # placed from the geometry: 2.75 m from the witness puts his head at about a fifth of the frame
              # height, and aiming 0.17 m below his head puts that head in the upper third with room above it
              "camPresets": {"over_shoulder": {"pos": [0.75, 1.42, 0.90], "look": [-0.10, 0.90, -1.30], "fov": 42}}},
    "city": {"cast": {}, "cam": ([1.5, 0.6, 12.0], [0, 13.5, -16.0], 50), "fg": "cityFg"},
    # the space family: a film about orbit does not sit in the boardroom
    "orbit": {"cast": {}, "cam": ([0.0, 1.65, 4.8], [0, 0.95, -2.0], 46), "fg": "orbitFgLimb"},
    "satellite": {"cast": {}, "cam": ([0.3, 1.5, 4.3], [0.1, 0.8, -1.2], 44), "fg": "satPanelFg"},
    "rocket": {"cast": {}, "cam": ([0.2, 1.45, 6.8], [0, 0.55, -1.0], 46), "fg": "rocketFgPad"},
    "earth": {"cast": {}, "cam": ([0.2, 1.55, 4.5], [0.3, 0.7, -2.0], 46), "fg": "earthFgArc"},
    # the dairy / village family: milk, farmers, a cooperative, a port city. No cast in any of them.
    # the dairy family shares one eye line (the painted backdrop is framed for it), so the six read as one world
    "village_road": {"cast": {}, "cam": ([0.0, 1.60, 6.0], [0.0, 1.50, -10.0], 46), "fg": "villageFgRoad"},
    "collection": {"cast": {}, "cam": ([0.0, 1.60, 6.0], [0.0, 1.50, -10.0], 46), "fg": "collFgScale"},
    "dairy": {"cast": {}, "cam": ([0.0, 1.60, 6.0], [0.0, 1.50, -10.0], 46), "fg": "dairyFgPipe"},
    "bombay": {"cast": {}, "cam": ([0.0, 1.60, 6.0], [0.0, 1.50, -10.0], 46), "fg": "bombayFgWater"},
    "village_morning": {"cast": {}, "cam": ([0.0, 1.60, 6.0], [0.0, 1.50, -10.0], 46), "fg": "villageFgWell"},
    "milk_train": {"cast": {}, "cam": ([0.0, 1.60, 6.0], [0.0, 1.50, -10.0], 46), "fg": "trainFgRail"},
}
# a topic pulls its own visual family: the film's subject decides the set pool, not a fixed rotation
TOPIC_FAMILIES = [
    (("satellite", "starlink", "space", "rocket", "orbit", "spacex", "mars", "moon", "nasa", "asteroid",
      "telescope", "launch", "cosmos", "planet"), ["orbit", "satellite", "rocket", "earth"]),
    (("milk", "dairy", "amul", "anand", "cooperative", "co-op", "village", "farmer", "gujarat", "bombay",
      "kurien", "cattle", "buffalo", "polson"),
     ["village_road", "collection", "dairy", "bombay", "village_morning", "milk_train"]),
    # trade, shipping, logistics, industry: the family that keeps a port or factory story out of a restaurant
    (("container", "shipping", "port", "cargo", "freight", "dock", "logistics", "trade", "export",
      "import", "factory", "steel", "railway", "canal", "warehouse", "supply chain", "ton", "shipyard"),
     ["city", "desk", "boardroom", "map_room", "den", "stage"]),
]
# Sets whose camera cannot hold a person standing on the ground: the city set looks up at skylines from
# the pavement, so a figure at ground level is under the frame. A topic still gets its people, in the sets
# that can show them; this list is what keeps a generated farmer from being parked out of shot.
# a metaphor template is an idea, not a room with people in it: a generated figure standing beside a stack of
# paper is a body in the way, and the sentence that pulls a metaphor never names a person
NO_CAST_SETS = {"city", "metaphor_tankflow", "metaphor_papertower", "metaphor_clubdoor", "metaphor_tornsplit",
                "metaphor_cabletrace"}
# Rooms whose camera presets cannot hold a standing object in frame at this size. The set keeps its own cast;
# a thing the lens cannot hold is not put in the room until that set's slots are re-solved for objects.
NO_OBJECT_SETS = {"vault"}

# what each set actually contains, in one table the coverage gate reads too: a beat that names a workplace may
# only be shown in a room that has that workplace in it. A workplace no set contains is a missing set, not a
# licence to use the nearest room.
SET_CONTENTS = {}
try:
    SET_CONTENTS = json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                               "config", "set_contents.json")))
except Exception:
    SET_CONTENTS = {}
WORKPLACE_WORDS = SET_CONTENTS.get("workplaces") or {}
SET_PLACES = {k: set((v or {}).get("places") or []) for k, v in (SET_CONTENTS.get("sets") or {}).items()}


PEOPLE_WORDS = ("worker", "workers", "woman", "women", "girl", "girls", "employee", "employees", "people",
                "men", "man", "staff", "crew", "painter", "painters", "clerk", "clerks", "family", "families",
                "crowd",
                # a beat that says these names a person, and a shot with no person in it does not show it
                "engineer", "engineers", "boss", "bosses", "executive", "executives", "manager", "managers",
                "chemist", "chemists", "technician", "technicians", "founder", "founders")


# Beats that name a room without naming a workplace word the table holds: the bosses are a boardroom, and
# money made from film is a factory or a counter. These are phrases, not single words, because "film" alone is
# also what this engine makes.
ROOM_PHRASES = [
    (("boss", "bosses", "board", "executive", "executives", "shareholders"), "boardroom"),
    # the factory floor is the workshop set: there is no set called "factory", the room that contains a factory
    # is the workshop, and the contents table is what says so
    (("money from film", "sold film", "selling film", "film stock", "photographic film"), "workshop"),
]


def named_workplace(text):
    """(kind, the word that named it) for the first workplace the beat names, or None."""
    import re as _re
    for kind, words in WORKPLACE_WORDS.items():
        for w in words:
            if _re.search(r"\b" + _re.escape(w) + r"\b", text or ""):
                return kind, w
    return None


# every set a topic family owns: reachable only while that family is the active one
FAMILY_SETS = {st for _keys, _sets in TOPIC_FAMILIES for st in _sets}

# Where a generated person can stand in each set and still read: solved by tools/cast_slots.py, which projects a
# head through every camera preset the set answers. Data beats a guess, so the briefs read it before falling back
# to the set's own cast positions; a set with no solved slots and no cast of its own gets no invented person.
SET_SLOTS = {}
try:
    _sl = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config", "set_slots.json")
    SET_SLOTS = json.load(open(_sl)).get("sets", {})
except Exception:
    SET_SLOTS = {}

# room names the director emits -> the set that carries that meaning, in preference order
ROOM_SETS = {
    "office": ["boardroom", "desk", "map_room"],
    "screen": ["den", "desk", "server"],
    "vault": ["vault", "map_room", "boardroom"],
    # a street beat is about a place full of people and things; when the city set is barred by the
    # anti-repeat rule the fallback is a room with something in it, never the empty stage
    "street": ["city", "den"],
    "dinner": ["restaurant", "den", "boardroom"],
    "skyline": ["city", "map_room"],
    "none": ["map_room"],
}
# a beat's own words can pull it to a set that shows what it is about
KEYWORD_SETS = [
    (("court", "trial", "judge", "verdict", "lawsuit", "legal"), "court"),
    (("vault", "ledger", "secret", "hidden", "buried", "bank"), "vault"),
    (("board", "committee", "minister", "chairman", "meeting", "shareholder"), "boardroom"),
    (("stage", "speech", "announce", "audience", "conference", "present"), "stage"),
    (("dinner", "restaurant", "party", "celebrat", "drank", "ate "), "restaurant"),
    (("code", "server", "system", "machine", "software", "algorithm"), "server"),
    (("map", "route", "country", "border", "world", "empire"), "map_room"),
    # the dairy family pulls on what the beat is actually about
    (("road", "poured", "spill", "lane", "dust"), "village_road"),
    (("morning", "well", "buffalo", "dawn", "cattle"), "village_morning"),
    (("collected", "collection", "weigh", "shed", "cans", "farmers own"), "collection"),
    (("train", "rail", "station", "wagon", "platform"), "milk_train"),
    (("processed", "plant", "powder", "stored", "union", "breakthrough", "engineer", "tank"), "dairy"),
    (("bombay", "market", "price", "prices", "sold", "sell", "buyer", "company", "brand"), "bombay"),
]
DAIRY_FAMILY = {"village_road", "collection", "dairy", "bombay", "village_morning", "milk_train"}
CAST_MAP = {"CHAR_AUTHORITY": "gus", "CHAR_INSIDER": "tech", "CHAR_ANALYST": "dot", "narrator": "dot"}
# data props the director asks for -> the brush-inked overlay prop that draws them
PROP_MAP = {"CounterBoard": "counter", "ChartTrack": "chart", "GaugeProp": "gauge", "ScaleProp": "scale",
            "ReceiptMachine": "receipt", "CheckWriter": "receipt", "DestructibleBeam": "gauge", "BalloonProp": "chart"}
# safe bands on the 1920x1080 overlay: nothing lands on a face, the counter or a lower-third
# the 18 acting presets, and the words that make the director reach for each one
ACT_PRESETS = ["lookLeft", "lookRight", "browUp", "browWorried", "sweatDrop", "deadpanShrug", "facepalm",
               "leanIn", "pointAt", "holdProp", "doubleTake", "sigh", "frozen", "nodYes", "shakeNo", "glare",
               "sparkle", "stepBack"]
ACT_CUES = [
    (("hundred", "million", "billion", "pounds", "dollars", "price", "money", "cost"), "pointAt"),
    (("nobody", "no one", "never asked", "watching", "hidden", "secret", "account"), "leanIn"),
    (("collapsed", "could not", "broke", "lost", "gone", "hid"), "sweatDrop"),
    (("sold", "paid", "bought", "bill", "one pound"), "holdProp"),
    (("which", "who", "what", "why", "how"), "browUp"),
    (("lesson", "still", "remember", "never"), "glare"),
    (("years", "old", "young"), "browWorried"),
    (("prison", "court", "convicted"), "frozen"),
    (("safe", "small", "fine", "saved"), "sparkle"),
]
# per-shot coverage: a real edit does not put the same camera back on the same room every other shot
COVER = ["mid", "wide", "close", "mid", "wide", "mid", "close", "wide"]
OFFSET = [0.0, -0.38, 0.3, 0.46, -0.22, 0.16, -0.48, 0.34]
BAND = {
    "right": {"x": 1490, "y": 560},
    "left": {"x": 430, "y": 560},
    "top": {"x": 960, "y": 250},
    "bottom": {"x": 960, "y": 830},
}


def topic_family(topic):
    low = (topic or "").lower()
    for keys, sets_ in TOPIC_FAMILIES:
        if any(k in low for k in keys):
            return sets_
    return None


# ---- caption fit: a caption may only name a place the shot actually is -------------------------
# Which places belong to which set is the FILM's business, so the film declares it in its own project.json:
#   "place_map": {"village_road": "GUJARAT", "dairy": "ANAND"},  "place_words": ["GUJARAT", "ANAND", "BOMBAY"]
# The engine carries no place names at all. A project that declares none gets no place filtering, which is the
# correct behaviour for a film whose places are not in question.
def caption_for_set(set_name, text, tag, place_map=None, place_words=None):
    """A caption must fit the shot. A place word stays only on the shot that is that place."""
    if not tag:
        return tag
    place_map = place_map or {}
    place_words = set(place_words or ())
    place = place_map.get(set_name)
    kept = [w for w in tag.split() if w not in place_words or w == place]
    if kept and kept != tag.split():
        tag = " ".join(kept)
    return tag


COUNT_WORD = (r"(?:\d[\d,.]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|"
              r"fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|"
              r"eighty|ninety|hundred|thousand|million|billion)")
COUNT_STOP = {"of", "the", "a", "an", "and", "who", "that", "which", "in", "on", "at", "to", "for", "from",
              "years", "year", "times", "per", "more", "than", "about", "over", "under"}


# words that can follow a number and are not what it counts. An ordinal is a position in a list, not a
# quantity, so "FIRST 42" is not a label for anything: the number it sat next to counts something else.
ORDINAL = {"first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
           "eleventh", "twelfth", "last", "next", "final", "other", "only", "same", "own", "half", "dozen",
           "score"}
# the rest of a spoken number: "four thousand workers" counts workers, not thousands
SCALE_WORD = {"hundred", "thousand", "million", "billion", "trillion", "point", "and",
              "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven",
              "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
              "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"}


def _proper_noun(word, text):
    """A capitalised word inside a sentence is a name or a place, not a count noun. ORANGE is a city in New
    Jersey, so "ORANGE 36" labelled a death toll with the name of a town."""
    return bool(re.search(r"\b" + re.escape(word[:1].upper() + word[1:].lower()) + r"\b", text or ""))


def count_label(text):
    """The noun a number in this sentence counts, or None.

    A counter is labelled with the word the number counts ("four thousand workers" -> WORKERS). If the beat has
    no such noun there is no label, and an unlabelled number is not drawn: a counter that says "ORANGE 36" is a
    dummy label, which is worse than no counter.
    """
    t = text or ""
    for m in re.finditer(r"\b" + COUNT_WORD + r"\b", t, re.I):
        # look past the rest of the number phrase ("four thousand", "more than fifty") for the noun it counts
        for w in re.findall(r"[A-Za-z][A-Za-z-]*", t[m.end():])[:8]:
            lw = w.lower()
            if lw in COUNT_STOP or len(lw) < 3:
                continue
            if lw in SCALE_WORD:
                continue               # still inside the number itself: the noun comes after it
            if lw in ORDINAL:
                return None            # an ordinal is a position, not a quantity: never a counter label
            if _proper_noun(lw, t):
                return None            # a capitalised word is a name or a place: never a counter label
            if lw.endswith("s") and not lw.endswith("ss"):
                return lw.upper()[:14]
            if lw in ("people", "staff", "police", "women", "men", "children", "person", "workers",
                      "victims", "deaths", "lives", "patients", "soldiers", "employees"):
                return lw.upper()[:14]          # an irregular plural is still a count noun
            break                      # a real word that is not a count noun: this number counts something else
    return None

def structured_label(sh, nums):
    """The label a shot may show: a field the script declares, never a slice of its sentence.

    Two shapes are allowed, both explicit in the authored script:
      beat["entities"] = [{"name": "<a person>", "role": "<their role>"}] -> "NAME - ROLE"
      beat["numbers"]  = [{"value": 1946, "unit": "year", "label": "<a place>"}] -> "<A PLACE>"
    Anything else gets no label: a lower-third that guesses reads as a bug, and a guessed label is worse
    than no label.
    """
    ents = (sh.get("entities") or []) if isinstance(sh, dict) else []
    for e in ents:
        name = (e.get("name") or "").strip()
        role = (e.get("role") or "").strip()
        if name and role:
            return ("%s - %s" % (name.upper(), role.upper()))[:26]
        if name:
            return name.upper()[:26]
    nums_s = (sh.get("numbers") or []) if isinstance(sh, dict) else []
    for n in nums_s:
        lab = (n.get("label") or "").strip()
        if lab:
            return lab.upper()[:18]
    return ""


HOOK_TAIL = {"was", "is", "are", "were", "the", "a", "an", "of", "to", "and", "in", "on", "that", "which",
             "had", "has", "have", "for", "with", "at", "by", "as", "its", "it", "but", "then", "rarely",
             "very", "too", "so", "not"}


def hook_words(text, lo=3, hi=6):
    """The 3-6 word hook a black card types: the beat's own first whole clause, never a slice.

    A card that stops mid-clause ("...a small DVD-by-mail") reads as a fault, and one that runs past the
    clause ("...kept going. It moved") reads as a paragraph. The first clause is a hook when it fits; when
    it is too long it is trimmed at a word boundary and never left ending on a function word.
    """
    t = " ".join((text or "").split())
    if not t:
        return ""
    first = re.split(r"(?<=[.!?;])\s+|,\s+", t)[0].rstrip(" ,.;:-")
    words = first.split()
    if lo <= len(words) <= hi:
        return first
    pool = words if len(words) > hi else t.split()
    cut = pool[:hi]
    while len(cut) > lo and cut[-1].lower().strip(",.;:-") in HOOK_TAIL:
        cut.pop()
    return " ".join(cut).rstrip(" ,.;:-")


FRAME_MARGIN = 0.09          # aim a little past the 8% floor so rounding cannot land on it


def fix_framing(shots, sets_cfg, W=1920, H=1080, designs=None, realpos=None):
    """Open a shot until every figure in it has room. The preset is what moves, per shot, using the same
    projection the gate uses: pull the lens back, open it, or slide the look toward the person. A character
    the set was built around is never dropped to make a framing work."""
    import cast_builder
    moved = 0
    for sh in shots:
        cam = sh.get("cam")
        if not cam or not sh.get("set"):
            continue
        placed = (sets_cfg.get(sh["set"]) or {}).get("cast") or {}
        hidden = set(sh.get("hide") or [])
        people = [(cid, c) for cid, c in placed.items() if cid not in hidden]
        # out/render_measure.json holds where the page actually built each figure. A set places its own cast, so
        # fitting project.json's numbers can sign off a camera aimed at an actor who is not standing there.
        real = (realpos or {}).get(sh.get("id"))
        if real:
            people = [(f["cid"], {"pos": f.get("pos") or [0, 0, 0], "worldH": f.get("worldH") or 1.7})
                      for f in real if f.get("cid") not in hidden] or people
        if not people:
            continue
        # the body-height ceiling, measured against the picture: a room's own camera puts a 1.7 m figure at
        # 62-64% of frame height, which is a normal medium shot at this engine's scale. The old 0.40 / 0.62
        # ceilings rejected that and walked the lens back until the figure was a doll at the end of a hall.
        # a close or an over-shoulder is meant to overflow the frame; only a wide is held to a body ceiling
        cap = 1.60 if sh.get("preset") in ("close", "over_shoulder") else 0.75

        # What the picture is judged on is the head. A body may leave the frame at the bottom (normal cinema)
        # and at one side (a shoulder in an over-shoulder shot is meant to be a large cropped shape). Only the
        # head has to be inside with room. The nearest figure in an over-shoulder shot is that shoulder, so it
        # is not held to the head rule; holding it there was what dragged every over-shoulder lens into the hall.
        subjects = people
        if sh.get("preset") == "over_shoulder" and len(people) > 1:
            cp = cam["pos"]
            near = min(people, key=lambda kv: sum((cp[k] - (kv[1].get("pos") or [0, 0, 0])[k]) ** 2 for k in range(3)))
            subjects = [kv for kv in people if kv[0] != near[0]]

        def measure(c):
            worst, fracs = 1.0, []
            for cid, p in subjects:
                wh = p.get("worldH") or 1.66
                h = cast_builder.head_box(c, p.get("pos") or [0, 0, 0], wh, W=W, H=H)
                b = cast_builder.body_box(c, p.get("pos") or [0, 0, 0], wh, W=W, H=H)
                if not h or not b:
                    return -1.0, []
                hl, ht, hr, hb = h
                if hl < 0 or hr > W or ht < 0 or hb > H:
                    return -1.0, []
                m = min(hl, W - hr, ht, H - hb) / W
                worst = min(worst, m)
                fracs.append((b[3] - b[1]) / H)
            if not subjects:
                return 1.0, []
            return worst, fracs

        worst, fracs = measure(cam)
        if worst >= FRAME_MARGIN and all(0.065 <= f <= cap for f in fracs):
            continue
        base = dict(cam)
        # ONE FITTER. The page's refit measures the real geometry - the card's head sphere, the figures the sets
        # actually build - and it is the camera the film is rendered with, so it is the only thing that frames a
        # shot. This stage now only aims the room's own camera at the people in it: a pan at the same distance,
        # smallest pan first. It never moves the lens, because a lens fitted here is fitted against a projection
        # and then overruled by the page, and two fitters that disagree are worse than one that measures.
        aim = [0.0, 0.0, 0.0]
        for cid, p in subjects:
            pp = p.get("pos") or [0, 0, 0]
            wh = p.get("worldH") or 1.66
            aim[0] += pp[0]; aim[1] += pp[1] + wh * 0.62; aim[2] += pp[2]
        aim = [round(v / max(1, len(subjects)), 3) for v in aim]
        half = [round((base["look"][k] + aim[k]) / 2, 3) for k in range(3)]
        best = None
        for lk in (half, aim):
            c = {"pos": list(base["pos"]), "look": lk, "fov": base["fov"]}
            w2, f2 = measure(c)
            if w2 >= FRAME_MARGIN and all(0.065 <= f <= cap for f in f2):
                best = c
                break
        if best:
            sh["cam"] = best
            moved += 1
        else:
            w3, _f3 = measure(cam)
            if w3 < FRAME_MARGIN:
                sh.setdefault("framingFail", (
                    f"{sh.get('id')}: no pan of this room's own camera puts every head inside the frame "
                    f"(best margin {w3 * 100:.1f}% of frame width); the figures stand too close to the lens or "
                    f"off its axis, which is a placement fault, not a lens one"))
    return moved


def dodge_heads(shots, sets_cfg, W=1920, H=1080):
    """Move an overlay off a face. The counter, gauge and chart are drawn in overlay space; the cast stand in
    world space, so nothing in the pipeline noticed them landing on each other. This projects each placed head
    through the shot's own camera and slides the overlay to the nearest position that clears it."""
    import cast_builder
    moved = 0
    for sh in shots:
        cam, props = sh.get("cam"), sh.get("props2d") or []
        if not cam or not props or not sh.get("set"):
            continue
        placed = (sets_cfg.get(sh["set"]) or {}).get("cast") or {}
        hidden = set(sh.get("hide") or [])
        heads = []
        for cid, p in placed.items():
            if cid in hidden:
                continue
            b = cast_builder.head_box(cam, p.get("pos") or [0, 0, 0], p.get("worldH") or 1.66, W=W, H=H)
            if b:
                heads.append((b[0] - 12, b[1] - 12, b[2] + 12, b[3] + 12))
        if not heads:
            continue
        for pr in props:
            if pr.get("kind") not in ("counter", "chart", "gauge", "scale", "receipt"):
                continue
            size = pr.get("size") or 96
            txt = str(pr.get("text") or pr.get("to") or pr.get("from") or "")
            w = max(pr.get("w") or 0, size * 0.62 * max(3, len(txt)))
            h = max(pr.get("h") or 0, size * 1.25)
            x, y = pr.get("x", W / 2), pr.get("y", H / 2)
            def box(cx, cy):
                return (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
            def hits(b):
                return any(not (b[2] < hd[0] or b[0] > hd[2] or b[3] < hd[1] or b[1] > hd[3]) for hd in heads)
            if not hits(box(x, y)):
                continue
            cands = [(W - x, y), (x, max(h * 0.7, y - 250)), (x, min(H - h * 0.7, y + 250)),
                     (W - x, max(h * 0.7, y - 250)), (W * 0.18, y), (W * 0.82, y)]
            for cx, cy in cands:
                if 60 < cx < W - 60 and 60 < cy < H - 60 and not hits(box(cx, cy)):
                    pr["x"], pr["y"] = round(cx), round(cy)
                    moved += 1
                    break
    return moved


for _k, _v in METAPHOR_META.items():
    SETS.setdefault(_k, _v)


def pick_metaphor(text, used_names):
    """The metaphor a beat's own words call for, or None. Matching nothing is a valid, common answer."""
    low = " " + (text or "").lower() + " "
    best = None
    for name, keys in METAPHOR_RULES:
        if name in used_names:
            continue
        hits = sum(1 for k in keys if (" %s " % k) in low or (" %ss " % k) in low)
        if hits and (best is None or hits > best[1]):
            best = (name, hits)
    return best[0] if best else None


def pick_set(text, room, prev, used, family=None, ban=(), allow_metaphor=False):
    """(set, forced): forced means the beat's own words pulled it there.

    ban holds the sets used in the last two shots: a set that comes back after one shot between reads as a
    loop, so it is skipped unless the family has nothing else left."""
    low = (text or "").lower()
    named = named_workplace(low)
    for keys, room_set in ROOM_PHRASES:
        if any(k in low for k in keys) and room_set in SETS:
            return room_set, True
    people_named = any(re.search(r"\b" + w + r"\b", low) for w in PEOPLE_WORDS)
    if named or people_named:
        # a beat that names a workplace may only be shown in a room that has that workplace in it, and a beat
        # that names people may only be shown in a room where people stand. If nothing in the library is that
        # room the beat does not get the nearest room instead: it is reported, and the coverage gate fails on the
        # picture until a set exists that contains it.
        def fits(s2):
            if named and named[0] not in SET_PLACES.get(s2, set()):
                return False
            if people_named and not (SET_CONTENTS.get("sets", {}).get(s2) or {}).get("people"):
                return False
            return True
        pool = [s2 for s2 in SETS if fits(s2)]
        if family:
            pool = [s2 for s2 in pool if s2 in family] or pool
        pool = [s2 for s2 in pool if s2 != prev] or pool
        if pool:
            free = [s2 for s2 in pool if s2 not in ban] or pool
            return free[0], True
        what = named[0] if named else "people"
        print(f"[4] no set contains a {what!r} (the beat says {(named[1] if named else 'people')!r}); the shot "
              f"keeps {prev or 'boardroom'} and the coverage gate will fail until a set exists that contains one")
    if allow_metaphor:
        # a metaphor is chosen before the room, because it replaces the room for that beat
        m = pick_metaphor(text, used)
        if m and m != prev:
            return m, True
    if family:
        free = [s2 for s2 in family if s2 not in ban] or list(family)
        for keys, s2 in KEYWORD_SETS:
            if s2 in family and s2 in free and any(k in low for k in keys) and s2 != prev:
                return s2, True
        for s2 in free:
            if s2 != prev:
                return s2, False
        return free[0], False
    for keys, s in KEYWORD_SETS:
        # a family's own sets belong to that family: a business beat that says "company" or "sold" must not
        # land in the dairy market, and a space beat must not land in a kitchen
        if s in FAMILY_SETS:
            continue
        if any(k in low for k in keys) and s != prev:
            return s, True
    for s in ROOM_SETS.get(room, ["boardroom"]):
        if s != prev:
            return s, False
    # rotate through the ones with cast, never repeating
    for s in ("boardroom", "map_room", "restaurant", "vault", "stage", "den"):
        if s != prev:
            return s, False
    return "boardroom", False


# Five camera presets every set answers, so the same room reads as a new room in the next chapter.
PRESETS = ["wide", "over_shoulder", "close", "low", "top"]
# Three lighting moods, applied as a grade on the set's own practicals (the engine grades per shot).
# A mood is a whole look, not a nudge: warmth, saturation, lift, gamma, contrast and vignette all move together,
# so two moods are told apart at a glance and one mood holds a whole beat together.
MOODS = {"warm_amber": {"warm": 0.075, "sat": 1.34, "lift": 0.0, "gam": 1.10, "con": 1.09, "vig": 0.32,
                         "flrMin": 0.105, "flrTint": [0.090, 0.078, 0.066]},
         "cold_blue": {"warm": -0.035, "sat": 1.14, "lift": 0.006, "gam": 1.15, "con": 1.15, "vig": 0.44,
                       "flrMin": 0.080, "flrTint": [0.060, 0.072, 0.092]},
         "crisis_red": {"warm": 0.10, "sat": 1.42, "lift": 0.030, "gam": 1.10, "con": 1.09, "vig": 0.40,
                        "flrMin": 0.105, "flrTint": [0.105, 0.082, 0.070]},
         # a story that happened in the past is not lit like a story happening now: sepia is the archive look, and
         # it is a grade like any other rather than a filter applied to one film
         "historical_sepia": {"warm": 0.055, "sat": 0.72, "lift": 0.018, "gam": 1.06, "con": 1.12, "vig": 0.40,
                              "flrMin": 0.085, "flrTint": [0.105, 0.088, 0.066]}}
MOOD_ORDER = ["warm_amber", "cold_blue", "crisis_red", "historical_sepia"]
# The director names a transition for every shot and the sound already carries the whoosh, but the names were
# dropped on the way in, so every cut in the film landed hard against a whip sound. The engine enters a shot one
# of three ways: a hard cut, a whip (camera swing plus horizontal blur over the first frames) or a flash.
TRANSITIONS = {"WhipPan": "whip", "NestedZoomOut": "whip", "FlashCut": "flash", "cut": "cut"}
# The grade follows the story, not the shot counter: the incumbent's scale is warm and lit, the small challenger
# is cold and thin, the fall is red. A beat that says none of these words falls back to the rotation, so a topic
# without this vocabulary still varies.
# The words describe the beat, not a company: a film about a mine disaster and a film about a bank run both
# reach for crisis_red on the same kind of sentence. Nothing here names a subject.
MOOD_WORDS = [("crisis_red", ("bankrupt", "filed for", "collapse", "collapsed", "crisis", "shut down", "closed",
                              "layoff", "debt", "crash", "died", "dead", "poison", "sick", "lawsuit", "sued",
                              "refused", "refuse", "denied", "buried", "fire", "flood")),
              ("warm_amber", ("thousands", "hundreds", "every town", "empire", "dominat", "biggest", "largest",
                              "boom", "profitable", "record", "grew", "growth", "wealth", "sold")),
              ("cold_blue", ("small", "a few", "tiny", "kept going", "survived", "quiet", "waiting", "alone",
                             "hidden", "unknown", "paper", "ledger", "record", "number")),
              ("historical_sepia", ("in 19", "in 18", "that year", "back then", "at the time", "a century",
                                    "decades", "long before", "the old", "the first"))]


def mood_for(text, i, frac=0.0):
    """The mood of the sentence this shot is playing, not of the beat as a whole.

    A beat that sets two worlds against each other ("Blockbuster had thousands of stores. Netflix had a website and
    a few red envelopes.") has to change grade at the sentence boundary, or the contrast is never on screen.
    """
    sents = [t for t in re.split(r"(?<=[.!?])\s+", (text or "").strip()) if t] or [text or ""]
    pick = sents[min(len(sents) - 1, int(frac * len(sents)))] if len(sents) > 1 else sents[0]
    low = pick.lower()
    for mood, words in MOOD_WORDS:
        if any(w in low for w in words):
            return mood
    return MOOD_ORDER[(i // 3) % len(MOOD_ORDER)]


SPACE_SETS = ("orbit", "satellite", "rocket", "earth")


def _cam_for_base(setname, preset, look_shift=0.0):
    # a room's own preset camera wins: the generic preset maths is tuned for an office-sized room, and a bench
    # room framed by it puts the furniture in a band across the middle with a hall of empty floor below
    own = (SETS.get(setname) or {}).get("camPresets") or {}
    if preset in own:
        c = own[preset]
        return {"pos": list(c["pos"]), "look": list(c["look"]), "fov": c.get("fov", 44)}
    pos, look, fov = SETS[setname]["cam"]
    pos, look = list(pos), list(look)
    if setname in DAIRY_FAMILY:
        # no person to walk toward: the preset nudges the lens instead of diving at a face, and never crosses
        # the objects, so the same set can carry five framings without losing its subject
        # the backdrop is painted for one window, so the presets stay inside it: a nudge of the lens, not a walk
        d = {"wide": (0.0, 1.0, 48, 0.0), "close": (0.0, -0.8, 42, 0.0), "over_shoulder": (0.9, 0.2, 44, 0.0),
             "low": (0.0, -0.3, 46, -0.35), "top": (0.0, 0.9, 46, 0.35)}.get(preset, (0.0, 0.0, 46, 0.0))
        return {"pos": [round(pos[0] + d[0], 2), round(pos[1] + d[3], 2), round(pos[2] + d[1], 2)],
                "look": [round(look[0], 2), round(look[1], 2), round(look[2], 2)], "fov": d[2]}
    if setname in SPACE_SETS:
        # a room preset walks the camera in toward a person. A space set has no person to walk
        # toward and the preset cropped the object out of frame, so it keeps its own framing.
        return {"pos": [round(pos[0] + look_shift * 0.35, 2), pos[1], pos[2]],
                "look": [round(look[0], 2), look[1], look[2]], "fov": fov}
    if look_shift:
        look[0] += look_shift
    if preset == "close":
        p = [look[0] + (pos[0] - look[0]) * 0.52, look[1] + (pos[1] - look[1]) * 0.52 + 0.08, look[2] + (pos[2] - look[2]) * 0.52]
        return {"pos": [round(v, 2) for v in p], "look": [round(v, 2) for v in look], "fov": 36}
    if preset == "wide":
        # 1.05 rather than 1.22: at 1.22 the furniture sat in a band across the middle of the frame with a third
        # of the picture below it as empty floor, and the lens was above the people looking down at it
        # the look point rises with the lens: aimed at chest height from a lens above it, the frame fills its
        # lower third with floor. Aimed a little higher, the room sits in the frame and the floor is a floor.
        p = [look[0] + (pos[0] - look[0]) * 1.05, pos[1] + 0.04, look[2] + (pos[2] - look[2]) * 1.05]
        return {"pos": [round(v, 2) for v in p], "look": [round(look[0], 2), round(look[1] + 0.20, 2),
                                                         round(look[2], 2)], "fov": 50}
    if preset == "over_shoulder":
        p = [pos[0] + 0.62, pos[1] + 0.22, look[2] + (pos[2] - look[2]) * 0.62]
        return {"pos": [round(v, 2) for v in p], "look": [round(v, 2) for v in look], "fov": 40}
    if preset == "low":
        p = [pos[0] - 0.1, max(0.45, pos[1] * 0.42), look[2] + (pos[2] - look[2]) * 0.9]
        return {"pos": [round(v, 2) for v in p], "look": [round(v + 0.18, 2) for v in look], "fov": 50}
    if preset == "top":
        p = [pos[0] * 0.5, 3.1, look[2] + (pos[2] - look[2]) * 0.7]
        return {"pos": [round(v, 2) for v in p], "look": [round(look[0], 2), round(max(0.5, look[1] - 0.5), 2), round(look[2], 2)], "fov": 46}
    return {"pos": [round(v, 2) for v in pos], "look": [round(v, 2) for v in look], "fov": fov}


MOVE_WEIGHTS = [("push_in", 50), ("pan_lr", 14), ("pan_ud", 14), ("static", 14), ("pull_back", 8)]



def cam_for(setname, preset, look_shift=0.0):
    """The preset camera, unless tools/cast_slots.py had to move it to keep this set's own cast whole."""
    # a room can carry its own preset cameras: the generic ones are tuned for an office-sized room, and in a
    # small bench room they sit so far back that the furniture fills the top third and the floor eats the frame
    own = (SETS.get(setname) or {}).get("camPresets") or {}
    if preset in own:
        c = own[preset]
        return {"pos": list(c["pos"]), "look": list(c["look"]), "fov": c.get("fov", 44)}
    cam = _cam_for_base(setname, preset, look_shift)
    ov = ((SET_SLOTS.get(setname) or {}).get("cam") or {}).get(preset)
    return ov if ov else cam

def _move_plan(n=100):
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


MOVE_PLAN = _move_plan()


def move_for(cam, cycle):
    """The director's camera move -> the engine's camera offset.

    A static shot has to stay static. The old fall-through pushed every move it did not
    recognise, which is why every film measured 100% push-ins: "static" never reached the
    engine as a hold."""
    m = cam.get("move") if isinstance(cam, dict) else None
    if m in ("push_in", "spline", "orbit"):
        return {"push": 0.05 if m == "push_in" else 0.04}
    if m == "pull_back":
        return {"push": -0.035}
    if m == "pan_lr":
        return {"pan": [0.35, 0, 0]}
    if m == "pan_ud":
        return {"pan": [0, 0.28, 0]}
    return {}


def _scaled_move(mv, preset):
    """A pan written for a wide is too much of a pan in a close or an over-shoulder: the same 0.28 m swing that
    slides a wide along a room throws a head clean out of the top of a tight frame, which is what happened to the
    court's over-shoulder. Scale the swing by how tight the framing is."""
    if preset in ("close", "over_shoulder") and mv.get("pan"):
        # no pan at all in a tight framing. A 0.28 m swing written for a wide walks a tight camera past a bench and
        # the bench crosses the subject's face for the first third of the shot; the framing that was checked and
        # accepted is the one at the shot's own camera, so that is the framing the shot holds.
        return {k: v for k, v in mv.items() if k != "pan"}
    return mv


def _planned(cam, pic_i):
    """The scheduled move, unless the director asked for a 3D camera path on a push."""
    mv = MOVE_PLAN[pic_i % len(MOVE_PLAN)]
    m = cam.get("move")
    if m in ("spline", "orbit") and mv == "push_in":
        return {"move": m, "scale": cam.get("scale", 1.0), **({"spline": cam["spline"]} if cam.get("spline") else {})}
    return {"move": mv, "scale": 1.08 if mv == "push_in" else 1.0}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--timeline", required=True)
    ap.add_argument("--project", required=True)
    ap.add_argument("--size", default="960x540")
    ap.add_argument("--split-sections", action="store_true",
                    help="also write each section's shots to out/sections/sectionN/briefs.json, so a section can be "
                         "built, rendered and judged on its own")
    ap.add_argument("--merge-sections", action="store_true",
                    help="assemble shots.json from the section files instead of from this pass")
    ap.add_argument("--cutouts", action="store_true",
                    help="place rembg cutout props (assets/props) in the film; off by default, see README section 5")
    a = ap.parse_args(argv)
    TL = json.load(open(a.timeline))
    proj = os.path.abspath(a.project)
    os.makedirs(os.path.join(proj, "out", "timeline"), exist_ok=True)
    dur = TL["meta"]["duration_ms"] / 1000.0

    acting = {"dotKeys": [], "gusKeys": [], "techKeys": []}
    BASE = {"dot": "readScreen", "gus": "mugIdle", "tech": "idle"}
    REACT = {"dot": ACT_PRESETS, "gus": ACT_PRESETS, "tech": ACT_PRESETS}
    cast_used, sets_used, shots, cards, audit = set(), {}, [], [], []
    used_props = set()
    used_tags = []          # caption repetition: the same tag twice in a film is a mistake
    seen_lt = set()         # lower-third stamps already used in this chapter
    chap_at_list = [(round(c["t_ms"] / 1000.0, 2), c.get("title", "")) for c in (TL.get("chapters") or [])]
    acting_presets_used = []
    ri = {k: 0 for k in REACT}
    last_pose = {}
    prev_set, prev_prop, run_len, prop_i = None, None, 0, 0
    pic_i = 0
    last_interrupt = [-45.0]
    share = {}
    chapters = TL.get("chapters") or []
    chap_at = {round(c["t_ms"] / 1000.0, 2): c["title"] for c in chapters}
    family = None
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import cast_builder
    set_roles = {}                 # set -> {role: how many of its beats name that role}
    set_text = {}                  # set -> the narration of its own beats, for casting named things
    beat_text = []
    try:
        beat_text = [b.get("text", "") for b in json.load(open(os.path.join(proj, "out", "script.json")))["beats"]]
    except Exception:
        beat_text = [sh.get("subtitle", "") for sh in TL["shots"]]
    family = topic_family(((TL.get("meta") or {}).get("topic", "") + " " + " ".join(beat_text)).lower())
    try:
        beats = json.load(open(os.path.join(proj, "out", "script.json")))["beats"]
    except Exception:
        beats = [{"text": t} for t in beat_text]
    cast_plan = cast_builder.build(beat_text, entities=beats)
    gen_roles = cast_plan.get("_roles") or {}
    obj_names = cast_plan.get("_object_names") or {}
    # The subtitle is a clipped form of the beat, so a year late in the sentence never reaches it. The narration
    # always says the year, so read the year and its time from the words the voice actually spoke.
    spoken_years = []
    try:
        for x in json.load(open(os.path.join(proj, "out", "words.json")))["words"]:
            tok = (x.get("word") or "").strip()
            m = re.fullmatch(r"(\d{4})[,.;:!?]?", tok)
            if m and 1400 <= int(m.group(1)) <= 2100:
                spoken_years.append((x["start_ms"] / 1000.0, int(m.group(1)), tok))
    except Exception:
        pass

    # how far into its beat's sentence each shot sits: a beat split across shots moves its grade with the words
    _runs = {}
    for _j, _s in enumerate(TL["shots"]):
        _runs.setdefault(_s.get("subtitle") or "", []).append(_j)
    sub_frac = {}
    for _t, _idxs in _runs.items():
        for _n, _j in enumerate(_idxs):
            sub_frac[TL["shots"][_j]["id"]] = (_n + 0.5) / len(_idxs)

    # the last picture shot is the film's last word: it lands on a wide of the room that carries the closing
    # sentence, never on a push into an empty prop
    last_pic = max((j for j, q in enumerate(TL["shots"]) if not q.get("type")), default=-1)
    for i, sh in enumerate(TL["shots"]):
        s0, s1 = sh["start_ms"] / 1000.0, sh["end_ms"] / 1000.0
        chap_i = sum(1 for (ct, _) in chap_at_list if ct <= s0)
        if s1 - s0 < 0.28:
            continue
        # ---- black title card: a typing card, silent, black
        if sh["stage"] == "BlackTitleCard":
            # a declared card line is the author's words: it is typed as written, never re-trimmed
            txt = (sh.get("subtitle") or "") if sh.get("card_declared") else hook_words(sh.get("subtitle") or "")
            # A card that is still typing when it cuts has not been read. The per-character interval comes from
            # this card's own length and its own time on screen: typing fills the first 45% and the rest holds.
            t_in = s0 + 0.06
            t_typed = min(s1 - 0.10, s0 + 0.42 * (s1 - s0))   # inside the 45% the gate allows, with margin for rounding
            # a typing card carries the set of the shot it covers, so the caption sits on the film's picture
            # instead of on a black bed
            # A card sits over the live shot, so it carries that shot's whole brief: its set, its camera and the
            # set parameters the room draws itself from (a city needs its time of day, a boardroom its window).
            # Copying only the set name left sets drawing an empty sky, which is the black bed in another form.
            base = next((b for b in reversed(shots) if b.get("set")), None)
            card = {k: v for k, v in (base or {}).items()
                    if k not in ("id", "start", "end", "segs", "size", "type", "props2d", "tag", "counter",
                                 "title", "beat", "hide", "cue")}
            card.update({"id": sh["id"], "type": "card", "start": round(s0, 3), "end": round(s1, 3),
                         "beat": "card", "segs": [[txt, round(t_in, 3), round(t_typed, 3)]], "size": 108})
            shots.append(card)
            cards.append({"id": sh["id"], "text": txt, "in": s0, "out": s1})
            audit.append({"shot": sh["id"], "kind": "card", "from": sh["stage"], "to": "typing card"})
            continue

        text = sh.get("subtitle") or ""
        ban = {b.get("set") for b in shots[-3:-1] if b.get("set")}
        # a metaphor is allowed only while the film has spent less than METAPHOR_CAP of its picture shots on
        # them, and never two shots running: one image, then back to the rooms
        pic_so_far = max(1, len([b for b in shots if b.get("set")]))
        metaphor_used = [b.get("set") for b in shots if (b.get("set") or "").startswith("metaphor_")]
        allow_metaphor = (len(metaphor_used) < max(1, int(pic_so_far * METAPHOR_CAP))
                          and not (prev_set or "").startswith("metaphor_"))
        setname, forced = pick_set(text, sh.get("room"), prev_set, sets_used, family, ban,
                                   allow_metaphor=allow_metaphor)
        set_text.setdefault(setname, []).append(text)
        for r_ in cast_builder.roles_in(text):
            slot = set_roles.setdefault(setname, {})
            if r_ not in slot:
                slot[r_] = {"count": 0, "first": i}      # first = the beat that introduces the role here
            slot[r_]["count"] += 1
        # a scene holds for at least two shots: cutting back and forth every other shot reads as a loop, not an edit
        if prev_set and run_len < 2 and not forced:
            setname = prev_set
        # rule 4 by construction: no set may hold more than 20% of the film, so a set that is nearly full hands the
        # shot to the least-used set that can carry it
        # a forced set is the room the sentence names: the 20% cap must not drag that beat into a different room,
        # because a wrong room is a worse fault than a set that holds a fifth of the film
        if not forced and share.get(setname, 0.0) + (s1 - s0) > 0.20 * dur:
            # the cap keeps one set from holding the film, but it must not drag a space film back into
            # the interior sets: the candidates come from the topic's own family first
            pool = list(family) if family else list(SETS)
            cands = [k for k in pool if k != prev_set and share.get(k, 0.0) + (s1 - s0) <= 0.20 * dur]
            if not cands:
                cands = [k for k in SETS if k != prev_set and share.get(k, 0.0) + (s1 - s0) <= 0.20 * dur]
            if cands:
                setname = min(cands, key=lambda k: share.get(k, 0.0))
        sets_used[setname] = SETS[setname]
        have = SETS[setname]["cast"]
        subjects = [CAST_MAP.get(c["id"], "dot") for c in (sh.get("characters") or [])]
        subjects = [w for w in dict.fromkeys(subjects) if w in have][:2]   # a set can only show the cast it places
        # two figures of the same role in one frame are the same drawing twice: that reads as a clone, not a
        # crowd, so a shot shows one figure per role
        if len(subjects) > 1:
            seen_role, keep = set(), []
            for w in subjects:
                role = re.sub(r"\d+$", "", w)
                if role in seen_role:
                    continue
                seen_role.add(role); keep.append(w)
            subjects = keep
        if not subjects and have:
            subjects = [list(have)[0]]
        layout = "pair" if len(subjects) > 1 else ("single" if subjects else "scene")
        look_shift = -0.55 if layout == "pair" else 0.0
        recent = {(b.get("set"), b.get("preset")) for b in shots[-4:]}
        preset = next((p for p in PRESETS if (setname, p) not in recent), PRESETS[i % len(PRESETS)])
        if i == last_pic:
            preset = "wide"          # the film ends on the room, not on a close-up of a prop
        framing = preset
        cam = cam_for(setname, preset, look_shift)
        cam["pos"][0] = round(cam["pos"][0] + OFFSET[i % len(OFFSET)], 2)
        cam["look"][0] = round(cam["look"][0] + OFFSET[i % len(OFFSET)] * 0.6, 2)
        cam["fov"] = max(30, min(58, cam["fov"] + (i % 3) - 1))
        # a camera below a standing person's eye cannot show a room, only a slab of furniture in front of it: the
        # preset tables produced 0.78m and 0.82m on the city beats. Every section's cameras are held at eye level
        # and at a lens wide enough to carry the room, which is the framing rule, encoded once.
        cam["pos"][1] = round(max(cam["pos"][1], 1.34), 2)
        cam["fov"] = max(cam["fov"], 40)
        mood = mood_for(text, i, sub_frac.get(sh['id'], 0.0))
        # ---- data props: the reference's own vocabulary, drawn by the engine's brush-ink overlay
        props2d, overlays_out = [], []
        band = BAND["left"] if layout == "pair" else BAND["right"]
        if layout == "single" and subjects:
            wx = (SETS[setname]["cast"].get(subjects[0]) or {}).get("pos", [0])[0]
            # the camera's look point is where the frame centres; a subject right of it takes the right third
            band = BAND["left"] if wx > cam["look"][0] else BAND["right"]
        for j, p in enumerate(sh.get("props") or []):
            kind = PROP_MAP.get(p["kind"])
            if not kind:
                continue
            if kind == prev_prop and kind in ("gauge", "chart"):
                kind = "scale" if kind == "gauge" else "gauge"
            prev_prop = kind
            spec = {"kind": kind, "id": p["id"], "in": round(max(s0 + 0.06, p["in_ms"] / 1000.0), 3),
                    "out": round(min(s1 - 0.04, p["out_ms"] / 1000.0), 3),
                    "x": band["x"], "y": band["y"], "text": ""}
            nums = p.get("nums") or []
            if kind in ("counter", "chart", "gauge", "receipt", "scale") and not nums:
                continue                      # no real number in this beat: no prop
            sig = nums[0]["text"]          # one number, one prop: a chart and a counter of the same value is repetition
            if sig in used_props:
                continue                      # the same number on the next cut is repetition, not data
            used_props.add(sig)
            tag = NUM.noun_tag(text or "", 1, 16)
            # A label is only ever a structured field the script declares: {"name","role"} for a person or
            # {"value","unit","label"} for a number. A slice of the sentence ("POLSON BOUGHT") is not a label.
            tag = structured_label(sh, nums)
            if kind == "counter":
                unit = nums[0]["unit"]
                if unit == "year":            # a year does not roll up from zero and is never comma-grouped
                    spec.update({"plain": True, "from": nums[0]["value"], "to": nums[0]["value"],
                                 "prefix": "", "suffix": "", "size": 130, "x": 960, "y": 235,
                                 "color": "#ffd34a", "text": tag})
                    continue
                spec.update({"from": 0, "to": nums[0]["value"],
                             "prefix": "$" if unit == "$" else "",
                             "suffix": "%" if unit == "%" else "",
                             "size": 130, "x": 960, "y": 235, "color": "#ffd34a",
                             "text": tag})
            elif kind == "chart":
                if len(nums) < 2:
                    # one number is a counter, not a curve: a chart needs a real series
                    spec.update({"kind": "counter", "from": 0, "to": nums[0]["value"],
                                 "prefix": "$" if nums[0]["unit"] == "$" else "",
                                 "suffix": "%" if nums[0]["unit"] == "%" else "",
                                 "size": 130, "x": 960, "y": 235, "color": "#ffd34a",
                                 "text": tag})
                else:
                    spec.update({"series": [n["value"] for n in nums], "w": 470, "h": 250,
                                 "text": tag})
            elif kind == "gauge":
                if nums[0]["unit"] == "%":
                    spec.update({"from": 0.0, "to": max(0.0, min(1.0, nums[0]["value"] / 100.0)), "r": 130,
                                 "text": tag})
                else:
                    spec.update({"kind": "counter", "from": 0, "to": nums[0]["value"],
                                 "prefix": "$" if nums[0]["unit"] == "$" else "", "suffix": "",
                                 "size": 130, "x": 960, "y": 235, "color": "#ffd34a",
                                 "text": tag})
            elif kind == "scale":
                if len(nums) < 2:
                    continue
                spec.update({"tilt": 0.26, "left": nums[0]["text"], "right": nums[1]["text"]})
            elif kind == "receipt":
                spec.update({"lines": [n["text"] for n in nums[:3]], "text": tag})
            # A year is not a quantity: whatever prop carried it in (a gauge, a counter board, a chart),
            # it prints its own value from the first frame and never comma-groups. 1,956 on screen for 1956
            # is the wrong year as far as a viewer is concerned.
            if nums and nums[0].get("unit") == "year":
                spec.update({"kind": "counter", "plain": True, "from": nums[0]["value"],
                             "to": nums[0]["value"], "prefix": "", "suffix": ""})
            # a counter has to reach its final value and sit on it before the shot cuts: rolling in 20% of a
            # span that runs past the cut leaves the wrong number on screen at the last frame (WOMEN 46 of 50)
            if spec.get("kind") == "counter" and spec.get("out") is not None and spec.get("in") is not None:
                span = max(0.10, float(spec["out"]) - float(spec["in"]))
                room = (s1 - 0.30) - float(spec["in"])
                spec["anim"] = round(max(0.05, min(0.20, room / span)), 3) if room > 0 else 0.05
            props2d.append(spec)
        for o in sh.get("overlays") or []:
            if o["kind"] == "LowerThird":
                # A lower third is only ever a field the script declares ({name, role} or {value, unit}); the
                # director's slice of the sentence is not a label, so a script that declares nothing gets none.
                lab = structured_label(sh, sh.get("numbers") or [])
                if not lab or re.fullmatch(r"[\d.,%$]+", lab):
                    continue
                _key = (chap_i, lab)
                if _key in seen_lt:
                    continue
                seen_lt.add(_key)
                # A label is painted onto the room as a sign on the wall, never floated in a box. It is placed
                # where this shot's own camera can see it: behind the people, above their heads, and only if
                # its corners project inside the frame. A label nobody can read is not a label.
                import cast_builder as _cb
                cam = sh.get("cam")
                pos = None
                if cam:
                    cast_here = (project["sets"].get(sh.get("set")) or {}).get("cast") or {}
                    xs = [c["pos"][0] for c in cast_here.values()] or [0.0]
                    zs = [c["pos"][2] for c in cast_here.values()] or [0.0]
                    mx, mz = sum(xs) / len(xs), min(zs) - 1.1
                    for cand in ({"x": round(mx, 2), "y": 1.95, "z": round(mz, 2)},
                                 {"x": round(mx + 1.0, 2), "y": 1.75, "z": round(mz, 2)},
                                 {"x": round(mx - 1.0, 2), "y": 1.75, "z": round(mz, 2)}):
                        half_w, half_h = 0.8, 0.2
                        corners = [_cb.project(cam, [cand["x"] + dx, cand["y"] + dy, cand["z"]])
                                   for dx in (-half_w, half_w) for dy in (-half_h, half_h)]
                        if all(c and 0.04 * 1920 < c[0] < 0.96 * 1920 and 0.04 * 1080 < c[1] < 0.96 * 1080 for c in corners):
                            pos = cand
                            break
                if pos:
                    signs_out.setdefault(sh.get("set"), []).append(dict(pos, text=lab, w=1.5, h=0.34))
                overlays_out.append("Sign")
            # (PolaroidSnap dropped: no photo content exists for it, and a blank card is a fault)
        # A year the voice says on this shot gets its own plain counter: it prints at its value from the first
        # frame (never counting up), so the year on screen is always the year being spoken.
        years_here = [(t, v, tok) for (t, v, tok) in spoken_years if s0 <= t < s1]
        if years_here and not any(p["kind"] == "counter" for p in props2d):
            t_y, v_y, tok_y = years_here[0]
            if tok_y not in used_props:
                used_props.add(tok_y)
                props2d.append({"kind": "counter", "id": f"yr{prop_i}", "in": round(s0 + 0.05, 3),
                                "out": round(s1 - 0.05, 3), "x": 960, "y": 235, "size": 130,
                                "plain": True, "from": v_y, "to": v_y,
                                "prefix": "", "suffix": "", "text": "", "color": "#ffd34a"})
                prop_i += 1
        # zero empty shots: a picture with nothing in it is a mistake, not a choice.
        # The filler is a caption built from the beat's own words, or the beat's own number as a
        # counter. No fabricated series, no placeholder value.
        if not props2d and (layout == "scene" or not subjects):
            nums = NUM.parse(text or "")
            sig = nums[0].text if nums else None
            if nums and sig not in used_props:
                used_props.add(sig)
                props2d.append({"kind": "counter", "id": f"fill{prop_i}", "in": round(s0 + 0.05, 3),
                                "out": round(s1 - 0.05, 3), "x": 1470, "y": 300, "size": 120,
                                "from": 0, "to": nums[0].value,
                                "prefix": "$" if nums[0].unit == "$" else "",
                                "suffix": "%" if nums[0].unit == "%" else "",
                                "text": NUM.noun_tag(text or "", 1, 16), "color": "#ffd34a"})
            prop_i += 1
        # ---- acting: continuous keys per character, hitting the shot's first word and its middle
        pose = None
        for who in subjects:
            if who + "Keys" not in acting:
                continue
            keys = acting[who + "Keys"]
            if not keys or s0 - keys[-1][0] > 0.6:
                keys.append([round(s0, 3), BASE[who], 0.18, "io"])
            low = (text or "").lower()
            pose = next((p for keys, p in ACT_CUES if any(k in low for k in keys)), None)
            if pose is None or pose == last_pose.get(who):
                pose = REACT[who][ri[who] % len(REACT[who])]
            ri[who] += 1
            last_pose[who] = pose
            ri[who] += 1
            keys.append([round(s0 + min(0.55, (s1 - s0) * 0.35), 3), pose, 0.22, "back"])
            keys.append([round(s1 - 0.12, 3), BASE[who], 0.25, "io"])
        # ---- chapter tag on the first shot of a chapter
        tag = None
        for ct, title in chap_at.items():
            if abs(s0 - ct) < 0.02:
                tag = {"text": title.upper()[:26], "t0": round(s0 + 0.05, 2), "t1": round(s0 + 0.45, 2),
                       "x": 110, "y": 165, "size": 62}
        # the beat's own sentence rides with the brief: the coverage gate reads the picture against the words
        # that are spoken over it, and it cannot do that if the sentence stops at the director's timeline
        brief = {"id": sh["id"], "set": setname, "text": text or "", "start": round(s0, 3), "beat": f"act{sh.get('act', 1)}",
                 "cam": cam, "move": _scaled_move(move_for(_planned(sh.get("camera") or {}, pic_i), i), preset),
                 "fg": [SETS[setname]["fg"]] if SETS[setname].get("fg") else [], "armW": {w: (1.9 if framing == "close" else 2.7) for w in subjects},
                 "preset": preset, "mood": mood,
                 "grade": dict(MOODS[mood])}
        _tr = TRANSITIONS.get(sh.get("transition") or "cut")
        if _tr == "whip":
            brief["whipIn"] = True
        elif _tr == "flash":
            brief["flashIn"] = True
        if subjects:
            brief["act"] = {w: w + "Keys" for w in subjects if acting.get(w + "Keys")}
        # only the shot's own subjects are on screen: a set places its cast once, so everyone else is hidden here
        # the topic's generated people are on screen only in the beats their own role belongs to
        mine = set(cast_builder.roles_in(text))
        if not mine:                       # a beat that names no role still plays to the set's own people
            here = set_roles.get(setname) or {}
            lead = sorted(here, key=lambda r: (here[r]["first"], -here[r]["count"], r))[0] if here else None
            mine = {lead} if lead else set(gen_roles)
        # one figure per named role: two drawings of the same person standing together is a clone, not a crowd,
        # so a beat that names one executive shows one executive
        extra_same_role = [cid for role, ids in gen_roles.items() if role in mine for cid in ids[1:]]
        hide = ([w for w in SETS[setname]["cast"] if w not in subjects]
                + [cid for role, ids in gen_roles.items() if role not in mine for cid in ids]
                + extra_same_role)
        if hide:
            brief["hide"] = hide
        # rule 3: every 45-60 s the film breaks out of the rooms into a full-frame data sequence
        inums = NUM.parse(text or "")
        if s0 >= 20.0 and s0 - last_interrupt[0] >= 45.0 and inums:
            kind = ("counter", "counter", "gauge")[int(s0) % 3] if inums[0].unit == "%" else "counter"
            yr = inums[0].unit == "year"
            big = {"kind": kind, "id": f"int{int(s0)}", "in": round(s0 + 0.05, 3), "out": round(s1 - 0.05, 3),
                   "x": 960, "y": 520, "w": 760, "h": 420, "size": 96,
                   "plain": True if yr else None,
                   "from": (inums[0].value if yr else 0),
                   "to": inums[0].value if kind == "counter" else min(1.0, inums[0].value / 100.0),
                   "prefix": "$" if inums[0].unit == "$" else "",
                   "suffix": "%" if inums[0].unit == "%" else "",
                   "text": ("" if yr else
                            (inums[0].noun.upper()[:16] if inums[0].unit == "" and inums[0].noun
                             else inums[0].text)), "color": "#ffd34a"}
            if not yr:
                big.pop("plain", None)
            brief["props2d"] = [big] + [p for p in props2d if p["kind"] == "lowerthird"]
            brief["hide"] = hide
            brief["interrupt"] = kind
            last_interrupt[0] = s0
        elif props2d:
            brief["props2d"] = props2d
        if tag:
            brief["tag"] = tag
        # A number on screen is labelled from its first frame or it is not drawn: an unlabelled counter is a
        # defect, not texture. The label is the noun the number counts, taken from the beat's own words.
        if brief.get("props2d"):
            kept = []
            for p in brief["props2d"]:
                if p.get("kind") == "counter" and not str(p.get("text") or "").strip():
                    lab = count_label(text or "")
                    if not lab:
                        continue          # no explicit count in the beat: no counter. Never a first word.
                    p["text"] = lab
                kept.append(p)
            brief["props2d"] = kept
        shots.append(brief)
        pic_i += 1
        cast_used.update(subjects)
        acting_presets_used.append(pose if subjects else None)
        audit.append({"shot": sh["id"], "kind": "picture", "from": f"{sh['stage']}/{sh.get('room')}",
                      "to": setname, "subjects": subjects, "props": [p["kind"] for p in props2d],
                      "overlays": overlays_out, "camera": (sh.get("camera") or {}).get("move")})
        share[setname] = share.get(setname, 0.0) + (s1 - s0)
        run_len = run_len + 1 if setname == prev_set else 1
        prev_set = setname

    # chapter cards, on the engine's own chapter type
    for ct, title in chap_at.items():
        if ct <= 0.01:
            continue
        # a chapter card cannot share a start with a picture brief (the engine gives a shot zero length), so a
        # chapter that begins on a cut keeps its cut and shows its name as the marker tag instead
        if any(abs(b.get("start", -9) - ct) < 0.15 for b in shots):
            continue
        nxt = next((s for s in shots if s.get("start", 0) > ct + 0.05), None)
        end = min(nxt["start"] if nxt else ct + 2.0, ct + 2.0)
        shots.append({"id": f"chap_{int(ct * 100)}", "type": "chapter", "start": round(ct, 3), "text": title.upper()[:28]})
        cards.append({"id": f"chap_{int(ct * 100)}", "text": title, "in": ct, "out": end, "kind": "chapter"})
    shots.sort(key=lambda s: s["start"])

    # A film can pin a shot to a set it needs (a metaphor the narration calls for) and add sets of its own. That is
    # film data, so it lives in the project folder as shot_fixes.json / set_patch.json, never in the engine.
    fixp = os.path.join(proj, "shot_fixes.json")
    patchp0 = os.path.join(proj, "set_patch.json")
    patch0 = json.load(open(patchp0)) if os.path.exists(patchp0) else {}
    if os.path.exists(fixp):
        fixes = json.load(open(fixp))
        for b in shots:
            f_ = fixes.get(b.get("id")) or {}
            name = f_.get("set")
            if name and (name in SETS or name in patch0):
                b["set"] = name
                b["fg"] = [(SETS.get(name) or {}).get("fg") or "fg"]
                b.pop("hide", None)

    # project.json: only the sets this film actually uses (build cost and memory), plus the size and grade
    w, h = a.size.split("x")
    project = {"title": TL["meta"]["topic"], "fps": TL["meta"]["fps"], "size": [int(w), int(h)],
               "output": "film.mp4", "cast": "default", "grade": {"sat": 1.34, "satClose": 1.44, "vig": 0.38, "warm": 0.04},
               "sets": {}}
    # cutout props (rembg + ink outline) for the chapters that have one
    man_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "props", "manifest.json")
    cutouts = []
    # OPT-IN, and off by default: a photographic cutout reads as a grey mass at frame size in this flat-ink style
    # (checked at 960x540 on a real chapter), so the engine ships drawn props and the rembg path is opt-in.
    if a.cutouts and os.path.exists(man_path):
        man = json.load(open(man_path)).get("props", {})
        for cid, c in man.items():
            cutouts.append({"id": cid, "file": f"assets/props/{c['file']}"})
        for i, b in enumerate(shots):
            if b.get("set") and i % 9 == 2 and "cutout" not in b:
                b["cutout"] = {"id": sorted(man)[0], "scale": man[sorted(man)[0]].get("scale", 1.9),
                               "pos": [0.95, 1.0, -1.1], "rotY": -0.18}
    # ---- the topic's own people: roles named in the narration become cast members, and the sets that
    # carry their beats get them placed. A topic whose roles the default cast lacks no longer plays to
    # an empty room. Sets that ship their own cast (the desk, the den, the server) keep it.
    roles, cast_all = cast_builder.write(proj, cast_plan)
    if roles:
        project["cast"] = "cast.json"
    cast_placed = 0
    signs_out = {}
    for name in dict.fromkeys([s["set"] for s in shots if s.get("set")]):
        if name not in SETS:
            # a set the film pinned from the engine's own library (a metaphor template) brings its own cast and
            # its own config through set_patch.json, so there is nothing to place here
            continue
        cfg = {"cast": SETS[name]["cast"]} if SETS[name]["cast"] else {}
        if roles and name not in NO_CAST_SETS:
            here = set_roles.get(name, {})
            ranked = sorted(here, key=lambda r: (here[r]["first"], -here[r]["count"], r))
            if not ranked:                      # a set whose beats name no role still gets the topic's people
                ranked = sorted(roles, key=lambda r: (-len(roles[r]), r))
            # stand the topic's people where this set's own cast already stands: those positions are known
            # to be in frame for this camera, so a generated person lands in shot instead of beside it
            builtin = SETS[name]["cast"]
            solved = (SET_SLOTS.get(name) or {}).get("slots")
            if solved:
                # a solved slot is a position the head is inside the frame from, not a position a person reads
                # from: the desk's table held three slots four metres behind the desk where the head is 7% of the
                # frame, and the first two of them became two figures buried behind the furniture. Rank by how
                # big the person actually reads, and drop the ones too small to be a person at all.
                def readable(sl):
                    # the smallest the head gets across the presets this slot was solved for: a place that only
                    # reads in a close-up is not a place to stand a person in a wide
                    fr = [f for f in (sl.get("frac") or []) if f]
                    return min(fr) if fr else 0.0
                solved = sorted([sl for sl in solved if readable(sl) >= 0.10], key=readable, reverse=True) or solved
                slots = [{"pos": list(sl["pos"]), "rotY": sl.get("rotY", 0.0)} for sl in solved]
                # A solved slot is solved for framing, not for furniture: in the boardroom two of the solved slots
                # sit inside the table, so a generated figure standing there is a man in a hole. A place the set's
                # own cast already stands in is known to be clear, so slots near that plane come first.
                if builtin:
                    z0 = sorted(builtin.values(), key=lambda p: p["pos"][0])[0]["pos"][2]
                    # drop the slots behind the plane the room's own cast stands in: that is where the furniture is
                    ahead = [sl for sl in slots if sl["pos"][2] >= z0 - 0.35]
                    if ahead:
                        slots = ahead
                    else:
                        # every solved slot is behind the furniture, so the room's own cast plane is the only
                        # place a person reads from: derive the slots from it rather than stand someone in a desk
                        base = sorted(builtin.values(), key=lambda p: p["pos"][0])
                        slots = []
                        for k in range(4):
                            b = base[min(k // 2, len(base) - 1)]["pos"]
                            side = -1 if k % 2 == 0 else 1
                            slots.append({"pos": [b[0] + side * (1.0 + 0.85 * (k // 2)), 0.0, b[2] + 0.12],
                                          "rotY": side * 0.18})
            elif builtin:
                base = sorted(builtin.values(), key=lambda p: p["pos"][0])
                slots = []
                for k in range(4):
                    b = base[min(k // 2, len(base) - 1)]["pos"]
                    side = -1 if k % 2 == 0 else 1
                    slots.append({"pos": [b[0] + side * (1.0 + 0.85 * (k // 2)), 0.0, b[2] + 0.12],
                                  "rotY": side * 0.18})
            else:
                slots = cast_builder.slots_for(SETS[name]["cam"])
                print(f"[4] WARNING: {name} has no solved slots in config/set_slots.json; cast positions are a guess")
            members, k = {}, 0
            for role in ranked:
                for cid in (roles.get(role) or []):
                    if k >= len(slots):
                        break
                    slot = slots[k]
                    members[cid] = {"pos": slot["pos"], "rotY": slot["rotY"]}
                    k += 1
            if members:
                # The set's own cast stays: a named thing joins the room, it does not empty it. Two figures is
                # the most that stays legible at this size, so a set whose beats name the thing on screen gives
                # it one of the two places, and keeps the rest of its own cast.
                words = " ".join(set_text.get(name) or [])
                own = dict(SETS[name]["cast"] or {})
                own_order = sorted(own, key=lambda c: own[c]["pos"][0])
                merged = {}
                # a named thing stands where this set's own first figure stands: that position is known to be
                # in frame for this camera, and a figure's place is a place, whatever shape stands in it
                one_object = name in NO_OBJECT_SETS
                if one_object:
                    members = {c: p for c, p in members.items() if not c.startswith("obj_")}
                for cid, pl in members.items():
                    named = (obj_names.get(cid) or "").lower() in words.lower()
                    if cid.startswith("obj_") and not one_object and (named or not merged):
                        # one named thing per room: two of them standing together read as clutter, and the
                        # thing the beat is about is the one the words name
                        # in a room with two figures the thing takes one of their places; in a one-figure room it
                        # takes a second solved place, so the room keeps its person as well as its thing
                        if len(own_order) >= 2:
                            # beside the figure, at the same depth: two characters in one room stand in the same
                            # plane, so the thing is the same size on screen as the person it stands with
                            spot = dict(own[own_order[0]])
                            other = own[own_order[1]]["pos"]
                            side = -1.0 if other[0] > spot["pos"][0] else 1.0
                            spot["pos"] = [spot["pos"][0] + side * 0.85, spot["pos"][1], spot["pos"][2]]
                        elif own_order:
                            # beside the room's own figure, in its plane: same depth means same size on screen
                            spot = dict(own[own_order[0]])
                            spot["pos"] = [spot["pos"][0] + 0.9, spot["pos"][1], spot["pos"][2]]
                        else:
                            spot = dict(own[own_order[0]]) if own_order else pl
                        merged[cid] = {"pos": list(spot.get("pos") or pl["pos"]), "rotY": spot.get("rotY", pl["rotY"])}
                        if spot.get("worldH"):
                            merged[cid]["worldH"] = spot["worldH"]   # the same scale the figure there has
                        one_object = True
                        if len(merged) >= (2 if named else 1):
                            break
                # the topic's own people, not the stock cast, take the room's places. A radium girl belongs in the
                # radium factory: a generated person standing where the set's own first figure stands is in frame
                # for this camera, and the stock figure it displaces was only ever a stand-in.
                for cid, pl in members.items():
                    if cid.startswith("obj_") or len(merged) >= 2:
                        continue
                    merged[cid] = {"pos": list(pl["pos"]), "rotY": pl["rotY"]}
                    if cid in (cast_all or {}) and (cast_all[cid] or {}).get("worldH"):
                        merged[cid]["worldH"] = cast_all[cid]["worldH"]
                taken = own_order[0] if (one_object and len(own_order) >= 2) else None   # the thing stands in that place
                for cid in own_order:
                    if len(merged) >= 2:
                        break
                    if cid == taken:
                        continue
                    merged.setdefault(cid, own[cid])
                cfg["cast"] = merged
                cast_placed += len(members)
        if signs_out.get(name):
            cfg["signs"] = signs_out[name]
        project["sets"][name] = cfg
    if cutouts:
        project["cutouts"] = cutouts
    # a named thing is on screen in the beats that name it: standing in every room of the film turns a story
    # into wallpaper, and it keeps a room's places for the people the beat is about
    sub_by_id = {x.get("id"): (x.get("subtitle") or "") for x in TL.get("shots") or []}
    for sh in shots:
        cfg = project["sets"].get(sh.get("set")) or {}
        named = (sub_by_id.get(sh.get("id")) or "").lower()
        hide = set(sh.get("hide") or [])
        for cid in list((cfg.get("cast") or {})):
            if cid.startswith("obj_") and (obj_names.get(cid) or "").lower() not in named:
                hide.add(cid)
        if hide:
            sh["hide"] = sorted(hide)
    # a closing shot that hides every person in its room ends the film on empty furniture. The last picture
    # shot keeps one of the room's people, so the film lands on someone rather than on a prop.
    if shots:
        last = shots[-1]
        cfg = project["sets"].get(last.get("set")) or {}
        people = [cid for cid in (cfg.get("cast") or {}) if not cid.startswith("obj_")]
        hide = set(last.get("hide") or [])
        if people and all(p in hide for p in people):
            hide.discard(people[0])
            last["hide"] = sorted(hide) if hide else None
            if last["hide"] is None:
                del last["hide"]
            print(f"[4] closing shot {last['id']}: kept {people[0]} so the film does not end on an empty room")
    for sh in shots:
        if sh.get("cam"):
            sh["camTuned"] = {"pos": list(sh["cam"]["pos"]), "look": list(sh["cam"]["look"]),
                              "fov": sh["cam"].get("fov", 46)}
    realpos = {}
    _rm = os.path.join(proj, "out", "render_measure.json")
    if os.path.exists(_rm):
        try:
            realpos = json.load(open(_rm)).get("figs") or {}
            print(f"[4] fitting against {len(realpos)} shot(s) of measured figure positions from the page")
        except Exception as e:
            print(f"[4] render_measure.json unreadable ({e}); fitting project.json's cast")
    framed = fix_framing(shots, project["sets"], designs=cast_all, realpos=realpos)
    fails = [sh["framingFail"] for sh in shots if sh.get("framingFail")]
    if fails:
        print("[4] FRAMING FAIL: " + "; ".join(fails))
        json.dump({"failures": fails}, open(os.path.join(proj, "out", "framing_failures.json"), "w"), indent=1)
    else:
        try:
            os.path.exists(os.path.join(proj, "out", "framing_failures.json")) and os.remove(
                os.path.join(proj, "out", "framing_failures.json"))
        except Exception:
            pass
    # a room whose camera cannot hold the thing does not show it: the person carries the beat instead
    dropped = 0
    for sh in shots:
        cam = sh.get("cam")
        if not cam:
            continue
        placed = (project["sets"].get(sh.get("set")) or {}).get("cast") or {}
        hide = set(sh.get("hide") or [])
        for cid, p in placed.items():
            if not cid.startswith("obj_") or cid in hide:
                continue
            b = cast_builder.head_box(cam, p.get("pos") or [0, 0, 0], p.get("worldH") or 1.66,
                                      design=(cast_all or {}).get(cid))
            if not b or min(b[0], 1920 - b[2], b[1], 1080 - b[3]) < 0.06 * 1920:
                hide.add(cid)
                dropped += 1
        if hide:
            sh["hide"] = sorted(hide)
    if dropped:
        print(f"[4] {dropped} shot(s) could not frame the thing in the room, so the person carries the beat")
    if framed:
        print(f"[4] opened {framed} shot(s) until every figure had {int(FRAME_MARGIN * 100)}% of room")
    dodged = dodge_heads(shots, project["sets"])
    if dodged:
        print(f"[4] moved {dodged} overlay(s) off a face")
    patchp = os.path.join(proj, "set_patch.json")
    if os.path.exists(patchp):
        for name, cfg in json.load(open(patchp)).items():
            project["sets"][name] = cfg
    json.dump(project, open(os.path.join(proj, "project.json"), "w"), indent=1)
    json.dump({"acting": acting, "shots": shots, "end": round(dur, 3)},
              open(os.path.join(proj, "shots.json"), "w"), indent=1)
    # ---- sections: a run of shots between title cards is the film's own beat, and a beat is the unit a section
    # builder, a section render and a section QA all work in. Splitting and merging round-trips to the same
    # shots.json, so building a section at a time cannot silently drift from building the film at once.
    if a.split_sections:
        secs, cur = [], []
        for b in shots:
            cur.append(b)
            if b.get("type") == "card":      # a title card closes its section, and belongs to it
                secs.append(cur); cur = []
        if cur: secs.append(cur)
        for n, sec in enumerate(secs, 1):
            d = os.path.join(proj, "out", "sections", f"section{n}")
            os.makedirs(d, exist_ok=True)
            json.dump({"section": n, "shots": sec, "acting": acting, "project": project},
                      open(os.path.join(d, "briefs.json"), "w"), indent=1)
        print(f"[4] wrote {len(secs)} section files under out/sections/")
    if a.merge_sections:
        sdir = os.path.join(proj, "out", "sections")
        files = sorted((f for f in os.listdir(sdir) if f.startswith("section")),
                       key=lambda f: int(f.replace("section", ""))) if os.path.isdir(sdir) else []
        if not files:
            sys.exit("error: --merge-sections needs section files (run the briefs stage with --split-sections first)")
        merged, act = [], {}
        for f in files:
            part = json.load(open(os.path.join(sdir, f, "briefs.json")))
            merged += part["shots"]; act.update(part.get("acting") or {})
        json.dump({"acting": act, "shots": merged, "end": round(dur, 3)},
                  open(os.path.join(proj, "shots.json"), "w"), indent=1)
        print(f"[4] merged {len(files)} sections into {len(merged)} shots")
    from collections import Counter as _C
    print(f"[4] acting presets used: {dict(_C([p for p in acting_presets_used if p]))}")
    json.dump({"source": a.timeline, "shots_in": len(TL["shots"]), "briefs_out": len(shots),
               "sets": list(project["sets"]), "cast": sorted(cast_used), "audit": audit},
              open(os.path.join(proj, "out", "timeline", "briefs.json"), "w"), indent=1)
    lens = [b.get("start", 0) for b in shots]
    print(f"[4] {len(TL['shots'])} director shots -> {len(shots)} engine briefs "
          f"({len(cards)} cards) over {dur:.2f}s, {len(project['sets'])} sets built: {', '.join(project['sets'])}")
    n_cast_sets = sum(1 for cfg in project["sets"].values() if cfg.get("cast"))
    print(f"[4] cast generated for this topic: {', '.join(sorted(roles)) or 'none'}; "
          f"{cast_placed} generated figure(s) placed, {n_cast_sets}/{len(project['sets'])} sets inhabited")
    if not n_cast_sets:
        sys.exit("error: not one set has a figure in it: a film whose every room is empty is not a film. "
                 "Check the set configs and the cast build before rendering.")
    print(f"[4] cast on screen: {', '.join(sorted(cast_used)) or 'none'}; props drawn: "
          f"{sum(len(b.get('props2d', [])) for b in shots)}")
    if len(lens) != len(set(lens)):
        print("[4] WARNING: two briefs share a start time")
    return 0


if __name__ == "__main__":
    sys.exit(main())
