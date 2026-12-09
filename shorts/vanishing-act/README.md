# The Vanishing Act — v0.1.2

57 s vertical Short (Rick's Clips style), three.js, timed to `audio/voice.mp3`.

## Render (Chrome, Termux)
    npm install            # three, mp4-muxer
    npx http-server -c-1 -p 8080
Open `http://localhost:8080/index.html`, press **Export MP4** (720p) or open `?scale=1.5` first for 1080p.

## What is new
- Figures are flat 2D drawings redrawn every frame on camera-facing cards: thick dark outline, white head wider than tall, black oval eyes, tube limbs, ball hands, flat hats (ring eyes, sweat drop, flying cap on shock).
- Sets are textured 3D: Poly Haven PBR textures (velvet, wood, brick, planks) and models (bookshelf, table, oil lamp, lantern, candelabras, picture frame, books), painted theatre/street panoramas.
- Glass bells: fresnel glass shader; hundreds of instanced bells with handwritten name cards in the hidden room.

## Credits
Textures, models and HDRIs: Poly Haven (CC0). Fonts: Caveat and Rye (SIL Open Font License, `assets/fonts`).
