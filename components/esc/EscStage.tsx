"use client";

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, Preload, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import {
    HDRI_URL,
    MODEL_URL,
    TRAVEL,
    ease,
    partName,
    restPosition,
    springPivot,
    upgradeSwitchScene,
    type PartName,
} from "../switch/model";
import { createDesktopTexture } from "./desktopTexture";
import { KEYCAP_HEIGHT, KEYCAP_TOP, createKeycapGeometry, createLegendTexture } from "./keycap";
import { esc, escFrame, setPhase } from "./escState";
import { playSnap } from "../switch/sound";

const damp = THREE.MathUtils.damp;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const BACKDROP = "#0c0c0f";

// ---------------------------------------------------------------------------------------
// Geometry landmarks (model units, measured from orthographic views of the GLB)
// ---------------------------------------------------------------------------------------

// Exploded layout: the stem hangs high above, the graphite cover floats over the spring,
// the contact leaf is pulled out to the +z side (screen right in the overview).
const EXPLODE: Record<PartName, [number, number, number]> = {
    "housing base": [0, 0, 0],
    "Gold cross point": [0, 0.15, 1.3],
    spring: [0, 0.8, 0],
    "upper housing": [0, 1.35, 0],
    Stem: [0, 2.15, 0],
};

// The latch loop on the -x side of the top housing is a rectangular frame whose inner
// opening (0.71 x 0.30, about 2.4:1) passes for a widescreen monitor. Housing space.
const LATCH = { x: -0.72, y: -0.17, z: 0, innerW: 0.71, innerH: 0.3 };
/** Center of the latch opening with the switch assembled. */
const latchRest = () => new THREE.Vector3(LATCH.x, LATCH.y, LATCH.z);
/** Center of the latch opening in the exploded layout, where the quest starts. */
const latchCenter = () => latchRest().add(new THREE.Vector3(...EXPLODE["upper housing"]));

/** Assembly order: [start, end] of each part's travel within the hold progress. */
const ASSEMBLY_WINDOWS: Record<PartName, [number, number]> = {
    "Gold cross point": [0, 0.4],
    spring: [0.12, 0.55],
    "upper housing": [0.3, 0.82],
    Stem: [0.45, 0.95],
    "housing base": [0, 1],
};
/** Before the latches snap, parts stop just short of seating. */
const PRE_SNAP = 0.965;
/** Hold progress where the parts start to resist. */
const RESIST_FROM = 0.86;

const KEYCAP_REST_Y = 0.62; // keycap bottom when seated on the stem
const KEYCAP_DROP = 1.8;

// ---------------------------------------------------------------------------------------
// Camera poses
// ---------------------------------------------------------------------------------------

const FOV = 30;
const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

/** Camera in front of the latch opening, sized so the opening fills ~80% of the view. */
function windowPose(aspect: number) {
    const target = latchCenter();
    const dist = Math.max(LATCH.innerW / 0.8 / 2 / (tanHalf * aspect), LATCH.innerH / 0.62 / 2 / tanHalf);
    return { position: target.clone().add(new THREE.Vector3(-dist, 0, 0)), target };
}

const orbitPosition = (target: THREE.Vector3, az: number, el: number, dist: number) =>
    target
        .clone()
        .add(
            new THREE.Vector3().setFromSphericalCoords(
                dist,
                Math.PI / 2 - THREE.MathUtils.degToRad(el),
                THREE.MathUtils.degToRad(az),
            ),
        );

const OVERVIEW = { target: new THREE.Vector3(0, 0.95, 0.35), az: -58, el: 12, dist: 11.5, tallDist: 17 };
// Seen from the latch side, high enough to read the legend on top of the keycap.
const FINAL = { target: new THREE.Vector3(0, 0.75, 0), az: -90, el: 26, dist: 10.5, tallDist: 16 };
const REVEAL_MS = 4600;

/** Reveal path: a sideways slide out of the opening first, then out to the overview. */
function revealCurves(aspect: number, portrait: boolean) {
    const start = windowPose(aspect);
    const c = start.target;
    const end = orbitPosition(OVERVIEW.target, OVERVIEW.az, OVERVIEW.el, portrait ? OVERVIEW.tallDist : OVERVIEW.dist);
    const position = new THREE.CatmullRomCurve3([
        start.position,
        new THREE.Vector3(start.position.x - 0.15, c.y + 0.04, c.z + 0.6),
        new THREE.Vector3(-3.2, 1.6, 2.4),
        end,
    ]);
    const look = new THREE.CatmullRomCurve3([
        c,
        new THREE.Vector3(c.x + 0.1, c.y, c.z + 0.05),
        new THREE.Vector3(0, 1.1, 0.2),
        OVERVIEW.target.clone(),
    ]);
    return { position, look };
}

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// ---------------------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------------------

type Part = { name: PartName; obj: THREE.Object3D; rest: THREE.Vector3; offset: THREE.Vector3; material: THREE.MeshPhysicalMaterial };
type Rig = {
    parts: Part[];
    housing: Part;
    spring: { pivot: THREE.Group; length: number };
    anim: { closure: Record<PartName, number>; press: number; freezeUntil: number };
};

function buildRig(scene: THREE.Object3D): Rig {
    scene.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const parts: Part[] = [];
    let spring: Rig["spring"] | null = null;
    for (const mesh of meshes) {
        const name = partName(mesh);
        let obj: THREE.Object3D = mesh;
        if (name === "spring") {
            spring = springPivot(mesh);
            obj = spring.pivot;
        }
        const material = mesh.material as THREE.MeshPhysicalMaterial;
        if (name === "upper housing") {
            // This variant's cover is dark graphite plastic: it has to pass for a monitor bezel.
            material.transmission = 0;
            material.color.set("#1f1e24");
            material.roughness = 0.5;
            material.specularIntensity = 0.55;
        }
        parts.push({
            name,
            obj,
            rest: restPosition(obj),
            offset: new THREE.Vector3(...(EXPLODE[name] ?? [0, 0, 0])),
            material,
        });
    }
    const closure = Object.fromEntries(parts.map((p) => [p.name, 0])) as Record<PartName, number>;
    return {
        parts,
        housing: parts.find((p) => p.name === "upper housing")!,
        spring: spring!,
        anim: { closure, press: 0, freezeUntil: 0 },
    };
}

function Switch({ fonts }: { fonts: { sans: string; mono: string } }) {
    const gltf = useGLTF(MODEL_URL);
    const scene = useMemo(() => {
        const clone = gltf.scene.clone(true);
        upgradeSwitchScene(clone);
        return clone;
    }, [gltf.scene]);
    const floorY = useMemo(() => new THREE.Box3().setFromObject(scene).min.y, [scene]);
    const keycapGeometry = useMemo(() => createKeycapGeometry(), []);
    const legend = useMemo(() => createLegendTexture(fonts.sans), [fonts.sans]);
    const desktop = useMemo(
        () => createDesktopTexture((LATCH.innerW + 0.07) / (LATCH.innerH + 0.06), fonts.sans, fonts.mono),
        [fonts.sans, fonts.mono],
    );
    const invalidate = useThree((s) => s.invalidate);
    const get = useThree((s) => s.get);

    const rigRef = useRef<Rig | null>(null);
    const keycapRef = useRef<THREE.Group>(null);
    const screenRef = useRef<THREE.Mesh>(null);

    useLayoutEffect(() => {
        rigRef.current = buildRig(scene);
        const { shadowMap } = get().gl;
        shadowMap.autoUpdate = false; // re-rendered only while parts move
        shadowMap.needsUpdate = true;
        invalidate();
    }, [scene, get, invalidate]);

    useEffect(() => () => [keycapGeometry, legend, desktop].forEach((r) => r.dispose()), [keycapGeometry, legend, desktop]);

    useFrame((state, rawDt) => {
        const rig = rigRef.current;
        if (!rig) return;
        const dt = Math.min(rawDt, 0.05);
        const now = performance.now();
        const { anim } = rig;
        let busy = false;

        // ---- Hold-to-assemble -------------------------------------------------------
        if (esc.phase === "assemble" && !esc.snapped) {
            if (esc.holding) {
                // The last stretch resists: progress slows to a crawl near full assembly.
                const rate = esc.assembly < RESIST_FROM ? 0.34 : 0.07;
                esc.assembly = Math.min(1, esc.assembly + rate * dt);
                if (esc.assembly >= 1) {
                    // Everything holds still for a beat, then the latches snap.
                    if (!anim.freezeUntil) anim.freezeUntil = now + 260;
                    if (now >= anim.freezeUntil) {
                        esc.snapped = true;
                        esc.snapAt = now;
                        playSnap();
                    }
                }
            } else {
                anim.freezeUntil = 0;
                esc.assembly = Math.max(0, esc.assembly - 0.45 * dt); // let go: ease back apart
            }
            busy = esc.holding || esc.assembly > 0;
        }
        if (esc.phase === "window" || esc.phase === "reveal") esc.assembly = 0;

        // After the snap: drop the keycap, then move on to the final scene.
        if (esc.snapped && esc.phase === "assemble" && now - esc.snapAt > 450) setPhase("keycap");
        if (esc.phase === "keycap" && now - esc.phaseStart > 1300) setPhase("final");

        // ---- Part placement ---------------------------------------------------------
        for (const p of rig.parts) {
            const [a, b] = ASSEMBLY_WINDOWS[p.name];
            const staged = ease(clamp01((esc.assembly - a) / (b - a)));
            const target = esc.snapped ? 1 : staged * PRE_SNAP;
            // Seating after the snap is near-instant: a dry click, not a glide.
            const next = damp(anim.closure[p.name], target, esc.snapped ? 40 : 14, dt);
            if (Math.abs(next - anim.closure[p.name]) > 1e-5) busy = true;
            anim.closure[p.name] = next;
            p.obj.position.copy(p.rest).addScaledVector(p.offset, 1 - next);
        }

        // Final scene: Esc presses stem and keycap down while held.
        anim.press = damp(anim.press, esc.keyDown ? 1 : 0, 32, dt);
        const travel = anim.press * TRAVEL;
        const stem = rig.parts.find((p) => p.name === "Stem")!;
        stem.obj.position.y -= travel;
        rig.spring.pivot.scale.y = 1 - travel / rig.spring.length;
        if (Math.abs(anim.press - (esc.keyDown ? 1 : 0)) > 1e-4) busy = true;

        // The "screen" inside the latch opening rides with the cover and fades at the snap.
        const screen = screenRef.current;
        if (screen) {
            screen.position.copy(latchRest()).add(rig.housing.obj.position).sub(rig.housing.rest);
            const mat = screen.material as THREE.MeshBasicMaterial;
            const fade = damp(mat.opacity, esc.snapped ? 0 : 1, 8, dt);
            if (Math.abs(fade - mat.opacity) > 1e-4) busy = true;
            mat.opacity = fade;
            screen.visible = fade > 0.01;
        }

        // Keycap: hidden until the snap, then drops onto the stem.
        const cap = keycapRef.current;
        if (cap) {
            const showing = esc.phase === "keycap" || esc.phase === "final" || esc.phase === "home";
            cap.visible = showing;
            if (showing) {
                const t = esc.phase === "keycap" ? clamp01((now - esc.phaseStart) / 750) : 1;
                // Ease-out with one small bounce as it seats.
                const fall = t < 0.8 ? 1 - ease(t / 0.8) : Math.sin(((t - 0.8) / 0.2) * Math.PI) * 0.04;
                cap.position.y = KEYCAP_REST_Y + fall * KEYCAP_DROP - travel;
                if (t < 1) busy = true;
            }
        }

        if (busy) {
            state.gl.shadowMap.needsUpdate = true;
            invalidate();
        }
    });

    return (
        <group>
            <primitive object={scene} />

            {/* The smaller desktop: a self-lit plane inside the latch opening, facing -x. */}
            <mesh ref={screenRef} rotation-y={-Math.PI / 2} position={latchCenter()}>
                <planeGeometry args={[LATCH.innerW + 0.07, LATCH.innerH + 0.06]} />
                <meshBasicMaterial map={desktop} toneMapped={false} transparent />
            </mesh>

            <group ref={keycapRef} visible={false} position={[0, KEYCAP_REST_Y, 0]}>
                <mesh geometry={keycapGeometry} castShadow receiveShadow>
                    {/* Matte PBT in the interface violet. */}
                    <meshPhysicalMaterial color="#4a22a6" roughness={0.62} specularIntensity={0.4} sheen={0.35} sheenRoughness={0.8} sheenColor="#9f85ff" />
                </mesh>
                {/* Lies flat on the top face, reading left to right for a camera on the -x side. */}
                <mesh position={[0, KEYCAP_HEIGHT + 0.003, 0]} rotation={[-Math.PI / 2, -Math.PI / 2, 0, "YXZ"]}>
                    <planeGeometry args={[KEYCAP_TOP * 0.92, KEYCAP_TOP * 0.92]} />
                    <meshBasicMaterial map={legend} transparent toneMapped={false} />
                </mesh>
            </group>

            {/* Shadow catcher: an invisible floor that renders only shadows. */}
            <mesh rotation-x={-Math.PI / 2} position={[0, floorY, 0]} receiveShadow>
                <planeGeometry args={[60, 60]} />
                <shadowMaterial transparent opacity={0.5} color="#000000" />
            </mesh>
        </group>
    );
}

// ---------------------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------------------

function CameraDirector() {
    const invalidate = useThree((s) => s.invalidate);
    const state = useRef<{ look: THREE.Vector3; curves: ReturnType<typeof revealCurves> | null } | null>(null);

    useFrame(({ camera: cam, size }, rawDt) => {
        const camera = cam as THREE.PerspectiveCamera;
        const dt = Math.min(rawDt, 0.05);
        const aspect = size.width / size.height;
        const now = performance.now();
        state.current ??= { look: latchCenter(), curves: null };
        const st = state.current;

        if (esc.phase === "window") {
            // Locked dead-on to the opening: from here it is indistinguishable from a monitor.
            const w = windowPose(aspect);
            camera.position.copy(w.position);
            st.look.copy(w.target);
            camera.lookAt(st.look);
            st.curves = null;
            return;
        }

        if (esc.phase === "reveal") {
            st.curves ??= revealCurves(aspect, esc.portrait);
            const t = clamp01((now - esc.phaseStart) / REVEAL_MS);
            const k = easeInOutCubic(t);
            st.curves.position.getPoint(k, camera.position);
            st.curves.look.getPoint(k, st.look);
            camera.lookAt(st.look);
            if (t >= 1) setPhase("assemble");
            invalidate();
            return;
        }

        // Damped follow of the overview (with pointer parallax) or the final composition.
        const finale = esc.phase === "final" || esc.phase === "home" || esc.phase === "keycap";
        const p = finale ? FINAL : OVERVIEW;
        const dist = esc.portrait ? p.tallDist : p.dist;
        const parallax = esc.phase === "assemble" ? 1 : 0;
        const want = orbitPosition(p.target, p.az + esc.pointer.x * 5 * parallax, p.el + esc.pointer.y * 3 * parallax, dist);

        const k = finale ? 2.2 : 3;
        camera.position.set(
            damp(camera.position.x, want.x, k, dt),
            damp(camera.position.y, want.y, k, dt),
            damp(camera.position.z, want.z, k, dt),
        );
        st.look.set(damp(st.look.x, p.target.x, k, dt), damp(st.look.y, p.target.y, k, dt), damp(st.look.z, p.target.z, k, dt));
        camera.lookAt(st.look);

        // A short, decaying jolt when the latches snap.
        if (esc.snapped && esc.phase === "assemble") {
            const since = (now - esc.snapAt) / 1000;
            camera.position.y += Math.sin(since * 70) * 0.012 * Math.exp(-since * 10);
            if (since < 0.5) invalidate();
        }

        if (camera.position.distanceToSquared(want) > 1e-7 || st.look.distanceToSquared(p.target) > 1e-7) invalidate();
    });
    return null;
}

// ---------------------------------------------------------------------------------------
// Stage
// ---------------------------------------------------------------------------------------

function FrameBridge() {
    const invalidate = useThree((s) => s.invalidate);
    useEffect(() => {
        escFrame.request = () => invalidate();
        return () => {
            escFrame.request = () => {};
        };
    }, [invalidate]);
    return null;
}

useGLTF.preload(MODEL_URL);

export default function EscStage({ fonts }: { fonts: { sans: string; mono: string } }) {
    return (
        <Canvas
            shadows="percentage"
            frameloop="demand"
            dpr={[1, 1.5]}
            camera={{ fov: FOV, near: 0.1, far: 80, position: [-3, 1.2, 0] }}
            gl={{ antialias: true, powerPreference: "high-performance", stencil: false, toneMapping: THREE.NeutralToneMapping }}
        >
            <color attach="background" args={[BACKDROP]} />
            <FrameBridge />

            <Environment files={HDRI_URL} environmentIntensity={1.4} environmentRotation={[0, -Math.PI / 3, 0]}>
                <Lightformer form="rect" intensity={2} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[8, 8, 1]} />
                {/* A narrow strip on the +z side: the gold leaf catches it last, as a thin line of light. */}
                <Lightformer form="rect" intensity={5} color="#fff3dc" position={[1.5, 1.5, 5]} scale={[0.6, 7, 1]} />
                <Lightformer form="rect" intensity={2.5} color="#dfe6ff" position={[-5, 2, -2]} rotation-y={Math.PI / 2.5} scale={[1.2, 6, 1]} />
            </Environment>

            <directionalLight
                position={[-3, 6, 3]}
                intensity={1.1}
                castShadow
                shadow-mapSize={[1024, 1024]}
                shadow-normalBias={0.03}
                shadow-bias={-0.0005}
                shadow-camera-left={-3}
                shadow-camera-right={3}
                shadow-camera-top={4}
                shadow-camera-bottom={-3}
            />
            <directionalLight position={[3, 3, -4]} intensity={1} color="#c8d4ff" />

            <Suspense fallback={null}>
                <Switch fonts={fonts} />
            </Suspense>
            <CameraDirector />
            <Preload all />
        </Canvas>
    );
}
