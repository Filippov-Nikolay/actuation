"use client";

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Bvh, Environment, Lightformer, OrbitControls, Preload, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { ACTUATION, HDRI_URL, MODEL_URL, TRAVEL, ease, partName, upgradeSwitchScene, type PartName } from "../switch/model";
import { clamp01, emit, frame, pickKeyOf, story, travelFromScroll, type PickKey } from "./story";
import { useStory } from "./useStory";

// ---------------------------------------------------------------------------------------
// Camera choreography
// ---------------------------------------------------------------------------------------

/**
 * A camera pose in orbit terms around `target`. `shift` moves the rendered model
 * horizontally as a fraction of viewport width (via the camera film offset), so the
 * model can sit beside the text column without moving it in world space.
 */
type Pose = { az: number; el: number; dist: number; target: THREE.Vector3; shift: number };

const pose = (az: number, el: number, dist: number, target: [number, number, number], shift: number): Pose => ({
    az: THREE.MathUtils.degToRad(az),
    el: THREE.MathUtils.degToRad(el),
    dist,
    target: new THREE.Vector3(...target),
    shift,
});

// Landscape layout: text on the left, model on the right.
const WIDE = {
    hero: pose(38, 14, 7.6, [0, 0.05, 0], 0.2),
    // Close, from the contact side, slightly above the base rim: with the housings in
    // x-ray mode the stem legs, the spring and the gold leaf are all in view at once.
    press: pose(28, 7, 6.7, [0, -0.25, 0.1], 0.06),
    // Seen from the other side, so the contact leaf slides out to the right of the base.
    explode: pose(-32, 16, 11.5, [0, 0.75, 0.3], 0.12),
    finale: pose(40, 18, 15, [0, 0.1, 0], 0.27),
};
// Portrait layout: model centered, text stacked above it.
const TALL = {
    hero: pose(38, 14, 13.5, [0, 1.75, 0], 0),
    press: pose(28, 7, 9.4, [0, 0.55, 0.1], 0),
    explode: pose(-32, 16, 19, [0, 1.45, 0.3], 0),
    finale: pose(40, 18, 18, [0, 2.4, 0], 0),
};

const lerpPose = (out: Pose, a: Pose, b: Pose, t: number) => {
    out.az = THREE.MathUtils.lerp(a.az, b.az, t);
    out.el = THREE.MathUtils.lerp(a.el, b.el, t);
    out.dist = THREE.MathUtils.lerp(a.dist, b.dist, t);
    out.target.lerpVectors(a.target, b.target, t);
    out.shift = THREE.MathUtils.lerp(a.shift, b.shift, t);
    return out;
};

/** Where the story currently wants the camera, from scroll progress alone. */
function desiredPose(out: Pose) {
    const set = story.portrait ? TALL : WIDE;
    lerpPose(out, set.hero, set.press, ease(clamp01(story.press / 0.3)));
    lerpPose(out, out, set.explode, ease(clamp01(story.explode / 0.35)));
    lerpPose(out, out, set.finale, ease(clamp01(story.finale)));
    return out;
}

/**
 * X-ray amount for the press scene: the base turns see-through and the top housing
 * clears up, so the compressing spring and the stem legs inside can be followed.
 */
const xrayAmount = () => ease(clamp01(story.press / 0.25)) * (1 - clamp01(story.explode * 4));

/** Overall explode amount: rises through the explode scene, reassembles in the finale. */
const explodeAmount = () => ease(clamp01((story.explode - 0.15) / 0.6)) * (1 - ease(clamp01(story.finale * 1.4)));

/** Applies `shift` (fraction of viewport width) as a horizontal film offset. */
function applyShift(camera: THREE.PerspectiveCamera, shift: number) {
    // updateProjectionMatrix() moves the frustum by near * filmOffset / filmWidth; the
    // frustum is 2 * near * tan(fov / 2) * aspect wide at the near plane.
    const frustumWidth = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect;
    const offset = -shift * frustumWidth * camera.getFilmWidth();
    if (Math.abs(camera.filmOffset - offset) > 1e-6) {
        camera.filmOffset = offset;
        camera.updateProjectionMatrix();
    }
}

// ---------------------------------------------------------------------------------------
// Switch model
// ---------------------------------------------------------------------------------------

// Per-part displacement in the exploded view, along the vertical axis. The contact leaf
// also slides out sideways so the housing no longer covers it.
const EXPLODE_OFFSETS: Record<PartName, [number, number, number]> = {
    "housing base": [0, 0, 0],
    "Gold cross point": [0, 0.2, 1.35],
    spring: [0, 0.75, 0],
    "upper housing": [0, 1.3, 0],
    Stem: [0, 2.05, 0],
};

type Part = {
    name: PartName;
    key: PickKey;
    /** Object that is moved: the mesh itself, or the pivot group for the spring. */
    obj: THREE.Object3D;
    mesh: THREE.Mesh;
    rest: THREE.Vector3;
    offset: THREE.Vector3;
    center: THREE.Vector3; // geometry center in mesh space, for camera focus
    material: THREE.MeshPhysicalMaterial;
    color: THREE.Color;
    env: number;
};

const damp = THREE.MathUtils.damp;

type Rig = {
    parts: Part[];
    springPivot: THREE.Group | null;
    springLength: number;
    anim: { key: number; glow: number; explode: number; scroll: number };
    /** Per-part dimming in the explore scene, 0..1, indexed like `parts`. */
    dims: number[];
};

/** Collects the movable parts and inserts a bottom pivot for compressing the spring. */
function buildRig(scene: THREE.Object3D): Rig {
    scene.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });

    const parts: Part[] = [];
    let springPivot: THREE.Group | null = null;
    let springLength = 1;
    for (const mesh of meshes) {
        const name = partName(mesh);
        let obj: THREE.Object3D = mesh;
        if (name === "spring") {
            // Compress the spring from its bottom end: re-parent it under a pivot placed
            // at its lower face, then scale the pivot vertically with the stem travel.
            const box = new THREE.Box3().setFromObject(mesh);
            springLength = box.max.y - box.min.y;
            springPivot = new THREE.Group();
            springPivot.position.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
            mesh.parent!.add(springPivot);
            springPivot.attach(mesh);
            obj = springPivot;
        }
        mesh.geometry.computeBoundingBox();
        const material = mesh.material as THREE.MeshPhysicalMaterial;
        if (name === "housing base") {
            // Rendered in the transparent pass from the start: toggling `transparent` later
            // would recompile the shader mid-scroll. At opacity 1 it still looks opaque.
            material.transparent = true;
        }
        parts.push({
            name,
            key: pickKeyOf(name),
            obj,
            mesh,
            rest: obj.position.clone(),
            offset: new THREE.Vector3(...(EXPLODE_OFFSETS[name] ?? [0, 0, 0])),
            center: mesh.geometry.boundingBox!.getCenter(new THREE.Vector3()),
            material,
            color: material.color.clone(),
            env: material.envMapIntensity,
        });
    }
    return {
        parts,
        springPivot,
        springLength,
        anim: { key: 0, glow: 0, explode: 0, scroll: 0 },
        dims: parts.map(() => 0),
    };
}

function SwitchModel({ focusRef }: { focusRef: React.RefObject<THREE.Vector3 | null> }) {
    const gltf = useGLTF(MODEL_URL);
    // A prepared clone: a remount (e.g. HMR) never inherits displaced parts from the cache.
    const scene = useMemo(() => {
        const clone = gltf.scene.clone(true);
        upgradeSwitchScene(clone);
        return clone;
    }, [gltf.scene]);
    const floorY = useMemo(() => new THREE.Box3().setFromObject(scene).min.y, [scene]);
    const invalidate = useThree((s) => s.invalidate);
    const get = useThree((s) => s.get);

    // Mutable animation state lives in a ref: it changes every frame and must never re-render.
    const rigRef = useRef<Rig | null>(null);
    const clearPick = useRef<ReturnType<typeof setTimeout> | null>(null);

    useLayoutEffect(() => {
        const { shadowMap } = get().gl;
        // Shadows are re-rendered only while parts move (see useFrame).
        shadowMap.autoUpdate = false;
        shadowMap.needsUpdate = true;
        rigRef.current = buildRig(scene);
        invalidate();
    }, [scene, get, invalidate]);

    useEffect(
        () => () => {
            if (clearPick.current) clearTimeout(clearPick.current);
        },
        [],
    );

    useFrame((state, rawDt) => {
        if (!rigRef.current) return;
        const { parts, springPivot, springLength, anim: a, dims } = rigRef.current;
        const dt = Math.min(rawDt, 0.05); // a stalled tab must not make parts jump on resume
        const before = a.key + a.glow + a.explode + a.scroll;

        // The physical key responds almost instantly; scroll-driven travel is already smooth.
        a.key = damp(a.key, story.keyHeld ? 1 : 0, 32, dt);
        const scrollTarget = travelFromScroll(story.press) * (1 - clamp01(story.explode * 5));
        a.scroll = damp(a.scroll, scrollTarget, 14, dt);
        a.explode = damp(a.explode, explodeAmount(), 8, dt);
        const travel = Math.max(a.key, a.scroll);
        // The contacts flash the moment the stem passes the actuation point.
        a.glow = damp(a.glow, travel >= ACTUATION ? 1 : 0, travel >= ACTUATION ? 30 : 5, dt);

        const xray = xrayAmount();
        let dimMoving = false;
        parts.forEach((p, i) => {
            p.obj.position.copy(p.rest).addScaledVector(p.offset, a.explode);
            if (p.key === "stem") p.obj.position.setY(p.obj.position.y - travel * TRAVEL);

            // In the explore scene, everything but the picked part recedes.
            const dimTarget = story.explore && story.picked && story.picked !== p.key ? 1 : 0;
            const dim = damp(dims[i], dimTarget, 7, dt);
            if (Math.abs(dim - dims[i]) > 1e-4) dimMoving = true;
            dims[i] = dim;
            p.material.color.copy(p.color).multiplyScalar(1 - 0.7 * dim);
            p.material.envMapIntensity = p.env * (1 - 0.75 * dim);
            if (p.name === "housing base") {
                p.material.opacity = 1 - 0.72 * xray;
                p.material.depthWrite = xray < 0.02;
            } else if (p.name === "upper housing") {
                p.material.roughness = THREE.MathUtils.lerp(0.36, 0.08, xray);
            }
            if (p.key === "contacts") p.material.emissiveIntensity = 0.32 * a.glow * (1 - dim);
        });
        if (springPivot) springPivot.scale.y = 1 - (travel * TRAVEL) / springLength;

        // Report the picked part's world center so the camera rig can lean toward it.
        const picked = story.explore && story.picked ? parts.find((p) => p.key === story.picked) : null;
        focusRef.current = picked ? picked.mesh.localToWorld(picked.center.clone()) : null;

        const moved = Math.abs(a.key + a.glow + a.explode + a.scroll - before) > 1e-5;
        if (moved) state.gl.shadowMap.needsUpdate = true;
        if (moved || dimMoving) invalidate();
    });

    const pick = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
        if (!story.explore) return;
        e.stopPropagation();
        if (clearPick.current) clearTimeout(clearPick.current);
        const key = pickKeyOf(partName(e.object));
        if (story.picked !== key) {
            story.picked = key;
            emit();
            invalidate();
        }
    };
    // Unpicking is debounced: the camera leans toward the picked part, which can slide it
    // out from under the cursor for a moment; an instant unpick would make it oscillate.
    const unpick = () => {
        if (clearPick.current) clearTimeout(clearPick.current);
        clearPick.current = setTimeout(() => {
            story.picked = null;
            emit();
            invalidate();
        }, 450);
    };

    return (
        <group>
            <Bvh firstHitOnly>
                <primitive object={scene} onPointerOver={pick} onPointerOut={unpick} onClick={pick} />
            </Bvh>
            {/* Shadow catcher: an invisible floor that renders only the model's shadow. */}
            <mesh rotation-x={-Math.PI / 2} position={[0, floorY, 0]} receiveShadow>
                <planeGeometry args={[60, 60]} />
                <shadowMaterial transparent opacity={0.22} color="#1b1530" />
            </mesh>
        </group>
    );
}

// ---------------------------------------------------------------------------------------
// Camera rig
// ---------------------------------------------------------------------------------------

function CameraRig({ focusRef, orbit }: { focusRef: React.RefObject<THREE.Vector3 | null>; orbit: boolean }) {
    const invalidate = useThree((s) => s.invalidate);
    // Mutable per-frame state, created on first use.
    const state = useRef<{
        want: Pose;
        cur: Pose;
        offset: THREE.Vector3;
        sph: THREE.Spherical;
        resetUntil: number;
        lastReset: number;
        wasOrbit: boolean;
    } | null>(null);

    useFrame(({ camera: cam, controls: c }, rawDt) => {
        const camera = cam as THREE.PerspectiveCamera;
        const controls = orbit ? (c as unknown as OrbitControlsImpl | null) : null;
        const dt = Math.min(rawDt, 0.05);
        const now = performance.now();
        state.current ??= {
            want: desiredPose(pose(0, 0, 1, [0, 0, 0], 0)),
            cur: desiredPose(pose(0, 0, 1, [0, 0, 0], 0)),
            offset: new THREE.Vector3(),
            sph: new THREE.Spherical(),
            resetUntil: 0,
            lastReset: story.resetViewToken,
            wasOrbit: false,
        };
        const st = state.current;
        const { want, cur, offset, sph } = st;

        if (story.resetViewToken !== st.lastReset) {
            st.lastReset = story.resetViewToken;
            st.resetUntil = now + 1200;
        }

        desiredPose(want);
        // Lean toward a picked part: move the look-at point halfway to it and dolly in a little.
        if (focusRef.current) {
            want.target.lerp(focusRef.current, 0.5);
            want.dist *= 0.8;
        }

        const userDriven = controls && now > st.resetUntil;
        if (userDriven) {
            // OrbitControls owns the angles; the rig only eases the target and distance
            // toward the focused part so the visitor's own rotation is preserved.
            // Hand the current look-at point to the freshly mounted controls (they start at the origin).
            if (!st.wasOrbit) controls.target.copy(cur.target);
            cur.target.x = damp(cur.target.x, want.target.x, 3, dt);
            cur.target.y = damp(cur.target.y, want.target.y, 3, dt);
            cur.target.z = damp(cur.target.z, want.target.z, 3, dt);
            offset.copy(camera.position).sub(controls.target);
            sph.setFromVector3(offset);
            sph.radius = damp(sph.radius, want.dist, 3, dt);
            controls.target.copy(cur.target);
            camera.position.copy(cur.target).add(offset.setFromSpherical(sph));
            controls.update();
            // Mirror the camera back into `cur` so leaving orbit mode does not jump.
            cur.az = sph.theta;
            cur.el = Math.PI / 2 - sph.phi;
            cur.dist = sph.radius;
            st.wasOrbit = true;
            applyShift(camera, cur.shift);
            // OrbitControls requests its own frames while damping; keep easing toward a focused part.
            if (focusRef.current || cur.target.distanceToSquared(want.target) > 1e-7) invalidate();
            return;
        }
        st.wasOrbit = false;

        // Damped follow of the scripted pose. Angles and distance ease a little slower than
        // the target so the camera arcs instead of cutting across.
        const k = 4;
        cur.az = damp(cur.az, want.az, k, dt);
        cur.el = damp(cur.el, want.el, k, dt);
        cur.dist = damp(cur.dist, want.dist, k, dt);
        cur.target.x = damp(cur.target.x, want.target.x, k + 1, dt);
        cur.target.y = damp(cur.target.y, want.target.y, k + 1, dt);
        cur.target.z = damp(cur.target.z, want.target.z, k + 1, dt);
        cur.shift = damp(cur.shift, want.shift, k, dt);

        sph.set(cur.dist, Math.PI / 2 - cur.el, cur.az);
        camera.position.copy(cur.target).add(offset.setFromSpherical(sph));
        camera.lookAt(cur.target);
        if (controls) {
            controls.target.copy(cur.target);
            controls.update();
        }
        applyShift(camera, cur.shift);

        const settled =
            Math.abs(cur.az - want.az) < 1e-4 &&
            Math.abs(cur.el - want.el) < 1e-4 &&
            Math.abs(cur.dist - want.dist) < 1e-3 &&
            cur.target.distanceToSquared(want.target) < 1e-7 &&
            Math.abs(cur.shift - want.shift) < 1e-4;
        if (!settled) invalidate();
    });
    return null;
}

// ---------------------------------------------------------------------------------------
// Stage
// ---------------------------------------------------------------------------------------

useGLTF.preload(MODEL_URL);

/** Bridges the on-demand render loop to the DOM side (scroll and key handlers). */
function FrameBridge() {
    const invalidate = useThree((s) => s.invalidate);
    useEffect(() => {
        frame.request = () => invalidate();
        return () => {
            frame.request = () => {};
        };
    }, [invalidate]);
    return null;
}

export default function Stage({ allowOrbit }: { allowOrbit: boolean }) {
    const explore = useStory((s) => s.explore);
    const focusRef = useRef<THREE.Vector3 | null>(null);
    const orbit = allowOrbit && explore;

    return (
        <Canvas
            shadows="percentage"
            frameloop="demand"
            dpr={[1, 1.5]}
            camera={{ fov: 30, near: 0.3, far: 80, position: [5, 2, 6] }}
            gl={{
                alpha: true,
                antialias: true,
                powerPreference: "high-performance",
                stencil: false,
                toneMapping: THREE.NeutralToneMapping,
            }}
            onCreated={({ gl }) => {
                // The housing is frosted, so anything seen through it is blurred anyway:
                // the transmission pass can render at half resolution at no visible cost.
                gl.transmissionResolutionScale = 0.5;
            }}
        >
            <FrameBridge />

            {/* Studio HDRI (Poly Haven, CC0) plus product-photography softboxes. */}
            <Environment files={HDRI_URL} environmentIntensity={1.6} environmentRotation={[0, Math.PI / 4, 0]}>
                <Lightformer form="rect" intensity={2.5} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[8, 8, 1]} />
                {/* Long, narrow key strip: a continuous highlight that runs along the spring coils. */}
                <Lightformer form="rect" intensity={3.5} position={[-4, 1.5, 3]} rotation-y={Math.PI / 3} scale={[1.2, 8, 1]} />
                <Lightformer form="rect" intensity={1.5} position={[4, 1, 3]} rotation-y={-Math.PI / 3} scale={[3, 6, 1]} />
                {/* Alternating bright strips behind: light and dark bands on the bent contact leaf. */}
                <Lightformer form="rect" intensity={4} color="#e6ebff" position={[-3, 2, -5]} rotation-y={Math.PI / 6} scale={[1.5, 6, 1]} />
                <Lightformer form="rect" intensity={3} color="#e6ebff" position={[4, 2, -4]} rotation-y={-Math.PI / 5} scale={[1.5, 6, 1]} />
            </Environment>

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
            <directionalLight position={[-3, 4, -5]} intensity={1.2} color="#c8d4ff" />

            <Suspense fallback={null}>
                <SwitchModel focusRef={focusRef} />
            </Suspense>

            {/* Free rotation is offered only once the visitor reaches the explore scene,
                and only with a mouse: on touch screens it would capture page scrolling. */}
            {orbit && <OrbitControls makeDefault enablePan={false} enableZoom={false} enableDamping />}
            <CameraRig focusRef={focusRef} orbit={orbit} />
            <Preload all />
        </Canvas>
    );
}
