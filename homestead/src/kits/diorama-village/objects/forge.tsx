import {
    box,
    colorField,
    defineMapObject,
    type MapObjectBuildContext,
    type MapObjectBuildResult,
    type MapObjectPlacement,
    type MapObjectViewProps,
    type Position,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, measureBoundsBetween, type Point } from "../meshes";
import { slate, stoneWall } from "../painters/buildings";
import { ash, torchFlame } from "../painters/fire";
import { ironwork, trimWood } from "../painters/furniture";
import { Flame, measureFlameReach } from "./flame";
import { Smoke } from "./smoke";

export const forgeFields = z.strictObject({
    lightColor: colorField({ default: "#ff7a2e" }).check(
        z.describe("The colour of the hearth's light and of its glow."),
    ),
    lit: z
        ._default(z.boolean(), true)
        .check(
            z.describe(
                "Working: a fire on the hearth and smoke from the chimney; unlit, the hearth is cold ash.",
            ),
        ),
});

type ForgeFields = z.output<typeof forgeFields>;

//  The bellows' box and the trough's, corner to corner.
const bellowsFrom: Point = [0.95, 0.55, -1.65];
const bellowsTo: Point = [1.55, 0.85, -1.0];
const troughFrom: Point = [-1.7, 0, 0.55];
const troughTo: Point = [-0.85, 0.5, 1.1];

//  A village smithy stands open on its working side, as Stardew Valley's
//  and Moonlighter's blacksmiths and the forges of old villages do: a
//  stone hearth and chimney at the back under a lean-to roof on posts,
//  the bellows beside the hearth, and the anvil on a stump out in the
//  light before the roof's edge, with the quench trough at its side. The
//  roof stops short of the anvil, so a camera above and in front of it
//  sees the smith at work. 4.4 by 3.6 m, its front, the open side, to +z.
export const forgeProportions = {
    halfWidth: 2.2,
    back: -1.8,
    hearth: { halfWidth: 0.8, front: -0.8, height: 0.85 },
    chimney: { halfWidth: 0.45, front: -1.25, top: 4.3 },
    bellows: { from: bellowsFrom, to: bellowsTo },
    //  The roof's back and front edges, and the posts under them.
    roof: { back: { y: 3, z: -1.8 }, front: { y: 2.4, z: 0.1 } },
    post: 0.07,
    anvil: { x: 0.4, z: 1.25, stump: 0.28, stumpHeight: 0.5 },
    trough: { from: troughFrom, to: troughTo },
    flame: [0.55, 0.5] as const,
    haloScale: 2.4,
};

/** Where the smith stands at the anvil, facing it, in the forge's own
 *  metres: between the anvil and the hearth, out from under the roof. */
export const forgeSmithStand: Point = [
    forgeProportions.anvil.x,
    0,
    forgeProportions.anvil.z - 0.6,
];

//  A smithy's fire burns hotter and redder than a torch's.
const forgeLight = { intensity: 7, distance: 6, flicker: 0.25, priority: 1 };

/** What the forge's build and view take. */
export type ForgeShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof forgeFields>,
    "fields" | "seed"
>;

/** The forge's hearth, chimney, roof and posts, bellows, anvil and
 *  trough by texture. */
export function shapeForge() {
    const { halfWidth, back, hearth, chimney, bellows, roof, post, anvil } =
        forgeProportions;
    const builder = createMeshBuilder();
    builder.addBox(
        stoneWall,
        [-hearth.halfWidth, 0, back],
        [hearth.halfWidth, hearth.height, hearth.front],
    );
    //  The fire bed, a hand's depth into the hearth's top.
    builder.addQuad(ash, {
        corners: [
            [
                -hearth.halfWidth + 0.15,
                hearth.height + 0.005,
                hearth.front - 0.1,
            ],
            [
                hearth.halfWidth - 0.15,
                hearth.height + 0.005,
                hearth.front - 0.1,
            ],
            [hearth.halfWidth - 0.15, hearth.height + 0.005, chimney.front],
            [-hearth.halfWidth + 0.15, hearth.height + 0.005, chimney.front],
        ],
        from: [0, 0],
        to: [hearth.halfWidth * 2 - 0.3, chimney.front - hearth.front + 0.1],
        shade: 0.7,
    });
    builder.addBox(
        stoneWall,
        [-chimney.halfWidth, hearth.height, back],
        [chimney.halfWidth, chimney.top, chimney.front],
        ["bottom"],
    );
    builder.addBox(trimWood, bellows.from, bellows.to);
    builder.addBox(
        trimWood,
        [bellows.from[0] + 0.1, 0, bellows.from[2] + 0.1],
        [bellows.to[0] - 0.1, bellows.from[1], bellows.to[2] - 0.1],
        ["top", "bottom"],
    );
    for (const x of [-halfWidth + post, halfWidth - post])
        for (const { y, z: edge } of [roof.back, roof.front])
            builder.addBox(
                trimWood,
                [x - post, 0, edge - post],
                [x + post, y, edge + post],
                ["bottom"],
            );
    builder.addSlope({
        top: slate,
        under: trimWood,
        span: [-halfWidth - 0.15, halfWidth + 0.15],
        ridge: { y: roof.back.y, z: roof.back.z - 0.15 },
        eave: { y: roof.front.y, z: roof.front.z + 0.2 },
        thickness: 0.08,
    });
    //  The anvil: a stump at a smith's knee, the iron on it, its horn to
    //  the smith's left.
    builder.addRings(trimWood, {
        rings: [
            { center: [anvil.x, 0, anvil.z], radius: anvil.stump },
            {
                center: [anvil.x, anvil.stumpHeight, anvil.z],
                radius: anvil.stump,
            },
        ],
        sides: 8,
    });
    const top = anvil.stumpHeight;
    builder.addBox(
        ironwork,
        [anvil.x - 0.2, top, anvil.z - 0.13],
        [anvil.x + 0.2, top + 0.1, anvil.z + 0.13],
    );
    builder.addBox(
        ironwork,
        [anvil.x - 0.1, top + 0.1, anvil.z - 0.08],
        [anvil.x + 0.1, top + 0.22, anvil.z + 0.08],
    );
    builder.addBox(
        ironwork,
        [anvil.x - 0.24, top + 0.22, anvil.z - 0.11],
        [anvil.x + 0.2, top + 0.32, anvil.z + 0.11],
    );
    builder.addRings(ironwork, {
        rings: [
            { center: [anvil.x + 0.2, top + 0.27, anvil.z], radius: 0.07 },
            { center: [anvil.x + 0.42, top + 0.29, anvil.z], radius: 0.01 },
        ],
        sides: 6,
    });
    //  The quench trough: a stone box, its water dark under the rim.
    const { from, to } = forgeProportions.trough;
    builder.addBox(stoneWall, from, to, ["top"]);
    builder.addQuad(ash, {
        corners: [
            [from[0] + 0.06, to[1] - 0.06, to[2] - 0.06],
            [to[0] - 0.06, to[1] - 0.06, to[2] - 0.06],
            [to[0] - 0.06, to[1] - 0.06, from[2] + 0.06],
            [from[0] + 0.06, to[1] - 0.06, from[2] + 0.06],
        ],
        from: [0, 0],
        to: [to[0] - from[0], to[2] - from[2]],
        shade: 0.2,
    });
    return builder.build();
}

/** Where the fire stands on the hearth, and the smoke leaves the
 *  chimney. */
const flameFoot: Position = [
    0,
    forgeProportions.hearth.height + 0.01,
    (forgeProportions.hearth.front + forgeProportions.chimney.front) / 2,
];
const chimneyTop: Position = [
    0,
    forgeProportions.chimney.top + 0.05,
    (forgeProportions.back + forgeProportions.chimney.front) / 2,
];

/** The forge's solid parts and the room its fire's glow takes. */
export function buildForge() {
    const { halfWidth, back, hearth, chimney, roof, anvil, trough } =
        forgeProportions;
    const solid = (min: Point, max: Point) => ({
        shape: box({
            size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
        }),
        offset: [
            (min[0] + max[0]) / 2,
            (min[1] + max[1]) / 2,
            (min[2] + max[2]) / 2,
        ] as Point,
    });
    return {
        collider: [
            solid(
                [-hearth.halfWidth, 0, back],
                [hearth.halfWidth, hearth.height, hearth.front],
            ),
            solid(
                [anvil.x - anvil.stump, 0, anvil.z - anvil.stump],
                [
                    anvil.x + anvil.stump,
                    anvil.stumpHeight + 0.32,
                    anvil.z + anvil.stump,
                ],
            ),
            solid(trough.from, trough.to),
        ],
        bounds: measureBoundsBetween(
            {
                min: [-halfWidth - 0.15, 0, back - 0.15],
                max: [halfWidth + 0.15, chimney.top, roof.front.z + 0.2 + 1.6],
            },
            measureFlameReach({
                position: flameFoot,
                size: forgeProportions.flame,
                haloScale: forgeProportions.haloScale,
            }),
        ),
    } satisfies MapObjectBuildResult;
}

/** What `Forge` takes. */
export interface ForgeProps extends ForgeShapeOptions {
    /** Whether it works, in place of `fields.lit`, so a scene lights and
     *  puts out its fire without a new shape.
     *  @defaultValue `fields.lit` */
    lit?: boolean;
}

/** The forge, its fire and its smoke, for a scene that draws one outside
 *  a map, such as a smith's that burns in working hours. */
export function Forge({ fields, seed, lit = fields.lit }: ForgeProps) {
    const parts = useMemo(() => shapeForge(), []);
    return (
        <group>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            {lit && (
                <Flame
                    position={flameFoot}
                    size={forgeProportions.flame}
                    atlas={torchFlame}
                    light={{ color: fields.lightColor, ...forgeLight }}
                    lightHeight={0.4}
                    haloScale={forgeProportions.haloScale}
                    seed={seed}
                />
            )}
            {lit && <Smoke position={chimneyTop} />}
        </group>
    );
}

function ForgeView({ fields, seed }: MapObjectViewProps<typeof forgeFields>) {
    return <Forge fields={fields} seed={seed} />;
}

export const forge = defineMapObject("forge", {
    category: "lights",
    icon: { glyph: "⚒", color: "#7a4a2a" },
    scales: false,
    help: "An open-sided smithy: a stone hearth and chimney under a lean-to roof on posts, bellows beside the hearth, an anvil on a stump before the roof's edge and a quench trough, its fire burning and its chimney smoking while it works. Its open front faces +z.",
    fields: forgeFields,
    build: () => buildForge(),
    view: ForgeView,
});

export type { ForgeFields };
