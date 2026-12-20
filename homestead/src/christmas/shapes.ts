import { createSeededRandom, type PixelTexture } from "@spawnite/engine";
import {
    createMeshBuilder,
    type MeshBuilder,
    type Point,
} from "../kits/diorama-village/meshes";
import {
    type houseFields,
    houseProportions,
    measureHouse,
} from "../kits/diorama-village/objects/house";
import {
    addTreeWood,
    measureTree,
    treeFields,
    TreeSpecies,
} from "../kits/diorama-village/objects/tree";
import { drawBetween } from "../kits/diorama-village/palette";
import {
    baubles,
    brass,
    BulbColor,
    candleFlame,
    candleWax,
    defineBulbs,
    defineTreeBulb,
    garland,
    lightWire,
    star,
    wraps,
    wreath,
} from "./paint";

//  Each piece is laid into a kit mesh builder, so every piece of one
//  texture across a map merges into one draw, as the kit's own props do.

/** A string's bulbs, every one warm white. */
export const stringBulbs = defineBulbs("warm", BulbColor.Warm, [0, 1, 2, 3]);

/** A tree's bulbs, a small lit box each, by colour. */
//  fromEntries types its keys as string: every colour is mapped above.
export const treeBulbs = Object.fromEntries(
    Object.values(BulbColor).map((color) => [color, defineTreeBulb(color)]),
) as Record<BulbColor, PixelTexture>;

/** The metres a string's wire sags between two hooks a metre apart. */
const stringSag = 0.09;
/** The string's height, its wire and its bulbs, at 32 texels a metre. */
const stringHeight = 6 / 32;

/** What `addLightString` lays. */
export interface LightStringOptions {
    /** Its ends, at the hooks' height; it faces +z. */
    from: number;
    to: number;
    y: number;
    z: number;
}

/** A string of lights from `from` to `to` along x, sagging between hooks
 *  a metre apart: the wire and each colour's bulbs, each its texture. */
export function addLightString(
    builder: MeshBuilder,
    { from, to, y, z }: LightStringOptions,
) {
    const spans = Math.max(1, Math.round(to - from));
    const span = (to - from) / spans;
    //  Four quads a span, so the sag curves.
    const steps = spans * 4;
    const sagAt = (along: number) =>
        y - stringSag * Math.sin(((along / span) % 1) * Math.PI);
    const textures = [lightWire, stringBulbs];
    for (let step = 0; step < steps; step += 1) {
        const a = (step / steps) * (to - from);
        const b = ((step + 1) / steps) * (to - from);
        const topA = step % 4 === 0 ? y : sagAt(a);
        const topB = (step + 1) % 4 === 0 ? y : sagAt(b);
        for (const texture of textures)
            builder.addQuad(texture, {
                corners: [
                    [from + a, topA - stringHeight, z],
                    [from + b, topB - stringHeight, z],
                    [from + b, topB, z],
                    [from + a, topA, z],
                ],
                from: [a, 0],
                to: [b, stringHeight],
            });
    }
}

/** A flat card facing +z, centred on `center`, `size` metres across and
 *  `height` up, showing its texture once. */
function addCard(
    builder: MeshBuilder,
    texture: PixelTexture,
    center: Point,
    [width, height]: readonly [number, number],
    [textureWidth, textureHeight]: readonly [number, number],
) {
    const [x, y, z] = center;
    builder.addQuad(texture, {
        corners: [
            [x - width / 2, y - height / 2, z],
            [x + width / 2, y - height / 2, z],
            [x + width / 2, y + height / 2, z],
            [x - width / 2, y + height / 2, z],
        ],
        from: [0, 0],
        to: [textureWidth, textureHeight],
    });
}

/** A candle in a brass dish standing on `foot`. */
export function addCandle(builder: MeshBuilder, [x, y, z]: Point) {
    builder.addBox(
        brass,
        [x - 0.07, y, z - 0.07],
        [x + 0.07, y + 0.025, z + 0.07],
    );
    builder.addBox(
        candleWax,
        [x - 0.03, y + 0.025, z - 0.03],
        [x + 0.03, y + 0.2, z + 0.03],
        ["bottom"],
    );
    builder.addBox(
        candleFlame,
        [x - 0.02, y + 0.21, z - 0.02],
        [x + 0.02, y + 0.28, z + 0.02],
    );
}

/** A house's fields, as the kit's `houseFields` reads them. */
export type DecoratedHouseFields = ReturnType<typeof houseFields.parse>;

/** What hangs above a house's door. */
export enum DoorDress {
    /** A round wreath. */
    Wreath = "wreath",
    /** A swag of fir across the lintel. */
    Swag = "swag",
}

/** What a house wears: whether lights run along its eave, what hangs
 *  above its door, and whether a candle stands in each front window no
 *  flower box hides. */
export interface HouseDecorOptions {
    lights: boolean;
    door: DoorDress | null;
    candles: boolean;
}

/** The front windows a candle shows in: each front window's middle along
 *  the front and its sill's height, where no flower box hangs under it.
 *  ponytail: mirrors the kit's `shapeHouse`, which lays its windows and
 *  rolls each one's flower box in this order from a stream of its own;
 *  the kit exports no layout of its windows, and one would replace this. */
function findCandleWindows(fields: DecoratedHouseFields, seed: number) {
    const { plinth, storey } = houseProportions;
    const { outset } = measureHouse(fields, seed);
    const boxes = createSeededRandom(seed ^ 0x5f10);
    const doorClear = 0.5 + 0.6 + 0.15;
    const levels = fields.stories === 2 ? [0, 1] : [0];
    const windows: { along: number; sill: number; out: number }[] = [];
    const front = (along: number, level: number) => {
        const odds = level === 0 ? 0.75 : 0.5;
        if (boxes() < odds && fields.flowerBoxes) return;
        windows.push({
            along,
            sill: level === 0 ? plinth + 0.9 : plinth + storey + 0.6,
            out: level === 1 ? outset : 0,
        });
    };
    for (const level of levels) {
        const span = fields.width + (level === 1 ? 2 * outset : 0);
        const count = Math.max(1, Math.floor(span / 2));
        const step = span / count;
        for (let index = 0; index < count; index += 1) {
            const along = -span / 2 + step * (index + 0.5);
            boxes();
            const fromDoor = along - fields.doorOffset;
            if (!fields.door || level === 1 || Math.abs(fromDoor) >= doorClear)
                front(along, level);
            else if (
                fromDoor !== 0 &&
                Math.abs(fields.doorOffset + Math.sign(fromDoor) * doorClear) +
                    0.6 <=
                    span / 2 - 0.1
            )
                front(
                    fields.doorOffset + Math.sign(fromDoor) * doorClear,
                    level,
                );
        }
        if (fields.depth >= 4) {
            boxes();
            boxes();
        }
    }
    return windows;
}

/** A house's season in its own metres, its middle at the origin on the
 *  ground and its front toward +z: lights along the front eave, a wreath
 *  or a swag above the door, clear of its leaf's swing, and a candle in
 *  each front window no flower box hides, each where the kit's house
 *  lays its eave, door and windows. */
export function shapeHouseDecor(
    fields: DecoratedHouseFields,
    seed: number,
    options: HouseDecorOptions,
) {
    const { pitchRadians, eaves, outset, halfDepth } = measureHouse(
        fields,
        seed,
    );
    const { plinth, overhang } = houseProportions;
    const builder = createMeshBuilder();
    const front = fields.depth / 2;
    if (options.lights) {
        //  Under the eave's edge, where its fascia board would carry the
        //  hooks, a gable's overhang short of each corner.
        const reach = fields.width / 2 + outset;
        addLightString(builder, {
            from: -reach,
            to: reach,
            y: eaves - overhang * Math.tan(pitchRadians) - 0.04,
            z: halfDepth + overhang - 0.02,
        });
    }
    //  Above the doorway, whose top is 2 m over the plinth, so the leaf
    //  swings under it.
    const doorTop = plinth + 2;
    if (fields.door && options.door === DoorDress.Wreath)
        addCard(
            builder,
            wreath,
            [fields.doorOffset, doorTop + 0.31, front + 0.06],
            [0.56, 0.56],
            [0.625, 0.625],
        );
    if (fields.door && options.door === DoorDress.Swag)
        addCard(
            builder,
            garland,
            [fields.doorOffset, doorTop + 0.26, front + 0.05],
            [1.3, 0.375 * 1.3],
            [1, 0.375],
        );
    if (options.candles && !fields.hoist)
        for (const { along, sill, out } of findCandleWindows(fields, seed))
            addCandle(builder, [along + 0.25, sill, front + out + 0.1]);
    return builder.build();
}

/** The square's tree: its height, and how wide its tiers spread against
 *  a wild pine's of that height. */
const squareTree = { height: 7.4, spread: 0.82 };

/** The colours a small pine's lights may take, one set picked by its
 *  seed: one colour, or the four in turn. */
const smallPineLights: readonly (readonly BulbColor[])[] = [
    [BulbColor.Warm],
    [BulbColor.Red],
    [BulbColor.Green],
    [BulbColor.Blue],
    [BulbColor.Gold],
    [BulbColor.Red, BulbColor.Gold, BulbColor.Green, BulbColor.Blue],
];

/** A pine's tiers, as the kit measures them. */
type PineTiers = ReturnType<typeof measureTree>["tiers"];

/** A pine of `height` with its tiers spread by `spread`, its measure. */
function measureSpreadPine(height: number, spread: number, seed: number) {
    const fields = {
        ...treeFields.parse({ species: TreeSpecies.Pine }),
        height,
    };
    const measured = measureTree(fields, seed);
    return {
        fields,
        measured: {
            ...measured,
            tiers: measured.tiers.map((tier) => ({
                ...tier,
                radius: tier.radius * spread,
            })),
        },
    };
}

/** Each tier's rings from the bottom up, each a height and a radius
 *  through its corners: its rim drooped below its base, its waist 0.3 of
 *  its height up at 0.66 of its radius, and its tip.
 *  ponytail: mirrors the kit's `addTreeWood`, which lays a tier's needles
 *  on these rings and exports no measure of them. A kit measure would
 *  replace this. */
function measureTierRings({ base, height, radius, shade }: PineTiers[number]) {
    const droop = (0.34 - (0.14 * (shade - 0.74)) / 0.26) * radius * 0.3;
    return [
        [base - droop, radius],
        [base + 0.3 * height, radius * 0.66],
        [base + height, 0.03],
    ] as const;
}

/** The radius through the corners of the widest tier at `y`. */
function measureNeedleRadius(tiers: PineTiers, y: number) {
    let widest = 0;
    for (const tier of tiers) {
        const rings = measureTierRings(tier);
        for (let index = 0; index + 1 < rings.length; index += 1) {
            const [low, lowRadius] = rings[index];
            const [high, highRadius] = rings[index + 1];
            if (y >= low && y <= high)
                widest = Math.max(
                    widest,
                    lowRadius +
                        (highRadius - lowRadius) * ((y - low) / (high - low)),
                );
        }
    }
    return widest;
}

/** The faces round a kit pine's tier. Its corners stand at whole steps
 *  of a turn over this, from +z toward +x. */
const tierSides = 12;
const tierStep = (Math.PI * 2) / tierSides;

/** How far out a tier's face stands at `angleRadians`, as a share of the
 *  radius through its corners, the most over `angleRadians` ±
 *  `spreadRadians`. */
function measureFaceShare(angleRadians: number, spreadRadians: number) {
    const intoStep =
        (((angleRadians - spreadRadians) % tierStep) + tierStep) % tierStep;
    //  A corner inside the span stands at the full radius.
    if (intoStep + 2 * spreadRadians >= tierStep) return 1;
    const share = (into: number) =>
        Math.cos(tierStep / 2) / Math.cos(into - tierStep / 2);
    return Math.max(share(intoStep), share(intoStep + 2 * spreadRadians));
}

/** Metres between a bulb or bauble and the needles under it. */
const needleClearance = 0.01;

/** Where a box hangs on a pine: the height asked for its middle, its
 *  angle round the trunk from +z toward +x, and its half-size. */
interface HangOptions {
    height: number;
    angleRadians: number;
    half: number;
}

/** The middle of a box `half` across each way at `height` and
 *  `angleRadians`, its inner corners just outside every tier's needles
 *  over its height, so nothing hung on the tree sinks into it. */
function placeOutside(
    tiers: PineTiers,
    { height: asked, angleRadians: angle, half }: HangOptions,
): Point {
    //  A box across a tier's rim would stand out in the air below the
    //  rim, so it sits on the rim's top instead.
    let y = asked;
    for (const tier of tiers) {
        const [[rim]] = measureTierRings(tier);
        if (Math.abs(y - rim) < half) y = rim + half;
    }
    //  The needles' widest over the box's height is at one of its ends or
    //  at a ring between them.
    const heights = [y - half, y, y + half];
    for (const tier of tiers)
        for (const [ringY] of measureTierRings(tier))
            if (ringY > y - half && ringY < y + half) heights.push(ringY);
    const needles = Math.max(
        ...heights.map((height) => measureNeedleRadius(tiers, height)),
    );
    const spreadRadians = Math.atan2(
        half * Math.SQRT2,
        Math.max(needles, half),
    );
    //  How far the box reaches toward the trunk from its middle.
    const inward =
        half * (Math.abs(Math.sin(angle)) + Math.abs(Math.cos(angle)));
    const radius =
        needles * measureFaceShare(angle, spreadRadians) +
        inward +
        needleClearance;
    return [Math.sin(angle) * radius, y, Math.cos(angle) * radius];
}

/** How a pine is dressed: its spiral's turns and bulbs, their colours
 *  in turn and half-size, its baubles, and the seed that places them. */
interface PineDressOptions {
    turns: number;
    bulbs: number;
    baubleCount: number;
    bulbColors: readonly BulbColor[];
    bulbSize: number;
    seed: number;
}

/** Half a bauble's size. */
const baubleHalf = 0.09;

/** Spots a bauble tries before it is left off the tree. */
const baubleDraws = 6;

/** Lays bulbs in a spiral round a pine's tiers and baubles among them,
 *  every one on the needles' outside. */
function dressPine(
    builder: MeshBuilder,
    tiers: PineTiers,
    { turns, bulbs, baubleCount, bulbColors, bulbSize, seed }: PineDressOptions,
) {
    const random = createSeededRandom(seed);
    const low = tiers[0].base + 0.15;
    const high = tiers.at(-1)!.base + tiers.at(-1)!.height * 0.8;
    const cube = (texture: PixelTexture, [x, y, z]: Point, half: number) =>
        builder.addBox(
            texture,
            [x - half, y - half, z - half],
            [x + half, y + half, z + half],
        );
    for (let index = 0; index < bulbs; index += 1) {
        const share = index / bulbs;
        const y = low + (high - low) * share;
        const angle = share * turns * Math.PI * 2;
        const color = bulbColors[index % bulbColors.length];
        cube(
            treeBulbs[color],
            placeOutside(tiers, {
                height: y,
                angleRadians: angle,
                half: bulbSize,
            }),
            bulbSize,
        );
    }
    const kinds = Object.values(baubles);
    const hung: Point[] = [];
    //  Two baubles in one place would share faces and flicker, so a
    //  bauble that lands on another draws again, and one that keeps
    //  landing on others is left off.
    const isClear = (at: Point) =>
        hung.every((other) =>
            at.some(
                (value, axis) =>
                    Math.abs(value - other[axis]) >= 2 * baubleHalf,
            ),
        );
    for (let index = 0; index < baubleCount; index += 1) {
        for (let draw = 0; draw < baubleDraws; draw += 1) {
            const at = placeOutside(tiers, {
                height: drawBetween(random, low, high) - 0.08,
                angleRadians: random() * Math.PI * 2,
                half: baubleHalf,
            });
            if (!isClear(at)) continue;
            hung.push(at);
            cube(kinds[index % kinds.length], at, baubleHalf);
            break;
        }
    }
}

/** The square's tree: a tall, slim pine dressed in a spiral of warm
 *  lights and baubles, its star facing +z, the camera's way. */
export function shapeSquareTree(seed: number) {
    const { fields, measured } = measureSpreadPine(
        squareTree.height,
        squareTree.spread,
        seed,
    );
    const builder = createMeshBuilder();
    addTreeWood(builder, fields, measured);
    const { tiers } = measured;
    dressPine(builder, tiers, {
        turns: 6,
        bulbs: 170,
        baubleCount: 64,
        bulbColors: [BulbColor.Warm],
        bulbSize: 0.05,
        seed,
    });
    const top = tiers.at(-1)!;
    addCard(
        builder,
        star,
        [0, top.base + top.height + 0.2, 0.08],
        [0.8, 0.8],
        [0.75, 0.75],
    );
    return builder.build();
}

/** A small pine, 1.8 m unless `height` says, with a few baubles, a star
 *  and lights of the colours its seed picks, to stand by a door or a
 *  path. */
export function shapeSmallPine(seed: number, height = 1.8) {
    const { fields, measured } = measureSpreadPine(height, 1.15, seed);
    const builder = createMeshBuilder();
    addTreeWood(builder, fields, measured);
    const pick = createSeededRandom(seed ^ 0x11e7);
    dressPine(builder, measured.tiers, {
        turns: 3,
        bulbs: 26,
        baubleCount: 8,
        bulbColors:
            smallPineLights[Math.floor(pick() * smallPineLights.length)],
        bulbSize: 0.035,
        seed,
    });
    const top = measured.tiers.at(-1)!;
    addCard(
        builder,
        star,
        [0, top.base + top.height + 0.08, 0.04],
        [0.34, 0.34],
        [0.75, 0.75],
    );
    return builder.build();
}

/** The presents' sizes, wraps and turns, round a middle on the ground. */
const presentLayout = [
    { at: [0, 0], size: [0.5, 0.42, 0.5], wrap: wraps.red, yaw: 0.2 },
    { at: [0.55, 0.2], size: [0.36, 0.3, 0.36], wrap: wraps.green, yaw: -0.4 },
    { at: [-0.5, 0.25], size: [0.42, 0.52, 0.34], wrap: wraps.cream, yaw: 0.5 },
    { at: [0.1, 0.55], size: [0.3, 0.24, 0.3], wrap: wraps.blue, yaw: 0.9 },
    {
        at: [0.08, 0.02],
        size: [0.3, 0.26, 0.3],
        wrap: wraps.green,
        yaw: -0.2,
        on: 0.42,
    },
] as const;

/** A heap of presents round the origin, each a box in its wrap with the
 *  ribbon's cross on each face. */
export function shapePresents() {
    //  Shaded as though a metre up, so the kit's darkening at the foot,
    //  made for walls, leaves the small boxes their colour.
    const builder = createMeshBuilder({ ground: -1 });
    for (const { at, size, wrap, yaw, ...rest } of presentLayout) {
        const lift = "on" in rest ? rest.on : 0;
        const [sx, sy, sz] = size;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        //  A half-metre box, so the wrap's ribbon lies centred on each
        //  face, scaled to the present's size and turned.
        builder.addBox(
            wrap,
            [0, 0, 0],
            [0.5, 0.5, 0.5],
            ["bottom"],
            ([x, y, z]) => {
                const px = (x / 0.5 - 0.5) * sx;
                const pz = (z / 0.5 - 0.5) * sz;
                return [
                    at[0] + px * cos + pz * sin,
                    lift + (y / 0.5) * sy,
                    at[1] - px * sin + pz * cos,
                ];
            },
        );
    }
    return builder.build();
}
