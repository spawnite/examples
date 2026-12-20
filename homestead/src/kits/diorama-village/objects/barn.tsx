import {
    box,
    defineMapObject,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type PixelTexture,
    type Position,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { Matrix4 } from "three";
import { KitMesh } from "../kitMesh";
import { Lantern } from "./lantern";
import {
    createMeshBuilder,
    measureFooting,
    mergeByTexture,
    type MeshBuilder,
    type Point,
} from "../meshes";
import { crate, ironwork } from "../painters/furniture";
import {
    barnBoards,
    paintedTrim,
    planks,
    stoneWall,
    thatch,
} from "../painters/buildings";
import { fenceFields } from "./fence";
import { houseLanternLight, houseLanternProportions } from "./house";
import {
    henYardFields,
    measureHenYardColliders,
    measureHenYardPen,
    shapeHenYard,
} from "./henYard";

//  Stardew Valley's barn and Hay Day's are red board barns under a
//  gambrel roof, their wide doors braced with white crosses and a hayloft
//  over them; Unity's and Godot's barns are modelled assets. The kit's is
//  built from these few numbers at the house's construction: a stone
//  plinth, board walls, a roof of two pitches each side, the gable and
//  its door toward the camera, and its yard fenced as the hen yard is.
export const barnProportions = {
    plinth: 0.3,
    eaves: 2.8,
    //  The lower pitch from the eaves to the knee, and the upper to the
    //  ridge, and the share of the half width the upper spans.
    lowerPitchRadians: (62 * Math.PI) / 180,
    upperPitchRadians: (26 * Math.PI) / 180,
    upperShare: 0.55,
    overhang: 0.3,
    roofThickness: 0.2,
    door: { width: 2.6, height: 2.5 },
    loft: { width: 1.3, height: 1.1 },
    trim: 0.14,
    trough: { length: 1.6, width: 0.6, height: 0.55 },
};

const describe = (help: string) => z.describe(help);

/** The shallowest yard a barn fences, in metres. */
const minYardDepth = 1.5;

//  The trough keeps 0.3 m from the door and 0.4 m from the yard's side
//  fence, and is no shorter than 0.6 m.
const troughClear = { door: 0.3, fence: 0.4, shortest: 0.6 };

/** The narrowest barn that fences a yard: its door and, either side, the
 *  shortest trough with its clearances. */
const minYardWidth =
    barnProportions.door.width +
    2 * (troughClear.door + troughClear.fence + troughClear.shortest);

export const barnFields = z
    .strictObject({
        width: z
            ._default(z.number().check(z.gte(4), z.lte(10)), 6)
            .check(describe("Metres across its front, where its door is.")),
        depth: z
            ._default(z.number().check(z.gte(4), z.lte(12)), 6)
            .check(describe("Metres from its front to its back.")),
        yardDepth: z._default(z.number().check(z.gte(0), z.lte(8)), 3.5).check(
            describe(
                "Metres its fenced yard reaches out before its front, as wide as the barn, with a gate in its front fence and a trough against the wall: 0 for none, else from 1.5, on a barn at least 5.2 m wide.",
            ),
            //  A yard shallower than its pen's insets and an animal's
            //  body leaves no ground inside its fence to walk.
            z.refine((depth) => depth === 0 || depth >= minYardDepth, {
                message: `a barn's yard is 0 m, for none, or at least ${minYardDepth} m deep`,
            }),
        ),
        lantern: z
            ._default(z.boolean(), true)
            .check(describe("A lantern beside its door that lights at dusk.")),
        fenceHeight: fenceFields.shape.height,
    })
    .check(
        //  The trough stands in the yard beside the door, so a barn with a
        //  yard leaves the wall room for one.
        z.refine(
            (fields) => fields.yardDepth === 0 || fields.width >= minYardWidth,
            {
                message: `a barn with a yard is at least ${minYardWidth} m wide, so its trough fits beside the door; give a yardDepth of 0 for a narrower barn`,
                path: ["width"],
            },
        ),
    );

type BarnFields = z.output<typeof barnFields>;

/** What a barn's build and view take. */
export type BarnShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof barnFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** The barn's heights and its places in its own metres, +z its front,
 *  the same in its build, its view and a game that works its yard. */
export function measureBarn(fields: BarnFields) {
    const {
        plinth,
        eaves: wallHeight,
        lowerPitchRadians,
        upperPitchRadians,
        upperShare,
        roofThickness,
    } = barnProportions;
    const halfWidth = fields.width / 2;
    const front = fields.depth / 2;
    const eaves = plinth + wallHeight;
    const kneeX = halfWidth * upperShare;
    const knee = eaves + (halfWidth - kneeX) * Math.tan(lowerPitchRadians);
    const peak = knee + kneeX * Math.tan(upperPitchRadians);
    const ridgeTop = peak + roofThickness / Math.cos(upperPitchRadians);
    const yardMiddle = front + fields.yardDepth / 2;
    return {
        halfWidth,
        front,
        eaves,
        kneeX,
        knee,
        peak,
        ridgeTop,
        yardMiddle,
        trough: measureTrough(fields),
        //  Where a pail set at the door stands, right of its middle.
        door: [0.6, 0, front + 0.35] as Position,
    };
}

/** A barn's trough against its front wall left of the door, inside its
 *  yard: its middle on the ground and its length, fitted to the wall
 *  beside the door, or null for a barn with no yard. */
function measureTrough(fields: BarnFields) {
    const { door, trough } = barnProportions;
    const room =
        fields.width / 2 -
        door.width / 2 -
        troughClear.door -
        troughClear.fence;
    if (fields.yardDepth <= 0) return null;
    const length = Math.min(trough.length, room);
    return {
        position: [
            -(door.width / 2 + troughClear.door + length / 2),
            0,
            fields.depth / 2 + 0.25 + trough.width / 2,
        ] as Position,
        length,
    };
}

/** The hen yard's fields and size that fence a barn's yard. */
const readYard = (fields: BarnFields) => ({
    fields: henYardFields.parse({ gate: true, height: fields.fenceHeight }),
    placement: {
        size: [fields.width, fields.yardDepth] as [number, number],
    },
});

/** The ground a barn's yard walks in, in the barn's own metres, where
 *  its animals may walk, and its gate: none without a yard. */
export function measureBarnYardPen(fields: BarnFields) {
    if (fields.yardDepth <= 0) return null;
    const { yardMiddle } = measureBarn(fields);
    const pen = measureHenYardPen(readYard(fields));
    return {
        min: [pen.min[0], pen.min[1] + yardMiddle] as const,
        max: [pen.max[0], pen.max[1] + yardMiddle] as const,
        gate: pen.gate && {
            center: [0, pen.gate.center[1] + yardMiddle] as const,
            width: pen.gate.width,
        },
    };
}

/** The yard's fence options, its ground read from the barn's frame. */
function readYardShape({ fields, seed, readGroundHeight }: BarnShapeOptions) {
    const { yardMiddle } = measureBarn(fields);
    return {
        ...readYard(fields),
        seed: seed + 101,
        back: false,
        readGroundHeight: (x: number, z: number) =>
            readGroundHeight(x, z + yardMiddle),
    };
}

/** The lowest ground under the barn's plinth. */
const measureBarnFooting = ({
    fields,
    readGroundHeight,
}: Pick<BarnShapeOptions, "fields" | "readGroundHeight">) =>
    measureFooting({
        width: fields.width + 0.16,
        depth: fields.depth + 0.16,
        readGroundHeight,
    });

/** The barn's colliders and bounds, for its map object and a scene that
 *  stands one outside a map. */
export function buildBarn(options: BarnShapeOptions) {
    const { fields } = options;
    const { overhang } = barnProportions;
    const { eaves, ridgeTop, front, yardMiddle } = measureBarn(fields);
    const footing = measureBarnFooting(options);
    const collider: ColliderOptions[] = [
        {
            shape: box({
                size: [
                    fields.width + 0.16,
                    eaves - footing,
                    fields.depth + 0.16,
                ],
            }),
            offset: [0, (eaves + footing) / 2, 0],
        },
    ];
    if (fields.yardDepth > 0) {
        const yard = measureHenYardColliders(readYardShape(options));
        for (const each of yard.collider) {
            const [x, y, z] = each.offset ?? [0, 0, 0];
            collider.push({ ...each, offset: [x, y, z + yardMiddle] });
        }
    }
    const halfSpan = fields.width / 2 + overhang + 0.1;
    const back = -(front + overhang + 0.1);
    const reach = Math.max(
        front + overhang + 0.1,
        front + fields.yardDepth + 0.3,
    );
    return {
        collider,
        bounds: {
            size: [2 * halfSpan, ridgeTop - footing + 0.3, reach - back] as [
                number,
                number,
                number,
            ],
            offset: [0, (ridgeTop + footing) / 2, (reach + back) / 2] as [
                number,
                number,
                number,
            ],
        },
    };
}

/** A strip of `texture` `width` wide from `from` to `to` on the plane
 *  `z`, facing +z, such as a door's brace. */
function addStrip(
    builder: MeshBuilder,
    texture: PixelTexture,
    { from, to, width, z }: StripOptions,
) {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const length = Math.hypot(dx, dy);
    const [nx, ny] = [
        (-dy / length) * (width / 2),
        (dx / length) * (width / 2),
    ];
    const ordered = dx >= 0;
    const [a, b] = ordered ? [from, to] : [to, from];
    const [px, py] = ordered ? [nx, ny] : [-nx, -ny];
    builder.addQuad(texture, {
        corners: [
            [a[0] - px, a[1] - py, z],
            [b[0] - px, b[1] - py, z],
            [b[0] + px, b[1] + py, z],
            [a[0] + px, a[1] + py, z],
        ],
        from: [0, 0],
        to: [length, width],
    });
}

/** What `addStrip` lays. */
interface StripOptions {
    from: readonly [number, number];
    to: readonly [number, number];
    width: number;
    z: number;
}

/** A framed board panel facing +z, from `left` to `right` and `bottom`
 *  to `top` on the plane `z`, braced with a white cross, as a barn's
 *  door leaf and its loft door are. */
function addBracedPanel(
    builder: MeshBuilder,
    { left, right, bottom, top, z }: PanelOptions,
) {
    const { trim } = barnProportions;
    builder.addQuad(barnBoards, {
        corners: [
            [left, bottom, z],
            [right, bottom, z],
            [right, top, z],
            [left, top, z],
        ],
        from: [left, bottom],
        to: [right, top],
    });
    const proud = z + 0.04;
    builder.addBox(
        paintedTrim,
        [left, bottom, z],
        [right, bottom + trim, proud],
    );
    builder.addBox(paintedTrim, [left, top - trim, z], [right, top, proud]);
    builder.addBox(
        paintedTrim,
        [left, bottom + trim, z],
        [left + trim, top - trim, proud],
    );
    builder.addBox(
        paintedTrim,
        [right - trim, bottom + trim, z],
        [right, top - trim, proud],
    );
    const inset = trim * 1.2;
    for (const [from, to] of [
        [
            [left + inset, bottom + inset],
            [right - inset, top - inset],
        ],
        [
            [left + inset, top - inset],
            [right - inset, bottom + inset],
        ],
    ] as const)
        addStrip(builder, paintedTrim, { from, to, width: trim, z: proud });
}

/** What `addBracedPanel` lays. */
interface PanelOptions {
    left: number;
    right: number;
    bottom: number;
    top: number;
    z: number;
}

/** The barn's faces by texture, in its own metres, and where its lantern
 *  hangs. */
export function shapeBarn(options: BarnShapeOptions) {
    const { fields } = options;
    const {
        plinth,
        lowerPitchRadians,
        overhang,
        roofThickness,
        door,
        loft,
        trim,
        trough,
    } = barnProportions;
    const { halfWidth, front, eaves, kneeX, knee, peak, ridgeTop } =
        measureBarn(fields);
    const ground = measureBarnFooting(options);
    const walls = createMeshBuilder();

    walls.addBox(
        stoneWall,
        [-halfWidth - 0.08, ground - 0.1, -front - 0.08],
        [halfWidth + 0.08, plinth, front + 0.08],
        ["bottom"],
    );
    walls.addBox(
        barnBoards,
        [-halfWidth, plinth, -front],
        [halfWidth, eaves, front],
        ["bottom", "top"],
    );
    //  The white corner boards, proud of each corner.
    for (const x of [-1, 1])
        for (const zSide of [-1, 1])
            walls.addBox(
                paintedTrim,
                [
                    x * halfWidth - (x > 0 ? trim : 0.02),
                    plinth,
                    zSide * front - (zSide > 0 ? trim : 0.02),
                ],
                [
                    x * halfWidth + (x > 0 ? 0.02 : trim),
                    eaves,
                    zSide * front + (zSide > 0 ? 0.02 : trim),
                ],
            );

    //  The gables, front and back: a pentagon under the two pitches.
    for (const side of [1, -1]) {
        const z = side * front;
        //  Seen from outside, +x is right on the front and left on the back.
        const at = ([x, y]: readonly [number, number]): Point => [
            side * x,
            y,
            z,
        ];
        const corners: readonly (readonly [number, number])[] = [
            [-halfWidth, eaves],
            [halfWidth, eaves],
            [kneeX, knee],
            [0, peak],
            [-kneeX, knee],
        ];
        for (const [first, second, third] of [
            [0, 1, 2],
            [0, 2, 4],
            [4, 2, 3],
        ] as const)
            walls.addTriangle(
                barnBoards,
                [at(corners[first]), at(corners[second]), at(corners[third])],
                [corners[first], corners[second], corners[third]],
            );
        //  A white board along the gable's foot.
        walls.addBox(
            paintedTrim,
            [-halfWidth, eaves - trim, z - (side > 0 ? 0.02 : trim)],
            [halfWidth, eaves, z + (side > 0 ? trim : 0.02)],
        );
    }

    //  The roof, two pitches each side, laid with its ridge along z: the
    //  slopes are built with the ridge along x, then turned a quarter.
    const roof = createMeshBuilder();
    const span = [-front - overhang, front + overhang] as const;
    for (const side of [-1, 1]) {
        roof.addSlope({
            top: thatch,
            under: planks,
            span,
            eave: {
                y: eaves - overhang * Math.tan(lowerPitchRadians),
                z: side * (halfWidth + overhang),
            },
            ridge: { y: knee, z: side * kneeX },
            thickness: roofThickness,
        });
        roof.addSlope({
            top: thatch,
            under: planks,
            span,
            eave: { y: knee, z: side * kneeX },
            ridge: { y: peak, z: 0 },
            thickness: roofThickness,
        });
    }
    roof.addBox(
        planks,
        [span[0] - 0.05, ridgeTop - 0.12, -0.14],
        [span[1] + 0.05, ridgeTop + 0.1, 0.14],
    );

    //  The wide door: two braced leaves under a white header.
    const doorZ = front + 0.02;
    const halfDoor = door.width / 2;
    for (const [left, right] of [
        [-halfDoor, 0],
        [0, halfDoor],
    ] as const)
        addBracedPanel(walls, {
            left,
            right,
            bottom: plinth,
            top: plinth + door.height,
            z: doorZ,
        });
    walls.addBox(
        paintedTrim,
        [-halfDoor - trim, plinth + door.height, front],
        [halfDoor + trim, plinth + door.height + trim * 1.4, front + 0.08],
    );
    //  A ramp of planks from the ground to the door's sill.
    walls.addBox(
        planks,
        [-halfDoor, ground - 0.1, front],
        [halfDoor, plinth, front + 0.5],
        ["bottom"],
    );

    //  The hayloft: a dark opening in the gable, hay spilling over its
    //  sill, its door swung open beside it, and a hoist beam over it.
    const loftBottom = eaves + 0.25;
    const loftTop = loftBottom + loft.height;
    const halfLoft = loft.width / 2;
    walls.addQuad(planks, {
        corners: [
            [-halfLoft, loftBottom, front + 0.01],
            [halfLoft, loftBottom, front + 0.01],
            [halfLoft, loftTop, front + 0.01],
            [-halfLoft, loftTop, front + 0.01],
        ],
        from: [-halfLoft, loftBottom],
        to: [halfLoft, loftTop],
        shade: 0.22,
    });
    walls.addBox(
        thatch,
        [-halfLoft + 0.08, loftBottom - 0.05, front - 0.1],
        [halfLoft - 0.08, loftBottom + 0.38, front + 0.28],
    );
    for (const [left, right] of [
        [-halfLoft - trim, -halfLoft],
        [halfLoft, halfLoft + trim],
    ] as const)
        walls.addBox(
            paintedTrim,
            [left, loftBottom - trim, front],
            [right, loftTop + trim, front + 0.06],
        );
    walls.addBox(
        paintedTrim,
        [-halfLoft - trim, loftTop, front],
        [halfLoft + trim, loftTop + trim, front + 0.06],
    );
    //  The loft's door, swung flat against the wall to its right.
    addBracedPanel(walls, {
        left: halfLoft + trim + 0.05,
        right: halfLoft + trim + 0.05 + loft.width * 0.9,
        bottom: loftBottom,
        top: loftTop,
        z: front + 0.03,
    });
    walls.addBox(
        planks,
        [-0.09, peak - 0.35, front - 0.2],
        [0.09, peak - 0.17, front + 0.75],
    );
    walls.addBox(
        ironwork,
        [-0.02, peak - 0.75, front + 0.6],
        [0.02, peak - 0.35, front + 0.64],
    );

    //  The trough against the front wall, left of the door, hay heaped
    //  over its rim.
    const fitted = measureBarn(fields).trough;
    if (fitted) {
        const [troughX, , troughZ] = fitted.position;
        const halfLength = fitted.length / 2;
        const troughGround = Math.min(
            options.readGroundHeight(troughX, troughZ),
            plinth,
        );
        walls.addBox(
            crate,
            [
                troughX - halfLength,
                troughGround - 0.05,
                troughZ - trough.width / 2,
            ],
            [
                troughX + halfLength,
                troughGround + trough.height,
                troughZ + trough.width / 2,
            ],
            ["bottom"],
        );
        walls.addBox(
            thatch,
            [
                troughX - halfLength + 0.06,
                troughGround + trough.height - 0.12,
                troughZ - trough.width / 2 + 0.06,
            ],
            [
                troughX + halfLength - 0.06,
                troughGround + trough.height + 0.1,
                troughZ + trough.width / 2 - 0.06,
            ],
            ["bottom"],
        );
    }

    //  The lantern on its arm, right of the door.
    let lantern: Position | null = null;
    if (fields.lantern) {
        const { glassHeight, glassOut, armRise } = houseLanternProportions;
        const x = halfDoor + 0.55;
        const glassY = plinth + glassHeight;
        lantern = [x, glassY, front + glassOut];
        walls.addBox(
            ironwork,
            [x - 0.05, glassY + armRise - 0.07, front],
            [x + 0.05, glassY + armRise + 0.07, front + 0.03],
        );
        walls.addBox(
            ironwork,
            [x - 0.025, glassY + armRise - 0.025, front],
            [x + 0.025, glassY + armRise + 0.025, front + 0.46],
        );
        walls.addBox(
            ironwork,
            [x - 0.012, glassY + 0.24, front + glassOut - 0.012],
            [x + 0.012, glassY + armRise - 0.025, front + glassOut + 0.012],
        );
    }

    const turn = new Matrix4().makeRotationY(-Math.PI / 2);
    const turned = roof.build().map(({ texture, geometry }) => ({
        texture,
        geometry: geometry.applyMatrix4(turn),
    }));
    const yard =
        fields.yardDepth > 0
            ? shapeHenYard(readYardShape(options)).map(
                  ({ texture, geometry }) => ({
                      texture,
                      geometry: geometry.applyMatrix4(
                          new Matrix4().makeTranslation(
                              0,
                              0,
                              measureBarn(fields).yardMiddle,
                          ),
                      ),
                  }),
              )
            : [];
    return {
        parts: mergeByTexture([...walls.build(), ...turned, ...yard]),
        lantern,
    };
}

/** The barn's walls, roof, yard and lantern, for a scene that draws one
 *  outside a map. */
export function Barn({ fields, seed, readGroundHeight }: BarnShapeOptions) {
    const shape = useMemo(
        () => shapeBarn({ fields, seed, readGroundHeight }),
        //  A new ground read comes with each change of the ground under it.
        [fields, seed, readGroundHeight],
    );
    return (
        <group>
            {shape.parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            {shape.lantern && (
                <Lantern
                    position={shape.lantern}
                    light={houseLanternLight}
                    dayShare={houseLanternProportions.dayShare}
                    lightOut={houseLanternProportions.lightOut}
                    glassFlickers={false}
                    swingSeed={seed}
                />
            )}
        </group>
    );
}

export const barn = defineMapObject("barn", {
    category: "buildings",
    icon: { glyph: "⌂", color: "#a5402e" },
    scales: false,
    help: "A red board barn under a two-pitched roof, its wide braced door, hayloft and lantern toward its front, and a fenced yard with a gate and a trough before it.",
    fields: barnFields,
    build: buildBarn,
    view: Barn,
});
