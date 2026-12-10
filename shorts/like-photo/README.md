# The Guy Who Liked a 5-Year-Old Photo — v0.1.2

A vertical Short (720x1280, 30 fps) in the Rick's Clips style, three.js. Sets: a golden bedroom (night for the notification scene) and a sunny kitchen. A live phone screen (`gramr` app, drawn on a canvas) carries the story: the old photo, the like, the banner, the blocked account, the story, the follow, the chat.

**Timing comes from the voice.** Nothing to upload: cell 1b makes the voice itself from the script with edge-tts (`tts.py`, a neural voice, needs Colab's internet; change it with `TTS_VOICE`). If a narration mp3 is in `/content` it is used instead: Whisper runs and `align.py` matches the script (`script.mjs`) to it and writes `audio/words.json`; every shot is anchored to a script line, so any voice speed works. `estimate.mjs` writes a guessed `words.json` (the one in the zip) for previews.

- `node stills.mjs out` — stills; `node director.mjs out` — the director's report; `node sfx.mjs out.wav` — effects.
- Colab (T4): `like-photo_render_v0.1.2.ipynb`. See `../LESSONS.md`.

v0.1.2: ships the real voice (`audio/voice.mp3`, the crush story) with its timing in `audio/words.json` (Whisper, 65.9 s). The voice skips the title line, so the title rides on the first shot as a chip.
