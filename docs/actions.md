# Actions: the published vocabulary

Everything here is shared code. There is no per-film, per-topic branch: a field described here behaves the same in every
set, and a change to it changes every film.

This file exists because three staging rules were rediscovered the hard way - by an author hitting them, one at a time,
in a render that failed or a frame that looked wrong. They are at the top, in prose, because they are the part that is
not obvious from the JSON.

---

## The staging rules

**1. An actor who writes on a surface the camera reads must stand off to one side of it.**
A figure placed in front of a board is between the lens and the words on it. The engine will not move the actor for you,
and it will not warn: the shot renders, the board is written on, and the audience cannot read a word of it. Place the
actor at the board's edge, at the end the writing starts from, and the hand travels across the face of the board.

**2. Name the object. Do not hand-place it.**
An action says which object it acts on (`"object": "board"`). The engine measures the distance from the figure to that
object's **near edge** - half the object's width closer than its centre - and, if that is outside the arm's reach, moves
the object until the edge sits inside it, and writes the decision to `out/stage-report.txt`. Read that file after a
render: every line is a placement you did not make, or an actor standing in front of a surface the camera reads.
What you must not do is give the object `"fixed": true` to stop it moving. That flag means *the author has placed this
and means it*; the reach gate then reports the conflict instead of staging, and the project stops with a message naming
the object, the distance and the reach. If the hand is genuinely meant to miss, give the action an `at`.

**3. You never place an elbow.**
Every verb puts the elbow on the line from the shoulder to the hand, a little past halfway, pushed out to the side. If a
limb looks wrong - a wire, a sleeve with no shoulder, an arm crossing the chest - the fault is the hand position, not the
elbow. Move the hand, or move the figure.

**4. A cropped hand is fine. A hand action with the hand out of frame is not.**
Hands leave the frame at a wide framing and that is normal. A shot whose point is a hand action needs the hand inside the
frame; that is a framing decision, and no gate catches it.

---

## Where things are measured

Two spaces, and a field only ever means one of them.

- **Card space** - the figure's own drawing, 1024 x 1536 pixels, origin top left, y down. `"at"` on an action is card
  space. `"dx"`/`"dy"` on a motion key are card space.
- **World space** - metres, the set. `"at"` on a figure or a set item is world space. `"facing"` as a number is a world
  yaw in radians.

The arm's reach is `h * (1024/1536) * 0.5` - half a card width for a figure `h` metres tall, about 0.55 m for a 1.65 m
figure. Staging places a named object within `reach * 0.92`.

---

## A figure

```json
{
  "id": "dot",
  "at": [-0.45, 0, -1.95],
  "h": 1.65,
  "talks": true,
  "mouths": "narrator",
  "facing": "mara",
  "headTurn": 0,
  "pose": { "arms": "rest", "hand": "open", "sit": false, "front": false, "prop": "mug" },
  "motion": {
    "keys": [
      { "t": 0.0, "browRaise": 0.0, "tilt": 0.0, "look": [0, 0], "headTurn": 0 },
      { "t": 1.6, "browRaise": 0.55, "tilt": -0.03, "look": [0, -0.05], "headTurn": 18 }
    ],
    "blink": { "every": 2.4, "dur": 0.14 }
  },
  "actions": [
    { "do": "write", "object": "board", "mark": "text", "start": 2.6, "end": 9.0 }
  ]
}
```

| field | type | default | meaning |
| --- | --- | --- | --- |
| `id` | string | required | the figure's name in this set |
| `at` | `[x,y,z]` metres | required | where it stands |
| `h` | number, metres | 1.65 | height; sets the arm's reach and the head's size on screen |
| `talks` | bool | `false` | this figure is speaking in this shot |
| `mouths` | string | the figure's own `id` | whose voice it mouths. A figure keeps its own name and can still carry the narration |
| `facing` | `"camera"`, number (world yaw), figure id, or named item | `"camera"` | what the card turns toward. Applied every frame |
| `headTurn` | degrees, -35 to 35 | 0 | the head turns inside the card; the shoulders stay front. Larger is refused |
| `pose.arms` | `down`, `rest`, `crossed`, `point`, `raise`, `none` | `down` | the standing pose |
| `pose.hand` | `open`, `point`, `fist`, `flat`, `grip` | `open` | the shape of the hand in a pose |
| `pose.sit` | bool | `false` | sitting |
| `pose.front` | bool | `false` | the arms are drawn over the body rather than behind it |
| `pose.prop` | `mug`, `drive`, `papers`, `phone`, `brush`, `box`, `gripper` | none | what the posed hand holds |
| `motion.keys[].t` | seconds, film time | - | the key's time |
| `motion.keys[].look` | `[x, y]`, -1..1 | `[0,0]` | where the eyes point |
| `motion.keys[].lean` `tilt` `browRaise` `dx` `dy` `headTurn` | number | 0 | interpolated between keys |
| `motion.blink.every` `dur` `offset` | seconds | 2.6, 0.13, half of `every` | the blink; the phase is offset so a cut never lands on a closed eye |

`facing` as a number is refused past 55 degrees off the lens (a card stops reading as a body, and is a vertical sliver at
90). A figure id or a named item is clamped to 55 degrees and the clamp is written to `out/facing-report.txt`.

`headTurn` past 35 degrees is refused, because the far eye leaves the skull and the turn stops reading. Use `facing` to
turn the whole body instead.

---

## The verbs

An action is a named thing done with an object, spread across a span of the shot. `do` (or its older alias `kind`)
selects the verb; `start` and `end` are film time in seconds.

```json
"actions": [{ "do": "lift", "object": "mug", "start": 3.2, "end": 5.6 }]
```

| verb | what it does | fields it reads |
| --- | --- | --- |
| `reach` | the hand travels from rest to the target and stays | `object` or `at` |
| `lift` | reaches, closes on the object, carries it up to the chest | `object`, `at` |
| `place` | carries the object from the chest down onto the target and releases | `object`, `at` |
| `turn` | holds the object and turns it over in the hand | `object`, `turns` (default 1) |
| `point` | the arm extends and the hand points | `at`, default out to the side |
| `hand` | one figure passes an object to another: releases at the midpoint | `object`, `dir` (`1` receiver to the right, `-1` left) |
| `write` | the hand carries a brush and a mark grows along its path | `object`, `mark`, `text`, `sheetW`, `sheetH`, `rot` |
| `walk` | the figure moves to a world position over the span | `at` (world metres) |

Common fields:

| field | type | default | meaning |
| --- | --- | --- | --- |
| `do` / `kind` | string | - | the verb |
| `object` | string | `"mug"` | the item it acts on, by the name the set gives it |
| `at` | `[x, y]` card pixels | resolved from `object` | where the hand goes. Omit it and the engine uses the object's own anchor |
| `start`, `end` | seconds | 0, 0 | the span. An action with no span does not run |
| `side` | `R` | `R` | which arm. Only the right arm is driven by every verb, so `"L"` is refused with a message naming the figure and the verb; omitting it means right |
| `mark` | `line`, `text` | `line` | `line` draws a stroke on a sheet in hand; `text` writes on the object's own lettering |
| `text` | string | - | the word, for `mark: "text"` |
| `sheetW`, `sheetH` | card pixels | 430, 290 | the sheet, for `mark: "line"` |
| `turns` | number | 1 | how far the object turns, for `turn` |
| `dir` | `1`, `-1` | 1 | which side the receiver is on, for `hand` |

---

## What the engine refuses

Every one of these stops the project before the first frame is drawn, and says what to do about it. They are listed here
because an author should know them before writing the shot, not after the render.

| gate | refuses | the message names |
| --- | --- | --- |
| reach | an action whose object is farther than the arm reaches, and an object the set does not declare | the figure, the object, the distance, the reach, and the two ways out |
| reach, on a `fixed` object | a fixed object outside reach: a conflict between the author's placement and the arm | the object, the distance, the reach, and the flag |
| side | an action asking for the left arm | the figure, the verb, and both ways out |
| actor in front of a surface (warning) | nothing - it is reported, not refused | the figure, the surface, and the share of the readable face behind the figure's body |
| facing | a numeric facing past 55 degrees off the lens | the angle, the limit, and both ways out (billboard the card, or turn less) |
| facing | a facing that resolves to nothing | what it looked for, and what the set has |
| head turn | `headTurn` past 35 degrees | the figure, the value, the key it came from, and the limit |
| lip sync | a figure marked `talks` with no line of its own overlapping the shot | the figure, the lines that do overlap and who speaks them, and the three ways out |
| lip sync | a viseme track that does not cover the stretch of the line the shot plays | the frames the track covers and the frames the shot needs |
| camera | a shot whose camera neither moves nor declares `"locked": true` | the shot, the travel, and the flag |

Two things are warnings rather than errors, printed once at startup: a line that crosses a cut (normal documentary
practice - the mouth follows the part inside each shot), and the staging of a prop into reach.

---

## Reports a render leaves behind

| file | written when | what it says |
| --- | --- | --- |
| `out/stage-report.txt` | an object was staged into reach, or a figure stands in front of a readable surface | the set, the object, the distance before and after, and the verb; or the figure, the surface and the share of the face it covers |
| `out/facing-report.txt` | a turn was clamped | the figure, the angle asked for, and the limit |
| `out/shot-motion.json` | every render | the camera half of the motion table |
| `out/motion-report.txt` | the end of a complete render | per shot: frames, median frame-to-frame change, camera travel as a percentage of the distance to the subject, locked or not |

Read `stage-report.txt` after a render. A placement you did not make is a decision the engine made for you, and it is
written down precisely so it does not have to be discovered in the picture.
