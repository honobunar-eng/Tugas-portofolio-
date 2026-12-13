---
name: ricks-clips-animation
description: Build, check and ship a vertical animated Short in the Rick's Clips engine and film style (flat outlined 2D figures standing in a detailed, lit 3D world, always-moving camera, three.js as director, Blender Cycles as the renderer). Use when asked to make or improve a Short in the shorts/ projects (five-minutes, wrong-line, ...), to improve their models, sets, camera or character acting, to add inverse kinematics, or to check one against the references before handing it over.
---

# Rick's Clips animation: the workflow

The target is the **engine and film style** of the reference channel, never its sets or characters (new story, new sets, new casts).
Read first: `shorts/LESSONS.md`, `.claude/skills/ricks-clips-check/research/README.md` (the research on 10 originals).

## The engine (what to copy)
- **Figures are flat**: round pale head, bean torso, noodle limbs, thick dark outline, a few drawn face states swapped in one frame. They are drawn by `character.js` (2D canvas cards) and stand in the 3D set. Do NOT replace them with a 3D rig (tried: blank heads from behind, looks wrong). In Cycles they are cut-out planes (`card/<frame>_<id>.png`), lit 70 % emission / 30 % diffuse, shadow from alpha.
- **The world is detailed 3D**: real light (sun + window + fill), soft shadows, depth of field, props with a dark outline (inverted hull in Blender), saturated colour, textured surfaces, dressed walls. Plain boxes are the failure mode: add signage, posters, products, wear.
- **The camera never rests** (rest ~8 % of shot time): slow push-ins dominate, long takes travel through several framings, whips at joins, top-down and worm's-eye angles, foreground objects out of focus. 10-22 shots per minute-long video. Captions: one fixed typography, top layer, no animation.
- **Animation**: body and camera update every frame (no on-twos), faces are held states, motion between actions is a near-static hold, percussive actions go held pose -> contact in 1-4 frames.
- **Inverse kinematics**: `ik.js` (`ikArm`, `ikLeg`, `reach`) turns "the hand must be here" into pose angles (analytic two-bone solve, round-trip tested by `node ik.test.mjs`). Use it for hands on handles, belts, screens, phones, carts; never hand-tune angles for contact.

## The pipeline
1. `script.mjs` (one line per sentence) + `audio/voice.mp3` -> `python3 align.py audio/voice.mp3` -> `audio/words.json` (whisper, matched to the script).
2. `main.js`: sets with `makeSet`, shots with `S(line, frac, set, mood, cameraFn, actingFn, extras)`; cameras from `rig.js` (`RIG.push/orbit/track/crane/reveal/loom/dollyZoom/hold`). Authored cameras must stay inside the room (post-pass clamp).
3. `blender/export_sets.mjs` (GLB per set + one GLB per moving prop), `blender/export_anim.mjs` (camera, people cards, phone, moving props, screens, lamps, caption overlay), `blender/bl_render.py` (bpy 5.3.1, Cycles, GPU, adaptive sampling, OIDN, motion blur, outline hull, card figures).
4. `pack.sh <version>` -> zip + render notebook + Cycles notebook, names carry version AND serial. Notebook cells show real logs on failure.

## Rules that cost tokens when broken
- Never render the full video here; stills and <= 8 s segments only. Each Colab render is a new version.
- Test the packed zip from an extracted copy (`node --check`, stills run) before handing over.
- Anything that moves or changes in a set (carts, items, screens, lamps) must be named (`MOV_`, `ITEM_`, `SCR_`, `LAMP_`) and exported per frame, or it is missing in Cycles.
- `set.reset` hides the cast; Cycles has no culling, no custom shaders: back faces, unlit planes (they block the sun), fake shaft planes need handling (see LESSONS).
- Do not hand over until the checks below pass. Say plainly what was not checked.

## Checks before handing over (in this order)
1. Stills of every shot (`stills.mjs`), then Cycles stills of the same frames: no void, no object through the lens, subject head inside the frame, faces readable, speaker on screen during quoted lines.
2. `node director.mjs out` (automatic critic of the three.js render: flat frames, blank frames, overlaps).
3. After a real render: `ricks-clips-check` (24 measured checks + 30 patterns + judged patterns) and, for any reference comparison, `rea-video` on the reference clips. Report counts, never a single percentage.
4. Only when the checks agree is the Short "1:1". Until then deliver look sheets, not the package.
