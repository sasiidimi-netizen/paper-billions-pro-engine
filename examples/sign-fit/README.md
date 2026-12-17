# A sign board that fits, and one that refuses

`scene.json` puts "Obama O's" on a 2.2 x 0.8 m board. `too-long.json` puts "Cap'n McCain's" on a 0.62 x 0.62 m board,
which cannot hold it.

    node tools/render_scene.mjs --scene examples/sign-fit/scene.json --out examples/sign-fit/frame.png --size 1280x720
    node tools/render_scene.mjs --scene examples/sign-fit/too-long.json --out /tmp/x.png --size 1280x720

The first writes a frame. The second refuses:

    text does not fit: "Cap'n McCain's" needs 4335.5px of ink at size 634.9 and a sign board 0.62x0.62 m
    (1024x1024 px face) allows 860.2px. The smallest lettering allowed is 215.9px, which still needs 1474.1px.

Measured on the shipped frame:

    python3 tools/framegate.py --still examples/sign-fit/frame.png --desc examples/sign-fit/scene.json
      luma  frame.png  bt601 mean 0.3226  bt709 mean 0.3127  band 0.28-0.45
      text  items[1].text on a sign board 2.2x0.8 m  "Obama O's"  ink 860.2 px of a 860.2 px box, scale 0.98
      PASS luma band and text fit

The board is the fixed width and the lettering flexes: 8% of the width stays clear at each side, and the lettering will
shrink to 34% of the size the description asked for before the engine refuses the string instead of drawing it smaller.
