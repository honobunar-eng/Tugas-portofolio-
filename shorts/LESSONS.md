# Lessons (read before starting any new short)

- Zip must be flat and tested from an extracted copy: every `import './x.mjs'` must exist (v0.1.0 shipped without `gpu_modes.mjs`; the GPU probe crashed and looked like "no GPU").
- Never render the full video here; stills or <= 8 s only. New version number for every Colab render (package.json, notebook, zip, README).
- No continuous noise in the sfx (city bed, birds): sparse, quiet effects only. Voice stays on top.
- A lying/sleeping figure: lower the card onto the blanket and check it with a still; a rotated card pivots about its middle and floats otherwise.
- Black frames on the T4 (stairs, v0.1.1): suspect a NaN in the HDR buffer (AO/bloom). `render_fast.mjs` now redraws a blank frame with `window.safeMode(true)` and, if still blank, repeats the previous frame. The director scans for black frames too (SwiftShader may not show them; if the user reports black frames, look at lights/particles in that shot).
- `main.js` of midnight-snack is edited directly now (the `_frag` builder is gone). Keep `phone/` untouched.
- Director (`node director.mjs out`) is blind to drawing, acting and humour; always look at the contact sheet and at stills of the odd moments. Composition scores stay low when heads are near edges: frame figures with head room.
- Reply in Indonesian, short, say what was not verified.
- like-photo: no voice from the user means no timing. Shots are anchored to script lines (`A(line, fraction)`); `align.py` (Whisper + difflib) turns the real voice into `audio/words.json` in Colab. Test the aligner with perturbed input (it is in the session notes: drop 8 % of the words, misspell 6 %: max error 0.31 s).
- Phone insert shots: no depth-of-field blur on the screen (the band blurred the chat text); keep the phone at scale ~0.85 so the person stays in frame.
- Never make the user's run depend on a file they did not give (like-photo v0.1.0 asserted on a missing mp3). A cell must either work alone or fall back by itself (tts.py makes the voice when there is no mp3).

## five-minutes v0.1.0 feedback (same set, same camera, same model) — read before every new story
- **One set for 20 of 37 shots is a failure.** Give every place in the story its own set (home of each friend = a different room: kitchen, living room, den), and move the same story beat through different rooms. Reuse a set only for the same place, and never cast a second character into the hero's room.
- **The camera sat at azimuth 0, d 2–4, on every shot.** The references (P045–P049, P026, P042): 61 % frontal but 31 % three-quarter, 12 % profile, rear some; 40 % of shots off eye level, wide shots high; long takes of 5 s+ hold half the running time and travel through several framings; heads are ~22 % of the frame width (so d ≈ 7–10, not 2–4; close-ups only ~17 %). Write each shot with a different azimuth/height than the one before, use `CH(...)` key chains for long takes, and keep the camera inside the side walls (|x| inside the room).
- **Same model for everybody.** The references' figures share ONE construction but differ by hat/hair + garment colour + secondary marks (beard/moustache in ~46 %, glasses ~49 %), plus body shape. Always set `shape` (bean/wide/pear/round/tall), hat or hair, garment, and a beard/glasses/stache per character; add background extras (P065). Never reuse a look for a second person.
- A phone in hand = the PH prop only; do not also give the figure `hold: 'mobile'` (two phones).
- **Sun glare:** the golden mood (sun 6.2, window sky x2.4, shaft 1.0) blew out windows and faces. Now sun 4.0, sky x1.5, shaft 0.45; check every windowed set in a still before shipping, and check the director's "blown out / clipped white" lines.
- **Save before a big change:** every delivered version gets a git tag (`<project>-vX.Y.Z`) pushed to the repo, so the user can go back (`git checkout five-minutes-v0.1.1`, or download that tag's folder). Tags so far: five-minutes-v0.1.0, five-minutes-v0.1.1, like-photo-v0.1.2.

## five-minutes v0.1.2 — characters from the Rick's Clips analysis (mp_full.docx)
- Looks live in `looks.js` (not main.js) so `sheet.mjs` and the film share one table. A flat zip must include looks.js, sheet.html, sheet.mjs.
- Pastel (softened, not neon) garment colours; identity = shape + headwear/hair + garment colour + one mark (beard/stache/glasses). Check with the character sheet before rendering.
- Sheet layout: tall shapes need px ≈ 95–110 at the front row, else heads leave the canvas.

## five-minutes v0.1.3 — blank frame and furniture overlap
- A camera at a wide azimuth (-50) with the global pull-back landed inside geometry: a flat brown frame. The director now samples every 0.25 s and flags luma spread < 12 (`flat frames`). Keep side azimuth ≤ ~35 in small rooms.
- Place chairs from the table's measured Box3 (footprint + 0.34), never from hard-coded offsets.
- Poly Haven downloads from this container were blocked (403 / policy); environment detail is limited to the 20 bundled models.

## five-minutes v0.1.4 — the imaginer and serial names
- When model downloads are blocked, `imagine.js` builds high-poly props from code (lathe/rounded-box/capsule + generated wood and fabric textures); `node imagine.mjs out` checks polygon count (>= 6000), base on y=0, NaN and size, and draws `imagine_sheet.png`. Add a model there, not in main.js.
- Every pack gets a serial: `./pack.sh <version>` -> `five-minutes_v<version>-FM<yymmdd>-<hash>.zip` + notebook with the same id; the notebook reads `serial` from package.json, so the Drive folder is unique per build.

## five-minutes v0.1.5 — user feedback on v0.1.4
- Black frames (6 frames at 35.7 s) got past render_fast's retry because the caption is drawn in the same GL canvas, so a black picture still read luma ~2 (> 1.5). Blank threshold is now 6. Never judge "blank" with a threshold lower than what the overlay alone produces.
- `bodyPattern` rotated the pattern by -lean while the body rotates by +lean: stripes/checks tilted against the garment. Same sign as `rot()`.
- Idle motion that is visible as "wiggle" is amplitude > ~1 % of the body; breathing needs only 0.005. Talking motion is driven by pose.mouth (`lipsync`, per word from words.json), not by a clock.
- Void fix = ground to the horizon + props scattered 10-80 units out (`fillVoid`); props are registered in LODS: > 40 units -> baked sprite, outside the (padded) frustum -> hidden.

## five-minutes v0.1.6 — white haze and the HD shell
- The director never saw the white haze at 45.7-46.8 s (v0.1.4-0.1.5) because its flat-frame test needs a low luma spread; a washed-out frame is bright AND low-contrast. Bisect with `window.DBG.SETS[set].scene.children`: hide one child at a time and watch `frameLuma()`. The culprit was a thin lathe rug (GTAO). Use plain cylinders for flat floor props.
- Pasted "MASTER TECHNICAL SPECIFICATION" (Blender style: 1080x1920 60fps, shots 1.2-2.2 s, f/2.8) was applied only where it fits this three.js engine: talking bounce, cool fill light. Not applied: 60 fps, 1.2-2.2 s shots (conflicts with the Rick's Clips long-take research), Blender-only settings.

## five-minutes v0.2.0: Blender Cycles pipeline
- three.js stays the "director": `blender/export_sets.mjs` writes each set as GLB (GLTFExporter; LOD models forced visible, BackSide -> DoubleSide), `blender/export_anim.mjs` writes per frame the camera, figures (look + pose + world pos), phone (+ screen PNG), mood and the caption overlay PNG. `blender/bl_render.py` (bpy 5.3.1, Python 3.13 via uv in Colab) rebuilds the scene, lights it from the MOOD table and renders with Cycles.
- Cycles has no backface culling and no custom shaders: three `FrontSide` materials need a Backfacing->Transparent mix; sky planes and bulbs (unlit) must not cast shadows (they blocked the sun); glass must be transparent to shadow rays; meshes that export with no material (the fake light-shaft planes) show up as big white wedges: hide them.
- Interiors need a soft panel light under the ceiling (the engine had hemisphere + env light); exposure +0.4 EV over the MOOD value looked right with AgX.
- Characters are real 3D (char_rig.py, rigged): seen from behind they are blank white heads, so camera yaw is capped at 75 degrees.
- Not verified: render time on an L4 (CPU 24 spp at 360x640 took ~25 s), the Colab install of bpy via uv, dissolves/whip pans/bloom of the engine (not in Cycles frames; captions are overlaid from PNGs), animated props (food, doors) are static in the GLB.
- v0.2.1 (master prompt for Cycles/L4 applied where the pipeline allows): adaptive sampling 0.02, OIDN with albedo+normal, persistent data, AgX Medium High Contrast, camera motion blur (shutter 0.45, keys at f-1/f/f+1 inside a shot), fog-glow glare + 0.004 dispersion in the compositor (Blender 5 stores node settings as inputs), bevel 0.015, key sun 2 degrees (#FFF2DC), blue fill at 25 %. NOT applied: 1080x1920@60 fps (set SCALE=1.5 in the notebook for 1080p; 60 fps doubles the time), shots of 1.5-2.5 s (conflicts with Rick's long takes), paper-cutout characters (the rigged 3D ones stay), rim spot, stepped expressions per keyframe, saving a .blend.

## wrong-line v0.1.0 (THE GUY WHO ALWAYS PICKS THE WRONG LINE)
- New project folder `wrong-line/` = the five-minutes engine + Cycles pipeline with a new set (`supermarket`: 3 lanes, 2 self-checkouts, shelves, light panels) and 38 shots built from `script.mjs` lines; voice `audio/voice.mp3` (84 s) timed with `align.py` (whisper base, 224 words).
- Anything that moves or changes in the scene (carts, coupons, groceries, register/kiosk screens, lamp colours) is invisible to a static GLB: moving props are exported as one GLB each (`<set>__<key>.glb`) and placed per frame, screens as PNGs (flipped vertically: the importer needs it), lamp colours as hex. Name them in main.js (`MOV_`, `ITEM_`, `SCR_`, `LAMP_`).
- `set.reset` must hide the set's cast, or figures from the previous shot stay on screen.
- Not verified: render time on an L4, the Colab install, lip-sync of "Next!" (only cashier A is mapped).

## Cycles look pass (cards, outlines, cameras, IK)
- 3D rigged figures were worse than the engine's own drawn cards: figures are now exported as PNG cards per frame (<= 640 px wide) and lit as cut-outs. Disk: ~0.4 MB per person-frame.
- Inverted-hull outline: Solidify (+thickness, offset +1, flip normals) with a shader that is black only for camera rays on front faces of the hull; shadow and bounce rays must pass (otherwise the prop is black inside its own hull). Skip unlit meshes, big meshes (> 5 m) and tiny ones. 0.035 world units reads on a phone screen.
- Authored cameras: the old automatic pull-back (x1.3) and yaw cycle were removed for wrong-line; positions are only clamped inside the room. Top-down needs the ceiling hidden for the camera only (`visible_camera = False`, still casts light).
- `ik.js` arm IK round trip < 3e-5 over 1600 random targets; leg IK only checked loosely (seated thigh length differs).
- Open: hero head cut off at the top in close-ups (framing helper needed), sets still plain, top-down shots need composition, no real-render verification by the research tools yet.
- Camera depth: a set that is only 14 units deep forces every camera against the front wall, so all shots become close-ups. wrong-line's supermarket is 21.5 deep with an entrance wall; authored cameras are pulled back x1.5 (`s.pull`, 1 for deliberate close-ups; `s.zoom` is the engine's own FOV zoom, never reuse it) and kept inside the room. A head-framing rule raises the camera, then widens the lens, when a head centre rides above the top edge.

## Checking a Cycles build with ricks-clips-check (no full render here)
- Render an 8 s window at 30 fps, 252x448, 8 spp on CPU (~25 min, background), upscale to 720x1280 with ffmpeg, then `measure.py` + `compare.py`. A 10 fps preview with repeated frames is useless: the detector counts every repeat as a cut and the camera "stands still".
- First window (T=20-28 s, long takes, saturation x1.35, exposure -0.1): 17 of 22 checks and 6 of 16 measured patterns inside the references; light, colour, animation rate, loudness like theirs; the camera moves 100 % of the time. Off: 37.5 shots/min in that dense window (the whole film is ~16/min), camera speed in the whip (0.45 s whips now), sharpness (only 252 px).
- Not certified 1:1: the judged patterns (drawing, sets, acting) need side-by-side stills with the originals, and a full-length render on the L4.
- Notebook speed pass (v0.2.1): frames render to /content/frames (local SSD) and are copied to Drive once per 150-frame chunk; one ffmpeg run writes the master and the small copy (NVENC if the encoder works, libx264 fallback tested); Chromium/npm/bpy installs are skipped when already present; the uv cache lives on Drive. A filter label reused for video and audio (`[vs]`) broke the graph: test the real command, not just the syntax.
- Render speed pass (v0.2.3): bounces 8/4/4/6/16 -> 6/3/1/3/8 (-21 % render time on CPU, mean pixel difference 3.8/255, looks identical), light tree + adaptive min samples 16, 64 spp (OIDN), two Blender processes share one L4, each on one long frame range (persistent data pays off; a 60 s monitor loop copies frames to Drive). `--legacy` restores the old bounce counts. GPU concurrency gain is NOT measured (no GPU here).
- EEVEE (v0.3.0): `bl_render.py --engine eevee` (default). Looks near-identical to Cycles on this flat-lit film once the world colour is warm (EEVEE lights interiors with the world colour: a blue overcast sky turned the whole supermarket blue) and materials use `surface_render_method = DITHERED` (alpha-cut shadows from the cards). Here it only ran on Mesa software GL (~2 min a frame at 360x640); on the L4 it needs the EGL/GL libraries installed (notebook cell 4) and the probe in cell 5 falls back to Cycles when no NVIDIA renderer is reported. Not measured on a GPU.
- Colab cell 3 failed with `page.goto: Timeout 30000ms` when several Chromium processes loaded the engine at once: Playwright's default navigation timeout is 30 s. Fixed with `setDefaultTimeout(900000)`, browsers started 5 s apart, at most min(CPU, RAM/4 GB, 6) processes. A trailing `//` comment on a line swallowed the next statement in the same line (twice now): put comments on their own line when editing one-liners with scripts.
- User-tuned notebook (v0.3.1 edit) merged into the generator (v0.3.2): up to 10 export workers (CPU, RAM/3 GB), per-phase timings, closed log handles, 3 EEVEE render processes per GPU, truncated-frame cleanup (< 2 KB), backup that skips files still being written, ETA line, uncompressed PNG set inside `bl_render.py` (`--png` level) instead of patching the file from the notebook. Kept ours: uv cache on local disk (their cell 4 still used Drive and failed), EEVEE 16 spp (12 vs 32: mean difference 1.0/255, but outline edges and motion blur are a little grainier at 12), `cp -ru` when rsync is missing.
