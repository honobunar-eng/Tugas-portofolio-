# Character lab — v0.3.0

Characters for the shorts, built and checked on their own before they go into a scene.

- `character.js` — the rig, the drawing and the animation. It has no dependencies.
- `index.html` — the lab page. It has three modes: `?mode=sheet`, `?mode=anim&t=1.2`, and `?mode=single&look=rival&pose=point&face=angry&hw=180`.
- `lab.mjs` — renders the lab with Playwright:
  - `node lab.mjs sheet` writes `out/sheet.png`;
  - `node lab.mjs anim` writes the frames in `out/anim_%04d.png`;
  - `node lab.mjs single "<query>" out/x.png` writes one character.

## Proportions

These were measured on frontal full-body crops of the reference Shorts. Every value is a ratio to the head width W.

| Part | Value |
|---|---|
| Head | height 0.90 W, white with a thin soft grey crescent at the lower right, one outline 0.033 W |
| Body | a bean, 0.70 W wide and 0.94 W tall. It *is* the garment: soft shading on the far side, seams, buttons, pockets, collar. There is no neck; the head overlaps the collar. |
| Arms and legs | one dark line 0.048 W thick. Arms are smooth curves; legs are straight, with an angular knee only when bent. |
| Hands | dark dots, radius 0.06 W |
| Legs | 1.15 W long |
| Eyes | small black ovals 0.07 × 0.10 W, 0.30 W apart, with a catch light |
| Brows | short and thick, 0.18 × 0.042 W |
| Mouth | small, 0.14 W; a laugh opens to 0.3 W |
| 3/4 turn (`dir`) | the face, hair, brim and garment details slide toward the side the head faces, and the far eye narrows |

## v0.3.0 additions

These come from the YouTube tutorial video:
- **Turn.** `dir` runs from -1 to 1, that is -90° to +90°. The body narrows, the shoulders and hips draw in, and the face, hair and garment details slide; pockets and the far eye hide near profile, and the hair shows on the back of the head.
- **Light.** Pass `light: [x, y]`, a screen direction toward the sun. The head crescent, the body gradient, the core shadow, the rim light, the shaded side of the hat and the contact shadow all follow it.
- **Body shapes.** Set `L.shape` to `bean`, `wide`, `pear`, `tall` or `round`. Each shape has its own leg length.
- **Textured hair and hats.**
  - Hair: `short` (strands in two tones), `curly` (scalloped bumps, each with a curl), `bun`, `slick`.
  - Hats: `cap` (tweed herringbone), `knit` (ribs and cuff), `straw` (cross-hatched weave), `bowler` (satin), `top`.
- **Expressions never snap.** When the face changes, the brows go first, then the mouth, and the eyes swap inside a blink. This is done in `lerpPose`, through `faceB`, `faceM` and `faceE`.

## Animation

- **Pose to pose.** `evalClip(keys, t)` takes keys of the form `{ t, pose, ease }` and eases between them. The 1/4, 2/4 and 3/4 in-betweens come from the ease. The `back` ease settles each key with a small overshoot. Angles are interpolated as angles, so hands travel on arcs.
- **Overlap.** The head trails the body by 0.07 s and the forearms trail by 0.11 s, so a move never goes as one stiff block.
- **Walk.** `walkPose(phase)` is a four-key cycle per step: contact 1/4, down 2/4, passing 3/4, up 4/4. The leading leg alternates every step.
- **Pose schema.** It is the schema the shorts already use (`arms[i].a/e`, `legs[i].a/k`, `lean`, `bob`, `sit`, `tilt`, `dir`, `dirY`, `face`, `mouth`, `brow`, `hold`, `alpha`, `back`, `hatOff`), so the current shots drive it unchanged. `squash` and `blink` are new.

## Import plan (not done yet)

1. In `main.js`, `drawFigure(g, T)` becomes `drawCharacter(ctx, look, pose, { x: cw/2, y: ch - FOOT*px, px, T })`.
2. `u.hands` and the head position come from its return value.
3. The head moves from hip + 1.2 to hip + 1.17 and the hip from 1.05 to 1.1, about +0.02 overall. The aim shots will barely move.
4. Check whether the post sharpen (×1.3) haloes the new thin outlines. If it does, exempt the cards from it.

The characters are original designs drawn in the style of the references.
