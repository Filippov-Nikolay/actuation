"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment, PerspectiveCamera, useEnvironment } from "@react-three/drei";
import * as THREE from "three";
import { HDRI_URL, TRAVEL, ease, type PartName } from "../switch/model";
import { playSnap } from "../switch/sound";
import { createKeyShadowTexture } from "./keyShadow";
import { showOnly, useSwitchInstance as useAnySwitch, type SwitchInstance } from "../switch/instance";

// VIOLET / 01 palette: an opaque graphite cover over the violet base.
const useSwitchInstance = () => useAnySwitch({ graphiteCover: true });
import { emit, lightAngles, violet } from "./state";

const damp = THREE.MathUtils.damp;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const deg = THREE.MathUtils.degToRad;

export const MILK = "#efebe4";
export const POSTER_VIOLET = "#5a2bd0";

// ---------------------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------------------

/** Places a camera on an orbit around `target`; `shift` slides the frame sideways (fraction of width). */
function placeCamera(
    camera: THREE.PerspectiveCamera,
    target: THREE.Vector3,
    az: number,
    el: number,
    dist: number,
    shift = 0,
) {
    camera.position.copy(target).add(new THREE.Vector3().setFromSphericalCoords(dist, deg(90 - el), deg(az)));
    camera.lookAt(target);
    const frustumWidth = 2 * Math.tan(deg(camera.fov) / 2) * camera.aspect;
    const offset = -shift * frustumWidth * camera.getFilmWidth();
    if (Math.abs(camera.filmOffset - offset) > 1e-6) {
        camera.filmOffset = offset;
        camera.updateProjectionMatrix();
    }
}

/** The studio HDRI, loaded once and shared by every shot. */
function StudioEnvironment({ intensity, rotation = 0 }: { intensity: number; rotation?: number }) {
    const map = useEnvironment({ files: HDRI_URL });
    return <Environment map={map} environmentIntensity={intensity} environmentRotation={[0, rotation, 0]} />;
}

/** Invisible floor that only shows shadows. */
function ShadowFloor({ y, opacity, color }: { y: number; opacity: number; color: string }) {
    return (
        <mesh rotation-x={-Math.PI / 2} position={[0, y, 0]} receiveShadow>
            <planeGeometry args={[60, 60]} />
            <shadowMaterial transparent opacity={opacity} color={color} />
        </mesh>
    );
}

// ---------------------------------------------------------------------------------------
// Hero: the exploded switch above a shadow it could never cast
// ---------------------------------------------------------------------------------------

const HERO_EXPLODE: Record<PartName, [number, number, number]> = {
    "housing base": [0, 0, 0],
    "Gold cross point": [0, 0.2, 1.05],
    spring: [0, 0.85, 0],
    "upper housing": [0, 1.45, 0],
    Stem: [0, 2.35, 0],
};
/** Assembly order within the hold: the gold leaf first, the stem last. */
const HERO_ORDER: Record<PartName, [number, number]> = {
    "Gold cross point": [0, 0.38],
    spring: [0.18, 0.55],
    "upper housing": [0.35, 0.78],
    Stem: [0.62, 1],
    "housing base": [0, 1],
};
/** The switch floats this far above its floor. */
const FLOAT = 0.95;
const HERO_TARGET = new THREE.Vector3(0, 1.05, 0);
/** Duration of the camera drop to floor level after the press. */
export const DROP_MS = 650;

function layoutHero(inst: SwitchInstance, amount: number) {
    for (const [name, part] of Object.entries(inst.parts) as [PartName, SwitchInstance["parts"][PartName]][]) {
        const [a, b] = HERO_ORDER[name];
        const closed = ease(clamp01((amount - a) / (b - a)));
        part.obj.position.copy(part.rest).addScaledVector(new THREE.Vector3(...HERO_EXPLODE[name]), 1 - closed);
    }
}

/** Advances the hold-to-assemble progress. Returns true while anything is changing. */
function stepAssembly(dt: number) {
    if (violet.completed) return false;
    if (violet.holding) {
        // Slow at first so each part can be followed, faster as it comes together.
        violet.assembly = Math.min(1, violet.assembly + (0.16 + 0.32 * violet.assembly) * dt);
        if (violet.assembly >= 1) {
            violet.completed = true;
            violet.completedAt = performance.now();
            violet.light = { ...violet.pointer };
            playSnap();
            emit();
        }
        return true;
    }
    if (violet.assembly > 0) {
        violet.assembly = Math.max(0, violet.assembly - 0.5 * dt);
        return true;
    }
    return false;
}

export function HeroShot({ still = false }: { still?: boolean }) {
    const inst = useSwitchInstance();
    const keyShadow = useMemo(() => createKeyShadowTexture(), []);
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const fakeRef = useRef<THREE.MeshBasicMaterial>(null);
    const realRef = useRef<THREE.ShadowMaterial>(null);
    const invalidate = useThree((s) => s.invalidate);
    const look = useMemo(() => HERO_TARGET.clone(), []);
    const floorY = inst.floorY;

    useEffect(() => () => keyShadow.dispose(), [keyShadow]);

    useFrame((state, rawDt) => {
        const camera = cameraRef.current;
        if (!camera) return;
        const dt = Math.min(rawDt, 0.05);
        const busy = !still && stepAssembly(dt);
        const amount = still ? 0 : violet.assembly;
        layoutHero(inst, amount);

        // Swap the impossible shadow for the real one in the last stretch of the press.
        const swap = clamp01((amount - 0.82) / 0.18);
        if (fakeRef.current) fakeRef.current.opacity = 0.42 * (1 - swap);
        if (realRef.current) realRef.current.opacity = 0.4 * swap;

        if (still) {
            placeCamera(camera, HERO_TARGET, -36, 14, 15.5);
            return;
        }

        // Mouse parallax; after the press the camera drops almost to the floor.
        const drop = violet.completed ? ease(clamp01((performance.now() - violet.completedAt) / DROP_MS)) : 0;
        const az = -38 + violet.pointer.x * 6;
        const el = THREE.MathUtils.lerp(13 - violet.pointer.y * 3, 1.5, drop);
        const dist = THREE.MathUtils.lerp(violet.portrait ? 24 : 14.5, 8, drop);
        // Portrait: aim higher so the switch sits below the stacked headline.
        const baseY = violet.portrait ? HERO_TARGET.y + 2.6 : HERO_TARGET.y;
        look.set(
            damp(look.x, 0, 4, dt),
            damp(look.y, THREE.MathUtils.lerp(baseY, floorY + FLOAT + 0.2, drop), 4, dt),
            damp(look.z, 0, 4, dt),
        );
        placeCamera(camera, look, az, el, dist, violet.portrait ? 0 : 0.2 * (1 - drop));
        state.gl.shadowMap.needsUpdate = true;
        if (busy || (violet.completed && drop < 1) || Math.abs(look.y - baseY) > 1e-4) invalidate();
    });

    return (
        <>
            <color attach="background" args={[MILK]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={28} near={0.1} far={100} />
            <StudioEnvironment intensity={1.05} rotation={Math.PI / 4} />
            <directionalLight
                position={[1.5, 12, 2]}
                intensity={1.3}
                castShadow
                shadow-mapSize={[1024, 1024]}
                shadow-bias={-0.0005}
                shadow-normalBias={0.03}
                shadow-camera-left={-3}
                shadow-camera-right={3}
                shadow-camera-top={3}
                shadow-camera-bottom={-3}
            />
            <directionalLight position={[-6, 3, -4]} intensity={0.8} color="#e7e9ff" />

            <group position-y={FLOAT}>
                <primitive object={inst.scene} />
            </group>

            {/* The impossible shadow: one keycap silhouette under the scattered parts. */}
            <mesh rotation-x={-Math.PI / 2} position={[0.05, floorY + 0.002, 0.05]}>
                <planeGeometry args={[3.6, 3.6]} />
                <meshBasicMaterial ref={fakeRef} map={keyShadow} transparent opacity={0.5} depthWrite={false} toneMapped={false} />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} position={[0, floorY, 0]} receiveShadow>
                <planeGeometry args={[60, 60]} />
                <shadowMaterial ref={realRef} transparent opacity={0} color="#3b2f2a" />
            </mesh>
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Poster: the assembled switch, lit by where the pointer was at the press
// ---------------------------------------------------------------------------------------

export function PosterShot({ light }: { light: { x: number; y: number } }) {
    const inst = useSwitchInstance();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const keyRef = useRef<THREE.DirectionalLight>(null);
    const rimRef = useRef<THREE.DirectionalLight>(null);
    const target = useMemo(() => new THREE.Vector3(), []);
    const CAMERA_AZ = 52;

    useFrame((state) => {
        const camera = cameraRef.current;
        if (!camera) return;
        // Portrait: smaller and higher, leaving the lower half to the type and buttons.
        target.set(0, violet.portrait ? -1.1 : -0.1, 0);
        placeCamera(camera, target, CAMERA_AZ, 7, violet.portrait ? 16 : 8.2);
        const { azimuth, elevation } = lightAngles(light);
        // Key light orbits relative to the camera; the rim light sits opposite, behind.
        const key = new THREE.Vector3().setFromSphericalCoords(10, deg(90 - elevation), deg(CAMERA_AZ + azimuth));
        keyRef.current?.position.copy(key);
        const rim = new THREE.Vector3().setFromSphericalCoords(10, deg(90 - 28), deg(CAMERA_AZ + azimuth + 180));
        rimRef.current?.position.copy(rim);
        state.gl.shadowMap.needsUpdate = true;
    });

    return (
        <>
            <color attach="background" args={[POSTER_VIOLET]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={26} near={0.1} far={100} />
            {/* Little ambient: the key light, not the environment, decides how dark the body gets. */}
            <StudioEnvironment intensity={0.28} />
            <directionalLight
                ref={keyRef}
                intensity={4.2}
                color="#fff6ee"
                castShadow
                shadow-mapSize={[2048, 2048]}
                shadow-bias={-0.0004}
                shadow-normalBias={0.02}
                shadow-camera-left={-6}
                shadow-camera-right={6}
                shadow-camera-top={6}
                shadow-camera-bottom={-6}
            />
            <directionalLight ref={rimRef} intensity={5} color="#ffffff" />
            {/* Warm kicker on the gold leaf side. */}
            <pointLight position={[1.1, 0.1, 2.3]} intensity={6} distance={4} decay={2} color="#ffb35c" />
            <primitive object={inst.scene} />
            <ShadowFloor y={inst.floorY} opacity={0.55} color="#1d0a52" />
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Spring: macro arcs that resolve into a spiral, then the stem compresses it
// ---------------------------------------------------------------------------------------

export function SpringShot({ still }: { still?: number }) {
    const inst = useSwitchInstance();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const look = useMemo(() => new THREE.Vector3(), []);

    useEffect(() => showOnly(inst, ["spring", "Stem"]), [inst]);

    useFrame(() => {
        const camera = cameraRef.current;
        if (!camera) return;
        const q = still ?? violet.progress.spring;
        const pull = ease(clamp01(q / 0.5));
        // The stem drops in from above, then presses the spring through its full travel.
        const enter = ease(clamp01((q - 0.3) / 0.3));
        const press = ease(clamp01((q - 0.62) / 0.3));
        const { Stem, spring } = inst.parts;
        Stem.obj.position.copy(Stem.rest).add(new THREE.Vector3(0, 2.8 * (1 - enter) - press * TRAVEL, 0));
        spring.obj.scale.setY(1 - (press * TRAVEL) / inst.springLength);

        look.set(0, THREE.MathUtils.lerp(-0.25, 0.15, pull), 0);
        placeCamera(camera, look, 18, THREE.MathUtils.lerp(3, 8, pull), THREE.MathUtils.lerp(0.62, violet.portrait ? 7.5 : 5, pull));
    });

    return (
        <>
            <color attach="background" args={["#0b0b0d"]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={30} near={0.05} far={100} />
            <StudioEnvironment intensity={0.55} rotation={-Math.PI / 3} />
            {/* A long hard strip from the side: one bright line runs along every coil. */}
            <directionalLight position={[-4, 2, 1]} intensity={3} color="#f3f5ff" />
            <directionalLight position={[3, 1, -3]} intensity={1.4} color="#b9a2ff" />
            <primitive object={inst.scene} />
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Contact: the gold leaf alone, turning edge-on, one glint along its bend
// ---------------------------------------------------------------------------------------

export function ContactShot() {
    const inst = useSwitchInstance();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const glintRef = useRef<THREE.DirectionalLight>(null);
    const pivot = useMemo(() => new THREE.Group(), []);
    const center = inst.parts["Gold cross point"].center;

    useEffect(() => {
        showOnly(inst, ["Gold cross point"]);
        // Turn the leaf around its own vertical axis: pivot at its center.
        const leaf = inst.parts["Gold cross point"].mesh;
        pivot.position.copy(center);
        inst.scene.add(pivot);
        pivot.attach(leaf);
        return () => {
            inst.scene.attach(leaf);
            inst.scene.remove(pivot);
        };
    }, [inst, pivot, center]);

    useFrame(() => {
        const camera = cameraRef.current;
        if (!camera) return;
        const q = violet.progress.contact;
        // Face on, then slowly edge-on (it nearly disappears), then a little past it.
        pivot.rotation.set(0, deg(THREE.MathUtils.lerp(-30, 100, ease(clamp01(q / 0.75)))), 0);
        // The glint: a hard light sweeping across the bend late in the scene.
        const sweep = clamp01((q - 0.55) / 0.4);
        glintRef.current?.position.setFromSphericalCoords(10, deg(80), deg(THREE.MathUtils.lerp(-80, 80, sweep)));
        if (glintRef.current) glintRef.current.intensity = 6 * Math.sin(sweep * Math.PI);
        placeCamera(camera, center, 0, 4, 4.4);
    });

    return (
        <>
            <color attach="background" args={["#e6e0d6"]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={30} near={0.05} far={100} />
            <StudioEnvironment intensity={0.9} rotation={Math.PI / 2} />
            <directionalLight ref={glintRef} intensity={0} color="#fff2d6" />
            <primitive object={inst.scene} />
        </>
    );
}

// ---------------------------------------------------------------------------------------
// Housing: straight down; cover and base part along one axis
// ---------------------------------------------------------------------------------------

export function HousingShot() {
    const inst = useSwitchInstance();
    const cameraRef = useRef<THREE.PerspectiveCamera>(null);
    const origin = useMemo(() => new THREE.Vector3(0, 0, 0), []);

    useFrame((state) => {
        const camera = cameraRef.current;
        if (!camera) return;
        const s = ease(clamp01(violet.progress.housing / 0.85));
        const { "upper housing": cover, "housing base": base } = inst.parts;
        // Narrow screens: part them less and step back so both halves stay in frame.
        const spread = violet.portrait ? 1.15 : 1.75;
        cover.obj.position.copy(cover.rest).add(new THREE.Vector3(spread * s, 0.35 * s, 0));
        base.obj.position.copy(base.rest).add(new THREE.Vector3(-spread * s, 0, 0));
        placeCamera(camera, origin, 0, 89.9, violet.portrait ? 17 : 9.5);
        state.gl.shadowMap.needsUpdate = true;
    });

    return (
        <>
            <color attach="background" args={[MILK]} />
            <PerspectiveCamera ref={cameraRef} makeDefault fov={30} near={0.1} far={100} />
            <StudioEnvironment intensity={1} />
            <directionalLight
                position={[-3, 10, 4]}
                intensity={1.4}
                castShadow
                shadow-mapSize={[1024, 1024]}
                shadow-bias={-0.0005}
                shadow-normalBias={0.03}
                shadow-camera-left={-4}
                shadow-camera-right={4}
                shadow-camera-top={4}
                shadow-camera-bottom={-4}
            />
            <primitive object={inst.scene} />
            <ShadowFloor y={inst.floorY} opacity={0.28} color="#3b2f2a" />
        </>
    );
}
