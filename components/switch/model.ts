import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const MODEL_URL = "/models/switch.glb";
export const HDRI_URL = "/hdri/studio.hdr";

/** Part names as authored in Blender. */
export type PartName = "housing base" | "upper housing" | "Stem" | "spring" | "Gold cross point";

// Model scale: the base is 1.8 units wide, which is 15.6 mm on a real MX-style switch.
export const UNITS_PER_MM = 1.8 / 15.6;
/** Full stem travel (4 mm) in model units. */
export const TRAVEL = 4 * UNITS_PER_MM;
/** Actuation point as a fraction of full travel (2 mm of 4 mm, the MX standard). */
export const ACTUATION = 0.5;

// Physically based replacements for the flat materials exported from Blender.
// `base` is the material color stored in the GLB.
const MATERIALS: Record<PartName, (base: THREE.Color) => THREE.MeshPhysicalMaterial> = {
    // Bottom housing: opaque nylon, semi-matte.
    "housing base": (base) =>
        new THREE.MeshPhysicalMaterial({ color: base, roughness: 0.42, specularIntensity: 0.6, ior: 1.53 }),
    // Stem: dense POM with a soft sheen.
    Stem: (base) => new THREE.MeshPhysicalMaterial({ color: base, roughness: 0.3, specularIntensity: 0.7, ior: 1.48 }),
    // Top housing: frosted smoke polycarbonate. The high roughness blurs whatever is
    // seen through it, so the internals read as soft shapes instead of shimmering
    // refractions while the camera moves.
    "upper housing": () =>
        new THREE.MeshPhysicalMaterial({
            color: "#c4c7cd",
            transmission: 0.97, // a little light scatters in the shell itself, keeping it gray rather than black
            thickness: 0.3,
            roughness: 0.36,
            ior: 1.55,
            attenuationColor: "#a3a6ad",
            attenuationDistance: 1.2,
            specularIntensity: 0.5,
        }),
    // Contact leaves: gold plating. Emissive is driven at runtime to flash on actuation.
    "Gold cross point": () =>
        new THREE.MeshPhysicalMaterial({
            color: "#f3c766",
            metalness: 1,
            roughness: 0.24,
            envMapIntensity: 2.2, // little to reflect on a plain backdrop, so boost the environment
            anisotropy: 0.4,
            emissive: "#ffc04d",
            emissiveIntensity: 0,
        }),
    // Spring: polished stainless steel.
    spring: () => new THREE.MeshPhysicalMaterial({ color: "#c9ccd1", metalness: 1, roughness: 0.14 }),
};

// GLTFLoader sanitizes node names (spaces become "_"); map them back to the Blender names.
export const partName = (o: THREE.Object3D) => o.name.replace(/_/g, " ") as PartName;

// Parts pushed back in depth where they share a plane with a neighbor (see polygonOffset below).
const DEPTH_BACKED = new Set<PartName>(["upper housing", "housing base"]);

// Creased-normal threshold: edges sharper than this stay hard, flatter ones are smoothed.
const CREASE_ANGLE = THREE.MathUtils.degToRad(40);

/**
 * Rest position of a part, captured on first use. Rigs can be rebuilt on the same scene
 * (StrictMode double effects, HMR, remounts); reading `position` then would bake an
 * already displaced pose into the rest state and double every offset.
 */
export const restPosition = (obj: THREE.Object3D): THREE.Vector3 => (obj.userData.rest ??= obj.position.clone());

/**
 * Wraps the spring in a pivot placed at its lower face, so scaling the pivot on y
 * compresses the spring from the bottom like a real one. Idempotent: a second call
 * returns the existing pivot instead of nesting another.
 */
export function springPivot(mesh: THREE.Mesh): { pivot: THREE.Group; length: number } {
    const parent = mesh.parent!;
    if (parent.userData.springPivot) return { pivot: parent as THREE.Group, length: parent.userData.length };
    mesh.updateWorldMatrix(true, false);
    const box = new THREE.Box3().setFromObject(mesh);
    const pivot = new THREE.Group();
    pivot.userData.springPivot = true;
    pivot.userData.length = box.max.y - box.min.y;
    pivot.position.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
    parent.add(pivot);
    pivot.attach(mesh);
    return { pivot, length: pivot.userData.length };
}

/** Smoothstep easing. */
export const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * Fixes the exported geometry and swaps in physical materials, in place.
 * Safe to call once per cloned scene.
 */
export function upgradeSwitchScene(scene: THREE.Object3D) {
    scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        // The exported normals are smoothed across hard edges, which smears shading over
        // flat faces. Recompute them so only edges below CREASE_ANGLE are smoothed.
        // Vertex colors in the file are plain white and only cost bandwidth, so drop them.
        const geo = mesh.geometry.clone();
        geo.deleteAttribute("color");
        geo.deleteAttribute("color_1");
        mesh.geometry = toCreasedNormals(geo, CREASE_ANGLE);

        const make = MATERIALS[partName(mesh)];
        if (!make) return;
        const src = mesh.material as THREE.MeshStandardMaterial;
        const mat = make(src.color.clone());
        // Match the source (double-sided) so inner housing walls stay visible, but cast
        // shadows from back faces only to avoid self-shadowing acne on front faces.
        mat.side = THREE.DoubleSide;
        mat.shadowSide = THREE.BackSide;
        // Some faces are exactly coplanar: the stem's top plate with the housing top, and
        // the contact leaves with the inner base wall. Without an offset they z-fight while
        // orbiting. Nudge the housings back so the stem and contacts always win.
        if (DEPTH_BACKED.has(partName(mesh))) {
            mat.polygonOffset = true;
            mat.polygonOffsetFactor = 1;
            mat.polygonOffsetUnits = 2;
        }
        mesh.material = mat;
    });
}
