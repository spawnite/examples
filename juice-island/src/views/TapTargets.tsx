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
    characterInputs,
    isNavMeshBaking,
    measureLength,
    readInput,
    sendWalk,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { type Tutorial, useActiveTutorial } from "@spawnite/engine/tutorials";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, type ReactNode } from "react";
import { type Ray, Vector3 } from "three";
import type { Spot } from "../land/layout";
import { isWorkerIdle, OrderTrait, WorkerTrait } from "@spawnite/engine/orders";
import { readHelpers, readJuicery } from "../juice/stations";
import { readIslandLevel } from "../juice/upgrades";
import { goldenRefusalLine } from "../juice/golden";
import { OrderRefusal, workers } from "../workers/workers";
import {
    isOrderOpenTo,
    type OrderedIslanderOptions,
} from "../workers/orderState";
import { Placing, useHud } from "../hud/hudStore";
import { readRefusalLine } from "../hud/usePurchase";
import { QueueFullLine } from "../hud/QueuedBadge";
import { PictureLine } from "../hud/PictureLine";
import { findQueued } from "../hud/QueueLine";
import {
    findTapOrder,
    findTapTarget,
    isRingShownTo,
    readOrderTarget,
    isSocketPlanted,
    listTargetIslanders,
    readMostTapIslanders,
    sheetKinds,
    TapKind,
    type TapTarget,
} from "../controls/tap";
import { OrderKind, type TeachableChore } from "../workers/helpers";
import {
    type ChoreHoleView,
    findChoreHoleTap,
    findPlantHole,
    hitsTutorialHole,
    plantTutorial,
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
    // Another islander can finish the job while the order travels.
    // Keep the station's live answer instead of freezing a refusal.
    [OrderRefusal.NothingToDo]: null,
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
 *  player is a visitor who can send only hired workers. */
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
    | { target: TapTarget }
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
    if (tutorial === plantTutorial) {
        const plot = findPlantHole(world);
        if (plot && hitsTutorialHole(plot, { ray, camera, size }))
            return { target: { kind: TapKind.Socket, index: plot.index } };
    }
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

interface WorkTapOptions {
    /** A step has already checked which chore the hole points to. */
    step?: OrderedIslanderOptions;
    /** A tag must never start another job or cancel a queued one. */
    expected?: OrderKind | null;
}

// ponytail: The engine tries an order's walk once, even while an upgrade
// replaces the shore's navmesh. Retire this wait when the engine retries
// those walks and ground taps as the mesh returns.
interface WaitingTap {
    islander: Entity;
    level: number;
    selection: TapTarget | null;
    send: () => void;
}

// Goal, job marker and canvas share the same pending tap. Only the
// mounted island consumes it, before the room's walk timeout starts.
const waiting = new WeakMap<World, WaitingTap>();

function waitForShore(
    world: World,
    tap: Pick<WaitingTap, "islander" | "send">,
) {
    const { selection } = useHud.getState();
    waiting.set(world, {
        ...tap,
        level: readIslandLevel(readJuicery(world)),
        selection,
    });
}

export function useWorkTap() {
    const world = useWorld();
    const islander = useCharacter();
    const self = usePlayer();
    /** Sends `order`, the tap on `target`'s, and says in `target`'s bubble
     *  why the room refused it. */
    function sendTapOrder(order: OrderedIslanderOptions, target: TapTarget) {
        if (
            islander &&
            isNavMeshBaking(world) &&
            isWorkerIdle(islander) &&
            isOrderOpenTo(islander, order.kind)
        ) {
            waitForShore(world, {
                islander,
                send: () => sendTapOrder(order, target),
            });
            return;
        }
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
                            readNoWorkerLine(!!islander?.has(WorkerTrait))
                        ) : (
                            readRefusalLine(orderRefusalLines, result.reason)
                        ),
                    );
            },
        );
    }
    return (target: TapTarget, { step, expected }: WorkTapOptions = {}) => {
        const { answerTap, select, selectWork, placing } = useHud.getState();
        if (placing !== Placing.None) return;
        waiting.delete(world);
        const order = step ?? findTapOrder(world, target, islander);
        if (expected !== undefined && (order?.kind ?? null) !== expected)
            return;
        if (
            expected === null &&
            target.kind === TapKind.Socket &&
            isSocketPlanted(world, target.index)
        )
            return;
        answerTap(target);
        const queued = findQueued(world, self, target);
        if (queued) {
            if (expected !== undefined) {
                selectWork(target);
                return;
            }
            select(null);
            void sendCommand(world, workers.commands.cancelOrder, {
                id: queued.id,
            });
            return;
        }
        selectWork(target);
        if (step) {
            sendTapOrder(step, target);
            return;
        }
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
        if (order) sendTapOrder(order, target);
    };
}

/** The walk goal and a tap beside the tree replace the same pending job. */
export function useWalkTap() {
    const world = useWorld();
    const islander = useCharacter();
    return (to: Vector3) => {
        waiting.delete(world);
        useHud.getState().select(null);
        if (!islander) return;
        if (isNavMeshBaking(world))
            waitForShore(world, {
                islander,
                send: () => sendWalk(world, islander, to),
            });
        else sendWalk(world, islander, to);
    };
}

export function TapTargets() {
    const world = useWorld();
    const islander = useCharacter();
    const self = usePlayer();
    const activeTutorial = useActiveTutorial();
    const readView = useThree((state) => state.get);
    const tapWork = useWorkTap();
    const walk = useWalkTap();
    useEffect(
        () => () => {
            waiting.delete(world);
        },
        [world, islander],
    );
    useFrame(() => {
        const tap = waiting.get(world);
        if (!tap) return;
        const { selection, placing } = useHud.getState();
        if (
            islander !== tap.islander ||
            selection !== tap.selection ||
            placing !== Placing.None ||
            readIslandLevel(readJuicery(world)) !== tap.level
        ) {
            waiting.delete(world);
            return;
        }
        const move = readInput(islander, characterInputs.move);
        if (move.x !== 0 || move.y !== 0) {
            waiting.delete(world);
            return;
        }
        if (isNavMeshBaking(world)) return;
        waiting.delete(world);
        tap.send();
    });
    useCanvasTap({
        maxTravelPixels: tapTravelPixels,
        findTarget: (ray) =>
            findTapTarget(world, ray, {
                isRingShown: isRingShownTo(world, findSeated(world, self)),
            }),
        onTap: ({ target, ray }) => {
            //  While a palm is placed, a tap sets it down: the build tool's.
            if (useHud.getState().placing !== Placing.None) return;
            waiting.delete(world);
            const { select, answerTap } = useHud.getState();
            const { camera, size } = readView();
            const stepTap = findStepTap(world, ray, {
                tutorial: activeTutorial,
                player: findSeated(world, self),
                canWalk: !!islander,
                camera,
                size,
            });
            if (stepTap && "walkSpot" in stepTap) {
                walk(new Vector3(...stepTap.walkSpot));
                return;
            }
            if (stepTap) {
                tapWork(
                    stepTap.target,
                    "chore" in stepTap
                        ? { step: { kind: stepTap.chore, index: stepTap.hole } }
                        : { expected: null },
                );
                return;
            }
            if (target && sheetKinds.has(target.kind)) {
                answerTap(target);
                select(null);
                openSheet(target.kind);
                return;
            }
            if (target) {
                tapWork(target);
                return;
            }
            const to = islander && findGroundHit(world, ray)?.point;
            if (to) walk(to);
            else select(null);
        },
    });
    return null;
}
