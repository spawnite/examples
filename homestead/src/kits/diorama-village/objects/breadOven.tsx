import {
    box,
    colorField,
    defineMapObject,
    type MapObjectBuildContext,
    type MapObjectBuildResult,
    type MapObjectPlacement,
    type MapObjectViewProps,
    type Position,
    createSeededRandom,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, measureBoundsBetween, type Point } from "../meshes";
import { brickWall, plaster, stoneWall } from "../painters/buildings";
import { ash, torchFlame } from "../painters/fire";
import { bread } from "../painters/props";
import { Flame, measureFlameReach } from "./flame";
import { Smoke } from "./smoke";

export const breadOvenFields = z.strictObject({
    loaves: z
        ._default(z.int().check(z.gte(0), z.lte(4)), 2)
        .check(
            z.describe(
                "How many loaves cool on the ledge either side of the mouth.",
            ),
        ),
    lightColor: colorField({ default: "#ff8a3a" }).check(
        z.describe("The colour of the fire's light and of its glow."),
    ),
    lit: z
        ._default(z.boolean(), true)
        .check(
            z.describe(
                "Baking: a fire in the mouth and smoke from the flue; unlit, the mouth is dark.",
            ),
        ),
});

type BreadOvenFields = z.output<typeof breadOvenFields>;

//  Hay Day's bakery is a domed oven before it is a house, and the
//  bakehouses of old villages built one onto a wall: a whitewashed
//  beehive dome on a stone plinth, a brick mouth at a worker's waist and
//  a short brick flue behind. Ours is 1.9 by 1.7 m and 2 m to the flue's top, so
//  it reads beside a one-storey house from the diorama's camera; its mouth
//  faces +z.
export const breadOvenProportions = {
    plinth: { halfWidth: 0.95, halfDepth: 0.85, height: 0.6 },
    //  The dome's rings over the plinth, from its foot to its crown.
    dome: [
        [0, 0.82],
        [0.35, 0.78],
        [0.65, 0.62],
        [0.85, 0.38],
        [0.95, 0.02],
    ] as const,
    mouth: { halfWidth: 0.42, height: 0.55, front: 0.88, back: 0.35 },
    flue: { halfWidth: 0.16, bottom: 1.2, top: 1.95, z: -0.4 },
    flame: [0.45, 0.4] as const,
    haloScale: 2.2,
    loaf: { length: 0.38, radius: 0.11, z: 0.66 },
};

//  A wall torch's light, dimmer and steadier, so the wall it stands by
//  does not flicker.
export const breadOvenLight = {
    intensity: 5,
    distance: 5,
    flicker: 0.15,
    priority: 1,
};

/** What the oven's build and view take. */
export type BreadOvenShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof breadOvenFields>,
    "fields" | "seed"
>;

/** The loaves' middles on the ledge, outward from the mouth either side,
 *  each turned a little by the seed. */
function measureLoaves(fields: BreadOvenFields, seed: number) {
    const random = createSeededRandom(seed);
    const { loaf, mouth } = breadOvenProportions;
    return Array.from({ length: fields.loaves }, (_, index) => {
        const side = index % 2 === 0 ? 1 : -1;
        const along = mouth.halfWidth + 0.16 + Math.floor(index / 2) * 0.26;
        return {
            middle: [
                side * along,
                breadOvenProportions.plinth.height + loaf.radius * 0.8,
                loaf.z,
            ] as Point,
            turnRadians: Math.PI / 2 + (random() - 0.5) * 0.5,
        };
    });
}

/** The oven's plinth, dome, mouth, flue and loaves by texture. */
export function shapeBreadOven({ fields, seed }: BreadOvenShapeOptions) {
    const { plinth, dome, mouth, flue, loaf } = breadOvenProportions;
    const builder = createMeshBuilder();
    builder.addBox(
        stoneWall,
        [-plinth.halfWidth, 0, -plinth.halfDepth],
        [plinth.halfWidth, plinth.height, plinth.halfDepth],
    );
    builder.addRings(plaster, {
        rings: dome.map(([up, radius]) => ({
            center: [0, plinth.height + up, -0.05],
            radius,
        })),
        sides: 10,
    });
    //  The mouth: brick jambs and a lintel round an opening 0.54 by 0.4 m,
    //  and the soot at its back.
    const mouthTop = plinth.height + mouth.height;
    //  The soot stands in front of the dome's own wall, which bulges to
    //  0.78 m.
    const opening = {
        halfWidth: 0.27,
        top: plinth.height + 0.4,
        back: mouth.front - 0.07,
    };
    for (const side of [-1, 1])
        builder.addBox(
            brickWall,
            [
                side === -1 ? -mouth.halfWidth : opening.halfWidth,
                plinth.height,
                mouth.back,
            ],
            [
                side === -1 ? -opening.halfWidth : mouth.halfWidth,
                opening.top,
                mouth.front,
            ],
            ["bottom"],
        );
    builder.addBox(
        brickWall,
        [-mouth.halfWidth, opening.top, mouth.back],
        [mouth.halfWidth, mouthTop, mouth.front],
    );
    builder.addQuad(ash, {
        corners: [
            [-opening.halfWidth, plinth.height, opening.back],
            [opening.halfWidth, plinth.height, opening.back],
            [opening.halfWidth, opening.top, opening.back],
            [-opening.halfWidth, opening.top, opening.back],
        ],
        from: [0, 0],
        to: [opening.halfWidth * 2, opening.top - plinth.height],
        shade: 0.4,
    });
    builder.addBox(
        brickWall,
        [-flue.halfWidth, flue.bottom, flue.z - flue.halfWidth],
        [flue.halfWidth, flue.top, flue.z + flue.halfWidth],
        ["bottom"],
    );
    for (const { middle, turnRadians } of measureLoaves(fields, seed)) {
        const [dx, dz] = [
            (Math.cos(turnRadians) * loaf.length) / 2,
            (Math.sin(turnRadians) * loaf.length) / 2,
        ];
        const at = (share: number): Point => [
            middle[0] + dx * share,
            middle[1],
            middle[2] + dz * share,
        ];
        builder.addRings(bread, {
            rings: [
                { center: at(-1), radius: loaf.radius * 0.35 },
                { center: at(-0.7), radius: loaf.radius },
                { center: at(0.7), radius: loaf.radius },
                { center: at(1), radius: loaf.radius * 0.35 },
            ],
            sides: 7,
        });
    }
    return builder.build();
}

/** Where the fire stands in the mouth's opening, and the smoke leaves
 *  the flue. */
const flameFoot: Position = [
    0,
    breadOvenProportions.plinth.height + 0.02,
    breadOvenProportions.mouth.front - 0.03,
];
const flueTop: Position = [
    0,
    breadOvenProportions.flue.top + 0.05,
    breadOvenProportions.flue.z,
];

/** The oven's walls and footprint. */
export function buildBreadOven() {
    const { plinth, dome, flue } = breadOvenProportions;
    const height = plinth.height + dome[dome.length - 1][0];
    return {
        collider: [
            {
                shape: box({
                    size: [plinth.halfWidth * 2, height, plinth.halfDepth * 2],
                }),
                offset: [0, height / 2, 0],
            },
        ],
        bounds: measureBoundsBetween(
            {
                min: [-plinth.halfWidth, 0, -plinth.halfDepth],
                max: [plinth.halfWidth, flue.top, plinth.halfDepth],
            },
            measureFlameReach({
                position: flameFoot,
                size: breadOvenProportions.flame,
                haloScale: breadOvenProportions.haloScale,
            }),
        ),
    } satisfies MapObjectBuildResult;
}

/** What `BreadOven` takes. */
export interface BreadOvenProps extends BreadOvenShapeOptions {
    /** Whether it bakes, in place of `fields.lit`, so a scene lights and
     *  puts out its fire without a new shape.
     *  @defaultValue `fields.lit` */
    lit?: boolean;
}

/** The oven, its fire and its smoke, for a scene that draws one outside
 *  a map, such as a bakery's that burns while it bakes. */
export function BreadOven({ fields, seed, lit = fields.lit }: BreadOvenProps) {
    const parts = useMemo(
        () => shapeBreadOven({ fields, seed }),
        [fields, seed],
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
            {lit && (
                <Flame
                    position={flameFoot}
                    size={breadOvenProportions.flame}
                    atlas={torchFlame}
                    light={{ color: fields.lightColor, ...breadOvenLight }}
                    lightHeight={0.3}
                    haloScale={breadOvenProportions.haloScale}
                    seed={seed}
                />
            )}
            {lit && <Smoke position={flueTop} />}
        </group>
    );
}

function BreadOvenView({
    fields,
    seed,
}: MapObjectViewProps<typeof breadOvenFields>) {
    return <BreadOven fields={fields} seed={seed} />;
}

export const breadOven = defineMapObject("bread-oven", {
    category: "lights",
    icon: { glyph: "⌂", color: "#ab6247" },
    scales: false,
    help: "A domed brick bread oven on a stone plinth, its mouth burning and its flue smoking while it bakes, with loaves cooling on its ledge.",
    fields: breadOvenFields,
    build: () => buildBreadOven(),
    view: BreadOvenView,
});
