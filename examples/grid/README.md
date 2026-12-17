# A grid: one object, repeated

`scene.json` puts seven jars on each of four shelves. One grid item places all of them: the same object at a declared
spacing, with per-cell tones from a list and a little jitter so it reads as drawn rather than stamped.

    node tools/render_scene.mjs --scene examples/grid/scene.json --out examples/grid/frame.png --size 1280x720
    python3 tools/framegate.py --still examples/grid/frame.png --desc examples/grid/scene.json

Measured on the shipped frame:

      luma  frame.png  bt601 mean 0.0868  bt709 mean 0.0864  band 0.28-0.45  (declared dark)  (measured inside the letterbox)
      PASS luma band and text fit

    { "type": "grid", "at": [-0.9, 0.66, -3.70], "cols": 7, "rows": 4, "step": [0.27, 0.30],
      "item": { "type": "cyl", "rt": 0.05, "rb": 0.056, "h": 0.17 },
      "tones": ["paper:2", "metal:1", "wood:2", "paper:4", "fabric:0"], "jitter": 0.22, "gap": 0.08, "seed": 11 }

A cell is a place, not a centre: each child is lifted by half its own height so it stands ON the cell. Before that lift
a grid of jars sat halfway through its shelf, which is what this example first rendered as. A tone role the palette does
not have is refused by name rather than drawn in a wrong colour, so `glass` fails and `paper` does not.
