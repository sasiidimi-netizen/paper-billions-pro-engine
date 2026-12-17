"""
Stage 1 - research and script.

Topic -> facts -> 5-act Paper Billions script.

Research is real: Wikipedia REST summary + plaintext extract (free, no key),
scored into facts, numbers, entities and dates. Every numeric claim the narrator
makes is carried from a source sentence, so the script cannot invent a number.
The writer is a deterministic narrative compiler (no paid model, no API key):
it fills Paper Billions cadence templates from the researched slots, and the
same topic always produces the same script (seed = hash(topic)).
"""
from __future__ import annotations
import argparse, hashlib, json, os, random, re, sys, urllib.parse, urllib.request

WPM = 160
UA = {"User-Agent": "paper-billions-engine/1.0 (research stage; contact: local)"}

# ---------------------------------------------------------------- research
def _get(url: str, timeout: int = 25) -> str:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")

STOPWORDS = {"how", "why", "what", "when", "who", "the", "a", "an", "did", "does", "is", "was",
             "crashed", "collapse", "collapsed", "popped", "failed", "broke", "happened", "happens"}

def search_page(topic: str) -> str | None:
    """Resolve a story topic ("How Tulip Mania Crashed") to a real Wikipedia page title."""
    q = " ".join(w for w in re.split(r"\W+", topic) if w and w.lower() not in STOPWORDS)
    if not q:
        q = topic
    try:
        api = ("https://en.wikipedia.org/w/api.php?action=query&format=json&list=search"
               f"&srlimit=5&srsearch={urllib.parse.quote(q)}")
        j = json.loads(_get(api))
        hits = j.get("query", {}).get("search", [])
        if not hits:
            return None
        want = {w.lower() for w in re.split(r"\W+", q) if w}
        best, best_score = None, -1.0
        for h in hits:
            title_tokens = {w.lower() for w in re.split(r"\W+", h["title"]) if w}
            overlap = len(want & title_tokens) / max(1, len(want))
            if overlap > best_score:
                best, best_score = h["title"], overlap
        return best
    except Exception:
        return None

def wikipedia_research(topic: str, offline_dir: str | None = None) -> dict:
    cache = os.path.join(offline_dir, "research_cache.json") if offline_dir else None
    if cache and os.path.exists(cache):
        return json.load(open(cache))
    out = {"topic": topic, "sources": [], "summary": "", "extract": ""}
    # try the topic itself, then progressively simpler candidates, then search
    cands = [topic]
    stripped = " ".join(w for w in re.split(r"\s+", topic) if w.lower() not in STOPWORDS)
    if stripped and stripped != topic:
        cands.append(stripped)
    resolved = None
    for cand in cands:
        slug = urllib.parse.quote(cand.replace(" ", "_"))
        try:
            s = json.loads(_get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug}"))
            if s.get("extract"):
                resolved = (slug, s)
                break
        except Exception:
            continue
    if resolved is None:
        title = search_page(topic)
        if title:
            slug = urllib.parse.quote(title.replace(" ", "_"))
            try:
                s = json.loads(_get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug}"))
                if s.get("extract"):
                    resolved = (slug, s)
            except Exception as e:
                out["summary_error"] = str(e)[:200]
    if resolved:
        slug, s = resolved
        out["summary"] = article_body(s.get("extract", ""))
        out["title"] = s.get("title", topic)
        out["page"] = s.get("title")
        out["sources"].append(f"https://en.wikipedia.org/wiki/{slug}")
        slug = slug
    else:
        out["summary_error"] = out.get("summary_error", "no page resolved")
        out["title"] = topic
        slug = urllib.parse.quote(topic.replace(" ", "_"))
    try:
        api = ("https://en.wikipedia.org/w/api.php?action=query&format=json&prop=extracts"
               f"&explaintext=1&redirects=1&titles={slug}")
        j = json.loads(_get(api))
        pages = j.get("query", {}).get("pages", {})
        page = next(iter(pages.values())) if pages else {}
        out["extract"] = article_body(page.get("extract", ""))[:60000]
    except Exception as e:
        out["extract_error"] = str(e)[:200]
    if not out["extract"] and cache and os.path.exists(cache):
        # the live fetch failed (rate limit, offline): a cached pass for this film is the same research
        try:
            cached = json.load(open(cache))
            if cached.get("extract"):
                cached["from_cache"] = True
                return cached
        except Exception:
            pass
    if cache and out["extract"]:
        os.makedirs(offline_dir, exist_ok=True)
        json.dump(out, open(cache, "w"), indent=1)
    return out

MONEY = re.compile(r"(?:\$|£|€|¥)\s?\d[\d,.]*\s?(?:billion|million|trillion|thousand|bn|m|k)?|\d[\d,.]*\s?(?:guilders|dollars|euros|pounds|florins|marks)")
YEAR = re.compile(r"\b(1[5-9]\d\d|20\d\d)\b")
NUM = re.compile(r"\b\d[\d,.]*\s?(?:%|percent|billion|million|trillion|thousand|x|times)?\b")

END_SECTIONS = re.compile(r"^\s*(?:={2,}\s*)?(references|see also|external links|further reading|notes|"
                          r"bibliography|citations|sources|footnotes|works cited|gallery)\b", re.I | re.M)


def article_body(t: str) -> str:
    """The article and nothing else.

    A Wikipedia extract ends with its apparatus - the reference list, see-also, external links - and a plaintext
    dump runs them together with the prose. The apparatus is what the reader never reads, so it is cut here rather
    than filtered out later: everything from the first end-matter heading onward is dropped.
    """
    m = END_SECTIONS.search(t)
    return t[:m.start()] if m and m.start() > 200 else t


def strip_markup(t: str) -> str:
    """Article text as sentences: no HTML, no citation markers, no image or table caption fragments."""
    # tag removal never spans text: a mangled tag ("<sup [7]</sup") would otherwise eat the article
    t = re.sub(r"</?sup\b[^<>]{0,24}>?", " ", t)
    t = re.sub(r"</?[a-zA-Z][^<>]{0,80}>", " ", t)
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", t)
    t = re.sub(r"\[\s*\d+\s*\]", " ", t)
    # infobox and table rows ("| Founded | 1914 | | Type | Private |") are columns, not sentences
    t = "\n".join(l for l in t.splitlines() if l.count("|") < 2)
    # a heading or an image caption has no full stop: it fuses into the next sentence if it is kept
    t = "\n".join(l for l in t.splitlines() if not (len(l.strip()) < 70 and not l.strip().endswith((".", "!", "?", '"', ")"))))
    return re.sub(r"[ \t]+", " ", t)


def sentences(text: str) -> list[str]:
    text = re.sub(r"\s+", " ", strip_markup(text))
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(])", text)
    keep = []
    for p in parts:
        p = p.strip()
        if not (40 <= len(p) <= 260):
            continue
        # a caption or a table header is not a claim: it ends on a dash, has an unclosed bracket, or is a
        # column label like "Consumer Price Index (estimate) 1800-"
        if re.search(r"[-\u2013\u2014]\s*$", p) or p.count("(") != p.count(")") or p.count("[") != p.count("]"):
            continue
        if re.search(r"\bConsumer Price Index\b|\bestimate\)", p):
            continue
        if REF.search(p) or not VERBISH.search(p):
            continue
        keep.append(p)
    return keep

CRUFT = re.compile(r"\b(?:retrieved|archived|ISBN|doi|OCLC|in Dutch|\[s\.n\.\]|pl,|Vol\.|"
                   r"citation needed|see also|references|external links|further reading|JSTOR|Wayback)\b", re.I)
# a footnote is not a claim: "14. ^\"Radium dial painters\"", "Kindersley, Nicki (November 15, 2005)", a bare URL
REF = re.compile(r"\u2191|\bwww\.|\bhttps?://|^\s*\d+[\.,]\s|\b(?:19|20)\d{2}-\d{2}-\d{2}\b|"
                 r"\b[A-Z][a-z]+,\s+[A-Z][a-z]+\s*\(|\bpp?\.\s*\d|\bibid\b|\bPDF\b|^\s*[\d\s]{2,}\"|"
                 r"\s[-\u2013]\s", re.I)
# a title, a citation or a caption is not a claim either: a sentence has to state something, so it carries a verb
VERBISH = re.compile(r"\b(?:is|are|was|were|be|been|being|has|have|had|did|does|do|began|become|became|sold|made|"
                     r"make|used|use|died|die|paid|pay|took|take|gave|give|kept|found|won|lost|built|bought|sued|"
                     r"rose|fell|grew|grown|hired|worked|contracted|established|filed|told|said|knew|known|left|"
                     r"went|gone|got|gotten|ran|run|set|saw|seen|led|held|brought|turned|started|stopped|continued)\b",
                     re.I)

def score(s: str) -> float:
    if CRUFT.search(s) or REF.search(s):
        return -10.0
    v = 0.0
    v += 4.0 * len(MONEY.findall(s))
    v += 1.4 * len(YEAR.findall(s))
    v += 0.9 * min(len(NUM.findall(s)), 4)
    v += 2.2 * len(re.findall(r"\b(?:sold for|worth|paid|price of|cost|valued at|peak|collapsed|crash|panic)\b", s, re.I))
    v += 1.0 * len(re.findall(r"\b(?:because|after|before|until|which meant|so that)\b", s, re.I))
    v += 0.7 * len(re.findall(r"\b(?:demand|buyers|sellers|contract|market|tulip|bulb)\b", s, re.I))
    v -= 2.5 * len(re.findall(r"\b(?:edict|banned|reiterated|statute|ordinance|monument)\b", s, re.I))
    v -= 1.2 * len(re.findall(r"\b(?:however|although|according to|scholars|historians|argue)\b", s, re.I))
    v -= 0.02 * max(0, len(s) - 150)
    return v

def extract_facts(r: dict, limit: int = 40) -> list[dict]:
    pool = sentences(r.get("summary", "")) + sentences(r.get("extract", ""))
    # relevance: a sentence that never names the subject is not a fact about it
    toks = {w.lower() for w in re.split(r"\W+", r.get("topic", "")) if len(w) > 3 and w.lower() not in STOPWORDS}
    if toks:
        pool = [x for x in pool if toks & {w.lower() for w in re.split(r"\W+", x)}]
    seen, facts = set(), []
    for s in sorted(pool, key=score, reverse=True):
        k = s[:70].lower()
        if k in seen:
            continue
        seen.add(k)
        facts.append({"text": s, "score": round(score(s), 2),
                      "money": MONEY.findall(s), "years": YEAR.findall(s),
                      "numbers": NUM.findall(s)})
        if len(facts) >= limit:
            break
    return facts

# ---------------------------------------------------------------- language banks
ANALOGIES = {
    "market": [
        "A market is a room full of people who all agree to pretend the same thing is valuable. {thing} was that thing.",
        "Imagine a fruit stall where the oranges cost more than the stall, the street, and the building behind it. That was {thing}.",
    ],
    "tech": [
        "A normal computer chip is one chef cooking a wedding dinner. This one is ten thousand line cooks flipping pancakes at the exact same moment.",
        "Think of it as a highway where every car is also a road. That is what {thing} actually is.",
    ],
    "money": [
        "Money is a promise with a number printed on it. {thing} is what happens when too many people believe the number and nobody checks the promise.",
        "Picture a warehouse where every box is labelled with a number, and the boxes are the only thing inside the boxes.",
    ],
    "company": [
        "A company is a machine that turns confidence into payroll. When the confidence stops, the machine does not slow down. It stops.",
        "Think of {thing} as a shop that only sells one thing: the belief that tomorrow will be bigger than today.",
    ],
}
HOOKS = [
    "It happened in {place}.", "This is the part nobody tells you.", "They had one job.",
    "The number was {number}.", "Nobody blinked for six weeks.",
]
INTERJECTIONS = [
    ("CHAR_EVERYMAN", "Wait. Say that again."), ("CHAR_AUTHORITY", "Not possible."),
    ("CHAR_ANALYST", "Then it stopped."), ("CHAR_INSIDER", "Thirty days."),
    ("CHAR_EVERYMAN", "And if it doesn't sell?"), ("CHAR_AUTHORITY", "Then we hold."),
    ("CHAR_ANALYST", "That is the whole trade."), ("CHAR_EVERYMAN", "So who was buying?"),
]
BEAT_CADENCE = [
    "Here is the part that matters.",
    "Now watch what happens next.",
    "And this is where it turns.",
    "Remember that number.",
    "Stay with me.",
]

def concept_class(topic: str, facts: list[dict]) -> str:
    banks = {
        "market": ["market", "crash", "crashed", "bubble", "price", "mania", "trading", "stock", "ipo", "investor", "panic"],
        "money": ["debt", "dollar", "bond", "currency", "bank", "trillion", "inflation", "deficit"],
        "company": ["company", "founder", "ceo", "startup", "merger", "twitter", "oracle", "elon", "buffett"],
        "tech": ["chip", "semiconductor", "nvidia", "computer", "gpu", "software", "algorithm"],
    }
    t = " " + topic.lower() + " "
    for k, words in banks.items():
        if any(w in t for w in words):
            return k
    blob = " " + " ".join(f["text"] for f in facts[:12]).lower() + " "
    best, best_n = "market", 0
    for k, words in banks.items():
        n = sum(blob.count(w) for w in words)
        if n > best_n:
            best, best_n = k, n
    return best

def pick_place(facts: list[dict], topic: str) -> str:
    blob = " ".join(f["text"] for f in facts[:20])
    for p in ["Amsterdam", "Haarlem", "Leiden", "Netherlands", "Dutch Republic", "New York",
              "Silicon Valley", "Singapore", "Washington", "London", "Tokyo", "Wall Street"]:
        if p in blob or p in topic:
            return p
    MONTHS = {"January","February","March","April","May","June","July","August","September",
              "October","November","December","Dutch","The","This","That","It"}
    for m in re.finditer(r"\b(?:in|at|from|across)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)", blob):
        cand = m.group(1)
        if cand.split()[0] not in MONTHS:
            return cand
    return "the room where it started"

def short_number(facts: list[dict]) -> str:
    for f in facts:
        for m in f["money"] + f["numbers"]:
            if any(c.isdigit() for c in m):
                return m.strip()
    return "one"

# ---------------------------------------------------------------- writer
def beats_for_act(act: int, ctx: dict, budget_words: int, rng: random.Random) -> list[dict]:
    """Compose the beats of one act. Each beat is narration, dialogue or a black card."""
    facts, thing, place, cls = ctx["facts"], ctx["thing"], ctx["place"], ctx["cls"]
    b: list[dict] = []
    if act == 1:
        f0 = facts[0]["text"] if facts else thing
        b.append(dict(kind="narration", voice="narrator", prosody="cold_open",
                      text=f"In {place}, {thing} is about to become the most expensive thing anyone has ever held.", gap_after_ms=140))
        b.append(dict(kind="black_card", text=rng.choice(["the most expensive thing anyone held",
                                                          "and then nobody wanted it",
                                                          "the number stopped being real"]),
                      gap_after_ms=900))
        b.append(dict(kind="dialogue", voice="CHAR_EVERYMAN", prosody="standard",
                      text=rng.choice(["Wait. Say that again.", "Who was buying?", "And then what?"]), gap_after_ms=260))
        b.append(dict(kind="narration", voice="narrator", prosody="cold_open",
                      text="This is not a story about greed. It is a story about a number everyone agreed to believe.", gap_after_ms=200))
    elif act == 2:
        b.append(dict(kind="narration", voice="narrator", prosody="standard",
                      text=f"Start with what {thing} actually was.", gap_after_ms=120))
        if facts:
            b.append(dict(kind="narration", voice="narrator", prosody="standard",
                          text=clean_fact(facts[min(1, len(facts)-1)]["text"]), gap_after_ms=180))
        b.append(dict(kind="narration", voice="narrator", prosody="standard",
                      text=rng.choice(ANALOGIES[cls]).format(thing=thing), gap_after_ms=200))
        b.append(dict(kind="black_card", text="the price stopped describing the thing", gap_after_ms=650))
    elif act == 3:
        b.append(dict(kind="narration", voice="narrator", prosody="fast_list",
                      text="Then three things happened at once. Money got cheap. Stories got better. And nobody asked to see the thing itself.", gap_after_ms=160))
        if len(facts) > 2:
            b.append(dict(kind="narration", voice="narrator", prosody="standard",
                          text=clean_fact(facts[2]["text"]), gap_after_ms=180))
        b.append(dict(kind="narration", voice="narrator", prosody="reveal",
                      text="The price stopped describing the object. It started describing the queue.", gap_after_ms=220))
    elif act == 4:
        b.append(dict(kind="narration", voice="narrator", prosody="standard",
                      text="Escalation looks calm from the outside. Inside, every single person is doing the same arithmetic and hoping someone else is wrong.", gap_after_ms=160))
        if len(facts) > 3:
            b.append(dict(kind="narration", voice="narrator", prosody="standard",
                          text=clean_fact(facts[3]["text"]), gap_after_ms=180))
        b.append(dict(kind="narration", voice="narrator", prosody="reveal",
                      text="One seller. That is all it takes. One seller who wants money more than the story.", gap_after_ms=240))
    else:
        b.append(dict(kind="narration", voice="narrator", prosody="payoff",
                      text="And when it broke, it did not break slowly.", gap_after_ms=160))
        if len(facts) > 4:
            b.append(dict(kind="narration", voice="narrator", prosody="standard",
                          text=clean_fact(facts[4]["text"]), gap_after_ms=180))
        b.append(dict(kind="black_card", text="the number was never real", gap_after_ms=700))
        b.append(dict(kind="narration", voice="narrator", prosody="payoff",
                      text=f"{thing} did not disappear. Only the price did.", gap_after_ms=300))
    return b

def compress_fact(s: str, limit: int = 130) -> str:
    """Demo-length fact: keep the sentence, but end it just after the money/number
    it is about. The number is the reason the beat exists, so it is never cut."""
    s = re.sub(r"\s+", " ", s).strip()
    m = MONEY.search(s)
    if m:
        end = min(len(s), m.end() + 24)
        out = s[:end].rstrip(" ,;.")
        # trim back to a word boundary and close the sentence
        out = re.sub(r"\s+\S*$", "", out) if not out.endswith(("0", "1", "2", "3", "4", "5", "6", "7", "8", "9")) else out
        out = out.rstrip(" ,;") + "."
        if MONEY.search(out):
            return out
    if len(s) <= limit:
        return s
    cut = s[:limit]
    for sep in (",", ";", " which "):
        i = cut.rfind(sep)
        if i > 60:
            return cut[:i].rstrip(" ,;") + "."
    return cut.rstrip(" ,;") + "."

def clean_fact(s: str) -> str:
    s = re.sub(r"\[[0-9]+\]", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = s.replace(";", ",")
    if len(s) > 190:
        cut = s[:190].rsplit(",", 1)[0]
        s = cut + "."
    return s

def add_interjections(beats: list[dict], rng: random.Random) -> list[dict]:
    out, clock, next_at = [], 0.0, rng.uniform(12, 18)
    used_lines = {b.get("text") for b in beats if b["kind"] == "dialogue"}
    for bt in beats:
        words = len(bt.get("text", "").split())
        dur = words / WPM * 60 + bt.get("gap_after_ms", 0) / 1000
        out.append(bt)
        clock += dur
        if bt["kind"] == "narration" and clock >= next_at:
            pool = [x for x in INTERJECTIONS if x[1] not in used_lines] or INTERJECTIONS
            who, line = rng.choice(pool)
            used_lines.add(line)
            out.append(dict(kind="dialogue", voice=who, prosody="standard", text=line, gap_after_ms=260))
            clock = 0.0
            next_at = rng.uniform(12, 18)
    return out

def on_screen_for(beat: dict, i: int, ctx: dict, act: int) -> dict:
    """Director hints: one prop per beat, chosen by what the beat is about, plus the
    stage and camera. One prop keeps the frame readable; the reference does not stack
    competing objects on a single beat."""
    t = beat.get("text", "").lower()
    if beat["kind"] == "black_card":
        return {"stage": "BlackTitleCard", "props": [], "overlay": None, "camera": "static",
                "transition": "BlackTitleCard"}
    money = re.findall(r"(?:\$|£|€|¥|ƒ)\s?\d[\d,.]*\s?(?:billion|million|trillion|thousand)?|\d[\d,.]*\s?(?:guilders|dollars)", beat.get("text", ""), re.I)
    prop = None
    if money:
        prop = {"kind": "CounterBoard", "text": money[0], "position": "top"}
    elif any(w in t for w in ["crash", "broke", "collapse", "slam", "fail", "panic", "shatter"]):
        prop = {"kind": "DestructibleBeam", "position": "center"}
    elif any(w in t for w in ["more than", "twice", "versus", "compared", "cheaper", "expensive"]):
        prop = {"kind": "ScaleProp", "position": "center"}
    elif any(w in t for w in ["price", "rose", "climbed", "fell", "stopped", "queue", "demand", "market"]):
        prop = {"kind": "ChartTrack", "position": "center",
                "series": [4, 6, 9, 14, 22, 35, 58, 91, 120, 96, 61, 33]}
    elif any(w in t for w in ["paid", "bought", "sold", "money", "guilders", "dollars", "worth"]):
        prop = {"kind": "ReceiptMachine", "position": "right"}
    elif any(w in t for w in ["nobody asked", "checks", "inspection", "quality", "risk"]):
        prop = {"kind": "GaugeProp", "position": "right"}
    else:
        rot = [{"kind": "GaugeProp", "position": "right"},
               {"kind": "ReceiptMachine", "position": "right"},
               {"kind": "ChartTrack", "position": "center",
                "series": [3, 5, 8, 12, 19, 28, 41, 63, 88, 71, 44, 22]},
               {"kind": "ScaleProp", "position": "center"}]
        prop = rot[i % len(rot)]
    stage = "Stage25D"
    if act >= 2 and i % 5 == 4:
        stage = "Stage3DTrack"
    if act >= 2 and i % 7 == 6:
        stage = "Stage3DVault"
    return {"stage": stage, "props": [prop], "overlay": None,
            "camera": "push_in" if i % 3 == 0 else ("static" if i % 3 == 1 else "pull_back"),
            "transition": "cut"}

def pick_facts(facts: list[dict], n: int = 8) -> list[dict]:
    """Distinct, drama-first facts: money first, then collapse language, then dates."""
    def kind(f):
        s = f["text"].lower()
        if MONEY.search(f["text"]):
            return 0
        if re.search(r"collapse|crash|panic|sold|price|peak", s):
            return 1
        if YEAR.search(f["text"]):
            return 2
        return 3
    ranked = sorted([f for f in facts if f["score"] > 0], key=lambda f: (kind(f), -f["score"]))
    out, seen = [], set()
    for f in ranked:
        sig = set(re.findall(r"[a-z]{5,}", f["text"].lower()))
        if sig and len(sig & seen) / len(sig) > 0.6:
            continue
        out.append(f); seen |= sig
        if len(out) >= n:
            break
    return out or facts[:n]

CHAPTER_TITLES = ["Cold open", "Setup", "Mechanism", "Escalation", "Payoff", "The Reckoning",
                 "What It Cost", "What It Left Behind"]


def build_script(topic: str, research: dict, demo: bool, chapters: int = 5) -> dict:
    rng = random.Random(int(hashlib.sha256(topic.encode()).hexdigest()[:8], 16))
    facts = pick_facts(extract_facts(research))
    if not facts:
        facts = [{"text": f"{topic} is the subject of this film.", "score": 0, "money": [], "years": [], "numbers": []}]
    cls = concept_class(topic, facts)
    thing = topic.replace("How ", "").replace("Why ", "").strip().rstrip("?")
    thing = re.sub(r"\s+(Crashed|Collapsed|Popped|Failed|Burst|Bursting|Broke|Blew Up)$", "", thing, flags=re.I).lower()
    place = pick_place(facts, topic)
    if place == "the room where it started":
        hint = pick_place([{"text": (research.get("summary") or "") + " " + (research.get("extract") or "")[:4000]}], topic)
        place = hint
    ctx = {"facts": facts, "thing": thing, "place": place, "cls": cls}
    if demo:
        money_fact = next((f for f in facts if MONEY.search(f["text"])), facts[min(1, len(facts) - 1)])
        who, line = rng.choice(INTERJECTIONS)
        beats = [
            dict(kind="narration", voice="narrator", prosody="cold_open",
                 text=f"In {ctx['place']}, {thing} is about to become the most expensive thing anyone has ever held.",
                 gap_after_ms=90),
            dict(kind="black_card", text=rng.choice(["the most expensive thing anyone held",
                                                     "and then nobody wanted it"]), gap_after_ms=500),
            dict(kind="dialogue", voice="CHAR_EVERYMAN", prosody="standard",
                 text=rng.choice(["Wait. Say that again.", "Who was buying?"]), gap_after_ms=150),
            dict(kind="narration", voice="narrator", prosody="standard",
                 text=compress_fact(money_fact["text"]), gap_after_ms=110),
            dict(kind="dialogue", voice="CHAR_ANALYST", prosody="standard",
                 text="That is the whole trade.", gap_after_ms=150),
            dict(kind="narration", voice="narrator", prosody="reveal",
                 text="The price stopped describing the object. It started describing the queue.", gap_after_ms=120),
            dict(kind="black_card", text="the price stopped describing the thing", gap_after_ms=650),
        ]
        for i, bt in enumerate(beats):
            bt["id"] = f"d{i}"
            bt["act"] = 1 if i < 3 else 2
            bt["on_screen"] = on_screen_for(bt, i, ctx, bt["act"])
        acts = [
            {"act": 1, "title": "Cold open", "beats": [b for b in beats if b["act"] == 1]},
            {"act": 2, "title": "Setup", "beats": [b for b in beats if b["act"] == 2]},
        ]
    else:
        acts = []

    n_acts = 2 if demo else max(2, min(8, chapters))
    # A 2- or 3-chapter cut is a TEST CUT, not a shortened film: it keeps the cold open and the payoff and drops
    # the middle chapters, so the cut still ends on the story's landing rather than stopping after the setup.
    if not demo and n_acts < 5:
        pick = [1] + list(range(2, n_acts)) + [5]
        pick = sorted(set(pick))[:n_acts]
        acts = []
        for a in pick:
            raw = add_interjections(beats_for_act(a, ctx, 0, rng), rng)
            beats = []
            for i, bt in enumerate(raw):
                bt = dict(bt); bt["id"] = f"a{a}b{i}"; bt["act"] = a
                bt["on_screen"] = on_screen_for(bt, i, ctx, a)
                beats.append(bt)
            acts.append({"act": a, "title": CHAPTER_TITLES[a - 1], "beats": beats})
        n_acts = None
    for a in ([] if (demo or n_acts is None) else range(1, n_acts + 1)):
        raw = beats_for_act(a, ctx, 0, rng)
        raw = add_interjections(raw, rng)
        beats = []
        for i, bt in enumerate(raw):
            bt = dict(bt)
            bt["id"] = f"a{a}b{i}"
            bt["act"] = a
            bt["on_screen"] = on_screen_for(bt, i, ctx, a)
            beats.append(bt)
        acts.append({"act": a, "title": CHAPTER_TITLES[a - 1], "beats": beats})
    words = sum(len(b.get("text", "").split()) for a in acts for b in a["beats"])
    script = {"topic": topic, "concept_class": cls, "place": ctx["place"], "thing": thing,
              "wpm": WPM, "acts": acts, "word_count": words,
              "est_narration_s": round(words / WPM * 60, 1),
              "sources": research.get("sources", []), "facts_used": facts[:8]}
    return script

def write_facts_md(proj_dir: str, research: dict, facts: list, limit: int = 10):
    """Write the film's FACTS.md from the research pass if it does not have one yet.

    The fact gate reads FACTS.md before the voice runs, so a brand new topic has to arrive at that gate with a
    file. This seeds it from the sources the research pass actually read: one bullet per claim, each carrying its
    source URL. It never overwrites an existing file, because a hand-written claim set is better than a scraped one.
    """
    path = os.path.join(proj_dir, "FACTS.md")
    if os.path.exists(path):
        return path, False
    if not facts:
        return path, False
    src = (research.get("sources") or [""])[0] or "research pass"
    lines = [f"# FACTS - {research.get('topic', '')}".rstrip(), "",
             "Claims this film may make, each with its source. Seeded from the research pass; correct or add by hand",
             "and keep a source on every line. The fact gate reads this file before the voice runs.", ""]
    for f in facts[:limit]:
        t = " ".join(f["text"].split())
        lines.append(f"- {t} [source: {src}]")
    open(path, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    return path, True


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--topic", required=True)
    ap.add_argument("--demo", action="store_true")
    ap.add_argument("--out", required=True)
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--chapters", type=int, default=5,
                    help="how many chapters the film has (2-8). A 2- or 3-chapter run is a TEST CUT: cold open + payoff")
    a = ap.parse_args(argv)
    os.makedirs(a.out, exist_ok=True)
    research = wikipedia_research(a.topic, offline_dir=a.out)
    if not research.get("extract"):
        sys.exit(f"error: research found no source text for {a.topic!r} "
                 f"({research.get('summary_error') or research.get('extract_error') or 'no page'}). "
                 f"A film is not built on an empty source: fix the fetch, or drop a researched "
                 f"out/research_cache.json in place.")
    json.dump(research, open(os.path.join(a.out, "research.json"), "w"), indent=1)
    script = build_script(a.topic, research, a.demo, a.chapters)
    json.dump(script, open(os.path.join(a.out, "script.json"), "w"), indent=1)
    fpath, made = write_facts_md(os.path.dirname(os.path.abspath(a.out)), research, extract_facts(research))
    print(f"[1] facts: {'seeded' if made else 'kept'} {fpath}")
    print(f"[1] research: {len(extract_facts(research))} facts, {len(research.get('extract',''))} chars source")
    print(f"[1] chapters: " + ", ".join(x["title"] for x in script["acts"]))
    print(f"[1] script: {script['word_count']} words, ~{script['est_narration_s']}s narration, "
          f"{sum(len(x['beats']) for x in script['acts'])} beats, class={script['concept_class']}, place={script['place']}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
