# Switch Model

Landing experiments around a single 3D mechanical keyboard switch, built with
Next.js and React Three Fiber. The home page lists every variant.

| Route | What it is |
| --- | --- |
| `/` | Index of all variants |
| `/actuation-mono` | "Точка срабатывания", monochrome edition (current favorite) |
| `/actuation` | "Точка срабатывания", the first graphite and violet version |
| `/violet` | VIOLET / 01, a product campaign page |
| `/esc` | ESC ROOM, a quest inside one key |
| `/switch` | "До первой буквы", the scroll-driven landing |
| `/viewer` | Bare model viewer: hover to explode, drag to orbit |

## N°01 — "Точка срабатывания", monochrome edition (`/actuation-mono`)

The same mechanics as `/actuation`, restyled as a strict black-and-white catalog
plate. Only the page goes monochrome; the switch keeps its violet base and stem,
graphite cover and gold contacts, which are the only color on the page.

- **Palette and type:** ink `#0B0B0C`, paper `#ECEBE7` and greys; Manrope with IBM
  Plex Mono for labels. A hairline frame with corner marks (N°01, Mechanical switch,
  Violet / Graphite) runs around the viewport.
- **Hero:** a live travel gauge under the SPACE key marks the actuation point on
  the scale.
- **"02 — В цифрах":** full travel, actuation point, part count and contact gap,
  all measured from the model.
- **Catalog on paper:** numbered callouts ride on the parts; unpicked parts fade
  toward the backdrop.
- **Final plate:** pinned over a scroll turntable on a glossy graphite floor under
  a spotlight, with a spec grid and one last press.

Every View warms up its shaders right after load (drei's `<Preload>` only compiles
the root scene, not the portal scenes of Views), and the spot shadow is redrawn
only when the press moves the switch.

## "Точка срабатывания" (`/actuation`)

A restrained, industrial-design page on graphite: one press shown at once from the
outside and from inside the housing.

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

## VIOLET / 01 (`/violet`)

A launch page for a violet mechanical switch, staged like product photography.

1. **The object and an impossible shadow.** The exploded switch floats over a milk
   floor, yet the floor carries one soft keycap-shaped shadow (a canvas mask). The
   pointer gently moves the camera.
2. **The press makes a poster.** Holding Space (or a finger on the scene) assembles
   the parts, gold leaf first and stem last; the fake shadow hands over to the real
   one. At the bottom the camera drops to floor level, violet fills the screen and
   a full-screen poster opens. Where the pointer was at the press sets the poster's
   key light (left and low: dark body, long shadow; up and right: lit facets and
   gold). "Сохранить постер" downloads it as a PNG with its typography.
3. **Three macro shots on scroll.** Spring arcs that resolve into a spiral and get
   compressed by the stem; the gold leaf alone in a narrow "jewelry" frame, turning
   edge-on with one glint; the housing from straight above, cover and base parting
   along one axis.
4. **Contact sheet.** Three prints: the overview, the spring macro and the visitor's
   own poster (or an empty slot with "Поставить свет").

One fixed canvas renders every shot through drei `<View>`s, each tracking its DOM
element, so the page needs a single WebGL context. Each shot clones a prepared
master switch (shared geometry, own materials). The canvas is cleared manually every
frame because `preserveDrawingBuffer` (needed to save the poster) disables the
browser's implicit clear.

## ESC ROOM (`/esc`)

1. **A strange window.** A system window says "press Esc to exit". The dark frame
   around the screen is really the latch loop of the switch's top housing; the
   "desktop" inside it is a self-lit plane in the 2.4:1 opening.
2. **The reveal.** Esc (or the close box) collapses the window, the caret stays
   hanging, and the camera slides sideways along a spline so the near edge of the
   frame overlaps the far one before it pulls out to the exploded switch.
3. **Hold to assemble.** Holding the button (or Space) brings the parts together in
   order: contact leaf, spring, cover, stem. Releasing eases them apart. The last
   stretch resists, holds still for a beat, then the latches snap ("tak") and an
   Esc keycap, the only extra 3D part, drops onto the stem.
4. **The real Esc.** Pressing Esc again depresses the keycap and closes the whole
   page like one window, landing on a home screen (a stand-in for the portfolio
   main page) where a small violet Esc key leads back inside.

On portrait screens the opening only spans a band, so the rest is masked until the
camera moves; otherwise the trick would show before the reveal.

## "До первой буквы" (`/switch`)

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
| `app/page.tsx` | Index of the variants |
| `components/landing/Landing.tsx` | Landing markup, keyboard and scroll handling |
| `components/landing/Stage.tsx` | The single 3D canvas: camera choreography, press, x-ray, explode, part picking |
| `components/landing/Finale.tsx` | Rhythm recording, strip and replay |
| `components/landing/story.ts` | Shared mutable story state read by the 3D scene every frame |
| `components/actuation/` | "Точка срабатывания": shots, press driver, contact leaf split, page |
| `components/actuation-mono/` | Its monochrome edition (reuses the contact leaf split) |
| `components/violet/` | VIOLET / 01: shots, shared state, keycap shadow mask, page |
| `components/esc/` | ESC ROOM: quest state, 3D stage and camera director, desktop texture, procedural keycap |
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
