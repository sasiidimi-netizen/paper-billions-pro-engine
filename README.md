# paper-billions-pro-engine

One engine for full-length, $0 Paper Billions–style documentaries: the **look** of `animated-money-docs`
(three.js sets, brush ink, cel shading, drawn characters, real foley) driven by the **automation** of
`paper-billions-engine` (Wikipedia research, edge-tts narration, faster-whisper word alignment, a word-timed
director, ducked music and -14 LUFS mastering).

No paid API, no key, no cloud render. Everything here runs on a laptop-class CPU.

```
python run.py --project projects/myfilm --topic "How the South Sea Bubble Burst" --chapters 5 --stages all
python run.py --project projects/myfilm --stages render --budget 100     # repeat until it prints DONE
python run.py --project projects/myfilm --stages encode,checks
```

---

## 0. From a clean checkout

```
pip install -r requirements.txt          # edge-tts, faster-whisper, numpy
npm install                              # three.js, the renderer's only dependency
export FFMPEG=$(command -v ffmpeg)

python run.py --project projects/myfilm --topic "How the South Sea Bubble Burst" --chapters 5 --size 1280x720 --stages all
```

Stages, in order: `research, facts, tts, director, briefs, voice, sectionqa, mouths, mix, render, encode, checks`.
Each stage can be run alone, and every stage is resumable.

Two gates run inside that list and are not optional:

* **facts** (`tools/factcheck.py`) runs *before* the voice. It reads `projects/<film>/FACTS.md`, one claim per
  bullet with its source, and fails the run when the narration states a figure or a named claim that FACTS.md
  does not carry, or when FACTS.md has no claim lines at all. The research stage seeds FACTS.md from the sources
  it read; correct and extend it by hand before you voice a film. A film is never voiced on an unwritten claim.
* **sectionqa** (`tools/section_qa.py`) runs after the voice timeline exists. It renders one still per shot in
  every section, measures each one, and flags a shot that is black, flat, blown, or shot from below eye level.

`node tools/propcheck.mjs projects/<film>` and `node tools/slotcheck.mjs --project projects/<film> --size 1280x720`
check the labels, counters and layout on a built film.

A film's own data lives in its project folder: `FACTS.md`, `script.json` (or an authored script), `shot_fixes.json`
and `set_patch.json`. `engine/` is generic and is never edited for a topic.

---

## 1. What is merged, and where the seam is

| Stage | Comes from | What it does |
|---|---|---|
| 1 research + script | paper-billions-engine | Wikipedia REST + search → scored facts → a chapter script (2–8 chapters) |
| 2 tts + align | paper-billions-engine | edge-tts multi-voice, one call per beat; faster-whisper `base` int8 word timestamps |
| 3 director | paper-billions-engine | beats + word times → `out/timeline.json`: cuts on words, props per beat, title cards, SFX cues |
| **4 shot briefs** | **new, this merge** | `timeline.json` → **three.js shot briefs** (`shots.json`) + `project.json` |
| 5 audio mix | paper-billions-engine | music ducked to -22 dB under speech / -14 dB in pauses, hard cut to silence on cards, -14 LUFS / -1.5 dBTP |
| render | animated-money-docs engine, chunked renderer new | one JPEG per frame, browser restarted per chunk, resumable |
| encode | new | frames → h264 chunks → **lossless concat** → mux with the master, true-peak walk |
| checks | animated-money-docs | `editcheck.py` (cut grammar), `audiocheck.py` (sound numbers), `stillcheck.py` (grade stats) |

### The seam: the director emits shot briefs, not Remotion props

This is the one architectural decision the merge needed. `paper-billions-engine`'s stage 3 emits a timeline
of **Remotion** shots (`stage: Stage3DTrack`, `room: office`, `props: [CounterBoard]`, `transition: WhipPan`).
`animated-money-docs` renders shots as `{set, cam, move, act, cue, fg, tag, counter}` and owns its own frame
loop, camera grammar and acting system.

So stage 4 does not translate React props into three.js props. It **re-directs**:

- the cut times survive (every cut still lands on a spoken word),
- the chapter structure survives as chapter cards and marker tags,
- the black title cards survive as the engine's typing cards,
- the per-beat prop hint is re-cast into the reference's data-prop vocabulary, drawn by the engine's own
  brush-ink overlay (`engine/js/props2d.js`: tipping scale, analog gauge, rolling counter, glowing area chart,
  receipt printer, polaroid, lower-third),
- the SFX cue list survives untouched for stage 5,
- the "no empty shot" rule survives: a picture with no character gets a character, a set that places no cast
  gets a data prop, and every shot is checked for an object before it is written.

### Dropped, on purpose

- `remotion/src/` in full: `MainVideo`, the 3 transitions, the 5 stages, `CharacterRig`, `FacialStates`,
  the 8 SVG props, the generated `timeline.generated.ts` / `props.generated.ts`.
- The generated head PNGs and the `rembg`/Wikimedia prop art (replaced by drawn three.js sets and brush-inked
  overlay props).
- `Stage25D` / `Stage3DTrack` / `Stage3DVault` / `WindowBackdrop`, `x_pct` character placement, and the
  `WhipPan` / `NestedZoomOut` / `SplitScreen3Col` transition names. The engine has its own camera grammar
  (push, pan, static, whip-in) and its own depth cues (foreground groups + depth of field).
- ElevenLabs: the voice path is edge-tts only. `tts.py`, `voice_build.py`, `voices.py` and the ElevenLabs
  key handling from `animated-money-docs` are not used.

## 2. Sets

The shipped seven (`city`, `floor`, `server`, `rack`, `desk`, `den`, `court`) plus five new dressed sets written
for long-form (`engine/js/sets/pro.js`):

| Set | What is in it | Foreground groups |
|---|---|---|
| `boardroom` | long table, glass wall over a night city, wall screen, brass pendants, chairs, papers, water | `boardFgWide`, `boardFgScreen` |
| `vault` | steel door with its wheel, deposit boxes, ledgers, counting table under a brass lamp | `vaultFgDoor`, `vaultFgTable` |
| `stage` | red curtains, mic stand, spotlight cones, audience heads in the dark, boards | `stageFgMic`, `stageFgWide` |
| `restaurant` | bistro table with candle, wine, window bokeh, hanging lamps, bottle shelf | `restFgTwo`, `restFgTable` |
| `map_room` | wall map with pins and strings, glowing light table, binder shelves, stool | `mapFgTable`, `mapFgWall` |

Each places its own cast, has warm practicals, far bokeh, something that moves in every shot, and its own ink
distance (`INK_FAR` in `engine/js/main.js`).

## 3. What this machine can render, and in how long

Measured on the box this was built on (1 core, 2 GB RAM, no GPU, software WebGL):

| | measured |
|---|---|
| 960x540, JPEG frame | **0.40–0.54 s/frame** |
| engine boot per browser session | **0.7 s** |
| headless Chrome lifetime | killed between 40 and 110 frames (hence the chunking) |
| 1080p | **does not render here**: the browser process is killed before the first frame |
| 44.8 s film (1,344 frames) | **~11 minutes** |

So, honestly, in one line: **this box gives 960x540 upscaled, not 1080p and not 4K.** The code takes
`--size 1920x1080` and works unchanged, but on 1 core / 2 GB with software WebGL the browser is killed before the
first 1080p frame; a machine with a GPU renders 1080p with the same commands.

- **960x540 overnight (8 h)**: about 55,000 frames = **30 minutes of film at 30 fps**. A 20–30 minute episode
  fits in one night, with the render resumable across as many runs as you like.
- **1080p on this box**: not possible. The code is resolution-agnostic (`project.json → size`, the renderer's
  `--size`, and the overlay scales itself), so 1080p works on a machine with a GPU or more RAM. Nothing else
  changes.
- **The three.js path is ~3x the cost of the Remotion path** the original engine used (0.5 s vs 0.16 s/frame at
  these sizes), and that is the price of the drawn look: 5 extra scene passes (ink pre-pass, normal/depth,
  grade, whip) per frame.

## 4. Known environment issue (fix included)

The Chrome that `npm install` downloads (`chrome-headless-shell`) **segfaults on this image**:
`./chrome-headless-shell --dump-dom about:blank` → exit 139. The pack therefore cannot render at all as
delivered here. The renderer takes `CHROME_PATH` and defaults to the system browser:

```bash
export CHROME_PATH=/usr/bin/google-chrome   # Chrome 159 on this box
```

That is the only environment change the engine needs.

## 5. Where the two codebases did not fit cleanly

1. **Mouths.** `animated-money-docs` builds mouths from ElevenLabs *character* timestamps. edge-tts gives no
   character times, and faster-whisper gives word times only. `tools/make_voice_timeline.py` spreads each
   word's characters across its span weighted by letter type (vowels held, stops short), and
   `tools/visemes.py` still gates every shape on the track's own loudness. The mouths are word-accurate, not
   phoneme-accurate: at 30 fps a three-letter word is two frames, so the difference is small but real.
2. **Character identity.** The director speaks as `CHAR_AUTHORITY` / `CHAR_INSIDER` / `CHAR_ANALYST`; the engine
   only animates a mouth for a cast id it knows. `tools/make_voice_timeline.py` maps voice → cast
   (`dot`, `gus`, `tech`). A voice with no cast member is narration and moves no mouth.
3. **Props.** The Remotion props are React components with real data binding; the engine has no React. They
   are re-drawn as canvas overlays, so a chart animates from a `series` array and a counter from `from`/`to`,
   but there is no per-prop layout engine: placement comes from fixed safe bands chosen by shot layout
   (`BAND` in `pipeline/4_shot_briefs.py`), not from a flex layout.
4. **Placement.** `x_pct` has no meaning in a 3D set. Who is on screen is decided by `hide` and by the set's
   own cast config; where they stand is the set's business.
5. **Transitions.** `WhipPan` and `NestedZoomOut` do not exist in the engine. Whip-in exists (`whipIn`), and
   stage 4 maps a whip to it; the others become hard cuts. The cut rate is preserved, the transition style is
   not.
6. **Style tokens.** `config/style_tokens.json` still carries paper-billions measurements (cut gap 1.6 s, the
   chroma palette, luminance bands). The engine's grade does not read that file; its grade defaults are the
   animated-money-docs ones. The numbers are used by the director (cut targets) and the checks only.
7. **`editcheck.py` is a cold-open checker.** Its bands are the 30–40 s cold-open bands (skit at 19–29 s, a
   "So…" title question, one chapter card). On a multi-chapter film many lines print `!!` because the grammar
   is different, not because the cut is wrong. Read the numbers, not the marks.
8. **The script writer is a template compiler.** It cannot write like a person; it fills researched slots.
   It generalises (two topics through stages 1–3 here), but a 20-minute film from it reads thinner than the
   reference. This is the biggest quality gap and it is in the writer, not in the merge.
9. **Music.** One real bed (`assets/music/bed.mp3`) plus three synthesised stems. It ducks and cuts correctly;
   it is not a score.

## 6. Audio

- **Three voice engines, chosen with `--voice-engine`.** `kokoro` is the default story: local, offline, no key, no
  per-word bill. `edge` stays as the fallback (network, needs no key either). `recorded` takes your own audio.
- `--voice-engine kokoro`: Kokoro-82M on CPU, 24 kHz, resampled to the 44.1 kHz master. The engine's prosody presets
  act on it too: the edge rate string ("-14%") becomes the Kokoro `speed` multiplier (0.86), so the same
  narrator/character settings apply to either engine. Measured on this box: **RTF ~0.63** (21.2 s of finished
  narration from a 4-beat chapter in ~13 s of synthesis, plus whisper alignment).
- `--voice-engine recorded --recorded DIR`: drop one take per beat into DIR named `<beat-id>.wav` (`.mp3`/`.m4a`
  work too); anything missing is a hard error naming the beat, so a half-recorded chapter cannot slip through.
  This is the path for voicing it yourself.
- Beat prosody, measured gaps between segments, and the black-card silence are identical across all three engines,
  so a chapter can be re-voiced without re-cutting anything.
- Numbers must be spelled out in the script (the writer does this).
- faster-whisper `base`, int8, CPU: absolute word times over the assembled master.
- Music ducked to **-22 dB** under speech, **-14 dB** in pauses, **hard cut to silence** on every black card
  (measured: 2 silence windows in the test cut), mastered to **-14 LUFS / -1.5 dBTP** (two-pass loudnorm plus a
  measured corrective gain, then a limiter).
- SFX: the pack's 18 real foley files, matched to the director's cues through `config/sfx_events.json`, with the
  synthesised WAVs kept as the fallback for cues with no real sound (whoosh, shutter, pen, tick).

### Cutout props (real photographs, opt-in)

`tools/cutout_props.py` turns a CC0 photograph into an engine prop:

```bash
pip install rembg pillow numpy scipy          # rembg downloads its u2net model on first use
python tools/cutout_props.py assets/props/_src_bank.jpg bank --scale 1.9 --ink 9
```

It strips the background with `rembg` (u2net), cleans the mask (closing, small-island removal, hole fill),
crops to the object, posterises the object's own luminance into the engine's measured grey palette from
`config/style_tokens.json`, and wraps the silhouette in the same brush-ink outline the sets and cast use. The
licence sidecar next to the source (`_src_<name>.json`) is copied into `assets/props/manifest.json`, so every
prop carries its creator, licence and source page.

Two props ship, both CC0:

| prop | source | state |
| --- | --- | --- |
| `bank` | "U.S. Bank building against sky", D Coetzee, CC0 | recommended: clean silhouette, reads as a building |
| `bank_shaded` | "St Ethelburga", Simon Knott, CC0 | kept for the record: rembg cannot segment this photo (mean mask 0.08, 146 pieces), it reads as a grey mass |

Props are opt-in at render time: list them in `project.json.cutouts` **and** pass `--cutouts` to the renderer.
They are off by default on purpose. At 960x540 a photographic cutout still sits oddly next to flat ink, so the
drawn brush-inked props in `engine/js/props2d.js` stay the default and cutouts are for shots that want a real
object. Segmentation quality decides whether a photo is usable: a building against sky segments cleanly, a
shaded facade at an angle does not.

### Camera grammar and cut targets (measured on every build)

- The director schedules the reference's camera mix as a rotation that stays in ratio over any prefix:
  **50 push-ins, 28 pans (14 lateral, 14 vertical drift), 14 static holds, 8 pull-backs**, keyed by picture-shot
  index so the mix that renders is the mix `editcheck` measures. `move_for()` maps each one to an engine offset,
  and a static shot stays static (it used to fall through to a push, which is why every earlier film measured
  100% push-ins).
- Cuts come from the clause boundaries that exist: the boundary nearest the target shot length wins, and a stretch
  with no boundary runs longer (soft cap 2.6 s, 3.6 s ceiling, hard ceiling 4 s) instead of cutting mid-phrase.
  `editcheck` reports push-ins, pull-backs, pans and static separately, because a pull-back is not a push-in.

### Profiles and long-form checks

```bash
python run.py --project projects/x --profile laptop    # 1920x1080
python run.py --project projects/x --profile lowmem    # 960x540 (default; --size WxH still overrides)
python tools/editcheck.py projects/x --longform        # multi-chapter: skips only the cold-open checks
```

`--longform` drops the cold-open-only lines (first text card, skit timing and hand-off, title question, hook line)
and says so; cut rate, cut-on-word, camera mix, median shot and the anti-repeat gate still run and still fail.

### Sound effects

Cue stems resolve through `config/sfx_events.json` to a real CC0 file in `assets/sfx/` first, then the event name,
then the procedural WAV. Four CC0 foley files were added for the frequent cues (`tick`, `whoosh_whip`, `shutter`,
`title_hit`), with title, creator, licence and source page in `assets/sfx/LICENSES.json`. Both example projects now
resolve **every** cue to a real file.

### Labels and numbers (no placeholders, ever)

- There are no canned captions. The label pools that shipped "THE CURVE", "THE PRICE", "ONE BAD DAY" and the
  rest are gone from `pipeline/3_director_compiler.py` and from `engine/js/props2d.js`.
- Every counter, chart, gauge and receipt carries a number **the beat actually says**. `pipeline/beatnum.py`
  reads spelled-out numbers ("five point two billion dollars" -> the 5.2 billion form, "thirteen thousand one
  hundred and eighty two" -> 13,182) and the brief binds that value to the prop. A data prop on a beat with no
  number is not drawn at all; the shot falls back to a short caption built from the beat's own words.
- Counters roll in the same compact units as their label, so a rolling number can never print raw billions
  across the frame.
- Lower thirds carry the chapter title and the film topic in a box measured from the text. Polaroids are off:
  the engine has no photo content for them and a blank card reads as a fault.
- `tools/visual_qa.py` is the gate. It reads the briefs and the resolved timeline, and with `--video` it also
  samples the encoded film at 1 fps. It fails on canned captions, placeholder values (0 to 100, 0 to 1000000,
  0.1 to 0.86), canned chart series, a caption that is a sentence, a box too small for its text, a polaroid
  with no image, a receipt with no lines, a blank frame, bright text on the frame edge, and a film whose topic
  has a visual family but does not use it.

### Topic families

A film's subject picks its set pool. A space topic (satellite, starlink, rocket, orbit, spacex, mars, moon,
nasa, asteroid, telescope, launch, cosmos, planet) draws from `orbit`, `satellite`, `rocket` and `earth`, which
are built to the same contract as the room sets and keep their own framing (a room camera preset has no person
to walk toward and cropped the object out of frame). Other topics keep the room sets. A beat that names a
court, a city or a map still pulls those sets, so a space film can cut to a courtroom.

## 7. Checks

```bash
python tools/editcheck.py  projects/myfilm      # cut grammar: cuts/min, median shot, cut-on-word %, push/pan mix
python tools/audiocheck.py projects/myfilm projects/myfilm/out/film.mp4   # speech RMS, floor, LUFS, true peak
python tools/stillcheck.py stats projects/myfilm/out/frames/f00100.jpg     # luma, black/white point, saturation
node tools/render_chunks.mjs --project projects/myfilm --still 30,120,700  # frames to look at
```

Nothing in this engine decides a frame is right from a config value. Every claim about a frame in the
development report came from opening that frame.

## 8. Layout

```
run.py                       orchestrator (one stage or all of them)
pipeline/1..5_*.py           research, tts+align, director, shot briefs, mixer
engine/index.html            page: #gl canvas + #ov overlay canvas
engine/js/main.js            frame loop, ink pass, grade, camera, acting, overlay dispatch
engine/js/props2d.js         brush-inked data props (scale, gauge, counter, chart, receipt, polaroid, lower-third)
engine/js/sets/pro.js        the five new sets
engine/js/sets/*.js          the shipped seven sets + dressing
cast/default.json            Dot, Gus, the technician, the background trader
assets/sfx, assets/music     real foley + music bed, synthesised fallbacks
tools/render_chunks.mjs      chunked, resumable frame renderer
tools/encode.py              frames → chunks → lossless stitch → mux → true-peak walk
tools/make_voice_timeline.py words.json → the engine's voice timeline (words + character times)
tools/visemes.py             per-frame mouth shapes from letters + loudness
tools/{editcheck,audiocheck,stillcheck}.py
config/                      voices, style tokens, sfx map, real-sfx map
docs/references/             the animated-money-docs format references (cut grammar, sets, acting, sound)
projects/<film>/             one film: project.json, shots.json, out/
```

## 9. Requirements

Node 22, Python 3.10+, ffmpeg with libx264, a Chrome (`CHROME_PATH`), then:

```bash
npm install
python3 -m venv .venv && . .venv/bin/pip install -r requirements.txt
```

`requirements.txt`: edge-tts, faster-whisper, numpy, soundfile. No ElevenLabs, no paid key.

## 10. Licences

animated-money-docs is MIT. paper-billions-engine's own assets (synthesised SFX/music, generated heads, fonts
from the Google Fonts repository) are covered by its own README. The real foley in `assets/sfx` comes from
animated-money-docs and was generated for that project.
