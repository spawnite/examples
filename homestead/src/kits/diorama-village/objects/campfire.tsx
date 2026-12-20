import {
    box,
    colorField,
    cylinder,
    defineMapObject,
    Emitter,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
    type Position,
    createSeededRandom,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, measureBoundsBetween, type Point } from "../meshes";
import { planks } from "../painters/buildings";
import { ash, campfireFlame } from "../painters/fire";
import { bark, boulderStone } from "../painters/nature";
import { embers } from "../particles";
import { Flame, measureFlameReach } from "./flame";
import { Smoke } from "./smoke";
import { addStone, type Stone } from "./rock";
import { drawBetween } from "../palette";

export const campfireFields = z
    .strictObject({
        seat: z
            ._default(z.boolean(), false)
            .check(z.describe("A log to sit on, 1.7 m from the fire.")),
        stones: z
            ._default(z.nullable(z.int().check(z.gte(6), z.lte(14))), null)
            .check(
                z.describe(
                    "How many loose stones ring the fire, 6 to 14. Null: 10. A pit draws its own wall, so leave it null beside pit.",
                ),
            ),
        pit: z
            ._default(z.boolean(), false)
            .check(
                z.describe(
                    "A fire pit: a low wall of stones two courses high, set close round the fire in place of the loose ring, as a village square's fire. Refused beside a stones count, which counts the loose ring alone.",
                ),
            ),
        logs: z
            ._default(z.int().check(z.gte(3), z.lte(6)), 4)
            .check(z.describe("How many charred logs cross in the fire.")),
        lightColor: colorField({ default: "#ff8c3a" }).check(
            z.describe(
                "The colour of its light and of the glow round its flame.",
            ),
        ),
        lit: z
            ._default(z.boolean(), true)
            .check(
                z.describe(
                    "Burning: unlit, its flame, glow, light, embers and smoke are out and its logs and stones stay.",
                ),
            ),
        //  The reference's campfire throws embers and no smoke; its chimneys
        //  smoke.
        smoke: z
            ._default(z.boolean(), false)
            .check(z.describe("Smoke rising over the fire while it burns.")),
    })
    .check(
        z.refine((fields) => !fields.pit || fields.stones === null, {
            message:
                "stones counts the loose ring, which pit replaces with its own wall: leave stones out beside pit, or set pit false",
            path: ["stones"],
        }),
    );

type CampfireFields = z.output<typeof campfireFields>;

//  The reference's campfire: ash 0.72 m across its rim, a ring of stones
//  0.8 m out, each 0.17 to 0.23 at a scale of 1.2 by 0.8 by 1; logs from
//  0.62 m out and 0.08 up to 0.1 m past the middle and 0.36 up, charred
//  toward the fire from 0.95 to 0.28; a seat log 1.4 m long 1.7 m out; a
//  flame 1.15 by 1.3; a light of 14 over 10 m, flickering 0.5, first in
//  the pool, burning day and night.
export const campfireLight = {
    intensity: 14,
    distance: 10,
    flicker: 0.5,
    priority: 0,
};

export const campfireProportions = {
    ash: 0.72,
    ring: 0.8,
    flame: [1.15, 1.3] as const,
    haloScale: 2.7,
    //  The flame's foot over the ground, on the ash's crown.
    flameFoot: [0, 0.05, 0] satisfies Position,
    seatReach: 1.7,
    //  The loose ring's stones where `stones` is left out.
    stones: 10,
    //  A pit's wall: two courses of 16 stones edge to edge, the lower
    //  0.16 to 0.19 m, the upper smaller, half a stone round, 0.11 m up.
    pitStones: 16,
    pitCourse: 0.11,
    seatLength: 1.4,
    seatRadius: 0.2,
    //  Where the embers rise from and the smoke starts, over the ash.
    embers: [0, 0.35, 0] satisfies Position,
    smoke: [0, 1.25, 0] satisfies Position,
    //  An open fire's thin plume: half a chimney's puffs.
    smokeRate: 0.5,
};

/** One log of a fire: its outer end, its end in the fire. */
export interface FireLog {
    from: Point;
    to: Point;
}

/** A campfire's stones, logs and seat, the same from one seed in the
 *  build and the view. */
export function measureCampfire(fields: CampfireFields, seed: number) {
    const random = createSeededRandom(seed);
    const yawRadians = random() * Math.PI * 2;
    const count = fields.stones ?? campfireProportions.stones;
    const stones: Stone[] = Array.from({ length: count }, (_, index) => {
        const angle =
            (index / count) * Math.PI * 2 + drawBetween(random, -0.1, 0.1);
        const reach =
            campfireProportions.ring + drawBetween(random, -0.04, 0.04);
        const scale = drawBetween(random, 0.17, 0.23);
        return {
            center: [Math.cos(angle) * reach, 0, Math.sin(angle) * reach],
            halfExtents: [1.2 * scale, 0.8 * scale, scale],
            yawRadians: angle,
            seed: Math.floor(random() * 2 ** 31),
        };
    });
    const logs: FireLog[] = Array.from({ length: fields.logs }, (_, index) => {
        const angle = yawRadians + (index / fields.logs) * Math.PI * 2;
        return {
            from: [Math.cos(angle) * 0.62, 0.08, Math.sin(angle) * 0.62],
            to: [-Math.cos(angle) * 0.1, 0.36, -Math.sin(angle) * 0.1],
        };
    });
    //  From a draw of its own, so a pit leaves the logs and the seat where
    //  the loose ring has them.
    const ring = fields.pit ? measurePitWall(seed) : stones;
    const seatAngle = random() * Math.PI * 2;
    const seatCenter: Point = [
        Math.cos(seatAngle) * campfireProportions.seatReach,
        campfireProportions.seatRadius,
        Math.sin(seatAngle) * campfireProportions.seatReach,
    ];
    const seat = fields.seat
        ? {
              center: seatCenter,
              //  Along the ring, square to the fire.
              alongRadians: seatAngle + Math.PI / 2,
          }
        : null;
    return { stones: ring, logs, seat };
}

//  A second stream from the seed, the golden ratio's bits apart.
const pitSeedOffset = 0x9e3779b9;

/** A fire pit's two courses of stones, edge to edge round the ash. */
function measurePitWall(seed: number): Stone[] {
    const random = createSeededRandom(seed ^ pitSeedOffset);
    const { pitStones, pitCourse, ring } = campfireProportions;
    return [0, 1].flatMap((course) =>
        Array.from({ length: pitStones }, (_, index) => {
            const angle =
                ((index + course / 2) / pitStones) * Math.PI * 2 +
                drawBetween(random, -0.04, 0.04);
            const scale =
                course === 0
                    ? drawBetween(random, 0.16, 0.19)
                    : drawBetween(random, 0.12, 0.15);
            return {
                center: [
                    Math.cos(angle) * ring,
                    course * pitCourse,
                    Math.sin(angle) * ring,
                ],
                //  Long along the ring, so the stones close into a wall.
                halfExtents: [scale * 0.7, 0.8 * scale, 1.3 * scale],
                yawRadians: angle,
                seed: Math.floor(random() * 2 ** 31),
            } satisfies Stone;
        }),
    );
}

/** What the campfire's build and view take. */
export type CampfireShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof campfireFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** The campfire's ash, stones, logs and seat by texture. */
export function shapeCampfire({ fields, seed }: CampfireShapeOptions) {
    const { stones, logs, seat } = measureCampfire(fields, seed);
    const builder = createMeshBuilder();
    builder.addRings(ash, {
        rings: [
            { center: [0, 0.012, 0], radius: campfireProportions.ash },
            { center: [0, 0.05, 0], radius: 0.5 },
            { center: [0, 0.06, 0], radius: 0.01 },
        ],
        sides: 10,
    });
    //  A pit's stones stand by the heat, so no moss grows on their tops.
    for (const stone of stones)
        addStone(
            builder,
            stone,
            fields.pit ? { topTexture: boulderStone } : {},
        );
    for (const { from, to } of logs) {
        builder.addRings(bark, {
            rings: [
                { center: from, radius: 0.085, shade: 0.95 },
                { center: to, radius: 0.06, shade: 0.28 },
            ],
            sides: 6,
        });
        const axis: Point = [from[0] - to[0], from[1] - to[1], from[2] - to[2]];
        builder.addDisc(planks, {
            center: from,
            normal: axis,
            radius: 0.085,
            sides: 6,
        });
    }
    if (seat) {
        const { center, alongRadians } = seat;
        const half = campfireProportions.seatLength / 2;
        const [dx, dz] = [
            Math.cos(alongRadians) * half,
            Math.sin(alongRadians) * half,
        ];
        const ends: [Point, Point] = [
            [center[0] - dx, center[1], center[2] - dz],
            [center[0] + dx, center[1] + 0.01, center[2] + dz],
        ];
        builder.addRings(bark, {
            rings: [
                {
                    center: ends[0],
                    radius: campfireProportions.seatRadius + 0.01,
                },
                { center: ends[1], radius: campfireProportions.seatRadius },
            ],
            sides: 7,
        });
        for (const [end, other] of [ends, [ends[1], ends[0]]] as const)
            builder.addDisc(planks, {
                center: end,
                normal: [
                    end[0] - other[0],
                    end[1] - other[1],
                    end[2] - other[2],
                ],
                radius: campfireProportions.seatRadius,
                sides: 7,
            });
    }
    return builder.build();
}

function CampfireView(props: MapObjectViewProps<typeof campfireFields>) {
    const { fields, seed, readGroundHeight } = props;
    const parts = useMemo(
        () => shapeCampfire({ fields, seed, readGroundHeight }),
        [fields, seed, readGroundHeight],
    );
    return (
        <group>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            {fields.lit && (
                <Flame
                    position={campfireProportions.flameFoot}
                    size={campfireProportions.flame}
                    atlas={campfireFlame}
                    light={{ color: fields.lightColor, ...campfireLight }}
                    lightHeight={0.85}
                    haloScale={campfireProportions.haloScale}
                    seed={seed}
                />
            )}
            {fields.lit && (
                <group position={campfireProportions.embers}>
                    <Emitter effect={embers} />
                </group>
            )}
            {fields.lit && fields.smoke && (
                <Smoke
                    position={campfireProportions.smoke}
                    rateMultiplier={campfireProportions.smokeRate}
                />
            )}
        </group>
    );
}

export const campfire = defineMapObject("campfire", {
    category: "lights",
    icon: { glyph: "♨", color: "#ff8c3a" },
    scales: false,
    help: "A fire of crossed logs in a ring of stones, lit day and night, with a log to sit on.",
    fields: campfireFields,
    build: ({ fields, seed }) => {
        const { seat } = measureCampfire(fields, seed);
        const collider: ColliderOptions[] = [
            {
                shape: cylinder({ radius: 0.95, height: 0.45 }),
                offset: [0, 0.225, 0],
            },
        ];
        if (seat)
            collider.push({
                shape: box({
                    size: [
                        campfireProportions.seatLength,
                        campfireProportions.seatRadius * 2,
                        0.42,
                    ],
                }),
                offset: seat.center,
                rotation: [0, -seat.alongRadians, 0],
            });
        //  The ring, the seat, and the flame with its glow, which turn to
        //  the camera about its middle.
        const seatReach = seat
            ? campfireProportions.seatReach +
              campfireProportions.seatLength / 2 +
              0.25
            : 0;
        const ring = Math.max(1.1, seatReach);
        return {
            collider,
            bounds: measureBoundsBetween(
                { min: [-ring, -0.1, -ring], max: [ring, 0.6, ring] },
                measureFlameReach({
                    position: campfireProportions.flameFoot,
                    size: campfireProportions.flame,
                    haloScale: campfireProportions.haloScale,
                }),
            ),
        };
    },
    view: CampfireView,
});
