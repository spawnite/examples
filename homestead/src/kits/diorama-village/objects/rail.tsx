import {
    defineMapObject,
    MapObjectPlacement,
    type MapObjectBuildContext,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder } from "../meshes";
import { mineTimber, railIron } from "../painters/cave";

export const railFields = z.strictObject({
    gauge: z
        ._default(z.number().check(z.gte(0.4), z.lte(1.2)), 0.64)
        .check(z.describe("Metres between the two rails.")),
});

//  Sun Haven's railed mine floors and Stardew Valley's cart route lay a
//  narrow track of two iron rails on wooden sleepers, flush with the
//  floor, which a player walks over.
export const railProportions = {
    sleeper: { spacing: 0.55, along: 0.16, height: 0.06, overhang: 0.2 },
    rail: { width: 0.05, height: 0.06 },
};

/** Where a track's sleepers stand along its line, and the run of rail
 *  from each to the next: evenly from end to end, 0.55 m apart at most,
 *  or one sleeper under a 0.4 m stub on a line shorter than that. */
export function measureRailSleepers(length: number) {
    const { spacing } = railProportions.sleeper;
    const count = Math.max(1, Math.floor(length / spacing) + 1);
    const between = count > 1 ? length / (count - 1) : 0;
    return {
        sleepers: Array.from({ length: count }, (_, index) => index * between),
        run: count > 1 ? between : 0.4,
    };
}

/** What the track's build and view take. */
export type RailShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Line, typeof railFields>,
    "fields" | "placement" | "readGroundHeight"
>;

/** The track's faces by texture: a sleeper every 0.55 m along its line,
 *  each on the floor under it, and two rails over them that step with
 *  the floor. */
export function shapeRail({
    fields,
    placement,
    readGroundHeight,
}: RailShapeOptions) {
    const { sleeper, rail } = railProportions;
    const { length } = placement;
    const half = fields.gauge / 2 + sleeper.overhang;
    const builder = createMeshBuilder({ ground: readGroundHeight(0, 0) });
    const { sleepers, run } = measureRailSleepers(length);
    sleepers.forEach((x, index) => {
        const floor = readGroundHeight(x, 0);
        builder.addBox(
            mineTimber,
            [x - sleeper.along / 2, floor - 0.02, -half],
            [x + sleeper.along / 2, floor + sleeper.height, half],
            ["bottom"],
        );
        //  The rails run from this sleeper to the next, so a rise in the
        //  floor steps them with it.
        if (index + 1 === sleepers.length && sleepers.length > 1) return;
        for (const side of [-1, 1]) {
            const z = (side * fields.gauge) / 2;
            builder.addBox(
                railIron,
                [x, floor + sleeper.height, z - rail.width / 2],
                [
                    x + run,
                    floor + sleeper.height + rail.height,
                    z + rail.width / 2,
                ],
                ["bottom"],
            );
        }
    });
    return builder.build();
}

function RailView(
    props: MapObjectViewProps<typeof railFields, MapObjectPlacement.Line>,
) {
    const { fields, placement, readGroundHeight } = props;
    const parts = useMemo(
        () => shapeRail({ fields, placement, readGroundHeight }),
        [fields, placement, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh
            key={texture.name}
            texture={texture}
            geometry={geometry}
            castShadow={false}
        />
    ));
}

export const rail = defineMapObject("rail", {
    category: "props",
    placement: MapObjectPlacement.Line,
    icon: { glyph: "≡", color: "#45434f" },
    help: "A mine cart's track along a line: two iron rails on wooden sleepers, flush with the floor, which a character walks over.",
    fields: railFields,
    build: ({ fields, placement, readGroundHeight }) => {
        const { sleeper, rail: bar } = railProportions;
        const half = fields.gauge / 2 + sleeper.overhang;
        const { length } = placement;
        //  The floors under the sleepers the shape lays, each rail on its
        //  sleeper's floor.
        const { sleepers, run } = measureRailSleepers(length);
        const floors = sleepers.map((x) => readGroundHeight(x, 0));
        const top = Math.max(...floors) + sleeper.height + bar.height;
        const bottom = Math.min(...floors) - 0.02;
        const left = -sleeper.along / 2;
        const right = sleepers.length > 1 ? length + sleeper.along / 2 : run;
        return {
            bounds: {
                size: [right - left, top - bottom, half * 2],
                offset: [(left + right) / 2, (top + bottom) / 2, 0],
            },
        };
    },
    view: RailView,
});
