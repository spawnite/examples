import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace } from "three";

/** `text` painted in `colour` on clear, as wide as its board, its size
 *  shrunk to fit a long text, or null in a headless scene, a test's or a
 *  room's, which has no page to paint on. */
export function paintLettering(text: string, colour: string) {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 160;
    const paint = canvas.getContext("2d");
    if (!paint) return null;
    let size = 96;
    const font = (px: number) =>
        `800 ${px}px "Baloo 2", ui-rounded, "Nunito", system-ui, sans-serif`;
    paint.font = font(size);
    while (size > 28 && paint.measureText(text).width > 480) {
        size -= 4;
        paint.font = font(size);
    }
    paint.fillStyle = colour;
    paint.textAlign = "center";
    paint.textBaseline = "middle";
    paint.fillText(text, 256, 84);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return new MeshStandardMaterial({
        map: texture,
        transparent: true,
        roughness: 1,
    });
}
