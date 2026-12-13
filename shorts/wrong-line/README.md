# The Guy Who Was Always 5 Minutes Away — v0.1.6

A vertical Short (720x1280, 30 fps) in the Rick's Clips style, three.js. Sets (from the 3D-world guide): a warm restaurant with a tower of empty plates, the street outside it (storefront, parked cars), a golden/night teen bedroom, a kitchen for the friends' homes. A live phone (group chat "Dinner crew", call screen, the photo with its LAST WEEKEND stamp) carries the story.

**Hook (first 3 s):** he throws his phone onto the bed and dives after it, then a cut to his friends' table piled with empties — the contradiction the voice explains.

Timing comes from the voice (`audio/voice.mp3` = parking.mp3, aligned with Whisper into `audio/words.json`, 55.2 s). The voice skips the title line, so the title rides on the first shot as a chip.

- `node stills.mjs out` — stills; `node director.mjs out` — the director's report; `node sfx.mjs out.wav` — effects.
- Colab (T4): `five-minutes_render_v0.1.6.ipynb`. See `../LESSONS.md`.

v0.1.6: HD shell for every set (skirting, chair rail, crown line, ceiling beams, stepped window frames with reveal, glass and stone sills, textured brick street facades with cornices and framed windows), soft skylight (RectAreaLight) per window, PCF-soft 4096 shadows, cool fill light at 30 % of the key, talking bounce (6 % every ~7 frames). FIXED: a white haze over the den shot at 45.7-46.8 s (since v0.1.4, caused by the lathe rug under GTAO).

v0.1.5: idle motion x0.35, lip-sync on the five quoted lines (words.json), striped/checked shirts rotate with the body (were tilted against it), the world around every set is filled with ~56 models and ground, models farther than 40 units become one baked picture and models outside the lens are hidden, imaginer textures 2048 and every model >= 8000 triangles, black-frame guard in render_fast (threshold 6).

v0.1.4: the IMAGINER (`imagine.js`, critic `imagine.mjs`): 15 procedural high-poly props (sofas, armchair, bookshelf with 70 books, TV unit, vase of flowers, floor lamp, hydrant, trash can, planter, stove, frame, rug; ~340k triangles) placed in living room, den, bedroom and street. Builds are named `v<version>-<serial>` (serial FM<yymmdd>-<hash>, see `pack.sh`).

v0.1.3: camera no longer ends inside the bed/wall (blank brown frame at 4-5 s), chairs are placed outside the table footprint (restaurant + kitchen), den and night scenes brighter, living room dressed with a cabinet, plant and fruit bowl; director checks for flat frames.

v0.1.2: character models re-styled from the Rick's Clips analysis (mp_full.docx): pastel flat colours, one construction with different hat/hair/garment/marks per person, all looks in `looks.js`; `node sheet.mjs out.png` renders the character sheet (front, 3/4, side, 5 faces, phone, cheer/shrug).

v0.1.1: every character has its own build, hat/hair and face marks (wide/pear/round/tall, beard, glasses, moustache, straw hat…); background diners; five sets (bedroom, restaurant, street, kitchen, living room, gamer den) instead of one; 3/4, profile, low and high camera angles and long takes that travel through several framings (the references: 61 % frontal, 40 % off eye level, long takes hold half the running time).
