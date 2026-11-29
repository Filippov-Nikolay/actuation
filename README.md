# Actuation

[Live site](https://actuation-btn.vercel.app)

Actuation — Inside a Mechanical Switch: a scroll-driven landing about a single mechanical keyboard switch,
built with Next.js and React Three Fiber. One press, seen from outside, from inside and
part by part, in a strict ink-and-paper style around the violet and graphite switch.

## The page

1. **01 — Нажатие.** A large assembled switch and a small macro window on the two gold
   contact pads. Holding Space (or the on-screen SPACE key) moves the stem in both
   views; at the actuation point the moving leaf closes the gap. Scrolling grows the
   macro window to full screen, then the camera rides out with the leaf and pulls back
   to the vertical teardown.
2. **02 — Ход.** Scroll drives the stem. The housings fade to x-ray, a vertical scale
   tracks travel, and the stem holds for a beat at the actuation point while current
   pulses run along PCB traces from the contact pins.
3. **03 — Пружина.** The camera pulls off the spring coils; the stem drops in and
   compresses the spring, next to a live force-over-travel chart and its figures.
4. **04 — Устройство.** A paper catalog, pinned: the scroll steps through stem,
   housing, spring and contact group, turning the camera to each with numbered
   callouts on the parts.
5. **05 — Корпус.** "Всё на своём месте.": cover and base part under a top-down camera.
6. **06 — Целиком.** The plate rises out of darkness: the spotlight comes up on the
   base, the other parts drop into place, then a scroll turntable and one last press.

Sound is synthesized with WebAudio (press, release and a latch snap) and is off until
enabled.

## Getting started

```bash
npm install
npm run dev      # http://localhost:3000
```

Other scripts: `npm run build`, `npm start`, `npm run lint`.

## Project layout

| Path | Purpose |
| --- | --- |
| `app/page.tsx` | The page (fonts, metadata) |
| `components/mechanism/Mechanism.tsx` | Markup, scroll and keyboard handling, HTML overlays |
| `components/mechanism/Shots.tsx` | The 3D shots, one per View, plus the press driver and shader warmup |
| `components/mechanism/store.ts` | Shared mutable state read by the shots every frame; scroll timings |
| `components/switch/model.ts` | Model setup: physical materials, normal and z-fighting fixes, dimensions |
| `components/switch/instance.ts` | Independent switch copies per shot (shared geometry, own materials) |
| `components/switch/contactLeaves.ts` | Splits the contact group into a fixed and a hinged moving leaf |
| `components/switch/sound.ts` | Synthesized switch sounds |
| `public/models/switch.glb` | Switch model exported from Blender |
| `public/hdri/studio.hdr` | Studio environment map used for lighting and reflections |

## How it works

- **Materials.** The GLB ships flat materials with no textures. On load they are
  replaced with `MeshPhysicalMaterial`s per part (nylon base, POM stem, graphite top
  housing, gold contacts, steel spring).
- **Geometry fixes.** Exported normals are smoothed across hard edges, so they are
  recomputed with a 40 degree crease angle. A few faces of neighboring parts are
  exactly coplanar; the housings get a small `polygonOffset` to prevent z-fighting.
- **One canvas, many Views.** Every shot is a drei `<View>` on one fixed canvas, each
  tracking its DOM element. Section backgrounds are HTML under the canvas and the
  shots render transparent, so the canvas trailing the scroll by a frame never tears
  a section edge.
- **Contact leaves.** The GLB stores the contact group as one mesh of four loose
  pieces. `contactLeaves.ts` splits it by connected components, measures the pad gap
  (about 0.2 mm) and hinges the moving leaf so a ~1.3 degree bend closes it exactly.
- **Mechanics.** Travel and actuation follow the MX standard (4 mm / 2 mm) scaled to
  the model. The spring is re-parented under a pivot at its lower face and compressed
  with the stem.

## Performance notes

- `frameloop="demand"`: frames render only while something changes.
- Every View compiles its shaders right after load (drei's `<Preload>` only compiles
  the root scene), so no scene stalls the scroll the first time it shows.
- Shadow-casting lights update their own shadow map only when their scene moves.
- No post-processing; the floor reflector renders at 512 px.

## Credits

- Fonts: Manrope and IBM Plex Mono (Google Fonts, SIL Open Font License).
- Environment map: [Studio Small 09](https://polyhaven.com/a/studio_small_09)
  by Poly Haven, licensed CC0.
