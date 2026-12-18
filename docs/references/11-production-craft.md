# 11. Production craft: the cut, the move, the staging

`07-camera-and-cutting.md` sets the camera grammar and the cut rules for a 30-40 s cold open. This is the
whole film: how long a shot runs and in what distribution, what kind of cut joins what kind of shot, what
the film does instead of a cut, what moves inside a shot, whether a shot finishes what it starts, and how
tightly the cut follows the narration.

The reference is **Paper Billions**. The film measured here is *How Twitter Went From a $44 Billion Disaster
to a $100 Billion Win* (23:36.5, 1,416.26 s, 550 shots). Every number says what it was measured on and where
the instrument stops being reliable. A number with no instrument behind it is marked unmeasured, and is not
a rule.

`tools/craftcheck.py` measures our own film against the table before the render.

## How the numbers were measured

The film could not be downloaded on this machine (YouTube bot-blocks every client from this IP, and the
session cookies cannot be exported), so it was measured by playing it in a browser and sampling the video
element's frame callbacks: 10,497 samples over 1,416 s, 7.4 a second, each reduced to 96x54 grey and compared
with its predecessor. Cuts are samples whose difference exceeds 35/255 and 2.5x the local median, with
candidates inside 0.3 s merged.

`tools/craft_measure.py` is the same measurement done properly, from the file, at full frame rate, in
colour. It is committed so that any number here can be reproduced or refuted:

1. **Every frame is decoded**, in colour, at 160x90. Colour and not grey: two shots of equal brightness and
   different hue are a cut, and a grey difference cannot see one. That is the defect in the 2 fps luma counts
   in `config/style_tokens.json` - a change rate is not a cut count, and it is not a shot length.
2. **Each frame's own presentation time** is read from the container, not assumed from an average frame
   rate, because a screen recording is variable-rate and a duration counted in frames is then wrong.
3. **Change is measured two ways**: the mean absolute frame-to-frame difference, and the difference left
   after removing the dominant global translation found by phase correlation.
4. **A cut is a step, not a spike.** A boundary needs the change to jump *and* both neighbouring frames to
   be ordinary for their own shot. Without the second condition a fast pan registers a cut on every frame of
   the move, which turns one whip into forty cuts.
5. **A run of changing frames is a ramp**, not a cut: three or more consecutive frames above the local
   floor with no single dominant one. If the whole picture is sliding during the run it is a camera move and
   not a boundary at all.
6. **A boundary the instrument cannot decide is reported as ambiguous**, with both candidates, and counted
   separately. It is not rounded to whichever threshold it crossed.
7. **Each boundary is labelled** from the frames around it: through black, through white, dissolve, whip,
   hard cut.

The detector was checked against clips with known answers before it was pointed at the reference: six shots
with five cuts at known frames (all five found, exact durations, 3 hard and 2 through black correctly); a
0.5 s crossfade (one boundary, called a dissolve); a two-frame white flash (one boundary, through white); a
continuous fast pan (zero cuts). A detector that cannot pass those four is measuring nothing.

## What the instrument cannot see

Stated next to the numbers because a rule the tool cannot check is a rule a person has to check, and a
plausible rule invented to fill the gap is worse than the gap.

1. **Why a cut lands where it does.** The tool measures whether a cut falls within 0.15 s of a rise in the
   mixed audio's energy, and prints the rate chance alone would give beside it. The film's audio is
   narration, music and foley on one track: a rise is a syllable, a beat, an impact or a door, and nothing in
   the file says which. "Cuts on a word", "cuts on a beat" and "cuts on an action" are indistinguishable to
   it. What a person judges: put the cut list beside the narration's word times and listen. A cut on a
   syllable of the word being said is on the word; a cut on the same musical accent as the last one is on the
   beat; a cut after the hand has arrived is on the action.
2. **What moves, as opposed to how much.** Global drift and residual change are measured; the tool cannot
   say whether the residual is a figure, a prop, rain or a flickering lamp.
3. **Whether the frame reads.** Sharpness, contrast and where the brightest cluster sits are measurable; a
   subject you can see is not. That is the still check (10), with eyes.
4. **Intent, casting, story and sound design** beyond the audio measures above.

## What this measurement does not have

Three gaps, named rather than filled:

- **Per-shot camera move.** Not measured. Three designs were tried and none survived validation: matching a
  shot's first frame to its last over a scale and translation search returned boundary solutions on real
  shots (median match correlation 0.53) and could not tell a still shot from a push. No camera number is
  reported here, and none should be inferred from this document. The fix is consecutive-frame registration
  during playback, which `craft_measure.py` does.
- **Cuts against the narration, or against a musical beat.** Not measured. The onset pass was never
  completed, so there are no onset times to compare against the 549 cuts and **no chance baseline**. This is
  the largest hole in the document and the section below says so again.
- **Hard cut against a very fast dissolve.** Not settled. The sampling rate is 7.4 a second, and at that
  rate a dissolve and a cut look the same.

## Shot length

550 shots over 1,416.26 s. Recomputed from the shot table in the analysis, not taken on trust.

| Measure | Value |
| --- | --- |
| cuts a minute | **23.26** |
| mean shot | 2.58 s |
| min | 0.30 s |
| p5 | 0.32 s |
| p10 | 0.34 s |
| p25 | 0.64 s |
| **median** | **1.94 s** |
| p75 | 3.54 s |
| p90 | 5.78 s |
| p95 | 7.06 s |
| max | **26.94 s** |
| under 1.0 s | 190 shots, **34.5%** |
| under 1.4 s | 229 shots, **41.6%** |
| over 3.0 s | 174 shots, **31.6%** |

**The bands a scheduler samples from**, which is the form this has to take because a percentile table is
not directly samplable:

| Band | Shots | Share |
| --- | ---: | ---: |
| 0-1 s | 190 | **34.5%** |
| 1-2 s | 91 | **16.5%** |
| 2-4 s | 159 | **28.9%** |
| 4-8 s | 92 | **16.7%** |
| over 8 s | 18 | **3.3%** |

**The limits of the measurement, and what they do to those numbers.** Sampling at 7.4 a second means two
cuts closer together than about 0.14 s read as one, and a cut buried in very fast motion can be missed
entirely. Both errors push the same way: the under-1.4 s count is a **floor** and the over-3.0 s count is a
**ceiling**. p5 and p10 sit at the instrument's resolution limit and should not be defended past about 0.1 s.
p25 through p95 are defensible as they stand. The mean is a second longer than the median, which is what a
tail of long holds does to an average, and is the reason a film tuned to its mean reads slower than this one.

**The rule: the distribution is the rhythm, and the mean is not.** A film whose shots all sit between 1.4
and 3.0 seconds cannot have the rhythm of a film where two fifths are under 1.4 s and a third are over 3.0 s,
whatever its cut rate is. Two films can both average 2.6 s a shot and feel nothing alike: one because every
shot is 2.6 s, the other because it cuts four times in a second and then holds a face for twenty. Cut to the
distribution, never to the average, and never to a single target length.

## The two constants that forbid the distribution

`pipeline/4_shot_briefs.py` clamps every shot: `MAX_SHOT_S = 3.0` (line 843) splits anything longer, and
`MIN_KEEP_S = 1.4` (line 875) folds anything shorter into its neighbour. Between them the engine cannot
produce a shot under 1.4 s or over 3.0 s at all.

Against the measured distribution that clamp forbids **73.3% of the reference's shots**. 41.6% are under
1.4 s and 31.6% are over 3.0 s; the engine can only produce the middle 26.7%. Our films measure about 20.5
cuts a minute against the reference's 23.26, and a 2.56 s median against its 1.94 s, and the reason is not
the director's taste, it is two constants.

Both ends cost something, and the ceiling costs the thing that is easy to miss. A shot under 1.4 s is a cut
you cannot make: the fastest this engine can cut is about 21 a minute, and only by making every shot the same
length. A shot over 3.0 s is a hold you cannot make either - and **a film that never holds a shot longer than
three seconds has no stillness in it, and stillness is what makes the fast cuts read as fast.** The
reference's longest shot is 26.94 s. A film of nothing but 1.4-3.0 s shots is uniformly busy, which is a
different failure from uniformly slow and reads as one.

The replacement is not a smaller guess. It is a scheduler that draws a shot length from the bands above and
takes the nearest clause boundary to it, with the floor and the ceiling both set from the measured
percentiles: a floor low enough to allow a 0.30 s shot, a ceiling high enough to allow a hold of ten seconds
or more. Until that exists, no cut target in the director can produce this rhythm.

## The rhythm: spread, not pooled

Measured, and the answer is unambiguous. The 229 shots under 1.4 s arrive in 136 runs: 77 runs of one, 34 of
two, 18 of three, 5 of four, 2 of five. The longest burst of short shots anywhere in a 23-minute film is five.

The chance of a short shot following a short shot is 0.406; the chance of a short shot anywhere is 0.416.
The ratio is **0.98** - the lengths are drawn independently, not clustered. Short runs begin in the first
seconds (0.0, 4.5, 8.2, 11.1, 15.7, 18.8, 21.5 s) and in the last (1347, 1349, 1355, 1364, 1372, 1380 s).

Two rules follow, and the first one is the important one:

1. **The counts can be right while the rhythm is wrong.** A scheduler that pools its short shots into "fast
   sections" reproduces this film's band counts exactly and none of its feel. The short shots go everywhere,
   in ones and twos, through the whole runtime. Drawing each length independently from the bands produces
   this spread for free, which is why the scheduler is a draw and not a section plan.
2. **The pace is set at the chapter level, not only at the shot.** The opening chapter runs 39.7 cuts a
   minute and the slowest 16.6, so a film does have a faster opening and a slower middle; what it does not
   have is a chapter that is all short shots.

## Cut grammar: cut on the movement, never after it

Measured around all 549 cuts, comparing frames 0.45 s and 0.15 s before the cut with 0.15 s and 0.45 s
after:

| Interval | Median frame-to-frame difference (0-255) |
| --- | ---: |
| the outgoing shot, 0.30 s before the cut | **46** |
| across the cut | 24 |
| the incoming shot, 0.30 s after the cut | **10.5** |

**The outgoing shot is still moving faster at the instant it is cut away from than the change the cut itself
produces, and the shot that follows starts calmer than the one it replaced. There is no settle, no beat of
stillness, on either side of a cut.**

As a buildable instruction: **hold movement through the end of every shot and cut on the movement, not after
it.** A shot must still be changing in its last quarter second; the incoming shot may start quieter than the
outgoing one ended, and usually should. This is the most likely reason their film feels faster than ours at
almost the same cut rate: at 23.26 cuts a minute against our 20.5, the difference is not the number of cuts,
it is that none of their shots come to rest before the cut.

The limit on that measurement: the 0.45 s windows are contaminated, because 35% of the shots are shorter than
0.45 s, so the "before" frame can fall inside an earlier shot. The medians are large enough (46 against 24
and 10.5) that the direction is not in doubt; the exact figures are approximate.

## What kind follows what

A shot is one of seven kinds, and the film stays in a kind for a while before changing it. Measured on all
550 shots:

| Kind | Shots | Share | Median |
| --- | ---: | ---: | ---: |
| Flat vector scene (characters, offices, streets, crowds) | 330 | 60.0% | 1.90 s |
| Isometric building or prop | 99 | 18.0% | 1.68 s |
| Paper collage / hand-lettered card | 58 | 10.5% | 2.34 s |
| Dark intertitle card (black, one line of script) | 39 | 7.1% | 2.20 s |
| UI / screen mockup | 18 | 3.3% | 2.58 s |
| Map or diagram | 4 | 0.7% | 3.50 s |
| End cards | 2 | 0.4% | 16.57 s |

**74.9% of cuts stay inside the same kind as the shot before.** The film is built from 139 runs, median run 2
shots, longest 33, and 61 runs are a single shot. The moves that punctuate are flat vector to intertitle (21
cuts), flat vector to isometric (18) and isometric to flat vector (15). Collage and UI are side-rooms: entered
from a flat-vector shot, usually for one shot, then back.

The fast connective tissue is not a separate short-form kind: **155 of the 190 sub-second shots are flat
vector or isometric**, the same two kinds that carry the scenes, used short. A sub-second shot is one idea -
one object, one card, one screen - and none of them carries a camera move; the change of idea is the cut.

## Transitions

All 549 boundaries read as hard cuts in the frame-difference series: no boundary shows a ramp. That is
provisional and the document says why - at 7.4 samples a second a hard cut and a very fast dissolve are the
same thing, and the naive hard-cut test (big change across the cut, little on either side) fires on only 2 of
549 precisely because there is motion on both sides. Treat hard cut as the default, with the black cards cut
to and cut from (4 of them in the opening 48 s of the Nvidia film at 0:06, 0:22, 0:30, 0:42), and whip and
flash as the only other transitions the engine has (`whipIn`, `flashIn`). What would settle it is
`craft_measure.py` on the file: it separates a step from a ramp at 30 fps and reports the ambiguous ones
separately.

## Movement inside a shot

Measured on one uncut reference shot (`pb_motion_lens`, 1,280x720, 24 fps, 84 frames, 3.5 s, two figures
behind a desk with a lamp):

- **The frame changes on every single frame.** No pair of consecutive frames is identical (0 of 83 pairs).
  Per-frame mean absolute difference: median 1.70, minimum 0.53, maximum 3.16 at 240x135. There is no hold
  anywhere in the shot, and the minimum is not near zero, so nothing in it is a still frame.
- **The change is concentrated in the middle of the frame.** Between the first and last frame the centre
  third changes by 22.1 while the top edge band changes by 2.5, a ratio of nearly nine. That is what a push
  does and what a pan does not: a pan moves the whole field, a push magnifies it from the centre.
- **The push rate is not measured, and I am not going to invent it.** Two estimators were tried on this
  clip - a per-frame scale search and a log-polar phase correlation - and both failed validation on real
  content. The scale search recovered synthetic zooms exactly (1.002, 1.010 and 0.995 to three decimals)
  and then returned inconsistent answers on the shot (1.012 over 20 frames, 1.140 over 41, 1.180 over 83,
  against residuals that say it locked onto moving figures rather than the camera). That is the same
  failure the film-wide analysis hit, and it is why per-shot camera move is listed as unmeasured. The
  centre-versus-edge ratio above is the defensible statement: the shot pushes.

The earlier motion study of the Nvidia film, which decoded 986 s of its 1,188 s at full frame rate,
measured a median camera drift of about 5 px a frame, 7% of shots essentially still, and 12% of shots
animating on twos; those are quoted, not re-measured. `craft_measure.py` measures the same three things
per shot so they can be confirmed or corrected.

**Do not measure on-twos from whole-frame differences in a moving shot.** The push alone makes every frame
differ, whether the character steps once a frame or once every two, so a zero-duplicate-frame result says
nothing about twos. It needs a locked-off shot, or the character region measured after compensating for the
camera move. That is unmeasured here.

## The line is conditional, not universal

The engine draws an ink line on every silhouette at a constant width. The reference does not: it draws a
heavy line on some boundaries and nothing on others, and which is which is measurable.

`tools/edgeprofile.py` measures every clean step edge on a frame - a profile with two flat plateaus at
least 8/255 apart - and reports how far the boundary dips below the darker side. A drawn line is a dip of
20 or more over 2-4 px. On frame 40 of `pb_motion_lens` (1,280x720, letterbox excluded): 2,404 clean step
edges.

| Contrast between the two sides | Edges | Median dip | Edges with a line (dip > 15) | Edges with no dip | Median line width |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0-25 | 1,231 | 3 | 21% | 58% | 1 px |
| 25-50 | 483 | 3 | 23% | 59% | 1 px |
| **50-90** | **250** | **6** | **35%** | 48% | **2 px** |
| 90-160 | 254 | 1 | 10% | 68% | 0 px |
| 160-256 | 186 | 7 | **3%** | 37% | 2 px |

The same shape holds on the first and last frames of the shot (lines at 16-28% of low-contrast edges, 3-10%
of high-contrast ones). Read as a rule: **the line is a device for boundaries that would otherwise be
unclear, and it is dropped where the two sides already separate themselves.** At a contrast of 160 or more
almost nothing gets a line; in the 50-90 band a third of boundaries do.

**But there is no clean threshold, and the document will not pretend there is.** Seventeen boundaries on
the same frame, profiled one at a time and then looked at at 8x, sorted by what the boundary is:

| Class | Part | Line? | Contrast across it | Evidence |
| --- | --- | --- | ---: | --- |
| Figure | shirt or coat body, silhouette | **no** | 96, 112 | dip 1-2 over 0 px |
| Figure | arm | **yes** | 111 | dip 23 over 2 px |
| Figure | placket | **yes** | 33 | dip 131 over 3 px |
| Figure | button | **yes** | 16 | dip 141 over 4 px |
| Figure | pocket | **yes** | 76 | the outline sits at luminance 12-19 |
| Figure | face, silhouette | **no** | 207 | dip 4 over 1 px |
| Figure | hair, silhouette | **no** | 81 | dip 8 over 5 px: a soft shadow |
| Figure | eyes, brows, mouth | **yes** | - | dark strokes, seen at 8x; not profiled |
| Desk | top edge | **yes** | 11 | dip 28 over 2 px |
| Desk | side edge | **yes** | 26 | dip 14 over 2 px |
| Desk | front face on the floor | **no** | 3 | dip 0 |
| Lamp | shade on its own glow | **no** | 12 | dip 0 |
| Lamp | base on the desk | **no** | 19 | dip -2 |
| Room | floor and wall horizon | **no** | 0-2 | dip 1 |
| Box | silhouette on the wall | **unsure** | 0 | no clean step edge on the profile; the 8x crop shows a faint edge |

**The line marks parts, not objects.** A placket, a button, a pocket, an arm, the two edges of a desk: all
lined. A coat's outer silhouette, a face, hair, a lamp shade, the floor horizon: none of them lined, and
three of those separate themselves with a soft shadow instead. Contrast does not decide it either - the lamp
at a contrast of 12 has no line and the desk at 11 has one - so the choice is per element, made by a person,
and it cannot be computed from the pixels.

**This table is authored from their frames, not derived from a rule.** It is the closest thing to a buildable
statement the evidence supports, and an engine that cannot make a per-element choice should read it as: the
outline pass is not a global pass. Lining every silhouette at a constant width is the natural way to build
this and it is exactly what makes a frame read as stickers on a background.

Where a line is drawn it is 2-4 px wide at 1,280 (0.16-0.3% of the frame width, so 2-3 px at 1,080) and it
dips to a luminance of 6-10, near black, against both sides. It appears on internal part boundaries (placket,
buttons, pocket) as often as on silhouettes, which is the other half of the finding: the line marks parts,
not objects.

The renderer change this implies belongs to the art side; this section is the measurement it needs.

## Action staging

The staging rule the measurement supports is the cut rule above, seen from the other side: **an action
either lands inside its shot, or the shot is cut away while the action is still moving.** In the 3.5 s
reference shot the layout is two figures at either side of the desk with the lamp between them, neither
crossing the other, and neither one moving relative to the desk over the shot: the frame is pushed, not
re-staged. What is not allowed
is an action that arrives at the same instant as the cut, which reads as a mistake rather than a choice. The
outgoing shot's last quarter second measures 46 against the incoming shot's 10.5, so the film cuts out of
movement, not out of a settled frame.

For our own films this is checkable before the render: `craftcheck.py` reports every shot whose last pose key
lands within 0.2 s of the cut, and fails the build when a key starts after the cut and therefore never lands.

## The narration and the cut

**Unmeasured, and this is the largest hole in this document.** The onset pass was never completed, so there
are no onset times to compare against the 549 cuts, and no chance baseline to put beside them. No rule about
cutting on a word, a beat or an action is written here on the strength of this film.

What the rule needs before it can be written: the share of cuts within 0.15 s of a rise in the audio, **and
the rate chance alone would give**, side by side, because a cut near speech 40% of the time against a chance
of 35% is not a rhythm, it is noise with a nice-looking percentage. `craft_measure.py` computes both. Then a
person puts the cut list beside the narration's word times and listens: a cut on a syllable of the word being
said is on the word; a cut on the same musical accent as the last one is on the beat; a cut after the hand has
arrived is on the action. Until then, `07-camera-and-cutting.md` gives the cold-open answer for our own
films - cut 2 frames before the word - and this film gives only the adjacent evidence: it cuts on movement,
whatever the sound is doing.

## What every shot is guaranteed to have

The measured candidate: **no stillness on either side of a cut, and one idea per shot.** A shot is one
object, one card, one screen or one room, and the cut is the change of idea. The engine already enforces the
second half as a hard rule (no empty shot: a picture with no character gets a character, a set that places no
cast gets a data prop), and `craftcheck.py` enforces both: a picture shot that declares no subject fails the
build, and so does a still shot with nothing moving in it.

The share of genuinely still shots in the reference is **unmeasured**; if it turns out to be 7%, as the
earlier study found on the other film, then 7% is the rule and not zero.

## Checking a film against this

```bash
python tools/craftcheck.py projects/<film>       # our own timeline, before the render
python tools/craft_measure.py out/film.mp4       # any finished film, ours or the reference's
python tools/craft_measure.py --limitations      # everything the instrument cannot see, in full
```

`craftcheck.py` prints each measure beside its band and marks an out-of-band one with `!!`, including the
flat-middle test: the share of shots between 1.4 and 3.0 s, which is the shape the clamp produces. Two of its
checks fail the build rather than warn, because they are not rhythm: a picture shot that declares no subject,
and a still shot with nothing moving in it. Everything else is a number to read and argue with.
