"""Read the number a beat actually says, so a prop can show that number instead of a placeholder.

The scripts spell numbers out ("five point two billion dollars", "thirteen thousand one hundred and
eighty two"), because the voice reads the text. This module turns those words back into a value and a
unit, and formats the value the way the prop should draw it ("$5.2B", "11,153", "174", "55.5%").

Nothing here invents a number: if the text carries none, parse() returns an empty list and the caller
must skip the prop.
"""
from __future__ import annotations
import re

ONES = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15,
    "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19,
}
TENS = {"twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80,
        "ninety": 90}
SCALES = {"hundred": 100.0, "thousand": 1e3, "million": 1e6, "billion": 1e9, "trillion": 1e12}
CURRENCY = {"dollar": "$", "dollars": "$", "usd": "$", "pound": "\u00a3", "pounds": "\u00a3",
            "euro": "\u20ac", "euros": "\u20ac"}
# words that belong to a number phrase and must never become a caption
NUMBER_WORDS = set(ONES) | set(TENS) | set(SCALES) | {"point", "and", "a", "an", "of"}
STOP = {"the", "a", "an", "and", "or", "but", "that", "this", "was", "is", "were", "are", "had", "has",
        "have", "it", "its", "in", "on", "at", "by", "for", "with", "to", "from", "as", "they", "we",
        "he", "she", "you", "i", "his", "her", "their", "our", "there", "then", "than", "so", "if",
        "not", "no", "now", "right", "still", "already", "more", "most", "half", "than"}


class Num:
    """One number read out of a beat."""

    __slots__ = ("value", "unit", "raw", "noun")

    def __init__(self, value: float, unit: str, raw: str, noun: str = ""):
        self.value = value
        self.unit = unit          # "$", "%", or "" for a plain count
        self.raw = raw            # the words it came from, for the record
        self.noun = noun          # what the number counts ("satellites"), never a currency

    def __repr__(self):
        return f"Num({self.value}, {self.unit!r}, {self.raw!r})"

    @property
    def text(self) -> str:
        return fmt(self.value, self.unit)


def fmt(value: float, unit: str = "") -> str:
    """The way a prop draws it: $5.2B, 13.6M, 11,153, 174, 55.5%."""
    v = float(value)
    if unit == "$":
        if v >= 1e9:
            return f"${v / 1e9:.1f}B".replace(".0B", "B")
        if v >= 1e6:
            return f"${v / 1e6:.1f}M".replace(".0M", "M")
        return f"${v:,.0f}"
    if unit == "%":
        return f"{v:g}%"
    if unit == "year":
        return f"{v:.0f}"
    if v >= 1e9:
        return f"{v / 1e9:.1f}B".replace(".0B", "B")
    if v >= 1e6:
        return f"{v / 1e6:.1f}M".replace(".0M", "M")
    return f"{v:,.0f}"


def _tokens(text: str) -> list[str]:
    return re.findall(r"[a-z]+|\d[\d,]*(?:\.\d+)?|\$|%", (text or "").lower())


def parse(text: str) -> list[Num]:
    """Every number in the sentence, in order, with the unit it was said with."""
    toks = _tokens(text)
    out: list[Num] = []
    i = 0
    while i < len(toks):
        t = toks[i]
        # a literal digit group ("11,153", "5.2")
        if re.match(r"^\d", t):
            raw = t
            v = float(t.replace(",", ""))
            unit = ""
            j = i + 1
            if j < len(toks) and toks[j] in SCALES:
                v *= SCALES[toks[j]]
                raw += " " + toks[j]
                j += 1
            unit, j = _unit_at(toks, j)
            if unit == "" and re.fullmatch(r"\d{4}[,.;:!?]?", raw) and 1400 <= v <= 2100:
                unit = "year"            # "in 1949": a year reads 1949, never 1,949
            out.append(Num(v, unit, raw, _noun_at(toks, j)))
            i = j
            continue
        # spelled-out number words
        if t in ONES or t in TENS or t == "point":
            v, j, words = _read_words(toks, i)
            if words:
                unit, j = _unit_at(toks, j)
                bare_one = (v == 1 and unit == "" and words == ["one"])
                if not bare_one:                 # "one company" is an article, not a value
                    out.append(Num(v, unit, " ".join(words), _noun_at(toks, j)))
                i = j
                continue
        i += 1
    return out


SKIP_NOUN = set("""the a an of in on at to for from with about around nearly roughly over under per
each every total last next first second third quarter year years month months week weeks day days hour hours
minute minutes ago since after before than is are was were be been that this these those it its and or but""".split())


def _noun_at(toks: list[str], j: int) -> str:
    """The count noun right after a number: "11,153 satellites" -> "satellites".

    A counter labelled with the wrong noun reads as a different fact ("EARTH 11,153"), so the prop
    takes the word the number actually counts. Currency and percent amounts return "" and keep the
    beat tag instead, because "DOLLARS $5.2B" says less than "STARLINK $5.2B".
    """
    for t in toks[j:j + 4]:
        if (t in SKIP_NOUN or t in NUMBER_WORDS or t in CURRENCY or t in ("$", "%", "percent")
                or t in VERBS or t in ADVERBS or t in PRONOUNS or t in ("down", "up", "out", "off", "back")):
            continue
        if not t.isalpha() or len(t) < 3:
            return ""
        if t.endswith(("ed", "ing", "ly")):
            return ""
        return t
    return ""


def _unit_at(toks: list[str], j: int) -> tuple[str, int]:
    """Consume the unit that follows a number: currency, percent, or nothing."""
    if j < len(toks) and toks[j] in CURRENCY:
        return CURRENCY[toks[j]], j + 1
    if j < len(toks) and toks[j] == "percent":
        return "%", j + 1
    if j < len(toks) and toks[j] == "$":
        return "$", j + 1
    return "", j


def _read_words(toks: list[str], i: int) -> tuple[float, int, list[str]]:
    """Read one spelled-out number starting at toks[i], including "five point two billion"."""
    total = 0.0
    current = 0.0
    words: list[str] = []
    j = i
    frac: list[int] | None = None
    while j < len(toks):
        t = toks[j]
        if t == "point" and frac is None:
            frac = []
            words.append(t)
            j += 1
            continue
        if frac is not None:
            if t in ONES and ONES[t] < 10:
                frac.append(ONES[t])
                words.append(t)
                j += 1
                continue
            if t in SCALES and t != "hundred":
                v = (total + current + float("0." + "".join(str(d) for d in frac))) * SCALES[t]
                words.append(t)
                return v, j + 1, words
            break
        if t in ONES:
            current += ONES[t]
            words.append(t)
            j += 1
            continue
        if t in TENS:
            current += TENS[t]
            words.append(t)
            j += 1
            continue
        if t == "hundred":
            current = max(current, 1) * 100
            words.append(t)
            j += 1
            continue
        if t in SCALES and t != "hundred":
            total += max(current, 1) * SCALES[t]
            current = 0.0
            words.append(t)
            j += 1
            continue
        if t == "and" and words:
            j += 1
            continue
        break
    v = total + current
    if frac:
        v += float("0." + "".join(str(d) for d in frac))
    return v, j, words


def first(text: str) -> Num | None:
    got = parse(text)
    return got[0] if got else None


VERBS = set("""put puts putting made make makes making gave give gives given took take takes taken
got get gets gotten let lets kept keep keeps held hold holds went go goes gone came come comes does do did
done says say said tell told want wants wanted need needs needed use uses used pay pays paid bring brings
brought launch launches launched build builds built being been having have has had""".split())
ADVERBS = set("""now then still just also only very more most than too so such even ever never always
here there right away again already almost quite rather much many few less least own same other another
all both each every some any not""".split())
PRONOUNS = set("""them these those they their theirs there this that these it its itself we us our
you your yours he him his she her hers i me my mine who whom whose what which one ones""".split())
NOUNISH_BLOCK = VERBS | ADVERBS | PRONOUNS


def noun_tag(text: str, words: int = 2, limit: int = 18) -> str:
    """A short tag taken from the beat's own words: never a number word, never a sentence.

    This replaces the canned label pools. It only ever shows words the beat actually says, and it
    refuses to make a tag out of number words, which is what produced "STARLINK BROUGHT IN FIVE".
    A proper noun the beat capitalises itself leads the tag ("STARLINK DOLLARS"): a label that
    starts with a verb reads like a sliced sentence ("COMPANY PUT", "SPACEX THESE").
    """
    raw = [w.strip(".,;:!?\"'()") for w in (text or "").split()]
    low = [w.lower() for w in raw if w]

    def ok(w):
        return (bool(w) and w not in NUMBER_WORDS and w not in STOP and w not in NOUNISH_BLOCK
                and len(w) > 2 and not w.endswith(("ed", "ing", "ly")))

    proper = [w for w in low if w in low and ok(w) and raw[low.index(w)][:1].isupper()]
    out = []
    if proper:
        lead = proper[0]
        out.append(lead)
        i = low.index(lead)
        for w in low[i + 1:]:
            if ok(w) and w not in out:
                out.append(w)
                break
        if len(out) < words:
            for w in reversed(low[:i]):
                if ok(w) and w not in out:
                    out.append(w)
                    break
    else:
        for w in low:
            if len(out) >= words:
                break
            if ok(w) and w not in out and len(" ".join(out + [w])) <= limit:
                out.append(w)
    tag = []
    for w in out[:words]:
        if len(" ".join(tag + [w])) > limit and tag:
            break
        tag.append(w)
    return " ".join(tag).upper()[:limit]
