import {
    box,
    defineMapObject,
    MapObjectPlacement,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { Matrix4 } from "three";
import { KitMesh } from "../kitMesh";
import { createTurn, mergeByTexture, type Point } from "../meshes";
import {
    fenceFields,
    fenceProportions,
    measureFence,
    measureFenceSlabs,
    shapeFence,
    type FenceShapeOptions,
} from "./fence";

export const henYardFields = z.strictObject({
    gate: z
        ._default(z.boolean(), true)
        .check(
            z.describe(
                "A gap in the middle of its front fence, a gate's width, for a keeper to walk in.",
            ),
        ),
    height: fenceFields.shape.height,
});

//  Luminati's hen yard is a fenced run about 14 by 2.8 m, its bounds kept
//  as data for the hens that live in it. Ours is a rectangle placed in the
//  map, fenced round with the kit's own fence and a gap of 1.1 m in its
//  front, and its pen, the ground inside the posts, read by
//  `measureHenYardPen` from the same fields and size, so a game's hens
//  stay inside it.
export const henYardProportions = {
    gate: 1.1,
    //  Metres the pen keeps in from the posts' middles.
    inset: 0.25,
};

/** What the hen yard's build and view take, and whether its fence runs
 *  along its back, which a yard against a wall, such as a barn's, leaves
 *  to the wall. */
export type HenYardShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Rectangle, typeof henYardFields>,
    "fields" | "seed" | "placement" | "readGroundHeight"
> & {
    /** @defaultValue `true` */
    back?: boolean;
};

/** The gate's gap along a yard `width` metres wide: 1.1 m, narrowed to
 *  leave a quarter metre of fence at each corner, and none where the yard
 *  is too narrow for one. */
const measureGateWidth = (
    { gate }: Pick<z.output<typeof henYardFields>, "gate">,
    width: number,
) => (gate ? Math.max(0, Math.min(henYardProportions.gate, width - 0.5)) : 0);

/** The ground inside a hen yard's fence, in the yard's own metres from
 *  its middle, and its gate's gap along its front: where its hens may
 *  walk, and the way out. */
export function measureHenYardPen({
    fields,
    placement,
}: Pick<HenYardShapeOptions, "fields" | "placement">) {
    const [width, depth] = placement.size;
    const { inset } = henYardProportions;
    const gateWidth = measureGateWidth(fields, width);
    return {
        min: [-width / 2 + inset, -depth / 2 + inset] as const,
        max: [width / 2 - inset, depth / 2 - inset] as const,
        gate:
            gateWidth > 0
                ? { center: [0, depth / 2] as const, width: gateWidth }
                : null,
    };
}

/** One run of the yard's fence: where it starts, the way it runs and how
 *  long, and whether it draws its first post. */
interface YardRun {
    start: readonly [x: number, z: number];
    yawRadians: number;
    length: number;
    startPost: boolean;
}

/** The yard's fence runs, clockwise from its back left as the camera sees
 *  it: each corner draws one post, and the gate's two sides stand one each.
 *  With no back, the right side draws its own post at the back. */
function layOutRuns({
    fields,
    placement,
    back = true,
}: Pick<HenYardShapeOptions, "fields" | "placement" | "back">): YardRun[] {
    const [width, depth] = placement.size;
    const [halfWidth, halfDepth] = [width / 2, depth / 2];
    const gap = measureGateWidth(fields, width);
    //  +x at a yaw of 0; a quarter turn runs toward -z.
    const runs: YardRun[] = [
        ...(back
            ? [
                  {
                      start: [-halfWidth, -halfDepth] as const,
                      yawRadians: 0,
                      length: width,
                      startPost: false,
                  },
              ]
            : []),
        {
            start: [halfWidth, -halfDepth],
            yawRadians: -Math.PI / 2,
            length: depth,
            startPost: !back,
        },
    ];
    const front = (width - gap) / 2;
    if (gap > 0)
        runs.push(
            {
                start: [halfWidth, halfDepth],
                yawRadians: Math.PI,
                length: front,
                startPost: false,
            },
            {
                start: [-gap / 2, halfDepth],
                yawRadians: Math.PI,
                length: front,
                startPost: true,
            },
        );
    else
        runs.push({
            start: [halfWidth, halfDepth],
            yawRadians: Math.PI,
            length: width,
            startPost: false,
        });
    runs.push({
        start: [-halfWidth, halfDepth],
        yawRadians: Math.PI / 2,
        length: depth,
        startPost: false,
    });
    return runs;
}

/** A point in a run's own frame, +x along it, in the yard's. */
const placeOnRun =
    ({ start, yawRadians }: Pick<YardRun, "start" | "yawRadians">) =>
    (point: Point): Point => {
        const [x, y, z] = createTurn(yawRadians)(point);
        return [start[0] + x, y, start[1] + z];
    };

/** A run's fence options, its ground read in its own frame. */
function measureRunFence(
    { fields, seed, readGroundHeight }: HenYardShapeOptions,
    { start, yawRadians, length, startPost }: YardRun,
    index: number,
): FenceShapeOptions {
    const place = placeOnRun({ start, yawRadians });
    const ground = (x: number, z: number) => {
        const [yardX, , yardZ] = place([x, 0, z]);
        return readGroundHeight(yardX, yardZ);
    };
    return {
        fields: fenceFields.parse({ height: fields.height, startPost }),
        seed: seed + index * 7919,
        placement: { length, rise: ground(length, 0) - ground(0, 0) },
        readGroundHeight: ground,
    };
}

/** The yard's fence by texture, every run merged into one geometry each. */
export function shapeHenYard(options: HenYardShapeOptions) {
    return mergeByTexture(
        layOutRuns(options).flatMap((run, index) => {
            const turn = new Matrix4()
                .makeRotationY(run.yawRadians)
                .setPosition(run.start[0], 0, run.start[1]);
            return shapeFence(measureRunFence(options, run, index)).map(
                ({ texture, geometry }) => ({
                    texture,
                    geometry: geometry.applyMatrix4(turn),
                }),
            );
        }),
    );
}

function HenYardView(
    props: MapObjectViewProps<
        typeof henYardFields,
        MapObjectPlacement.Rectangle
    >,
) {
    const { fields, seed, placement, readGroundHeight } = props;
    const parts = useMemo(
        () => shapeHenYard({ fields, seed, placement, readGroundHeight }),
        //  A new ground read comes with each change of the ground under it.
        [fields, seed, placement, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** The yard's fence slabs as colliders, in the yard's own metres, and
 *  the heights its posts reach over and under its middle's ground. */
export function measureHenYardColliders(options: HenYardShapeOptions) {
    const collider: ColliderOptions[] = [];
    let top = 0;
    let bottom = 0;
    layOutRuns(options).forEach((run, index) => {
        const runFence = measureRunFence(options, run, index);
        for (const { base, height } of measureFence(runFence).posts) {
            top = Math.max(top, base + height + fenceProportions.point);
            bottom = Math.min(bottom, base - fenceProportions.root);
        }
        const place = placeOnRun(run);
        for (const { size, offset, tiltRadians } of measureFenceSlabs(
            runFence,
        )) {
            collider.push({
                shape: box({ size }),
                offset: place(offset),
                //  Three's order tilts the slab along its slope first,
                //  in the run's own axes, then turns it by the run's yaw.
                rotation: [0, run.yawRadians, tiltRadians],
            });
        }
    });
    return { collider, top, bottom };
}

export const henYard = defineMapObject("hen-yard", {
    category: "props",
    placement: MapObjectPlacement.Rectangle,
    icon: { glyph: "▭", color: "#91683f" },
    help: "A fenced yard for hens, about 14 by 2.8 m, with a gap in its front fence; its pen inside the posts is where a game's hens walk.",
    fields: henYardFields,
    build: (options) => {
        const [width, depth] = options.placement.size;
        const { collider, top, bottom } = measureHenYardColliders(options);
        return {
            collider,
            bounds: {
                size: [width + 0.4, top - bottom + 0.1, depth + 0.4],
                offset: [0, (top + bottom) / 2, 0],
            },
        };
    },
    view: HenYardView,
});
