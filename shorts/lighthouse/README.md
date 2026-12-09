# The Lighthouse — v0.4.0

A 59 s vertical Short in the Rick's Clips style, made with three.js and timed to `audio/voice.mp3`. The characters come from character-lab v0.3.0 (`character.js`).

## Render (Chrome, Termux)
    npm install            # three, mp4-muxer
    npx http-server -c-1 -p 8080
Open `http://localhost:8080/index.html` and press **Export MP4** for 720p. For 1080p, open `?scale=1.5` first.

## Contents
- **Characters.** A 2D rig drawn fresh every frame on cards parallel to the image plane, with pose-to-pose keys plus anticipation and breakdown poses. Their shading follows the key light of the set.
  - **Keeper:** peaked cap, grey beard, name tag.
  - **Radio operator:** glasses, headset, tie.
  - **Passengers:** 8 old-fashioned outfits, tinted pale. 14 full cards stand near the camera, and an instanced billboard crowd fills the pier and the ship decks.
- **Sets.**
  - **The island:** a lighthouse with a turning beam, the keeper's cottage, a pier with lamps and a gate, a painted night sky, the sea and ships.
  - **The radio room:** the radio, a wall of tally marks, and a window onto the harbour.
  - **The mainland office:** a console, a map, the register card and the record of deaths.
- **Shots.** 20 shots with dissolves. Mouths move only on the operator's quoted line; the radio lines show as the radio dial lighting up.

## Credits
Textures and models: Poly Haven (CC0). This includes the Dutch ship, the radio transceiver, the lifebuoy, the crate, the hanging light and the office desk. Fonts: Caveat and Rye (SIL Open Font License, `assets/fonts`).
