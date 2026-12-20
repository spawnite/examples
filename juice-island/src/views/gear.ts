import { Color, type BufferGeometry } from "three";
import {
    addBox,
    addLathe,
    addPost,
    finishGeometry,
    woodColour,
    type Builder,
    type Point,
} from "./woodwork";

//  The equipment a training shows, built in code in vertex colours, each
//  in its own metres from the bone that carries it: a wicker basket and a
//  wooden pack frame on the back, a red headband and a white cook's cap. The
//  tool rack's pegs draw the basket and the knife from the same builders.

export const wicker = new Color("#c99a55");
const wickerBand = new Color("#a8783d");
const headbandRed = new Color("#d8402f");
const capWhite = new Color("#f4efe2");
export const steel = new Color("#c7ccd1");

function build(add: (builder: Builder) => void): BufferGeometry {
    const builder: Builder = { positions: [], colours: [] };
    add(builder);
    return finishGeometry(builder);
}

/** A wicker basket standing on `at`, wider at its rim, banded every
 *  few centimetres. */
export function addBasket(builder: Builder, at: Point, scale = 1) {
    addLathe(builder, {
        outline: [
            [0, 0],
            [0.15 * scale, 0],
            [0.19 * scale, 0.32 * scale],
            [0.2 * scale, 0.36 * scale],
            [0.17 * scale, 0.36 * scale],
        ],
        segments: 9,
        at,
        colourAt: (height) =>
            Math.floor(height / (0.08 * scale)) % 2 === 0 ? wicker : wickerBand,
    });
}

/** A knife, its blade along +z from a wooden handle at `at`. */
export function addKnife(builder: Builder, at: Point) {
    addBox(builder, {
        foot: at,
        size: [0.035, 0.035, 0.11],
        turn: 0,
        colour: woodColour,
    });
    addBox(builder, {
        foot: [at[0], at[1] + 0.005, at[2] + 0.12],
        size: [0.012, 0.03, 0.15],
        turn: 0,
        colour: steel,
    });
}

/** What each training shows, keyed by the bone it rides on. */
export enum Gear {
    BackBasket = "back-basket",
    PackFrame = "pack-frame",
    Headband = "headband",
    Cap = "cap",
}

/** The bone each piece rides on, by its name in the islander's rig. */
export const gearBones: Record<Gear, string> = {
    [Gear.BackBasket]: "Chest",
    [Gear.PackFrame]: "Chest",
    [Gear.Headband]: "Head",
    [Gear.Cap]: "Head",
};

/** Each piece in the body's axes, from its bone: the islander faces -z,
 *  so its back is +z. Each is sized past life against the island's
 *  chunky people, so it reads from the tycoon camera, as Hay Day's
 *  workers' hats and baskets do. */
export const gearGeometries: Record<Gear, BufferGeometry> = {
    [Gear.BackBasket]: build((builder) =>
        addBasket(builder, [0, -0.32, 0.3], 1.45),
    ),
    [Gear.PackFrame]: build((builder) => {
        for (const side of [-0.2, 0.2])
            addPost(builder, {
                foot: [side, -0.5, 0.27],
                height: 0.9,
                radius: 0.04,
            });
        for (const height of [-0.42, -0.05, 0.3])
            addBox(builder, {
                foot: [0, height, 0.27],
                size: [0.46, 0.08, 0.08],
                turn: 0,
                colour: woodColour,
            });
    }),
    [Gear.Headband]: build((builder) => {
        addLathe(builder, {
            outline: [
                [0.215, 0],
                [0.215, 0.1],
            ],
            segments: 12,
            at: [0, 0.17, 0],
            colourAt: () => headbandRed,
        });
        //  The knot's two tails behind, which tell a headband from hair.
        for (const side of [-1, 1])
            addBox(builder, {
                foot: [side * 0.05, 0.02, 0.27],
                size: [0.06, 0.2, 0.025],
                turn: side * 0.35,
                colour: headbandRed,
            });
    }),
    [Gear.Cap]: build((builder) =>
        addLathe(builder, {
            outline: [
                [0.22, 0],
                [0.22, 0.08],
                [0.27, 0.22],
                [0.26, 0.36],
                [0.14, 0.42],
                [0, 0.43],
            ],
            segments: 12,
            at: [0, 0.16, 0],
            colourAt: () => capWhite,
        }),
    ),
};

/** The prep knife in a player's worker, from its grip. */
export const knifeGeometry = build((builder) =>
    addKnife(builder, [0, 0, -0.04]),
);
