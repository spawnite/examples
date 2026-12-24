import { readTrait, Text, useWorldRead, type World } from "@spawnite/engine";
import { readCargo } from "@spawnite/engine/carrying";
import { TapKind, type TapTarget } from "../controls/tap";
import { readNextHarvestSeconds } from "../juice/harvest";
import { blends, fruits, isBlend } from "../juice/recipes";
import { countOpenPresses, readPressRecipe } from "../juice/hoppers";
import { isOrderWorkAvailable } from "../workers/orderState";
import { OrderKind } from "../workers/helpers";
import { findStand, isRushOn, RushTrait, StandTrait } from "../juice/stand";
import {
    findIslandCrate,
    findSocket,
    readJuicery,
    IslandCrateTrait,
    SocketTrait,
} from "../juice/stations";
import { calculateStandPrice, isFruitStandOpen } from "../juice/treasury";
import { PlotCrop, type Fruit } from "../land/layout";
import { useIslandSeconds } from "../views/islandSeconds";
import { readSecondsLeft } from "../views/treeGrowth";
import { calculateGrowthSeconds } from "../weather/weather";
import { boardIndex, isFindWaiting } from "../workers/trailStops";
import { Coin } from "./Coin";
import { IslandPicture } from "./IslandPicture";

interface IdleTapProps {
    target: TapTarget;
}

interface TapAnswer {
    picture: string;
    value: string;
    state?: string;
    coins?: number;
}

interface TapRead extends TapTarget {
    seconds: number;
}

function describeBlockedPick(world: World, fruit: Fruit) {
    const open = countOpenPresses(readJuicery(world));
    for (let index = 0; index < open; index++) {
        const recipe = readPressRecipe(world, index);
        if (
            !isBlend(recipe) ||
            blends[recipe].west.fruit === fruit ||
            blends[recipe].east.fruit === fruit
        )
            return "Ripe · Make room at the press";
    }
    return "Ripe · Switch to plain juice";
}

/** Use the grow ring's clock, including rain and the faster first harvests. */
function readHarvest(
    world: World,
    { index, seconds }: TapRead,
): TapAnswer | null {
    const tree = findSocket(world, index);
    const socket = tree && readTrait(tree, SocketTrait);
    if (!tree || !socket?.planted) return null;
    const { fruit, growStartedAtSeconds } = socket;
    const ready = readCargo(tree);
    const count = ready.length || fruits[fruit].perHarvest;
    const harvest: TapAnswer = {
        picture: fruit + "-tree",
        value: `${count} ${fruit}${count === 1 ? "" : "s"}`,
        state: "Ripe",
    };
    if (!ready.length) {
        const now = calculateGrowthSeconds(world, seconds);
        const left = readSecondsLeft({
            growStartedAtSeconds,
            growSeconds: readNextHarvestSeconds(world, socket),
            growthNowSeconds: now,
            pace: calculateGrowthSeconds(world, seconds + 1) - now,
        });
        harvest.state = left > 0 ? `Ripe in ${left}s` : "Growing";
    } else if (!isOrderWorkAvailable(world, OrderKind.Pick, index))
        harvest.state = describeBlockedPick(world, fruit);
    // A batch of juice can have a different recipe or dress. Only quote
    // the fruit's value while it goes straight to the stand.
    if (isFruitStandOpen(world))
        harvest.coins = ready.length
            ? ready.reduce(
                  (sum, item) => sum + (calculateStandPrice(world, item) ?? 0),
                  0,
              )
            : fruits[fruit].standPrice * count;
    return harvest;
}

function readAnswer(world: World, tap: TapRead): TapAnswer | null {
    switch (tap.kind) {
        case TapKind.Socket:
            return readHarvest(world, tap);
        case TapKind.FruitStand:
            return {
                picture: "lime-tree",
                value: `From ${fruits[PlotCrop.Lime].standPrice} coins per lime`,
            };
        case TapKind.Counter:
            return { picture: "juice-bottle", value: "Sells juice" };
        case TapKind.Crate: {
            const crate = findIslandCrate(world);
            const count = crate && readTrait(crate, IslandCrateTrait)?.count;
            return {
                picture: "shop-crate",
                value: count ? `${count} to collect` : "Crate empty",
            };
        }
        case TapKind.Trail:
            return {
                picture: "mangrove-trail",
                value: isFindWaiting(world, tap.index)
                    ? "Collect find"
                    : tap.index === boardIndex
                      ? "Trail board"
                      : "Next tide",
            };
        case TapKind.Stand: {
            const stand = findStand(world);
            if (!stand) return null;
            if (isRushOn(readTrait(stand, RushTrait)))
                return { picture: "juice-bottle", value: "Rush in progress" };
            const left = Math.ceil(
                (readTrait(stand, StandTrait)?.readyAtSeconds ?? 0) -
                    tap.seconds,
            );
            return left > 0
                ? { picture: "juice-bottle", value: `Bell in ${left}s` }
                : null;
        }
        // Purchases, tools, the bell, the pavilion and boat have their own rows.
        default:
            return null;
    }
}

/** A passive label. A second tap still reaches the thing it describes. */
export function IdleTap({ target }: IdleTapProps) {
    const seconds = useIslandSeconds();
    const answer = useWorldRead((world) =>
        readAnswer(world, { ...target, seconds }),
    );
    if (!answer) return null;
    return (
        <Text
            as="output"
            tabular
            className="island-hud island-parchment island-ink island-pop pointer-events-none flex items-center gap-1.5 self-center whitespace-nowrap px-2 py-1"
        >
            <IslandPicture
                picture={answer.picture}
                label=""
                className="size-[2.2em]"
            />
            <Text as="span" className="flex flex-col leading-tight">
                <Text as="span">{answer.value}</Text>
                {answer.state && (
                    <Text as="span" className="island-ink-go text-[0.9em]">
                        {answer.state}
                    </Text>
                )}
            </Text>
            {answer.coins !== undefined && (
                <Text
                    as="span"
                    aria-label={`${answer.coins} coins at the stand`}
                    className="flex items-center gap-0.5"
                >
                    <Coin className="size-[1.4em]" />
                    {answer.coins}
                </Text>
            )}
        </Text>
    );
}
