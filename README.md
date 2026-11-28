# Switch Model

Interactive 3D viewer for a mechanical keyboard switch, built with Next.js and
React Three Fiber. Hovering the model plays an exploded-view animation; dragging
orbits the camera.

## Getting started

```bash
npm install
npm run dev      # http://localhost:3000
```

Other scripts: `npm run build`, `npm start`, `npm run lint`.

## Project layout

| Path | Purpose |
| --- | --- |
| `components/SwitchViewer.tsx` | Scene setup, materials, exploded-view animation, camera rig |
| `app/page.tsx` | Full-screen page hosting the viewer and the CSS vignette |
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
- **Exploded view.** Offsets per part live in `EXPLODE_OFFSETS`. An invisible hit
  box sized to the exploded model keeps the animation from flickering when the
  cursor falls into a gap between parts.

## Performance notes

Measured on integrated Intel Iris Xe at 1400x900, device pixel ratio 1.5: about
13 ms per frame.

- `frameloop="demand"`: frames are rendered only while something changes
  (orbit, explode animation, hover). An idle scene costs nothing.
- The shadow map is re-rendered only while parts move.
- The transmission pass renders at half resolution; the housing is frosted, so
  the difference is not visible.
- No post-processing. Screen-space AO alone cost about 45 ms per frame and was
  barely visible on the dark backdrop. Tone mapping and MSAA are native to the
  renderer, and the vignette is a CSS gradient.
- Hover raycasts go through a BVH (`<Bvh>`), and shaders are precompiled
  (`<Preload all />`).

## Credits

- Environment map: [Studio Small 09](https://polyhaven.com/a/studio_small_09)
  by Poly Haven, licensed CC0.
