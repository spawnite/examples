import {
    CommandStatus,
    createQuery,
    findCharacter,
    readEach,
    readTrait,
    sendCommand,
    usePlayer,
    useWorld,
    useWorldRead,
    type Entity,
    type PlayerEntity,
    type TraitRecord,
    type World,
} from "@spawnite/engine";
import { countCargo } from "@spawnite/engine/carrying";
import {
    isTutorialCompleted,
    tutorials,
    TutorialsTrait,
    useActiveTutorial,
    type Tutorial,
    type TutorialPageEnd,
} from "@spawnite/engine/tutorials";
import { m } from "motion/react";
import { useEffect } from "react";
import { create } from "zustand";
import { BoatState, BoatTrait, findBoat, hasOpeningSailed } from "../dock/boat";
import { isDepositAvailable, readQueuedOrders } from "../workers/workers";
import { findDeliverySpout } from "../workers/workplaces";
import {
    depositStandIndex,
    isOrderOpenTo,
    isOrderWorkAvailable,
    isPressTakingFruit,
    readWorkerOrder,
} from "../workers/orderState";
import { OrderTrait } from "@spawnite/engine/orders";
import { OrderKind } from "../workers/helpers";
import {
    readGoalProgress,
    findNearestEmptySocket,
    findNearestPlantedTree,
    findNearestRipeTree,
} from "../juice/chain";
import {
    countPlantedTrees,
    findPressPart,
    isTreasuryOpenTo,
    PressTrait,
    readJuicery,
} from "../juice/stations";
import {
    calculateTreePrice,
    isPressOpen,
    readIslandLevel,
} from "../juice/upgrades";
import { isFruitStandOpen } from "../juice/treasury";
import { LevelGoal } from "../land/levels";
import {
    fruitStandSpot,
    handleSpot,
    plateau,
    PlotCrop,
    plotsMiddle,
    sockets,
    spoutSpot,
    westHopperSpot,
} from "../land/layout";
import {
    boatMarker,
    Marker,
    placeTreeMarker,
    stationHeight,
    type ArrivalMarker,
} from "./ArrivalPointers";
import { useWorkTap } from "../views/TapTargets";
import { canSuggestLoad, readPressTap } from "./pressTap";
import { TapKind } from "../controls/tap";
import {
    isDropOffDue,
    isTeaching,
    levelTutorials,
    SpendStep,
    spendTutorials,
} from "../controls/tutorials";
import {
    chooseBestMove,
    isMoveReady,
    readEconomy,
    type BestMove,
    type Move,
} from "./bestMove";
import { findSeated } from "./crew";
import { IslandPicture } from "./IslandPicture";
import { findUpgradeCard, ShopItemKind, ShopTab } from "./shopCatalog";

//  The opening guide: until the opening's two boats sail, the island
//  shows the player who may spend its treasury the next thing to tap, a
//  marker over it and one line in the HUD, as Hay Day's opening points at
//  the next field and Township's at the next building. Each is
//  read from the chain as it stands, so a step goes the moment it is done.
//  Once the second boat sails, the dock's board takes over. A spend step,
//  the line under the next move's button the first time the treasury can
//  pay for a tree, a press upgrade, a site or a hire, outlasts the
//  opening, since players can earn any of them later.

export enum GuideAction {
    Plant = "plant",
    Grow = "grow",
    Pick = "pick",
    Deposit = "deposit",
    Handle = "handle",
    Take = "take",
    Load = "load",
    PlantMore = "plant-more",
    Upgrade = "upgrade",
    BuySite = "buy-site",
    Hire = "hire",
    UpgradeIsland = "upgrade-island",
}

export type SpendGuideAction =
    | GuideAction.PlantMore
    | GuideAction.Upgrade
    | GuideAction.BuySite
    | GuideAction.Hire
    | GuideAction.UpgradeIsland;

export type WorkGuideAction = Exclude<GuideAction, SpendGuideAction>;

export enum GuideStepKind {
    Work = "work",
    Spend = "spend",
}

/** A step of work, or of a tree growing: its marker over the place and
 *  its line, short enough for a phone. */
export interface WorkGuideStep {
    kind: GuideStepKind.Work;
    action: WorkGuideAction;
    marker: ArrivalMarker;
    line: string;
    /** The spend step this work stands before, as work that waits comes
     *  first, or null. With one, the work stands before a move the treasury
     *  can pay for. */
    spend: SpendGuideStep | null;
    /** Whether the work stands before a move the treasury can pay for on
     *  its own, as a full basket picks nothing until it is dropped off. */
    isUrgent: boolean;
}

/** A spend step: the line under the next move's button, over whose thing
 *  the move's own marker stands. */
export interface SpendGuideStep {
    kind: GuideStepKind.Spend;
    action: SpendGuideAction;
    picture: string;
    line: string;
    /** The record that the player saw it. */
    tutorial: Tutorial<TutorialPageEnd>;
    /** The purchase it names, its price and where, so a purchase that
     *  leaves the next one of its kind in reach still ends it. */
    offer: string;
}

/** The spend step the page shows: completed in the player's record as it
 *  first shows, so a rejoin never shows it again, and held on screen until
 *  its offer goes. */
export interface HeldSpend {
    world: World;
    tutorial: string;
    offer: string;
    run: number;
}

/** A spend step's record the page sent and the room has not yet taken:
 *  seen already, so no other offer of its kind shows meanwhile. */
export interface PendingSpend extends Omit<HeldSpend, "offer"> {
    player: Entity;
}

/** The page's one held spend step and its records still on their way,
 *  which every reader of the guide's step reads, so the line, the marker
 *  and the HUD agree. */
export const useSpendHold = create<{
    held: HeldSpend | null;
    pending: PendingSpend[];
}>(() => ({ held: null, pending: [] }));

/** What `findGuideStep` reads beside the island. */
export interface GuideStepOptions {
    /** The spend step the page holds on screen, or null. */
    held?: HeldSpend | null;
    /** The spend steps whose records are on their way. */
    pending?: readonly PendingSpend[];
}

export type GuideStep = WorkGuideStep | SpendGuideStep;

type WorkStepOptions = Omit<WorkGuideStep, "kind" | "spend" | "isUrgent"> &
    Partial<Pick<WorkGuideStep, "spend" | "isUrgent">>;

function createWorkStep(options: WorkStepOptions): WorkGuideStep {
    return {
        kind: GuideStepKind.Work,
        spend: null,
        isUrgent: false,
        ...options,
    };
}

/** The picture a step's line shows. */
export function readStepPicture(step: GuideStep) {
    return step.kind === GuideStepKind.Work
        ? step.marker.picture
        : step.picture;
}

const pressQuery = createQuery(PressTrait);

/** A marker over a station: what it shows and the thing it marks. */
type StationOptions = Pick<
    ArrivalMarker,
    "spot" | "picture" | "label" | "target"
>;

function placeStation(options: StationOptions): ArrivalMarker {
    return { ...options, height: stationHeight, isBoat: false };
}

/** The first open press that `isWanted` takes, by its index, or null. */
function findPress(
    world: World,
    isWanted: (press: TraitRecord<typeof PressTrait>) => boolean,
) {
    const juicery = readJuicery(world);
    let found: number | null = null;
    readEach(world, pressQuery, ([press]) => {
        if (
            found === null &&
            isPressOpen(juicery, press.press) &&
            isWanted(press)
        )
            found = press.press;
    });
    return found;
}

/** Whether a worker already works an order of `kind` at `index`, which
 *  is the step being done. */
function isOrdered(world: World, kind: OrderKind, index: number) {
    let isWorking = false;
    readEach(world, orderQuery, (_traits, worker) => {
        const order = readWorkerOrder(worker);
        isWorking ||= order?.kind === kind && order.index === index;
    });
    return isWorking;
}

const orderQuery = createQuery(OrderTrait);

/** The moored boat's load so far, "1 of 4", while a spout holds a bottle
 *  it lacks, or null. */
function readLoadWords(world: World) {
    const boat = findBoat(world);
    const order = boat && readTrait(boat, BoatTrait);
    if (
        order?.state !== BoatState.Moored ||
        findDeliverySpout(world, OrderKind.Load) < 0
    )
        return null;
    const sum = (counts: readonly number[]) =>
        counts.reduce((total, count) => total + count, 0);
    return `${sum(order.loaded)} of ${sum(order.asks)}`;
}

interface LoadStepOptions {
    player: PlayerEntity;
    spend: SpendGuideStep | null;
}

/** The step that loads the moored boat while a spout holds a bottle it
 *  lacks and no worker loads it, or null. */
function findLoadStep(world: World, { player, spend }: LoadStepOptions) {
    const load = readLoadWords(world);
    if (
        !load ||
        !canSuggestLoad(world, player) ||
        isOrdered(
            world,
            OrderKind.Load,
            findDeliverySpout(world, OrderKind.Load),
        )
    )
        return null;
    return createWorkStep({
        action: GuideAction.Load,
        spend,
        marker: boatMarker,
        line: `Load the boat: ${load}`,
    });
}

/** The step that sends the fruit in `self`'s islander to the fruit
 *  stand while it buys, else to the first press whose hoppers take
 *  some, else to the first press, whose tap stores it in the island
 *  crate, or
 *  null while the basket holds none, nothing takes it, or the islander
 *  already walks it there. `isDue` puts it before a pick: a full basket,
 *  or the player's first fruit, which the guide walks to its first sale. */
function findDepositStep(
    world: World,
    self: PlayerEntity,
    spend: SpendGuideStep | null,
) {
    const own = findCharacter(world, self);
    const held = own ? countCargo(own) : 0;
    if (!own || held === 0) return null;
    const isStand = isFruitStandOpen(world);
    const press = isStand
        ? depositStandIndex
        : (findPress(
              world,
              ({ press: index }) =>
                  isDepositAvailable(world, own, index) &&
                  isPressTakingFruit(world, own, index),
          ) ??
          findPress(world, ({ press: index }) =>
              isDepositAvailable(world, own, index),
          ));
    //  A drop-off is the player's own, so only the player's own walk to
    //  drop it, or one queued, hides the step; a crewmate's never does.
    if (
        press === null ||
        !isDepositAvailable(world, own, press) ||
        readWorkerOrder(own)?.kind === OrderKind.Deposit ||
        readQueuedOrders(self).some(({ kind }) => kind === OrderKind.Deposit)
    )
        return null;
    const isFull = !isOrderOpenTo(own, OrderKind.Pick);
    // A second harvest can ripen before the player sees the press.
    // Keep the sale or drop-off in place until the dock opens.
    const isDue =
        isDropOffDue(world, self) || readIslandLevel(readJuicery(world)) <= 2;
    const deed = isStand
        ? `Sell ${held} at the stand`
        : isPressTakingFruit(world, own, press)
          ? `Drop ${held} at the press`
          : `Tap the press to store ${held}`;
    return {
        isDue,
        step: createWorkStep({
            action: GuideAction.Deposit,
            spend,
            isUrgent: isDue,
            marker: placeStation({
                spot: isStand ? fruitStandSpot : westHopperSpot(press),
                picture: "picker-big-basket",
                label: isStand ? "Sell" : "Drop off",
                target: isStand
                    ? { kind: TapKind.FruitStand, index: 0 }
                    : { kind: TapKind.Press, index: press },
            }),
            line: isFull ? `Full: ${deed.toLowerCase()}` : deed,
        }),
    };
}

/** The guide's step for `player` now, or null for none: for a player who
 *  may not spend the treasury, and once the opening's boats have sailed,
 *  but for a spend step. Each step names the tap that does it, and goes
 *  once a worker works it. */
export function findGuideStep(
    world: World,
    player: Entity,
    options: GuideStepOptions = {},
): GuideStep | null {
    const self = findSeated(world, player);
    if (!self || !isTreasuryOpenTo(world, self)) return null;
    const spend = findSpendStep(world, self, options);
    const deposit = findDepositStep(world, self, spend);
    const dueDeposit = deposit?.isDue ? deposit.step : null;
    //  Past the opening, a full basket stays a step, and a boat to load
    //  while the level's goal counts loaded boats, since the next move
    //  then names that goal.
    if (hasOpeningSailed(world))
        return (
            dueDeposit ??
            spend ??
            (readGoalProgress(readJuicery(world))?.kind ===
            LevelGoal.BoatsLoaded
                ? findLoadStep(world, { player: self, spend: null })
                : null)
        );
    if (countPlantedTrees(world) === 0) {
        const socket = findNearestEmptySocket(world, {
            from: plotsMiddle,
            fruit: PlotCrop.Lime,
        });
        if (socket === null) return null;
        const [x, z] = sockets[socket].spot;
        return createWorkStep({
            action: GuideAction.Plant,
            marker: placeStation({
                spot: [x, plateau, z],
                picture: "lime-tree",
                label: "Plant",
                target: { kind: TapKind.Socket, index: socket },
            }),
            line: `Plant a lime tree: ${calculateTreePrice(0)}`,
        });
    }
    if (dueDeposit) return dueDeposit;
    const load = findLoadStep(world, { player: self, spend });
    if (load) return load;
    const spout = findPress(world, ({ press }) => {
        const crate = findPressPart(world, { part: "spout", press });
        return (
            !!crate &&
            countCargo(crate) > 0 &&
            readPressTap(world, { press, player: self }) === OrderKind.Carry
        );
    });
    if (spout !== null)
        return createWorkStep({
            action: GuideAction.Take,
            spend,
            marker: placeStation({
                spot: spoutSpot(spout),
                picture: "juice-bottle",
                label: "Sell",
                target: { kind: TapKind.Press, index: spout },
            }),
            line: "Sell the bottles",
        });
    const running = findPress(
        world,
        (press) =>
            press.startedAtSeconds > 0 &&
            readPressTap(world, { press: press.press, player: self }) ===
                OrderKind.Hold,
    );
    if (running !== null)
        return createWorkStep({
            action: GuideAction.Handle,
            spend,
            marker: placeStation({
                spot: handleSpot(running),
                picture: "faster-press",
                label: "Hold",
                target: { kind: TapKind.Press, index: running },
            }),
            line: "Hold the handle: 2x faster",
        });
    const ripe = findNearestRipeTree(world, {
        from: plotsMiddle,
        isWanted: (socket) =>
            isOrderWorkAvailable(world, OrderKind.Pick, socket) &&
            !isOrdered(world, OrderKind.Pick, socket),
    });
    if (ripe !== null)
        return createWorkStep({
            action: GuideAction.Pick,
            spend,
            marker: placeTreeMarker(ripe, "Pick"),
            line: `Pick the ripe ${sockets[ripe].fruit}s`,
        });
    if (deposit) return deposit.step;
    if (spend) return spend;
    const growing = findNearestPlantedTree(world, plotsMiddle);
    if (growing === null) return null;
    return createWorkStep({
        action: GuideAction.Grow,
        marker: placeTreeMarker(growing, "Growing"),
        line: `The ${sockets[growing].fruit}s ripen soon`,
    });
}

/** The spend step a move takes, or null for one no step teaches, such as
 *  a training. A new press or a plot is bought at its For sale sign, so
 *  its step is the sign's, never a press upgrade's. */
function readSpendStep({ item, target }: Move) {
    if (item.kind === ShopItemKind.Tree) return SpendStep.Tree;
    if (item.kind === ShopItemKind.IslandLevel) return SpendStep.Level;
    if (typeof target !== "string" && target.kind === TapKind.Sale)
        return SpendStep.Site;
    if (
        item.kind === ShopItemKind.IslandUpgrade &&
        findUpgradeCard(item.upgrade)?.tab === ShopTab.Juicery
    )
        return SpendStep.Upgrade;
    if (item.kind === ShopItemKind.Helper || item.kind === ShopItemKind.Worker)
        return SpendStep.Hire;
    return null;
}

/** Where a spend step's line sends the player for `move`: a hire has no
 *  place on the island, and the button above opens the shop's Helpers. */
function readSpendLine({ item, target }: Move) {
    if (item.kind === ShopItemKind.Tree)
        return `Plant at the ${item.fruit} plot`;
    if (typeof target === "string") return `Hire ${item.name} in the shop`;
    if (item.kind === ShopItemKind.IslandLevel)
        return `Upgrade at the ${stationNames[target.kind] ?? "counter"}`;
    const place =
        target.kind === TapKind.Sale ? "the For sale sign" : "the press";
    return `Buy at ${place}`;
}

/** The stations "Upgrade island" is bought at, as the guide names them. */
const stationNames: Partial<Record<TapKind, string>> = {
    [TapKind.FruitStand]: "fruit stand",
    [TapKind.Counter]: "counter",
    [TapKind.Boat]: "boat",
};

const spendActions: Record<SpendStep, SpendGuideAction> = {
    [SpendStep.Tree]: GuideAction.PlantMore,
    [SpendStep.Upgrade]: GuideAction.Upgrade,
    [SpendStep.Site]: GuideAction.BuySite,
    [SpendStep.Hire]: GuideAction.Hire,
    [SpendStep.Level]: GuideAction.UpgradeIsland,
};

/** The spend step for `player`, or null for none: while the next move is
 *  a tree, a press upgrade, a site or a hire the treasury can pay for, and
 *  the player has neither seen its step, but for the one `held` keeps on
 *  screen, nor skipped the tutorials. Two in reach at once show the one
 *  the move names, so the line and the button agree. The button above
 *  shows the price, so the line names only where to tap. */
function findSpendStep(
    world: World,
    player: Entity,
    { held = null, pending = [] }: GuideStepOptions,
): SpendGuideStep | null {
    const progress = readTrait(player, TutorialsTrait);
    if (!progress || !isTeaching(player)) return null;
    const move = chooseBestMove(readEconomy(world));
    if (!move || !isMoveReady(move)) return null;
    const spend = readSpendStep(move);
    //  The first tree is the plant step's, never "another tree".
    if (
        spend === null ||
        (spend === SpendStep.Tree && countPlantedTrees(world) === 0)
    )
        return null;
    const tutorial =
        move.item.kind === ShopItemKind.IslandLevel && move.item.level
            ? (levelTutorials.get(move.item.level) ?? spendTutorials[spend])
            : spendTutorials[spend];
    const offer = `${move.item.name}:${move.price}:${JSON.stringify(move.target)}`;
    const isHeld =
        held?.world === world &&
        held.tutorial === tutorial.name &&
        held.offer === offer &&
        held.run === progress.run;
    const isPending = pending.some(
        (sent) =>
            sent.world === world &&
            sent.tutorial === tutorial.name &&
            sent.run === progress.run,
    );
    if (!isHeld && (isPending || isTutorialCompleted(player, tutorial)))
        return null;
    return {
        kind: GuideStepKind.Spend,
        action: spendActions[spend],
        picture: move.item.picture,
        line: readSpendLine(move),
        tutorial,
        offer,
    };
}

/** Whether the HUD shows `step` with `move`: always while the move lacks
 *  coins, is the level's goal, or none stands, and before a move the treasury can pay for only
 *  a spend step and the work that waits before one, so the next move's
 *  marker keeps its place otherwise. */
export function isGuideStepShown(
    move: Pick<BestMove, "missing" | "goal"> | null,
    step: GuideStep,
) {
    return (
        !move ||
        !isMoveReady(move) ||
        step.kind === GuideStepKind.Spend ||
        step.spend !== null ||
        step.isUrgent
    );
}

/** The guide's step for the page's own player, or null for none, read
 *  with the page's held spend step, and whether a tutorial hides it. A
 *  tutorial hides a spend step without ending it. */
export function useReadGuideStep() {
    const player = usePlayer();
    const isTeaching = useActiveTutorial() !== null;
    const held = useSpendHold((state) => state.held);
    const pending = useSpendHold((state) => state.pending);
    const step = useWorldRead((world) =>
        player ? findGuideStep(world, player, { held, pending }) : null,
    );
    return { step, isTeaching };
}

/** The guide's step for the page's own player, or null for none, and
 *  none while a tutorial shows, which teaches without the guide's words. */
export function useGuideStep() {
    const { step, isTeaching } = useReadGuideStep();
    return isTeaching ? null : step;
}

/** Whether the guide's own marker stands with `move`: a work step the HUD
 *  shows, which also hides the arrival markers. */
export function isGuideMarkerShown(
    move: Pick<BestMove, "missing" | "goal"> | null,
    step: GuideStep | null,
): step is WorkGuideStep {
    return step?.kind === GuideStepKind.Work && isGuideStepShown(move, step);
}

export interface GuideLineProps {
    picture: string;
    line: string;
    /** On a phone, where the top column is narrower than the line, the
     *  line centres on its own width. */
    isCentred: boolean;
}

/** One step's line in parchment, which grows from its top edge as it
 *  comes. */
export function GuideLine({ picture, line, isCentred }: GuideLineProps) {
    return (
        <m.output
            initial={{ scale: 0.4 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 520, damping: 22 }}
            style={{ transformOrigin: "top center" }}
            className={`island-parchment island-ink island-outlined flex items-center gap-1.5 whitespace-nowrap px-3 py-1 text-[1.05em] ${isCentred ? "relative left-1/2 -translate-x-1/2 self-start" : ""}`}
        >
            <IslandPicture
                picture={picture}
                label=""
                className="size-[1.8em] shrink-0"
            />
            {line}
        </m.output>
    );
}

/** How often the page sends again a spend step's record the room has not
 *  taken, in milliseconds: under the command's rate of four a second, as
 *  the tutorial overlay's own report retries. */
const recordRetryMilliseconds = 1000;

/** The records on their way now, so a retry never sends one twice. */
const recordsInFlight = new WeakSet<PendingSpend>();

function dropPending(sent: PendingSpend) {
    useSpendHold.setState(({ pending }) => ({
        pending: pending.filter((each) => each !== sent),
    }));
}

/** Sends `sent`'s record; one the room takes leaves the pending list, and
 *  one refused or unknown, as when the page lost the room, waits for the
 *  next retry. */
function sendSpendRecord(sent: PendingSpend) {
    recordsInFlight.add(sent);
    const { world, tutorial, run } = sent;
    void sendCommand(world, tutorials.commands.complete, {
        tutorial,
        run,
    }).then(({ status }) => {
        recordsInFlight.delete(sent);
        if (status === CommandStatus.Accepted) dropPending(sent);
    });
}

/** Sends each of `world`'s pending records again, once a second while the
 *  island's HUD stands, the lobby over it included, until the player's
 *  record holds it or a reset starts a new run. It stops as the HUD goes
 *  with its world, and a remount takes the list up again. */
export function useSpendRecordRetry(world: World) {
    useEffect(() => {
        const timer = setInterval(() => {
            for (const sent of useSpendHold.getState().pending) {
                if (sent.world !== world || recordsInFlight.has(sent)) continue;
                const progress = readTrait(sent.player, TutorialsTrait);
                if (
                    progress?.run !== sent.run ||
                    progress.completed.includes(sent.tutorial)
                )
                    dropPending(sent);
                else sendSpendRecord(sent);
            }
        }, recordRetryMilliseconds);
        return () => clearInterval(timer);
    }, [world]);
}

export interface SpendRecordOptions {
    /** The guide's step as read, with no tutorial's hiding. */
    step: GuideStep | null;
    isTeaching: boolean;
}

/** Completes a spend step in the player's record as it first shows, with
 *  the run the player is in, and holds it on screen until it goes: bought,
 *  out of the treasury's reach, or past a reset. Work that waits before
 *  it, or a tutorial, hides it without ending it. Completing it at once
 *  keeps it seen across a rejoin, the hold outlives a remount, and a
 *  record the room refuses is sent again by the island's HUD, as
 *  `useSpendRecordRetry` says. */
export function useSpendStepRecord({ step, isTeaching }: SpendRecordOptions) {
    const world = useWorld();
    const player = usePlayer();
    const run = useWorldRead(() => player?.get(TutorialsTrait)?.run ?? 0);
    const spend =
        step?.kind === GuideStepKind.Spend
            ? step
            : step?.kind === GuideStepKind.Work
              ? step.spend
              : null;
    const isShown = step?.kind === GuideStepKind.Spend && !isTeaching;
    const tutorial = spend?.tutorial.name ?? null;
    const offer = spend?.offer ?? null;
    //  Read here too, so a hold let go runs the effect again.
    const held = useSpendHold((state) => state.held);
    useEffect(() => {
        const isHeld =
            held?.world === world &&
            held.tutorial === tutorial &&
            held.offer === offer &&
            held.run === run;
        if (isHeld) return;
        if (held) useSpendHold.setState({ held: null });
        if (!player || tutorial === null || offer === null || !isShown) return;
        const sent = { world, player, tutorial, run };
        useSpendHold.setState(({ pending }) => ({
            held: { world, tutorial, offer, run },
            pending: [...pending, sent],
        }));
        sendSpendRecord(sent);
    }, [world, player, held, tutorial, offer, run, isShown]);
}

export const guideOrders = {
    [GuideAction.Plant]: null,
    [GuideAction.Pick]: OrderKind.Pick,
    [GuideAction.Deposit]: OrderKind.Deposit,
    [GuideAction.Handle]: OrderKind.Hold,
    [GuideAction.Take]: OrderKind.Carry,
    [GuideAction.Load]: OrderKind.Load,
};

/** The step's marker over its place, held inside the screen's edge. A
 *  growing tree's step stands none: its grow ring times it, and nothing
 *  there takes a tap. */
export function OpeningGuideMarker() {
    const tapWork = useWorkTap();
    const step = useGuideStep();
    if (step?.kind !== GuideStepKind.Work) return null;
    if (step.action === GuideAction.Grow) return null;
    const { spot, height, picture, label, target } = step.marker;
    const expected = guideOrders[step.action];
    return (
        <Marker
            position={[spot[0], spot[1] + height, spot[2]]}
            picture={picture}
            label={label}
            target={target}
            onPress={() => tapWork({ ...target }, { expected })}
        />
    );
}
