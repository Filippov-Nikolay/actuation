import * as THREE from "three";

/**
 * The GLB stores the whole contact group as one mesh, but it is made of four loose
 * pieces: the fixed leaf with its pins, the bent moving leaf, and one small contact
 * pad on each. This splits it so the moving leaf (with its pad) can flex shut, the way
 * an MX-style leaf springs onto the fixed one once the stem leg lets go of it.
 */
export type ContactLeaves = {
    fixed: THREE.BufferGeometry;
    moving: THREE.BufferGeometry;
    /** Where the moving leaf is rooted (mesh space); it bends around `axis` through here. */
    hinge: THREE.Vector3;
    axis: THREE.Vector3;
    /** Bend angle (radians, signed) that brings the moving pad onto the fixed pad. */
    closeAngle: number;
    /** Midpoint between the two pads, mesh space: the macro camera looks here. */
    gapCenter: THREE.Vector3;
    /** Unit vector from the fixed pad toward the moving pad, mesh space. */
    gapAxis: THREE.Vector3;
};

type Component = { tris: number[]; box: THREE.Box3 };

/** Groups triangles into connected pieces by shared vertex positions (works on non-indexed geometry). */
function components(geo: THREE.BufferGeometry): Component[] {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const index = geo.index;
    const triCount = (index ? index.count : pos.count) / 3;
    const vert = (t: number, k: number) => (index ? index.getX(t * 3 + k) : t * 3 + k);

    const parent = new Int32Array(pos.count).map((_, i) => i);
    const find = (x: number): number => {
        while (parent[x] !== x) x = parent[x] = parent[parent[x]];
        return x;
    };
    const union = (a: number, b: number) => {
        parent[find(a)] = find(b);
    };
    const seen = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
        const key = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
        const prev = seen.get(key);
        if (prev === undefined) seen.set(key, i);
        else union(i, prev);
    }
    for (let t = 0; t < triCount; t++) {
        union(vert(t, 0), vert(t, 1));
        union(vert(t, 0), vert(t, 2));
    }

    const byRoot = new Map<number, Component>();
    const v = new THREE.Vector3();
    for (let t = 0; t < triCount; t++) {
        const root = find(vert(t, 0));
        let c = byRoot.get(root);
        if (!c) byRoot.set(root, (c = { tris: [], box: new THREE.Box3() }));
        c.tris.push(t);
        for (let k = 0; k < 3; k++) c.box.expandByPoint(v.fromBufferAttribute(pos, vert(t, k)));
    }
    return [...byRoot.values()].sort((a, b) => b.tris.length - a.tris.length);
}

/** Copies the given triangles of `geo` into a new non-indexed geometry. */
function subset(geo: THREE.BufferGeometry, tris: number[]) {
    const src = geo.index ? geo.toNonIndexed() : geo;
    const out = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(src.attributes) as [string, THREE.BufferAttribute][]) {
        const size = attr.itemSize;
        const data = new Float32Array(tris.length * 3 * size);
        tris.forEach((t, i) => {
            for (let k = 0; k < 3 * size; k++) data[i * 3 * size + k] = attr.array[t * 3 * size + k];
        });
        out.setAttribute(name, new THREE.BufferAttribute(data, size));
    }
    out.computeBoundingBox();
    out.computeBoundingSphere();
    return out;
}

const cache = new WeakMap<THREE.BufferGeometry, ContactLeaves>();

export function splitContactLeaves(geo: THREE.BufferGeometry): ContactLeaves {
    const cached = cache.get(geo);
    if (cached) return cached;

    const [fixedLeaf, movingLeaf, ...pads] = components(geo);
    if (!movingLeaf || pads.length < 2) {
        throw new Error(`Expected two contact leaves and two pads, found ${(movingLeaf ? 2 : 1) + pads.length} pieces`);
    }
    // Each pad belongs to the leaf whose bounding box it is nearest to.
    const padTo = (pad: Component, leaf: Component) => leaf.box.distanceToPoint(pad.box.getCenter(new THREE.Vector3()));
    const movingPad = pads.reduce((best, p) => (padTo(p, movingLeaf) < padTo(best, movingLeaf) ? p : best));
    const fixedPad = pads.find((p) => p !== movingPad)!;

    const fixedTris = [...fixedLeaf.tris, ...pads.filter((p) => p !== movingPad).flatMap((p) => p.tris)];
    const movingTris = [...movingLeaf.tris, ...movingPad.tris];

    const fixedCenter = fixedPad.box.getCenter(new THREE.Vector3());
    const movingCenter = movingPad.box.getCenter(new THREE.Vector3());
    const gapAxis = movingCenter.clone().sub(fixedCenter).normalize();
    // Surface-to-surface gap, measured along the box axis that separates the pads most
    // (projecting the boxes onto the slanted center-to-center axis would overlap them).
    const sep = (["x", "y", "z"] as const).reduce((best, k) => (Math.abs(gapAxis[k]) > Math.abs(gapAxis[best]) ? k : best));
    const gap =
        gapAxis[sep] > 0
            ? movingPad.box.min[sep] - fixedPad.box.max[sep]
            : fixedPad.box.min[sep] - movingPad.box.max[sep];

    // The moving leaf is rooted at the far end of its long axis from its pad.
    const box = movingLeaf.box;
    const size = box.getSize(new THREE.Vector3());
    const long = size.x >= size.y && size.x >= size.z ? "x" : size.y >= size.z ? "y" : "z";
    const hinge = box.getCenter(new THREE.Vector3());
    hinge[long] = Math.abs(movingCenter[long] - box.min[long]) > Math.abs(movingCenter[long] - box.max[long]) ? box.min[long] : box.max[long];
    const arm = movingCenter.clone().sub(hinge);
    const axis = new THREE.Vector3().crossVectors(arm, gapAxis).normalize();
    // Rotating around `axis` moves the pad along -gapAxis for a positive angle when the
    // cross product is taken in this order; close by exactly the measured gap.
    const closeAngle = Math.atan2(Math.max(0, gap), arm.length());
    const check = arm.clone().applyAxisAngle(axis, closeAngle).sub(arm).dot(gapAxis);
    const signed = check < 0 ? closeAngle : -closeAngle;

    const result: ContactLeaves = {
        fixed: subset(geo, fixedTris),
        moving: subset(geo, movingTris),
        hinge,
        axis,
        closeAngle: signed,
        gapCenter: fixedCenter.clone().lerp(movingCenter, 0.5),
        gapAxis,
    };
    cache.set(geo, result);
    return result;
}
