"use client";

import { Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Bvh, Environment, Lightformer, OrbitControls, Preload, useGLTF } from "@react-three/drei";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

const MODEL_URL = "/models/switch.glb";
const HDRI_URL = "/hdri/studio.hdr";
const BACKDROP = "#16171b";

// Per-part displacement in the exploded view. The base stays put, everything else lifts off.
const EXPLODE_OFFSETS: Record<string, [number, number, number]> = {
    "housing base": [0, 0, 0],
    "Gold cross point": [0, 0.1, 0.9],
    spring: [0, 0.7, 0],
    "upper housing": [0, 1.2, 0],
    Stem: [0, 1.9, 0],
};
const EXPLODE_TOP = 1.9; // how far the topmost part travels; sizes the hover hit zone

// Physically based replacements for the flat materials exported from Blender.
// `base` is the material color stored in the GLB.
const MATERIALS: Record<string, (base: THREE.Color) => THREE.Material> = {
    // Bottom housing: opaque nylon, semi-matte.
    "housing base": (base) =>
        new THREE.MeshPhysicalMaterial({
            color: base,
            roughness: 0.42,
            specularIntensity: 0.6,
            ior: 1.53,
        }),
    // Stem: dense POM with a soft sheen.
    Stem: (base) =>
        new THREE.MeshPhysicalMaterial({
            color: base,
            roughness: 0.3,
            specularIntensity: 0.7,
            ior: 1.48,
        }),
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
    // Contact leaves: gold plating.
    "Gold cross point": () =>
        new THREE.MeshPhysicalMaterial({
            color: "#f3c766",
            metalness: 1,
            roughness: 0.24,
            envMapIntensity: 2.2, // a dark backdrop leaves little to reflect, so boost the environment
            anisotropy: 0.4,
        }),
    // Spring: polished stainless steel.
    spring: () =>
        new THREE.MeshPhysicalMaterial({
            color: "#c9ccd1",
            metalness: 1,
            roughness: 0.14,
        }),
};

// GLTFLoader sanitizes node names (spaces become "_"); map them back to the Blender names.
const partName = (o: THREE.Object3D) => o.name.replace(/_/g, " ");

// Parts pushed back in depth where they share a plane with a neighbor (see polygonOffset below).
const DEPTH_BACKED = new Set(["upper housing", "housing base"]);

// Creased-normal threshold: edges sharper than this stay hard, flatter ones are smoothed.
const CREASE_ANGLE = THREE.MathUtils.degToRad(40);

// Smoothstep easing shared by the part animation and the camera rig.
const ease = (t: number) => t * t * (3 - 2 * t);

type Part = { obj: THREE.Object3D; base: THREE.Vector3; offset: THREE.Vector3 };

function SwitchModel({ progressRef }: { progressRef: React.RefObject<number> }) {
    const gltf = useGLTF(MODEL_URL);
    // Work on a clone so a remount (e.g. HMR) never inherits displaced parts from the cached scene.
    const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
    const [exploded, setExploded] = useState(false);
    const invalidate = useThree((s) => s.invalidate);
    const get = useThree((s) => s.get);

    const { parts, box } = useMemo(() => {
        const list: Part[] = [];
        const box = new THREE.Box3().setFromObject(scene);
        const center = box.getCenter(new THREE.Vector3());
        scene.traverse((o) => {
            if (!(o as THREE.Mesh).isMesh) return;
            const preset = EXPLODE_OFFSETS[partName(o)];
            // Unknown parts fall back to moving radially away from the model center.
            const offset = preset
                ? new THREE.Vector3(...preset)
                : o.position.clone().sub(center).normalize().multiplyScalar(0.8);
            list.push({ obj: o, base: o.position.clone(), offset });
        });
        return { parts: list, box };
    }, [scene]);

    useLayoutEffect(() => {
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
            const mat = make(src.color.clone()) as THREE.MeshPhysicalMaterial;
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

        // The shadow map is re-rendered only while parts move (see useFrame), not every frame.
        const { shadowMap } = get().gl;
        shadowMap.autoUpdate = false;
        shadowMap.needsUpdate = true;
        invalidate();
    }, [scene, get, invalidate]);

    // The canvas renders on demand. While the explode animation runs we request the next
    // frame; once it settles nothing is rendered and the GPU stays idle.
    useFrame((state, dt) => {
        const target = exploded ? 1 : 0;
        const cur = progressRef.current ?? 0;
        if (Math.abs(target - cur) < 1e-4) {
            if (cur === target) return;
            progressRef.current = target; // snap the tail of the damping curve
        } else {
            // Clamp dt so a stalled tab does not make parts jump when it resumes.
            progressRef.current = THREE.MathUtils.damp(cur, target, 5, Math.min(dt, 0.05));
        }
        const k = ease(progressRef.current);
        for (const p of parts) p.obj.position.copy(p.base).addScaledVector(p.offset, k);
        state.gl.shadowMap.needsUpdate = true;
        invalidate();
    });

    const enter = (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        if (!exploded) {
            setExploded(true);
            invalidate();
        }
        document.body.style.cursor = "pointer";
    };
    const leave = () => {
        setExploded(false);
        invalidate();
        document.body.style.cursor = "auto";
    };

    const size = box.getSize(new THREE.Vector3());
    const hitHeight = size.y + EXPLODE_TOP;

    return (
        <group>
            {/* BVH-accelerated raycasting: hover tests cost microseconds instead of a
                brute-force pass over ~28k triangles on every pointer move. */}
            <Bvh firstHitOnly>
                <primitive object={scene} onPointerOver={enter} />
            </Bvh>
            {/* Invisible hit zone sized to the exploded model. Hovering the model starts the
                explode; only leaving this zone collapses it, so parts do not flicker back and
                forth when the cursor lands in a gap between separated pieces. */}
            <mesh
                position={[0, box.min.y + hitHeight / 2, 0.4]}
                onPointerOut={leave}
                onPointerOver={(e) => exploded && e.stopPropagation()}
            >
                <boxGeometry args={[size.x * 1.15, hitHeight, size.z * 1.15 + 1]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
            {/* Shadow catcher: an invisible floor that renders only the model's shadow. */}
            <mesh rotation-x={-Math.PI / 2} position={[0, box.min.y, 0]} receiveShadow>
                <planeGeometry args={[60, 60]} />
                <shadowMaterial transparent opacity={0.55} color="#000000" />
            </mesh>
        </group>
    );
}

// Lifts and dollies the camera along with the explode animation so every part stays in frame.
// It applies only the per-frame delta, so the user's own orbit and zoom are preserved.
function CameraRig({ progressRef }: { progressRef: React.RefObject<number> }) {
    const prev = useRef(0);
    const offset = useMemo(() => new THREE.Vector3(), []);
    useFrame(({ camera, controls: c }) => {
        const controls = c as unknown as OrbitControlsImpl | null;
        if (!controls) return;
        const k = ease(progressRef.current ?? 0);
        const dk = k - prev.current;
        if (Math.abs(dk) < 1e-5) return;
        const lift = 0.95;
        const zoom = (s: number) => 1 + 0.75 * s;
        offset.copy(camera.position).sub(controls.target).multiplyScalar(zoom(k) / zoom(prev.current));
        controls.target.y += dk * lift;
        camera.position.copy(controls.target).add(offset);
        prev.current = k;
        controls.update();
    });
    return null;
}

useGLTF.preload(MODEL_URL);

export default function SwitchViewer() {
    const progress = useRef(0);
    return (
        <Canvas
            shadows="percentage"
            frameloop="demand"
            dpr={[1, 1.5]}
            camera={{ position: [2.6, 1.9, 3.6], fov: 35, near: 0.3, far: 60 }}
            gl={{ antialias: true, powerPreference: "high-performance", stencil: false, toneMapping: THREE.NeutralToneMapping }}
            onCreated={({ gl }) => {
                // The housing is frosted, so anything seen through it is blurred anyway:
                // the transmission pass can render at half resolution at no visible cost.
                gl.transmissionResolutionScale = 0.5;
            }}
        >
            <color attach="background" args={[BACKDROP]} />

            {/* Studio HDRI (Poly Haven, CC0) for physically plausible reflections and fill light. */}
            <Environment files={HDRI_URL} environmentIntensity={1.8} environmentRotation={[0, Math.PI / 4, 0]}>
                {/* Product-photography softboxes layered on top of the HDRI: long clean highlights
                    on plastic and metal, plus lifted shadows. */}
                <Lightformer form="rect" intensity={2.5} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[8, 8, 1]} />
                <Lightformer form="rect" intensity={3} position={[-4, 1.5, 3]} rotation-y={Math.PI / 3} scale={[2, 6, 1]} />
                <Lightformer form="rect" intensity={1.5} position={[4, 1, 3]} rotation-y={-Math.PI / 3} scale={[3, 6, 1]} />
                {/* Rear strip lights: bright rim on part edges against the dark backdrop. */}
                <Lightformer form="rect" intensity={4} color="#dfe6ff" position={[-3, 2, -5]} rotation-y={Math.PI / 6} scale={[2, 6, 1]} />
                <Lightformer form="rect" intensity={3} color="#dfe6ff" position={[4, 2, -4]} rotation-y={-Math.PI / 5} scale={[2, 6, 1]} />
                <Lightformer form="rect" intensity={0.25} color="#30323a" position={[0, -3, 0]} rotation-x={-Math.PI / 2} scale={[20, 20, 1]} />
            </Environment>

            {/* Key light; the only shadow caster. */}
            <directionalLight
                position={[3, 6, 4]}
                intensity={1.2}
                castShadow
                shadow-mapSize={[1024, 1024]}
                shadow-normalBias={0.03}
                shadow-bias={-0.0005}
                shadow-camera-left={-3}
                shadow-camera-right={3}
                shadow-camera-top={4}
                shadow-camera-bottom={-3}
            />

            {/* Cool back light separating the silhouette from the dark backdrop. */}
            <directionalLight position={[-3, 4, -5]} intensity={1.4} color="#c8d4ff" />

            <Suspense fallback={null}>
                <SwitchModel progressRef={progress} />
            </Suspense>

            <OrbitControls
                makeDefault
                target={[0, -0.1, 0]}
                enablePan={false}
                minDistance={2.5}
                maxDistance={12}
                enableDamping
            />
            <CameraRig progressRef={progress} />
            {/* Compile shaders and upload textures up front so the first explode does not hitch. */}
            <Preload all />
        </Canvas>
    );
}
