import { QualityLevel, useActiveQualityLevel } from "@spawnite/engine";
import { useEffect, useMemo } from "react";
import {
    BufferGeometry,
    CanvasTexture,
    Color,
    DoubleSide,
    Float32BufferAttribute,
    SRGBColorSpace,
} from "three";
import { shadeCloth } from "../light/beachBake";
import { matchLight } from "../light/matchLight";
import { lobbyLight } from "../light/lobbyLight";
import { FestivalFlags } from "./FestivalFlags";
import type { measureEndStands } from "../court/standLayout";

type Stand = ReturnType<typeof measureEndStands>;
type Point = [x: number, y: number, z: number];

/** Deck braces and canopy ties meet on the same posts. */
export function placePavilion(stand: Stand) {
    const lip = stand.front + 1.2;
    const post = Math.min(0.32, (stand.total / 9) * 0.19);
    const edge = (stand.total - post) / 2;
    const flight = Math.min(6.9, stand.total * 0.29);
    const landing = Math.min(1.85, stand.total * 0.1);
    const top = stand.total / 2 - flight;
    const inner = edge / 3;
    return {
        flight,
        turn: top - landing,
        braceSpan: Math.min(2.1, (edge - inner) * 0.28),
        bar: stand.outerBlocks.top + 1.35,
        post,
        edge,
        inner,
        front: lip + 0.19,
        lip,
        wall: lip + 1.95,
        seatsStart: lip + 1.16,
    };
}

// A painted board on the back wall, clear of the highest heads.
export function placeSign(stand: Stand) {
    const width = Math.min(7.2, stand.total * 0.32);
    return {
        x: stand.back - 0.025,
        y: stand.middle.top + 1.42,
        z: 0,
        width,
        height: width * 0.26,
    };
}

/** Both ends in play, the far stand at home. The canopies twist between the high and low
 * corners, with the cloth pulled in between tie points. Color the folds
 * and the turned hems once, with the sea side catching the sun. */
export function buildFestivalRig(stand: Stand, low: boolean) {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const tint = new Color();
    function addVertex(point: Point, color: string, brightness = 1) {
        const index = positions.length / 3;
        positions.push(...point);
        tint.set(color)
            .multiplyScalar(brightness)
            .toArray(colors, 3 * index);
        return index;
    }
    function addPanel({
        x,
        z,
        bottom,
        top,
        width,
        color,
    }: {
        x: number;
        z: number;
        bottom: number;
        top: number;
        width: number;
        color: string;
    }) {
        const i = addVertex([x, bottom, z - width / 2], color, 0.68);
        addVertex([x, bottom, z + width / 2], color, 0.48);
        addVertex([x, top, z + width / 2], color);
        addVertex([x, top, z - width / 2], color, 1.4);
        indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    const { edge, inner, front, bar, braceSpan } = placePavilion(stand);
    const roof = stand.middle.top + 4.2;
    const bays = [-edge, -inner, inner, edge];
    const knots = bays.map((z, index) => {
        const outer = index === 0 || index === 3;
        const shoulder = outer ? -1.7 : 0;
        const twist = index % 2 === 0 ? -1.1 : 1.1;
        const near = roof + shoulder + twist;
        const far = roof + shoulder - twist;
        const back = (outer ? stand.outerBlocks.wall : stand.back) + 0.16;
        for (const [x, y] of [
            [front, near],
            [back, far],
        ] as const) {
            // Square posts with a brass collar over the sewn corner.
            for (const [height, radius, color] of [
                [y, 0.15, "#865139"],
                [y + 0.23, 0.18, "#c08d57"],
            ] as const) {
                const bottom = height === y ? stand.railTop + 0.02 : y;
                const first = positions.length / 3;
                for (const [dx, dz, gain] of [
                    [-1, -1, 1.35],
                    [-1, 1, 0.9],
                    [1, 1, 0.36],
                    [1, -1, 0.7],
                ] as const) {
                    addVertex(
                        [x + dx * radius, bottom, z + dz * radius],
                        color,
                        gain * 0.54,
                    );
                    addVertex(
                        [x + dx * radius, height, z + dz * radius],
                        color,
                        gain,
                    );
                }
                if (height > y)
                    indices.push(
                        first + 1,
                        first + 3,
                        first + 5,
                        first + 1,
                        first + 5,
                        first + 7,
                    );
                for (let corner = 0; corner < 4; corner++) {
                    const a = first + corner * 2;
                    const b = first + ((corner + 1) % 4) * 2;
                    indices.push(a, b, b + 1, a, b + 1, a + 1);
                }
            }
        }
        return { z, near, far, back };
    });
    const distant = indices.slice();
    const sag: number[] = [];
    const hems: boolean[] = [];
    const startCloth = positions.length / 3;
    const along = low ? 18 : 28;
    const across = low ? 10 : 16;
    // Give each hem its own narrow strip, including on the coarse
    // grid. Without it the border bleeds a whole panel into the sail.
    function clothFraction(index: number, count: number) {
        if (index === 0 || index === count) return index / count;
        const seam = low ? 2 : 1;
        const t = (index - seam) / (count - 2 * seam);
        if (t < 0 || t > 1) return index < seam ? 0.007 : 0.993;
        return 0.014 + 0.972 * t;
    }
    for (const [bay, color] of ["#057fc3", "#ff4810", "#046bb6"].entries()) {
        const a = knots[bay];
        const b = knots[bay + 1];
        if (!a || !b) continue;
        for (let j = 0; j <= across; j++) {
            const v = clothFraction(j, across);
            const left = a.near + (a.far - a.near) * v;
            const right = b.near + (b.far - b.near) * v;
            for (let k = 0; k <= along; k++) {
                const u = clothFraction(k, along);
                const back = a.back + (b.back - a.back) * u;
                const pull = 4 * u * (1 - u);
                const x = front + (back - front) * v + pull * (0.6 - 1.2 * v);
                const z =
                    a.z + (b.z - a.z) * u + 4 * v * (1 - v) * (0.6 - 1.2 * u);
                const tuck = 0.11 * Math.sin(31 * u + 3 * v) * (1 - pull);
                const drop = 0.68 * pull + 1.9 * v * (1 - v);
                sag.push(drop);
                const y = left + (right - left) * u - drop + tuck;
                const hem = j === 0 || j === across || k === 0 || k === along;
                hems.push(hem);
                const i = addVertex(
                    [x, y, z],
                    hem ? "#ffe1ad" : color,
                    hem ? 0.58 : 1,
                );
                // The Low court can span two panels with one pair of
                // triangles. Keep the same seams, tie points and hems.
                function span(into: number[], stride: number) {
                    const above = i - stride * (along + 1);
                    into.push(
                        above - stride,
                        above,
                        i,
                        above - stride,
                        i,
                        i - stride,
                    );
                }
                if (j && k) {
                    span(indices, 1);
                    if (!(j % 2 || k % 2)) span(distant, 2);
                }
            }
        }
    }
    const endCloth = positions.length / 3;
    const afterSails = indices.length;
    // Short lines of pennants on the outside bays, clear of the sign.
    for (const side of [-1, 1]) {
        // Tie the cord to the underside of the beam inside both braces.
        const x = front + 0.19;
        const inset = braceSpan + 0.12;
        const start = side * (inner + inset);
        const step = (side * (edge - inset) - start) / 10;
        const height = (n: number) => bar - 0.64 + 0.02 * (n - 5) ** 2;
        const pennants = ["#ff6430", "#ffcf41", "#0db8ec", "#fff4cf"];
        for (let n = 0; n <= 10; n++) {
            const z = start + n * step;
            const y = height(n);
            const i = addVertex([x, y, z], "#583839");
            addVertex([x, y + 0.05, z], "#e7994d");
            if (n < 10) indices.push(i, i + 1, i + 2, i + 1, i + 2, i + 3);
        }
        for (const [n, color] of [...pennants, ...pennants].entries()) {
            const z = start + (n + 1.5) * step;
            const i = addVertex(
                [x, height(n + 1.2), z - step * 0.3],
                color,
                1.4,
            );
            addVertex([x, height(n + 1.8), z + step * 0.3], color);
            addVertex([x - 0.15, height(n + 1.5) - 0.61, z + 0.12], color, 0.6);
            indices.push(i, i + 1, i + 2);
        }
    }
    // Fasten a narrow strip of cloth flush to each corner post.
    const flagsStart = positions.length / 3;
    if (stand.total >= 18)
        for (const side of [-1, 1]) {
            const z = side * edge;
            const x = front - 0.16;
            const y = stand.railTop + 0.35;
            addPanel({
                x,
                z,
                bottom: y,
                top: y + 3.1,
                width: 0.29,
                color: side < 0 ? "#327e8d" : "#ac5947",
            });
            for (const rise of [2.36, 2.53])
                addPanel({
                    x: x - 0.01,
                    z,
                    bottom: y + rise,
                    top: y + rise + 0.08,
                    width: 0.29,
                    color: "#d3ad7c",
                });
        }
    const flagsEnd = positions.length / 3;
    const { x, y, z, width, height } = placeSign(stand);
    const signStart = positions.length / 3;
    const half = height / 2;
    const frame = 0.105;
    for (const side of [-1, 1]) {
        addPanel({
            x,
            z: z + side * width * 0.38,
            bottom: stand.middle.top - 0.3,
            top: y,
            width: 0.19,
            color: "#684a36",
        });
        addPanel({
            x,
            z: z + (side * (width + frame)) / 2,
            bottom: y - half,
            top: y + half,
            width: frame,
            color: "#81563a",
        });
        const rail = y + side * (half + frame / 2);
        addPanel({
            x,
            z,
            bottom: rail - frame / 2,
            top: rail + frame / 2,
            width: width + frame * 2,
            color: side < 0 ? "#674633" : "#976940",
        });
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    // Keep the night fabric on the same vertices. The folds catch
    // overhead fill equally at either end, without the lobby's sun.
    geometry.computeVertexNormals();
    const normal = geometry.getAttribute("normal");
    const night = new Float32BufferAttribute(colors, 3);
    for (let i = 0; i < night.count; i++) {
        const cloth = i >= startCloth && i < endCloth;
        const banner = i >= flagsStart && i < flagsEnd;
        const fill = cloth
            ? 0.07 + 0.16 * Math.abs(normal.getY(i))
            : banner
              ? 0.3
              : 0.16;
        night.setXYZ(
            i,
            0.023 + Math.min(0.21, night.getX(i) * fill),
            0.027 + Math.min(0.19, night.getY(i) * fill),
            0.056 + Math.min(0.18, night.getZ(i) * fill * 1.3),
        );
    }
    // Keep the timber frame equally dim at Home and in play.
    const day = geometry.getAttribute("color");
    for (let i = signStart; i < night.count; i++) {
        for (const channel of [0, 1, 2] as const) {
            const paint = Math.min(0.24, day.getComponent(i, channel));
            day.setComponent(i, channel, paint);
            night.setComponent(i, channel, paint);
        }
    }
    geometry.deleteAttribute("normal");
    shadeCloth(geometry, startCloth, endCloth, "canopy");
    // The wheel end wears ocean blue and the lighthouse end wears
    // orange. Share every vertex and triangle, changing only the dye.
    const orange = night.clone();
    if (matchLight.sunlit) {
        const ocean = new Color("#279eee");
        const sunset = new Color("#ff6326");
        const binding = new Color("#ffe1ad");
        const [sx, sy, sz] = lobbyLight.sun.direction;
        for (let i = startCloth; i < endCloth; i++) {
            // The low evening sun reaches the weave from either side.
            const facing = Math.abs(
                normal.getX(i) * sx + normal.getY(i) * sy + normal.getZ(i) * sz,
            );
            // Thin cloth admits the most light along its taut, sunward edges.
            const gradient =
                1.04 +
                0.32 * facing * facing -
                0.48 * (sag[i - startCloth] ?? 0);
            const warmth = facing * facing * 0.075;
            const hem = hems[i - startCloth];
            const through = gradient * (0.19 + 0.13 * facing);
            for (const c of [0, 1, 2] as const) {
                const reflected = day.getComponent(i, c);
                const sun =
                    (warmth * lobbyLight.sun.linear[c]) / lobbyLight.sun.gain;
                day.setComponent(
                    i,
                    c,
                    Math.min(1.21, gradient * reflected * (1 + sun)),
                );
                const channel = (["r", "g", "b"] as const)[c];
                const tint = (dye: Color) =>
                    Math.min(
                        0.24,
                        through * (hem ? binding : dye)[channel] +
                            gradient * (0.05 * lobbyLight.sky.linear[c] + sun),
                    );
                night.setComponent(i, c, tint(ocean));
                orange.setComponent(i, c, tint(sunset));
            }
        }
    }
    const play = new BufferGeometry();
    play.setAttribute("position", geometry.getAttribute("position"));
    play.setAttribute("color", night);
    play.setIndex(
        low ? distant.concat(indices.slice(afterSails)) : geometry.index,
    );
    const opposite = new BufferGeometry();
    opposite.setAttribute("position", play.getAttribute("position"));
    opposite.setAttribute("color", orange);
    opposite.setIndex(play.index);
    return { home: geometry, play, opposite };
}

/** Weathered planks with the same dark painted mark from every camera. */
function paintSign() {
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 94;
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("The grandstand sign needs a 2D canvas.");
    // Match the board aspect so the mip levels keep the painted edges sharp.
    pen.scale(canvas.width / 256, canvas.height / 144);
    for (const [row, paint] of [
        "#7e7261",
        "#786d60",
        "#827664",
        "#7a6e5c",
    ].entries()) {
        pen.fillStyle = paint;
        pen.fillRect(0, row * 36, 256, 36);
        pen.fillStyle = "#625440";
        pen.fillRect(0, row * 36, 256, 2);
    }
    // Flecks weather the boards underneath the painted mark.
    for (let i = 0; i < 196; i++) {
        pen.fillStyle =
            i % 2 ? "rgba(71, 48, 33, 0.08)" : "rgba(154, 139, 115, 0.24)";
        pen.fillRect(
            ((i * 73) % 263) - 12,
            (i * i * 7 + i * 19) % 143,
            3 + ((i * 37) % 44),
            1,
        );
    }
    pen.fillStyle = "#422b24";
    for (const x of [74, 112, 150]) {
        pen.beginPath();
        pen.moveTo(x, 110);
        pen.lineTo(x + 23, 34);
        pen.lineTo(x + 45, 34);
        pen.lineTo(x + 22, 110);
        pen.fill();
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return map;
}

export function FestivalRig({
    stand,
    lobby,
}: {
    stand: Stand;
    lobby: boolean;
}) {
    const level = useActiveQualityLevel();
    const low = level === QualityLevel.Low || level === QualityLevel.Minimum;
    const { home, play, opposite } = useMemo(
        () => buildFestivalRig(stand, low),
        [stand, low],
    );
    useEffect(() => () => play.dispose(), [play]);
    useEffect(() => () => opposite.dispose(), [opposite]);
    const map = useMemo(() => paintSign(), []);
    useEffect(() => () => home.dispose(), [home]);
    useEffect(() => () => map.dispose(), [map]);
    const { x, y, z, width, height } = placeSign(stand);
    const renderCanopy = (geometry: BufferGeometry) => (
        <mesh geometry={geometry}>
            <meshBasicMaterial
                vertexColors
                side={DoubleSide}
                fog={false}
                toneMapped={false}
            />
        </mesh>
    );
    const display = (
        <mesh position={[x - 0.04, y, z]} rotation={[0, -Math.PI / 2, 0]}>
            <planeGeometry args={[width, height]} />
            <meshBasicMaterial map={map} fog={false} toneMapped={false} />
        </mesh>
    );
    return (
        <>
            {renderCanopy(lobby ? home : play)}
            {display}
            {!lobby && (
                <group rotation-y={Math.PI}>
                    {renderCanopy(opposite)}
                    {display}
                </group>
            )}
            <FestivalFlags distant={!lobby && low} />
        </>
    );
}
