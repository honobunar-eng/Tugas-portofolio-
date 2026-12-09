# Petrov — v0.1.0

A 57 s vertical Short in the Rick's Clips style, three.js, timed to `audio/voice.mp3`. Characters come from `character.js` (2D rigs drawn on cards).

## Run
    npm install
    npx http-server -c-1 -p 8080         # open /index.html, then Export MP4
    node stills.mjs stills               # 20 key frames as PNG (no GPU needed)
    node render_fast.mjs                 # full MP4, parallel + skips repeated frames (needs ffmpeg)

Sets: bunker, Moscow at night, war room, ruined cities, breakfast table, space. 19 shots. Textures/models: Poly Haven (CC0).
