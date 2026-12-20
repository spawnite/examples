import {
    colorField,
    defineMapObject,
    Emitter,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import {
    createMeshBuilder,
    measureBoundsBetween,
    measureWallMount,
} from "../meshes";
import { torchFlame } from "../painters/fire";
import { ironwork, trimWood } from "../painters/furniture";
import { bark } from "../painters/nature";
import { embers } from "../particles";
import { Flame, measureFlameReach } from "./flame";

export const wallTorchFields = z.strictObject({
    mountHeight: z
        ._default(z.number().check(z.gte(0.5), z.lte(4)), 2.1)
        .check(
            z.describe(
                "Metres over the ground 0.6 m in front of the wall: the wall stands behind its position, the torch out along +z.",
            ),
        ),
    lightColor: colorField({ default: "#ff9a45" }).check(
        z.describe("The colour of its light and of the glow round its flame."),
    ),
    lightIntensity: z
        ._default(z.number().check(z.gte(0), z.lte(40)), 7)
        .check(
            z.describe(
                "Its light's strength in candela, which lights the wall round it and the floor under it.",
            ),
        ),
    lightDistance: z
        ._default(z.number().check(z.gte(3), z.lte(14)), 7)
        .check(
            z.describe(
                "Metres its light reaches, a wider pool on the floor and the walls at more.",
            ),
        ),
    lit: z
        ._default(z.boolean(), true)
        .check(
            z.describe(
                "Burning: unlit, its flame, glow, light and embers are out.",
            ),
        ),
    //  Unity, Unreal, Godot, Roblox and PlayCanvas give a light no day
    //  level: a game's script sets its intensity from the clock, as
    //  Roblox's by `ClockTime`. The reference's torch burns whole by day,
    //  and the kit's door lantern at 0.15.
    dayShare: z
        ._default(z.number().check(z.gte(0), z.lte(1)), 1)
        .check(
            z.describe(
                "Its light's share by day, 0 to 1: a torch in the sun can burn lower.",
            ),
        ),
});

//  The reference's wall torch: an iron plate 0.2 by 0.34 on the wall, a
//  bracket 0.3 out, a bark handle from 0.22 under the mount to 0.3 over
//  it, leaning out 0.28 radians, wrapped in pitch at its tip; a flame 0.56
//  by 0.8; a light of 7 over 7 m, flickering 0.45, the pool's priority 1,
//  burning day and night.
export const wallTorchLight = {
    intensity: 7,
    distance: 7,
    flicker: 0.45,
    priority: 1,
};

export const wallTorchProportions = {
    handleFoot: [0, -0.22, 0.26] as const,
    handleTip: [0, 0.3, 0.26 + Math.sin(0.28) * 0.5] as const,
    flame: [0.56, 0.8] as const,
    haloScale: 2.4,
    //  The flame's foot over the handle's tip.
    flameLift: 0.01,
    //  A third of a campfire's embers, from the flame's middle.
    emberRate: 1 / 3,
    emberLift: 0.3,
};

/** What the wall torch's build and view take. */
export type WallTorchShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof wallTorchFields>,
    "fields" | "readGroundHeight"
>;

/** Where the torch is mounted: its height over the ground in front of the
 *  wall, in the object's own metres. */
export function measureWallTorch({
    fields,
    readGroundHeight,
}: WallTorchShapeOptions) {
    const mount = measureWallMount(readGroundHeight, fields.mountHeight);
    const [, tipY, tipZ] = wallTorchProportions.handleTip;
    return { mount, tip: [0, mount + tipY, tipZ] as const };
}

/** The wall torch's plate, bracket, handle and pitch by texture. */
export function shapeWallTorch(options: WallTorchShapeOptions) {
    const { mount } = measureWallTorch(options);
    const { handleFoot, handleTip } = wallTorchProportions;
    const builder = createMeshBuilder({ ground: mount - 1 });
    builder.addBox(
        ironwork,
        [-0.1, mount - 0.17, 0],
        [0.1, mount + 0.17, 0.04],
    );
    builder.addBox(
        ironwork,
        [-0.025, mount - 0.025, 0.04],
        [0.025, mount + 0.025, 0.34],
    );
    builder.addBox(ironwork, [-0.07, mount - 0.05, 0.19], [0.07, mount, 0.33]);
    const foot = [handleFoot[0], mount + handleFoot[1], handleFoot[2]] as const;
    const tip = [handleTip[0], mount + handleTip[1], handleTip[2]] as const;
    builder.addRings(bark, {
        rings: [
            { center: foot, radius: 0.05 },
            { center: tip, radius: 0.065 },
        ],
        sides: 6,
    });
    //  The pitch wrapped round the handle's last 0.14 m.
    const wrapFoot = [
        tip[0],
        tip[1] - 0.14,
        tip[2] - 0.14 * Math.tan(0.28),
    ] as const;
    builder.addRings(trimWood, {
        rings: [
            { center: wrapFoot, radius: 0.085, shade: 0.35 },
            { center: tip, radius: 0.08, shade: 0.35 },
        ],
        sides: 6,
    });
    return builder.build();
}

/** What `WallTorchView` takes: the torch's fields, its seed and the
 *  ground under it. */
export type WallTorchViewProps = Pick<
    MapObjectViewProps<typeof wallTorchFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** The wall torch as its map object draws it, for a scene that lights
 *  or puts out a torch of its own: its ironwork and handle, and while
 *  `lit`, its flame, light and embers. */
export function WallTorchView({
    fields,
    seed,
    readGroundHeight,
}: WallTorchViewProps) {
    const { parts, tip } = useMemo(
        () => ({
            parts: shapeWallTorch({ fields, readGroundHeight }),
            tip: measureWallTorch({ fields, readGroundHeight }).tip,
        }),
        [fields, readGroundHeight],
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
                    position={[
                        tip[0],
                        tip[1] + wallTorchProportions.flameLift,
                        tip[2],
                    ]}
                    size={wallTorchProportions.flame}
                    atlas={torchFlame}
                    light={{
                        color: fields.lightColor,
                        ...wallTorchLight,
                        intensity: fields.lightIntensity,
                        distance: fields.lightDistance,
                    }}
                    lightHeight={0.65}
                    haloScale={wallTorchProportions.haloScale}
                    seed={seed}
                    dayShare={fields.dayShare}
                />
            )}
            {fields.lit && (
                <group
                    position={[
                        tip[0],
                        tip[1] + wallTorchProportions.emberLift,
                        tip[2],
                    ]}
                >
                    <Emitter
                        effect={embers}
                        rateMultiplier={wallTorchProportions.emberRate}
                    />
                </group>
            )}
        </group>
    );
}

export const wallTorch = defineMapObject("wall-torch", {
    category: "lights",
    icon: { glyph: "ǂ", color: "#ff9a45" },
    scales: false,
    help: "A torch on an iron bracket on a wall, lit day and night.",
    fields: wallTorchFields,
    build: (options) => {
        const { mount, tip } = measureWallTorch(options);
        //  The plate, bracket and handle, and the flame with its glow,
        //  which turn to the camera round the tip.
        return {
            bounds: measureBoundsBetween(
                {
                    min: [-0.1, mount - 0.25, 0],
                    max: [0.1, mount + 0.35, 0.42],
                },
                measureFlameReach({
                    position: [
                        tip[0],
                        tip[1] + wallTorchProportions.flameLift,
                        tip[2],
                    ],
                    size: wallTorchProportions.flame,
                    haloScale: wallTorchProportions.haloScale,
                }),
            ),
        };
    },
    view: WallTorchView,
});
