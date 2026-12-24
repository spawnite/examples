import { useState } from "react";
import {
    CommandStatus,
    sendCommand,
    usePlayer,
    useWorld,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import {
    chain,
    findNextHire,
    isHirePlace,
    HireRefusal,
    isPlotOpen,
    PlantRefusal,
    IslandUpgradeRefusal,
    TrainingRefusal,
    findNearestEmptySocket,
    readLevelProgress,
    LevelRefusal,
} from "../juice/chain";
import { countPlantedTrees } from "../juice/stations";
import { fruits, type IslandUpgrade } from "../juice/recipes";
import {
    calculateTreePrice,
    isFruitOpen,
    isUpgradeOwned,
    islandUpgrades,
    readBottleSeconds,
    readIslandLevel,
} from "../juice/upgrades";
import { readCoins } from "../juice/treasury";
import { findNextLevel, islandLevels } from "../land/levels";
import { workers } from "../workers/workers";
import { readHelpersView, readJuiceryView } from "../views/viewReads";
import {
    calculateHirePrice,
    countHired,
    freeWorkers,
    mostWorkers,
    readWorkerPrice,
    HelperJob,
    HelperTraining,
    pickerPlots,
    readTraining,
    findJobTraining,
    nameTraining,
    trainingPrices,
} from "../workers/helpers";
import { describeBalance } from "./purchaseBalance";
import type { PendingPurchase } from "./ConfirmPurchase";
import { isVisitorBuilding, palmPrice } from "../land/building";
import { useIsTreasuryOpen, useIsVisitor } from "./crew";
import { PlotCrop, plotsMiddle, sockets, type Fruit } from "../land/layout";
import {
    isLargePurchase,
    readCarrierTrainingEffect,
    readHireEffect,
    readPrepEffect,
    findUpgradeCard,
    describeGoal,
    ShopItemKind,
    type ShopItem,
} from "./shopCatalog";

/** The room can refuse a purchase after another player spends. */
export const notEnoughCoins = "Not enough coins";

/** What a refused plant says on the shop's last line. */
const plantRefusalLines: Record<PlantRefusal, string> = {
    [PlantRefusal.Taken]: "That spot has a tree now",
    [PlantRefusal.TooPoor]: notEnoughCoins,
    [PlantRefusal.PriceChanged]: "The price changed: look again",
    [PlantRefusal.Visitor]: "Members buy for the island",
    [PlantRefusal.Locked]: "Open its orchard first",
};

/** What a refused press upgrade says on the shop's last line. */
const upgradeRefusalLines: Record<IslandUpgradeRefusal, string> = {
    [IslandUpgradeRefusal.Owned]: "The island has it now",
    [IslandUpgradeRefusal.Locked]: "It needs an upgrade first",
    [IslandUpgradeRefusal.TooPoor]: notEnoughCoins,
    [IslandUpgradeRefusal.Visitor]: "Members buy for the island",
    [IslandUpgradeRefusal.BoardClosed]:
        "The recipe board opens after the second boat",
    [IslandUpgradeRefusal.Level]: "Upgrade the island first",
};

/** What a refused "Upgrade island" says on the shop's last line. */
const levelRefusalLines: Record<LevelRefusal, string> = {
    [LevelRefusal.Reached]: "The island is at that level now",
    [LevelRefusal.NotNext]: "The level changed: look again",
    [LevelRefusal.Goal]: "Finish the level's goal first",
    [LevelRefusal.TooPoor]: notEnoughCoins,
    [LevelRefusal.Visitor]: "Members buy for the island",
};

/** What a refused hire says on the shop's last line. */
const hireRefusalLines: Record<HireRefusal, string> = {
    //  A hire names its place, so a full one is a place a crewmate took.
    [HireRefusal.Full]: "Another islander took that place",
    [HireRefusal.PriceChanged]: "The price changed: look again",
    [HireRefusal.TooPoor]: notEnoughCoins,
    [HireRefusal.Visitor]: "Members buy for the island",
    [HireRefusal.Level]: "Upgrade the island first",
};

/** What a refused island worker says, past every worker's place. */
const workerRefusalLines: Record<HireRefusal, string> = {
    ...hireRefusalLines,
    [HireRefusal.Full]: "All workers hired",
};

/** What a refused training says on the shop's last line. */
const trainingRefusalLines: Record<TrainingRefusal, string> = {
    [TrainingRefusal.NotHired]: "Hire one first",
    [TrainingRefusal.WrongJob]: "That job takes another training",
    [TrainingRefusal.Trained]: "The job took its training",
    [TrainingRefusal.TooPoor]: notEnoughCoins,
    [TrainingRefusal.Visitor]: "Members buy for the island",
};

/** What a refused command says, by the refusals its row's lines name. */
export function readRefusalLine<Refusal extends string, Line = string>(
    lines: Record<Refusal, Line>,
    reason: string | undefined,
) {
    const refusal = (Object.keys(lines) as Refusal[]).find(
        (each) => each === reason,
    );
    return refusal ? lines[refusal] : "The island did not take it";
}

/** The name of the card that buys `upgrade`. */
export function readUpgradeName(upgrade: IslandUpgrade) {
    return findUpgradeCard(upgrade)?.item.name ?? upgrade;
}

/** What a card's button says: Place for a piece set down, Buy for the
 *  rest. */
export function readAction(item: ShopItem) {
    return item.kind === ShopItemKind.Palm ? "Place" : "Buy";
}

/** The socket a tree of `fruit` bought now goes to: the one a tap or a
 *  press opened the shop at, when it takes that fruit, or else the empty
 *  one of that fruit nearest the plots' middle. */
function readTreeSocket(world: World, socket: number | null, fruit: Fruit) {
    if (socket !== null && sockets[socket].fruit === fruit) return socket;
    return findNearestEmptySocket(world, { from: plotsMiddle, fruit });
}

/** What `usePurchase` buys for. */
export interface PurchaseOptions {
    /** The socket a tree goes to, when it takes the tree's fruit; else the
     *  empty socket of that fruit nearest the plots' middle. */
    socket: number | null;
    /** Called once the room takes a purchase. */
    onAccepted: () => void;
    /** Called for a palm, which the build tool sets down and pays. */
    onPlace: () => void;
}

/** The one price, refusal and send of every purchase, which the shop and
 *  a tap's bubble share: each card's price and what refuses it, the
 *  large-purchase question to ask first, and the command it sends. */
export function usePurchase({ socket, onAccepted, onPlace }: PurchaseOptions) {
    const world = useWorld();
    const player = usePlayer();
    const isTreasuryOpen = useIsTreasuryOpen(player);
    //  A visitor places a palm where the world lets visitors build, and
    //  moves none.
    const isVisitor = useIsVisitor(player);
    const isVisitorBuildingHere = useWorldRead(isVisitorBuilding);
    const coins = useWorldRead(readCoins) ?? 0;
    const treePrice = useWorldRead((read) =>
        calculateTreePrice(countPlantedTrees(read)),
    );
    //  Where each fruit's next tree goes, null where none is empty.
    const treeSockets = {
        [PlotCrop.Lime]: useWorldRead((read) =>
            readTreeSocket(read, socket, PlotCrop.Lime),
        ),
        [PlotCrop.Orange]: useWorldRead((read) =>
            readTreeSocket(read, socket, PlotCrop.Orange),
        ),
        [PlotCrop.Mango]: useWorldRead((read) =>
            readTreeSocket(read, socket, PlotCrop.Mango),
        ),
    };
    const juicery = useWorldRead(readJuiceryView);
    const level = readIslandLevel(juicery);
    const nextLevel = findNextLevel(level);
    const levelProgress = useWorldRead(readLevelProgress);
    const helpers = useWorldRead(readHelpersView);
    //  The plots a picker could work now, each a Picker card of its own.
    const pickerPlaces = useWorldRead((read) =>
        pickerPlots.flatMap((_, plot) =>
            isHirePlace(read, HelperJob.Picker, plot) ? [plot] : [],
        ),
    );
    //  Where each job's next hire works, null where none has work.
    const nextHires = {
        [HelperJob.Picker]: useWorldRead((read) =>
            findNextHire(read, HelperJob.Picker),
        ),
        [HelperJob.Presser]: useWorldRead((read) =>
            findNextHire(read, HelperJob.Presser),
        ),
        [HelperJob.Bottler]: useWorldRead((read) =>
            findNextHire(read, HelperJob.Bottler),
        ),
    };
    const [isPlanting, setPlanting] = useState(false);
    const [pending, setPending] = useState<PendingPurchase | null>(null);
    const [line, setLine] = useState<string | null>(null);
    const hired = helpers?.workers ?? freeWorkers;
    const workerPrice = hired < mostWorkers ? readWorkerPrice(hired) : null;

    // A crewmate hired while the question was open. Return to the card
    // before showing the next worker alongside the previous price.
    if (
        pending?.item.kind === ShopItemKind.Worker &&
        pending.price !== workerPrice
    ) {
        setPending(null);
        setLine("Your crew hired a worker");
    }

    function readPrice(item: ShopItem) {
        if (item.kind === ShopItemKind.Worker) return workerPrice;
        if (item.kind === ShopItemKind.Helper)
            return calculateHirePrice(item.job, countHired(helpers, item.job));
        if (item.kind === ShopItemKind.Tree) return treePrice;
        if (item.kind === ShopItemKind.Palm) return palmPrice;
        if (item.kind === ShopItemKind.IslandUpgrade)
            return islandUpgrades[item.upgrade].price;
        if (item.kind === ShopItemKind.Training)
            return trainingPrices[item.job];
        if (item.kind === ShopItemKind.IslandLevel)
            return item.level === undefined
                ? null
                : (islandLevels[item.level - 1]?.price ?? null);
        return null;
    }

    function isOwned(item: ShopItem) {
        if (item.kind === ShopItemKind.Worker) return workerPrice === null;
        if (item.kind === ShopItemKind.IslandLevel)
            return item.level === undefined || item.level <= level;
        if (item.kind === ShopItemKind.Training)
            return readTraining(helpers, item.job) === item.training;
        return (
            item.kind === ShopItemKind.IslandUpgrade &&
            !!juicery &&
            isUpgradeOwned(juicery, item.upgrade)
        );
    }

    /** What a training card shows it changes, before the treasury pays. */
    function readTrainingEffect(job: HelperJob, training: HelperTraining) {
        if (training !== HelperTraining.BatchPrep)
            return readCarrierTrainingEffect(training);
        return (
            readPrepEffect(
                countHired(helpers, job),
                readBottleSeconds(juicery),
            ) || "Each press a quarter faster"
        );
    }

    function readRefusal(item: ShopItem, price: number | null) {
        if (!isTreasuryOpen) return "Members buy";
        if (
            item.kind === ShopItemKind.IslandLevel &&
            nextLevel?.goal &&
            levelProgress &&
            levelProgress.done < levelProgress.goal
        )
            return describeGoal(nextLevel.goal, levelProgress.done);
        if (
            item.kind === ShopItemKind.Palm &&
            isVisitor &&
            !isVisitorBuildingHere
        )
            return "Members place";
        if (
            item.kind === ShopItemKind.IslandUpgrade &&
            islandUpgrades[item.upgrade].needsBoard &&
            !juicery?.recipeBoard
        )
            return "After the second boat";
        const needs =
            item.kind === ShopItemKind.IslandUpgrade &&
            islandUpgrades[item.upgrade].needs;
        if (needs && !(juicery && isUpgradeOwned(juicery, needs)))
            return `Needs ${readUpgradeName(needs)}`;
        if (
            item.kind === ShopItemKind.Helper &&
            (item.place ?? nextHires[item.job]) === null
        )
            return item.job === HelperJob.Picker &&
                countHired(helpers, item.job) <
                    pickerPlots.filter((plot) => isPlotOpen(juicery, plot))
                        .length
                ? "Plant a tree"
                : "All at work";
        if (item.kind === ShopItemKind.Training) {
            if (countHired(helpers, item.job) === 0) return "Hire one first";
            const took = findJobTraining(
                item.job,
                readTraining(helpers, item.job),
            );
            if (took && took.training !== item.training)
                return `Took ${nameTraining(took)}`;
        }
        if (item.kind === ShopItemKind.Tree) {
            const { unlock } = fruits[item.fruit];
            if (unlock && !isFruitOpen(juicery, item.fruit))
                return `Needs ${readUpgradeName(unlock)}`;
        }
        if (price !== null && coins < price)
            return describeBalance(coins, price);
        if (item.kind === ShopItemKind.Tree && treeSockets[item.fruit] === null)
            return "Orchard full";
        return null;
    }

    function complete({ item, price }: PendingPurchase) {
        setPending(null);
        if (item.kind === ShopItemKind.Palm) {
            onPlace();
            return;
        }
        if (item.kind === ShopItemKind.Worker) {
            void sendCommand(world, workers.commands.hireWorker, {
                price,
            }).then((result) => {
                //  Closed, so the player sees the new worker walk in.
                if (result.status === CommandStatus.Accepted) onAccepted();
                else if (result.status === CommandStatus.Refused)
                    setLine(readRefusalLine(workerRefusalLines, result.reason));
            });
            return;
        }
        if (item.kind === ShopItemKind.Helper) {
            const place = item.place ?? nextHires[item.job];
            if (place === null) return;
            void sendCommand(world, chain.commands.hireHelper, {
                job: item.job,
                place,
                price,
            }).then((result) => {
                //  Closed, so the player sees the new islander walk in.
                if (result.status === CommandStatus.Accepted) onAccepted();
                else if (result.status === CommandStatus.Refused)
                    setLine(readRefusalLine(hireRefusalLines, result.reason));
            });
            return;
        }
        if (item.kind === ShopItemKind.Training) {
            void sendCommand(world, chain.commands.buyHelperTraining, {
                job: item.job,
                training: item.training,
            }).then((result) => {
                //  Closed, so the player sees the hires take their gear.
                if (result.status === CommandStatus.Accepted) onAccepted();
                else if (result.status === CommandStatus.Refused)
                    setLine(
                        readRefusalLine(trainingRefusalLines, result.reason),
                    );
            });
            return;
        }
        if (item.kind === ShopItemKind.IslandLevel) {
            //  The level the card offered, never the island's next now.
            if (item.level === undefined) return;
            void sendCommand(world, chain.commands.upgradeIsland, {
                level: item.level,
            }).then((result) => {
                //  Closed, so the player sees the new level rise.
                if (result.status === CommandStatus.Accepted) onAccepted();
                else if (result.status === CommandStatus.Refused)
                    setLine(readRefusalLine(levelRefusalLines, result.reason));
            });
            return;
        }
        if (item.kind === ShopItemKind.IslandUpgrade) {
            void sendCommand(world, chain.commands.buyIslandUpgrade, {
                upgrade: item.upgrade,
            }).then((result) => {
                //  Closed, so the player sees the press change.
                if (result.status === CommandStatus.Accepted) onAccepted();
                else if (result.status === CommandStatus.Refused)
                    setLine(
                        readRefusalLine(upgradeRefusalLines, result.reason),
                    );
            });
            return;
        }
        if (item.kind !== ShopItemKind.Tree) return;
        const treeSocket = treeSockets[item.fruit];
        if (treeSocket === null) return;
        setPlanting(true);
        void sendCommand(world, chain.commands.plantTree, {
            socket: treeSocket,
            price,
        }).then((result) => {
            setPlanting(false);
            if (result.status === CommandStatus.Accepted) onAccepted();
            else if (result.status === CommandStatus.Refused)
                setLine(readRefusalLine(plantRefusalLines, result.reason));
        });
    }

    function buy(item: ShopItem, price: number) {
        setLine(null);
        const place =
            item.kind === ShopItemKind.Helper
                ? (item.place ?? nextHires[item.job] ?? undefined)
                : undefined;
        const purchase = {
            item:
                item.kind === ShopItemKind.Helper
                    ? //  Its place as the player saw it, so a crewmate's
                      //  planting before the confirm never moves it.
                      {
                          ...item,
                          place,
                          effect: readHireEffect(item.job, place),
                      }
                    : item.kind === ShopItemKind.Training
                      ? {
                            ...item,
                            effect: readTrainingEffect(item.job, item.training),
                        }
                      : item,
            price,
            action: readAction(item),
        };
        //  A training is for good, so it always asks once.
        if (
            item.kind === ShopItemKind.Training ||
            isLargePurchase(price, coins)
        )
            setPending(purchase);
        else complete(purchase);
    }

    return {
        coins,
        juicery,
        level,
        helpers,
        nextHires,
        pickerPlaces,
        isVisitor,
        readPrice,
        isOwned,
        readTrainingEffect,
        readRefusal,
        buy,
        isPlanting,
        pending,
        setPending,
        line,
        setLine,
        complete,
    };
}
