import {
    CommandStatus,
    findGroundHit,
    readTrait,
    sendCommand,
    useCanvasTap,
    useCharacter,
    usePlayer,
    useWorld,
} from "@spawnite/engine";
import {
    measureLength,
    readField,
    sendWalk,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { type Tutorial, useActiveTutorial } from "@spawnite/engine/tutorials";
import { useThree } from "@react-three/fiber";
import type { ReactNode } from "react";
import { type Ray, Vector3 } from "three";
import type { Spot } from "../land/layout";
import { OrderTrait } from "@spawnite/engine/orders";
import { readHelpers } from "../juice/stations";
import { goldenRefusalLine } from "../juice/golden";
import { OrderRefusal, workers } from "../workers/workers";
import { type OrderedIslanderOptions } from "../workers/orderState";
import { Placing, useHud } from "../hud/hudStore";
import { readRefusalLine } from "../hud/usePurchase";
import { QueueFullLine } from "../hud/QueuedBadge";
import { PictureLine } from "../hud/PictureLine";
import { findQueued } from "../hud/QueueLine";
import { readBoatOrder } from "../hud/BoatOrderCard";
import { BoatState, BoatTrait, findBoat } from "../dock/boat";
import {
    findTapOrder,
    isSpoutWantedByBoat,
    findTapTarget,
    isRingShownTo,
    readOrderTarget,
    isSocketPlanted,
    listTargetIslanders,
    readMostTapIslanders,
    sheetKinds,
    TapKind,
    workTapKinds,
    type TapTarget,
} from "../controls/tap";
import { OrderKind, type TeachableChore } from "../workers/helpers";
import {
    type ChoreHoleView,
    findChoreHoleTap,
    findTutorialChore,
    tapTravelPixels,
    findWalkSpot,
    walkTutorial,
} from "../controls/tutorials";
import { findSeated } from "../hud/crew";

//  The player's one input: a tap on the island selects what it lands on,
//  and sends the player's own islander, or a worker while it works, where
//  that thing has work, as Boom Beach's tap sends a villager. A tap on the
//  ground walks the player's islander there, as Diablo's click does. A
//  tap on a thing that has every worker it takes sends nobody: the bubble
//  names the workers on their way, as Clash of Clans names the builder at a
//  building. The stand takes two workers, and the boat a loader a tap. A
//  tap with every islander at work queues the order, and a press on
//  its mark takes it back. A tap on a thing with no work now says
//  why, as a refusal does.

/** What the bubble says of a tap on a thing with no work now. */
const nothingToDoLine = "Nothing to do";

/** What the bubble says of an order the room refused. A worker on its way
 *  has no line here: the bubble names it from the world. */
const orderRefusalLines: Record<
    Exclude<OrderRefusal, OrderRefusal.OnTheWay | OrderRefusal.QueueFull>,
    ReactNode
> = {
    [OrderRefusal.NoFreeWorker]: (
        <PictureLine
            picture="island-worker"
            value="Busy"
            label="Every worker is busy"
        />
    ),
    [OrderRefusal.NothingToDo]: nothingToDoLine,
    //  A rule the player meets nowhere else, so it stays a sentence.
    [OrderRefusal.GoldenBottle]: goldenRefusalLine,
    [OrderRefusal.BasketFull]: (
        <PictureLine
            picture="picker-big-basket"
            value="Full"
            label="Your basket is full"
        />
    ),
    [OrderRefusal.HandsFull]: (
        <PictureLine
            picture="picker-big-basket"
            value="Drop fruit first"
            label="Drop your fruit off first"
        />
    ),
};

/** What the bubble says of a tap that found nobody free on an island
 *  with no worker yet: the player's own islander is at work, or the
 *  player is a visitor with none. */
function readNoWorkerLine(hasIslander: boolean) {
    return hasIslander ? (
        <PictureLine
            picture="island-worker"
            value="Busy"
            label="Your islander is busy"
        />
    ) : (
        <PictureLine
            picture="island-worker"
            value="0"
            label="This island has no workers yet"
        />
    );
}

/** What the bubble says of a tap on a thing that has no work now, so a
 *  tap that sends nobody still answers: the boat says what it lacks.
 *  None on a thing whose tap only opens its bubble, nor on an empty
 *  socket, whose bubble sells its tree. */
function readNoWorkLine(world: World, { kind, index }: TapTarget) {
    if (!workTapKinds.has(kind)) return null;
    if (kind === TapKind.Boat) {
        const boat = findBoat(world);
        return boat &&
            readField(boat, BoatTrait, "state") === BoatState.Moored ? (
            readBoatWantLine(world)
        ) : (
            <PictureLine
                picture="boat"
                value="At sea"
                label="The boat is at sea"
            />
        );
    }
    if (kind === TapKind.Socket && !isSocketPlanted(world, index)) return null;
    //  The boat loads its own bottles, so the press points at it.
    if (kind === TapKind.Press && isSpoutWantedByBoat(world, index))
        return (
            <PictureLine
                picture="boat"
                value="Boat"
                label="The boat wants these bottles: tap the boat to load them"
            />
        );
    return nothingToDoLine;
}

/** The moored boat's first juice it still lacks, as its picture and its
 *  load so far, "0 / 4", so a tap that finds no bottle to bring says what
 *  the boat waits for. */
function readBoatWantLine(world: World) {
    const row = readBoatOrder(world)?.rows.find(
        ({ loaded, asked }) => loaded < asked,
    );
    if (!row) return nothingToDoLine;
    const { picture, label, loaded, asked } = row;
    return (
        <PictureLine
            picture={picture}
            value={`${loaded} / ${asked}`}
            label={`${loaded} of ${asked} ${label} loaded. No bottle the boat wants waits at a press yet`}
        />
    );
}

/** Opens the sheet a tap on a thing of `kind` opens. */
function openSheet(kind: TapKind) {
    const hud = useHud.getState();
    if (kind === TapKind.Book) hud.openBook();
    else if (kind === TapKind.Tasks) hud.openTasks();
    else if (kind === TapKind.Fair) hud.openFair();
}

/** Metres round the walk step's spot within which a tap is the step's: the
 *  hole, 48 px across and padded by 8 px, frames up to about 4.8 m of
 *  ground toward the camera at its farthest zoom on a phone held upright,
 *  where 4.5 m projects about 30 px, read from the camera's lens and
 *  pitch. A tap farther off passed no hole, as while the hand points from
 *  the screen's edge, and acts as any tap. */
const walkTapReach = 5;

/** Whether `ray` meets the ground within `walkTapReach` of `spot`.
 *  ponytail: a distance on the ground, since the engine tells a game no
 *  tap's passage through a tutorial's hole; that, once the engine says it. */
function isNearWalkSpot(world: World, ray: Ray, [x, , z]: Spot) {
    const hit = findGroundHit(world, ray)?.point;
    return !!hit && measureLength(hit.x - x, hit.z - z) <= walkTapReach;
}

/** A tutorial step's own answer to a tap: the walk step's spot, which a
 *  tap in its hole walks to, or the chore step's thing, whose order a tap
 *  in its hole sends. */
export type StepTap =
    | { walkSpot: Spot }
    | { chore: TeachableChore; hole: number; target: TapTarget };

export interface StepTapOptions extends ChoreHoleView {
    tutorial: Tutorial | null;
    player: PlayerEntity | undefined;
    /** Whether the player has an islander to walk. */
    canWalk: boolean;
}

/** The active step's answer to a tap through `ray`, or null where the
 *  island's layout answers it, so a hover lights what the tap would do. */
export function findStepTap(
    world: World,
    ray: Ray,
    { tutorial, player, canWalk, camera, size }: StepTapOptions,
): StepTap | null {
    if (!player) return null;
    //  The walk step's tap walks to the spot its hand points at, wherever
    //  in the hole it lands, so a tap that meets the tree beside the spot
    //  still teaches the walk.
    const walkSpot =
        tutorial === walkTutorial && canWalk
            ? findWalkSpot(world, player)
            : null;
    if (walkSpot && isNearWalkSpot(world, ray, walkSpot)) return { walkSpot };
    //  A tap in a chore step's hole sends the step's order, whatever the
    //  island's layout would select there.
    const chore = findTutorialChore(tutorial);
    if (!chore) return null;
    const hole = findChoreHoleTap(world, player, { chore, ray, camera, size });
    return hole < 0
        ? null
        : { chore, hole, target: readOrderTarget(chore, hole) };
}

export function TapTargets() {
    const world = useWorld();
    const islander = useCharacter();
    const self = usePlayer();
    const activeTutorial = useActiveTutorial();
    const readView = useThree((state) => state.get);
    /** Sends `order`, the tap on `target`'s, and says in `target`'s bubble
     *  why the room refused it. */
    function sendTapOrder(order: OrderedIslanderOptions, target: TapTarget) {
        void sendCommand(world, workers.commands.sendOrder, order).then(
            (result) => {
                const { selection, setOrderLine } = useHud.getState();
                if (selection !== target) return;
                if (
                    result.status === CommandStatus.Refused &&
                    result.reason !== OrderRefusal.OnTheWay
                )
                    setOrderLine(
                        result.reason === OrderRefusal.QueueFull ? (
                            <QueueFullLine kind={order.kind} />
                        ) : result.reason === OrderRefusal.NoFreeWorker &&
                          !readHelpers(world)?.workers ? (
                            readNoWorkerLine(!!islander)
                        ) : (
                            readRefusalLine(orderRefusalLines, result.reason)
                        ),
                    );
            },
        );
    }
    useCanvasTap({
        maxTravelPixels: tapTravelPixels,
        findTarget: (ray) =>
            findTapTarget(world, ray, {
                isRingShown: isRingShownTo(world, findSeated(world, self)),
            }),
        onTap: ({ target, ray }) => {
            //  While a palm is placed, a tap sets it down: the build tool's.
            if (useHud.getState().placing !== Placing.None) return;
            const { select, selectWork, setOrderLine, answerTap } =
                useHud.getState();
            //  A tap where the player's own order waits takes it back, as
            //  the order's mark does, and sends nothing more.
            const takeBack = (at: TapTarget) => {
                const queued = findQueued(world, self, at);
                if (!queued) return false;
                select(null);
                void sendCommand(world, workers.commands.cancelOrder, {
                    id: queued.id,
                });
                return true;
            };
            const { camera, size } = readView();
            const stepTap = findStepTap(world, ray, {
                tutorial: activeTutorial,
                player: findSeated(world, self),
                canWalk: !!islander,
                camera,
                size,
            });
            if (stepTap && "walkSpot" in stepTap) {
                select(null);
                if (islander)
                    sendWalk(world, islander, new Vector3(...stepTap.walkSpot));
                return;
            }
            if (stepTap) {
                answerTap(stepTap.target);
                if (takeBack(stepTap.target)) return;
                selectWork(stepTap.target);
                sendTapOrder(
                    { kind: stepTap.chore, index: stepTap.hole },
                    stepTap.target,
                );
                return;
            }
            if (target) answerTap(target);
            if (target && sheetKinds.has(target.kind)) {
                select(null);
                openSheet(target.kind);
                return;
            }
            if (!target) {
                select(null);
                const to = islander && findGroundHit(world, ray)?.point;
                if (islander && to) sendWalk(world, islander, to);
                return;
            }
            if (takeBack(target)) return;
            selectWork(target);
            const order = findTapOrder(world, target, islander);
            //  A drop-off is the player's own, whoever else works there.
            if (order?.kind === OrderKind.Deposit) {
                sendTapOrder(order, target);
                return;
            }
            //  Read before the order is sent, which may have no work left
            //  while the worker on it still walks, such as a pavilion's
            //  emptied spout.
            const working = listTargetIslanders(world, target);
            if (working.length >= readMostTapIslanders(target.kind)) {
                useHud.getState().setLitWorkers(
                    working.map((worker) => {
                        const order = readTrait(worker, OrderTrait);
                        return {
                            worker: worker.id(),
                            kind: order?.kind ?? "",
                            station: order?.station ?? null,
                        };
                    }),
                );
                return;
            }
            if (!order) {
                //  An islander already on it answers in the bubble's
                //  worker line.
                if (working.length === 0)
                    setOrderLine(readNoWorkLine(world, target));
                return;
            }
            sendTapOrder(order, target);
        },
    });
    return null;
}
