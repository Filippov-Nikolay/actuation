"use client";

import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, PerspectiveCamera, useEnvironment } from "@react-three/drei";
import * as THREE from "three";
import { ACTUATION, HDRI_URL, TRAVEL, ease, type PartName } from "../switch/model";
import { useSwitchInstance as useAnySwitch, type SwitchInstance } from "../switch/instance";
import { splitContactLeaves } from "./contactLeaves";
import { EXPAND_END, act, emitAct, type CatalogKey } from "./store";

const damp = THREE.MathUtils.damp;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const deg = THREE.MathUtils.degToRad;
const lerp = THREE.MathUtils.lerp;

export const GRAPHITE = "#191b1f";

// ---------------------------------------------------------------------------------------
// Rigging: the shared switch plus a flexing contact leaf
// ---------------------------------------------------------------------------------------

type Rig = {
    inst: SwitchInstance;
    leafPivot: THREE.Group;
    closeAngle: number;
    leafAxis: THREE.Vector3;
    /** Midpoint between the two contact pads, in the contact mesh's space. */
    gapCenter: THREE.Vector3;
};

/**
 * Splits the contact mesh and mounts the moving leaf on a hinge pivot. Idempotent per
 * instance: StrictMode runs memo factories twice, and splitting an already split mesh
 * would find no pads.
 */
function rigContacts(inst: SwitchInstance): Rig {
    const mesh = inst.parts["Gold cross point"].mesh;
    if (mesh.userData.rig) return mesh.userData.rig as Rig;
    const leaves = splitContactLeaves(mesh.geometry);
    mesh.geometry = leaves.fixed;
    const pivot = new THREE.Group();
    pivot.position.copy(leaves.hinge);
    const moving = new THREE.Mesh(leaves.moving, mesh.material);
    moving.position.copy(leaves.hinge).negate();
    moving.castShadow = moving.receiveShadow = true;
    pivot.add(moving);
    mesh.add(pivot);
    const rig: Rig = { inst, leafPivot: pivot, closeAngle: leaves.closeAngle, leafAxis: leaves.axis, gapCenter: leaves.gapCenter };
    mesh.userData.rig = rig;
    return rig;
}

/** Graphite-cover switch with its contact leaf rigged. VIOLET 01 palette. */
function useRig() {
    const inst = useAnySwitch({ graphiteCover: true });
    return useMemo(() => rigContacts(inst), [inst]);
}

/** Per-part explode offsets of the vertical teardown; the gold leaf slides out to +z. */
const EXPLODE: Record<PartName, [number, number, number]> = {
    "housing base": [0, 0, 0],
    "Gold cross point": [0, 0.2, 1.4],
    spring: [0, 0.85, 0],
    "upper housing": [0, 1.45, 0],
    Stem: [0, 2.35, 0],
};

/** Applies press travel, leaf closure and per-part explode amounts to a rig. */
function pose(rig: Rig, travel: number, closure: number, explode: (name: PartName) => number) {
    const { parts, springLength } = rig.inst;
    for (const [name, part] of Object.entries(parts) as [PartName, SwitchInstance["parts"][PartName]][]) {
        part.obj.position.copy(part.rest).addScaledVector(new THREE.Vector3(...EXPLODE[name]), explode(name));
    }
    parts.Stem.obj.position.y -= travel * TRAVEL;
    parts.spring.obj.scale.setY(1 - (travel * TRAVEL) / springLength);
    rig.leafPivot.quaternion.setFromAxisAngle(rig.leafAxis, rig.closeAngle * closure);
}

/** Shows or hides the parts that would block a close look at the contact pads. */
function showOccluders(rig: Rig, visible: boolean) {
    for (const name of ["housing base", "upper housing", "spring"] as PartName[]) rig.inst.parts[name].mesh.visible = visible;
}

/** World-space point between the contact pads. */
const gapWorld = (rig: Rig, out = new THREE.Vector3()) =>
    rig.inst.parts["Gold cross point"].mesh.localToWorld(out.copy(rig.gapCenter));

function placeCamera(camera: THREE.PerspectiveCamera, target: THREE.Vector3, az: number, el: number, dist: number, shift = 0) {
    camera.position.copy(target).add(new THREE.Vector3().setFromSphericalCoords(dist, deg(90 - el), deg(az)));
    camera.lookAt(target);
    const offset = -shift * 2 * Math.tan(deg(camera.fov) / 2) * camera.aspect * camera.getFilmWidth();
    if (Math.abs(camera.filmOffset - offset) > 1e-6) {
        camera.filmOffset = offset;
        camera.updateProjectionMatrix();
    }
}

/**
 * Industrial lighting: little ambient, a cold side key, and a long rectangular source
 * behind the dark cover that draws its edge as a thin white line.
 */
function ColdStudio({ ambient = 0.6 }: { ambient?: number }) {
    const map = useEnvironment({ files: HDRI_URL });
    return (
        <>
            <Environment map={map} environmentIntensity={ambient} environmentRotation={[0, -Math.PI / 2, 0]}>
                <Lightformer form="rect" intensity={7} color="#eef3ff" position={[0.5, 2.2, -5]} scale={[9, 0.7, 1]} />
                <Lightformer form="rect" intensity={1.5} color="#dfe6ff" position={[-6, 1, 1]} rotation-y={Math.PI / 2} scale={[1, 5, 1]} />
            </Environment>
            <directionalLight position={[-6, 3, 3]} intensity={3} color="#dbe6ff" />
            <directionalLight position={[2, 4, -6]} intensity={1.8} color="#ffffff" />
            {/* The only warm light: it finds the gold contact inside the housing. */}
            <pointLight position={[0.6, 0, 1.6]} intensity={2.5} distance={3} decay={2} color="#ffbf72" />
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Driver: one place that advances the press, so every view shows the same moment
// ---------------------------------------------------------------------------------------

export function Driver() {
    const invalidate = useThree((s) => s.invalidate);
    useFrame((_, rawDt) => {
        const dt = Math.min(rawDt, 0.05);
        const target = act.holding ? 1 : 0;
        act.travel = damp(act.travel, target, 26, dt);
        if (Math.abs(act.travel - target) < 1e-4) act.travel = target;
        const closed = act.travel >= ACTUATION;
        // The leaf snaps shut and springs back open a touch slower.
        act.closure = damp(act.closure, closed ? 1 : 0, closed ? 45 : 22, dt);
        if (closed !== act.closed) {
            act.closed = closed;
            emitAct();
        }
        if (act.travel !== target || Math.abs(act.closure - (closed ? 1 : 0)) > 1e-4) invalidate();
    }, 0);
    return null;
}

// ---------------------------------------------------------------------------------------
// Main shot: the huge, motionless assembled switch
// ---------------------------------------------------------------------------------------

export function MainShot() {
    const rig = useRig();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const target = useMemo(() => new THREE.Vector3(), []);
    const probe = useMemo(() => new THREE.Vector3(), []);

    useFrame((state) => {
        const camera = cameraRef.current;
        if (!camera) return;
        pose(rig, act.travel, act.closure, () => 0);
        // Slightly below and to the side, looking past the latch window into the housing.
        // Portrait: below the text, nudged left to leave the corner to the macro window.
        target.set(0, act.portrait ? 1.05 : 0.05, 0);
        placeCamera(camera, target, -62, -5, act.portrait ? 14 : 7.6, act.portrait ? -0.12 : 0.25);
        camera.updateMatrixWorld();

        // Project the contact pads to the page for the callout line.
        gapWorld(rig, probe).project(camera);
        const { width, height, left, top } = state.size as typeof state.size & { left: number; top: number };
        act.anchor.x = (left ?? 0) + ((probe.x + 1) / 2) * width;
        act.anchor.y = (top ?? 0) + ((1 - probe.y) / 2) * height;
        act.anchor.ok = probe.z < 1;
        state.gl.shadowMap.needsUpdate = true;
    });

    return (
        <>
            <color attach="background" args={[GRAPHITE]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={26} near={0.1} far={100} />
            <ColdStudio />
            <primitive object={rig.inst.scene} />
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Macro shot: the two pads up close; on scroll it becomes the whole screen and backs out
// ---------------------------------------------------------------------------------------

const MACRO = { az: -90, el: 8, dist: 0.3 };
const TEARDOWN = { target: new THREE.Vector3(0, 0.95, 0.35), az: -35, el: 10, dist: 12.5, tallDist: 18 };

export function MacroShot() {
    const rig = useRig();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const glintRef = useRef<THREE.DirectionalLight>(null);
    const gap = useMemo(() => new THREE.Vector3(), []);
    const look = useMemo(() => new THREE.Vector3(), []);

    useFrame((state) => {
        const camera = cameraRef.current;
        if (!camera) return;
        const e = act.hero;
        // After the window fills the screen: the gold leaf slides out sideways first, the
        // camera riding along with it, then everything parts into the vertical teardown.
        const out = ease(clamp01((e - EXPAND_END) / (1 - EXPAND_END)));
        const leafOut = ease(clamp01(out / 0.35));
        const rest = ease(clamp01((out - 0.25) / 0.6));
        pose(rig, act.travel, act.closure, (name) => (name === "Gold cross point" ? leafOut : rest));

        // Up close the housings and spring would block the view of the pads; they come
        // into the frame once the leaf (and the camera with it) is clear of the base.
        showOccluders(rig, leafOut > 0.7);

        gapWorld(rig, gap);
        const ts = ease(clamp01((out - 0.3) / 0.7));
        look.lerpVectors(gap, TEARDOWN.target, ts);
        // Distance grows geometrically: the pads stay readable while the frame widens.
        const far = act.portrait ? TEARDOWN.tallDist : TEARDOWN.dist;
        const dist = MACRO.dist * Math.pow(far / MACRO.dist, out);
        placeCamera(camera, look, lerp(MACRO.az, TEARDOWN.az, ts), lerp(MACRO.el, TEARDOWN.el, ts), dist);

        // Light slides across the bend while the macro fills the screen.
        const sweep = clamp01(e / EXPAND_END);
        glintRef.current?.position.setFromSphericalCoords(6, deg(70), deg(lerp(-150, -30, sweep)));
        state.gl.shadowMap.needsUpdate = true;
    });

    return (
        <>
            <color attach="background" args={[GRAPHITE]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={30} near={0.005} far={100} />
            <ColdStudio ambient={0.45} />
            <directionalLight ref={glintRef} intensity={2.5} color="#fff4e0" />
            <primitive object={rig.inst.scene} />
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Catalog shot: the teardown, turning toward whichever part is picked
// ---------------------------------------------------------------------------------------

const PICK_PARTS: Record<CatalogKey, PartName[]> = {
    stem: ["Stem"],
    housing: ["upper housing", "housing base"],
    spring: ["spring"],
    contacts: ["Gold cross point"],
};

export function CatalogShot() {
    const rig = useRig();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const invalidate = useThree((s) => s.invalidate);
    const state = useRef<{ look: THREE.Vector3; az: number; el: number; dist: number; dims: Map<THREE.Material, number> } | null>(null);

    useFrame((frame, rawDt) => {
        const camera = cameraRef.current;
        if (!camera) return;
        const dt = Math.min(rawDt, 0.05);
        pose(rig, 0, 0, () => 1);
        const { parts } = rig.inst;
        state.current ??= { look: TEARDOWN.target.clone(), az: -35, el: 10, dist: 12, dims: new Map() };
        const st = state.current;

        // Focus: lean toward the picked part's center; the spring also tips up a little so
        // its coils open from a row of arcs into a spiral.
        const picked = act.picked ? PICK_PARTS[act.picked] : null;
        const want = TEARDOWN.target.clone();
        let az = -35;
        let el = 10;
        let dist = act.portrait ? 15 : 12;
        if (picked) {
            const box = new THREE.Box3();
            picked.forEach((n) => box.expandByObject(parts[n].mesh));
            const c = box.getCenter(new THREE.Vector3());
            want.lerp(c, 0.7);
            dist *= 0.72;
            if (act.picked === "spring") el = 26;
            if (act.picked === "contacts") az = -20;
        }
        st.look.set(damp(st.look.x, want.x, 4, dt), damp(st.look.y, want.y, 4, dt), damp(st.look.z, want.z, 4, dt));
        st.az = damp(st.az, az, 4, dt);
        st.el = damp(st.el, el, 4, dt);
        st.dist = damp(st.dist, dist, 4, dt);
        placeCamera(camera, st.look, st.az, st.el, st.dist);

        // Everything but the picked part steps back into the dark.
        let moving = Math.abs(st.dist - dist) > 1e-3 || st.look.distanceToSquared(want) > 1e-6;
        for (const [name, part] of Object.entries(parts) as [PartName, SwitchInstance["parts"][PartName]][]) {
            const goal = picked && !picked.includes(name) ? 1 : 0;
            const cur = st.dims.get(part.material) ?? 0;
            const next = damp(cur, goal, 6, dt);
            if (Math.abs(next - cur) > 1e-4) moving = true;
            st.dims.set(part.material, next);
            part.material.color.copy(baseColor(part.material)).multiplyScalar(1 - 0.85 * next);
            part.material.envMapIntensity = baseEnv(part.material) * (1 - 0.9 * next);
        }
        frame.gl.shadowMap.needsUpdate = true;
        if (moving) invalidate();
    });

    return (
        <>
            <color attach="background" args={[GRAPHITE]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={28} near={0.1} far={100} />
            <ColdStudio />
            <primitive object={rig.inst.scene} />
        </>
    );
}

/** The undimmed color and reflection strength of a material, remembered on first use. */
const baseColors = new WeakMap<THREE.Material, THREE.Color>();
const baseEnvs = new WeakMap<THREE.Material, number>();
function baseColor(mat: THREE.MeshPhysicalMaterial) {
    let c = baseColors.get(mat);
    if (!c) baseColors.set(mat, (c = mat.color.clone()));
    return c;
}
function baseEnv(mat: THREE.MeshPhysicalMaterial) {
    let e = baseEnvs.get(mat);
    if (e === undefined) baseEnvs.set(mat, (e = mat.envMapIntensity));
    return e;
}

// ---------------------------------------------------------------------------------------
// Ad shot: assembled, standing on a matte graphite plane
// ---------------------------------------------------------------------------------------

export function AdShot() {
    const rig = useRig();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const target = useMemo(() => new THREE.Vector3(0, 0.1, 0), []);

    useFrame((state) => {
        const camera = cameraRef.current;
        if (!camera) return;
        pose(rig, 0, 0, () => 0);
        placeCamera(camera, target, -55, 6, act.portrait ? 12 : 8.4, act.portrait ? 0 : 0.27);
        state.gl.shadowMap.needsUpdate = true;
    });

    return (
        <>
            <color attach="background" args={[GRAPHITE]} />
            <fog attach="fog" args={[GRAPHITE, 9, 22]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={24} near={0.1} far={100} />
            <ColdStudio ambient={0.3} />
            <directionalLight
                position={[-4, 7, 3]}
                intensity={1.6}
                castShadow
                shadow-mapSize={[1024, 1024]}
                shadow-bias={-0.0005}
                shadow-normalBias={0.03}
                shadow-camera-left={-4}
                shadow-camera-right={4}
                shadow-camera-top={4}
                shadow-camera-bottom={-4}
            />
            <primitive object={rig.inst.scene} />
            {/* Matte graphite ground; fog melts its far edge into the backdrop. */}
            <mesh rotation-x={-Math.PI / 2} position={[0, rig.inst.floorY, 0]} receiveShadow>
                <planeGeometry args={[80, 80]} />
                <meshStandardMaterial color="#1d2024" roughness={0.92} metalness={0} />
            </mesh>
        </>
    );
}
