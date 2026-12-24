import {
    findCharacter,
    usePlayer,
    useWorldRead,
    type PlayerEntity,
    type World,
} from "@spawnite/engine";
import { useActiveTutorial } from "@spawnite/engine/tutorials";
import { readOrderTarget, TapKind, type TapTarget } from "../controls/tap";
import { walkTutorial } from "../controls/tutorials";
import { readBoatsSailed } from "../dock/boat";
import {
    findNearestEmptySocket,
    findNearestPlantedTree,
    readGoalProgress,
} from "../juice/chain";
import {
    bottleSeconds,
    fasterHandleSeconds,
    fruits,
    IslandUpgrade,
} from "../juice/recipes";
import {
    countPlantedTrees,
    isTreasuryOpenTo,
    readHelpers,
    readJuicery,
} from "../juice/stations";
import { readCoins } from "../juice/treasury";
import {
    calculateTreePrice,
    islandUpgrades,
    readIslandLevel,
} from "../juice/upgrades";
import { PlotCrop, plotsMiddle } from "../land/layout";
import { findNextLevel, LevelGoal } from "../land/levels";
import {
    isChoreTaught,
    IslandWorkerTrait,
    OrderKind,
    readWorkerPrice,
    teachableChores,
} from "../workers/helpers";
import { findOrderedIslander, readWorkerOrder } from "../workers/orderState";
import { readBoatOrder } from "./BoatOrderCard";
import { findSeated, readIslanderName } from "./crew";
import { readPressCountdown } from "./JobBadge";
import {
    GuideAction,
    guideOrders,
    useReadGuideStep,
    GuideStepKind,
    type GuideStep,
    type WorkGuideStep,
} from "./OpeningGuide";
import {
    calculateBottlesPerMinute,
    calculateFruitPerMinute,
} from "./purchaseRates";
import { ShopItemKind, shopItems, ShopTab } from "./shopCatalog";

/** The goal and its tap come from the same read. A look opens a bubble
 *  without sending another order while an islander is already working. */
export interface OpeningGoal {
    title: string;
    reason: string;
    picture: string;
    action:
        | { kind: "buy" | "look"; target: TapTarget }
        | { kind: "work"; step: WorkGuideStep }
        | { kind: "walk" }
        | { kind: "hire" };
    price?: number;
    progress?: { done: number; total: number; unit: string };
}

export const firstWorker = shopItems[ShopTab.Helpers].find(
    (item) => item.kind === ShopItemKind.Worker,
);

export function isOpening(world: World) {
    const level = readIslandLevel(readJuicery(world));
    return level < 3 || (level === 3 && readBoatsSailed(world) === 0);
}

const lime = fruits[PlotCrop.Lime];
const limesPerMinute = calculateFruitPerMinute(PlotCrop.Lime);
const heldPressRate = calculateBottlesPerMinute(bottleSeconds, true);
const fasterPressRate = calculateBottlesPerMinute(fasterHandleSeconds, true);
const press = { kind: TapKind.Press, index: 0 };
const boat = { kind: TapKind.Boat, index: 0 };

/** The player can buy other things first or return after a crewmate
 *  played. Read the work left on this island instead of keeping a step. */
function readGoal(
    world: World,
    player: PlayerEntity,
    step: GuideStep | null,
    walking: boolean,
): OpeningGoal | null {
    const juicery = readJuicery(world);
    const level = readIslandLevel(juicery);
    const next = findNextLevel(level);
    const goal = readGoalProgress(juicery);
    if (!next || !goal) return null;
    const coins = readCoins(world) ?? 0;
    const work = step?.kind === GuideStepKind.Work ? step : null;
    if (work?.action === GuideAction.Plant) {
        return {
            title: "Plant a lime tree",
            reason: `${lime.perHarvest} limes per harvest`,
            picture: "lime-tree",
            price: calculateTreePrice(0),
            action: { kind: "buy", target: work.marker.target },
        };
    }
    const stand = goal.kind === LevelGoal.FruitSold;
    const dock = goal.kind === LevelGoal.BoatsLoaded;
    const ready = goal.done >= goal.count;
    if (walking)
        return {
            title: "Walk to your tree",
            reason: "Tap the ground beside it",
            picture: "lime-tree",
            action: { kind: "walk" },
        };
    if (!dock && ready && coins >= next.price) {
        return {
            title: stand ? "Build the press" : "Open the dock",
            reason: stand
                ? `From ${lime.bottlePrice} coins per bottle`
                : "Boats and workers",
            picture: next.picture,
            price: next.price,
            action: {
                kind: "buy",
                target: {
                    kind: stand ? TapKind.FruitStand : TapKind.Counter,
                    index: 0,
                },
            },
        };
    }

    const order = dock ? readBoatOrder(world) : null;
    const row = order?.rows[0];
    if (order?.isFull && row)
        return {
            title: "Boat full!",
            reason: `+${order.bonus} coins on departure`,
            progress: { done: row.loaded, total: row.asked, unit: "loaded" },
            picture: "boat",
            action: { kind: "look", target: boat },
        };

    const helpers = readHelpers(world);
    const hire = dock && !helpers?.workers;
    const hirePrice = readWorkerPrice(0);
    if (hire && firstWorker && coins >= hirePrice) {
        return {
            title: "Hire a worker",
            reason:
                isChoreTaught(helpers, OrderKind.Pick) &&
                isChoreTaught(helpers, OrderKind.Carry)
                    ? "Picks and sells for you"
                    : "Does the jobs you teach",
            price: hirePrice,
            picture: firstWorker.picture,
            action: { kind: "hire" },
        };
    }
    const progress =
        order && row
            ? { done: row.loaded, total: row.asked, unit: "loaded" }
            : {
                  done: goal.done,
                  total: goal.count,
                  unit: stand ? "limes sold" : "bottles sold",
              };
    const reason = order
        ? `Fill the boat for ${order.bonus} extra coins`
        : stand
          ? "Sell limes to unlock the press"
          : `Dock and workers · ${next.price} coins`;
    const target = hire ? hirePrice : next.price;
    const saving = hire || (!dock && ready);
    const reward = saving
        ? {
              reason: hire
                  ? "Save for your first worker"
                  : stand
                    ? "Save for the press"
                    : "Save for the dock",
              progress: { done: coins, total: target, unit: "coins" },
          }
        : { reason, progress };

    const own = findCharacter(world, player);
    const current = own && readWorkerOrder(own);
    if (current) {
        const { kind, index } = current;
        const action = {
            kind: "look" as const,
            target: readOrderTarget(kind, index),
        };
        if (kind === OrderKind.Hold) {
            const seconds = readPressCountdown(world, index)?.seconds;
            return {
                ...reward,
                title: seconds
                    ? `Next bottle in ${seconds}s`
                    : "Pressing juice",
                picture: "juice-bottle",
                action,
            };
        }
        if (kind === OrderKind.Pick || kind === OrderKind.Deposit)
            return {
                ...reward,
                title:
                    kind === OrderKind.Pick
                        ? "Picking limes"
                        : stand
                          ? "Selling limes"
                          : "Taking limes to the press",
                picture: "picker-big-basket",
                action,
            };
        if (kind === OrderKind.Carry || kind === OrderKind.Load)
            return {
                ...reward,
                title:
                    kind === OrderKind.Load
                        ? "Loading the boat"
                        : "Selling bottles",
                picture: "juice-bottle",
                action,
            };
    }
    if (order && !saving && work?.action !== GuideAction.Deposit) {
        const loader = findOrderedIslander(world, {
            kind: OrderKind.Load,
            index: 0,
        });
        if (loader?.has(IslandWorkerTrait))
            return {
                ...reward,
                title: `${readIslanderName(world, loader, player)} is loading`,
                picture: "island-worker",
                action: { kind: "look", target: boat },
            };
    }
    const handlePrice = islandUpgrades[IslandUpgrade.FasterHandle].price;
    if (
        dock &&
        !hire &&
        !juicery?.fasterHandle &&
        coins >= handlePrice &&
        work?.action !== GuideAction.Load &&
        work?.action !== GuideAction.Deposit
    ) {
        return {
            title: "Faster handle",
            reason: `Hold for ${heldPressRate} → ${fasterPressRate} bottles/min`,
            picture: "faster-press",
            price: handlePrice,
            action: { kind: "buy", target: press },
        };
    }
    if (work && work.action !== GuideAction.Grow) {
        const titles = {
            [GuideAction.Pick]: "Pick the limes",
            [GuideAction.Deposit]: stand
                ? "Sell at the stand"
                : "Drop off at the press",
            [GuideAction.Handle]: "Tap handle for 2× speed",
            [GuideAction.Take]: "Sell the bottles",
            [GuideAction.Load]: "Load the boat",
        };
        return {
            ...reward,
            title: titles[work.action],
            reason:
                stand && !saving
                    ? `From ${lime.standPrice} coins per lime`
                    : reward.reason,
            picture: work.marker.picture,
            action: { kind: "work", step: work },
        };
    }
    if (
        dock &&
        order &&
        helpers?.workers &&
        countPlantedTrees(world) === 1 &&
        coins >= calculateTreePrice(1)
    ) {
        const socket = findNearestEmptySocket(world, {
            from: plotsMiddle,
            fruit: PlotCrop.Lime,
        });
        if (socket !== null)
            return {
                title: "Plant another tree",
                reason: `Normally ${limesPerMinute} → ${2 * limesPerMinute} limes/min`,
                price: calculateTreePrice(1),
                picture: "lime-tree",
                action: {
                    kind: "buy",
                    target: { kind: TapKind.Socket, index: socket },
                },
            };
    }
    if (order) {
        const worker = findOrderedIslander(world, {
            kind: OrderKind.Hold,
            index: 0,
        });
        // Carrying bottles and holding the handle share one station.
        if (
            worker?.has(IslandWorkerTrait) &&
            readWorkerOrder(worker)?.kind === OrderKind.Hold
        )
            return {
                ...reward,
                title: `${readIslanderName(world, worker, player)} is pressing`,
                picture: "island-worker",
                action: { kind: "look", target: press },
            };
        return {
            ...reward,
            title: "Make juice for the boat",
            picture: "boat",
            action: { kind: "look", target: boat },
        };
    }
    const tree = findNearestPlantedTree(world, plotsMiddle);
    return tree === null
        ? null
        : {
              ...reward,
              title: "Limes growing",
              picture: "lime-tree",
              action: {
                  kind: "look",
                  target: { kind: TapKind.Socket, index: tree },
              },
          };
}

/** Keep a hand on the same job as the card, even while the overlay
 *  hides ordinary markers. Outside the opening, all lessons can run. */
export function useOpeningHints() {
    const reading = useReadGuideStep();
    const goal = useOpeningGoal(reading.step);
    const action = goal?.action;
    const job = action?.kind === "work" ? action.step.action : null;
    const order = job && job !== GuideAction.Grow ? guideOrders[job] : null;
    const chore = goal
        ? (teachableChores.find((each) => each === order) ?? null)
        : undefined;
    const isPlantTarget =
        !goal ||
        (action?.kind === "buy" && action.target.kind === TapKind.Socket);
    return { ...reading, goal, chore, isPlantTarget };
}

export function useOpeningGoal(step: GuideStep | null) {
    const self = usePlayer();
    const walking = useActiveTutorial() === walkTutorial;
    return useWorldRead((world) => {
        if (!isOpening(world)) return null;
        const player = findSeated(world, self);
        return player && isTreasuryOpenTo(world, player)
            ? readGoal(world, player, step, walking)
            : null;
    });
}
