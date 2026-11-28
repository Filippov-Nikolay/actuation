import * as THREE from "three";

/**
 * The "smaller desktop" behind the first window: dark wallpaper, a thin menu bar and
 * one more system window repeating the same line. It is mapped onto a plane that sits
 * inside the housing latch opening, so before the camera moves it reads as a screen.
 */
export function createDesktopTexture(aspect: number, sans: string, mono: string) {
    const height = 640;
    const width = Math.round(height * aspect);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;

    // Wallpaper: near-black with a faint violet bloom, like a glow off the stem above.
    const bg = ctx.createRadialGradient(width * 0.5, height * 0.35, 0, width * 0.5, height * 0.5, width * 0.7);
    bg.addColorStop(0, "#1d1a26");
    bg.addColorStop(1, "#0b0b0e");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Menu bar. The plane runs a little under the latch frame on every side, so the bar
    // and its labels are inset to stay inside the visible opening.
    const barTop = Math.round(height * 0.08);
    const inset = width * 0.07;
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(0, barTop, width, 34);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.font = `500 17px ${mono}`;
    ctx.textBaseline = "middle";
    ctx.fillText("esc.room", inset, barTop + 18);
    ctx.textAlign = "right";
    ctx.fillText("1 окно", width - inset, barTop + 18);
    ctx.textAlign = "left";

    // The window: same proportions and wording as the big HTML one, much smaller.
    const w = Math.min(width * 0.46, 560);
    const h = w * 0.5;
    const x = (width - w) / 2;
    const y = (height - h) / 2 + 12;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(x + 10, y + 12, w, h); // hard drop shadow, old-system style
    ctx.fillStyle = "#e9e8e4";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#d6d4ce";
    ctx.fillRect(x, y, w, 34);
    ctx.strokeStyle = "#17161a";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    ctx.beginPath();
    ctx.moveTo(x, y + 34);
    ctx.lineTo(x + w, y + 34);
    ctx.stroke();

    ctx.fillStyle = "#17161a";
    ctx.font = `500 15px ${mono}`;
    ctx.fillText("esc.room — 2", x + 14, y + 18);
    // Close box.
    ctx.strokeRect(x + w - 30, y + 8, 18, 18);
    ctx.beginPath();
    ctx.moveTo(x + w - 26, y + 12);
    ctx.lineTo(x + w - 16, y + 22);
    ctx.moveTo(x + w - 16, y + 12);
    ctx.lineTo(x + w - 26, y + 22);
    ctx.stroke();

    ctx.font = `800 ${Math.round(w * 0.075)}px ${sans}`;
    ctx.fillText("Чтобы выйти,", x + 26, y + h * 0.46);
    ctx.fillText("нажми Esc.", x + 26, y + h * 0.46 + w * 0.085);
    // Caret.
    const caretX = x + 26 + ctx.measureText("нажми Esc.").width + 8;
    ctx.fillStyle = "#6638cc";
    ctx.fillRect(caretX, y + h * 0.46 + w * 0.085 - w * 0.04, 4, w * 0.075);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
}

/** Reads a next/font family list from a CSS variable defined on `el` or its ancestors. */
export const fontFamily = (el: Element, cssVar: string, fallback: string) =>
    getComputedStyle(el).getPropertyValue(cssVar).trim() || fallback;
