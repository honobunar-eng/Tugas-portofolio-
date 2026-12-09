# phone — The Fake Call, v0.4.4

A 53.6 s vertical Short in the Rick's Clips style, three.js, timed to `audio/voice.mp3`. One long street (stoop, café, bakery, school gate, park) and a cast drawn by `character.js` (an inventory of moustaches, beards, patterns, hats and gear: see `INVENTORY.md`; the style study is in `STYLE_NOTES.md`).

    npm install
    node stills.mjs stills               # one key frame per shot (no GPU needed)
    node render_fast.mjs --from 0 --to 10 --noaudio --out out/seg.mp4   # a part
    node sfx.mjs audio/sfx.wav           # the synthesised sound track (city, birds, steps, ring)

The full render is meant for the Colab notebook (`phone_render_v0.4.4.ipynb`, T4 GPU). 24 shots, captions word by word.


Set dressing: scanned props from Poly Haven (CC0): fire hydrant, metal trash can, painted wooden bench, outdoor table and chairs, standing chalkboard, potted plant, planter boxes, shrub, croissant, cakes, public payphone, manhole cover, street lamp. Facades have real recessed windows, sills, flower boxes and balconies (instanced).

v0.4.2: aerial opening that moves from frame 0, whip-pan blur on every join (no plain fades), tilt-shift in the aerial shots, dust in the sun, lamp halos, glossy car paint / chrome / metal props, an imaginary-phone hologram, head bounce and idle motion on every figure, and four new background characters walking the pavement in every street shot.

Car model: ferrari.glb from the three.js examples (CC-BY 4.0; original on Sketchfab by vicent091036 per the three.js repo).
v0.4.2: less noise (AO 8 samples, softer sharpening, calmer asphalt, fewer dust motes, 2 background walkers in wide shots only, shorter whip), dusk/night for 'next day / again / weeks later' with lit lamps and windows, and place/time chips.
v0.4.3: sound effects much quieter (sfx mixed at 0.35 gain instead of 1.0, phone ring lower), still ducked under the voice.
v0.4.4: no continuous noise in the sound track any more (city bed and birds removed; only a car pass, soft steps, cut swishes and the ring remain, all quieter), a handheld camera layer on every shot (drift, slight roll, slow push-in, snap-settle after hard cuts), and livelier figures (nods and talking hands while speaking, weight shift, stronger breath and sway).
