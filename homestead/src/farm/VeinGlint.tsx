import { Billboard } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import {
    useLookDaylight,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { useMemo, useRef } from "react";
import { Color, type Group } from "three";
import { measureOutsideDaylight } from "../kits/diorama-village";
import {
    GlowPool,
    useGlowMaterial,
} from "../kits/diorama-village/objects/glow";
import { galleryWestStair, readRoomPoint } from "../maps/mineInsidePlaces";
import { isVeinWhole } from "./mineInside";
import { MineRoom } from "./mineRooms";

//  An upright phone frames about 4.6 m across, so from the foot of the
//  gallery's west stair the vein, 4 m east and 7 m north, is out of
//  frame until the climb. While it stands whole, its gems throw their
//  light down the stair to its foot, bright while the shaft of daylight
//  strikes them and fainter by night in the clusters' light, so the
//  player reads from the foot whether the climb pays. Spent, the stair keeps only the clusters' violet. The
//  light lies on the treads, which stay clear in the frame where the
//  farmer and the boulder hide the foot's floor.
export const veinGlintProportions = {
    /** The pools' size across and along on a tread, and on the floor at
     *  the foot, which stands a little east of the farmer there. */
    treadPool: [1.9, 0.95] as const,
    footPool: { size: [1.6, 1.1] as const, east: 0.4 },
    poolColor: "#ffc66e",
    /** Each glint: metres east of the stair's west column's middle and
     *  south of its cell's middle, on the floor (null) or a tread. */
    glints: [
        { tread: 0, east: -0.1, south: 0.2 },
        { tread: 0, east: 1, south: -0.2 },
        { tread: 1, east: 0.3, south: 0.2 },
        { tread: 1, east: 0.9, south: -0.2 },
        { tread: null, east: 1.2, south: 0.2 },
    ],
    /** Metres over the stone a pool and a glint stand, clear of it. */
    poolLift: 0.04,
    glintLift: 0.09,
    glintColors: ["#ffe2a0", "#e7b6ff"],
    /** A glint's size across at its brightest. */
    glintSize: 0.32,
    /** Twinkles a second, each glint on its own phase. */
    twinkleRate: 0.9,
    /** The light's gain by day, under the shaft, and by night. */
    gain: { day: 1.6, night: 0.8 },
};

/** Where the light lies, read from the stair in the place table, so a
 *  move of the stair there moves it too. */
function readStairLight() {
    const { treadPool, footPool, glints, poolLift, glintLift } =
        veinGlintProportions;
    const { foot, treads } = galleryWestStair;
    const [west, floor, footRow] = readRoomPoint(MineRoom.Gallery, foot);
    //  The middle of the stair's two columns.
    const middle = west + 0.5;
    const readTread = (index: number | null) => {
        const tread = index === null ? null : treads[index];
        const row = tread
            ? readRoomPoint(MineRoom.Gallery, [foot[0], tread.row])[2]
            : footRow;
        return { row, top: floor + (tread?.rise ?? 0) };
    };
    const pools = [
        ...treads.map((_, index) => {
            const { row, top } = readTread(index);
            return {
                position: [middle, top + poolLift, row] as Position,
                size: treadPool,
            };
        }),
        {
            position: [
                middle + footPool.east,
                floor + poolLift,
                footRow,
            ] as Position,
            size: footPool.size,
        },
    ];
    const glintPlaces = glints.map(({ tread, east, south }) => {
        const { row, top } = readTread(tread);
        return [west + east, top + glintLift, row + south] as Position;
    });
    return { pools, glints: glintPlaces };
}

const stairLight = readStairLight();

/** The glints' twinkle at `seconds`: a short flash and a long rest, from
 *  0 to 1. */
const measureTwinkle = (seconds: number, phase: number) =>
    Math.max(
        0,
        Math.sin(
            (seconds * veinGlintProportions.twinkleRate + phase) * 2 * Math.PI,
        ),
    ) ** 3;

function GlintSpill() {
    const { poolColor, glintColors, glintSize, gain } = veinGlintProportions;
    const { pools, glints } = stairLight;
    const daylight = useLookDaylight();
    const poolMaterial = useGlowMaterial(poolColor, 1);
    const glintMaterials = [
        useGlowMaterial(glintColors[0], 1),
        useGlowMaterial(glintColors[1], 1),
    ];
    const bases = useMemo(
        () => [poolColor, ...glintColors].map((color) => new Color(color)),
        [poolColor, glintColors],
    );
    const glintRefs = useRef<(Group | null)[]>([]);
    useFrame(({ clock }) => {
        const share = measureOutsideDaylight(daylight.hour);
        const level = gain.night + (gain.day - gain.night) * share;
        poolMaterial.color.copy(bases[0]).multiplyScalar(level);
        glintMaterials.forEach((material, index) =>
            material.color.copy(bases[index + 1]).multiplyScalar(level * 1.6),
        );
        glintRefs.current.forEach((glint, index) => {
            const size =
                glintSize *
                (0.25 + 0.75 * measureTwinkle(clock.elapsedTime, index * 0.37));
            glint?.scale.setScalar(size);
        });
    });
    return (
        <>
            {pools.map(({ position, size }) => (
                <GlowPool
                    key={position.join()}
                    position={position}
                    size={size}
                    material={poolMaterial}
                />
            ))}
            {glints.map((position, index) => (
                <Billboard
                    key={position.join()}
                    position={position}
                    ref={(glint) => {
                        glintRefs.current[index] = glint;
                    }}
                >
                    <mesh material={glintMaterials[index % 2]} renderOrder={1}>
                        <planeGeometry args={[1, 1]} />
                    </mesh>
                </Billboard>
            ))}
        </>
    );
}

/** The light the gallery's whole vein throws down its west stair to the
 *  foot, gone while the vein is spent. */
export function VeinGlint() {
    const world = useWorld();
    const isWhole = useWorldRead(() => isVeinWhole(world));
    if (!isWhole) return null;
    return (
        <Views>
            <GlintSpill />
        </Views>
    );
}
