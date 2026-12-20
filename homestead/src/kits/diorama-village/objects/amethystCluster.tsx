import {
    box,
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
import { useMemo, useRef, type RefObject } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder } from "../meshes";
import { drawBetween } from "../palette";
import { amethystCrystal, caveWall } from "../painters/cave";
import { addCrystal, measureWallFoot } from "./caveShapes";
import { GlowHalo, GlowPool, useGlowMaterial } from "./glow";

export const amethystClusterFields = z.strictObject({
    size: z
        ._default(z.number().check(z.gte(0.5), z.lte(1.8)), 1.3)
        .check(
            z.describe("Metres from the floor to its tallest crystal's tip."),
        ),
    lightColor: colorField({ default: "#9a48ff" }).check(
        z.describe("The colour of its glow and its light."),
    ),
});

//  Forager's Crystal Cave and Core Keeper's crystal biomes light their
//  rooms from the crystals themselves: a violet glow on the crystal, a
//  halo in the air and a pool of its colour on the rock. A cluster grows
//  from the wall's foot, its crystals leaning out into the room.
export const amethystClusterProportions = {
    crystals: [5, 8] as const,
    /** A crystal's radius, a share of its length. */
    girth: 0.16,
    glow: { night: 1.1, day: 1.1 },
    halo: { size: 2.4, rise: 0.55, intensity: 0.5 },
    /** The pools of its colour on the floor before it and the wall
     *  behind it, as shares of its size, and their strength. */
    pools: { floor: 3, wall: 2.4, intensity: 0.45 },
    light: { intensity: 9, distance: 6, flicker: 0, priority: 1 },
};

/** What the cluster's build and view take. */
export type AmethystClusterShapeOptions = Pick<
    MapObjectBuildContext<
        MapObjectPlacement.Point,
        typeof amethystClusterFields
    >,
    "fields" | "seed" | "readGroundHeight"
>;

/** The cluster's faces by texture: its crystals, and a few stones of the
 *  wall's rock at their feet. */
export function shapeAmethystCluster({
    fields,
    seed,
    readGroundHeight,
}: AmethystClusterShapeOptions) {
    const foot = measureWallFoot(readGroundHeight);
    const random = createSeededRandom(seed);
    const builder = createMeshBuilder({ ground: foot });
    const [least, most] = amethystClusterProportions.crystals;
    const count = least + Math.floor(random() * (most - least + 1));
    const reach = fields.size * 0.45;
    for (let index = 0; index < count; index += 1) {
        //  The tallest first, at the middle against the wall; the rest
        //  shorter toward the cluster's sides and its front.
        const share = index === 0 ? 1 : drawBetween(random, 0.35, 0.8);
        const x = index === 0 ? 0 : drawBetween(random, -reach, reach);
        const length = fields.size * share;
        const radius = length * amethystClusterProportions.girth;
        //  Each crystal's foot clear of the wall by its own radius.
        const z =
            radius +
            (index === 0 ? 0.02 : drawBetween(random, 0.02, reach * 0.8));
        addCrystal(builder, {
            foot: [x, foot - 0.04, z],
            length,
            radius,
            lean: [(x / Math.max(reach, 1e-6)) * 0.3, 0.25],
        });
    }
    for (const side of [-1, 1])
        builder.addBox(
            caveWall,
            [side * reach - 0.12, foot - 0.04, 0.05],
            [side * reach + 0.12, foot + 0.14, 0.32],
            ["back", "bottom"],
        );
    return builder.build();
}

/** What `AmethystGlow` takes: the cluster's size and colour, its foot's
 *  height, and the light its crystals' glow follows. */
export interface AmethystGlowProps {
    size: number;
    lightColor: string;
    foot: number;
    lamp: RefObject<PointLightObject | null>;
}

/** A cluster's glow apart from its crystals: the pools of its colour on
 *  the floor and the wall, its halo and its light, which a gatherable
 *  drawn as a cluster lights the room with too. */
export function AmethystGlow({
    size,
    lightColor,
    foot,
    lamp,
}: AmethystGlowProps) {
    const { halo, pools, light } = amethystClusterProportions;
    const pool = useGlowMaterial(lightColor, pools.intensity);
    return (
        <>
            <GlowPool
                position={[0, foot + 0.03, size * 0.6]}
                size={[size * pools.floor, size * pools.floor * 0.7]}
                material={pool}
            />
            <GlowPool
                position={[0, foot + size * 0.55, 0.02]}
                size={[size * pools.wall, size * pools.wall * 0.8]}
                material={pool}
                onWall
            />
            <GlowHalo
                position={[0, foot + size * halo.rise, 0.45]}
                size={size * halo.size}
                color={lightColor}
                intensity={halo.intensity}
            />
            <PointLight
                ref={lamp}
                position={[0, foot + size * 0.6, 0.7]}
                color={lightColor}
                {...light}
            />
        </>
    );
}

function AmethystClusterView({
    fields,
    seed,
    readGroundHeight,
}: MapObjectViewProps<typeof amethystClusterFields>) {
    const lampRef = useRef<PointLightObject>(null);
    const parts = useMemo(
        () => shapeAmethystCluster({ fields, seed, readGroundHeight }),
        [fields, seed, readGroundHeight],
    );
    const foot = measureWallFoot(readGroundHeight);
    const { glow } = amethystClusterProportions;
    return (
        <>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    {...(texture === amethystCrystal && {
                        glow: {
                            color: fields.lightColor,
                            ...glow,
                            light: lampRef,
                        },
                    })}
                />
            ))}
            <AmethystGlow
                size={fields.size}
                lightColor={fields.lightColor}
                foot={foot}
                lamp={lampRef}
            />
        </>
    );
}

export const amethystCluster = defineMapObject("amethyst-cluster", {
    category: "lights",
    icon: { glyph: "✦", color: "#b878ff" },
    scales: false,
    help: "A cluster of amethyst crystals growing from a cave wall's foot, glowing violet with a light of their own at every hour. Place it at the wall's foot, its back to the wall.",
    fields: amethystClusterFields,
    build: ({ fields, readGroundHeight }) => {
        const foot = measureWallFoot(readGroundHeight);
        const { girth, halo, pools } = amethystClusterProportions;
        const size = fields.size;
        //  A crystal stands up to 0.45 of the size to a side, leans up to
        //  0.3 of its length further, and is its radius thick.
        const half = size * (0.45 + 0.3 + girth) + 0.12;
        //  Its foot up to its radius and 0.36 of the size out, and its tip
        //  a quarter of its length further.
        const depth = size * (2 * girth + 0.36 + 0.25) + 0.36;
        const top = size * Math.max(1.05, halo.rise + halo.size / 2);
        //  A leaning crystal's foot ring dips under its foot, sunk 0.04.
        const sink = 0.04 + size * 0.06;
        return {
            collider: {
                shape: box({ size: [size * 0.9, size, size * 0.6] }),
                offset: [0, foot + size / 2, size * 0.3],
            },
            bounds: {
                size: [
                    Math.max(half * 2, size * halo.size, size * pools.floor),
                    top + sink,
                    Math.max(depth, size * (0.6 + pools.floor * 0.35)),
                ],
                offset: [
                    0,
                    foot + (top - sink) / 2,
                    Math.max(depth, size * (0.6 + pools.floor * 0.35)) / 2,
                ],
            },
        };
    },
    view: AmethystClusterView,
});
