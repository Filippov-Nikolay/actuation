# Switch Model

Interactive landing about a single keystroke, "До первой буквы" (Before the first
letter), built with Next.js and React Three Fiber around a 3D mechanical keyboard
switch.

| Route | What it is |
| --- | --- |
| `/actuation` | "Точка срабатывания", one press seen from outside and inside (`/` redirects here on this branch) |
| `/switch` | "До первой буквы", the scroll-driven landing |
| `/viewer` | Bare model viewer: hover to explode, drag to orbit |

## N°01 — "Точка срабатывания" (monochrome edition)

A strict, premium black-and-white page: one press shown at once from the outside and
from inside the housing. This branch restyles the graphite/violet version from
`feat/actuation`; the mechanics are the same.

- **Palette:** ink `#0B0B0C`, paper `#ECEBE7` and greys only. The switch itself is
  re-materialed in monochrome: ivory stem, satin graphite base, piano-black cover with
  a clearcoat, steel spring, polished light-metal contacts.
- **Light:** neutral white only. Long strip softboxes draw the glossy cover as thin
  white lines; there is no warm accent.
- **Rhythm:** ink hero and macro, an inverted paper catalog where unpicked parts fade
  into the paper, and an ink final plate with a light-weight "N°01".
- **Details:** a hairline plate frame with corner marks (difference-blended so it
  reads on ink and on paper), viewfinder corners on the macro window, and a SPACE key
  that inverts to white while held.

1. **Two cameras, one press.** A large, motionless assembled switch, and a small macro
   window on the two gold contact pads with a dashed callout to their place on the
   housing. Holding Space (or the outlined on-screen SPACE key) moves the stem in both
   views; at the actuation point the moving leaf closes the gap and "Контакт замкнут"
   lights up. Releasing opens it again.
2. **Into the mechanism.** Scrolling grows the macro window to fill the screen, a
   light slides across the bend, then the camera rides out with the leaf through the
   side of the housing and pulls back to the vertical teardown, gold contact on the
   right.
3. **Engineering catalog.** Four rows (stem, housing, spring, contact group); picking
   one turns the camera to that part and dims the rest.
4. **Ad frame.** The assembled switch on a matte graphite plane next to "VIOLET 01".

The GLB stores the contact group as one mesh, but it consists of four loose pieces:
the fixed leaf, the moving leaf and a pad on each. `contactLeaves.ts` splits it by
connected components, measures the pad gap (about 0.2 mm) and hinges the moving leaf
at its root so a ~1.3 degree bend closes the gap exactly. In the macro view the stem's
own leg is what holds the leaf open at rest, as in a real MX-style switch.

A single driver advances the press once per frame so both views always show the same
moment; like VIOLET / 01, all shots render through drei `<View>`s on one canvas.

## The story

1. **One letter.** Press any key: the stem goes down while the key is held and
   returns on release; the typed letter appears beside a caret and, huge, behind
   the model. Touch devices get a large holdable on-screen key.
2. **One press, frozen.** A scroll-pinned scene maps scroll to stem travel. The
   housings turn see-through ("x-ray") so the spring and contacts can be followed.
   A scale marks rest, actuation (2 mm) and full travel (4 mm); the visitor's
   letter appears exactly at actuation, while the key is still moving.
3. **Teardown.** The switch explodes along its vertical axis on a graphite
   backdrop. Hover or tap a part to isolate it; drag to orbit (mouse only).
4. **Your rhythm.** Type a phrase: every keystroke becomes a bar (width = hold
   time, gap = pause). "Воспроизвести" replays the exact rhythm on the 3D switch.

Sound is synthesized with WebAudio (distinct press and release clicks) and is off
until enabled.

## Getting started

```bash
npm install
npm run dev      # http://localhost:3000
```

Other scripts: `npm run build`, `npm start`, `npm run lint`.

## Project layout

| Path | Purpose |
| --- | --- |
| `components/switch/model.ts` | Shared model setup: physical materials, normal and z-fighting fixes, switch dimensions |
| `components/landing/Landing.tsx` | Landing markup, keyboard and scroll handling |
| `components/landing/Stage.tsx` | The single 3D canvas: camera choreography, press, x-ray, explode, part picking |
| `components/landing/Finale.tsx` | Rhythm recording, strip and replay |
| `components/landing/story.ts` | Shared mutable story state read by the 3D scene every frame |
| `components/actuation/` | "Точка срабатывания": shots, press driver, contact leaf split, page |
| `components/switch/instance.ts` | Independent switch copies for multi-shot pages (shared geometry, own materials) |
| `components/switch/sound.ts` | Synthesized switch sounds (press, release, latch snap) |
| `components/SwitchViewer.tsx` | The standalone viewer at `/viewer` |
| `public/models/switch.glb` | Switch model exported from Blender |
| `public/hdri/studio.hdr` | Studio environment map used for lighting and reflections |

## How it works

- **Materials.** The GLB ships flat materials with no textures. On load they are
  replaced with `MeshPhysicalMaterial`s per part (nylon base, POM stem, frosted
  polycarbonate top housing, gold contacts, steel spring). The base and stem keep
  the colors authored in Blender.
- **Geometry fixes.** Exported normals are smoothed across hard edges, so they are
  recomputed with a 40 degree crease angle. A few faces of neighboring parts are
  exactly coplanar; the housings get a small `polygonOffset` to prevent z-fighting.
- **One canvas, scripted camera.** HTML owns typography, input and scrolling; one
  fixed, transparent canvas sits between the page background and the text. Scroll
  progress of each pinned section is written to a plain mutable object
  (`story.ts`) that the scene reads in `useFrame`, so scrolling and typing never
  re-render React. The camera blends between per-scene poses and shifts the model
  beside the text with a film offset instead of moving it in world space.
- **Mechanics.** Travel and actuation follow the MX standard (4 mm / 2 mm) scaled
  to the model. The spring is re-parented under a pivot at its lower face and
  compressed with the stem.

## Performance notes

Measured for the viewer on integrated Intel Iris Xe at 1400x900, device pixel
ratio 1.5: about 13 ms per frame. The landing uses the same setup.

- `frameloop="demand"`: frames are rendered only while something changes
  (scroll, key press, orbit, animation). An idle page costs nothing.
- The shadow map is re-rendered only while parts move.
- The transmission pass renders at half resolution; the housing is frosted, so
  the difference is not visible.
- No post-processing. Screen-space AO alone cost about 45 ms per frame and was
  barely visible on the dark backdrop. Tone mapping and MSAA are native to the
  renderer, and the vignette is a CSS gradient.
- Hover raycasts go through a BVH (`<Bvh>`), and shaders are precompiled
  (`<Preload all />`).

## Credits

- Fonts: Manrope and IBM Plex Mono (Google Fonts, SIL Open Font License).

- Environment map: [Studio Small 09](https://polyhaven.com/a/studio_small_09)
  by Poly Haven, licensed CC0.
