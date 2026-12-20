import {
    angleField,
    box,
    defineMapObject,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type PixelTexture,
    type Position,
    createSeededRandom,
    useParentEntity,
    useTrait,
    windBendAttribute,
    type Entity,
    type SeeThroughOptions,
} from "@spawnite/engine";
import { useFrame } from "@react-three/fiber";
import {
    BufferAttribute,
    Quaternion,
    Vector3,
    type BufferGeometry,
    type Group,
} from "three";
import { z } from "@spawnite/schema";
import { useMemo, useRef } from "react";
import {
    DoorSwing,
    DoorTrait,
    readDoorOpening,
    readLeafTurnRadians,
    useHouseDoorCheck,
} from "../doors";
import { KitMesh, KitStillContext, type KitGlow } from "../kitMesh";
import { exitPrefix } from "../schedule";
import { addRod } from "./boat";
import { addFlowerBox } from "./flowerBox";
import { Lantern } from "./lantern";
import { Smoke } from "./smoke";
import { flowerBoxFace } from "../painters/nature";
import { rope } from "../painters/props";
import {
    createMeshBuilder,
    createTurn,
    measureBoundsBetween,
    measureFooting,
    type MeshBuilder,
    type Point,
} from "../meshes";
import {
    crate as crateTexture,
    ironwork,
    loafSignBoard,
    barrelSignBoard,
    wheelSignBoard,
    wateringCanSignBoard,
    anvilSignBoard,
    signBoard,
    trimWood,
} from "../painters/furniture";
import {
    brickWall,
    door as doorTexture,
    paintedTrim,
    planks,
    plaster,
    roofTiles,
    slate,
    stoneWall,
    thatch,
    timberFrame,
    windowPane,
} from "../painters/buildings";

/** What a house's walls are laid with, by its texture's name. */
export enum WallTexture {
    Plaster = "plaster",
    TimberFrame = "timber-frame",
    StoneWall = "stone-wall",
    BrickWall = "brick-wall",
    Planks = "planks",
}

/** What a house's roof is laid with, by its texture's name. */
export enum RoofTexture {
    RoofTiles = "roof-tiles",
    Slate = "slate",
    Thatch = "thatch",
    Planks = "planks",
}

/** What a house's sign shows. */
export enum SignPicture {
    /** Rows of carved marks that read as lettering. */
    Lettering = "lettering",
    /** A golden loaf, for a bakery. */
    Loaf = "loaf",
    /** A hooped barrel, for a cooper. */
    Barrel = "barrel",
    /** A spoked cart wheel, for a cartwright. */
    Wheel = "wheel",
    /** A blue watering can, for a tinker. */
    WateringCan = "watering-can",
    /** An anvil, for a smith. */
    Anvil = "anvil",
}

//  One painter for each member: a member added without its painter is a
//  type error here.
export const signTextures: Record<SignPicture, PixelTexture> = {
    [SignPicture.Lettering]: signBoard,
    [SignPicture.Loaf]: loafSignBoard,
    [SignPicture.Barrel]: barrelSignBoard,
    [SignPicture.Wheel]: wheelSignBoard,
    [SignPicture.WateringCan]: wateringCanSignBoard,
    [SignPicture.Anvil]: anvilSignBoard,
};

export const wallTextures: Record<WallTexture, PixelTexture> = {
    [WallTexture.Plaster]: plaster,
    [WallTexture.TimberFrame]: timberFrame,
    [WallTexture.StoneWall]: stoneWall,
    [WallTexture.BrickWall]: brickWall,
    [WallTexture.Planks]: planks,
};

export const roofTextures: Record<RoofTexture, PixelTexture> = {
    [RoofTexture.RoofTiles]: roofTiles,
    [RoofTexture.Slate]: slate,
    [RoofTexture.Thatch]: thatch,
    [RoofTexture.Planks]: planks,
};

//  Luminati's house, as its builder sets it: a plinth of 0.5 m, a ground
//  storey of 3 m, an upper storey of 2 m jettied out 0.25 m, a gable of
//  38 to 45 degrees drawn from its seed, eaves 0.35 m over the walls and a
//  roof 0.22 m thick. Unity's and Godot's houses are modelled assets; a
//  diorama's are built from these few numbers so every creator's village
//  differs.
export const houseProportions = {
    plinth: 0.5,
    storey: 3,
    upperStorey: 2,
    jetty: 0.25,
    minPitchRadians: (38 * Math.PI) / 180,
    maxPitchRadians: (45 * Math.PI) / 180,
    overhang: 0.35,
    roofThickness: 0.22,
};

const describe = (help: string) => z.describe(help);

//  Luminati's house takes one `light` flag for its door lantern; the kit
//  names it `lantern`, since a `light` here is a lamp's handle.
export const houseFields = z
    .strictObject({
        width: z
            ._default(z.number().check(z.gte(3), z.lte(14)), 6)
            .check(describe("Metres along the ridge: the front's width.")),
        depth: z
            ._default(z.number().check(z.gte(3), z.lte(9)), 4)
            .check(
                describe(
                    "Metres from the front, where the door is, to the back.",
                ),
            ),
        stories: z
            ._default(z.literal([1, 2]), 1)
            .check(
                describe(
                    "One storey, or two with the upper jettied out 0.25 m.",
                ),
            ),
        wall: z
            ._default(z.enum(WallTexture), WallTexture.Plaster)
            .check(describe("The ground storey's wall.")),
        upperWall: z
            ._default(z.enum(WallTexture), WallTexture.TimberFrame)
            .check(
                describe(
                    "The upper storey's wall and its gables; a one-storey house has none, and its gables take its wall.",
                ),
            ),
        roof: z
            ._default(z.enum(RoofTexture), RoofTexture.RoofTiles)
            .check(describe("What the roof is laid with.")),
        roofPitchRadians: angleField({
            default: null,
            minRadians: (25 * Math.PI) / 180,
            maxRadians: (60 * Math.PI) / 180,
            stepRadians: Math.PI / 36,
        }).check(
            describe(
                "The roof's slope. Null: the seed picks 38 to 45 degrees, so no two houses match.",
            ),
        ),
        chimney: z
            ._default(z.boolean(), true)
            .check(describe("A stone chimney through the back of the roof.")),
        smoke: z
            ._default(z.boolean(), true)
            .check(
                describe(
                    "Smoke rising from the chimney, warm by day and blue-grey by night.",
                ),
            ),
        door: z
            ._default(z.boolean(), true)
            .check(describe("A door in the front, with a step before it.")),
        doorName: z
            ._default(z.string(), "")
            .check(
                describe(
                    "The kit door, by its defineDoors name, that villagers go in and out of here, so its leaf swings open for them; empty for a door nobody uses.",
                ),
            ),
        doorSwing: z
            ._default(z.enum(DoorSwing), DoorSwing.Inward)
            .check(
                describe(
                    "Which way the door's leaf swings open for a villager: inward, away from the step, or outward.",
                ),
            ),
        doorOffset: z
            ._default(z.number().check(z.gte(-6.35), z.lte(6.35)), 0)
            .check(
                describe(
                    "Metres along the front from its middle to the door's, + to the right as the camera sees it; at most half the width less 0.65.",
                ),
            ),
        sign: z
            ._default(z.boolean(), false)
            .check(
                describe(
                    "A carved board on an iron arm beside the door, turned 45 degrees away from it, on the side away from the lantern; it needs a door.",
                ),
            ),
        signPicture: z
            ._default(z.enum(SignPicture), SignPicture.Lettering)
            .check(describe("What the sign's board shows.")),
        flowerBoxes: z
            ._default(z.boolean(), true)
            .check(
                describe(
                    "Flower boxes under some windows, more on the front, chosen by the seed.",
                ),
            ),
        lantern: z
            ._default(z.boolean(), false)
            .check(
                describe(
                    "A lantern beside the door that lights at dusk, a light from the pool; it needs a door.",
                ),
            ),
        boarded: z
            ._default(z.boolean(), false)
            .check(
                describe(
                    "Shutters closed over its windows and planks across its door, as a house nobody lives in.",
                ),
            ),
        hoist: z
            ._default(z.boolean(), false)
            .check(
                describe(
                    "A warehouse's hoist over the door: a timber hood out through the eaves with a wide loading door in its face, and a beam from under its gable with a rope and an iron hook.",
                ),
            ),
        hoistCrate: z
            ._default(z.boolean(), false)
            .check(
                describe(
                    "A crate slung from the hoist's hook, on its way up to the loading door; it needs a hoist.",
                ),
            ),
        seeThrough: z
            ._default(z.boolean(), false)
            .check(
                describe(
                    "Opens a window in its walls and roof round the character the camera follows, as a see-through tree's crown does: for a game whose houses hide no player, such as a single-player game.",
                ),
            ),
    })
    .check(
        z.refine(
            (fields) =>
                !fields.door ||
                Math.abs(fields.doorOffset) <= fields.width / 2 - doorMargin,
            {
                message:
                    "doorOffset leaves the door no wall beside it: keep it within half the width less 0.65",
                path: ["doorOffset"],
            },
        ),
        z.refine((fields) => fields.door || !fields.sign, {
            message:
                "a sign hangs beside a door: give the house a door, or leave the sign out",
            path: ["sign"],
        }),
        z.refine((fields) => fields.door || !fields.doorName, {
            message:
                "doorName names the house's door: give the house a door, or leave doorName empty",
            path: ["doorName"],
        }),
        z.refine((fields) => !fields.doorName.startsWith(exitPrefix), {
            message: `doorName starts with "${exitPrefix}", which names an exit to another scene: give the house's door a defineDoors name of its own`,
            path: ["doorName"],
        }),
        z.refine(
            (fields) =>
                !fields.door ||
                !fields.sign ||
                Math.abs(layOutHouseFront(fields).signX) <=
                    fields.width / 2 + signOverhang,
            {
                message:
                    "the sign's arm lands past the front's end: move the door toward the middle",
                path: ["sign"],
            },
        ),
        z.refine(
            (fields) =>
                !fields.door ||
                !fields.lantern ||
                Math.abs(layOutHouseFront(fields).lanternX) <=
                    fields.width / 2 - 0.15,
            {
                message:
                    "the lantern lands past the front's end: move the door toward the middle",
                path: ["lantern"],
            },
        ),
        z.refine((fields) => fields.hoist || !fields.hoistCrate, {
            message:
                "a crate hangs from a hoist's hook: give the house a hoist, or leave hoistCrate out",
            path: ["hoistCrate"],
        }),
        z.refine(
            (fields) =>
                !fields.hoist ||
                Math.abs(fields.doorOffset) <=
                    fields.width / 2 - hoistProportions.width / 2 - 0.1,
            {
                message:
                    "the hoist's hood stands over the door and passes the front's end: move the door toward the middle",
                path: ["hoist"],
            },
        ),
        z.refine(
            (fields) =>
                !fields.hoist ||
                measureHoistRidgeReach(
                    fields.roofPitchRadians ?? houseProportions.minPitchRadians,
                ) <=
                    fields.depth / 2 - 0.3,
            {
                message:
                    "the hoist's hood reaches past the house's ridge: make the house deeper or its roof steeper",
                path: ["hoist"],
            },
        ),
    );

//  The quayside warehouses of London's and Amsterdam's docks hoist goods
//  through a loading door high in the front, under a beam with a rope and
//  a hook; where the eaves face the street, a timber hood, a lucam, juts
//  out through them to carry the beam clear of the roof. The kit's hood
//  stands on the house's own numbers: its floor 0.65 m under the eaves,
//  clear of the eaves' edge at any pitch, its face 0.75 m proud of the
//  wall, past the eaves' 0.35, under a gable at the roof's pitch.
const hoistProportions = {
    width: 1.9,
    out: 0.75,
    floorUnderEaves: 0.65,
    door: { width: 1.4, height: 1.3 },
    /** Metres of wall over the loading door, under the hood's eaves. */
    lintel: 0.25,
    /** The hood's roof past its face and its sides. */
    overhang: 0.2,
    beam: { size: 0.18, out: 0.85 },
    /** The rope's radius and how far its hook hangs under the hood's
     *  floor. */
    cord: 0.045,
    hookUnderFloor: 0.45,
    /** The rope's hang inside the beam's end, and the crate's size. */
    ropeIn: 0.14,
    crate: 0.55,
};

/** Metres back from the wall the hood's ridge runs before it meets the
 *  roof at `pitchRadians`, its own pitch. */
function measureHoistRidgeReach(pitchRadians: number) {
    const { width, floorUnderEaves, door, lintel } = hoistProportions;
    const rise =
        door.height +
        lintel -
        floorUnderEaves +
        (width / 2) * Math.tan(pitchRadians);
    return rise / Math.tan(pitchRadians) + 0.1;
}

//  A door 1 m wide keeps 0.15 m of wall to the corner; a sign's arm may
//  stand 0.2 m past the front's end, the reference's.
const doorMargin = 0.65;
const signOverhang = 0.2;

/** Where the door, its lantern and its sign stand along the front, in
 *  metres from its middle. The lantern takes the side with more wall, the
 *  right where both match, 0.98 m from the door; the sign takes the other,
 *  1 m from it, as the reference's inn hangs them. */
export function layOutHouseFront({
    doorOffset,
}: Pick<HouseFields, "doorOffset">) {
    const lanternSide = doorOffset <= 0 ? 1 : -1;
    return {
        doorX: doorOffset,
        lanternX: doorOffset + lanternSide * 0.98,
        signX: doorOffset - lanternSide,
        //  The sign's arm turns toward the side it hangs on.
        signSide: -lanternSide,
    };
}

//  The reference's hanging sign: an iron arm 1.05 m out at 2.35 m over the
//  plinth, a 0.6 m brace under it, two links, and a board 0.95 by 0.52 by
//  0.06 m hung 0.15 m under the arm, centred 0.6 m out, showing the middle
//  of the signposts' 2 by 1 m board.
export const houseSignProportions = {
    armHeight: 2.35,
    armLength: 1.05,
    bar: 0.05,
    braceLength: 0.6,
    braceRadians: 0.62,
    links: [0.3, 0.9],
    board: [0.95, 0.52, 0.06] as const,
    boardOut: 0.6,
    boardDrop: 0.15,
};

/** What `addHouseSign` lays: the arm's foot on the wall, the side it
 *  turns 45 degrees to away from the door, and the board's texture. */
export interface HouseSignOptions {
    anchor: Point;
    side: number;
    /** @defaultValue `signBoard` */
    board?: PixelTexture;
}

/** The sign's iron and board into `builder`. Returns every corner it
 *  laid, for the house's bounds. */
export function addHouseSign(
    builder: MeshBuilder,
    { anchor, side, board: boardTexture = signBoard }: HouseSignOptions,
): Point[] {
    const {
        armLength,
        bar,
        braceLength,
        braceRadians,
        links,
        board,
        boardOut,
        boardDrop,
    } = houseSignProportions;
    const turn = createTurn((side * Math.PI) / 4, anchor);
    const corners: Point[] = [];
    const at = ([x, y, z]: Point): Point => {
        const point = turn([anchor[0] + x, anchor[1] + y, anchor[2] + z]);
        corners.push(point);
        return point;
    };
    const box = (
        texture: Parameters<MeshBuilder["addBox"]>[0],
        min: Point,
        max: Point,
    ) => {
        builder.addBox(texture, min, max, [], (corner) =>
            at([
                corner[0] - anchor[0],
                corner[1] - anchor[1],
                corner[2] - anchor[2],
            ]),
        );
    };
    const local = ([x, y, z]: Point): Point => [
        anchor[0] + x,
        anchor[1] + y,
        anchor[2] + z,
    ];
    const half = bar / 2;
    //  The arm, straight out from the wall.
    box(ironwork, local([-half, -half, 0]), local([half, half, armLength]));
    //  The brace, from under the arm's foot up to it, as a bar.
    const braceRise = Math.sin(braceRadians) * braceLength;
    const braceOut = Math.cos(braceRadians) * braceLength;
    for (let step = 0; step < 4; step += 1) {
        const from = step / 4;
        const to = (step + 1) / 4;
        box(
            ironwork,
            local([
                -half / 2,
                -braceRise * (1 - from) - half / 2,
                braceOut * from,
            ]),
            local([half / 2, -braceRise * (1 - to) + half / 2, braceOut * to]),
        );
    }
    //  Two links down to the board.
    for (const out of links)
        box(
            ironwork,
            local([-0.01, -boardDrop, out - 0.01]),
            local([0.01, -half, out + 0.01]),
        );
    //  The board, across the arm, its faces the middle of the board's
    //  texture and its edges trim.
    const [width, height, thickness] = board;
    const top = -boardDrop;
    const bottom = top - height;
    const near = boardOut - width / 2;
    const far = boardOut + width / 2;
    box(
        trimWood,
        local([-thickness / 2, bottom, near]),
        local([thickness / 2, top, far]),
    );
    //  The texture's 2 by 1 m board, its middle 0.95 by 0.52.
    const from: [number, number] = [1 - width / 2, 0.5 - height / 2];
    const to: [number, number] = [1 + width / 2, 0.5 + height / 2];
    for (const face of [1, -1]) {
        const x = face * (thickness / 2 + 0.002);
        const ends = face === 1 ? [far, near] : [near, far];
        builder.addQuad(boardTexture, {
            corners: [
                at([x, bottom, ends[0]]),
                at([x, bottom, ends[1]]),
                at([x, top, ends[1]]),
                at([x, top, ends[0]]),
            ],
            from,
            to,
        });
    }
    return corners;
}

type HouseFields = z.output<typeof houseFields>;

/** The house's heights in its own metres, from its seed and fields, the
 *  same in its build and its view. */
export function measureHouse(fields: HouseFields, seed: number) {
    const {
        plinth,
        storey,
        upperStorey,
        jetty,
        minPitchRadians,
        maxPitchRadians,
    } = houseProportions;
    const pitchRadians =
        fields.roofPitchRadians ??
        minPitchRadians +
            createSeededRandom(seed)() * (maxPitchRadians - minPitchRadians);
    const isTall = fields.stories === 2;
    const eaves = plinth + storey + (isTall ? upperStorey : 0);
    const outset = isTall ? jetty : 0;
    const halfDepth = fields.depth / 2 + outset;
    const peak = eaves + halfDepth * Math.tan(pitchRadians);
    //  The ridge beam's top, over the roof's thickness, and the chimney's
    //  0.7 m above it where there is one.
    const ridgeTop =
        peak + houseProportions.roofThickness / Math.cos(pitchRadians);
    const top = ridgeTop + (fields.chimney ? 0.7 : 0.1);
    return { pitchRadians, eaves, outset, halfDepth, peak, ridgeTop, top };
}

/** What a house's build and view take. */
export type HouseShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof houseFields>,
    "fields" | "seed" | "readGroundHeight"
>;

//  The plinth stands 0.08 m proud of the walls, and the door's step
//  1.4 m wide and 0.47 m out from the front.
const plinthLip = 0.08;
const doorStep = { width: 1.4, out: 0.47 };
//  The door texture's frame column, in its metres across, under one of
//  its 16 pixels, which a hinged door's dark doorway samples alone.
export const doorwayColumn = 0.05;
/** How far a hinged door's niche reaches in from its wall: past a leaf a
 *  metre wide swung in to `doorLeafOpenRadians`, which reaches 0.94 m. */
export const doorNicheDepth = 1.1;

/** What `addDoorNiche` lines: the doorway's edges across the face, its
 *  foot and its top, and how far out the face stands at a height. */
export interface DoorNicheOptions {
    left: number;
    right: number;
    foot: number;
    top: number;
    readFront: (y: number) => number;
}

//  An inward leaf swings behind its wall's face, so a hinged door's wall is
//  cut round the doorway and lined with a niche the leaf swings into, as
//  Animal Crossing shows an open door's leaf inside its frame. The niche is the doorway's own part, which glows at night.
/** Lines a hinged doorway's niche into `builder`: its back, its two
 *  jambs, its lintel's underside and its floor, in the door texture's
 *  darkest column. */
export function addDoorNiche(
    builder: MeshBuilder,
    texture: PixelTexture,
    { left, right, foot, top, readFront }: DoorNicheOptions,
) {
    const back = readFront(foot) - doorNicheDepth;
    const front = (x: number, y: number): Point => [x, y, readFront(y)];
    const inside = (x: number, y: number): Point => [x, y, back];
    const dark = { from: [0, 0], to: [doorwayColumn, 1] } as const;
    for (const corners of [
        [
            inside(left, foot),
            inside(right, foot),
            inside(right, top),
            inside(left, top),
        ],
        [
            front(left, foot),
            inside(left, foot),
            inside(left, top),
            front(left, top),
        ],
        [
            inside(right, foot),
            front(right, foot),
            front(right, top),
            inside(right, top),
        ],
        [
            inside(left, top),
            inside(right, top),
            front(right, top),
            front(left, top),
        ],
        [
            front(left, foot),
            front(right, foot),
            inside(right, foot),
            inside(left, foot),
        ],
    ] as const)
        builder.addQuad(texture, { corners, ...dark });
}

/** The lowest ground under the plinth and the door's step. */
function measureHouseFooting({
    fields,
    readGroundHeight,
}: Pick<HouseShapeOptions, "fields" | "readGroundHeight">) {
    const plinth = measureFooting({
        width: fields.width + 2 * plinthLip,
        depth: fields.depth + 2 * plinthLip,
        readGroundHeight,
    });
    if (!fields.door) return plinth;
    const step = measureFooting({
        width: doorStep.width,
        depth: doorStep.out,
        centreX: fields.doorOffset,
        centreZ: fields.depth / 2 + doorStep.out / 2,
        readGroundHeight,
    });
    return Math.min(plinth, step);
}

/** What a house stands with: its walls' box down to the lowest ground
 *  under it, and everything it draws in its bounds. */
/** The house's colliders and bounds, from its fields and seed, for its
 *  map object and a scene that stands one outside a map. */
export function buildHouse({
    fields,
    seed,
    readGroundHeight,
}: HouseShapeOptions) {
    const { eaves, outset, halfDepth, top } = measureHouse(fields, seed);
    //  So no character walks under a house that stands across a
    //  terrace's edge.
    const footing = measureHouseFooting({ fields, readGroundHeight });
    const { overhang, plinth } = houseProportions;
    //  The ridge beam reaches 0.05 m past the roof's ends, the step past
    //  the eaves of a one-storey house, and the plinth 0.1 m into the
    //  ground.
    const bottom = footing - 0.1;
    //  A flower box stands 0.38 m off its wall, past the eaves' 0.35.
    const reachOut = Math.max(overhang, fields.flowerBoxes ? 0.38 : 0);
    const back = -(halfDepth + reachOut);
    const front = Math.max(
        halfDepth + reachOut,
        fields.door ? fields.depth / 2 + doorStep.out : 0,
        fields.hoist
            ? halfDepth +
                  hoistProportions.out +
                  hoistProportions.beam.out +
                  (fields.hoistCrate
                      ? hoistProportions.crate / 2 - hoistProportions.ropeIn
                      : 0)
            : 0,
    );
    //  The plinth with its lip, the walls over it, and the door's step,
    //  each from the footing, so a character stands on the stone it sees.
    const plinthCollider = {
        shape: box({
            size: [
                fields.width + 2 * plinthLip,
                plinth - footing,
                fields.depth + 2 * plinthLip,
            ],
        }),
        offset: [0, (plinth + footing) / 2, 0] as Position,
    };
    const wallsCollider = {
        shape: box({ size: [fields.width, eaves - plinth, fields.depth] }),
        offset: [0, (eaves + plinth) / 2, 0] as Position,
    };
    const stepCollider = {
        shape: box({ size: [doorStep.width, plinth - footing, doorStep.out] }),
        offset: [
            fields.doorOffset,
            (plinth + footing) / 2,
            fields.depth / 2 + doorStep.out / 2,
        ] as Position,
    };
    //  The sign's arm and board reach out of the front and past its end.
    const signCorners =
        fields.door && fields.sign
            ? addHouseSign(createMeshBuilder(), {
                  anchor: [
                      layOutHouseFront(fields).signX,
                      plinth + houseSignProportions.armHeight,
                      fields.depth / 2,
                  ],
                  side: layOutHouseFront(fields).signSide,
              })
            : [];
    const halfSpan = fields.width / 2 + outset + overhang + 0.05;
    return {
        ...(fields.door &&
            fields.doorName && {
                traits: [DoorTrait({ door: fields.doorName })],
            }),
        collider: fields.door
            ? [plinthCollider, wallsCollider, stepCollider]
            : [plinthCollider, wallsCollider],
        bounds: measureBoundsBetween(
            { min: [-halfSpan, bottom, back], max: [halfSpan, top, front] },
            ...signCorners.map((corner) => ({ min: corner, max: corner })),
        ),
    };
}

/** Where a hinged door's leaf turns, and on which side of the doorway:
 *  -1 on its left as the camera sees the front, 1 on its right. `axis`
 *  is the hinge's line up from `at`, of length 1: straight up on a
 *  house, leaning in with a windmill's tower. */
export interface DoorHinge {
    at: Position;
    side: -1 | 1;
    axis: Position;
}

/** What `shapeHouse` takes beyond a house's build. */
export interface ShapeHouseOptions extends HouseShapeOptions {
    /** Draws the door's leaf apart, on its hinge, over a dark doorway,
     *  for a house whose door villagers go in and out of.
     *  @defaultValue `false`, the leaf drawn in the wall */
    isHinged?: boolean;
}

/** The house's faces by texture, its windows apart so they glow, where
 *  its lantern hangs, and a hinged door's leaf about its hinge.
 *  `readGroundHeight` gives the ground under a point of its own frame, so
 *  the plinth reaches the lowest of it. */
export function shapeHouse({
    fields,
    seed,
    readGroundHeight,
    isHinged = false,
}: ShapeHouseOptions) {
    const { plinth, storey, overhang, roofThickness } = houseProportions;
    const { pitchRadians, eaves, outset, halfDepth, peak, ridgeTop } =
        measureHouse(fields, seed);
    const halfWidth = fields.width / 2;
    const isTall = fields.stories === 2;
    const ground = measureHouseFooting({ fields, readGroundHeight });
    const walls = createMeshBuilder();
    const glass = createMeshBuilder();
    const opening = createMeshBuilder();
    const wall = wallTextures[fields.wall];
    const roof = roofTextures[fields.roof];

    //  The plinth, down to the lowest ground under any corner.
    walls.addBox(
        stoneWall,
        [-halfWidth - plinthLip, ground - 0.1, -fields.depth / 2 - plinthLip],
        [halfWidth + plinthLip, plinth, fields.depth / 2 + plinthLip],
        ["bottom"],
    );
    const isNiched = isHinged && fields.door;
    walls.addBox(
        wall,
        [-halfWidth, plinth, -fields.depth / 2],
        [halfWidth, plinth + storey, fields.depth / 2],
        isNiched ? ["bottom", "top", "front"] : ["bottom", "top"],
    );
    if (isNiched) {
        //  The front, cut round the door's niche: either side, and above.
        const { doorX } = layOutHouseFront(fields);
        const front = fields.depth / 2;
        const wallTop = plinth + storey;
        for (const [x0, y0, x1, y1] of [
            [-halfWidth, plinth, doorX - 0.5, wallTop],
            [doorX + 0.5, plinth, halfWidth, wallTop],
            [doorX - 0.5, plinth + 2, doorX + 0.5, wallTop],
        ])
            walls.addQuad(wall, {
                corners: [
                    [x0, y0, front],
                    [x1, y0, front],
                    [x1, y1, front],
                    [x0, y1, front],
                ],
                from: [x0, y0],
                to: [x1, y1],
            });
    }
    const upperFloor = plinth + storey;
    if (isTall) {
        //  The jetty's beam, then the upper storey standing out over it.
        walls.addBox(
            planks,
            [-halfWidth - outset, upperFloor, -halfDepth],
            [halfWidth + outset, upperFloor + 0.25, halfDepth],
            ["top"],
        );
        walls.addBox(
            wallTextures[fields.upperWall],
            [-halfWidth - outset, upperFloor + 0.25, -halfDepth],
            [halfWidth + outset, eaves, halfDepth],
            ["bottom", "top"],
        );
    }

    //  The gables, in the top storey's wall.
    const gableWall = isTall ? wallTextures[fields.upperWall] : wall;
    const gableX = halfWidth + outset;
    for (const side of [-1, 1]) {
        const x = side * gableX;
        const corners: [Point, Point, Point] =
            side === 1
                ? [
                      [x, eaves, halfDepth],
                      [x, eaves, -halfDepth],
                      [x, peak, 0],
                  ]
                : [
                      [x, eaves, -halfDepth],
                      [x, eaves, halfDepth],
                      [x, peak, 0],
                  ];
        const along = (point: Point) => -side * point[2];
        walls.addTriangle(gableWall, corners, [
            [along(corners[0]), eaves],
            [along(corners[1]), eaves],
            [0, peak],
        ]);
    }

    //  Two slabs from the eaves to the ridge, rows laid along the ridge.
    const roofX = gableX + overhang;
    for (const side of [-1, 1])
        walls.addSlope({
            top: roof,
            under: planks,
            span: [-roofX, roofX],
            eave: {
                y: eaves - overhang * Math.tan(pitchRadians),
                z: side * (halfDepth + overhang),
            },
            ridge: { y: peak, z: 0 },
            thickness: roofThickness,
        });
    //  The ridge's capping beam.
    walls.addBox(
        planks,
        [-roofX - 0.05, ridgeTop - 0.12, -0.14],
        [roofX + 0.05, ridgeTop + 0.1, 0.14],
    );

    //  A stone chimney through the back slope, toward one gable.
    let chimneyTop: Point | null = null;
    if (fields.chimney) {
        const x = halfWidth * 0.55;
        const z = -halfDepth * 0.45;
        const top = ridgeTop + 0.7;
        walls.addBox(
            stoneWall,
            [x - 0.32, eaves, z - 0.32],
            [x + 0.32, top, z + 0.32],
        );
        walls.addBox(
            stoneWall,
            [x - 0.38, top - 0.2, z - 0.38],
            [x + 0.38, top, z + 0.38],
            ["bottom"],
        );
        chimneyTop = [x, top, z];
    }

    //  Windows: a metre square, a sill beneath, spaced along the front and
    //  the back on each storey, one in each side wall, the front's middle
    //  left to the door.
    const addWindow = (
        face: "front" | "back" | "left" | "right",
        along: number,
        level: number,
    ) => {
        const sill = level === 0 ? plinth + 0.9 : plinth + storey + 0.6;
        const inset = 0.02;
        const [ax, az, nx, nz] =
            face === "front"
                ? [along, fields.depth / 2, 0, 1]
                : face === "back"
                  ? [-along, -fields.depth / 2, 0, -1]
                  : face === "right"
                    ? [halfWidth, -along, 1, 0]
                    : [-halfWidth, along, -1, 0];
        const out = level === 1 ? outset : 0;
        const cx = ax + nx * (out + inset);
        const cz = az + nz * (out + inset);
        //  The window's own right, seen from outside.
        const [rx, rz] = [nz, -nx];
        const corner = (u: number, v: number): Point => [
            cx + rx * u,
            sill + v,
            cz + rz * u,
        ];
        glass.addQuad(windowPane, {
            corners: [
                corner(-0.5, 0),
                corner(0.5, 0),
                corner(0.5, 1),
                corner(-0.5, 1),
            ],
            from: [0, 0],
            to: [1, 1],
        });
        //  Closed shutters, a hand's width past the pane on each side and
        //  proud of it, so no glow shows through.
        if (fields.boarded) {
            const shutter = (u: number, v: number): Point => [
                cx + rx * u + nx * 0.03,
                sill + v,
                cz + rz * u + nz * 0.03,
            ];
            walls.addQuad(planks, {
                corners: [
                    shutter(-0.58, -0.06),
                    shutter(0.58, -0.06),
                    shutter(0.58, 1.06),
                    shutter(-0.58, 1.06),
                ],
                from: [0, 0],
                to: [1.16, 1.12],
            });
        }
        //  The reference hangs a box under a front window three times in
        //  four, an upper one every other, a side or back one under a
        //  quarter: 1.1 m long, 0.26 deep, out 0.36 from the wall and
        //  0.5275 m under the window. One roll a window, from a stream of
        //  its own, so the boxes move nothing else.
        const odds = face === "front" ? (level === 0 ? 0.75 : 0.5) : 0.3 * 0.75;
        if (boxes() < odds && fields.flowerBoxes)
            addFlowerBox(walls, {
                length: 1.1,
                depth: 0.26,
                bottom: sill - 0.5275,
                back: 0.1,
                transform: ([u, y, w]) => [
                    cx + rx * u + nx * w,
                    y,
                    cz + rz * u + nz * w,
                ],
            });
        const sx = cx + nx * 0.06;
        const sz = cz + nz * 0.06;
        walls.addBox(
            planks,
            [
                sx - Math.abs(rx) * 0.6 - Math.abs(nx) * 0.08,
                sill - 0.1,
                sz - Math.abs(rz) * 0.6 - Math.abs(nz) * 0.08,
            ],
            [
                sx + Math.abs(rx) * 0.6 + Math.abs(nx) * 0.08,
                sill,
                sz + Math.abs(rz) * 0.6 + Math.abs(nz) * 0.08,
            ],
        );
    };
    const levels = isTall ? [0, 1] : [0];
    const boxes = createSeededRandom(seed ^ 0x5f10);
    //  The door's half-width, a sill's half-width and a gap: a front window
    //  nearer the door moves out to it, and gives way only where its sill
    //  would then pass the corner.
    const doorClear = 0.5 + 0.6 + 0.15;
    levels.forEach((level) => {
        const span = fields.width + (level === 1 ? 2 * outset : 0);
        const count = Math.max(1, Math.floor(span / 2));
        const step = span / count;
        for (let index = 0; index < count; index += 1) {
            const along = -span / 2 + step * (index + 0.5);
            addWindow("back", along, level);
            const fromDoor = along - fields.doorOffset;
            //  An upper window gives way to the hoist's hood over the door.
            if (
                level === 1 &&
                fields.hoist &&
                Math.abs(fromDoor) < hoistProportions.width / 2 + 0.7
            )
                continue;
            if (!fields.door || level === 1 || Math.abs(fromDoor) >= doorClear)
                addWindow("front", along, level);
            else if (
                fromDoor !== 0 &&
                Math.abs(fields.doorOffset + Math.sign(fromDoor) * doorClear) +
                    0.6 <=
                    span / 2 - 0.1
            )
                addWindow(
                    "front",
                    fields.doorOffset + Math.sign(fromDoor) * doorClear,
                    level,
                );
        }
        if (fields.depth >= 4) {
            addWindow("left", 0, level);
            addWindow("right", 0, level);
        }
    });

    //  The door, a step before it, where its lantern hangs, its sign.
    let lantern: Position | null = null;
    let hinge: DoorHinge | null = null;
    const leaf = createMeshBuilder();
    if (fields.door) {
        const { doorX, lanternX, signX, signSide } = layOutHouseFront(fields);
        const front = fields.depth / 2;
        const z = front + 0.02;
        //  A hinged door's doorway is a niche in the frame's darkest wood,
        //  the door texture's first column, so it adds no texture and no
        //  drawing, as a part of its own that glows at night, and its leaf
        //  apart, about its hinge.
        if (isHinged)
            addDoorNiche(opening, doorTexture, {
                left: doorX - 0.5,
                right: doorX + 0.5,
                foot: plinth,
                top: plinth + 2,
                readFront: () => front,
            });
        else
            walls.addQuad(doorTexture, {
                corners: [
                    [doorX - 0.5, plinth, z],
                    [doorX + 0.5, plinth, z],
                    [doorX + 0.5, plinth + 2, z],
                    [doorX - 0.5, plinth + 2, z],
                ],
                from: [0, 0],
                to: [1, 2],
            });
        if (isHinged) {
            //  Hinged on the side away from the lantern, so the leaf opens
            //  clear of it, and drawn both ways, as it shows its back open.
            const side: DoorHinge["side"] = lanternX > doorX ? -1 : 1;
            hinge = {
                at: [doorX + side * 0.5, plinth, z + 0.01],
                side,
                axis: [0, 1, 0],
            };
            const [left, right] = side < 0 ? [0, 1] : [-1, 0];
            const face: [Point, Point, Point, Point] = [
                [left, 0, 0],
                [right, 0, 0],
                [right, 2, 0],
                [left, 2, 0],
            ];
            leaf.addQuad(doorTexture, {
                corners: face,
                from: [0, 0],
                to: [1, 2],
            });
            leaf.addQuad(doorTexture, {
                corners: [face[1], face[0], face[3], face[2]],
                from: [0, 0],
                to: [1, 2],
            });
        }
        //  Three planks across the door, each a little proud of the last,
        //  as the windmill's out of use.
        if (fields.boarded)
            [0.35, 0.95, 1.55].forEach((sill, index) =>
                walls.addQuad(planks, {
                    corners: [
                        [doorX - 0.62, plinth + sill, z + 0.04 + index * 0.01],
                        [doorX + 0.62, plinth + sill, z + 0.04 + index * 0.01],
                        [
                            doorX + 0.62,
                            plinth + sill + 0.24,
                            z + 0.04 + index * 0.01,
                        ],
                        [
                            doorX - 0.62,
                            plinth + sill + 0.24,
                            z + 0.04 + index * 0.01,
                        ],
                    ],
                    from: [0, 0],
                    to: [1.24, 0.24],
                }),
            );
        walls.addBox(
            stoneWall,
            [doorX - doorStep.width / 2, ground - 0.1, z - 0.02],
            [doorX + doorStep.width / 2, plinth, front + doorStep.out],
            ["bottom"],
        );
        if (fields.lantern) {
            //  The reference's: its glass 1.95 m over the plinth, 0.44 m
            //  out, hung from an arm 0.46 m long 0.36 m over the glass.
            const { glassHeight, glassOut, armRise } = houseLanternProportions;
            const glassY = plinth + glassHeight;
            lantern = [lanternX, glassY, front + glassOut];
            walls.addBox(
                ironwork,
                [lanternX - 0.05, glassY + armRise - 0.07, front],
                [lanternX + 0.05, glassY + armRise + 0.07, front + 0.03],
            );
            walls.addBox(
                ironwork,
                [lanternX - 0.025, glassY + armRise - 0.025, front],
                [lanternX + 0.025, glassY + armRise + 0.025, front + 0.46],
            );
            walls.addBox(
                ironwork,
                [lanternX - 0.012, glassY + 0.24, front + glassOut - 0.012],
                [
                    lanternX + 0.012,
                    glassY + armRise - 0.025,
                    front + glassOut + 0.012,
                ],
            );
        }
        if (fields.sign)
            addHouseSign(walls, {
                anchor: [signX, plinth + houseSignProportions.armHeight, front],
                side: signSide,
                board: signTextures[fields.signPicture],
            });
    }

    if (fields.hoist)
        addHoist(walls, {
            x: fields.doorOffset,
            wallFront: halfDepth,
            eaves,
            pitchRadians,
            wall: gableWall,
            roof,
            hasCrate: fields.hoistCrate,
        });

    return {
        walls: walls.build(),
        windows: glass.build(),
        opening: opening.build(),
        chimneyTop,
        lantern,
        leaf: leaf.build(),
        hinge,
    };
}

/** What `addHoist` lays: the hood's middle along the front, the top
 *  storey's front, the house's eaves and pitch, its wall and roof, and
 *  whether a crate hangs from the hook. */
interface HoistOptions {
    x: number;
    wallFront: number;
    eaves: number;
    pitchRadians: number;
    wall: PixelTexture;
    roof: PixelTexture;
    hasCrate: boolean;
}

/** Where the hoist's parts stand, in the house's metres: the hood's
 *  floor, eaves, peak and face, the beam's height and reach, and the
 *  hook's height: higher with a crate, so the crate clears a head. */
function measureHoist({
    wallFront,
    eaves,
    pitchRadians,
    hasCrate,
}: Pick<HoistOptions, "wallFront" | "eaves" | "pitchRadians" | "hasCrate">) {
    const { width, out, floorUnderEaves, door, lintel, beam, hookUnderFloor } =
        hoistProportions;
    const floor = eaves - floorUnderEaves;
    const hoodEaves = floor + door.height + lintel;
    const peak = hoodEaves + (width / 2) * Math.tan(pitchRadians);
    const face = wallFront + out;
    return {
        floor,
        hoodEaves,
        peak,
        face,
        beamY: hoodEaves + (peak - hoodEaves) * 0.35,
        beamEnd: face + beam.out,
        hookY: hasCrate ? floor + 0.15 : floor - hookUnderFloor,
    };
}

/** The hoist's hood, loading door, beam, rope and hook into `builder`. */
function addHoist(
    builder: MeshBuilder,
    { x, wallFront, eaves, pitchRadians, wall, roof, hasCrate }: HoistOptions,
) {
    const { width, door, overhang, beam, cord, ropeIn } = hoistProportions;
    const { roofThickness } = houseProportions;
    const { floor, hoodEaves, peak, face, beamY, beamEnd, hookY } =
        measureHoist({ wallFront, eaves, pitchRadians, hasCrate });
    const half = width / 2;
    //  The hood's sides and face, back to the wall; the house's roof
    //  hides where they pass into it.
    builder.addBox(
        wall,
        [x - half, floor, wallFront - measureHoistRidgeReach(pitchRadians)],
        [x + half, hoodEaves, face],
        ["back", "top", "bottom"],
    );
    builder.addTriangle(
        wall,
        [
            [x - half, hoodEaves, face],
            [x + half, hoodEaves, face],
            [x, peak, face],
        ],
        [
            [x - half, hoodEaves],
            [x + half, hoodEaves],
            [x, peak],
        ],
    );
    //  Its floor's beam, a little proud of its sides and face.
    builder.addBox(
        planks,
        [x - half - 0.05, floor - 0.16, wallFront],
        [x + half + 0.05, floor, face + 0.05],
        ["back", "top"],
    );
    //  The two leaves of the loading door, each the door's planks with its
    //  frame on its outer edge, framed and braced in white as the barn's
    //  doors are, so the door reads against the planks from the play
    //  camera.
    const left = x - door.width / 2;
    const right = x + door.width / 2;
    const top = floor + door.height;
    const leafZ = face + 0.015;
    for (const [from, to, u0] of [
        [left, x, 0],
        [x, right, 1 - door.width / 2],
    ] as const)
        builder.addQuad(doorTexture, {
            corners: [
                [from, floor, leafZ],
                [to, floor, leafZ],
                [to, top, leafZ],
                [from, top, leafZ],
            ],
            from: [u0, 0],
            to: [u0 + door.width / 2, door.height],
        });
    //  The jambs stand on the floor's beam under the lintel, so neither
    //  shows its ends.
    const trim = 0.1;
    for (const [min, max, skip] of [
        [
            [left - trim, floor, face],
            [left, top, face + 0.05],
            ["back", "top", "bottom"],
        ],
        [
            [right, floor, face],
            [right + trim, top, face + 0.05],
            ["back", "top", "bottom"],
        ],
        [
            [left - trim, top, face],
            [right + trim, top + trim, face + 0.05],
            ["back"],
        ],
        [
            [x - trim / 2, floor, face],
            [x + trim / 2, top, face + 0.05],
            ["back", "top", "bottom"],
        ],
    ] as const)
        builder.addBox(paintedTrim, min, max, skip);
    //  A flat brace across each leaf, from its foot at the hinge to its
    //  head at the middle, laid left to right so it faces out.
    const braceZ = face + 0.04;
    for (const outer of [left, right]) {
        const inward = Math.sign(x - outer);
        const [fromX, fromY] = [outer + inward * trim, floor + 0.08];
        const [toX, toY] = [x - inward * trim, top - 0.08];
        const length = Math.hypot(toX - fromX, toY - fromY);
        //  Half the brace's width, square to its run.
        const across = trim / 2 / length;
        const [ax, ay, bx, by] =
            fromX < toX ? [fromX, fromY, toX, toY] : [toX, toY, fromX, fromY];
        const [px, py] = [-(by - ay) * across, (bx - ax) * across];
        builder.addQuad(paintedTrim, {
            corners: [
                [ax - px, ay - py, braceZ],
                [bx - px, by - py, braceZ],
                [bx + px, by + py, braceZ],
                [ax + px, ay + py, braceZ],
            ],
            from: [0, 0],
            to: [length, trim],
        });
    }
    //  The hood's roof: a slab each side from its ridge down past its
    //  sides, from past its face back to where its ridge meets the roof.
    //  Each stands its thickness straight up off its underside, as the
    //  house's slabs do, so both tops meet on the ridge's line under its
    //  cap at any pitch.
    const cos = Math.cos(pitchRadians);
    const slope = (half + overhang) / cos;
    const lift = roofThickness / cos;
    const back = wallFront - measureHoistRidgeReach(pitchRadians);
    const front = face + overhang;
    for (const side of [-1, 1]) {
        //  A box laid along the ridge, its x the run back, its y the
        //  slab's thickness and its z down the slope, so its slate's rows
        //  lie along the ridge as the roof's do. The -x side runs its x
        //  toward -z, so both turn its faces outward.
        builder.addBox(
            roof,
            side < 0 ? [back, 0, 0] : [-front, 0, 0],
            side < 0
                ? [front, roofThickness, slope]
                : [-back, roofThickness, slope],
            //  Its end in the roof and its edge under the ridge's cap.
            [side < 0 ? "left" : "right", "back"],
            ([run, up, down]) => [
                x + side * down * cos,
                peak - down * Math.sin(pitchRadians) + up / cos,
                side < 0 ? run : -run,
            ],
        );
    }
    //  The ridge's capping beam, as the roof's.
    const ridgeTop = peak + lift;
    builder.addBox(
        planks,
        [x - 0.16, ridgeTop - 0.12, back],
        [x + 0.16, ridgeTop + 0.08, front + 0.05],
        ["back", "bottom"],
    );
    //  The beam, out of the gable under the peak, a pulley block under its
    //  end, and the rope down to an iron hook that curls toward +x. Both
    //  take the walls' planks, so the hoist adds no texture of its own
    //  for them.
    const halfBeam = beam.size / 2;
    builder.addBox(
        planks,
        [x - halfBeam, beamY - halfBeam, face - 0.3],
        [x + halfBeam, beamY + halfBeam, beamEnd],
        ["back"],
    );
    const ropeZ = beamEnd - ropeIn;
    const blockFoot = beamY - halfBeam - 0.26;
    builder.addBox(
        planks,
        [x - 0.08, blockFoot, ropeZ - 0.08],
        [x + 0.08, beamY - halfBeam, ropeZ + 0.08],
        ["top"],
    );
    addRod(
        builder,
        rope,
        [x, blockFoot, ropeZ],
        [x, hookY + 0.16, ropeZ],
        cord,
    );
    const hook: Point[] = [
        [x, hookY + 0.18, ropeZ],
        [x, hookY, ropeZ],
        [x + 0.12, hookY - 0.1, ropeZ],
        [x + 0.22, hookY + 0.06, ropeZ],
    ];
    hook.forEach((point, index) => {
        if (index > 0) addRod(builder, ironwork, hook[index - 1], point, 0.045);
    });
    if (hasCrate) {
        //  A crate slung from the hook, its faces the whole crate texture.
        const size = hoistProportions.crate;
        const slingTop: Point = [x + 0.06, hookY - 0.08, ropeZ];
        const crateTop = hookY - 0.25;
        for (const corner of [-1, 1])
            addRod(
                builder,
                rope,
                slingTop,
                [x + corner * (size / 2 - 0.05), crateTop, ropeZ],
                cord * 0.7,
            );
        builder.addBox(crateTexture, [0, 0, 0], [1, 1, 1], [], ([u, v, w]) => [
            x + (u - 0.5) * size,
            crateTop - size + v * size,
            ropeZ + (w - 0.5) * size,
        ]);
    }
}

/** What `House` takes. */
export interface HouseProps extends HouseShapeOptions {
    /** Whether its chimney smokes, in place of `fields.smoke`, so a scene
     *  lights and puts out its fire without a new shape.
     *  @defaultValue `fields.smoke` */
    smoke?: boolean;
    /** Whether its windows glow by day too, as a lamp lit inside, such
     *  as a home its resident just moved into.
     *  @defaultValue `false` */
    lit?: boolean;
    /** Opens its walls and roof round the character the camera follows,
     *  as its `seeThrough` field says.
     *  @defaultValue `fields.seeThrough` */
    seeThrough?: boolean;
    /** The entity whose `DoorTrait` swings its door's leaf, as a map hands
     *  its house's view its own.
     *  @defaultValue the nearest enclosing Entity, such as a `Residence` */
    entity?: Entity;
}

//  ponytail: the engine opens a window only in a wind-bent mesh or a
//  crown's cards, so a see-through house draws each part as a wind-bent
//  mesh that bends by none of its weight. A see-through option on a plain
//  mesh in the engine lifts it.
/** Gives each of `parts` a wind bend of nothing, so it stands still on the
 *  mesh that opens round the character. */
function writeZeroWindBend(parts: readonly { geometry: BufferGeometry }[]) {
    for (const { geometry } of parts)
        geometry.setAttribute(
            windBendAttribute,
            new BufferAttribute(
                new Float32Array(geometry.getAttribute("position").count * 2),
                2,
            ),
        );
}

//  A crown's 1.4 m window leaves a roof over all but the character's
//  middle, so a house opens 2.6 m round it: the ground about its feet and
//  the way ahead show through the roof, and the rest of the roof stays.
/** The window a see-through house opens round the character. */
const houseWindow: SeeThroughOptions = { radius: 2.6 };

//  A window lit by day reads as a lamp inside at the golden hour without
//  outshining the sun on the walls; the night's 1.6 is the hour's own.
const litDayGlow = 0.9;

/** The house's walls, windows, smoke and lantern, for a scene that draws
 *  one outside a map, such as a bakery whose chimney smokes while it
 *  bakes. */
export function House({
    fields,
    seed,
    readGroundHeight,
    smoke = fields.smoke,
    lit = false,
    seeThrough = fields.seeThrough,
    entity,
}: HouseProps) {
    //  A house whose entity holds a kit door swings its leaf for the
    //  villagers who go in and out.
    const enclosing = useParentEntity();
    const parent = entity ?? enclosing;
    const isHinged = !!useTrait(parent ?? undefined, DoorTrait);
    useHouseDoorCheck(parent);
    const shape = useMemo(() => {
        const built = shapeHouse({ fields, seed, readGroundHeight, isHinged });
        if (seeThrough)
            writeZeroWindBend([
                ...built.walls,
                ...built.windows,
                ...built.opening,
                ...built.leaf,
            ]);
        return built;
        //  A new ground read comes with each change of the ground under it.
    }, [fields, seed, readGroundHeight, seeThrough, isHinged]);
    return (
        <group>
            {parent && shape.hinge && (
                <DoorLeaf
                    house={parent}
                    hinge={shape.hinge}
                    swing={fields.doorSwing}
                    leaf={shape.leaf}
                    seeThrough={seeThrough}
                />
            )}
            {shape.walls.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    cutout={texture === flowerBoxFace}
                    windBend={seeThrough}
                    seeThrough={seeThrough && houseWindow}
                />
            ))}
            {/*  The windows follow the hour, not a lamp, as Luminati's do. */}
            {shape.windows.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    glow={{
                        color: "#ffb870",
                        night: 1.6,
                        day: lit ? litDayGlow : 0,
                    }}
                    windBend={seeThrough}
                    seeThrough={seeThrough && houseWindow}
                />
            ))}
            {shape.opening.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    glow={doorwayGlow}
                    windBend={seeThrough}
                    seeThrough={seeThrough && houseWindow}
                />
            ))}
            {shape.chimneyTop && smoke && (
                <Smoke position={[...shape.chimneyTop]} />
            )}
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

//  A lamp-lit room past an open door, as a home's windows glow, so a
//  villager going in at night reads against a dark wall. The leaf covers
//  it while the door is shut.
/** How an open door's doorway glows: by night alone, below the
 *  windows' 1.6, since it shows the room and not a pane. */
export const doorwayGlow: KitGlow = { color: "#ffb870", night: 1 };

/** What `DoorLeaf` takes. */
export interface DoorLeafProps {
    house: Entity;
    hinge: DoorHinge;
    swing: DoorSwing;
    leaf: ReturnType<typeof shapeHouse>["leaf"];
    seeThrough: boolean;
}

/** How a hinged door's leaf stands turned about its hinge at `opening`,
 *  0 shut to 1 open, written into `into`. */
export function readLeafTurn(
    hinge: DoorHinge,
    swing: DoorSwing,
    opening: number,
    into = new Quaternion(),
) {
    return into.setFromAxisAngle(
        hingeAxis.set(...hinge.axis),
        readLeafTurnRadians({ side: hinge.side, swing, opening }),
    );
}
const hingeAxis = new Vector3();

/** A hinged door's leaf, swung each frame by its house's `DoorTrait`. */
export function DoorLeaf({
    house,
    hinge,
    swing,
    leaf,
    seeThrough,
}: DoorLeafProps) {
    const turnRef = useRef<Group>(null);
    useFrame(() => {
        if (turnRef.current)
            readLeafTurn(
                hinge,
                swing,
                readDoorOpening(house),
                turnRef.current.quaternion,
            );
    });
    //  It moves, so it stays out of the merged still draw and casts live.
    return (
        <KitStillContext value={false}>
            <group ref={turnRef} position={[...hinge.at]}>
                {leaf.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                        windBend={seeThrough}
                        seeThrough={seeThrough && houseWindow}
                    />
                ))}
            </group>
        </KitStillContext>
    );
}

//  Luminati's door lantern is 6 over 7 m, which under three's decay of 2
//  lights its step at about 0.7 under the moon; the lampposts went to 30
//  over 12 m for the reference's pool, so the door's goes to 15 over 9 m
//  to pool on its step as the reference's does. It flickers 0.25, holds a
//  house's priority of 3 in the pool, burns 0.15 by day, and its glass
//  glows by night alone, apart from its light's flicker.
export const houseLanternLight = {
    color: "#ffb46b",
    intensity: 15,
    distance: 9,
    flicker: 0.25,
    priority: 3,
};
export const houseLanternProportions = {
    glassHeight: 1.95,
    glassOut: 0.44,
    armRise: 0.36,
    //  The light 1 m out from the wall, past the glass: at 0.6 m its own
    //  wall, nearer than its step, burnt to white by night.
    lightOut: 0.56,
    dayShare: 0.15,
};

export const house = defineMapObject("house", {
    category: "buildings",
    icon: { glyph: "⌂", color: "#c9643c" },
    scales: false,
    help: "A gabled house of one or two storeys on a stone plinth, with windows that light at dusk.",
    fields: houseFields,
    build: buildHouse,
    view: House,
});
