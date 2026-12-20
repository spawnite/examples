import {
    cylinder,
    defineMapObject,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, type Point } from "../meshes";
import { stoneWall } from "../painters/buildings";
import { brasswork, ironwork } from "../painters/furniture";

export const sprinklerFields = z.strictObject({});

//  A field sprinkler as the farming games stand one among their crops,
//  Stardew Valley's and Harvest Moon's: an iron standpipe on a stone
//  footing, a round brass head at a short crop's height, and four nozzles
//  turned out over the soil. 0.5 m across its nozzles.
export const sprinklerProportions = {
    footing: { radius: 0.12, height: 0.06 },
    pipe: { radius: 0.035, height: 0.45 },
    head: { radius: 0.09, height: 0.08 },
    nozzle: { length: 0.25, half: 0.025 },
};

/** Where the water leaves the sprinkler's head, in its own metres. */
export const sprinklerHead: Point = [
    0,
    sprinklerProportions.pipe.height + sprinklerProportions.head.height,
    0,
];

/** The sprinkler's footing, pipe, head and nozzles by texture. */
export function shapeSprinkler() {
    const { footing, pipe, head, nozzle } = sprinklerProportions;
    const builder = createMeshBuilder();
    builder.addRings(stoneWall, {
        rings: [
            { center: [0, 0, 0], radius: footing.radius },
            { center: [0, footing.height, 0], radius: footing.radius * 0.85 },
        ],
        sides: 8,
    });
    builder.addDisc(stoneWall, {
        center: [0, footing.height, 0],
        normal: [0, 1, 0],
        radius: footing.radius * 0.85,
        sides: 8,
        shade: 0.85,
    });
    builder.addRings(ironwork, {
        rings: [
            { center: [0, footing.height, 0], radius: pipe.radius },
            { center: [0, pipe.height, 0], radius: pipe.radius },
        ],
        sides: 8,
    });
    builder.addRings(brasswork, {
        rings: [
            { center: [0, pipe.height, 0], radius: pipe.radius },
            { center: [0, pipe.height, 0], radius: head.radius },
            {
                center: [0, pipe.height + head.height, 0],
                radius: head.radius * 0.6,
            },
        ],
        sides: 8,
    });
    builder.addDisc(brasswork, {
        center: sprinklerHead,
        normal: [0, 1, 0],
        radius: head.radius * 0.6,
        sides: 8,
        shade: 0.8,
    });
    const y = pipe.height + head.height / 2;
    for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
    ]) {
        const reach = head.radius + nozzle.length;
        const ends: Point[] = [
            [dx * head.radius, y, dz * head.radius],
            [dx * reach, y + nozzle.half, dz * reach],
        ];
        builder.addBox(
            brasswork,
            [
                Math.min(ends[0][0], ends[1][0]) - (dz ? nozzle.half : 0),
                y - nozzle.half,
                Math.min(ends[0][2], ends[1][2]) - (dx ? nozzle.half : 0),
            ],
            [
                Math.max(ends[0][0], ends[1][0]) + (dz ? nozzle.half : 0),
                y + nozzle.half,
                Math.max(ends[0][2], ends[1][2]) + (dx ? nozzle.half : 0),
            ],
        );
    }
    return builder.build();
}

/** The sprinkler, for a scene that stands one outside a map, such as at
 *  a plot a player bought it for. */
export function Sprinkler() {
    const parts = useMemo(() => shapeSprinkler(), []);
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

function SprinklerView(_: MapObjectViewProps<typeof sprinklerFields>) {
    return <Sprinkler />;
}

const { footing, pipe, head, nozzle } = sprinklerProportions;
const across = 2 * (head.radius + nozzle.length);
const height = pipe.height + head.height;

export const sprinkler = defineMapObject("sprinkler", {
    category: "props",
    icon: { glyph: "⛲", color: "#5b6670" },
    scales: false,
    help: "A field sprinkler on a stone footing: an iron standpipe, a round brass head and four nozzles turned out over the soil, at a short crop's height.",
    fields: sprinklerFields,
    build: () => ({
        collider: {
            shape: cylinder({ radius: footing.radius, height }),
            offset: [0, height / 2, 0],
        },
        bounds: { size: [across, height, across], offset: [0, height / 2, 0] },
    }),
    view: SprinklerView,
});
