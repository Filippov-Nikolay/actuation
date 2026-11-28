import * as THREE from "three";
import { UNITS_PER_MM } from "../switch/model";

// Typical 1u keycap: 18 mm at the base, ~12.7 mm across the top, ~8 mm tall.
export const KEYCAP_BASE = 18 * UNITS_PER_MM;
export const KEYCAP_TOP = 12.7 * UNITS_PER_MM;
export const KEYCAP_HEIGHT = 8 * UNITS_PER_MM;

function roundedSquare(size: number, radius: number) {
    const h = size / 2;
    const s = new THREE.Shape();
    s.moveTo(-h + radius, -h);
    s.lineTo(h - radius, -h);
    s.quadraticCurveTo(h, -h, h, -h + radius);
    s.lineTo(h, h - radius);
    s.quadraticCurveTo(h, h, h - radius, h);
    s.lineTo(-h + radius, h);
    s.quadraticCurveTo(-h, h, -h, h - radius);
    s.lineTo(-h, -h + radius);
    s.quadraticCurveTo(-h, -h, -h + radius, -h);
    return s;
}

/**
 * A tapered keycap shell: a rounded square extruded upward, with vertices scaled
 * toward the top so the sides lean in like a real cap. Origin at the bottom center.
 */
export function createKeycapGeometry() {
    const bevel = 0.05;
    const geo = new THREE.ExtrudeGeometry(roundedSquare(KEYCAP_BASE - bevel * 2, 0.22), {
        depth: KEYCAP_HEIGHT - bevel * 2,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 4,
        curveSegments: 10,
    });
    // Extrusion runs along +z; stand it up so height is +y.
    geo.rotateX(-Math.PI / 2);
    geo.computeBoundingBox();
    const { min, max } = geo.boundingBox!;
    geo.translate(0, -min.y, 0);

    const height = max.y - min.y;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const taper = KEYCAP_TOP / KEYCAP_BASE;
    for (let i = 0; i < pos.count; i++) {
        const t = pos.getY(i) / height;
        const k = THREE.MathUtils.lerp(1, taper, t);
        pos.setX(i, pos.getX(i) * k);
        pos.setZ(i, pos.getZ(i) * k);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
}

/** White "Esc" legend, top-left aligned like on most boards. */
export function createLegendTexture(sans: string) {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#f4f1ff";
    ctx.font = `700 120px ${sans}`;
    ctx.textBaseline = "top";
    ctx.fillText("Esc", 64, 70);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
}
