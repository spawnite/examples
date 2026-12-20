import { useMemo } from "react";
import {
    InstancedModel,
    type InstancedModelProps,
    type InstancePlacement,
} from "@spawnite/engine";
import {
    calculateDockPoint,
    deckTop,
    dockTurn,
    PlotCrop,
} from "../land/layout";
import { type Point } from "./woodwork";

//  The fruit crates.

/** A crate: where it stands, its turn, and the crop heaped on it. */
interface FruitCrate {
    at: Point;
    turn: number;
    crop: PlotCrop.Orange | PlotCrop.Lime;
}

/** Metres from the camera within which a crate's fruit draws whole: the
 *  island camera's nearest zoom, 30 m, and a margin, so the crates a press
 *  fills the screen beside show round fruit, and the opening view's 80 m
 *  draws the heaped ball. The engine cross-fades the switch over a quarter
 *  second. */
const heapedFruitDistance = 45;

/** A crate's fruit: the 300-triangle model the hoppers draw, and its
 *  56-triangle heaped ball from `heapedFruitDistance` on. */
export function readHeapedFruitLevels(
    fruit: "orange" | "lime",
): Pick<InstancedModelProps, "model" | "levels"> {
    return {
        model: fruit,
        levels: [{ model: `${fruit}-heaped`, distance: heapedFruitDistance }],
    };
}

const heapedFruit = {
    [PlotCrop.Orange]: readHeapedFruitLevels("orange"),
    [PlotCrop.Lime]: readHeapedFruitLevels("lime"),
};

/** Two crates of fruit on the dock, two thirds of the way out, against
 *  one edge between its piles, so the dock hand and the deckhand walk the
 *  deck's middle clear of them; the boat's load is `SailingBoat`'s. */
const dockCrates: [along: number, across: number, crop: FruitCrate["crop"]][] =
    [
        [11, -1, PlotCrop.Orange],
        [11.9, -1, PlotCrop.Lime],
    ];

export const fruitCrates: FruitCrate[] = dockCrates.map(
    ([along, across, crop], index): FruitCrate => ({
        at: calculateDockPoint({ along, across, height: deckTop }),
        turn: dockTurn + 0.15 * (index - 0.5),
        crop,
    }),
);

/** A crate's scale, and the fruit heaped on it: a layer of nine on its lid
 *  and four over them, from the crate's centre, each drawn as large as the
 *  orchards' fruit. */
export const crateScale = 0.9;
const crateTop = 0.69;
const heapedFruitScale = 1.6;
const heap: Point[] = [
    ...[-1, 0, 1].flatMap((across) =>
        [-1, 0, 1].map((along): Point => [
            across * 0.3,
            crateTop,
            along * 0.34,
        ]),
    ),
    ...[-1, 1].flatMap((across) =>
        [-1, 1].map((along): Point => [
            across * 0.15,
            crateTop + 0.16,
            along * 0.17,
        ]),
    ),
];

function placeCrates(crates: FruitCrate[]): InstancePlacement[] {
    return crates.map(({ at, turn }) => ({
        position: at,
        yawRadians: turn,
        scale: crateScale,
    }));
}

/** The fruit heaped on the crates of one crop. */
function heapFruit(
    crates: FruitCrate[],
    crop: FruitCrate["crop"],
): InstancePlacement[] {
    return crates
        .filter((crate) => crate.crop === crop)
        .flatMap(({ at, turn }) =>
            heap.map(([x, y, z], count) => ({
                position: [
                    at[0] + x * Math.cos(turn) + z * Math.sin(turn),
                    at[1] + y - 0.06,
                    at[2] - x * Math.sin(turn) + z * Math.cos(turn),
                ],
                yawRadians: count * 1.3,
                scale: heapedFruitScale,
            })),
        );
}

interface FruitCratesProps {
    crates: FruitCrate[];
}

/** Crates of fruit in three draws: the crates, and each crop's fruit
 *  heaped on them. */
export function FruitCrates({ crates }: FruitCratesProps) {
    const placements = useMemo(() => placeCrates(crates), [crates]);
    const fruit = useMemo(
        () =>
            ([PlotCrop.Orange, PlotCrop.Lime] as const).map((crop) => ({
                crop,
                placements: heapFruit(crates, crop),
            })),
        [crates],
    );
    return (
        <>
            <InstancedModel model="crate" instances={placements} static />
            {fruit.map(({ crop, placements }) => (
                <InstancedModel
                    key={crop}
                    {...heapedFruit[crop]}
                    instances={placements}
                    static
                />
            ))}
        </>
    );
}
