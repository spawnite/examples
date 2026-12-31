import { setFixedAnisotropy } from "@spawnite/engine";
import {
    CanvasTexture,
    EquirectangularReflectionMapping,
    SRGBColorSpace,
} from "three";
import type { WheelPlace } from "../../views/car/carShadow";
import { hashPair } from "../../arena/coast";
import { lobbyLight } from "../../views/light/lobbyLight";

// The floor reaches the cove 1.5 m behind the item. Keep the same
// colours on both edges, including in the wings of the wide shot.
export const stageWidth = 16;
export const floorDepth = 12;
export const wallHeight = 5;
const sunset = lobbyLight.horizon;
const dusk = lobbyLight.shade;
function surface(width: number, height: number) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("The Shop studio needs a 2D canvas.");
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return { map, pen };
}

/** How many tints' pictures stay drawn: one for each car, and the point
 *  effect's. */
const keptTints = 4;
const kept = new Map<string, Map<string, CanvasTexture>>();

/** A tint's picture, drawn once and kept for its next studio, so opening one
 *  never waits on a canvas. The tint left longest goes first. One still worn
 *  goes to the graphics card again if it draws. */
function keepMap(tint: string, picture: string, draw: () => CanvasTexture) {
    const pictures = kept.get(tint) ?? new Map<string, CanvasTexture>();
    kept.delete(tint);
    kept.set(tint, pictures);
    let map = pictures.get(picture);
    if (!map) {
        map = draw();
        pictures.set(picture, map);
    }
    for (const [oldest, left] of kept) {
        if (kept.size <= keptTints) break;
        for (const each of left.values()) each.dispose();
        kept.delete(oldest);
    }
    return map;
}

/** Lets every picture go, once no page can open the studio. */
export function dropStudioMaps() {
    for (const pictures of kept.values())
        for (const map of pictures.values()) map.dispose();
    kept.clear();
}

function spill(
    pen: CanvasRenderingContext2D,
    color: string,
    x: number,
    y: number,
    width: number,
    height: number,
    strength: number,
    angle = 0,
) {
    pen.save();
    pen.translate(x, y);
    pen.rotate(angle);
    pen.scale(width, height);
    const glow = pen.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, color);
    glow.addColorStop(0.4, color + "65");
    glow.addColorStop(1, color + "00");
    pen.fillStyle = glow;
    pen.globalAlpha = strength;
    pen.fillRect(-1, -1, 2, 2);
    pen.restore();
}

// Coordinates in metres from the cove, up the wall or along the floor.
// A warm band joins the two and fades before the checkout panel.
function groundLine(
    pen: CanvasRenderingContext2D,
    height: number,
    floor: boolean,
) {
    const wash = pen.createLinearGradient(0, 0, 0, height);
    wash.addColorStop(0, "#9a6078");
    wash.addColorStop(0.08, floor ? "#483655" : "#654166");
    wash.addColorStop(0.26, dusk);
    wash.addColorStop(0.62, "#181f40");
    wash.addColorStop(1, "#13172e");
    pen.fillStyle = wash;
    pen.fillRect(-stageWidth / 2, 0, stageWidth, height);
    spill(pen, sunset, -1.1, 0, 3.5, floor ? 1.18 : 0.93, 0.8);
    spill(pen, "#ffcc96", -1.2, 0, 2.1, 0.31, 0.5);
    const edge = pen.createLinearGradient(-4, 0, 3, 0);
    edge.addColorStop(0, "#141932a6");
    edge.addColorStop(0.32, "#17193200");
    edge.addColorStop(0.56, "#17193200");
    edge.addColorStop(0.78, "#171932ca");
    edge.addColorStop(1, "#17193288");
    pen.fillStyle = edge;
    pen.fillRect(-stageWidth / 2, 0, stageWidth, height);
}

/** The sun on the wall, in metres from its middle and up from the cove. The
 *  wall's material cuts its edge, so it is sharp at every screen size. */
export const sunDisc = { x: -1.24, y: 0.49, radius: 0.345 };

/** Half the width of the sun's own picture, in metres, past its edge. */
export const sunReach = 0.37;

/** Dusk behind the item, broken up by thin banks of cloud, which cross the
 *  sun's face too. */
function paintWall(
    pen: CanvasRenderingContext2D,
    tint: string,
    isSun: boolean,
) {
    groundLine(pen, wallHeight, false);
    spill(pen, lobbyLight.zenith, -1.4, 1.45, 4.1, 1.5, 0.48);
    spill(pen, tint, -0.13, 0.93, 2.15, 1.22, 0.46, -0.16);
    spill(pen, tint, 2.95, 0.87, 1.28, 1.22, 0.27);
    spill(pen, "#fe826d", -1.26, 0.51, 1.12, 0.87, 0.73);
    if (isSun) {
        const face = pen.createLinearGradient(0, 0.16, 0, 0.84);
        face.addColorStop(0, "#ec657088");
        face.addColorStop(1, "#ffce93");
        pen.fillStyle = face;
        pen.fillRect(sunDisc.x - 1, sunDisc.y - 1, 2, 2);
    }
    for (let i = 0; i < 17; i++) {
        const x = hashPair(i, 9) * 3.7 - 3;
        const y = 0.26 + hashPair(i, 10) * 0.6;
        spill(
            pen,
            i % 2 ? dusk : sunset,
            x,
            y,
            0.21 + hashPair(i, 12) * 0.63,
            0.01 + hashPair(i, 1) * 0.035,
            0.29,
        );
    }
}

export const wallMap = (tint: string) =>
    keepMap(tint, "wall", () => drawWall(tint));

function drawWall(tint: string) {
    const { map, pen } = surface(1536, 512);
    pen.translate(768, 512);
    pen.scale(1536 / stageWidth, -512 / wallHeight);
    paintWall(pen, tint, false);
    return map;
}

/** The sun's face over its own square of the wall. */
export const sunMap = (tint: string) =>
    keepMap(tint, "sun", () => drawSun(tint));

function drawSun(tint: string) {
    const size = 256;
    const { map, pen } = surface(size, size);
    const scale = size / (2 * sunReach);
    pen.translate(size / 2, size / 2);
    pen.scale(scale, -scale);
    pen.translate(-sunDisc.x, -sunDisc.y);
    paintWall(pen, tint, true);
    return map;
}

/** Brushed lacquer catches the sunset. The lit centre and quiet
 * court markings are in the existing floor map on every setting. */
export const floorMap = (tint: string, isLow: boolean, isEffect: boolean) =>
    keepMap(tint, `floor ${isLow} ${isEffect}`, () =>
        drawFloor(tint, isLow, isEffect),
    );

function drawFloor(tint: string, isLow: boolean, isEffect: boolean) {
    const { map, pen } = surface(1536, 1024);
    pen.translate(768, 0);
    pen.scale(1536 / stageWidth, 1024 / floorDepth);
    groundLine(pen, floorDepth, true);
    spill(pen, sunset, -1.54, 0.77, 0.42, 2.55, 0.42, -0.39);
    spill(pen, tint, 0, 1.55, 2.7, 2.05, 0.36);
    if (isEffect) {
        spill(pen, tint, 0, 1.5, 1.05, 1.32, 0.56);
        spill(pen, "#ffd4bf", 0, 1.54, 0.31, 0.33, 0.78);
    } else {
        spill(pen, "#ccd7ee", 0, 1.5, 1.55, 1.55, isLow ? 0.79 : 0.58);
        pen.fillStyle = "#b3b8cb33";
        pen.beginPath();
        pen.arc(0, 1.5, 1.1, 0, 2 * Math.PI);
        pen.fill();
        pen.strokeStyle = "#ffe1b277";
        pen.lineWidth = 0.014;
        pen.stroke();
        pen.beginPath();
        pen.arc(0, 1.5, 1.145, 0, 2 * Math.PI);
        pen.strokeStyle = "#161d4677";
        pen.stroke();
    }
    for (let i = 0; i < 2800; i++) {
        pen.fillStyle = i % 2 ? "#1214320c" : "#fff2da0c";
        pen.fillRect(
            hashPair(i, 0) * 9 - 4.5,
            hashPair(i, 1) * 5,
            hashPair(i, 2) * 0.29,
            0.012,
        );
    }
    return map;
}

export function contactMap(
    hubs: readonly WheelPlace[],
    tint: string,
    isLow: boolean,
) {
    const { map, pen } = surface(512, 512);
    pen.translate(256, 256);
    pen.scale(256, 256);
    spill(pen, "#02010a", 0, 0, 0.8, 0.96, 1);
    spill(pen, "#000000", 0, 0, 0.57, 0.78, 0.94);
    for (const { x, z } of hubs) {
        if (isLow) spill(pen, tint, x * 1.13, z, 0.22, 0.33, 0.48);
        spill(pen, "#000000", x, z, 0.23, 0.27, 1);
        spill(pen, "#000000", x, z, 0.139, 0.18, 1);
    }
    // ponytail: keep the floor shadow at 0.2.5's rate until the studio
    // can mark it as decoration.
    return setFixedAnisotropy(map, 1);
}

/** Broad sky and softbox highlights travel over the panels as the car turns. */
export const studioMap = (tint: string) =>
    keepMap(tint, "sky", () => drawSky(tint));

function drawSky(tint: string) {
    const { map, pen } = surface(512, 256);
    pen.fillStyle = dusk;
    pen.fillRect(0, 0, 512, 256);
    pen.globalCompositeOperation = "lighter";
    spill(pen, tint, 126, 113, 121, 62, 0.95);
    spill(pen, "#c4d4ff", 376, 85, 140, 86, 0.5);
    pen.fillStyle = "#fff5e7";
    pen.fillRect(283, 69, 130, 23);
    pen.fillRect(23, 89, 106, 11);
    pen.fillRect(186, 104, 46, 7);
    pen.fillRect(201, 30, 112, 14);
    pen.fillRect(406, 112, 90, 6);

    spill(pen, sunset, 246, 130, 244, 18, 0.8);
    spill(pen, tint, 405, 102, 94, 22, 0.86);
    map.mapping = EquirectangularReflectionMapping;
    return map;
}
