# The studio: how a Short is made here

One pipeline for every film. Each stage names its tool and the rule that once broke a delivered package.

## 1. Script and voice
- `./new_short.sh <name> <voice.mp3> <script.txt>` copies the template film (engine, sets kit, props, checks, notebook) and aligns the voice (`align.py`, whisper).
- One sentence per line in `script.txt`. A first line in CAPITALS is the title chip, which the voice does not read.

## 2. World (sets)
- Build sets in `main.js` with the helpers: `block`, `cyl`, `ball`, `plane`, `canvasTex`, `addMoodLights`, `outlineProps`.
- Use readable colour blocks: a cream wall, teal block wainscot, terrazzo floor. Add joke lettering on props and a clock or notice board.
- Do not fill everything with saturated orange. A busy floor texture makes the shot detector split shots.
- Hard-surface props are modelled in sculta: `props/*.sculta` becomes `assets/props/*.glb`, loaded with `prop3(name, 'center'|'top'|'base')`.
  - Note: `box()` is centred.
  - Thin shells get `userData.noOutline`.
- Every set needs a mood. Give the key light from the side or back so figure shadows fall where the camera sees them.

## 3. Shots
- Use `HS(line, set, mood, camera, acting)`, with `CH`/`RIG.*` cameras. Fuse neighbouring lines into long takes; aim for about 18 shots a minute.
- Head size: the engine backs the camera off once per shot until a head is at most 0.33 of the frame width. The reference median is 0.22.
- Do not author close-ups everywhere.

## 4. Acting: everything is physical
- **Carrying:** items start somewhere real. The figure bends, the hand IK goes to the handle, and the item rises with the hand (`pickT`/`load`/`followLoad`). Items are placed from the DRAWN hand points after the IK, never from world coordinates.
- **Doors:** a PULL door hinged at the left jamb needs a negative `rotation.y`, so it swings toward the camera. Check the swing arc against the figures.

## 5. Sound
- `sfx.mjs` is a cue list per film. Rewrite it for each script; the gate runs it.

## 6. Gate (nothing is packed before it passes)
- `./gate.sh <project>` checks: syntax, the sound cue list, contacts (`checks.mjs`: floor, walls, door, camera in the room, figures on the floor) and head size (`headsize.mjs`).

## 7. Draft and measure
- Render: `render_fast.mjs --scale 0.667`. Then measure: `.claude/skills/ricks-clips-check` (measure.py + compare.py).
- The numbers judge tempo, light and colour, not drawing. Look at a contact sheet against reference frames at full size.
- Do not chase a check that wobbles by one.

## 8. Package and review
- `./pack.sh <version>` produces the zip and the Colab notebook. Test the zip from an extracted copy.
- The owner reviews on a full screen. Their notes start the next cycle on ONE shot until it is right; then the full film is rendered.
