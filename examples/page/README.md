# A page surface: print on a flat sheet

`scene.json` pins two sheets on a wall: a newspaper and a form. Both are the same item carrying different print, which
is the point - a description says what is printed, not how it is drawn.

    node tools/render_scene.mjs --scene examples/page/scene.json --out examples/page/frame.png --size 1280x720
    python3 tools/framegate.py --still examples/page/frame.png --desc examples/page/scene.json

Measured on the shipped frame:

      luma  frame.png  bt601 mean 0.4236  bt709 mean 0.4260  band 0.28-0.45  (declared dark)  (measured inside the letterbox)
      PASS luma band and text fit

Everything on a sheet is placed in fractions of the sheet, so the same page works at any size on any surface:
`photos` are picture blocks, `blocks` are solid bars (a headline, a caption, a rule), `lines` are ruled rows of print
with the last row short like set type, and `text` is hand lettered in the brush alphabet. `y` on a text run is the TOP
of the lettering, not a baseline, because the brush glyphs overshoot their advance.

Two things that will cost an afternoon if they are not known:

- A wall is a box of `thick` (0.2 m by default) centred on its line, so the face you see is 0.1 m into the room. A sheet
  hung at the wall's line is inside the wall and does not render. These sheets sit at z -3.86 against a wall at -4.00.
- A sheet and its print are placed together: the printed face is a plane at half the sheet's height, so the sheet's own
  box is lifted to match. A page whose print sits in its top half and a coloured lip below it is that offset coming back.
- The print is a texture `px` pixels wide (1024 by default). A wide shot is fine at that; a push in magnifies it and the
  ink goes soft, so a page a camera move ends on wants `px` at 2560. This scene uses 2560 because
  `projects/page-push/` pushes in on its masthead.
