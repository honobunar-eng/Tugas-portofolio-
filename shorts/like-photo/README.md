# The Guy Who Liked a 5-Year-Old Photo — v0.1.0

A vertical Short (720x1280, 30 fps) in the Rick's Clips style, three.js. Sets: a golden bedroom (night for the notification scene) and a sunny kitchen. A live phone screen (`gramr` app, drawn on a canvas) carries the story: the old photo, the like, the banner, the blocked account, the story, the follow, the chat.

**Timing comes from your voice.** Upload the narration mp3 next to the zip in Colab: cell 1b runs Whisper and `align.py` matches the script (`script.mjs`) to it and writes `audio/words.json`; every shot is anchored to a script line, so any voice speed works. `estimate.mjs` writes a guessed `words.json` (the one in the zip) for previews.

- `node stills.mjs out` — stills; `node director.mjs out` — the director's report; `node sfx.mjs out.wav` — effects.
- Colab (T4): `like-photo_render_v0.1.0.ipynb`. See `../LESSONS.md`.
