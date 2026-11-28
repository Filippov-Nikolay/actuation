import * as THREE from "three";

/**
 * The "impossible" shadow: one soft, rounded-square keycap silhouette, drawn once on a
 * canvas. It lies on the floor under the exploded parts, which could never cast it.
 */
export function createKeyShadowTexture() {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const pad = size * 0.2;
    const r = size * 0.11;
    ctx.filter = `blur(${Math.round(size * 0.045)}px)`;
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, r);
    ctx.fill();
    // A darker contact core, like the occlusion right under a keycap.
    ctx.filter = `blur(${Math.round(size * 0.02)}px)`;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.roundRect(pad * 1.35, pad * 1.35, size - pad * 2.7, size - pad * 2.7, r * 0.8);
    ctx.fill();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}
