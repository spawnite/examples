import {
    carrying,
    StackOrder,
    type CargoTransferContext,
} from "@spawnite/engine/carrying";
import { BoatTrait, checkAtBoat, loadBoat } from "../dock/boat";
import { fillBottleBook } from "./bottleBook";
import { countDockTransfer } from "../dock/dockBoard";
import {
    checkAtCounter,
    countLevelGoal,
    sellAtCounter,
    sellAtFruitStand,
} from "./chain";
import { CounterTrait, EastHopperTrait, PressTrait } from "./stations";
import { basketCapacity } from "./cargo";
import { blends, fruits } from "./recipes";
import { checkAtHopper } from "./hoppers";
import { checkAtFruitStand } from "./treasury";
import { checkAtTree } from "./picking";
import { IslandWorkerTrait, trainedCapacity } from "../workers/helpers";
import { LevelGoal } from "../land/levels";
import { checkAtPavilion, deliverAtPavilion } from "./pavilion";
import { checkAtStand, serveAtStand } from "./stand";
import { markChoreTransfer } from "../workers/workers";
import { noteCarriedSources } from "../workers/playerIslanders";
import {
    checkTrailFind,
    commitTrailTransfer,
    trailKinds,
} from "../trail/trail";

/** The carry: every character a basket of twelve, each hopper's own
 *  fruit, the fruit stand's and the counter's sales, the boat's load and the pavilion's
 *  deliveries, the tasting stand's customers, the bottle book the sales
 *  fill, the dock's chosen task, the chores a player's islanders do, and
 *  the mangrove trail's finds. */
export const carry = carrying({
    kinds: [
        ...Object.values(fruits).flatMap((row) => [row.fruit, row.juice]),
        ...Object.values(blends).map((row) => row.juice),
        ...trailKinds,
    ],
    capacity: basketCapacity,
    checkCargoTransfer: (context) =>
        checkTrailFind(context) ??
        checkAtTree(context) ??
        checkAtHopper(context) ??
        checkAtCounter(context) ??
        checkAtFruitStand(context) ??
        checkAtBoat(context) ??
        checkAtPavilion(context) ??
        checkAtStand(context),
    onCargoTransfer: (context) => {
        const refused =
            sellAtCounter(context) ??
            sellAtFruitStand(context) ??
            loadBoat(context) ??
            deliverAtPavilion(context) ??
            serveAtStand(context);
        if (!refused) {
            fillBottleBook(context);
            countDockTransfer(context);
            markChoreTransfer(context);
            noteCarriedSources(context);
            commitTrailTransfer(context);
            countLevelTransfer(context);
        }
        return refused;
    },
    //  The containers first, so the first stands in the hands and the
    //  second on the back, where `carryPlacements` hangs them, and a
    //  trail find rides behind them both. Every good of a big basket's or a
    //  pack frame's load draws, in the one basket or crate the hands hold.
    stack: {
        columns: 1,
        maxDrawn: trainedCapacity,
        order: StackOrder.ContainersFirst,
    },
});

const blendJuices = new Set(Object.values(blends).map((row) => row.juice.name));

/** A transfer's goods toward the next level's goal: a worker's load into
 *  a hopper, the counter or the boat is one trip, and each blend bottle
 *  sold at the counter or loaded onto the boat counts. The stand and the
 *  counter count their own sales as they make them, and the boat its
 *  full loads as it casts off. */
function countLevelTransfer({
    writer,
    world,
    to,
    carrier,
    items,
}: CargoTransferContext) {
    if (!to) return;
    const isSale = to.has(CounterTrait) || to.has(BoatTrait);
    const isWork = isSale || to.has(PressTrait) || to.has(EastHopperTrait);
    if (isWork && carrier?.has(IslandWorkerTrait))
        countLevelGoal(writer, world, {
            kind: LevelGoal.WorkerTrips,
            count: 1,
        });
    if (!isSale) return;
    let blendBottles = 0;
    for (const { cargo } of items) if (blendJuices.has(cargo)) blendBottles++;
    countLevelGoal(writer, world, {
        kind: LevelGoal.BlendsSold,
        count: blendBottles,
    });
}
