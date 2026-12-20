import { useFrame } from "@react-three/fiber";
import {
    box,
    createSeededRandom,
    definePixelTexture,
    findFollowedEntity,
    TextureVariation,
    TransformTrait,
    usePixelTexture,
    useWorld,
    type ColliderOptions,
    type PixelPaintContext,
    type PixelTexture,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import {
    Box3,
    type Group,
    type Mesh,
    MeshLambertMaterial,
    Vector3,
} from "three";
import { KitMesh } from "../kitMesh";
import {
    createMeshBuilder,
    mergeByTexture,
    type MeshBuilder,
    type Point,
    type TexturedPart,
} from "../meshes";
import { createNoise, palette } from "../palette";
import {
    planks,
    roofTiles,
    slate,
    stoneWall,
    thatch,
} from "../painters/buildings";
import { ironwork } from "../painters/furniture";
import { rope } from "../painters/props";
import { Lantern } from "./lantern";

//  Stardew Valley marks a map's edge with nothing but the path running
//  off it, and Animal Crossing's gates and Hay Day's town arches stand
//  over the way out, named by a sign. Ours is a timber arch over the
//  road, a sign hung from its beam carved with where the road goes.

/** The roof an arch wears. */
export enum TravelArchRoof {
    Tiles = "tiles",
    Slate = "slate",
    Thatch = "thatch",
    Planks = "planks",
}

/** What an arch's posts carry beside the timber. */
export enum TravelArchTrim {
    None = "none",
    /** Leaves and white flowers climbing a post. */
    Vines = "vines",
    /** A blue cloth on each post's faces. */
    Banners = "banners",
    /** Rope wound round each post. */
    Rope = "rope",
    /** Iron bands round the posts and plates at the joints. */
    Iron = "iron",
}

/** The picture carved on an arch's round sign. */
export enum TravelArchSign {
    Wheat = "wheat",
    House = "house",
    Anchor = "anchor",
    Pickaxe = "pickaxe",
    Leaf = "leaf",
}

/** An arch's variant: its roof, its trim and its sign's picture. */
export interface TravelArchLook {
    roof: TravelArchRoof;
    trim: TravelArchTrim;
    sign: TravelArchSign;
}

//  The picked concept stands its posts a path's width apart on stone
//  feet, its roof a low gable over a tie beam. Ours keeps the opening at
//  3.24 m, past a road gate's 3.2, and the roof low, 0.9 m from eave to
//  ridge, so it hides little of a character walking under it.
/** The arch's sizes in metres, about its middle on the ground: x across
 *  the road, z along it. */
export const travelArchProportions = {
    /** Metres between the feet's inner faces, the way left open. */
    opening: 3.24,
    post: 0.26,
    foot: 0.46,
    footHeight: 0.55,
    beam: 0.22,
    beamTop: 2.9,
    /** Metres either side of the middle the beam reaches. */
    beamReach: 2.2,
    eaves: { x: 2.45, y: 2.82 },
    ridge: 3.72,
    /** Metres along the road the roof reaches either side. */
    roofDepth: 0.6,
    roofThickness: 0.07,
    /** A sign hangs at each gable end, `out` along the road from the
     *  middle, so the opening under the beam stays clear. */
    sign: {
        y: 3.18,
        radius: 0.34,
        thickness: 0.06,
        out: 0.74,
        tiltRadians: 0.35,
    },
    /** Metres up a post its lantern's arm stands out from. */
    lanternArm: 2.2,
};

const {
    opening,
    post,
    foot,
    footHeight,
    beam,
    beamTop,
    beamReach,
    eaves,
    ridge,
    roofDepth,
    roofThickness,
    sign,
    lanternArm,
} = travelArchProportions;

/** A post's middle on x. */
const postX = opening / 2 + foot / 2;
const beamBottom = beamTop - beam;

const { crateWood, cream, moss, daisy, paintBlue, gold } = palette.ramps;

/** Warm timber for the frame: beams of grain running the long way, a
 *  dark check every so often, two metres a repeat. */
const archTimber = definePixelTexture({
    name: "arch-timber",
    width: 32,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const grain = createNoise(random, 8);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const value = grain(x / 8, y / 1.5);
                const isCheck = x % 8 === 0 && random() < 0.5;
                const tone = isCheck
                    ? 2
                    : 3 + Math.min(2, Math.floor(value * 3));
                color.setPixel(x, y, crateWood[tone]);
                bump.setPixel(x, y, isCheck ? 0 : 1 + value);
            }
    },
});

/** Leaves in clumps with a white flower here and there, for vines. */
const archLeaves = definePixelTexture({
    name: "arch-leaves",
    width: 16,
    height: 16,
    normalScale: 0.9,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const clumps = createNoise(random, 4);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const value = clumps(x / 4, y / 4);
                color.setPixel(
                    x,
                    y,
                    moss[1 + Math.min(3, Math.floor(value * 4))],
                );
                bump.setPixel(x, y, 1 + value * 2);
            }
        for (let flower = 0; flower < 5; flower += 1) {
            const x = Math.floor(random() * (width - 2)) + 1;
            const y = Math.floor(random() * (height - 2)) + 1;
            for (const [dx, dy] of [
                [0, -1],
                [-1, 0],
                [1, 0],
                [0, 1],
            ])
                color.setPixel(x + dx, y + dy, daisy[2]);
            color.setPixel(x, y, gold[3]);
            bump.setPixel(x, y, 3);
        }
    },
});

/** A blue cloth with a gold diamond, hemmed top and bottom. */
const archBanner = definePixelTexture({
    name: "arch-banner",
    width: 8,
    height: 16,
    pixelsPerMetre: 20,
    normalScale: 0.4,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isHem = y < 1 || y >= height - 1;
                const diamond =
                    Math.abs(x - 3.5) + Math.abs(y - 7.5) <= 2.6 &&
                    Math.abs(x - 3.5) + Math.abs(y - 7.5) > 1;
                color.setPixel(
                    x,
                    y,
                    isHem
                        ? gold[1]
                        : diamond
                          ? gold[2]
                          : paintBlue[x === 0 || x === width - 1 ? 0 : 1],
                );
                bump.setPixel(x, y, isHem || diamond ? 1 : 0.5);
            }
    },
});

/** Each sign's picture as rows of texels, its top row first: `#` carved
 *  and lit, `+` carved and shaded. */
const signPictures: Record<TravelArchSign, readonly string[]> = {
    [TravelArchSign.Wheat]: [
        "      #     ",
        "     ###    ",
        "  # ##+## # ",
        " ### ### ###",
        "  #+#+#+#+# ",
        "   ### ###  ",
        "    #+#+#   ",
        "     ###    ",
        "      #     ",
        "      #     ",
        "      #     ",
        "      #     ",
    ],
    [TravelArchSign.House]: [
        "      #     ",
        "     ###    ",
        "    #####   ",
        "   #######  ",
        "  ######### ",
        " ###########",
        "  #+++#+++# ",
        "  #+++#+++# ",
        "  ####+#### ",
        "  ###+++### ",
        "  ###+++### ",
        "  ###+++### ",
    ],
    [TravelArchSign.Anchor]: [
        "     ###    ",
        "     #+#    ",
        "     ###    ",
        "   #######  ",
        "      #     ",
        "      #     ",
        "      #     ",
        " #    #    #",
        " ##   #   ##",
        "  ##  #  ## ",
        "   #######  ",
        "     ###    ",
    ],
    [TravelArchSign.Pickaxe]: [
        "   ######   ",
        " ###++++### ",
        "##   ##   ##",
        "#    ##    #",
        "     ##     ",
        "     ##     ",
        "     ##     ",
        "     ##     ",
        "     ##     ",
        "     ##     ",
        "     ##     ",
        "     ++     ",
    ],
    [TravelArchSign.Leaf]: [
        "        ### ",
        "      ######",
        "    ####+###",
        "   ####+####",
        "  ####+#### ",
        "  ###+####  ",
        " ###+####   ",
        " ##+####    ",
        " #+####     ",
        " +###       ",
        "+           ",
        "            ",
    ],
};

/** Texels across a sign's face, and the face's metres a repeat. */
const signTexels = 16;
const signPixelsPerMetre = signTexels / (sign.radius * 2);

/** The texels in from a sign's edge its picture starts. */
const signMargin = (signTexels - 12) / 2;

/** A round board of dark planks in a darker rim, its picture carved pale
 *  into its middle at a texel a mark, about the world's own. The sign
 *  faces the camera's side, which the sun leaves in shade, so its picture
 *  is the palest thing on it, as the notice board's writing is. */
const paintSign =
    (picture: readonly string[]) =>
    ({ color, height: bump, random }: PixelPaintContext) => {
        const middle = (signTexels - 1) / 2;
        const planks = [crateWood[1], crateWood[2]];
        for (let y = 0; y < signTexels; y += 1)
            for (let x = 0; x < signTexels; x += 1) {
                const isRim = Math.hypot(x - middle, y - middle) > 6.9;
                const plank = planks[Math.floor(y / 4) % 2];
                const board = random() < 0.15 ? crateWood[3] : plank;
                color.setPixel(x, y, isRim ? crateWood[0] : board);
                bump.setPixel(x, y, isRim ? 1.5 : 0.6);
            }
        for (const [row, line] of picture.entries())
            for (const [column, mark] of line.split("").entries()) {
                if (mark === " ") continue;
                const x = signMargin + column;
                const y = signMargin + row;
                color.setPixel(x, y, mark === "+" ? cream[1] : cream[3]);
                bump.setPixel(x, y, 1.2);
            }
    };

/** Each sign's painted face. */
const signFaces = Object.fromEntries(
    Object.values(TravelArchSign).map((kind) => [
        kind,
        definePixelTexture({
            name: `arch-sign-${kind}`,
            width: signTexels,
            height: signTexels,
            pixelsPerMetre: signPixelsPerMetre,
            normalScale: 0.8,
            variation: TextureVariation.None,
            paint: paintSign(signPictures[kind]),
        }),
    ]),
) as Record<TravelArchSign, PixelTexture>;

const roofTextures = {
    [TravelArchRoof.Tiles]: roofTiles,
    [TravelArchRoof.Slate]: slate,
    [TravelArchRoof.Thatch]: thatch,
    [TravelArchRoof.Planks]: planks,
} satisfies Record<TravelArchRoof, unknown>;

/** A beam `width` thick and `depth` deep from `from` to `to`, both on the
 *  plane z = 0 across the road, such as a brace. */
function addStrut(
    builder: MeshBuilder,
    from: readonly [number, number],
    to: readonly [number, number],
    { width, depth }: { width: number; depth: number },
) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    builder.addBox(
        archTimber,
        [0, -width / 2, -depth / 2],
        [length, width / 2, depth / 2],
        [],
        ([x, y, z]: Point): Point => [
            from[0] + x * cos - y * sin,
            from[1] + x * sin + y * cos,
            z,
        ],
    );
}

/** The faces of a round sign `along` metres along the road from the
 *  middle: a disc each side wearing `face` and a rim of timber between
 *  them. */
function addSign(builder: MeshBuilder, face: PixelTexture, along: number) {
    const sides = 16;
    const half = sign.thickness / 2;
    //  Its foot kicked out from the arch, so its face turns up to the sky
    //  and the camera above rather than into the roof's shade.
    const hinge = sign.y + sign.radius * 0.8;
    const tilt = -Math.sign(along) * sign.tiltRadians;
    const hang = (x: number, y: number, z: number): Point => [
        x,
        hinge + (y - hinge) * Math.cos(tilt) - z * Math.sin(tilt),
        along + (y - hinge) * Math.sin(tilt) + z * Math.cos(tilt),
    ];
    const at = (index: number, z: number): Point => {
        const angle = (index / sides) * Math.PI * 2;
        return hang(
            Math.cos(angle) * sign.radius,
            sign.y + Math.sin(angle) * sign.radius,
            z,
        );
    };
    //  The face's metres from its bottom left, so its picture fills it.
    const circle = (index: number) => {
        const angle = (index / sides) * Math.PI * 2;
        return [
            Math.cos(angle) * sign.radius,
            Math.sin(angle) * sign.radius,
        ] as const;
    };
    const middleFront = hang(0, sign.y, half);
    const middleBack = hang(0, sign.y, -half);
    const flat = (index: number) => {
        const [x, y] = circle(index);
        return [x + sign.radius, y + sign.radius] as const;
    };
    //  The back reads the picture the right way round from behind.
    const mirrored = (index: number) => {
        const [x, y] = circle(index);
        return [sign.radius - x, y + sign.radius] as const;
    };
    for (let index = 0; index < sides; index += 1) {
        const front = [
            middleFront,
            at(index, half),
            at(index + 1, half),
        ] as const;
        builder.addTriangle(face, front, [
            [sign.radius, sign.radius],
            flat(index),
            flat(index + 1),
        ]);
        const back = [
            middleBack,
            at(index + 1, -half),
            at(index, -half),
        ] as const;
        builder.addTriangle(face, back, [
            [sign.radius, sign.radius],
            mirrored(index + 1),
            mirrored(index),
        ]);
        builder.addQuad(archTimber, {
            corners: [
                at(index, half),
                at(index, -half),
                at(index + 1, -half),
                at(index + 1, half),
            ],
            from: [0, 0],
            to: [sign.thickness, 0.14],
        });
    }
}

/** Leaves climbing the post at `x`, a clump every so often up both its
 *  faces along the road, and over its top. */
function addVines(builder: MeshBuilder, x: number, seed: number) {
    const random = createSeededRandom(seed);
    for (let y = footHeight; y < beamBottom; y += 0.26) {
        const size = 0.12 + random() * 0.1;
        const along = (random() - 0.5) * post;
        for (const face of [-1, 1]) {
            const z = face * (post / 2 + size / 3);
            builder.addBox(
                archLeaves,
                [x + along - size / 2, y, z - size / 2],
                [x + along + size / 2, y + size, z + size / 2],
            );
        }
    }
}

/** The trim at the post at `x`. */
function addPostTrim(
    builder: MeshBuilder,
    trim: TravelArchTrim,
    x: number,
    seed: number,
) {
    const side = post / 2;
    if (trim === TravelArchTrim.Vines && x < 0) addVines(builder, x, seed);
    if (trim === TravelArchTrim.Banners)
        for (const face of [-1, 1]) {
            const z = face * (side + 0.01);
            const [left, right] =
                face > 0 ? [x - 0.17, x + 0.17] : [x + 0.17, x - 0.17];
            builder.addQuad(archBanner, {
                corners: [
                    [left, 1.4, z],
                    [right, 1.4, z],
                    [right, 2.3, z],
                    [left, 2.3, z],
                ],
                from: [0, 0],
                to: [0.4, 0.8],
            });
        }
    if (trim === TravelArchTrim.Rope)
        for (const [bottom, top] of [
            [1.85, 2.15],
            [0.75, 0.9],
        ])
            builder.addRings(rope, {
                sides: 8,
                rings: [
                    { center: [x, bottom, 0], radius: side * 1.5 },
                    { center: [x, top, 0], radius: side * 1.5 },
                ],
            });
    if (trim === TravelArchTrim.Iron)
        for (const y of [0.9, 2.3])
            builder.addBox(
                ironwork,
                [x - side - 0.02, y, -side - 0.02],
                [x + side + 0.02, y + 0.08, side + 0.02],
            );
}

/** Where a lantern hangs off the post at `x`: a little in from its
 *  inner face, under the arm. */
const placeLantern = (x: number): [number, number, number] => [
    x - Math.sign(x) * (post / 2 + 0.27),
    lanternArm - 0.29,
    0,
];

/** The arch's faces by texture, standing on flat ground: `base` its
 *  feet, posts, trim and lantern arms, `top` its braces, beam and roof,
 *  and `signs` the sign at each gable end on its chains. The lanterns
 *  are `TravelArch`'s own. */
export function shapeTravelArch(look: TravelArchLook, seed = 1) {
    const builder = createMeshBuilder({ ground: 0 });
    const top = createMeshBuilder({ ground: 0 });
    const signs = createMeshBuilder({ ground: 0 });
    for (const x of [-postX, postX]) {
        //  Feet sink a little, for ground that falls away under them.
        builder.addBox(
            stoneWall,
            [x - foot / 2, -0.3, -foot / 2],
            [x + foot / 2, footHeight, foot / 2],
        );
        builder.addBox(
            archTimber,
            [x - post / 2, footHeight, -post / 2],
            [x + post / 2, beamBottom, post / 2],
            ["bottom", "top"],
        );
        addPostTrim(builder, look.trim, x, seed + (x > 0 ? 1 : 0));
        //  The lantern's arm out of the post's inner face.
        const inward = -Math.sign(x);
        const [lanternX] = placeLantern(x);
        builder.addBox(
            ironwork,
            [
                Math.min(x + (inward * post) / 2, lanternX) - 0.03,
                lanternArm,
                -0.03,
            ],
            [
                Math.max(x + (inward * post) / 2, lanternX) + 0.03,
                lanternArm + 0.05,
                0.03,
            ],
        );
        //  A brace from the post up to the beam either side.
        addStrut(
            top,
            [x + (inward * post) / 2, beamBottom - 0.45],
            [x + inward * 0.65, beamBottom],
            { width: 0.12, depth: 0.12 },
        );
    }
    top.addBox(
        archTimber,
        [-beamReach, beamBottom, -post / 2 - 0.02],
        [beamReach, beamTop, post / 2 + 0.02],
    );
    if (look.trim === TravelArchTrim.Iron)
        for (const x of [-postX, postX])
            top.addBox(
                ironwork,
                [x - 0.18, beamBottom - 0.02, post / 2 + 0.02],
                [x + 0.18, beamTop + 0.02, post / 2 + 0.04],
            );
    //  The king post from the beam to the ridge, and its two struts.
    top.addBox(archTimber, [-0.08, beamTop, -0.08], [0.08, ridge, 0.08]);
    for (const side of [-1, 1])
        addStrut(top, [0, beamTop + 0.15], [side * 1.2, ridge - 0.38], {
            width: 0.1,
            depth: 0.1,
        });
    //  A sign at each gable end on two short chains from the ridge beam.
    for (const side of [-1, 1]) {
        const along = side * sign.out;
        for (const x of [-0.16, 0.16])
            signs.addBox(
                ironwork,
                [x - 0.015, sign.y + sign.radius * 0.8, along - 0.015],
                [x + 0.015, ridge, along + 0.015],
            );
        addSign(signs, signFaces[look.sign], along);
    }

    //  The roof's two slopes laid with their ridge across the road, then
    //  turned a quarter so the ridge runs along it and the gable faces the
    //  way in and out, as the concept's does.
    const roof = createMeshBuilder({ ground: 0 });
    for (const side of [-1, 1])
        roof.addSlope({
            top: roofTextures[look.roof],
            under: archTimber,
            span: [-roofDepth, roofDepth],
            eave: { y: eaves.y, z: side * eaves.x },
            ridge: { y: ridge, z: 0 },
            thickness: roofThickness,
        });
    roof.addBox(
        archTimber,
        [-sign.out - 0.06, ridge - 0.02, -0.09],
        [sign.out + 0.06, ridge + roofThickness + 0.12, 0.09],
    );
    const turned = roof.build();
    for (const { geometry } of turned) geometry.rotateY(Math.PI / 2);
    return {
        base: mergeByTexture(builder.build()),
        top: mergeByTexture([...top.build(), ...turned]),
        signs: mergeByTexture(signs.build()),
    };
}

/** The arch's top as it stands, from its braces' feet to over its ridge
 *  and out past the signs, which `TravelArch` tests the character
 *  against. */
const topBounds = new Box3(
    new Vector3(-eaves.x - 0.1, beamBottom - 0.5, -sign.out - 0.3),
    new Vector3(eaves.x + 0.1, ridge + 0.25, sign.out + 0.3),
);

/** The arch's colliders: its two posts on their feet, and nothing over
 *  the way between them. */
export function buildTravelArch(): ColliderOptions[] {
    return [-postX, postX].map((x) => ({
        shape: box({ size: [foot, beamTop, foot] }),
        offset: [x, beamTop / 2, 0],
    }));
}

/** What `TravelArch` takes. */
export interface TravelArchProps {
    look: TravelArchLook;
    /** Picks where the vines' clumps grow. @defaultValue 1 */
    seed?: number;
    /** Fades the roof and the beam, and the signs out whole, while the
     *  followed character stands behind them. Off by default: a faded roof would show one
     *  player a character it hides from another, so only a game played
     *  alone turns it on. @defaultValue false */
    fades?: boolean;
}

//  Luminati's lamppost lights 12 m at 30; an arch's two lanterns share
//  the pool, so each lights a little less far.
const lanternLight = {
    color: "#ffb46b",
    intensity: 20,
    distance: 9,
    flicker: 0.2,
    priority: 2,
};

/** Warm amber glass, as the concept's lanterns glow by day too. */
const lanternGlass = "#d9862b";

//  Stardew Valley and Animal Crossing fade a roof or a canopy whole while
//  the player stands behind it. The top fades as one piece, beam and roof
//  alike, with no hole round the character, while the posts and the
//  lanterns stay solid. Faded, it writes no depth, so the character
//  draws whole through it rather than as an outline. The signs hang just
//  where the character's head passes, and their pale carving read as a
//  shape over it at any opacity the picture still showed at, so they
//  fade out whole: a player under the arch already knows the road.
/** Opacity of the beam and roof while the character the camera follows
 *  stands behind them. */
const fadedOpacity = 0.4;
/** Opacity of the signs then: gone. */
const fadedSignOpacity = 0;
/** The faded top's place among the see-through draws: after the ground's
 *  marks and a game's sprite cards up to 5, which write no depth, so one
 *  under the top still takes its veil, and before the swings' effects from
 *  8. Whole, it draws among the solids. */
export const fadedTopRenderOrder = 6;
/** Seconds the top takes to fade out or back. */
const fadeSeconds = 0.2;
/** Metres from a character's feet to its head, for the cover test. */
const characterHeight = 1.7;
/** Half a character's width on the screen, in clip units, for the cover
 *  test: a farmer's shoulder about 0.4 m out at the play camera. */
const characterHalfWidth = 0.05;

//  Scratch kept at module scope, so a frame's test builds nothing.
const worldBounds = new Box3();
const corner = new Vector3();
const feet = new Vector3();
const head = new Vector3();
const middle = new Vector3();

//  ponytail: the engine's seeThrough cuts a hole round the subject and
//  keeps its own covering test private, so a whole-piece fade repeats it
//  here. A public subject-occlusion read would lift this.
/** Whether the followed character at `feet` stands behind `group`'s
 *  top as `camera` draws it: farther from the camera than the top's
 *  middle, and overlapping it on the screen. */
function isBehindTop(group: Group, camera: Parameters<Vector3["project"]>[0]) {
    worldBounds.copy(topBounds).applyMatrix4(group.matrixWorld);
    worldBounds.getCenter(middle);
    if (feet.distanceTo(camera.position) <= middle.distanceTo(camera.position))
        return false;
    let left = Infinity;
    let right = -Infinity;
    let bottom = Infinity;
    let top = -Infinity;
    for (let index = 0; index < 8; index += 1) {
        corner
            .set(
                index & 1 ? worldBounds.max.x : worldBounds.min.x,
                index & 2 ? worldBounds.max.y : worldBounds.min.y,
                index & 4 ? worldBounds.max.z : worldBounds.min.z,
            )
            .project(camera);
        left = Math.min(left, corner.x);
        right = Math.max(right, corner.x);
        bottom = Math.min(bottom, corner.y);
        top = Math.max(top, corner.y);
    }
    head.copy(feet)
        .setY(feet.y + characterHeight)
        .project(camera);
    corner.copy(feet).project(camera);
    return (
        corner.x + characterHalfWidth > left &&
        corner.x - characterHalfWidth < right &&
        Math.max(corner.y, head.y) > bottom &&
        Math.min(corner.y, head.y) < top
    );
}

/** What `FadingPart` takes: one texture's faces, how far the top has
 *  faded, 0 whole to 1 faded, and its opacity once faded. */
interface FadingPartProps extends TexturedPart {
    fadeRef: RefObject<number>;
    fadedOpacity: number;
}

/** One texture's faces of the top: whole in a solid material, and
 *  while the top fades in a faint one that writes no depth, as the kit's
 *  `Ghost` draws, so the character behind it draws whole. */
function FadingPart({
    texture,
    geometry,
    fadeRef,
    fadedOpacity,
}: FadingPartProps) {
    const maps = usePixelTexture(texture);
    const meshRef = useRef<Mesh>(null);
    const [solid, faint] = useMemo(
        () => [
            new MeshLambertMaterial({ ...maps, vertexColors: true }),
            new MeshLambertMaterial({
                ...maps,
                vertexColors: true,
                transparent: true,
                depthWrite: false,
            }),
        ],
        [maps],
    );
    useEffect(
        () => () => {
            solid.dispose();
            faint.dispose();
        },
        [solid, faint],
    );
    useEffect(() => () => geometry.dispose(), [geometry]);
    useFrame(() => {
        const mesh = meshRef.current;
        if (!mesh) return;
        faint.opacity = 1 - fadeRef.current * (1 - fadedOpacity);
        const isWhole = fadeRef.current === 0;
        mesh.material = isWhole ? solid : faint;
        mesh.renderOrder = isWhole ? 0 : fadedTopRenderOrder;
    });
    return (
        <mesh
            ref={meshRef}
            geometry={geometry}
            material={solid}
            castShadow
            receiveShadow
        />
    );
}

/** A timber arch over a road, `look` its roof, trim and sign, with a
 *  lantern on each post lit at dusk. Its top fades while the character
 *  the camera follows stands behind it. */
export function TravelArch({ look, seed = 1, fades = false }: TravelArchProps) {
    const world = useWorld();
    const parts = useMemo(() => shapeTravelArch(look, seed), [look, seed]);
    const topRef = useRef<Group>(null);
    const fadeRef = useRef(0);
    useFrame(({ camera }, deltaSeconds) => {
        const group = topRef.current;
        if (!group) return;
        const at = fades
            ? findFollowedEntity(world)?.get(TransformTrait)?.position
            : undefined;
        if (at) feet.set(at.x, at.y, at.z);
        const target = at && isBehindTop(group, camera) ? 1 : 0;
        const step = deltaSeconds / fadeSeconds;
        fadeRef.current =
            target > fadeRef.current
                ? Math.min(target, fadeRef.current + step)
                : Math.max(target, fadeRef.current - step);
    });
    return (
        <group name="travel arch">
            {parts.base.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            <group ref={topRef} name="travel arch top">
                {parts.top.map(({ texture, geometry }) => (
                    <FadingPart
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                        fadeRef={fadeRef}
                        fadedOpacity={fadedOpacity}
                    />
                ))}
                {parts.signs.map(({ texture, geometry }) => (
                    <FadingPart
                        key={`sign ${texture.name}`}
                        texture={texture}
                        geometry={geometry}
                        fadeRef={fadeRef}
                        fadedOpacity={fadedSignOpacity}
                    />
                ))}
            </group>
            {[-postX, postX].map((x) => (
                <Lantern
                    key={x}
                    position={placeLantern(x)}
                    swingSeed={seed + Math.sign(x)}
                    light={lanternLight}
                    glassColor={lanternGlass}
                />
            ))}
        </group>
    );
}
