import { useFrame, useThree } from "@react-three/fiber";
import {
    PointLight,
    setFixedAnisotropy,
    useQuery,
    type PointLightObject,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import {
    BufferGeometry,
    CanvasTexture,
    Float32BufferAttribute,
    MeshBasicMaterial,
    MultiplyBlending,
    type Texture,
    SRGBColorSpace,
} from "three";
import { ease, hashPair } from "../../arena/coast";
import { CarTrait } from "../../car/car";
import { frontAxle, makeCarShade, wheelPath } from "../car/wheelPath";
import {
    deckHeight,
    localDeck,
    readDeckPresence,
    readLineup,
    type StageSlot,
} from "./lobbyStage";

// The upper band holds the lights. The rest follows the grain of
// ten boards. Dry streaks run through the sun-bleached timber.
function paintBoards() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#251817";
    pen.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 10; row++) {
        const top = 32 + row * 48;
        const light = 49 + 16 * hashPair(row, 3);
        const wood = `hsl(24 35% ${light}%)`;
        pen.fillStyle = wood;
        pen.fillRect(0, top, 512, 46);
        for (let stroke = 0; stroke < 180; stroke++) {
            const x = hashPair(row, stroke) * 590 - 78;
            const y = top + hashPair(row + 21, stroke) * 44;
            pen.fillStyle = stroke % 2 ? "#461a0d38" : "#ffdfa437";
            pen.fillRect(x, y, 9 + hashPair(row + 8, stroke) * 76, 1.6);
        }
        pen.fillStyle = "#ffdfad";
        pen.fillRect(0, top, 512, 1);
        pen.fillStyle = "#67402e";
        pen.fillRect(0, top + 45, 512, 1);
        const depth = (row + 0.5) / 5 - 1;
        const span = 222 * Math.sqrt(1 - depth * depth);
        for (const end of [256 - span, 256 + span]) {
            for (const offset of [12, 33]) {
                pen.fillStyle = "#442313";
                pen.fillRect(end - 2, top + offset, 4, 5);
                pen.fillStyle = "#ecc194";
                pen.fillRect(end - 1, top + offset + 2, 2, 2);
            }
        }
    }
    // Wrap the binding separately so the plank gaps end at the rim.
    pen.fillStyle = "#a97250";
    pen.fillRect(0, 16, 512, 16);
    for (let index = 0; index < 256; index++) {
        pen.fillStyle = index % 2 ? "#ffcd8c44" : "#52271850";
        pen.fillRect(index * 2, 16 + 15 * hashPair(41, index), 15, 1);
    }
    pen.fillStyle = "#fff6da";
    pen.fillRect(0, 0, 512, 14);
    pen.fillStyle = "#563322";
    for (let joint = 0; joint < 16; joint++)
        pen.fillRect(joint * 32, 16, 1, 16);
    const tile = new CanvasTexture(canvas);
    tile.colorSpace = SRGBColorSpace;
    // ponytail: keep the fading deck at 0.2.5's rate until the bays
    // can mark it as decoration.
    setFixedAnisotropy(tile, 8);
    return tile;
}

// Keep the lamp pools on the same oval as the timber.
const friendDeck = { width: 0.48, length: 0.76 };
const segments = 80;
const columns = 18;
const plankProfile = [
    // Distance across a board, height and light reaching the bevel.
    [0, 0.019, 0.18],
    [0.05, deckHeight, 1.22],
    [0.35, deckHeight, 1],
    [0.65, deckHeight, 1],
    [0.956, deckHeight, 0.95],
    [0.985, 0.019, 0.24],
    [1, 0.019, 0.18],
] as const;
const rimProfile = [
    // Radius, height and light. The two coincident pairs bound the
    // lamp strip, which has its own coordinates in the board texture.
    [0.96, 0.015, 0.18],
    [0.976, 0.025, 1.6],
    [0.994, 0.023, 0.68],
    [1, 0.019, 0.24],
    [1, 0.019, 0],
    [0.998, 0.005, 0],
    [0.998, 0.005, 0.12],
    [1, -0.042, 0.045],
] as const;

/** The tire contacts block skylight even in the body's shadow. */
function readContact(x: number, z: number) {
    const tire = Math.hypot(
        (Math.abs(x) - frontAxle.halfSpan) / 0.08,
        Math.min(Math.abs(z + frontAxle.ahead), Math.abs(z - 0.3375)) / 0.13,
    );
    const chassis = Math.hypot(x / 0.53, (z + 0.08) / 0.72);
    return (
        (1 - 0.95 * ease(1.8, 0.35, tire)) * (1 - 0.53 * ease(1, 0.28, chassis))
    );
}

/** Each deck gets a separate shadow from the same sun as the beach.
 * All the boards, edges and lamps go into a single draw. */
export function buildParkingBays(
    slots: readonly StageSlot[],
    occupied: number,
) {
    const positions: number[] = [];
    const colors: number[] = [];
    const coordinates: number[] = [];
    const indices: number[] = [];

    function joinRow(stride: number) {
        const current = positions.length / 3 - 1;
        const previous = current - stride;
        indices.push(
            previous - 1,
            current,
            current - 1,
            previous - 1,
            previous,
            current,
        );
    }

    for (const [index, slot] of slots.entries()) {
        const yaw = (slot.yawDegrees * Math.PI) / 180;
        const cosine = Math.cos(yaw);
        const sine = Math.sin(yaw);
        const shade = index < occupied ? makeCarShade(slot.yawDegrees) : null;
        const { width, length } = index === 0 ? localDeck : friendDeck;

        // Cut the planks across the view. Keep the grain at the same
        // scale where the oval narrows at the front and back.
        const grain = yaw - 0.18;
        const side = Math.sin(grain);
        const forward = Math.cos(grain);
        for (let board = 0; board < 10; board++) {
            for (const [fraction, height, bevel] of plankProfile) {
                const depth = (board + fraction) / 10;
                const along = (depth * 2 - 1) * 0.978;
                const span = Math.sqrt(0.978 ** 2 - along ** 2);
                for (let column = 0; column <= columns; column++) {
                    const across = ((2 * column) / columns - 1) * span;
                    const x = width * (along * forward - across * side);
                    const z =
                        length * (along * side + across * forward) - 0.085;
                    positions.push(
                        slot.x + x * cosine + z * sine,
                        height,
                        slot.z - x * sine + z * cosine,
                    );
                    coordinates.push(0.5 + across * 0.5, (depth * 480) / 512);
                    const shadow = shade?.(x, z, height) ?? 0;
                    const sun = (1 - shadow) * (1.3 - 0.85 * across);
                    const gain = bevel * (shade ? readContact(x, z) : 1);
                    colors.push(
                        (0.55 + 2.3 * sun) * gain,
                        (0.61 + 1.4 * sun) * gain,
                        (0.79 + 0.83 * sun) * gain,
                    );
                    if (column > 0 && fraction > 0) joinRow(columns + 1);
                }
            }
        }
        // Duplicate the seam to wrap the binding. At each wheel track
        // the outer lip slopes down to the sand like a curb cut.
        for (const [rim, [radius, height, gain]] of rimProfile.entries()) {
            for (let step = 0; step <= segments; step++) {
                const angle = (step * Math.PI * 2) / segments;
                const x = width * radius * Math.cos(angle);
                const z = length * radius * Math.sin(angle) - 0.085;
                const along = x * cosine + z * sine;
                const across = z * cosine - x * sine;
                const ramp = index === 0 ? readRamp(x, z) : 0;
                const rise =
                    height -
                    ramp * ease(0.96, 1, radius) * Math.max(0, height - 0.003);
                positions.push(slot.x + along, rise, slot.z + across);
                if (gain === 0) {
                    coordinates.push(step / segments, 1 - 7 / 512);
                    colors.push(7.8, 3.15, 0.94);
                } else {
                    coordinates.push(
                        step / segments,
                        1 - (18 + rim * 1.6) / 512,
                    );
                    const sun = gain * (1.3 - 0.85 * across);
                    colors.push(sun * 2.2, sun * 1.3, sun * 0.75);
                }
                if (step > 0 && rim > 0 && rim !== 4 && rim !== 6)
                    joinRow(segments + 1);
            }
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(coordinates, 2));
    geometry.setIndex(indices);
    return geometry;
}

function readRamp(x: number, z: number) {
    if (z > -0.55) return 0;
    const offset = Math.abs(wheelPath(x, -z).side);
    return 0.78 * ease(0.23, 0.08, Math.abs(offset - frontAxle.halfSpan));
}

// Multiply the light already on the sand so the grain and tire tracks
// stay sharp. The lip shadows the first centimeter below the strip.
const spillProfile = [
    // Radius, ridge height, red, green and blue gain.
    [0.998, 0, 0.24, 0.19, 0.15],
    [1.009, 0.4, 0.65, 0.48, 0.38],
    [1.029, 1, 4.8, 2.45, 1.08],
    [1.061, 0.4, 2.25, 1.52, 1.03],
    [1.105, 0, 1, 1, 1],
] as const;
function buildSpill(slots: readonly StageSlot[]) {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    for (const [index, slot] of slots.entries()) {
        const yaw = (slot.yawDegrees * Math.PI) / 180;
        const { width, length } = index === 0 ? localDeck : friendDeck;
        // At the distant spots, bank less sand against the lamp so
        // the whole strip still shows from the low angle.
        const bank = index === 0 ? 1 : 0.45;
        const start = positions.length / 3;
        for (let step = 0; step < segments; step++) {
            const angle = (step * Math.PI * 2) / segments;
            const drift =
                hashPair(step, 37) * 0.004 + 0.004 * Math.cos(angle * 6);
            for (const [radius, ridge, red, green, blue] of spillProfile) {
                const x = width * radius * Math.cos(angle);
                const z = length * radius * Math.sin(angle) - 0.085;
                const ramp = index === 0 ? readRamp(x, z) : 0;
                positions.push(
                    slot.x + x * Math.cos(yaw) + z * Math.sin(yaw),
                    (0.008 + ridge * (0.003 + drift)) * bank * (1 - ramp),
                    slot.z - x * Math.sin(yaw) + z * Math.cos(yaw),
                );
                colors.push(
                    red + (1 - red) * ramp,
                    green + (1 - green) * ramp,
                    blue + (1 - blue) * ramp,
                );
            }
            const here = start + step * spillProfile.length;
            const next = start + ((step + 1) % segments) * spillProfile.length;
            for (let band = 0; band < spillProfile.length - 1; band++) {
                const a = here + band;
                const b = next + band;
                indices.push(a, b, b + 1, a, b + 1, a + 1);
            }
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    return geometry;
}

export function createBayMaterials(map: Texture | null) {
    const boards = new MeshBasicMaterial({
        map,
        vertexColors: true,
        transparent: true,
        fog: false,
    });
    const spill = new MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: MultiplyBlending,
        premultipliedAlpha: true,
        toneMapped: false,
        depthWrite: false,
        fog: false,
    });
    return {
        boards,
        spill,
        updateForCamera(eyeX: number) {
            const opacity = readDeckPresence(eyeX);
            boards.opacity = spill.opacity = opacity;
            boards.visible = spill.visible = opacity > 0;
        },
        dispose() {
            boards.dispose();
            spill.dispose();
        },
    };
}

interface ParkingBaysProps {
    solo: boolean;
}

export default function ParkingBays({ solo }: ParkingBaysProps) {
    const count = useQuery(CarTrait).length;
    const slots = useThree(({ size }) =>
        readLineup(4, size.width / size.height),
    );
    const occupied = solo ? 1 : Math.max(1, count);
    const geometry = useMemo(
        () => buildParkingBays(slots, occupied),
        [slots, occupied],
    );
    const spill = useMemo(() => buildSpill(slots), [slots]);
    useEffect(() => () => spill.dispose(), [spill]);
    const map = useMemo(() => paintBoards(), []);
    const materials = useMemo(() => createBayMaterials(map), [map]);
    const lamps = useRef<(PointLightObject | null)[]>([]);
    useFrame(({ camera }) => {
        materials.updateForCamera(camera.position.x);
        for (const lamp of lamps.current)
            if (lamp) lamp.intensity = 0.55 * materials.boards.opacity;
    });
    useEffect(() => () => materials.dispose(), [materials]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    useEffect(() => () => map.dispose(), [map]);
    return (
        <>
            {slots.slice(0, occupied).map((slot, index) => (
                <PointLight
                    key={slot.x}
                    ref={(lamp) => {
                        lamps.current[index] = lamp;
                    }}
                    position={[slot.x - 0.53, 0.02, slot.z + 0.22]}
                    color="#ffb467"
                    intensity={0.55}
                    distance={1.25}
                    priority={12}
                />
            ))}
            <mesh
                name="parking bays"
                geometry={geometry}
                material={materials.boards}
                renderOrder={-1}
            />
            <mesh
                name="deck lights on the sand"
                geometry={spill}
                material={materials.spill}
            />
        </>
    );
}
