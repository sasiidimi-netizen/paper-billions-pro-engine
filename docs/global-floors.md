# Global floors, clamps and duplicate rules

Why this file exists: one night of work produced six global floors and four duplicated rules, every one of them introduced
in a good cause to rescue a single frame, and every one of them wrong in the same way. A global floor stands in for a
decision that should have been made per surface, and it hides the decision so well that the next person cannot see it was
ever made. This is the list, with the reason each one existed and what replaced it, so nobody reintroduces them.

Every number here was measured on a rendered frame. Where a measurement is quoted, its native size is stated, because a
number taken from an upscaled frame is not a measurement (see "Comparisons" at the end).

## The six floors

| # | Floor | Where | Why it existed | What replaced it |
|---|-------|-------|----------------|------------------|
| 1 | grade `lift` 0.13 | main.js grade shader | Lifted mid-tones so an ordinary shot was not a dark void: it produced mean 0.1831 against 0.0667 at zero. | `lift` 0. A shot that wants the lifted look declares it. Measured effect of 0.02 alone: the share of the picture below 0.02 luma fell 0.223 to 0.076. |
| 2 | grade `flrMin` 0.075 | main.js grade shader | A floor under the darkest pixels, so nothing went fully black. It could never fire while the lift was on, and with the lift off it lifted about 3% of the frame to roughly 19/255. | `flrMin` 0. A smaller version of the same defect. |
| 3 | hemisphere ambient default 1.55 | scene.js | Filled the room so a practical alone did not leave a black set. | 0.2, which is what the sets actually declare. A fill that a set wants is declared by the set. |
| 4 | cel ramp shadow band 132/255 | toon.js `CEL_RAMP` | Kept a shadowed face from rendering as a hole with an outline round it (at 92 a dark chair read as a wireframe). | **Exonerated, not changed.** See below: the band cannot make a wall flat. |
| 5 | `FACE_FLOOR` 0.45 | toon.js `liftFace` | Lifted any surface colour whose brightest channel was below the floor, so a dark object showed its own colour. | Still to be removed, with the list of surfaces that move. |
| 6 | still-path grade `lift` 0.02 | scenerender.js | Nothing. It was a copy of the film path's default that drifted. | 0, unconditionally, in both paths. A still must be the film it was approved from. |

## The duplicated rules

A different failure mode from a floor: two copies of one rule in two files, which then drift. Each of these bit us once.

1. **The ink pass itself** - defined twice, so the line was drawn twice in some frames. Collapsed to one import, with a
   gate that fails if `main.js` defines an ink pass again.
2. **The grade's lift default** - 0 in the film path, 0.02 in the still path. The still path had a floor of 5/255, which is
   the exact number the ink gate used as its pass mark, so a still could pass a gate the film would fail.
3. **The ink width** - 4.2 in main.js, 2.1 in scenerender.js, for the same line. One exported `INK_WIDTH` in ink.js now,
   imported by both.
4. **The ground seam tone** - a pattern line took a palette entry (`skirting:3`) unrelated to the floor it was drawn on, so
   it was quiet in a palette with a dark skirting and 57/255 of contrast in one with a bright one. It now follows its own
   floor tone.

The rule that comes out of this: a default lives in exactly one place, and the second caller imports it.

## The ramp, and why it was not the wall

The theory was that a wall could not fall from 95 to near-black through a shadow band clamped at 132/255, a ceiling of
about 1.93:1 against the reference wall's 70:1.

Tested with a fixture built to the failing frame's composition - wall filling the frame, a cream practical on a desk close
to it, camera at 1.12 m - rendered at **native 1280x720**:

| shadow band | wall edge L | R | peak | ratio |
|---|---|---|---|---|
| 132 (as shipped) | 1.7 | 4.4 | 179.4 | 104:1 |
| 82 | 1.7 | 4.0 | 166.8 | 98:1 |
| 46 | 1.7 | 3.6 | 153.2 | 90:1 |

The band moves the peak by 26/255 and the edge by 0.3/255, and the wall already falls 90-104:1. A second reproduction
showed no change at all between band 132 and band 46: zero pixels differed by more than 2/255, largest single change
1.9/255. Ambient at zero moved the peak by 0.2/255 and the ratio by 3.

**The cause was the set's lights.** The failing set had four non-attenuating lights - a hemisphere at 5.175 and three
directionals at 6.308, 2.225 and 0.724 - about 14.4 of flat light arriving equally everywhere, against a practical at
14.22 with decay 1.4 contributing roughly 5 at the wall. The wall was lit by four suns and a desk lamp. That is also why
the band moved the peak and not the edge: a directional light sets a floor everywhere, and the practical only adds a bump
near the lamp, so lowering the band lowers the bump and leaves the floor.

## Features that could not express the value

Each of these is a feature with a limit, not a bug. The limit only became visible when something needed to go past it.
When a measurement says a surface is wrong, the first question is not "what value is wrong" but "can this feature express
that value at all".

1. **The cel ramp** cannot express a 70:1 falloff. Its ceiling is about 1.93:1. Measured above.
2. **`surface.wash`** draws a `createLinearGradient` on the V axis only, so on a wall's long face it varies with height and
   not with length. The reference's wall is a painted radial falloff, about 0.7 at the frame edges rising to 63 at the
   lamp. Needed: a positional form, `{"at": [x, z], "radius": r, "inner": tone, "outer": tone}`, drawing a radial
   gradient on the wall's face, or a U axis on the existing wash. **Backlog, not on the critical path.**
3. **The ink detector** cannot draw a line thinner than about 3-4 px. It samples four directions at `+-width` px and takes
   the max, so the stroke is the union of four responses. Measured on one frame: 5 px at width 2.8, 4 px at 0.9, 4 px at
   0.5, 3-4 px at 0.3. A 2x normal/depth target changes nothing - at twice the resolution the edge occupies twice the
   texels. A 2 px line needs a different detector, not a smaller number.

## The numbers the gates hold

- **Black budget**: at least 0.15 of an interior or night picture below 0.02 luma. Reference 0.232-0.362; our good frame
  0.223; the 0.02 lift 0.076. The picture minimum is not an assertion, because the ink is drawn after the grade at 1/255
  and there is always a pixel there. The percentile is not an assertion either: the reference's own surface p1 is 3.8, as
  dark as our lifted frame, so no p1 threshold passes the reference and fails a 0.02 lift.
- **Figure torso fill**: at least 126/255. The reference's worst frame is 126.4. Measured by finding the plate first (the
  modal luma of the torso region) and taking the minimum within 8 units of it, with the ink dilated by two pixels and
  dropped - because a box is a billboard and the drawn body is narrower than the box, so a plain minimum measures the
  background between two figures. A figure with no measurable torso fails.
- **Ground coverage**: at least 35% of the ground at or above 0.06 luma. Figure-to-ground contrast is printed and never
  gated.

## The rhythm is written, not cut

Measured on the reference film's 550 shots (1416.26 s): p5 0.32 s, median 1.94 s, p90 5.78 s, max 26.94 s; 41.8% of shots
under 1.4 s, 31.6% over 3.0 s, 23.26 cuts a minute.

Measured on our own script generator's beat templates, at 2.6 words/second: beats 5-21 words = 1.9-8.1 s, median 4.2 s;
clauses split on `, ; : . ! ?` = 0.4-5.4 s, median 1.9 s.

**Our clause median of 1.9 s is the reference's shot median of 1.94 s, almost exactly.** That agreement is not a
coincidence: the reference is roughly one shot per clause, our writing already sits on its median, and the flatness of
our films is a RANGE problem, not a cutting one. Our shortest clause is about 0.4 s and our longest about 5.4 s; theirs
run to 0.32 s and 26.94 s. We have the right centre and none of the spread.

The engine's clamps (a 3.0 s ceiling that cut long beats into equal pieces, a 1.4 s floor that folded short pieces into
their neighbours) forbade the middle 26.6% of the distribution and were removed - but they were not the cause. A film
whose beats are all 5-21 word sentences cannot have a 0.32 s shot or a 26.94 s one whatever the cutting does. The cut
rate was never wrong: 25 shots in 60 s is 25 a minute against their 23.26.

The recommendation, which is a writing change and not an engine one:

1. **A very short register** - one to three words, for reactions and hard turns ("And then?" "Nobody came."). Three
   seconds of film in a single line. These must NOT be pooled: in the reference the 230 shorts arrive in 137 separate
   runs, 78 of them single, and the longest burst is five.
2. **A long register** - either a sixty-word sentence, or a beat that is deliberately one image held while the narration
   runs.

## The floor that never fires (FACE_FLOOR)

`liftFace` lifts a colour whose brightest channel is under 0.45 until it reaches the floor. It has exactly two call sites:
`scene.js:223`, a sign board's hex, and `toon.js:67`, which runs only when `box()` is handed a RAW COLOUR:

    typeof material === 'object' && material.isMaterial ? material : mat(liftFace(material), o)

Every item in `scene.js` hands `box()` a material - `mat(C(it.tone, ...))` - and there are eleven such call sites. So the
floor is bypassed for every set item in the engine, and the objects it was written to protect (a dark chair, a dark slab)
never see it. Its one live path is a sign board whose tone is already above the threshold.

Measured with the ink pass disabled so it could not confound the result: FACE_FLOOR 0.45 against 0 differs in **0.0% of
pixels** on both the desk fixture and the sign fixture. It is inert.

**Recommendation: delete `liftFace` and its two call sites when this project resumes, with a before-and-after frame.**
Not before. A dead path that reads like a live rule will be mistaken for one by the next person, which is the reason to
remove it - and the reason to do it deliberately rather than in passing.

## The response test

A measurement of a surface must be paired with a response test: render once with that surface's own tone changed, and
require the region to move. Every check in this repo that measures luminance in a rectangle assumes the rectangle contains
the thing its name says - the black budget, the ground coverage, the torso fill, the line counter and every wall number
all do. None of them can tell a surface from a clear colour.

THE SECOND FAILURE MODE IS THE SAME MISTAKE ONE LAYER OUT: changing a thing, seeing the frame move, and attributing the
movement to the change you just made rather than to the one you made earlier. FACE_FLOOR was reported as moving 43% of a
frame; it was the wall fix, because the comparison frame predated it. The measurement was true, plausible, and attached to
the wrong cause. Any before-and-after must state which commit the "before" frame came from, and any change should be
rendered against a frame from the same commit with only that one change applied.

This is not hypothetical. Flat elevation made every wall in every set invisible, because a wall is a rotated box whose
room-facing face is its side. The frames looked correct: the practical's bloom fell across the background clear colour and
read as light on a wall, and a "the room is not see-through" check passed on a frame where the room was not there. The
tone change caught it in one render - 72.7% of the frame moved before flat elevation, 0.0% after, 72.9% with the fix.

## Comparisons

A number is only comparable to the reference at the same native size. `--size 1280x720` on a project whose own size is
854x480 does not render at 720p: the browser scales the canvas, and an upscale is visible in the pixels as soft ramps
(207 126 33 8 where a native render has 217 162 35 2). Every number in this file states its native size.
