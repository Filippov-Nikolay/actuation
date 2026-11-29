"use client";

import { useEffect, useMemo, useRef, type Ref } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, Line, MeshReflectorMaterial, PerspectiveCamera, useEnvironment } from "@react-three/drei";
import * as THREE from "three";
import { ACTUATION, HDRI_URL, TRAVEL, UNITS_PER_MM, ease, type PartName } from "../switch/model";
import { showOnly, useSwitchInstance as useAnySwitch, type SwitchInstance } from "../switch/instance";
import { splitContactLeaves } from "../switch/contactLeaves";
import { AD_ASSEMBLED, EXPAND_END, act, emitAct, springPhase, travelFromScroll, type CatalogKey } from "./store";

const damp = THREE.MathUtils.damp;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const deg = THREE.MathUtils.degToRad;
const lerp = THREE.MathUtils.lerp;

/** Near-black backdrop of the dark scenes. */
export const INK = "#0b0b0c";
/** Warm off-white of the inverted catalog scene. */
export const PAPER = "#ecebe7";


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

/** Graphite-cover switch (violet stem and base, gold contacts) with its contact leaf rigged. */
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
const EXPLODE_VEC = Object.fromEntries(
    Object.entries(EXPLODE).map(([k, v]) => [k, new THREE.Vector3(...v)]),
) as Record<PartName, THREE.Vector3>;

function pose(rig: Rig, travel: number, closure: number, explode: (name: PartName) => number) {
    const { parts, springLength } = rig.inst;
    for (const [name, part] of Object.entries(parts) as [PartName, SwitchInstance["parts"][PartName]][]) {
        part.obj.position.copy(part.rest).addScaledVector(EXPLODE_VEC[name], explode(name));
    }
    parts.Stem.obj.position.y -= travel * TRAVEL;
    parts.spring.obj.scale.setY(1 - (travel * TRAVEL) / springLength);
    rig.leafPivot.quaternion.setFromAxisAngle(rig.leafAxis, rig.closeAngle * closure);
}

/**
 * Parts kept out of the close look at the contact pads: the housings and spring would
 * block it, and the stem's leg, modelled slightly overlapping the leaf, would show
 * cutting through the gold at this magnification.
 */
const OCCLUDERS: PartName[] = ["housing base", "upper housing", "spring", "Stem"];

/** Puts the occluders in the transparent pass once, so fading them never recompiles. */
function prepareOccluders(rig: Rig) {
    for (const name of OCCLUDERS) rig.inst.parts[name].material.transparent = true;
}

/** Fades the occluders in (0 hidden .. 1 solid) instead of switching them on in one frame. */
function fadeOccluders(rig: Rig, amount: number) {
    for (const name of OCCLUDERS) {
        const part = rig.inst.parts[name];
        part.mesh.visible = amount > 0.002;
        part.material.opacity = amount;
        // While see-through they must not hide each other or the leaf behind them.
        part.material.depthWrite = amount > 0.98;
    }
}

/** World-space point between the contact pads. */
const gapWorld = (rig: Rig, out = new THREE.Vector3()) =>
    rig.inst.parts["Gold cross point"].mesh.localToWorld(out.copy(rig.gapCenter));

const orbit = new THREE.Vector3();

function placeCamera(camera: THREE.PerspectiveCamera, target: THREE.Vector3, az: number, el: number, dist: number, shift = 0) {
    camera.position.copy(target).add(orbit.setFromSphericalCoords(dist, deg(90 - el), deg(az)));
    camera.lookAt(target);
    const offset = -shift * 2 * Math.tan(deg(camera.fov) / 2) * camera.aspect * camera.getFilmWidth();
    if (Math.abs(camera.filmOffset - offset) > 1e-6) {
        camera.filmOffset = offset;
        camera.updateProjectionMatrix();
    }
}

/**
 * Neutral studio: low ambient, a hard side key, and long strip softboxes whose
 * reflections draw the dark cover as thin white lines. One small warm light finds the
 * gold contact inside the housing; it is the only warm note on the page.
 */
function MonoStudio({
    ambient = 0.55,
    paper = false,
    lightsRef,
}: {
    ambient?: number;
    paper?: boolean;
    /** Group holding the studio's own lights, for shots that dim them. */
    lightsRef?: Ref<THREE.Group>;
}) {
    const map = useEnvironment({ files: HDRI_URL });
    return (
        <>
            <Environment map={map} environmentIntensity={paper ? 1.1 : ambient} environmentRotation={[0, -Math.PI / 2, 0]}>
                <Lightformer form="rect" intensity={8} position={[0.5, 2.2, -5]} scale={[10, 0.5, 1]} />
                <Lightformer form="rect" intensity={4} position={[-6, 1, 1]} rotation-y={Math.PI / 2} scale={[0.6, 7, 1]} />
                <Lightformer form="rect" intensity={2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[6, 6, 1]} />
            </Environment>
            <group ref={lightsRef}>
                <directionalLight position={[-6, 3, 3]} intensity={paper ? 1.6 : 2.6} />
                <directionalLight position={[2, 4, -6]} intensity={1.6} />
                <pointLight position={[0.6, 0, 1.6]} intensity={2.2} distance={3} decay={2} color="#ffbf72" />
            </group>
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Warmup: compile each view's programs before it scrolls into sight
// ---------------------------------------------------------------------------------------

/** Views queue here so their warmups run one after another, not in a single long task. */
let warmQueue: Promise<void> = Promise.resolve();

/**
 * drei's Preload only compiles the root scene; every View is a separate portal scene with
 * its own lights and fog, so its shaders would otherwise compile the first time it comes
 * on screen and stall the scroll. Mount inside a View, after the shot.
 *
 * compileAsync lets the driver link programs in parallel; one render into a tiny target
 * then also builds what compile cannot reach (shadow depth, reflector blur passes).
 */
export function Warmup({ onReady }: { onReady?: () => void }) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const camera = useThree((s) => s.camera);
    useEffect(() => {
        let cancelled = false;
        warmQueue = warmQueue.then(async () => {
            if (cancelled) return;
            const hidden: THREE.Object3D[] = [];
            scene.traverse((o) => {
                if (!o.visible) {
                    hidden.push(o);
                    o.visible = true;
                }
            });
            try {
                await gl.compileAsync(scene, camera);
                if (cancelled) return;
                const target = new THREE.WebGLRenderTarget(8, 8);
                const prev = gl.getRenderTarget();
                gl.setRenderTarget(target);
                scene.traverse((o) => {
                    const light = o as THREE.Light & { shadow?: THREE.LightShadow };
                    if (light.isLight && light.castShadow && light.shadow) light.shadow.needsUpdate = true;
                });
                gl.render(scene, camera);
                gl.setRenderTarget(prev);
                target.dispose();
            } finally {
                hidden.forEach((o) => (o.visible = false));
            }
            // Let a frame through between views.
            await new Promise((r) => requestAnimationFrame(r));
            if (!cancelled) onReady?.();
        });
        return () => {
            cancelled = true;
        };
    }, [gl, scene, camera, onReady]);
    return null;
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

    useFrame(() => {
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
        // Within the view, 0..1 from its top-left: the page maps it onto the view's live
        // rectangle. The size a View reports lags behind the scroll, so coming back up
        // the hero, pixel coordinates from it would point far off screen.
        act.anchor.x = (probe.x + 1) / 2;
        act.anchor.y = (1 - probe.y) / 2;
        act.anchor.ok = probe.z < 1 && Math.abs(probe.x) < 1 && Math.abs(probe.y) < 1;
    });

    return (
        <>
            <PerspectiveCamera ref={cameraRef} makeDefault fov={26} near={0.1} far={100} />
            <MonoStudio />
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

    useEffect(() => prepareOccluders(rig), [rig]);

    useFrame(() => {
        const camera = cameraRef.current;
        if (!camera) return;
        const e = act.hero;
        // After the window fills the screen: the gold leaf slides out sideways first, the
        // camera riding along with it, then everything parts into the vertical teardown.
        const out = ease(clamp01((e - EXPAND_END) / (1 - EXPAND_END)));
        const leafOut = ease(clamp01(out / 0.35));
        const rest = ease(clamp01((out - 0.25) / 0.6));
        pose(rig, act.travel, act.closure, (name) => (name === "Gold cross point" ? leafOut : rest));

        // Up close only the contact group is shown; the rest fades in as the leaf (and
        // the camera with it) clears the base.
        fadeOccluders(rig, ease(clamp01((leafOut - 0.45) / 0.5)));

        gapWorld(rig, gap);
        const ts = ease(clamp01((out - 0.3) / 0.7));
        look.lerpVectors(gap, TEARDOWN.target, ts);
        // Distance grows geometrically: the pads stay readable while the frame widens. The
        // pull starts briskly: lingering a fraction of a millimetre from the flat leaf
        // faces fills the screen with bare polygons and specular shimmer.
        const far = act.portrait ? TEARDOWN.tallDist : TEARDOWN.dist;
        const pull = 1 - Math.pow(1 - out, 1.7);
        const dist = MACRO.dist * Math.pow(far / MACRO.dist, pull);
        placeCamera(camera, look, lerp(MACRO.az, TEARDOWN.az, ts), lerp(MACRO.el, TEARDOWN.el, ts), dist);

        // Light slides across the bend while the macro fills the screen.
        const sweep = clamp01(e / EXPAND_END);
        glintRef.current?.position.setFromSphericalCoords(6, deg(70), deg(lerp(-150, -30, sweep)));
    });

    return (
        <>
            {/* Opaque, unlike the other shots: the small window sits over the main shot.
                It only ever sits on ink, so trailing the scroll by a frame cannot show. */}
            <color attach="background" args={[INK]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={30} near={0.005} far={100} />
            <MonoStudio ambient={0.5} />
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

    useFrame((_, rawDt) => {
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
        const want = WANT.copy(TEARDOWN.target);
        let az = -35;
        let el = 10;
        let dist = act.portrait ? 15 : 12;
        if (picked) {
            BOX.makeEmpty();
            picked.forEach((n) => BOX.expandByObject(parts[n].mesh));
            want.lerp(BOX.getCenter(CENTER), 0.7);
            dist *= 0.72;
            if (act.picked === "spring") el = 26;
            if (act.picked === "contacts") az = -20;
        }
        st.look.set(damp(st.look.x, want.x, 4, dt), damp(st.look.y, want.y, 4, dt), damp(st.look.z, want.z, 4, dt));
        st.az = damp(st.az, az, 4, dt);
        st.el = damp(st.el, el, 4, dt);
        st.dist = damp(st.dist, dist, 4, dt);
        placeCamera(camera, st.look, st.az, st.el, st.dist);
        camera.updateMatrixWorld();
        projectMarkers(rig, camera);

        // Everything but the picked part steps back toward the paper.
        let moving = Math.abs(st.dist - dist) > 1e-3 || st.look.distanceToSquared(want) > 1e-6;
        for (const [name, part] of Object.entries(parts) as [PartName, SwitchInstance["parts"][PartName]][]) {
            const goal = picked && !picked.includes(name) ? 1 : 0;
            const cur = st.dims.get(part.material) ?? 0;
            const next = damp(cur, goal, 6, dt);
            if (Math.abs(next - cur) > 1e-4) moving = true;
            st.dims.set(part.material, next);
            // On paper, unpicked parts fade toward the backdrop rather than into black.
            part.material.color.copy(baseColor(part.material)).lerp(PAPER_COLOR, 0.82 * next);
            part.material.envMapIntensity = baseEnv(part.material) * (1 - 0.9 * next);
        }
        if (moving) invalidate();
    });

    return (
        <>
            <PerspectiveCamera ref={cameraRef} makeDefault fov={28} near={0.1} far={100} />
            <MonoStudio paper />
            <primitive object={rig.inst.scene} />
        </>
    );
}

const PAPER_COLOR = new THREE.Color(PAPER);
const WANT = new THREE.Vector3();
const BOX = new THREE.Box3();
const CENTER = new THREE.Vector3();

/**
 * Writes each catalog part's position within the view (0..1) for the HTML callouts.
 * The page maps it onto the view element's live rectangle; the size a View reports is
 * not in viewport coordinates, so it cannot be used for that directly.
 */
function projectMarkers(rig: Rig, camera: THREE.Camera) {
    const box = BOX;
    const p = CENTER;
    for (const [key, names] of Object.entries(PICK_PARTS) as [CatalogKey, PartName[]][]) {
        box.makeEmpty();
        // The base alone anchors the housing callout; the cover floats far above it.
        const anchor = key === "housing" ? (["housing base"] as PartName[]) : names;
        anchor.forEach((n) => box.expandByObject(rig.inst.parts[n].mesh));
        box.getCenter(p).project(camera);
        const m = act.markers[key];
        m.x = (p.x + 1) / 2;
        m.y = (1 - p.y) / 2;
        m.ok = p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
    }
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

/** How far above its seat each part waits before the final plate assembles it. */
const DROP: Record<PartName, number> = {
    "housing base": 0,
    "Gold cross point": 4.2,
    spring: 4.6,
    "upper housing": 5,
    Stem: 5.4,
};
/** Assembly order, as windows of the assembly progress: base to stem, like on the line. */
const ASSEMBLY: Record<PartName, [number, number]> = {
    "housing base": [0, 0.3],
    "Gold cross point": [0.12, 0.45],
    spring: [0.28, 0.6],
    "upper housing": [0.45, 0.8],
    Stem: [0.62, 1],
};

/**
 * The press pose, with each part still waiting above the frame until `a` brings it down.
 * A part is hidden until its turn: before the plate pins, the screen stays empty.
 */
function poseAssembly(rig: Rig, a: number, baseFade: number) {
    pose(rig, act.travel, act.closure, () => 0);
    for (const [name, part] of Object.entries(rig.inst.parts) as [PartName, SwitchInstance["parts"][PartName]][]) {
        const [from, to] = ASSEMBLY[name];
        const k = ease(clamp01((a - from) / (to - from)));
        part.obj.position.y += DROP[name] * (1 - k);
        // The base rises out of the dark with the light instead of appearing as a black
        // cut-out; the others fall in from above the frame, already lit.
        const fade = name === "housing base" ? baseFade : 1;
        part.material.opacity = fade;
        part.mesh.visible = a > from && fade > 0.002;
        // High up, a falling part would throw a long, odd shadow across the floor; it
        // casts one only as it lands.
        part.mesh.castShadow = k > 0.85;
    }
}

/**
 * Puts the final plate's parts in the transparent pass once, so the base can fade in
 * without a shader recompile. Depth writes stay on; at opacity 1 they look opaque.
 */
function prepareAssembly(rig: Rig) {
    for (const part of Object.values(rig.inst.parts)) part.material.transparent = true;
}

/** Scales the studio lights and the environment with the plate's light-up. */
function dimStudio(lights: THREE.Group | null, scene: THREE.Scene, amount: number) {
    scene.environmentIntensity = 0.2 * amount;
    lights?.traverse((o) => {
        const light = o as THREE.Light;
        if (!light.isLight) return;
        light.userData.base ??= light.intensity;
        light.intensity = (light.userData.base as number) * amount;
    });
}

/** Radial alpha for the floor: solid under the switch, gone well before the plane's edge. */
function floorFade() {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, "#fff");
    grad.addColorStop(0.35, "#bbb");
    grad.addColorStop(1, "#000");
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
}

export function AdShot() {
    const rig = useRig();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const spotRef = useRef<THREE.SpotLight>(null);
    const lightsRef = useRef<THREE.Group>(null);
    const floorRef = useRef<THREE.Mesh>(null);
    const target = useMemo(() => new THREE.Vector3(0, 0.15, 0), []);
    const shadowPose = useRef(-1);
    const fade = useMemo(() => floorFade(), []);

    useEffect(() => () => fade.dispose(), [fade]);
    useEffect(() => prepareAssembly(rig), [rig]);

    useFrame((frame) => {
        const camera = cameraRef.current;
        if (!camera) return;
        // Entrance: the spotlight comes up on the bare base, then the other parts drop
        // into place one after another. After that the press works here too.
        const a = clamp01(act.ad / AD_ASSEMBLED);
        const light = ease(clamp01(act.ad / (AD_ASSEMBLED * 0.35)));
        poseAssembly(rig, a, ease(clamp01((light - 0.08) / 0.6)));
        if (spotRef.current) spotRef.current.intensity = 480 * light;
        dimStudio(lightsRef.current, frame.scene, light);
        // The floor is darker than the page: it too waits for the light, or it would
        // show as a dark patch while the plate scrolls in.
        const floor = floorRef.current;
        if (floor) {
            (floor.material as THREE.Material).opacity = light;
            floor.visible = light > 0.002;
        }
        // Turntable: scrolling walks the camera a third of the way around the switch,
        // easing in a little closer and lower as it goes. It starts while the last parts
        // land, and the camera looks down a little more during the assembly.
        const t = ease(clamp01((act.ad - AD_ASSEMBLED * 0.6) / (1 - AD_ASSEMBLED * 0.6)));
        const az = lerp(-78, -18, t);
        const el = lerp(lerp(17, 9, ease(a)), 4, t);
        const dist = (act.portrait ? 18 : 8.6) * lerp(1, 0.9, t);
        // Portrait: aim above the switch so it sits under the stacked text.
        target.set(0, act.portrait ? 1.25 : 0.15, 0);
        placeCamera(camera, target, az, el, dist, act.portrait ? 0 : 0.24);
        if (spotRef.current) spotRef.current.target.position.set(0, rig.inst.floorY, 0);
        // The turntable moves the camera, not the light: the shadow only changes with the
        // assembly and the press.
        const key = a * 10 + act.travel + act.closure * 1e-3;
        if (spotRef.current && key !== shadowPose.current) {
            shadowPose.current = key;
            spotRef.current.shadow.needsUpdate = true;
        }
    });

    return (
        <>
            <PerspectiveCamera ref={cameraRef} makeDefault fov={24} near={0.1} far={100} />
            <MonoStudio ambient={0.2} lightsRef={lightsRef} />
            {/* A cone from above: a pool of light on the floor, darkness all around. */}
            <spotLight
                ref={spotRef}
                position={[0.6, 9, 1.2]}
                angle={0.32}
                penumbra={0.9}
                intensity={480}
                decay={2}
                castShadow
                shadow-autoUpdate={false}
                shadow-mapSize={[1024, 1024]}
                shadow-bias={-0.0004}
                shadow-normalBias={0.03}
            />
            <primitive object={rig.inst.scene} />
            {/* Dark glossy plinth: a soft, blurred reflection grounds the switch. It fades
                out radially into the HTML backdrop, so no edge or horizon is ever drawn. */}
            <mesh ref={floorRef} rotation-x={-Math.PI / 2} position={[0, rig.inst.floorY, 0]} receiveShadow>
                <planeGeometry args={[14, 14]} />
                <MeshReflectorMaterial
                    transparent
                    alphaMap={fade}
                    depthWrite={false}
                    color="#070708"
                    roughness={0.9}
                    metalness={0.4}
                    mirror={0.35}
                    blur={[300, 90]}
                    mixBlur={1}
                    mixStrength={1.6}
                    resolution={512}
                    depthScale={1}
                    minDepthThreshold={0.6}
                    maxDepthThreshold={1.2}
                />
            </mesh>
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Press: one press frozen by the scroll, the housings in x-ray
// ---------------------------------------------------------------------------------------

/** Parts that turn see-through in the press scene, with their opacity at full x-ray. */
const XRAY: Partial<Record<PartName, number>> = { "upper housing": 0.16, "housing base": 0.3 };

/** Puts the see-through parts in the transparent pass once. */
function prepareXray(rig: Rig) {
    // Toggling `transparent` later would recompile the shader mid-scroll; at opacity 1
    // a transparent material still reads as opaque.
    for (const name of Object.keys(XRAY) as PartName[]) rig.inst.parts[name].material.transparent = true;
}

/** Stem travel, leaf closure, x-ray and the gold glow for scroll progress `q`. */
function posePress(rig: Rig, q: number) {
    const travel = travelFromScroll(q);
    // The leaf meets the fixed one exactly at the actuation point (it starts to swing a
    // hair before), so the held beat at actuation shows the contact closed.
    const closure = clamp01((travel - ACTUATION) / 0.04 + 1);
    pose(rig, travel, closure, () => 0);
    // A long, gentle fade: the inside should surface gradually, before the stem moves.
    const xray = ease(clamp01((q - 0.02) / 0.2));
    for (const [name, min] of Object.entries(XRAY) as [PartName, number][]) {
        const mat = rig.inst.parts[name].material;
        mat.opacity = lerp(1, min, xray);
        // Depth writes stay on: only the outer shell shows, and the parts inside (drawn
        // first, in the opaque pass) surface through it. Without them the shell's inner
        // walls would draw over its outer ones and blotch the cover the moment it fades.
        mat.depthWrite = true;
    }
    // The gold answers the actuation with a short glow.
    rig.inst.parts["Gold cross point"].material.emissiveIntensity = 0.35 * closure;
}

/**
 * The two PCB pins of the contact group, in world space: the bottom of each pin, at the
 * pin's own x/z. Both pins may belong to the same leaf, so they are found as the two
 * clusters of the lowest vertices across both leaves, split along `across`.
 */
function contactPins(meshes: THREE.Mesh[], across: THREE.Vector3) {
    const pts: THREE.Vector3[] = [];
    for (const mesh of meshes) {
        const pos = mesh.geometry.getAttribute("position");
        for (let i = 0; i < pos.count; i++) pts.push(mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(pos, i)));
    }
    const minY = Math.min(...pts.map((p) => p.y));
    // The pins are the only geometry this close to the bottom.
    const low = pts.filter((p) => p.y < minY + 0.12).sort((a, b) => a.dot(across) - b.dot(across));
    let cut = 1;
    for (let i = 1; i < low.length; i++) if (low[i].dot(across) - low[i - 1].dot(across) > low[cut].dot(across) - low[cut - 1].dot(across)) cut = i;
    return [low.slice(0, cut), low.slice(cut)].map((cluster) => {
        const c = cluster.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(cluster.length);
        return c.setY(Math.min(...cluster.map((p) => p.y)));
    });
}

/** Camera azimuth of the press scene around its middle, for laying traces across the screen. */
const PRESS_AZ = 33;

/**
 * Two PCB traces leaving the contact pins, drawn on the board plane under the switch: a
 * short run toward the viewer, a 45 degree chamfer, then a straight run out to the side,
 * one to the left of the screen and one to the right.
 */
function contactTraces(rig: Rig): [THREE.Vector3[], THREE.Vector3[]] {
    rig.inst.scene.updateMatrixWorld(true);
    const leaves = [rig.inst.parts["Gold cross point"].mesh, rig.leafPivot.children[0] as THREE.Mesh];
    const az = deg(PRESS_AZ);
    // Board directions as seen from the camera: toward it, and to its right.
    const toward = new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
    const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const pins = contactPins(leaves, right);
    // The board sits a little above the pin tips, so the pins pierce it as on a real PCB.
    const y = Math.max(...pins.map((p) => p.y)) + 0.14;
    return pins.map((pin, i) => {
        const side = right.clone().multiplyScalar(i === 0 ? -1 : 1);
        const a = new THREE.Vector3(pin.x, y, pin.z);
        const b = a.clone().addScaledVector(toward, 0.3);
        const c = b.clone().addScaledVector(toward, 0.3).addScaledVector(side, 0.3);
        // The right run stops short of the travel scale at the screen's right edge.
        const d = c.clone().addScaledVector(side, i === 0 ? 1.25 : 0.6);
        // Current comes in along the left trace and leaves along the right one.
        return i === 0 ? [d, c, b, a] : [a, b, c, d];
    }) as [THREE.Vector3[], THREE.Vector3[]];
}

/** Point at distance `s` along a polyline. */
function along(points: THREE.Vector3[], s: number, out: THREE.Vector3) {
    for (let i = 1; i < points.length; i++) {
        const len = points[i].distanceTo(points[i - 1]);
        if (s <= len || i === points.length - 1) return out.lerpVectors(points[i - 1], points[i], Math.min(1, s / len));
        s -= len;
    }
    return out.copy(points[points.length - 1]);
}

const polylineLength = (points: THREE.Vector3[]) => points.reduce((sum, p, i) => (i ? sum + p.distanceTo(points[i - 1]) : 0), 0);

/** Soft round glow for the current pulses, drawn once into a small canvas. */
function glowTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,240,200,1)");
    grad.addColorStop(0.25, "rgba(255,210,120,0.55)");
    grad.addColorStop(1, "rgba(255,190,90,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}

/** Pulses per trace, evenly spaced along it. */
const PULSES = 3;

type Trace = { points: THREE.Vector3[]; length: number };

/** Moves the pulses along the traces and fades them, and the traces, with the contact. */
function flowCurrent(traces: Trace[], pulses: (THREE.Object3D | null)[], lines: (DashLine | null)[], glow: number, xray: number, time: number) {
    traces.forEach((trace, i) => {
        const line = lines[i];
        if (line) line.material.opacity = Math.min(1, 0.45 * xray + 0.5 * glow);
        for (let k = 0; k < PULSES; k++) {
            const pulse = pulses[i * PULSES + k];
            if (!pulse) continue;
            const phase = (time * 0.55 + k / PULSES) % 1;
            along(trace.points, phase * trace.length, pulse.position);
            // Each pulse swells in at the start of the trace and fades at its end.
            const life = Math.sin(phase * Math.PI);
            pulse.scale.setScalar(0.6 + 0.4 * life);
            pulse.visible = glow > 0.01;
            pulse.traverse((o) => {
                const m = (o as THREE.Mesh).material as THREE.Material | undefined;
                if (m) m.opacity = glow * life;
            });
        }
    });
}

type DashLine = THREE.Object3D & { material: THREE.Material & { opacity: number } };

export function PressShot() {
    const rig = useRig();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const target = useMemo(() => new THREE.Vector3(), []);
    const traces = useMemo<Trace[]>(() => contactTraces(rig).map((points) => ({ points, length: polylineLength(points) })), [rig]);
    const glowMap = useMemo(() => glowTexture(), []);
    const pulseRefs = useRef<(THREE.Object3D | null)[]>([]);
    const traceRefs = useRef<(DashLine | null)[]>([]);
    const glowRef = useRef(0);

    useEffect(() => () => glowMap.dispose(), [glowMap]);
    const invalidate = useThree((s) => s.invalidate);

    useEffect(() => prepareXray(rig), [rig]);

    useFrame((frame, rawDt) => {
        const camera = cameraRef.current;
        if (!camera) return;
        const dt = Math.min(rawDt, 0.05);
        const q = act.scenes.press;
        posePress(rig, q);

        // The board traces surface with the x-ray; the current runs while the contact is
        // closed, easing in and out rather than switching.
        const xray = ease(clamp01((q - 0.02) / 0.2));
        const closed = travelFromScroll(q) >= ACTUATION;
        glowRef.current = damp(glowRef.current, closed ? 1 : 0, 6, dt);
        flowCurrent(traces, pulseRefs.current, traceRefs.current, glowRef.current, xray, frame.clock.elapsedTime);
        if (act.pressVisible && glowRef.current > 0.002) invalidate();

        // Close, from the contact side, just above the base rim: stem legs, spring and
        // gold leaf are all in view at once. A slow push-in over the scene.
        target.set(0, act.portrait ? 1.2 : -0.2, 0.1);
        placeCamera(camera, target, 28 + 10 * q, 7, (act.portrait ? 15 : 8.4) - q * 0.6, act.portrait ? 0 : 0.12);
    });

    return (
        <>
            <PerspectiveCamera ref={cameraRef} makeDefault fov={28} near={0.1} far={100} />
            <MonoStudio ambient={0.6} />
            <primitive object={rig.inst.scene} />
            {traces.map((trace, i) => (
                <group key={i}>
                    {/* The copper trace: a hairline that warms up while current flows. */}
                    <Line
                        ref={(el) => {
                            traceRefs.current[i] = el as unknown as DashLine | null;
                        }}
                        points={trace.points}
                        color="#b89a5e"
                        lineWidth={1.3}
                        transparent
                        opacity={0}
                        depthTest={false}
                        toneMapped={false}
                        renderOrder={2}
                    />
                    {/* The current: glowing beads running along it, seen through the base. */}
                    {Array.from({ length: PULSES }, (_, k) => (
                        <group
                            key={k}
                            visible={false}
                            ref={(el) => {
                                pulseRefs.current[i * PULSES + k] = el;
                            }}
                        >
                            <sprite scale={0.42} renderOrder={3}>
                                <spriteMaterial map={glowMap} transparent depthTest={false} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
                            </sprite>
                            <mesh renderOrder={4}>
                                <sphereGeometry args={[0.028, 12, 12]} />
                                <meshBasicMaterial color="#fff3d6" transparent depthTest={false} toneMapped={false} />
                            </mesh>
                        </group>
                    ))}
                </group>
            ))}
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Spring: macro arcs that resolve into a spiral, then the stem compresses it
// ---------------------------------------------------------------------------------------

/** The stem drops in from above, then presses the spring through its full travel. */
function poseSpring(inst: SwitchInstance, q: number) {
    const { enter, press } = springPhase(q);
    const { Stem, spring } = inst.parts;
    Stem.obj.position.copy(Stem.rest);
    Stem.obj.position.y += 2.8 * (1 - enter) - press * TRAVEL;
    spring.obj.scale.setY(1 - (press * TRAVEL) / inst.springLength);
}

/** Hands the assembled spring height to the page, for its spec line. */
function publishSpringHeight(inst: SwitchInstance) {
    act.springMm = inst.springLength / UNITS_PER_MM;
    emitAct();
}

export function SpringShot() {
    const inst = useAnySwitch({ graphiteCover: true });
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const look = useMemo(() => new THREE.Vector3(), []);

    useEffect(() => showOnly(inst, ["spring", "Stem"]), [inst]);
    useEffect(() => publishSpringHeight(inst), [inst]);

    useFrame(() => {
        const camera = cameraRef.current;
        if (!camera) return;
        const q = act.scenes.spring;
        const { pull } = springPhase(q);
        poseSpring(inst, q);

        // Portrait: as the camera pulls out, aim below the parts so they settle in the upper
        // part of the screen, above the chart and the caption.
        look.set(0, lerp(-0.25, 0.15, pull) - (act.portrait ? 1.15 * pull : 0), 0);
        // As the camera pulls out, the frame slides right to leave room for the caption.
        placeCamera(camera, look, 18, lerp(3, 8, pull), lerp(0.62, act.portrait ? 8.4 : 5, pull), act.portrait ? 0 : 0.2 * pull);
    });

    return (
        <>
            <PerspectiveCamera ref={cameraRef} makeDefault fov={30} near={0.05} far={100} />
            <MonoStudio ambient={0.5} />
            {/* A long hard strip from the side: one bright line runs along every coil. */}
            <directionalLight position={[-4, 2, 1]} intensity={3} color="#f3f4f8" />
            <directionalLight position={[3, 1, -3]} intensity={1.2} color="#d9dbe2" />
            <primitive object={inst.scene} />
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Housing: straight down on paper; cover and base part along one axis
// ---------------------------------------------------------------------------------------

/** Cover and base part along one axis; narrow screens part them less. */
function poseHousing(inst: SwitchInstance, s: number) {
    const { "upper housing": cover, "housing base": base } = inst.parts;
    const spread = act.portrait ? 1.15 : 1.75;
    cover.obj.position.copy(cover.rest);
    cover.obj.position.x += spread * s;
    cover.obj.position.y += 0.35 * s;
    base.obj.position.copy(base.rest);
    base.obj.position.x -= spread * s;
}

/** Measures the housing from the model: base footprint and the whole switch's height. */
function publishHousingSize(inst: SwitchInstance) {
    inst.scene.updateMatrixWorld(true);
    const base = new THREE.Box3().setFromObject(inst.parts["housing base"].mesh);
    const all = new THREE.Box3().setFromObject(inst.scene);
    const size = base.getSize(new THREE.Vector3());
    act.housingMm = {
        w: size.x / UNITS_PER_MM,
        d: size.z / UNITS_PER_MM,
        h: (all.max.y - all.min.y) / UNITS_PER_MM,
    };
    emitAct();
}

/** Projects the cover and base centres into the view (0..1) for their HTML tags. */
function projectHousingTags(inst: SwitchInstance, camera: THREE.Camera) {
    const pairs: ["cover" | "base", PartName][] = [
        ["cover", "upper housing"],
        ["base", "housing base"],
    ];
    for (const [key, name] of pairs) {
        BOX.setFromObject(inst.parts[name].mesh).getCenter(CENTER).project(camera);
        const tag = act.housingTags[key];
        tag.x = (CENTER.x + 1) / 2;
        tag.y = (1 - CENTER.y) / 2;
        tag.ok = CENTER.z < 1;
    }
}

export function HousingShot() {
    const inst = useAnySwitch({ graphiteCover: true });
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const keyRef = useRef<THREE.DirectionalLight>(null);
    const origin = useMemo(() => new THREE.Vector3(), []);
    const shadowPose = useRef(-1);

    useEffect(() => publishHousingSize(inst), [inst]);

    useFrame(() => {
        const camera = cameraRef.current;
        if (!camera) return;
        const s = ease(clamp01(act.scenes.housing / 0.85));
        poseHousing(inst, s);
        // Narrow screens step back so both halves stay in frame, and aim a little past
        // the parts so they sit in the middle of the space under the text.
        origin.set(0, 0, act.portrait ? -1.3 : 0);
        placeCamera(camera, origin, 0, 89.9, act.portrait ? 20 : 9.5);
        camera.updateMatrixWorld();
        projectHousingTags(inst, camera);
        if (keyRef.current && s !== shadowPose.current) {
            shadowPose.current = s;
            keyRef.current.shadow.needsUpdate = true;
        }
    });

    return (
        <>
            <PerspectiveCamera ref={cameraRef} makeDefault fov={30} near={0.1} far={100} />
            <MonoStudio paper />
            <directionalLight
                ref={keyRef}
                position={[-3, 10, 4]}
                intensity={1.4}
                castShadow
                shadow-autoUpdate={false}
                shadow-mapSize={[1024, 1024]}
                shadow-bias={-0.0005}
                shadow-normalBias={0.03}
                shadow-camera-left={-4}
                shadow-camera-right={4}
                shadow-camera-top={4}
                shadow-camera-bottom={-4}
            />
            <primitive object={inst.scene} />
            <mesh rotation-x={-Math.PI / 2} position={[0, inst.floorY, 0]} receiveShadow>
                <planeGeometry args={[60, 60]} />
                <shadowMaterial transparent opacity={0.22} color="#1a1a1c" />
            </mesh>
        </>
    );
}
