import {
    colorField,
    createSeededRandom,
    defineMapObject,
    PointLight,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
    type PointLightObject,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo, useRef } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder } from "../meshes";
import { drawBetween } from "../palette";
import { glowcapCap, glowcapStem } from "../painters/cave";
import { GlowHalo, GlowPool, useGlowMaterial } from "./glow";

export const glowcapPatchFields = z.strictObject({
    count: z
        ._default(z.int().check(z.gte(1), z.lte(12)), 6)
        .check(z.describe("How many mushrooms grow in the patch.")),
    radius: z
        ._default(z.number().check(z.gte(0.3), z.lte(1.5)), 0.7)
        .check(z.describe("Metres from the patch's middle to its edge.")),
    picked: z
        ._default(z.boolean(), false)
        .check(
            z.describe("Picked: only stubs stand, dark, and its light is out."),
        ),
    lightColor: colorField({ default: "#1ccfa6" }).check(
        z.describe("The colour of its glow and its light."),
    ),
});

//  Dinkum's deep mine and Core Keeper's caves light their dark with
//  glowing mushrooms, low on the floor, which a player walks through.
//  Picked, a patch keeps its stubs, so the spot still reads as one that
//  grows back.
export const glowcapProportions = {
    /** A cap's radius and a stem's height, in metres, before the seed's
     *  share of 0.7 to 1.2. */
    cap: 0.22,
    stem: 0.24,
    stub: 0.07,
    glow: { night: 0.8, day: 0.8 },
    halo: { size: 2.2, rise: 0.25, intensity: 0.4 },
    /** The pool of its colour on the floor, a share of its radius. */
    pool: { size: 3.2, intensity: 0.5 },
    light: { intensity: 6, distance: 5, flicker: 0, priority: 1 },
};

/** What the patch's build and view take. */
export type GlowcapPatchShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof glowcapPatchFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** The patch's faces by texture: each mushroom's stem and its domed cap,
 *  or its stub alone once picked. */
/** Where a patch's mushrooms stand, from its seed: one at its middle and
 *  the rest round it within its radius, each its own size. */
export function placeGlowcaps(
    fields: Pick<GlowcapPatchShapeOptions["fields"], "count" | "radius">,
    seed: number,
) {
    const random = createSeededRandom(seed);
    return Array.from({ length: fields.count }, (_, index) => {
        const angle = (index / fields.count) * Math.PI * 2 + random();
        const out =
            index === 0
                ? 0
                : fields.radius * Math.sqrt(drawBetween(random, 0.2, 1));
        return {
            x: Math.cos(angle) * out,
            z: Math.sin(angle) * out,
            scale: drawBetween(random, 0.7, 1.2),
        };
    });
}

export function shapeGlowcapPatch({
    fields,
    seed,
    readGroundHeight,
}: GlowcapPatchShapeOptions) {
    const ground = readGroundHeight(0, 0);
    const builder = createMeshBuilder({ ground });
    const { cap, stem, stub } = glowcapProportions;
    for (const { x, z, scale } of placeGlowcaps(fields, seed)) {
        const base = readGroundHeight(x, z) - 0.02;
        const height = (fields.picked ? stub : stem) * scale;
        builder.addRings(glowcapStem, {
            rings: [
                { center: [x, base, z], radius: 0.045 * scale },
                { center: [x, base + height, z], radius: 0.035 * scale },
            ],
            sides: 5,
        });
        if (fields.picked) continue;
        const radius = cap * scale;
        const top = base + height;
        builder.addRings(glowcapCap, {
            rings: [
                {
                    center: [x, top - radius * 0.1, z],
                    radius: radius * 0.4,
                    shade: 0.7,
                },
                { center: [x, top, z], radius },
                {
                    center: [x, top + radius * 0.45, z],
                    radius: radius * 0.75,
                    shade: 1.1,
                },
                {
                    center: [x, top + radius * 0.7, z],
                    radius: 0.001,
                    shade: 1.2,
                },
            ],
            sides: 7,
        });
    }
    return builder.build();
}

/** What `GlowcapPatchView` takes: the patch's fields, its seed and the
 *  ground under it. */
export type GlowcapPatchViewProps = Pick<
    MapObjectViewProps<typeof glowcapPatchFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** The glowcap patch as its map object draws it, for a scene whose
 *  patches the player picks: its mushrooms glowing, or once `picked`,
 *  their dark stubs. */
export function GlowcapPatchView({
    fields,
    seed,
    readGroundHeight,
}: GlowcapPatchViewProps) {
    const lampRef = useRef<PointLightObject>(null);
    const parts = useMemo(
        () => shapeGlowcapPatch({ fields, seed, readGroundHeight }),
        [fields, seed, readGroundHeight],
    );
    const ground = readGroundHeight(0, 0);
    const { glow, halo, light, pool } = glowcapProportions;
    const poolMaterial = useGlowMaterial(fields.lightColor, pool.intensity);
    return (
        <>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    castShadow={false}
                    {...(texture === glowcapCap && {
                        glow: {
                            color: fields.lightColor,
                            ...glow,
                            light: lampRef,
                        },
                    })}
                />
            ))}
            {!fields.picked && (
                <>
                    <GlowPool
                        position={[0, ground + 0.03, 0]}
                        size={[
                            fields.radius * pool.size,
                            fields.radius * pool.size,
                        ]}
                        material={poolMaterial}
                    />
                    <GlowHalo
                        position={[0, ground + halo.rise, 0]}
                        size={fields.radius * halo.size}
                        color={fields.lightColor}
                        intensity={halo.intensity}
                    />
                    <PointLight
                        ref={lampRef}
                        position={[0, ground + 0.6, 0]}
                        color={fields.lightColor}
                        {...light}
                    />
                </>
            )}
        </>
    );
}

export const glowcapPatch = defineMapObject("glowcap-patch", {
    category: "lights",
    icon: { glyph: "♣", color: "#4fe0c4" },
    scales: false,
    help: "A patch of glowcaps low on a cave's floor, glowing teal with a light of their own at every hour; picked, only dark stubs stand. A character walks through it.",
    fields: glowcapPatchFields,
    build: ({ fields, seed, readGroundHeight }) => {
        const { halo, pool, stem, cap } = glowcapProportions;
        //  The floor under each mushroom, as the shape stands it, and the
        //  floor under the glows at the middle.
        const floors = [
            readGroundHeight(0, 0),
            ...placeGlowcaps(fields, seed).map(({ x, z }) =>
                readGroundHeight(x, z),
            ),
        ];
        const lowest = Math.min(...floors) - 0.04;
        const reach = Math.max(
            fields.radius + 0.3,
            (fields.radius * halo.size) / 2,
            (fields.radius * pool.size) / 2,
        );
        //  A mushroom's cap stands at most its stem and its dome over the
        //  highest floor, and the halo its rise and its reach over the
        //  middle's.
        const top = Math.max(
            Math.max(...floors) + (stem + cap) * 1.2,
            floors[0] + halo.rise + reach,
        );
        return {
            bounds: {
                size: [reach * 2, top - lowest, reach * 2],
                offset: [0, (top + lowest) / 2, 0],
            },
        };
    },
    view: GlowcapPatchView,
});
