#!/usr/bin/env python3
"""factcheck.py : the pre-voice fact gate.

  factcheck.py --project projects/netflix            # check, exit 1 on any unverified claim
  factcheck.py --project projects/netflix --json     # machine-readable report

Runs BEFORE the voice is generated, because a wrong fact that reaches the voice has to be re-recorded. It reads
the film's own FACTS.md (the claims the film is allowed to make, each with its source) and the script's narration,
and it fails when the narration says something FACTS.md does not carry.

Rules:
  * every number, year, percentage and money figure spoken in the narration must appear in FACTS.md
  * every claim line in FACTS.md must carry a source (a URL, or a bracketed citation)
  * every narration beat must be covered by at least one FACTS.md line that shares its distinctive words
A film with no FACTS.md fails: the gate exists so that a film cannot be voiced without one.
"""
import argparse, json, os, re, sys

NUM = re.compile(r"(?:[$£€]\s?\d[\d,.]*\s?(?:billion|million|thousand|bn|m|k)?|\b(?:19|20)\d{2}\b|\b\d[\d,.]*\s?(?:billion|million|thousand|percent|%|bn)\b|\b\d{2,}\b)", re.I)
STOP = set("the a an and or but of to in on at for with from is was were be been it its this that these those as by".split())


def words(s):
    return [w for w in re.findall(r"[a-z0-9$%]+", s.lower()) if w not in STOP and len(w) > 2]


ONES = {"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
        "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15,
        "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19}
TENS = {"twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90}
SCALE = {"hundred": 100, "thousand": 1000, "million": 10 ** 6, "billion": 10 ** 9, "trillion": 10 ** 12}


def spelled_numbers(text):
    """The numbers a narration says out loud.

    The schema tells an author to spell numbers out ("more than fifty dead by nineteen twenty seven"), and a gate
    that reads digits only reports zero figures on exactly the sentences that carry the film. This reads the words
    and returns the values as strings, so they compare against FACTS.md the same way a digit does.
    """
    toks = re.findall(r"[a-z]+", (text or "").lower())
    out, cur, i = [], None, 0
    while i < len(toks):
        t = toks[i]
        if t in ONES or t in TENS:
            v = ONES.get(t, TENS.get(t))
            if cur is None:
                cur = v
            elif cur == 19 and 10 <= v < 100:
                cur = 1900 + v                      # "nineteen twenty..." starts a year
            elif cur < 100 and v < 100:
                cur += v
            else:
                cur += v
            i += 1
            continue
        if t in SCALE:
            cur = (cur if cur is not None else 1) * SCALE[t]
            i += 1
            continue
        if t == "and" and cur is not None:
            i += 1
            continue
        if cur is not None:
            out.append(cur)
            cur = None
        i += 1
    if cur is not None:
        out.append(cur)
    return [str(v) for v in out]


SCALED = re.compile(r"(\d[\d,\.]*)\s*(thousand|million|billion|trillion|k|m|bn)\b", re.I)
SCALE_V = {"thousand": 10 ** 3, "k": 10 ** 3, "million": 10 ** 6, "m": 10 ** 6, "billion": 10 ** 9,
           "bn": 10 ** 9, "trillion": 10 ** 12}


def scaled_numbers(text):
    """'$50 million' and '50m' are the same claim as 50000000, and a fact file may write either."""
    out = []
    for m in SCALED.finditer(text or ""):
        try:
            v = float(m.group(1).replace(",", ""))
        except ValueError:
            continue
        out.append(str(int(v * SCALE_V[m.group(2).lower()])))
    return out


def norm_num(s):
    return re.sub(r"[\s,$£€]", "", s.lower()).replace("percent", "%")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    proj = os.path.abspath(a.project)
    facts_path = os.path.join(proj, "FACTS.md")
    script_path = os.path.join(proj, "out", "script.json")
    problems, notes = [], []

    if not os.path.exists(script_path):
        sys.exit(f"error: {script_path} not found (run the research/script stage first)")
    if not os.path.exists(facts_path):
        problems.append({"kind": "no_facts_file", "detail": f"{facts_path} is missing: a film cannot be voiced "
                          f"before its claims are written down with sources"})
        facts_text, fact_lines = "", []
    else:
        facts_text = open(facts_path, encoding="utf-8").read()
        # a claim is a bullet and everything under it until the next bullet: a wrapped paragraph is one claim
        fact_lines, cur = [], None
        for l in facts_text.splitlines():
            t = l.strip()
            if not t or t.startswith("#"):
                continue
            if t.startswith(("-", "*")):
                if cur:
                    fact_lines.append(cur)
                cur = t.lstrip("-* \t")
            elif cur is not None:
                cur += " " + t
        if cur:
            fact_lines.append(cur)

    sc = json.load(open(script_path))
    beats = list(sc.get("beats") or [])
    for act in sc.get("acts") or []:
        beats += list(act.get("beats") or [])
    spoken_nums = {}
    for b in beats:
        txt = b.get("text", "")
        for n in NUM.findall(txt):
            spoken_nums.setdefault(norm_num(n), []).append(b.get("id"))
        for n in spelled_numbers(txt):
            spoken_nums.setdefault(n, []).append(b.get("id"))
    # a script that plainly counts something but yields no figure means the gate cannot see the claims, which is
    # worse than no gate: it prints PASS. Say so instead.
    if beats and not spoken_nums:
        joined = " ".join(b.get("text", "") for b in beats).lower()
        if re.search(r"\d", joined) or re.search(r"\b(?:one|two|three|four|five|six|seven|eight|nine|ten|"
                                                  r"twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|"
                                                  r"hundred|thousand|million|billion)\b", joined):
            problems.append({"kind": "figures_unreadable",
                             "detail": "the narration states figures but the gate found none: it cannot verify "
                                       "claims it cannot read"})

    if not fact_lines:
        problems.append({"kind": "no_claims", "detail": "FACTS.md carries no claim lines: an empty claim set cannot "
                          "verify anything, so the gate does not pass it"})
    if fact_lines:
        # every claim line carries a source
        for l in fact_lines:
            if not re.search(r"https?://|\b(19|20)\d{2}\b\s*(?:report|filing|article)?|\[\d+\]|\((?:source|src)", l, re.I) and "source:" not in l.lower():
                problems.append({"kind": "no_source", "detail": l[:160]})
        have = norm_num(facts_text) + " " + " ".join(spelled_numbers(facts_text) + scaled_numbers(facts_text))
        for n, ids in spoken_nums.items():
            if n not in have:
                problems.append({"kind": "number_not_in_facts", "value": n, "beats": ids})
        fact_words = set(words(facts_text))
        for b in beats:
            txt = b.get("text", "")
            bw = set(words(txt))
            # a beat is a claim when it names something or states a figure. A closing line of judgement ("the biggest
            # threat is rarely a rival that looks like you") is a conclusion, and conclusions do not need sources.
            PRON = set("The A An It Its It's In But And Or Today Then Now That This These Those They Their He She We I If "
                       "When After Before So As At By For From On To With Not No Yes Nobody Everyone Someone Because While".split())
            # a capital only counts when it is not just the first word of a sentence
            body = re.sub(r"^\W*[A-Z][a-zA-Z]*", "", txt)
            body = re.sub(r"(?<=[.!?]\s)[A-Z][a-zA-Z]*", "", body)
            names = [w for w in re.findall(r"\b[A-Z][a-zA-Z]+\b", body) if w not in PRON]
            claimy = bool(NUM.search(txt)) or bool(names)
            if claimy and bw and len(bw & fact_words) < max(2, len(bw) // 4):
                problems.append({"kind": "beat_not_covered", "beat": b.get("id"), "text": txt[:120]})
    notes.append(f"{len(beats)} beats, {len(spoken_nums)} spoken figures, {len(fact_lines)} fact lines")

    ok = not problems
    rep = {"ok": ok, "project": os.path.basename(proj), "notes": notes, "problems": problems}
    if a.json:
        print(json.dumps(rep, indent=1))
    else:
        print(f"factcheck: {'PASS' if ok else 'FAIL'} ({notes[0]})")
        for p in problems:
            print(f"  [{p['kind']}] {p.get('detail') or p.get('value') or p.get('beat')} {p.get('beats') or p.get('text') or ''}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
