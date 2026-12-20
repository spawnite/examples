import {
    box,
    defineMapObject,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, type Point } from "../meshes";
import { planks } from "../painters/buildings";
import { mineTimber } from "../painters/cave";
import { ironwork } from "../painters/furniture";
import { rope } from "../painters/props";
import { addRod } from "./boat";

export const winchFields = z.strictObject({
    rope: z
        ._default(z.number().check(z.gte(0), z.lte(4)), 1)
        .check(
            z.describe(
                "Metres of rope run out flat along the floor from the sill, ending in a hook. Set it to 0 to end the rope at the sill, for a floor that rises or drops ahead of it.",
            ),
        ),
});

//  Stardew Valley's and Graveyard Keeper's mines, and Sun Haven's, end a
//  cart track at a hand windlass: a rope drum on an iron axle between two
//  timber trestles, turned by a crank, with a heavy sill before it that
//  stops the cart. The kit's winch is built from the timber set's wood
//  and iron, so it reads as the same carpentry as the walls' frames. Its
//  drum runs along x, its back on -z, and its rope runs out along +z.
export const winchProportions = {
    /** Metres from the middle to each trestle's middle. */
    trestle: 0.38,
    timber: 0.1,
    /** Metres each trestle's feet stand before and behind the axle. */
    splay: 0.3,
    axle: { height: 0.92, radius: 0.035, reach: 0.5 },
    drum: { half: 0.27, coil: 0.2, flange: 0.29 },
    sill: { height: 0.26, depth: 0.16 },
    crank: { arm: 0.28, grip: 0.16 },
    /** The rope's radius. */
    cord: 0.022,
};

/** What the winch's build and view take. */
export type WinchShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof winchFields>,
    "fields"
>;

/** Where the rope lies on the floor: where it meets it past the sill,
 *  0.2 m out or at the hook where that is nearer, and its hook, `rope`
 *  metres past the sill. None for a rope wound all on the drum. */
//  ponytail: the run lies flat at the winch's own floor, so it suits a
//  rail on level floor; a game whose floor rises or drops under it sets
//  `rope` to 0. A run that follows the floor would lift the ceiling,
//  once a game needs one.
export function measureWinchRope({ fields }: WinchShapeOptions): Point[] {
    if (fields.rope <= 0) return [];
    const { splay, sill, cord } = winchProportions;
    const front = splay + sill.depth / 2;
    const reach = front + fields.rope;
    const meet = Math.min(front + 0.2, reach);
    return meet < reach
        ? [
              [0, cord, meet],
              [0, cord, reach],
          ]
        : [[0, cord, reach]];
}

/** The winch's faces by texture: two trestles on a front and a back sill,
 *  the axle with its drum of wound rope, the crank on its +x end, and the
 *  rope from the drum's front over the sill to its hook. */
export function shapeWinch({ fields }: WinchShapeOptions) {
    const { trestle, timber, splay, axle, drum, sill, crank, cord } =
        winchProportions;
    const builder = createMeshBuilder();
    const half = timber / 2;
    const outer = trestle + half;
    //  Each trestle is an A of two legs from its feet up to a cap under
    //  the axle, with an iron plate where the axle bears. A leg's foot
    //  stands its girth up, set in its sill, so the slanted leg's end
    //  stays above the floor.
    for (const side of [-1, 1]) {
        const x = side * trestle;
        for (const end of [-1, 1])
            addRod(
                builder,
                mineTimber,
                [x, half, end * splay],
                [x, axle.height - axle.radius, end * 0.04],
                half,
            );
        builder.addBox(
            mineTimber,
            [x - half, axle.height - 0.1, -0.1],
            [x + half, axle.height - axle.radius, 0.1],
            ["bottom"],
        );
        //  The plate on the trestle's outer face, its corners ordered so
        //  its faces point out on either side.
        const inner = x + side * half;
        const plate = inner + side * 0.02;
        builder.addBox(
            ironwork,
            [Math.min(inner, plate), axle.height - 0.08, -0.08],
            [Math.max(inner, plate), axle.height + 0.08, 0.08],
            [],
        );
    }
    //  The front sill is the track's stop, a heavy beam across the rails
    //  with iron plates where a cart's buffers strike; the back one ties
    //  the trestles' other feet.
    for (const end of [-1, 1]) {
        const z = end * splay;
        const height = end > 0 ? sill.height : sill.height * 0.5;
        builder.addBox(
            mineTimber,
            [-outer, 0, z - sill.depth / 2],
            [outer, height, z + sill.depth / 2],
            ["bottom"],
        );
    }
    for (const side of [-1, 1])
        builder.addBox(
            ironwork,
            [side * 0.32 - 0.06, sill.height * 0.25, splay + sill.depth / 2],
            [
                side * 0.32 + 0.06,
                sill.height * 0.85,
                splay + sill.depth / 2 + 0.02,
            ],
            [],
        );
    const [ax, ay] = [axle.reach, axle.height];
    addRod(builder, ironwork, [-ax, ay, 0], [ax, ay, 0], axle.radius, 6);
    //  The drum: rope wound between two wooden flanges.
    builder.addRings(rope, {
        rings: [
            { center: [-drum.half, ay, 0], radius: drum.coil },
            { center: [drum.half, ay, 0], radius: drum.coil },
        ],
        sides: 10,
    });
    for (const side of [-1, 1]) {
        const x = side * (drum.half + 0.02);
        builder.addRings(planks, {
            rings: [
                { center: [x - 0.02, ay, 0], radius: drum.flange },
                { center: [x + 0.02, ay, 0], radius: drum.flange },
            ],
            sides: 10,
        });
        for (const face of [-1, 1])
            builder.addDisc(planks, {
                center: [x + face * 0.02, ay, 0],
                normal: [face, 0, 0],
                radius: drum.flange,
                sides: 10,
                shade: 0.85,
            });
    }
    //  The crank: an iron arm down from the axle's +x end, a wooden grip
    //  out from its foot.
    const arm: Point = [ax, ay - crank.arm, 0];
    addRod(builder, ironwork, [ax, ay, 0], arm, 0.022);
    addRod(builder, mineTimber, arm, [ax + crank.grip, arm[1], 0], 0.03, 6);
    //  The rope leaves the drum's front low, drops over the sill and runs
    //  out along the floor to an iron hook.
    const leave: Point = [0, ay - drum.coil * 0.4, drum.coil * 0.9];
    const over: Point = [0, sill.height + cord, splay + sill.depth / 2];
    const run = measureWinchRope({ fields });
    [leave, over, ...run].forEach((point, index, points) => {
        if (index > 0) addRod(builder, rope, points[index - 1], point, cord, 4);
    });
    const hook = run.at(-1);
    if (hook) {
        //  The hook's ring rests on the floor.
        const ring = 0.05;
        const [, , z] = hook;
        builder.addRings(ironwork, {
            rings: [
                { center: [0, ring, z - 0.02], radius: ring },
                { center: [0, ring, z + 0.04], radius: ring },
            ],
            sides: 6,
        });
    }
    return builder.build();
}

/** The winch's collider: the trestles and the sills, a box from its back
 *  sill to its front, the crank's grip a hand's to reach past. */
export function measureWinchCollider() {
    const { trestle, timber, splay, axle, sill, drum } = winchProportions;
    const across = 2 * (trestle + timber / 2);
    const deep = 2 * splay + sill.depth;
    const height = axle.height + drum.flange;
    const size: [number, number, number] = [across, height, deep];
    return { size, height };
}

function WinchView({ fields }: MapObjectViewProps<typeof winchFields>) {
    const parts = useMemo(() => shapeWinch({ fields }), [fields]);
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const winch = defineMapObject("winch", {
    category: "props",
    icon: { glyph: "⊜", color: "#8c745b" },
    scales: false,
    help: "A hand winch at a cart track's end: a rope drum on two timber trestles with a crank, behind a sill that stops the cart. Its rope runs out along its front, flat at its own floor: turn it to face down a level track, or set rope to 0.",
    fields: winchFields,
    build: ({ fields }) => {
        const { size, height } = measureWinchCollider();
        const { splay, sill, axle } = winchProportions;
        const front = splay + sill.depth / 2 + fields.rope + 0.1;
        const back = splay + sill.depth / 2;
        //  The crank's grip, and its girth, reach past the axle's +x end.
        const wide = 2 * (axle.reach + winchProportions.crank.grip + 0.03);
        return {
            collider: {
                shape: box({ size }),
                offset: [0, height / 2, 0],
            },
            bounds: {
                size: [wide, height, front + back],
                offset: [0, height / 2, (front - back) / 2],
            },
        };
    },
    view: WinchView,
});
