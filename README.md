# Switch Model

Interactive landing about a single keystroke, "До первой буквы" (Before the first
letter), built with Next.js and React Three Fiber around a 3D mechanical keyboard
switch.

| Route | What it is |
| --- | --- |
| `/esc` | ESC ROOM, a quest inside one key (`/` redirects here on this branch) |
| `/switch` | "До первой буквы", the scroll-driven landing |
| `/viewer` | Bare model viewer: hover to explode, drag to orbit |

## ESC ROOM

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
| `components/esc/` | ESC ROOM: quest state, 3D stage and camera director, desktop texture, procedural keycap |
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
