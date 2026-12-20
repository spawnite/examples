import {
    cylinder,
    defineMapObject,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
    createSeededRandom,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import {
    createMeshBuilder,
    createTurn,
    measureFooting,
    type Point,
} from "../meshes";
import { signBoard, trimWood } from "../painters/furniture";
import { addStone } from "./rock";

export const signpostFields = z.strictObject({
    boards: z
        ._default(z.int().check(z.gte(1), z.lte(3)), 2)
        .check(
            z.describe(
                "How many arrow boards, alternating sides down the post, each turned a little by the seed.",
            ),
        ),
});

//  The reference's signpost: a post 2.3 m high and 0.16 square under a cap
//  0.24 across and a 0.1 m knob; arrow boards 1.15 by 0.42 by 0.07 with a
//  0.24 m point, the first centred 1.85 up and each next 0.55 lower,
//  alternating sides, turned ±0.35 and the second a further ±0.5; three
//  mossy stones 0.22 m out at its foot.
export const signpostProportions = {
    post: 2.3,
    boardLength: 1.15,
    boardHeight: 0.42,
    point: 0.24,
    firstBoard: 1.85,
    boardStep: 0.55,
};

/** What the signpost's build and view take. */
export type SignpostShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof signpostFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** The lowest ground under the post and its stones. */
const measureSignpostFooting = ({
    readGroundHeight,
}: Pick<SignpostShapeOptions, "readGroundHeight">) =>
    measureFooting({ width: 0.6, depth: 0.6, readGroundHeight });

/** The signpost's faces by texture: its post down to the footing, its
 *  boards and the stones at its foot. */
export function shapeSignpost({
    fields,
    seed,
    readGroundHeight,
}: SignpostShapeOptions) {
    const { post, boardLength, boardHeight, point, firstBoard, boardStep } =
        signpostProportions;
    const random = createSeededRandom(seed);
    const ground = measureSignpostFooting({ readGroundHeight });
    const builder = createMeshBuilder({ ground });
    builder.addBox(trimWood, [-0.08, ground, -0.08], [0.08, post - 0.05, 0.08]);
    builder.addBox(
        trimWood,
        [-0.12, post - 0.05, -0.12],
        [0.12, post + 0.03, 0.12],
    );
    builder.addBox(
        trimWood,
        [-0.05, post + 0.03, -0.05],
        [0.05, post + 0.13, 0.05],
        ["bottom"],
    );
    for (let index = 0; index < fields.boards; index += 1) {
        const side = index % 2 === 0 ? 1 : -1;
        const y = firstBoard - index * boardStep;
        const yawRadians =
            (random() * 2 - 1) * 0.35 +
            (index === 1 ? (random() * 2 - 1) * 0.5 : 0);
        const turnBoard = createTurn(yawRadians);
        const inner = side * 0.02;
        const outer = side * (0.02 + boardLength);
        const [left, right] = side > 0 ? [inner, outer] : [outer, inner];
        const [z0, z1] = [0.085, 0.155];
        builder.addBox(
            signBoard,
            [left, y - boardHeight / 2, z0],
            [right, y + boardHeight / 2, z1],
            [],
            turnBoard,
        );
        //  The arrow's point, a wedge past the board's outer end.
        const tip: Point = [outer + side * point, y, 0];
        const at = (x: number, height: number, z: number) =>
            turnBoard([x, height, z]);
        for (const z of [z0, z1]) {
            const corners = [
                at(outer, y - boardHeight / 2, z),
                at(tip[0], y, z),
                at(outer, y + boardHeight / 2, z),
            ] as const;
            const facesFront = (z === z1) === side > 0;
            builder.addTriangle(
                signBoard,
                facesFront ? corners : [corners[0], corners[2], corners[1]],
                facesFront
                    ? [
                          [outer, y - boardHeight / 2],
                          [tip[0], y],
                          [outer, y + boardHeight / 2],
                      ]
                    : [
                          [outer, y - boardHeight / 2],
                          [outer, y + boardHeight / 2],
                          [tip[0], y],
                      ],
            );
        }
        for (const edge of [1, -1]) {
            const edgeY = y + (edge * boardHeight) / 2;
            const corners = [
                at(outer, edgeY, z0),
                at(tip[0], y, z0),
                at(tip[0], y, z1),
                at(outer, edgeY, z1),
            ] as const;
            //  Laid in this order, the upper edge of a right-hand board
            //  faces in; each other edge flips with it.
            const isInward = edge > 0 === side > 0;
            builder.addQuad(signBoard, {
                corners: isInward
                    ? [corners[3], corners[2], corners[1], corners[0]]
                    : corners,
                from: [0, 0],
                to: [point, 0.07],
            });
        }
    }
    for (let stone = 0; stone < 3; stone += 1) {
        const angle = ((stone + random() * 0.5) / 3) * Math.PI * 2;
        addStone(builder, {
            center: [Math.cos(angle) * 0.22, ground, Math.sin(angle) * 0.22],
            halfExtents: [0.2, 0.14, 0.18],
            yawRadians: random() * Math.PI * 2,
            seed: Math.floor(random() * 2 ** 31),
        });
    }
    return builder.build();
}

function SignpostView(props: MapObjectViewProps<typeof signpostFields>) {
    const { fields, seed, readGroundHeight } = props;
    const parts = useMemo(
        () => shapeSignpost({ fields, seed, readGroundHeight }),
        //  A new ground read comes with each change of the ground under it.
        [fields, seed, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const signpost = defineMapObject("signpost", {
    category: "props",
    icon: { glyph: "⇆", color: "#91683f" },
    scales: false,
    help: "A wooden post with arrow boards pointing either way, mossy stones at its foot.",
    fields: signpostFields,
    build: ({ readGroundHeight }) => {
        const footing = measureSignpostFooting({ readGroundHeight });
        const top = signpostProportions.post + 0.13;
        //  A board turned toward the corner reaches its point's length out.
        const reach = 0.02 + 1.15 + 0.24 + 0.05;
        return {
            collider: {
                shape: cylinder({ radius: 0.22, height: top - footing }),
                offset: [0, (top + footing) / 2, 0],
            },
            bounds: {
                size: [reach * 2, top - footing + 0.1, reach * 2],
                offset: [0, (top + footing - 0.1) / 2, 0],
            },
        };
    },
    view: SignpostView,
});
