# The Guy Who Kept Hiding Food From Himself — v0.1.2

A 64 s vertical Short (720×1280, 30 fps) in the Rick's Clips style, made with three.js and timed to `audio/voice.mp3` (the narration, words timed with whisper). Flat 2D figures (`character.js`) stand on cards in 3D rooms.

## Run
    npm install
    npx http-server -c-1 -p 8080     # open index.html, press Export MP4 (Chrome)
    node stills.mjs stills            # a still for each shot
    node director.mjs director        # the harsh reviewer (see below)
    node sfx.mjs audio/sfx.wav        # the sound-effects track (sparse; no continuous bed)
Colab (T4): `midnight-snack_render_v0.1.2.ipynb` renders in 10 s segments and joins them with the voice and the effects.

## What is in it
- **Sets** (`main.js`): a kitchen (golden morning, moonlit night, night-vision), a bedroom, a staircase. A fridge with a door that opens and a hidden pizza, a snack cupboard, a locked box, a note, a key under a plant, a camera on a tripod.
- **Light**: a sun or moon through the window with a shaft and drifting dust, a sky/ground fill, practical lamps; each shot's mood sets the colour grade. Night-vision is a shader (green phosphor, scan lines, noise, a REC overlay).
- **Camera rigs** (`rig.js`): hold, push, pull, orbit, crane, dolly-zoom (vertigo), track, reveal, loom, plus a dutch roll. A handheld layer rides on top of every move.
- **Depth of field**: a focus band per shot (tilt-shift blur above and below the subject).
- **Director** (`director.mjs`): samples every shot 5 times and scores shot scales, camera work, composition, light, colour, life in the figures, cut rhythm and story coverage. It prints each penalty with its shot and writes a contact sheet. It cannot judge drawing, acting or humour.

## Credits
Textures and models: Poly Haven (CC0). Fonts: Caveat and Rye (SIL Open Font License).

See ../LESSONS.md for the checklist of past mistakes. v0.1.2: sleeping pose lowered onto the bed; black-frame guard in render_fast.mjs (safeMode); director scans for black frames.
