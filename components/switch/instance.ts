import { useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { MODEL_URL, partName, restPosition, springPivot, upgradeSwitchScene, type PartName } from "./model";

export type SwitchPart = {
    /** Object that is moved: the mesh, or for the spring its bottom pivot. */
    obj: THREE.Object3D;
    mesh: THREE.Mesh;
    rest: THREE.Vector3;
    material: THREE.MeshPhysicalMaterial;
    /** Geometry center in world space with the switch assembled. */
    center: THREE.Vector3;
};

export type SwitchInstance = {
    scene: THREE.Object3D;
    parts: Record<PartName, SwitchPart>;
    springLength: number;
    /** Lowest point of the assembled switch (pin tips). */
    floorY: number;
};

export type InstanceOptions = {
    /** Opaque graphite top housing instead of the frosted one (also skips the transmission pass). */
    graphiteCover?: boolean;
};

// Normals and materials are prepared once per loaded GLB and option set; every shot then
// clones this master (sharing geometry) and gets its own materials, so one shot can hide
// or tint a part without affecting the others.
const masters = new WeakMap<THREE.Object3D, Map<string, THREE.Object3D>>();

function master(source: THREE.Object3D, options: InstanceOptions) {
    const key = JSON.stringify(options);
    let bySource = masters.get(source);
    if (!bySource) masters.set(source, (bySource = new Map()));
    let m = bySource.get(key);
    if (!m) {
        m = source.clone(true);
        upgradeSwitchScene(m);
        if (options.graphiteCover) {
            m.traverse((o) => {
                const mesh = o as THREE.Mesh;
                if (!mesh.isMesh || partName(mesh) !== "upper housing") return;
                const mat = mesh.material as THREE.MeshPhysicalMaterial;
                mat.transmission = 0;
                mat.color.set("#24232a");
                mat.roughness = 0.45;
                mat.specularIntensity = 0.6;
            });
        }
        bySource.set(key, m);
    }
    return m;
}

export function createSwitchInstance(source: THREE.Object3D, options: InstanceOptions = {}): SwitchInstance {
    const scene = master(source, options).clone(true);
    scene.updateMatrixWorld(true);
    const floorY = new THREE.Box3().setFromObject(scene).min.y;

    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });

    const parts = {} as Record<PartName, SwitchPart>;
    let springLength = 1;
    for (const mesh of meshes) {
        mesh.material = (mesh.material as THREE.Material).clone();
        const name = partName(mesh);
        const center = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
        let obj: THREE.Object3D = mesh;
        if (name === "spring") {
            const spring = springPivot(mesh);
            obj = spring.pivot;
            springLength = spring.length;
        }
        parts[name] = { obj, mesh, rest: restPosition(obj), material: mesh.material as THREE.MeshPhysicalMaterial, center };
    }
    return { scene, parts, springLength, floorY };
}

/** A fresh, independently animatable switch for one shot. */
export function useSwitchInstance(options: InstanceOptions = {}) {
    const gltf = useGLTF(MODEL_URL);
    const graphiteCover = !!options.graphiteCover;
    return useMemo(() => createSwitchInstance(gltf.scene, { graphiteCover }), [gltf.scene, graphiteCover]);
}

/** Shows only the named parts; the rest of the switch is hidden in this shot. */
export function showOnly(inst: SwitchInstance, names: PartName[]) {
    for (const [name, part] of Object.entries(inst.parts) as [PartName, SwitchPart][]) {
        part.mesh.visible = names.includes(name);
    }
}
