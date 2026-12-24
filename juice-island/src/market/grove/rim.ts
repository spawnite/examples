import { measureLength } from "@spawnite/engine/core";
import type { GroundSurface, InstancePlacement } from "@spawnite/engine";
import { layRockCluster, type Footprint } from "../../views/rocks";
import { addPlacement, hashPoint, type Scatter } from "../../views/scatter";
import type { MarketSpot } from "../layout";
import { reachesOpenGround } from "../shore";
import { compostAnchor } from "./anchors";

// Keep the entrance beside the jetty open and leave a gap on the west for compost.
function isLane({ x, z, radius }: Footprint) {
    if (z < -4.4 && z > -6 && x > -22.25 && x < -6) return true;
    if (z < -4.4) return x + radius > -16 && x - radius < -4.5;
    if (z - radius > 7.5) return false;
    if (
        x < -22.25 &&
        measureLength(x - compostAnchor[0], z - compostAnchor[2]) <
            radius + 0.68
    )
        return true;
    return x + radius > -22.25 && x - radius < -6;
}

function tintStones(rim: Scatter) {
    for (const placements of rim.values())
        for (const stone of placements) {
            const [x, , z] = stone.position;
            stone.tint = hashPoint(x, z, 1) < 0.45 ? "#d9c4b4" : "#efdcc6";
        }
}

export function layMarketRim(ground: GroundSurface): Scatter {
    const rim: Scatter = new Map();
    for (const [x, z, size] of [
        [-17.6, -7, 1.9],
        [-20.4, -6.9, 2.3],
        [-25.4, -6.9, 2.7],
        [-31.4, -5.6, 2.3],
        [-23.8, -2.9, 1.5],
        [-23.7, 0.3, 1.15],
        [-23.9, 3.5, 1.4],
        [-24.3, 5.9, 1.7],
        [-30.6, 2.8, 2.6],
        [-33, 7.6, 1.9],
        [-4, -5.6, 1.7],
        [-4.5, -2.9, 1.6],
        [-4.55, 0.2, 1.2],
        [-4.7, 3, 1.25],
        [-4.5, 5.4, 1.7],
        [-0.9, 0.2, 2.4],
        [1.1, 7.8, 2.1],
        [-27.6, 13.2, 2.3],
        [-20.2, 13.6, 1.2],
        [-13.6, 13.9, 1.3],
        [-3.2, 13.5, 2.2],
    ])
        layRockCluster(rim, {
            ground,
            x,
            z,
            size,
            sink: 0.07,
            isKeptOut: isLane,
        });

    tintStones(rim);

    // The tall crowns lean over the water and frame the landing.
    // Keep the foreground low so both trays read through a crowd.
    for (const [x, z, scale, yawRadians] of [
        [-19.65, -6.42, 1.02, 2.32],
        [-17.77, -6.5, 0.62, 1.06],
        [-25.1, -4.7, 0.86, 0.23],
        [-28.8, -1.6, 1, 2.6],
        [-28.2, 7.4, 0.78, 3.1],
        [-32.7, 4.4, 0.94, 0.4],
        [-3.3, -6.3, 0.94, 2.9],
        [-2.2, -2.8, 0.67, 1.24],
        [-1.5, 3.2, 0.9, 0.88],
        [0, 9.6, 0.7, 0.16],
        [-27.4, 11.6, 0.88, 0.5],
        [-3.7, 12.7, 0.8, 2.7],
    ])
        addPlacement(rim, "palm", {
            position: [x, ground.readHeightAt({ x, z }) - 0.08, z],
            scale,
            tint: scale > 0.8 ? "#93b4a7" : "#bad3aa",
            yawRadians,
        });

    for (const [model, tint, plants] of [
        [
            "leafy-shrub",
            "#75c4ec",
            [
                [-21.7, -6.3, 2.1],
                [-19.15, -6.08, 1.9],
                [-17.1, -6.53, 1.4],
                [-23.9, -4.8, 2.3],
                [-23.8, -1.6, 1.6],
                [-23.6, 1.6, 1.4],
                [-24.1, 4.6, 1.8],
                [-28.2, 0.4, 2.4],
                [-30.4, 6.4, 2.1],
                [-4.34, -5.91, 2.1],
                [-4.7, -1.4, 1.6],
                [-4.8, 1.6, 1.4],
                [-4.7, 4.3, 1.6],
                [-1.7, 1.6, 2.1],
                [-0.2, 6.6, 2.1],
                [-22.9, 8.5, 1.9],
                [-19, 8.3, 1.6],
                [-14.9, 8.5, 1.5],
                [-11, 8.7, 1.7],
                [-6.2, 8.6, 1.9],
                [-25.4, 11, 1.8],
                [-4.6, 11.6, 1.7],
            ],
        ],
        [
            "flower-bush",
            "#ffcfca",
            [
                [-17.65, -6.03, 1.5],
                [-20.15, -6.01, 1.96],
                [-23.4, -3.7, 1.5],
                [-23.6, 2.5, 1.25],
                [-27, -3, 1.6],
                [-4.7, -2.1, 1.5],
                [-4.9, 2.3, 1.2],
                [-2.7, 5.2, 1.6],
                [-21.6, 8.5, 1.5],
                [-17.6, 8.6, 1.3],
                [-13.6, 8.4, 1.35],
                [-9.7, 8.6, 1.45],
                [-7.4, 8.9, 1.4],
            ],
        ],
    ] as const)
        for (const [x, z, scale] of plants) {
            addPlacement(rim, model, {
                position: [x, ground.readHeightAt({ x, z }) - 0.055, z],
                scale,
                tint,
                yawRadians: hashPoint(x, z, 7) * Math.PI * 2,
            });
        }
    return rim;
}

// What a plant covers at its foot, as a share of its scale. Palms are bare
// below their crowns.
const plantReach: Partial<Record<string, number>> = {
    palm: 0.35,
    "leafy-shrub": 0.42,
    "flower-bush": 0.42,
};
const stoneReach = 0.62;

export function readFootprint(
    model: string,
    { position: [x, , z], scale = 1 }: InstancePlacement,
): Footprint {
    const size = typeof scale === "number" ? scale : scale[0];
    return { x, z, radius: size * (plantReach[model] ?? stoneReach) };
}

type Rock = readonly [x: number, z: number, size: number];
type Plant = readonly [x: number, z: number, scale: number];
type Palm = readonly [...Plant, yawRadians: number];

interface Clump {
    rocks: readonly Rock[];
    palms: readonly Palm[];
    shrubs: readonly Plant[];
    flowers: readonly Plant[];
}

// Each clump grows as one when the wave reaches it. Tall crowns stand on
// the far shore and the point, where they frame the aisle from above. The
// near shore stays low, so no crown hides an orange tree. The landing
// between x 4 and 9 stays clear for the freight pier.
const clumps: readonly Clump[] = [
    {
        rocks: [
            [-27.1, 0.1, 1.5],
            [-26.1, -3.1, 1.9],
            [-27.3, 3.2, 1.7],
        ],
        palms: [
            [-27.5, -1.6, 0.98, 0.3],
            [-28.1, 2.2, 0.8, 2.9],
        ],
        shrubs: [
            [-26.3, -2.1, 1.9],
            [-27.5, 1.2, 2],
            [-25.6, -4.7, 1.9],
            [-27.4, 4.8, 2.1],
        ],
        flowers: [
            [-25.9, -4, 1.4],
            [-27.2, 5.5, 1.5],
        ],
    },
    {
        rocks: [
            [-2.6, -8.93, 1.7],
            [2.6, -8.7, 1.9],
            [-0.6, -9.3, 1.3],
            [10.9, -8.1, 2.5],
            [12.9, -7, 1.6],
        ],
        palms: [
            [-4.25, -8.16, 0.96, 2.9],
            [-1.5, -8.1, 0.72, 1.2],
            [2.2, -7.9, 0.9, 2.2],
            [11.9, -7.5, 1.05, 2.75],
            [10.2, -7.1, 0.66, 0.6],
        ],
        shrubs: [
            [-4.1, -8.58, 2.1],
            [-2.9, -8.36, 1.6],
            [1.2, -8.1, 1.7],
            [3.2, -7.7, 1.5],
            [10.6, -6.9, 1.8],
            [13.6, -6.4, 2],
        ],
        flowers: [
            [-1.9, -8.27, 1.45],
            [2.9, -6.9, 1.3],
            [9.9, -6.8, 1.35],
            [13.4, -5.1, 1.5],
        ],
    },
    {
        rocks: [
            [13.9, -3.2, 1.6],
            [14.4, 0.6, 1.7],
            [14.1, 4.3, 1.4],
            [18.6, -2.4, 2.2],
            [17.4, 9.2, 2.1],
        ],
        palms: [
            [14.7, -2.3, 0.9, 2.95],
            [15, 2.5, 1.06, 3.3],
            [14.2, 6.6, 0.72, 2.5],
            [17.9, -4.6, 0.98, 2.2],
            [18.3, 5.6, 0.9, 0.5],
        ],
        shrubs: [
            [13.6, -1.3, 1.8],
            [13.9, 2.2, 2.2],
            [15.1, 4.9, 2],
            [13.7, 5.9, 1.9],
        ],
        flowers: [
            [13.4, -2.4, 1.3],
            [13.4, 1.1, 1.4],
            [13.6, 3.2, 1.3],
            [13.2, 7.4, 1.6],
        ],
    },
    {
        rocks: [
            [-2.7, 13.4, 2],
            [5.6, 13.6, 1.5],
            [13.4, 11.6, 2.1],
        ],
        palms: [[13.6, 12.6, 0.9, 2.8]],
        shrubs: [
            [-3.6, 9.2, 2.1],
            [-0.4, 9.7, 1.7],
            [3.4, 9.6, 1.9],
            [8.4, 9.4, 2.1],
            [11.9, 8.3, 2.2],
        ],
        flowers: [
            [-1.5, 9, 1.5],
            [2.4, 9.2, 1.4],
            [5.2, 9.3, 1.6],
            [9.9, 8.6, 1.45],
        ],
    },
];

/** Where the wave reaches each clump, which sets when it grows. */
export const clumpCentres: readonly MarketSpot[] = clumps.map(({ shrubs }) => [
    shrubs.reduce((sum, [x]) => sum + x, 0) / shrubs.length,
    shrubs.reduce((sum, [, z]) => sum + z, 0) / shrubs.length,
]);

function layClump(ground: GroundSurface, clump: Clump): Scatter {
    const scatter: Scatter = new Map();
    for (const [x, z, size] of clump.rocks)
        layRockCluster(scatter, {
            ground,
            x,
            z,
            size,
            sink: 0.07,
            isKeptOut: ({ x: atX, z: atZ, radius }) =>
                reachesOpenGround([atX, atZ], radius),
        });
    tintStones(scatter);
    for (const [x, z, scale, yawRadians] of clump.palms)
        addPlacement(scatter, "palm", {
            position: [x, ground.readHeightAt({ x, z }) - 0.08, z],
            scale,
            tint: scale > 0.8 ? "#93b4a7" : "#bad3aa",
            yawRadians,
        });
    for (const [model, tint, plants] of [
        ["leafy-shrub", "#75c4ec", clump.shrubs],
        ["flower-bush", "#ffcfca", clump.flowers],
    ] as const)
        for (const [x, z, scale] of plants)
            addPlacement(scatter, model, {
                position: [x, ground.readHeightAt({ x, z }) - 0.055, z],
                scale,
                tint,
                yawRadians: hashPoint(x, z, 7) * Math.PI * 2,
            });
    return scatter;
}

export interface OpenRim {
    /** The home rim's own stones and plants that stay where they are. */
    kept: Scatter;
    /** The ones on ground that opens. */
    leaving: Scatter;
    /** New ones, a scatter for each clump. */
    arriving: Scatter[];
}

export function layOpenRim(
    ground: GroundSurface,
    home: GroundSurface,
): OpenRim {
    const kept: Scatter = new Map();
    const leaving: Scatter = new Map();
    for (const [model, placements] of layMarketRim(home))
        for (const placement of placements) {
            const { x, z, radius } = readFootprint(model, placement);
            // A plant whose sand rises grows again on the new ground.
            const lift =
                ground.readHeightAt({ x, z }) - home.readHeightAt({ x, z });
            addPlacement(
                reachesOpenGround([x, z], radius) || lift > 0.06
                    ? leaving
                    : kept,
                model,
                placement,
            );
        }
    return {
        kept,
        leaving,
        arriving: clumps.map((clump) => layClump(ground, clump)),
    };
}
