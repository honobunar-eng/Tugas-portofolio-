# The Guy Who Was Always 5 Minutes Away — v0.1.0

A vertical Short (720x1280, 30 fps) in the Rick's Clips style, three.js. Sets (from the 3D-world guide): a warm restaurant with a tower of empty plates, the street outside it (storefront, parked cars), a golden/night teen bedroom, a kitchen for the friends' homes. A live phone (group chat "Dinner crew", call screen, the photo with its LAST WEEKEND stamp) carries the story.

**Hook (first 3 s):** he throws his phone onto the bed and dives after it, then a cut to his friends' table piled with empties — the contradiction the voice explains.

Timing comes from the voice (`audio/voice.mp3` = parking.mp3, aligned with Whisper into `audio/words.json`, 55.2 s). The voice skips the title line, so the title rides on the first shot as a chip.

- `node stills.mjs out` — stills; `node director.mjs out` — the director's report; `node sfx.mjs out.wav` — effects.
- Colab (T4): `five-minutes_render_v0.1.0.ipynb`. See `../LESSONS.md`.
