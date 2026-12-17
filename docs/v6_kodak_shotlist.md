# Kodak proof film: beat-by-beat shot plan (v6)

His script, unedited: 13 beats, one narrator, `projects/kodakfilm/out/script.json`. Nothing below rewrites,
splits, merges or reorders a line. Each row says which primitive draws the beat, and whether that primitive has an
honest home in his words or is being forced.

| # | his line (start) | shot type | primitive | honest? |
|---|---|---|---|---|
| 1 | In 1975, a young engineer at Kodak built something strange: a camera with no film. | single scene, workbench | scene + camera prop | yes |
| 2 | It was heavy, slow, and the pictures were blurry. | three claims in one frame | split_panels, 3 columns | yes |
| 3 | But it worked. | single, the printed photo | scene + document prop | yes |
| 4 | He showed it to the bosses. | two characters | scene, 2 cast, distinct descriptors | yes |
| 5 | They didn't celebrate. | two characters, reaction | scene, 2 cast | yes |
| 6 | They worried. | two characters, closer | scene, 2 cast | yes |
| 7 | Kodak made its money from film, and this machine didn't need any. | money on the wall | evidence_corkboard (film cans, ledgers, cheques) | arguable |
| 8 | So they kept it quiet and went on selling film. | the camera shut in a cabinet, film on a counter | scene + props | yes |
| 9 | Other companies didn't wait. | rivals working | split_panels, 2-4 panels | yes |
| 10 | Cameras went digital, and then they moved into phones. | camera to phone | split_panels, before/after | yes |
| 11 | Kodak, the company that invented the idea, ended up filing for bankruptcy. | the filing | doc_ui_zoom on a filing document | yes |
| 12 | Sometimes a company doesn't miss the future. | quiet single | scene | yes |
| 13 | It sees it, and protects the past instead. | the vault / the past kept | scene or evidence_corkboard | yes |

## The two that have no honest home

**map_journey.** Nothing in his 13 beats names a place, a route, a distance or a journey. The only geography the
story implies is "Kodak" and "other companies", neither located. Drawing a map would be inventing content he did
not write, which is the one thing the brief rules out. If he wants a map in this film, it needs a line from him.

**Multi-voice dialogue.** The script is one narrator from first word to last. Beats 4-6 are reported speech
("They didn't celebrate"), not lines spoken by characters, so putting words in a character's mouth would be
writing his script for him. Two characters appear on screen and are drawn as two distinct people; they do not
speak.

Both of these live in the separate 15-20 s unseen-input test clip instead, where the input is a fixture written
for the test and labelled as one, not his script.

## What this means for the five-shot acceptance test

- split_panels: honest, four separate beats (2, 9, 10, and 13 if wanted).
- doc_ui_zoom: honest, beat 11.
- evidence_corkboard: arguable, beat 7. It is a money board rather than detective evidence; the primitive draws
  it, but he should say whether a corkboard is the right metaphor for "they made their money from film".
- map_journey: absent from his words. Not drawn.
- multi-voice dialogue: absent from his words. Not drawn.

Three of five are honestly supported, one is arguable, two are absent. The separate fixture clip covers the two
absent ones with input that is openly a fixture.
