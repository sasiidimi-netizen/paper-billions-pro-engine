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

    __slots__ = ("value", "unit", "raw")

    def __init__(self, value: float, unit: str, raw: str):
        self.value = value
        self.unit = unit          # "$", "%", or "" for a plain count
        self.raw = raw            # the words it came from, for the record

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
            out.append(Num(v, unit, raw))
            i = j
            continue
        # spelled-out number words
        if t in ONES or t in TENS or t == "point":
            v, j, words = _read_words(toks, i)
            if words:
                unit, j = _unit_at(toks, j)
                bare_one = (v == 1 and unit == "" and words == ["one"])
                if not bare_one:                 # "one company" is an article, not a value
                    out.append(Num(v, unit, " ".join(words)))
                i = j
                continue
        i += 1
    return out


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


def noun_tag(text: str, words: int = 2, limit: int = 18) -> str:
    """A short tag taken from the beat's own words: never a number word, never a sentence.

    This replaces the canned label pools. It only ever shows words the beat actually says, and it
    refuses to make a tag out of number words, which is what produced "STARLINK BROUGHT IN FIVE"."""
    toks = [w.strip(".,;:!?\"'").lower() for w in (text or "").split()]
    keep = [w for w in toks if w and w not in NUMBER_WORDS and w not in STOP and len(w) > 2]
    # a caption is a label, not a sentence: verbs and adverbs ("brought", "circling", "launched")
    # make it read like a sliced sentence, so they are dropped
    keep = [w for w in keep if not w.endswith(("ed", "ing", "ly"))] or keep[:1]
    out = []
    for w in keep[:words]:
        candidate = " ".join(out + [w]).upper()
        if len(candidate) > limit and out:
            break
        out.append(w)
    return " ".join(out).upper()[:limit]
