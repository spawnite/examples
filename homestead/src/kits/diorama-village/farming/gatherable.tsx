import { useFrame, useThree } from "@react-three/fiber";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { fall2, rockCrack, stumpPop, treePlant } from "@spawnite/assets/sounds";
import {
    createSeededRandom,
    cylinder,
    defineBehaviour,
    Entity,
    formatLabel,
    Interact,
    InteractPrompt,
    LeafCards,
    readLabel,
    readTrait,
    RunContext,
    shakeCamera,
    TransformTrait,
    useBehaviour,
    useCharacter,
    useEntity,
    useEvent,
    useLocale,
    useMachineState,
    useParticles,
    usePixelTexture,
    useTrait,
    useViewWriter,
    Views,
    type ColliderOptions,
    type PixelTexture,
    type PointLightObject,
    type Position,
} from "@spawnite/engine";
import { behaviours } from "@spawnite/engine/behaviours";
import {
    addItem,
    checkItemCount,
    countItem,
    countItemSpace,
    findItem,
    inventory,
    InventoryTrait,
    readItem,
    type ItemStack,
    removeItem,
} from "@spawnite/engine/inventory";
import { machines } from "@spawnite/engine/machines";
import {
    addOrSetTrait,
    anchorIfPresent,
    characterInputs,
    box,
    ControlledTrait,
    createQuery,
    defineEvent,
    defineMachine,
    definePlugin,
    defineSystem,
    defineTrait,
    emitEvent,
    findEntity,
    findGroundHeight,
    findGroundUnder,
    findPath,
    InteractedEvent,
    isWithinInteractReach,
    measureLength,
    NavMeshTrait,
    PathTrait,
    isEqualJson,
    Phase,
    random,
    randomInt,
    readEach,
    readEvents,
    readGameSeconds,
    readInput,
    readSecondsSince,
    removeTrait,
    setTrait,
    transact,
    turnTo,
    walkTo,
    walkToSettings,
    WhenAbsent,
    writeStateTags,
    type AuthoritativeStep,
    type Entity as EntityHandle,
    type EntityAuthority,
    type NavMeshHandle,
    type ReadonlyVector3,
    type World,
} from "@spawnite/engine/core";
import {
    useMemo,
    useRef,
    useState,
    type ReactNode,
    type RefObject,
} from "react";
import {
    findParticipantRefusal,
    VillageRefusal,
    type VillageRefusalResult,
} from "./actions";
import { gatherableMessages } from "./gatherableMessages";
import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    Quaternion,
    Vector3,
    type Camera,
    type Object3D,
    type Group,
    type Vector3Tuple,
} from "three";
import {
    FieldAct,
    isSwinging,
    playAct,
    SwingAct,
    swingFrameSeconds,
} from "../characters";
import { KitMesh, KitStillContext } from "../kitMesh";
import { createMeshBuilder } from "../meshes";
import {
    AmethystGlow,
    amethystClusterFields,
    amethystClusterProportions,
    shapeAmethystCluster,
} from "../objects/amethystCluster";
import {
    geodeGlow,
    measureGeodeCollider,
    shapeGeode,
    shapeGeodeChip,
} from "../objects/geode";
import { oreVeinFields, shapeOreVein } from "../objects/oreVein";
import {
    measureOreSeamCollider,
    measureOreSeamFace,
    oreSeamFields,
    oreSeamProportions,
    shapeOreSeam,
} from "../objects/oreSeam";
import {
    addStone,
    measureRockCollider,
    rockFields,
    shapeRock,
} from "../objects/rock";
import {
    isTreeBending,
    measureTree,
    shapeTree,
    shapeTreeTop,
    treeFields,
    TreeSpecies,
} from "../objects/tree";
import { useOneShots } from "../oneShots";
import { amethystCrystal, OreLook } from "../painters/cave";
import { signBoard, trimWood } from "../painters/furniture";
import {
    leafCard,
    oreStone,
    splitStone,
    sproutCard,
    tilledSoil,
} from "../painters/nature";
import {
    DebrisKind,
    measureStump,
    shapeBit,
    shapeStump,
    type DebrisYield,
} from "./debris";
import { drawBetween } from "../palette";
import { sleeps } from "../sleep";
import { requireElapsedSeconds, isWaitHeld, readSleptSeconds } from "./waits";

//  Land a player works again and again, as Stardew Valley's trees and
//  boulders, Dinkum's trees and rocks and Hay Day's trees are: a few
//  swings of a tool fell a tree or split a boulder, each swing leaving a
//  mark, the last giving its wood or stone, and the source comes back
//  after a wait, a stump through a sapling to a tree and rubble through a
//  small rock to a boulder. A planted tree comes back only from a seed:
//  its stump clears to an empty spot, and a press with a seed in the bag
//  plants it again, as Stardew Valley's and Animal Crossing's trees grow
//  from a seed or a sapling planted. The game names each kind's swings,
//  what it gives and its seconds; the kit draws it and runs the swings,
//  the planting and the growth on the engine's machine wait.

/** What a gatherable is: a tree an axe fells, or a boulder a pickaxe
 *  splits. */
export enum GatherableKind {
    Tree = "tree",
    Boulder = "boulder",
}

/** What every kind's rules hold: the swings that deplete it, and its
 *  seconds lying depleted, as a stump or rubble, then regrowing, as a
 *  sapling or a small rock. */
interface GatherableRulesBase {
    hits: number;
    depletedSeconds: number;
    regrowSeconds: number;
}

/** Rules whose last swing gives the swinger a yield of one item, and
 *  sometimes a drop. */
export interface YieldGatherableRules extends GatherableRulesBase {
    gives: DebrisYield;
    /** What its last swing sometimes drops into the swinger's bag too.
     *  @defaultValue none */
    drop?: GatherableDrop;
    rolled?: false;
}

/** Rules whose last swing gives what the game's `rollReward` rolls for
 *  it, such as a vein's load or a geode's find, in place of a yield. */
export interface RolledGatherableRules extends GatherableRulesBase {
    rolled: true;
    gives?: never;
    drop?: never;
}

/** A kind's rules, the game's: a yield, or a reward the game rolls. */
export type GatherableRules = YieldGatherableRules | RolledGatherableRules;

/** What a depleting swing sometimes gives besides its yield, as Stardew
 *  Valley's felled tree drops a seed: the item, and its chance from 0 to
 *  1, drawn from the world's random stream. */
export interface GatherableDrop {
    item: string;
    chance: number;
}

//  Stardew Valley rolls a geode's find as it cracks, and Core Keeper a
//  chest's loot as it opens; a find rolled again at each try would let a
//  player refuse it until the roll suits them. A rolled source's reward
//  is rolled once, at the first try of its last swing, and kept on the
//  source until a swinger's bag takes all of it at once.
/** What a rolled source's last swing gives: stacks of goods, which the
 *  bag tries in the order listed, each with its count and any data it
 *  carries, as the bag keeps them. */
export type GatherableReward = readonly ItemStack[];

/** What a game's `rollReward` reads: the world, the source swung at,
 *  who swings, and draws from the step's random stream. It writes
 *  nothing: the kit keeps and pays what it returns. */
export interface RollGatherableRewardContext {
    world: World;
    gatherable: EntityHandle;
    actor: EntityHandle;
    /** A draw from the step's random stream, from 0 up to 1. */
    random: () => number;
}

/** The reward a rolled source's last swing gives, the game's. */
export type RollGatherableReward = (
    context: RollGatherableRewardContext,
) => GatherableReward;

/** A copy of an item's `data` as a save writes it, which also reads a
 *  held stack's data that a trait read hands back wrapped, or null where
 *  it is no record, a save would change it, such as a NaN or a field left
 *  undefined, or none can write it, such as a BigInt or a cycle. */
function copyItemData(data: unknown): ItemStack["data"] | null {
    if (typeof data !== "object" || data === null || Array.isArray(data))
        return null;
    try {
        const copy = JSON.parse(JSON.stringify(data));
        return isEqualJson(data, copy) ? copy : null;
    } catch {
        return null;
    }
}

/** A copy of `reward` the source owns, so a roll that hands back a list
 *  it keeps and changes later leaves the kept reward as rolled, or null
 *  where it is no list of stacks of registered items, each a whole count
 *  from 1 with data a save keeps as it is. An empty list gives nothing. */
function copyGatherableReward(reward: unknown): GatherableReward | null {
    if (!Array.isArray(reward)) return null;
    const copy: ItemStack[] = [];
    //  `Array.from` turns a sparse list's holes into undefined.
    for (const stack of Array.from<Partial<ItemStack> | null>(reward)) {
        const { item, count, data } = stack ?? {};
        if (typeof item !== "string" || findItem(item) === undefined)
            return null;
        if (typeof count !== "number" || !Number.isSafeInteger(count))
            return null;
        if (count < 1) return null;
        if (data === undefined) {
            copy.push({ item, count });
            continue;
        }
        const kept = copyItemData(data);
        if (!kept) return null;
        copy.push({ item, count, data: kept });
    }
    return copy;
}

/** `value` in words for a refusal, whatever a roll gave: JSON, with what
 *  JSON changes or cannot write shown as it is. */
function describeRoll(value: unknown) {
    try {
        return String(
            JSON.stringify(value, (_key, each: unknown) =>
                typeof each === "bigint"
                    ? `${each}n`
                    : each === undefined ||
                        (typeof each === "number" && !Number.isFinite(each))
                      ? String(each)
                      : each,
            ),
        );
    } catch {
        return "a value that holds itself";
    }
}

/** What a bundle short of room throws inside its transaction. */
const bundleShortMessage =
    "a bundle's goods did not all fit the bag, so none of them landed";

/** Whether each stack of `bundle` alone has room in `holder`'s bag: the
 *  room every stack needs before the bag is tried. */
const hasRoomForEach = (holder: EntityHandle, bundle: GatherableReward) =>
    bundle.every(
        ({ item, count, data }) =>
            countItemSpace(holder, item, data === undefined ? {} : { data }) >=
            count,
    );

/** Adds each stack of `bundle` to `holder`'s bag in order, inside a
 *  transaction, and throws where one falls short, so the transaction
 *  puts the bag back. */
function addStacksOrThrow(
    step: AuthoritativeStep,
    holder: EntityHandle,
    bundle: GatherableReward,
) {
    for (const stack of bundle)
        if (addItem(step, holder, stack) < stack.count)
            throw new Error(bundleShortMessage);
}

/** Puts every stack of `bundle` into `holder`'s bag, in the order
 *  listed, or none of it: each lands by the bag's own rules, its slot
 *  groups, filters and locked slots among them, as `addItem` lands it,
 *  and the bag changes in one write. Whether it all landed. Throws,
 *  writing nothing, on a stack no item names or a count that is no whole
 *  number from 1. Inside a `transact` of the caller's, a bundle whose
 *  stacks each fit alone but not together aborts the caller's too. */
export function addItemBundle(
    step: AuthoritativeStep,
    holder: EntityHandle,
    bundle: GatherableReward,
) {
    for (const { item, count } of bundle) {
        readItem(item);
        checkItemCount(count);
    }
    if (!holder.has(InventoryTrait) || !hasRoomForEach(holder, bundle))
        return false;
    //  ponytail: the bag's landing order is the inventory plugin's own, so
    //  stacks that each fit alone but compete for one slot are found by
    //  trying them in a transaction, which a caller's own transaction
    //  joins and aborts with. A plan of several stacks against one bag in
    //  the inventory plugin lifts it.
    return transact(step, () => addStacksOrThrow(step, holder, bundle))
        .isApplied;
}

/** A planted tree's stages from its seed to a tree, in order. */
export enum TreeGrowth {
    Sprout = "sprout",
    Sapling = "sapling",
    Young = "young",
}

/** What a planted tree grows from: the item a press plants an empty spot
 *  with, and the seconds it grows through each stage. */
export interface TreePlanting {
    item: string;
    growSeconds: Record<TreeGrowth, number>;
}

/** A planted tree's rules, the game's: a tree's swings, yield and drop,
 *  its stump's seconds before the spot stands empty again, and the seed
 *  that plants it. It never regrows on its own. */
export interface PlantedTreeRules extends Omit<
    YieldGatherableRules,
    "regrowSeconds" | "rolled"
> {
    plant: TreePlanting;
}

const gatherableContext = {
    kind: GatherableKind.Tree as GatherableKind,
    /** Swings taken since it last stood whole. */
    hits: 0,
    hitsToDeplete: 1,
    item: "",
    min: 1,
    max: 1,
    depletedSeconds: 60,
    regrowSeconds: 60,
    /** The item its last swing sometimes drops, or none, and its chance. */
    dropItem: "",
    dropChance: 0,
    /** A planted tree, which a seed plants and which never regrows. */
    isPlanted: false,
    /** The item a press plants its empty spot with. */
    plantItem: "",
    sproutSeconds: 60,
    saplingSeconds: 60,
    youngSeconds: 60,
    /** Whether its last swing gives what the game's `rollReward` rolls
     *  in place of its yield. */
    rolled: false,
    /** The reward its last swing rolled that no swinger's bag has yet
     *  taken whole, kept on the source for whoever finishes it next, or
     *  null. It replicates with the source, so every client sees it
     *  before it is paid. */
    pendingReward: null as GatherableReward | null,
};

/** What a gatherable's context holds: its kind and its rules. */
export type GatherableContext = typeof gatherableContext;

/** What a wait's seconds are read from. */
interface GatherableWaitOptions {
    context: GatherableContext;
}

/** Each state that waits, its seconds from the context, and the state its
 *  wait goes to: the machine's waits, and the run-on through them that a
 *  save which kept its seconds takes. */
const gatherableWaits = {
    depleted: {
        seconds: ({ context }: GatherableWaitOptions) =>
            context.depletedSeconds,
        then: "regrowing",
    },
    regrowing: {
        seconds: ({ context }: GatherableWaitOptions) => context.regrowSeconds,
        then: "whole",
    },
    felled: {
        seconds: ({ context }: GatherableWaitOptions) =>
            context.depletedSeconds,
        then: "empty",
    },
    sprout: {
        seconds: ({ context }: GatherableWaitOptions) => context.sproutSeconds,
        then: "sapling",
    },
    sapling: {
        seconds: ({ context }: GatherableWaitOptions) => context.saplingSeconds,
        then: "young",
    },
    young: {
        seconds: ({ context }: GatherableWaitOptions) => context.youngSeconds,
        then: "whole",
    },
} as const;

/** A gatherable's life: whole until its last swing depletes it, depleted
 *  for its seconds, then regrowing for its seconds back to whole. A
 *  planted tree's last swing fells it to a stump instead, which clears to
 *  an empty spot, and a seed planted there grows through its stages back
 *  to whole. Its context carries its rules, so its waits and the swing
 *  read them. */
export const GatherableMachine = defineMachine({
    id: "gatherable",
    description:
        "A tree or a boulder: whole until its last swing, depleted for its seconds, then regrowing back to whole; a planted tree's stump clears to an empty spot, where a seed grows through sprout, sapling and young back to whole.",
    initial: "whole",
    context: gatherableContext,
    states: {
        whole: {
            on: {
                deplete: [
                    {
                        target: "felled",
                        guard: ({ context }) => context.isPlanted,
                    },
                    { target: "depleted" },
                ],
            },
        },
        depleted: { wait: gatherableWaits.depleted },
        regrowing: { wait: gatherableWaits.regrowing },
        felled: { wait: gatherableWaits.felled },
        empty: { on: { plant: "sprout" } },
        sprout: { wait: gatherableWaits.sprout },
        sapling: { wait: gatherableWaits.sapling },
        young: { wait: gatherableWaits.young },
    },
});

/** A state of a gatherable's life, as its machine names it. */
export type GatherableState = ReturnType<
    typeof GatherableMachine.read
>["value"];

/** Where a gatherable stands in its life: its state, its swings taken,
 *  and the seconds its state's wait has run, null where it has none. */
export interface GatherableMoment {
    state: GatherableState;
    hits: number;
    waitedSeconds: number | null;
    /** The rolled reward it keeps for whoever finishes it next.
     *  @defaultValue none */
    pendingReward?: GatherableReward | null;
}

/** The states a regrowing source passes through after its last swing,
 *  and those a planted tree does. */
const regrowingStates: readonly GatherableState[] = ["depleted", "regrowing"];
const plantedStates: readonly GatherableState[] = [
    "felled",
    "sprout",
    "sapling",
    "young",
];

/** Whether a gatherable of `context` can stand at `moment`, such as one a
 *  save kept: whole short of its last swing with no wait, a planted
 *  tree's empty spot with none, or a waiting state of its own life with
 *  no swings and its seconds. Only a whole rolled source keeps a reward,
 *  a valid one, since its last swing rolled it and a bag refused it. */
export function isGatherableReachable(
    context: GatherableContext,
    { state, hits, waitedSeconds, pendingReward = null }: GatherableMoment,
) {
    if (pendingReward !== null)
        return (
            state === "whole" &&
            context.rolled &&
            copyGatherableReward(pendingReward) !== null &&
            hits < context.hitsToDeplete &&
            waitedSeconds === null
        );
    if (state === "whole")
        return hits < context.hitsToDeplete && waitedSeconds === null;
    if (state === "empty")
        return context.isPlanted && hits === 0 && waitedSeconds === null;
    const states = context.isPlanted ? plantedStates : regrowingStates;
    return states.includes(state) && hits === 0 && waitedSeconds !== null;
}

const readGatherableWait = (state: GatherableState) =>
    state in gatherableWaits
        ? gatherableWaits[state as keyof typeof gatherableWaits]
        : null;

/** `moment` run on through each wait its seconds carry it past, as the
 *  machine would have run it: a stump past its seconds into a sapling, a
 *  sprout past its own into a sapling and on. A save that keeps a wall
 *  clock runs a source on by the seconds the game stood closed. */
export function carryGatherable(
    context: GatherableContext,
    moment: GatherableMoment,
): GatherableMoment {
    const { state, waitedSeconds } = carryWait(context, moment);
    return { ...moment, state, waitedSeconds };
}

/** The state `carryGatherable` carries `moment` to, read with no record
 *  made, as a read each step takes. */
export const readCarriedState = (
    context: GatherableContext,
    moment: Pick<GatherableMoment, "state" | "waitedSeconds">,
) => carryWait(context, moment).state;

//  Written in place by each carry.
const carried = {
    state: "whole" as GatherableState,
    waitedSeconds: null as number | null,
};
const carriedWait: GatherableWaitOptions = { context: gatherableContext };

/** `moment`'s state and wait run on as `carryGatherable` says, into
 *  scratch the next carry overwrites. */
function carryWait(
    context: GatherableContext,
    moment: Pick<GatherableMoment, "state" | "waitedSeconds">,
) {
    let { state, waitedSeconds } = moment;
    for (
        let wait = readGatherableWait(state);
        wait && waitedSeconds !== null;
        wait = readGatherableWait(state)
    ) {
        carriedWait.context = context;
        const seconds = wait.seconds(carriedWait);
        if (waitedSeconds < seconds) break;
        state = wait.then;
        waitedSeconds = readGatherableWait(state)
            ? waitedSeconds - seconds
            : null;
    }
    carried.state = state;
    carried.waitedSeconds = waitedSeconds;
    return carried;
}

/** A gatherable's state: its kind, its rules, its swings taken and its
 *  life. */
export const GatherableTrait = GatherableMachine.trait;

/** Runs `gatherable`'s wait on by `elapsedSeconds`, as a night slept or
 *  the hours a game stood closed pass it, through each stage they carry
 *  it past, as `carryGatherable` reads them: a stump on into a sapling, a
 *  sprout on to a young tree, each to whole at most. Its swings taken stay,
 *  and a whole source, an empty spot and a held wait stay as they stand.
 *  `gatherables` calls it on every source through each night `sleeps`
 *  passes; a game that runs its own nights omits
 *  `gatherables.systems.advanceThroughNight` and calls it itself, never
 *  both. Throws, writing nothing, on seconds that are negative or not
 *  finite. */
export function advanceGatherable(
    writer: EntityAuthority,
    gatherable: EntityHandle,
    elapsedSeconds: number,
) {
    requireElapsedSeconds("advanceGatherable", elapsedSeconds);
    const record = gatherable.get(GatherableTrait);
    if (
        elapsedSeconds === 0 ||
        !record ||
        record.waitStartAtSeconds === null ||
        isWaitHeld(gatherable, record.waitHeldAtSeconds)
    )
        return;
    const { value, waitedSeconds = 0 } = GatherableMachine.read(gatherable);
    const carried = carryGatherable(record, {
        state: value,
        hits: record.hits,
        waitedSeconds: waitedSeconds + elapsedSeconds,
    });
    //  From the moment the read stands on, as the machine counts.
    const now = record.waitStartAtSeconds + waitedSeconds;
    setTrait(writer, gatherable, GatherableTrait, {
        state: carried.state,
        waitStartAtSeconds:
            carried.waitedSeconds === null ? null : now - carried.waitedSeconds,
    });
    //  A plain set moves the state's tags only at the next step's start.
    writeStateTags(gatherable, GatherableTrait);
}

const gatherableQuery = createQuery(GatherableTrait);

/** Runs every gatherable's wait on through the nights slept since the
 *  last step. */
function advanceGatherablesThroughNight(step: AuthoritativeStep) {
    const seconds = readSleptSeconds(step);
    if (seconds > 0)
        readEach(step.world, gatherableQuery, (_, gatherable) =>
            advanceGatherable(step, gatherable, seconds),
        );
}

/** A swing that landed on a whole gatherable: who swung, the swings
 *  taken with it, and the swings left, 0 for the last. */
export const GatherableHitEvent = defineEvent(
    "gatherableHit",
    () => ({ by: null as EntityHandle | null, hits: 0, hitsLeft: 0 }),
    { entities: { by: WhenAbsent.Null } },
);

/** A gatherable the last swing depleted, who swung, the item and count
 *  it gave into the swinger's bag, and the one item its drop gave too, or
 *  "" for none. */
export const GatherableDepletedEvent = defineEvent(
    "gatherableDepleted",
    () => ({
        by: null as EntityHandle | null,
        item: "",
        count: 0,
        dropped: "",
        /** The rolled reward the swing gave in place of a yield and a
         *  drop, or null. */
        reward: null as GatherableReward | null,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** A seed a press planted in a planted tree's empty spot, from the
 *  presser's bag. */
export const GatherablePlantedEvent = defineEvent(
    "gatherablePlanted",
    () => ({ by: null as EntityHandle | null, item: "" }),
    { entities: { by: WhenAbsent.Null } },
);

//  Stardew Valley's farmer snaps to face the tile a tool strikes: a
//  sprite's rows have no turn between them, and one that eased would
//  show the old row on the swing's first frame.
/** Seconds a swinger takes to turn to what it swings at. */
export const swingTurnSeconds = 0;

/** How a planting pays for its seed. */
export enum PlantPayment {
    /** One of the planter's seeds, as a player's press pays. */
    Seed = "seed",
    /** Nothing, where the game's own rules, such as a villager's job,
     *  decide what a planting costs. */
    Free = "free",
}

/** What `plantGatherable` takes: who plants, and how they pay. */
export interface PlantGatherableOptions {
    actor: EntityHandle;
    payment: PlantPayment;
}

/** What `plantGatherable` returns: the stage the spot grows from, or why
 *  it planted nothing. */
export type PlantGatherableResult =
    { state: TreeGrowth.Sprout; refusal?: never } | VillageRefusalResult;

/** Plants a planted tree's empty `spot`, the actor turning to it and
 *  stooping, as a press does, and pays its seed from the actor's bag
 *  where `payment` asks one. It checks the spot, the actor and the seed
 *  before it writes anything, so a refusal leaves the spot, the bag and
 *  the events as they were, and a second planting of one spot in a step
 *  finds it occupied. */
export function plantGatherable(
    step: AuthoritativeStep,
    spot: EntityHandle,
    { actor, payment }: PlantGatherableOptions,
): PlantGatherableResult {
    const participants = findParticipantRefusal(step, spot, actor);
    if (participants) return { refusal: participants };
    const item = spot.get(GatherableTrait)?.plantItem;
    if (!item) return { refusal: VillageRefusal.NotPlantable };
    if (!spot.has(GatherableMachine.is.empty))
        return { refusal: VillageRefusal.SpotOccupied };
    if (isSwinging(step.world, actor))
        return { refusal: VillageRefusal.ActorBusy };
    if (payment === PlantPayment.Seed && countItem(actor, item) < 1)
        return { refusal: VillageRefusal.SeedMissing };
    if (!GatherableMachine.send(step, spot, "plant"))
        return { refusal: VillageRefusal.SpotOccupied };
    if (payment === PlantPayment.Seed)
        removeItem(step, actor, { item, count: 1 });
    //  The planter turns to the spot and stoops to it, as a weed's pull.
    const at = spot.get(TransformTrait)?.position;
    if (at && actor.has(ControlledTrait))
        turnTo(step, actor, at, { seconds: 0 });
    playAct(step, actor, FieldAct.Stoop);
    emitEvent(
        step,
        GatherablePlantedEvent,
        { by: actor, item },
        { entity: spot },
    );
    return { state: TreeGrowth.Sprout };
}

/** Plants a planted tree's empty spot with one of the presser's seeds,
 *  where the bag holds one; a press with none plants nothing, as its
 *  prompt says. */
function plantSpot(
    step: AuthoritativeStep,
    spot: EntityHandle,
    presser: EntityHandle,
) {
    plantGatherable(step, spot, { actor: presser, payment: PlantPayment.Seed });
}

/** The item a depleting swing drops into `swinger`'s bag beside its
 *  yield, on a draw under its chance where the bag has room, or "". */
function dropItem(
    step: AuthoritativeStep,
    swinger: EntityHandle,
    { dropItem: item, dropChance }: GatherableContext,
) {
    if (!item || random(step) >= dropChance) return "";
    return addItem(step, swinger, { item, count: 1 }) > 0 ? item : "";
}

//  Animal Crossing lines its player up beside a tree on a press. The
//  diorama camera looks along −z at its rest yaw, so a swinger on a
//  trunk's +z side stands between the trunk and the camera, and its drawn
//  body hides the notch that counts the swings left, and one on its −z
//  side stands behind the trunk under the crown. A press walks it to
//  either the trunk's east or west side, the nearer first, or the other
//  where a neighbour, such as a boulder, takes the first, and its swing
//  lands on arrival: Stardew Valley's and Animal Crossing's farmers never
//  change place in one frame to swing.
/** The share of a swinger's way from the trunk that points along z past
 *  which it stands before or behind the trunk and walks aside, the metres
 *  from the trunk's middle it walks to, how far from that spot a route
 *  may end before the side counts as taken, how many times the straight
 *  line's length the route may run, how far from the spot a walk that
 *  ended counts as arrived, and the seconds its swing waits on the walk
 *  at most. */
const lineUp = {
    share: 0.6,
    metres: 1,
    slackMetres: 0.15,
    maxDetour: 1.5,
    //  A walk ends within the walker's body radius of its point.
    arrivalMetres: walkToSettings.arrivalRadius + 0.15,
    waitSeconds: 1.5,
};

/** A press's swing that waits on a tree while its swinger walks to the
 *  trunk's side: who swings, the hits the press read, the side's x and
 *  z, and the game second the walk set out. It stands on the tree, the room's own, as a job's
 *  hold stands on its spot. */
const LineUpTrait = defineTrait(
    "gatherableLineUp",
    {
        by: (): EntityHandle | null => null,
        hits: 1,
        x: 0,
        z: 0,
        atSeconds: 0,
    },
    //  A destroyed swinger nulls the field, so the swing drops with it.
    { entities: ["by"] },
);
const lineUpQuery = createQuery(LineUpTrait);
/** The trees whose line-up a step reads, kept between steps. */
const lineUpTrees: EntityHandle[] = [];

const lineUpFrom = new Vector3();
const lineUpSide = new Vector3();
const lineUpPosition = new Vector3();
/** The sides a swinger tries, the nearer first. */
const lineUpSides = { eastFirst: [1, -1], westFirst: [-1, 1] } as const;

/** The height of the ground under `point`, read from the Landscape under
 *  it, so a scene of several Landscapes reads each its own, or undefined
 *  where none stands under it. */
function findGroundHeightUnder(world: World, point: ReadonlyVector3) {
    const ground = findGroundUnder(world, point);
    return ground && findGroundHeight(world, point, { ground });
}

/** Whether the player steers `swinger` on the tick being stepped. */
function isSteered(swinger: EntityHandle) {
    const { x, y } = readInput(swinger, characterInputs.move);
    return x !== 0 || y !== 0;
}

/** Whether a route on the navmesh of `handle` runs whole from
 *  `lineUpFrom` to `lineUpPosition`, ends within the slack of it, and
 *  runs no longer than the detour allows. */
function isSideReachable(handle: NavMeshHandle) {
    const route = findPath(handle, { from: lineUpFrom, to: lineUpPosition });
    if (route.refusal || route.partial) return false;
    const end = route.corners.at(-1) ?? lineUpFrom;
    const { x, z } = lineUpPosition;
    if (measureLength(end.x - x, end.z - z) > lineUp.slackMetres) return false;
    let length = 0;
    let previous: ReadonlyVector3 = lineUpFrom;
    for (const corner of route.corners) {
        length += measureLength(corner.x - previous.x, corner.z - previous.z);
        previous = corner;
    }
    const line = measureLength(x - lineUpFrom.x, z - lineUpFrom.z);
    return length <= lineUp.maxDetour * line + lineUp.slackMetres;
}

/** What `walkToLineUp` takes: the tree pressed, and the hits its swing
 *  lands. */
interface LineUpOptions {
    target: EntityHandle;
    hits: number;
}

/** Walks `swinger`, where it stands before or behind the trunk of
 *  `target` from the camera, or beside it past the side's spot, to the
 *  trunk's nearer side a short route reaches, its swing of `hits`
 *  waiting on its arrival, and answers whether it walks. A swinger the
 *  player steers, one at the trunk's side already, and one no short route
 *  takes to a side walk nowhere and swing where they stand, so a side
 *  behind a fence never teleports. */
function walkToLineUp(
    step: AuthoritativeStep,
    swinger: EntityHandle,
    { target, hits }: LineUpOptions,
) {
    const at = target.get(TransformTrait)?.position;
    const from = swinger.get(TransformTrait)?.position;
    if (!at || !from || isSteered(swinger)) return false;
    const x = from.x - at.x;
    const z = from.z - at.z;
    const reach = measureLength(x, z);
    //  ponytail: reads the camera's rest yaw, not the view's, so under a
    //  view orbited off it the trunk's east and west stand off the
    //  screen's sides. A press that carried the view's yaw would lift it.
    //  A press stops a walk at the tree's press reach, 1.6 m, where the
    //  tool's head swings in the air short of the bark: one beside the
    //  trunk past the side's spot steps in to it too.
    const isBeside = Math.abs(z) / reach <= lineUp.share;
    const isClose = reach <= lineUp.metres + lineUp.arrivalMetres;
    if (reach === 0 || (isBeside && isClose)) return false;
    const handle = step.world
        .queryFirst(NavMeshTrait)
        ?.get(NavMeshTrait)?.handle;
    if (!handle) return false;
    const metres = Math.min(reach, lineUp.metres);
    //  On the ground at both ends: a character's transform stands at its
    //  body's middle, which the navmesh's search would snap elsewhere.
    lineUpFrom.set(
        from.x,
        findGroundHeightUnder(step.world, from) ?? from.y,
        from.z,
    );
    for (const side of lineUpSides[x < 0 ? "westFirst" : "eastFirst"]) {
        lineUpSide.set(at.x + side * metres, from.y, at.z);
        const ground = findGroundHeightUnder(step.world, lineUpSide);
        lineUpPosition.set(lineUpSide.x, ground ?? lineUpFrom.y, at.z);
        if (!isSideReachable(handle)) continue;
        //  ponytail: the room's walk on a player's character is not the
        //  predicted walk command, so in a room the page meets it as a
        //  correction, and the prediction check names this system, here
        //  and at the stop in landLineUps. The engine's walkTo and stop
        //  from a room step, counted as a grant as teleport is, would
        //  lift it.
        //  A step the player did not ask for draws no click's marker.
        const walk = walkTo(step, lineUpPosition, swinger, { marked: false });
        if (walk.refusal) continue;
        addOrSetTrait(step, target, LineUpTrait, {
            by: swinger,
            hits,
            x: lineUpSide.x,
            z: at.z,
            atSeconds: readGameSeconds(step.world),
        });
        return true;
    }
    return false;
}

/** Whether `swinger` walks to a trunk's side for a swing. */
const isLiningUp = (world: World, swinger: EntityHandle) =>
    !!findEntity(
        world,
        lineUpQuery,
        (tree) => tree.get(LineUpTrait)?.by === swinger,
    );

/** Whether `swinger` pressed `tree` on this step. */
function wasPressedBy(
    step: AuthoritativeStep,
    tree: EntityHandle,
    swinger: EntityHandle,
) {
    for (const { entity, record } of readEvents(step, InteractedEvent))
        if (entity === tree && record.by === swinger) return true;
    return false;
}

/** Lands each line-up's swing once its swinger arrives at the trunk's
 *  side, and drops one whose tree stands no longer whole, whose swinger
 *  the player steers, or whose walk the player or the game sent
 *  elsewhere or stopped short, but for the stop a repeated click sends
 *  ahead of its press, which walks on. A walk still going past its wait stops
 *  and swings where the swinger stands. Either swing lands only within
 *  the tree's Interact reach, so none lands out of reach. */
function landLineUps(
    step: AuthoritativeStep,
    rollReward: RollGatherableReward | undefined,
) {
    //  Read first, so a line-up the loop removes leaves the query's walk whole.
    lineUpTrees.length = 0;
    readEach(step.world, lineUpQuery, (_, tree) => lineUpTrees.push(tree));
    for (const tree of lineUpTrees) {
        const waiting = tree.get(LineUpTrait);
        if (!waiting) continue;
        //  Copied out: the record ends with the trait the loop removes.
        const { by: swinger, hits, x, z, atSeconds } = waiting;
        const path = swinger?.get(PathTrait);
        const at = swinger?.get(TransformTrait)?.position;
        const isOwnWalk =
            !!path &&
            measureLength(path.destination.x - x, path.destination.z - z) <
                lineUp.slackMetres;
        if (
            !swinger ||
            !path ||
            !at ||
            !isOwnWalk ||
            !tree.has(GatherableMachine.is.whole) ||
            isSteered(swinger)
        ) {
            removeTrait(step, tree, LineUpTrait);
            continue;
        }
        const isWalking = path.corners.length > 0;
        const isWaiting =
            readSecondsSince(step.world, atSeconds) < lineUp.waitSeconds;
        if (isWalking && isWaiting) continue;
        const isArrived =
            measureLength(at.x - x, at.z - z) <= lineUp.arrivalMetres;
        if (!isArrived && !isWalking) {
            //  Ended short of the side. A click on a tree in reach sends a
            //  stop ahead of its press, so a repeated click walks on to the
            //  same side for the one swing that waits. A stop alone is the
            //  player's own, and the swing goes with it.
            lineUpPosition.copy(path.destination);
            const isWalkingOn =
                isWaiting &&
                wasPressedBy(step, tree, swinger) &&
                !walkTo(step, lineUpPosition, swinger, { marked: false })
                    .refusal;
            if (!isWalkingOn) removeTrait(step, tree, LineUpTrait);
            continue;
        }
        removeTrait(step, tree, LineUpTrait);
        if (isWalking) setTrait(step, swinger, PathTrait, { corners: [] });
        //  Arrived, or out of wait: either swings only within the reach a
        //  press takes, height and all.
        if (isWithinInteractReach(step.world, tree, swinger))
            strikeGatherable(step, tree, { actor: swinger, hits, rollReward });
    }
}

/** Whether `gatherable`'s yield and drop name registered items, in a
 *  whole, nonnegative yield and a drop's chance from 0 to 1, so its last
 *  swing can pay them once it falls. */
function isPayableYield({
    item,
    min,
    max,
    dropItem,
    dropChance,
}: GatherableContext) {
    if (item !== "" && !findItem(item)) return false;
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) return false;
    if (min < 0 || min > max) return false;
    if (dropItem !== "" && !findItem(dropItem)) return false;
    return Number.isFinite(dropChance) && dropChance >= 0 && dropChance <= 1;
}

/** What `strikeGatherable` takes: who swings, and the hits the swing
 *  lands. */
export interface StrikeGatherableOptions {
    actor: EntityHandle;
    /** The hits the swing takes off the source, a whole number from 1,
     *  as a better tool's swing takes two. The last swing takes what is
     *  left.
     *  @defaultValue `1` */
    hits?: number;
    /** What a rolled source's last swing gives, as `gatherables`'
     *  `rollReward` rolls it; a press passes the plugin's. A rolled source
     *  struck with none refuses, unless it keeps a reward already.
     *  @defaultValue none */
    rollReward?: RollGatherableReward;
}

/** What a strike that landed did: the hits the source has taken, the
 *  hits it has left, and on the last, the yield and the drop it gave the
 *  actor. */
export interface StrikeGatherableHit {
    hits: number;
    hitsLeft: number;
    /** The yield's item, or "" where the strike gave none. */
    item: string;
    count: number;
    /** The drop's item, or "" where none dropped. */
    dropped: string;
    /** The rolled reward the last swing gave, or null. */
    reward: GatherableReward | null;
    refusal?: never;
}

/** What `strikeGatherable` returns: the hit it landed, or why it landed
 *  none. */
export type StrikeGatherableResult = StrikeGatherableHit | VillageRefusalResult;

/** Why `strikeGatherable` would land no swing of `actor`'s on `target`,
 *  or null where it lands one, read with nothing written or drawn, so a
 *  press checks it before it walks the swinger anywhere. */
function findStrikeRefusal(
    step: AuthoritativeStep,
    target: EntityHandle,
    { actor, hits: landed = 1 }: StrikeGatherableOptions,
): VillageRefusal | null {
    const participants = findParticipantRefusal(step, target, actor);
    if (participants) return participants;
    const gatherable = target.get(GatherableTrait);
    if (!gatherable) return VillageRefusal.InvalidTarget;
    if (!target.has(GatherableMachine.is.whole)) return VillageRefusal.NotWhole;
    if (isSwinging(step.world, actor)) return VillageRefusal.ActorBusy;
    if (!gatherable.rolled && !isPayableYield(gatherable))
        return VillageRefusal.InvalidYield;
    if (!Number.isSafeInteger(landed) || landed < 1)
        return VillageRefusal.InvalidHits;
    const { hitsToDeplete, item, max } = gatherable;
    const isLast = gatherable.hits + landed >= hitsToDeplete;
    //  A rolled source's reward is known before its last swing only once
    //  a refused swing kept it: a roll here would draw, so an unrolled one
    //  is read at the strike.
    if (gatherable.rolled) {
        const kept = gatherable.pendingReward;
        return isLast && kept && !hasRoomForEach(actor, kept)
            ? VillageRefusal.InventoryFull
            : null;
    }
    //  The room is read for the most a yield gives, before its draw, so a
    //  refusal leaves the world's random stream as it was, as a workshop's
    //  batch waits for room; a fell that would give less waits too.
    if (isLast && item !== "" && max > 0 && max > countItemSpace(actor, item))
        return VillageRefusal.InventoryFull;
    return null;
}

/** The rolled reward a last swing pays: the one the source keeps, or a
 *  new roll, kept on the source before the bag is read so a refusal
 *  keeps it for the next try, through a save too. Null where the roll is
 *  missing or gives what no bag can hold, which keeps nothing. */
function readRolledReward(
    step: AuthoritativeStep,
    target: EntityHandle,
    actor: EntityHandle,
    rollReward: RollGatherableReward | undefined,
) {
    const kept = target.get(GatherableTrait)?.pendingReward;
    if (kept) return kept;
    if (!rollReward) {
        reportBadRoll(
            target,
            "it is rolled, and this strike was given no rollReward: a strike outside a press passes the roll its gatherables() was given, such as strikeGatherable(step, target, { actor, rollReward })",
        );
        return null;
    }
    const rolled = rollReward({
        world: step.world,
        gatherable: target,
        actor,
        random: () => random(step),
    });
    const reward = copyGatherableReward(rolled);
    if (!reward) {
        reportBadRoll(
            target,
            `rollReward gave ${describeRoll(rolled)}, which is not a list of stacks of registered items, each a whole count from 1 whose data is a record a save keeps as it is`,
        );
        return null;
    }
    setTrait(step, target, GatherableTrait, { pendingReward: reward });
    return reward;
}

//  A roll's type holds its shape, but a count it reads or draws is a
//  number no type can bound, and a source's rules can name it rolled with
//  no roll given: development names the fix, and a running room refuses
//  the swing and keeps running.
/** Throws in development, and logs in a running room, why a rolled
 *  source refused its last swing. */
function reportBadRoll(target: EntityHandle, reason: string) {
    const problem = `The gatherable ${String(target)} refused its last swing as invalid-yield: ${reason}. A rollReward returns stacks such as [{ item: "ore", count: 2 }].`;
    if (import.meta.env.DEV) throw new Error(problem);
    console.error(problem);
}

/** Lands one of the actor's swings on a whole `target`, as a press does:
 *  the actor turns to it and swings where it stands, and the last swing
 *  depletes it and gives its yield and sometimes its drop into the
 *  actor's bag. It checks
 *  the target, the actor and, on a last swing, the bag's room for the
 *  most yield before it draws or writes anything, so a refusal leaves the
 *  source, the bag, the world's random stream and the events as they
 *  were. A rolled source's last swing instead pays its kept reward, or
 *  rolls one with `rollReward` and keeps it, then pays all of it and
 *  depletes the source in one transaction: a bag short of room for all
 *  of it refuses the swing, keeps the reward for whoever finishes the
 *  source next, and leaves the bag and the source as they stood. Inside
 *  a `transact` of the caller's that aborts, the kept roll goes with the
 *  rest, so the next try rolls again. A game's
 *  own character, such as a villager at a job, swings through it as a
 *  player's press does. */
export function strikeGatherable(
    step: AuthoritativeStep,
    target: EntityHandle,
    options: StrikeGatherableOptions,
): StrikeGatherableResult {
    const refusal = findStrikeRefusal(step, target, options);
    const gatherable = target.get(GatherableTrait);
    if (refusal || !gatherable)
        return { refusal: refusal ?? VillageRefusal.InvalidTarget };
    const { actor, hits: landed = 1, rollReward } = options;
    const { hitsToDeplete, item, min, max } = gatherable;
    const hits = Math.min(gatherable.hits + landed, hitsToDeplete);
    const hitsLeft = hitsToDeplete - hits;
    if (hitsLeft === 0 && gatherable.rolled)
        return strikeRolled(step, target, { actor, hits, rollReward });
    const isPaying = hitsLeft === 0 && item !== "" && max > 0;
    if (hitsLeft === 0 && !GatherableMachine.send(step, target, "deplete"))
        return { refusal: VillageRefusal.NotWhole };
    swingAt(step, target, actor);
    setTrait(step, target, GatherableTrait, {
        hits: hitsLeft > 0 ? hits : 0,
    });
    emitEvent(
        step,
        GatherableHitEvent,
        { by: actor, hits, hitsLeft },
        { entity: target },
    );
    if (hitsLeft > 0)
        return {
            hits,
            hitsLeft,
            item: "",
            count: 0,
            dropped: "",
            reward: null,
        };
    const given = isPaying ? randomInt(step, min, max) : 0;
    const count = given > 0 ? addItem(step, actor, { item, count: given }) : 0;
    const dropped = dropItem(step, actor, gatherable);
    emitEvent(
        step,
        GatherableDepletedEvent,
        {
            by: actor,
            item: count > 0 ? item : "",
            count,
            dropped,
            reward: null,
        },
        { entity: target },
    );
    return {
        hits,
        hitsLeft,
        item: count > 0 ? item : "",
        count,
        dropped,
        reward: null,
    };
}

/** What `strikeRolled` takes: who swings, the hits its last swing
 *  brings it to, and the roll. */
interface StrikeRolledOptions extends Pick<
    StrikeGatherableOptions,
    "actor" | "rollReward"
> {
    hits: number;
}

/** A rolled source's last swing: its reward paid, the source depleted
 *  and both events emitted in one transaction, or nothing but the kept
 *  roll. */
function strikeRolled(
    step: AuthoritativeStep,
    target: EntityHandle,
    { actor, hits, rollReward }: StrikeRolledOptions,
): StrikeGatherableResult {
    const reward = readRolledReward(step, target, actor, rollReward);
    if (!reward) return { refusal: VillageRefusal.InvalidYield };
    //  Each stack's own room is read first, so a bag short of it refuses
    //  with no transaction opened, and a caller's own is left whole.
    if (!hasRoomForEach(actor, reward))
        return { refusal: VillageRefusal.InventoryFull };
    //  Paid before the source changes, so a bag short of room aborts with
    //  the machine untouched.
    const paid = transact(step, () => {
        addStacksOrThrow(step, actor, reward);
        if (!GatherableMachine.send(step, target, "deplete"))
            throw new Error("the source stood whole no longer");
        setTrait(step, target, GatherableTrait, {
            hits: 0,
            pendingReward: null,
        });
        emitEvent(
            step,
            GatherableHitEvent,
            { by: actor, hits, hitsLeft: 0 },
            { entity: target },
        );
        emitEvent(
            step,
            GatherableDepletedEvent,
            { by: actor, item: "", count: 0, dropped: "", reward },
            { entity: target },
        );
    });
    if (!paid.isApplied) {
        //  ponytail: an abort puts the machine's record back and leaves its
        //  state tags to the next step's start. The engine's transaction
        //  writing them back lifts it.
        writeStateTags(target, GatherableTrait);
        return { refusal: VillageRefusal.InventoryFull };
    }
    swingAt(step, target, actor);
    return { hits, hitsLeft: 0, item: "", count: 0, dropped: "", reward };
}

/** Turns the actor to `target`, where a player controls it, and plays its
 *  swing where it stands, the blow on the clip's strike, which the view
 *  lands the mark on. */
function swingAt(
    step: AuthoritativeStep,
    target: EntityHandle,
    actor: EntityHandle,
) {
    const gatherable = target.get(GatherableTrait);
    const at = target.get(TransformTrait)?.position;
    if (!gatherable) return;
    if (at && actor.has(ControlledTrait))
        turnTo(step, actor, at, { seconds: swingTurnSeconds });
    playAct(step, actor, gatherableVerbs[gatherable.kind].act);
}

/** What a game's `swingHits` reads: the world, who swings, and the kind
 *  of source swung at. */
export interface SwingHitsContext {
    world: World;
    swinger: EntityHandle;
    kind: GatherableKind;
}

/** The hits one press's swing lands, the game's, such as two for a
 *  player who holds a better tool. */
export type ReadSwingHits = (context: SwingHitsContext) => number;

/** What `gatherables` takes. */
export interface GatherablesOptions {
    /** The hits each press's swing lands, as `strikeGatherable`'s `hits`
     *  takes them, read at the press.
     *  @defaultValue one a swing */
    swingHits?: ReadSwingHits;
    /** What each rolled source's last swing gives, rolled once and kept
     *  on the source until a bag takes it whole, as `strikeGatherable`'s
     *  `rollReward` takes it. A source whose rules are not `rolled` pays
     *  its yield and drop and never reads it.
     *  @defaultValue none, so a rolled source refuses its last swing */
    rollReward?: RollGatherableReward;
}

const oneHit: ReadSwingHits = () => 1;

/** Lands each press on a whole gatherable as one swing of `swingHits`'
 *  hits, as `strikeGatherable` does, and plants each pressed empty spot
 *  from the presser's bag. */
function takeGatherableSwings(
    step: AuthoritativeStep,
    {
        swingHits,
        rollReward,
    }: Required<Pick<GatherablesOptions, "swingHits">> &
        Pick<GatherablesOptions, "rollReward">,
) {
    landLineUps(step, rollReward);
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const swinger = record.by;
        const gatherable = entity?.get(GatherableTrait);
        if (!entity || !swinger || !gatherable) continue;
        if (entity.has(GatherableMachine.is.empty)) {
            plantSpot(step, entity, swinger);
            continue;
        }
        //  A press during the walk to a trunk's side neither queues a
        //  second swing nor walks again.
        if (isLiningUp(step.world, swinger)) continue;
        const hits = swingHits({
            world: step.world,
            swinger,
            kind: gatherable.kind,
        });
        //  A swing the strike would refuse walks nowhere first.
        const isLinedUp =
            gatherable.kind === GatherableKind.Tree &&
            swinger.has(ControlledTrait) &&
            !entity.has(LineUpTrait) &&
            !findStrikeRefusal(step, entity, { actor: swinger, hits }) &&
            walkToLineUp(step, swinger, { target: entity, hits });
        if (!isLinedUp)
            strikeGatherable(step, entity, {
                actor: swinger,
                hits,
                rollReward,
            });
    }
}

/** The gatherables: a press on a whole tree or boulder is one swing, the
 *  last fells or splits it into its rules' yield, and it regrows over its
 *  seconds. `swingHits` lets a game's better tool land more than one hit
 *  a swing. A game lists `inventory()` too, whose bag takes the yield. */
export const gatherables = definePlugin(
    ({ swingHits = oneHit, rollReward }: GatherablesOptions = {}) => ({
        name: "gatherables",
        //  As the dump and the inspector show it: whether the game reads
        //  a swing's hits.
        options: {
            hasSwingHits: swingHits !== oneHit,
            hasRollReward: rollReward !== undefined,
        },
        description:
            "Trees and boulders a player swings at a few times for wood or stone, each regrowing over its seconds after the last swing, and planted trees a seed from the bag grows in an empty spot.",
        requires: [behaviours, inventory, machines],
        systems: [
            defineSystem({
                name: "takeGatherableSwings",
                phase: Phase.Rules,
                description:
                    "Lands each press on a whole gatherable as a swing, depletes it on its last and gives its yield and sometimes its drop, and plants each pressed empty spot from the bag.",
                run: (step) =>
                    takeGatherableSwings(step, { swingHits, rollReward }),
            }),
            defineSystem({
                name: "advanceThroughNight",
                phase: Phase.Rules,
                description:
                    "Runs each gatherable's wait on through every stage the seconds each night slept skipped carry it past.",
                after: [anchorIfPresent(sleeps.systems.stepSleep)],
                before: [machines.systems.advance],
                run: advanceGatherablesThroughNight,
            }),
        ],
    }),
);

export const GatherableBehaviour = defineBehaviour({
    name: "gatherable",
    trait: GatherableTrait,
    plugin: gatherables().name,
    runsOn: RunContext.Server,
    description:
        "A tree or a boulder a few swings fell or split for its yield, which regrows over its seconds, or a planted tree that grows from a seed in its spot.",
});

/** The prompt each kind shows while it stands whole, the tool that
 *  swings at it, and the act a swinger's sheet plays for it. */
export const gatherableVerbs: Record<
    GatherableKind,
    { prompt: string; tool: string; act: SwingAct }
> = {
    [GatherableKind.Tree]: { prompt: "Chop", tool: "Axe", act: SwingAct.Chop },
    [GatherableKind.Boulder]: {
        prompt: "Mine",
        tool: "Pickaxe",
        act: SwingAct.Mine,
    },
};

//  An oak taller than the border's, so its crown stands over the scenery
//  round it, and high enough over a farmer swinging at its side that the
//  camera's pitch sees the farmer under it, where a 4.6 m oak's crown
//  hung to the hat and drew the farmer as a hidden character's
//  silhouette. A boulder larger than the patches' rocks.
const treeLook = treeFields.parse({
    species: TreeSpecies.Oak,
    height: 6.4,
    fallenLeaves: false,
    collider: true,
});
//  A planted tree stands smaller, as an orchard's younger trees do, so a
//  lot of them in rows 3 m apart keeps a gap between crowns the farmer
//  shows through from the camera.
const plantedTreeLook = treeFields.parse({
    species: TreeSpecies.Oak,
    height: 3.4,
    fallenLeaves: false,
    collider: true,
});
//  How far toward the camera a card's lower edge reaches, per metre of
//  card: `LeafCards` leans it 0.42 of the camera's 32 degree pitch, and a
//  roll of up to 0.22 radians drops a corner below its edge.
const cardFrontReach = (Math.sin((0.42 * 32 * Math.PI) / 180) / 2) * 1.2;
const saplingLook = treeFields.parse({
    species: TreeSpecies.Oak,
    height: 2.5,
    fallenLeaves: false,
    collider: false,
});
const boulderLook = rockFields.parse({ size: 1.7 });
const smallRockLook = rockFields.parse({ size: 1 });

/** A whole boulder's look at `size`, or the kit's own boulder's. */
const readRockLook = (size?: number) =>
    size === undefined ? boulderLook : rockFields.parse({ size });

/** How much larger than the kit's own boulder `look` stands. */
const readRockScale = (look: typeof boulderLook) =>
    look.size / boulderLook.size;
const flatGround = () => 0;
//  The debris's stump and stones stand knee-high, under the meadow's
//  grass round the stand, where a player looks for what is regrowing.
/** The depleted look's scale: a stump half again as tall, and rubble
 *  spread wide and low. */
const depletedScales: Record<GatherableKind, Vector3Tuple> = {
    [GatherableKind.Tree]: [1.25, 1.7, 1.25],
    [GatherableKind.Boulder]: [1.7, 1.2, 1.7],
};

/** A wall seam's depleted look's scale: its face as it stands. */
const unitScale: Vector3Tuple = [1, 1, 1];

//  Stardew Valley's and Dinkum's broken rock leaves a few low stones round
//  a split slab, not a rock's dome: a broad flat slab where the boulder
//  stood, its fresh face up, and shards strewn round it.
/** The rubble's pieces before `depletedScales`: the slab's half extents,
 *  and each shard's range of reach from the middle and half extents. */
const rubbleShape = {
    slab: [0.24, 0.07, 0.19] as const,
    shards: 7,
    reach: [0.36, 0.56] as const,
    shardHalf: { across: [0.07, 0.13], up: [0.06, 0.1] } as const,
};

/** The young look's scale that draws it at its whole look's size. */
const youngScales: Record<GatherableKind, number> = {
    [GatherableKind.Tree]: treeLook.height / saplingLook.height,
    [GatherableKind.Boulder]: boulderLook.size / smallRockLook.size,
};

//  Stardew Valley's and Sun Haven's ore nodes vanish when mined, but a
//  seam here is a face of the wall, so the face stays and its ore goes:
//  worked out, it stands bare, and its lumps come back where they stood.
//  A lump is 0.1 to 0.22 m across, which shrunk reads as grit from the
//  play camera, so a regrowing face shows a third of its lumps whole.
/** The share of a wall seam's lumps back while it regrows. */
const regrowingLumpShare = 1 / 3;

/** A wall seam's looks: the `ore-seam`'s face with its lumps of `ore`
 *  whole, the same face bare once worked out, and a third of the whole
 *  face's lumps, in their places, while it regrows, each as the seam
 *  turned by `yawRadians` shows them to the camera. */
export function shapeWallSeam(ore: OreLook, seed: number, yawRadians = 0) {
    const fields = oreSeamFields.parse({ ore });
    const shape = (lumpShare: number) =>
        shapeOreSeam({
            fields,
            seed,
            readGroundHeight: flatGround,
            lumpShare,
            yawRadians,
        });
    return {
        whole: shape(1),
        regrowing: shape(regrowingLumpShare),
        depleted: shape(0),
    };
}

//  Forager's Crystal Cave mines its crystals where they grow, and
//  Stardew Valley's gem nodes stand in the rock beside its ore; the cave's
//  amethyst cluster and its ore vein are pieces set into the wall as a
//  seam is, so a gatherable draws them there too.
/** A piece set into a cave's wall that a gatherable draws in place of an
 *  ore seam's face, named as its map object: a glowing amethyst cluster,
 *  or a room's ore vein. */
export enum WallFace {
    AmethystCluster = "amethyst-cluster",
    OreVein = "ore-vein",
}

/** An amethyst cluster set into a cave's wall, at its size and colour. */
export interface AmethystClusterFace {
    wallFace: WallFace.AmethystCluster | `${WallFace.AmethystCluster}`;
    /** Metres from the floor to its tallest crystal's tip whole, as the
     *  `amethyst-cluster` object's `size`, from 0.5 to 1.8.
     *  @defaultValue `1.1` */
    size?: number;
    /** The colour of its glow and its light, as the object's.
     *  @defaultValue `"#9a48ff"` */
    lightColor?: string;
    width?: never;
    height?: never;
}

/** A room's ore vein set into a cave's wall, at its size. */
export interface OreVeinFace {
    wallFace: WallFace.OreVein | `${WallFace.OreVein}`;
    /** Metres across its face, as the `ore-vein` object's `width`, from
     *  1.5 to 5.
     *  @defaultValue `3` */
    width?: number;
    /** Metres from the floor to its face's top, from 1.2 to 3.5.
     *  @defaultValue `2.2` */
    height?: number;
    size?: never;
    lightColor?: never;
}

/** A piece a gatherable draws set into a cave's wall. */
export type WallFaceShape = AmethystClusterFace | OreVeinFace;

/** A wall face's look, its object's fields checked. */
type WallFaceLook =
    | {
          wallFace: WallFace.AmethystCluster;
          fields: ReturnType<typeof amethystClusterFields.parse>;
      }
    | {
          wallFace: WallFace.OreVein;
          fields: ReturnType<typeof oreVeinFields.parse>;
      };

/** A cluster's whole size unless set, and its size regrowing and worked
 *  down to its stubs, as shares of whole. */
const clusterWholeSize = 1.1;
const clusterShares = { regrowing: 0.75 / 1.1, depleted: 0.5 / 1.1 };

/** `shape`'s look, its fields checked as its map object checks them: a
 *  size out of range, or a face no `WallFace` names, such as one from a
 *  game's data, throws naming it. */
function readWallFaceLook(shape: WallFaceShape): WallFaceLook {
    switch (shape.wallFace) {
        case WallFace.AmethystCluster:
            return {
                wallFace: WallFace.AmethystCluster,
                fields: amethystClusterFields.parse({
                    size: shape.size ?? clusterWholeSize,
                    lightColor: shape.lightColor,
                }),
            };
        case WallFace.OreVein:
            return {
                wallFace: WallFace.OreVein,
                fields: oreVeinFields.parse({
                    width: shape.width,
                    height: shape.height,
                }),
            };
        default:
            throw new Error(
                `A gatherable's wallFace is ${JSON.stringify(shape satisfies never)}, which no WallFace names: give "amethyst-cluster" or "ore-vein".`,
            );
    }
}

/** A wall face's looks: a cluster whole, its crystals smaller while they
 *  regrow, and stubs once worked out, or the vein whole and spent. */
export function shapeWallFace(shape: WallFaceShape, seed: number) {
    return shapeWallFaceLook(readWallFaceLook(shape), seed);
}

function shapeWallFaceLook(look: WallFaceLook, seed: number) {
    if (look.wallFace === WallFace.AmethystCluster) {
        const { size, lightColor } = look.fields;
        const shape = (share: number) =>
            shapeAmethystCluster({
                fields: { size: size * share, lightColor },
                seed,
                readGroundHeight: flatGround,
            });
        return {
            whole: shape(1),
            regrowing: shape(clusterShares.regrowing),
            depleted: shape(clusterShares.depleted),
        };
    }
    const shape = (spent: boolean) =>
        shapeOreVein({
            fields: { ...look.fields, spent },
            seed,
            readGroundHeight: flatGround,
        });
    const whole = shape(false);
    return { whole, regrowing: whole, depleted: shape(true) };
}

/** Metres a vein's collider stands out from its wall. */
const veinColliderDepth = 0.05;

/** What a wall face stands in the way with, from its foot: the foot of a
 *  cluster, or a skin on the vein's wall, each its full height. */
function measureWallFaceCollider(look: WallFaceLook): ColliderOptions {
    //  Each stands at the crystals' feet, against the wall, so a room's
    //  ledge a metre deep keeps its width past a cluster, as past the
    //  vein; the leaning tips stand over it.
    if (look.wallFace === WallFace.AmethystCluster) {
        const { size } = look.fields;
        return {
            shape: box({ size: [size * 0.9, size, size * 0.3] }),
            offset: [0, size / 2, size * 0.15],
        };
    }
    //  A skin on the wall's line, not the face's depth: a vein stands
    //  over a room's walkway, such as a ledge a metre deep, which keeps
    //  its whole width, and the farmer works it from against its face.
    const { width, height } = look.fields;
    const depth = veinColliderDepth;
    return {
        shape: box({ size: [width, height, depth] }),
        offset: [0, height / 2, depth / 2],
    };
}

/** The beats of a swing, in seconds from the press: the blow lands as the
 *  swinger's clip shows its strike, and the swing ends with its
 *  recovery. */
export const swingBeats = {
    landSeconds: swingFrameSeconds.raise,
    swingSeconds:
        swingFrameSeconds.raise +
        swingFrameSeconds.strike +
        swingFrameSeconds.recover,
};

/** Seconds a felled tree takes to fall, and to sink away once down. */
const fallBeats = { fallSeconds: 0.75, sinkSeconds: 0.35 };

/** The height of a felled tree's stump's sawn top, as it stands drawn. */
export const measureStumpTop = (seed: number) =>
    measureStump(seed).height * depletedScales[GatherableKind.Tree][1];

/** What `poseFallingTrunk` takes: how far down the top is, from 0
 *  standing to 1 down, the yaw it falls along, its cut on the stump's
 *  top, the whole tree's height, and how far it has sunk away once down,
 *  from 0 to 1. */
export interface FallingTrunkPoseOptions {
    tip: number;
    yawRadians: number;
    hingeHeight: number;
    height: number;
    /** @defaultValue `0` */
    sink?: number;
}

const trunkFoot = new Vector3();

/** Poses a felled tree's top, as `shapeTreeTop` cuts it, `tip` of the
 *  way down, hinged at its cut on the stump's top as Stardew Valley's
 *  trunk falls off the stump it leaves: the cut stays on the stump, which
 *  never moves, until the top lies down with its crown on the ground. */
export function poseFallingTrunk(
    trunk: Object3D,
    { tip, yawRadians, hingeHeight, height, sink = 0 }: FallingTrunkPoseOptions,
) {
    const down = Math.acos(
        Math.cos((Math.PI / 2) * 0.96) - hingeHeight / (height - hingeHeight),
    );
    trunk.rotation.set(0, yawRadians, 0, "YXZ");
    //  Eased in, as a falling trunk speeds.
    trunk.rotateX(down * tip * tip);
    //  Down, it shrinks toward its middle as it sinks, so it goes into the
    //  ground where it lies rather than onto the stump's top: the middle
    //  stays where the turn about the cut puts it.
    const scale = 1 - 0.6 * sink;
    trunk.scale.setScalar(scale);
    trunkFoot
        .set(0, (height - hingeHeight) / 2, 0)
        .applyQuaternion(trunk.quaternion);
    trunk.position.set(0, hingeHeight, 0).add(trunkFoot);
    trunkFoot
        .set(0, (scale * (height + hingeHeight)) / 2, 0)
        .applyQuaternion(trunk.quaternion);
    trunk.position.sub(trunkFoot);
    trunk.position.y -= (hingeHeight + 0.6) * sink;
}

/** The seconds from a last swing's press until what it gave flies: the
 *  tree's landing, or the boulder's split. */
export const gatherableGiveSeconds: Record<GatherableKind, number> = {
    [GatherableKind.Tree]: swingBeats.landSeconds + fallBeats.fallSeconds,
    [GatherableKind.Boulder]: swingBeats.landSeconds,
};

/** The shares of its whole size a sapling or a small rock grows through
 *  while it regrows, and the overshoot of its pop back to whole. */
const growth = { from: 0.4, to: 0.85, popSeconds: 0.35, overshoot: 0.08 };

//  Stardew Valley and Animal Crossing swap a tree's sprite at each stage.
//  Here one oak grows through every stage, so nothing snaps: its height
//  rises through each stage's share of the whole, and its trunk and crown
//  widen slower than it rises, slender as a sapling and filling as it
//  grows, while its leaf cards fill in from the top.
/** The share of the whole tree's height a planted tree stands at the
 *  start of each stage, and at the end of the last. */
const plantedHeights: Record<TreeGrowth, number> = {
    [TreeGrowth.Sprout]: 0.12,
    [TreeGrowth.Sapling]: 0.3,
    [TreeGrowth.Young]: 0.6,
};

/** The share of its leaf cards a planted tree shows at its least, and
 *  the cards it adds at a time as it grows. */
const plantedCards = { least: 0.12, step: 2 };

/** A sprout card's metres across at its stage's end, the share of its
 *  size it rises from, and the share of the sapling stage over which it
 *  shrinks away as the oak grows in its place. */
const sproutLook = { metres: 0.75, from: 0.55, blendShare: 0.2 };

/** A growing planted tree's height, as a share of the whole tree's, from
 *  its stage and the share of that stage it has grown. */
function measurePlantedHeight(stage: TreeGrowth, share: number) {
    const stages = Object.values(TreeGrowth);
    const next = stages[stages.indexOf(stage) + 1];
    const to = next ? plantedHeights[next] : 1;
    return plantedHeights[stage] + (to - plantedHeights[stage]) * share;
}

/** The share of its height a growing tree's trunk and crown stand
 *  across: half as a sprout, whole once grown. */
const measurePlantedWidth = (height: number) => height * (0.5 + 0.5 * height);

/** The share of a felled planted tree's stump wait after which it sinks
 *  away, so the spot stands clear as the wait ends. */
const stumpSinkShare = 0.6;

/** A planted tree's empty spot: a mound of turned soil and a stake with
 *  a board beside it, the place a player plants, as a garden row's
 *  marker. */
function shapeSpot() {
    const builder = createMeshBuilder();
    builder.addRings(tilledSoil, {
        rings: [
            { center: [0, -0.02, 0], radius: 0.62, shade: 0.8 },
            { center: [0, 0.07, 0], radius: 0.48 },
            { center: [0, 0.13, 0], radius: 0.24, shade: 1.1 },
        ],
        sides: 9,
    });
    builder.addDisc(tilledSoil, {
        center: [0, 0.13, 0],
        normal: [0, 1, 0],
        radius: 0.24,
        sides: 9,
        shade: 1.1,
    });
    builder.addBox(trimWood, [0.5, -0.1, -0.03], [0.56, 0.62, 0.03]);
    builder.addBox(signBoard, [0.38, 0.42, 0.03], [0.68, 0.64, 0.06]);
    return builder.build();
}

const puffRadius = meleePuff.object.ps.shape.radius;
const colours = {
    wood: "#c9a173",
    leaves: "#5f9e45",
    stone: "#9aa3ad",
    dust: "#a08a6a",
    soil: "#8a5a32",
    crack: "#2e2a28",
    cutWood: "#e8c992",
    cutShadow: "#7a5434",
};

/** Metres up a trunk a notch is cut, over the meadow's grass. */
const notchHeight = 0.9;

/** The stones a split boulder throws, and the rubble it leaves. */
const bitCount = 8;

/** The chips and leaves a blow throws, each blow's own. */
const blowBits = { chips: 5, leaves: 6, seconds: 0.7 };

/** One swing playing: when it started on this page, the way from the
 *  gatherable to the swinger, the yaw of the side its blow lands on,
 *  whether it was the last, and the swings taken with it. */
interface Swing {
    seconds: number;
    /** Flat on the ground, from the gatherable toward the swinger. */
    towardX: number;
    towardZ: number;
    markYawRadians: number;
    isLast: boolean;
    isLanded: boolean;
    hits: number;
}

//  The farmer is a sprite standing upright, so a mark on the side it
//  faces hides behind it from a camera behind a farmer facing into the
//  screen, and one on the trunk's far side hides behind the trunk: the
//  blow lands turned toward the side the camera sees.
/** How the blow's side turns from the swinger's: toward the camera by a
 *  share of the way to the gatherable, or, past `frontShare` of that way
 *  toward the camera, where the swinger stands before the trunk, to the
 *  screen's right of the swinger, where the sprite hides none. */
const blowSide = { toCamera: 1.2, right: 1.6, frontShare: 0.5 };

//  Stardew Valley's tree sways on each axe hit and Animal Crossing's
//  shakes its crown: the tree here tips away from the blow and rings
//  back, the crown swinging furthest as it stands on its foot.
/** A hit tree's or boulder's shake: its first tip in radians, its rings
 *  a second, and the seconds it decays over. */
const shakes: Record<
    GatherableKind,
    { radians: number; frequency: number; seconds: number }
> = {
    [GatherableKind.Tree]: { radians: 0.045, frequency: 5, seconds: 0.55 },
    [GatherableKind.Boulder]: { radians: 0.02, frequency: 9, seconds: 0.25 },
};

/** A blow's chips and leaves in the air: the seconds since it landed,
 *  the yaw of the side it landed on, and the swings taken with it, which
 *  set how many leaves shake loose. */
interface BlowShown {
    seconds: number;
    yawRadians: number;
    hits: number;
}

//  A player's swings, about two a second, overlap two blows' chips, but
//  in a room every player near a source swings at it, so the slots grow
//  with the blows in the air.
/** The blows whose chips a gatherable starts with room for at once. */
const firstBlowSlots = 2;

/** One chip's or leaf's throw, as shares the view scales: its turn off
 *  the blow's way, its rise and its spin. */
interface BlowPiece {
    id: number;
    spread: number;
    rise: number;
    spin: number;
}

/** The chips and leaves a blow throws, seeded so each source throws its
 *  own. */
function readBlowPieces(seed: number) {
    const random = createSeededRandom(seed + 11);
    const piece = (id: number): BlowPiece => ({
        id,
        spread: (random() - 0.5) * 2,
        rise: random(),
        spin: (random() - 0.5) * 2,
    });
    return {
        chips: Array.from({ length: blowBits.chips }, (_, id) => piece(id)),
        leaves: Array.from({ length: blowBits.leaves }, (_, id) => piece(id)),
    };
}

/** What `moveBlowPieces` reads and moves. */
interface MoveBlowPiecesOptions {
    blows: Group;
    shown: BlowShown[];
    pieces: ReturnType<typeof readBlowPieces>;
    deltaSeconds: number;
    camera: Camera;
    isTree: boolean;
    /** Metres from its middle its blow lands at. */
    reach: number;
    crownHeight: number;
}

/** Metres from a source's middle its blow lands at: a trunk's bark, a
 *  boulder's face. */
const blowReach: Record<GatherableKind, number> = {
    [GatherableKind.Tree]: 0.3,
    [GatherableKind.Boulder]: 0.8,
};

//  Stardew Valley's chopped tree drops one to five leaves a hit and
//  throws wood chips from the blow, and its boulder two to four stones.
//  Chips fly out of the blow toward the swinger's side and fall under
//  gravity; a tree's leaves shake loose from the crown and flutter down.
/** Flies each blow's chips and leaves, and hides a blow's once they
 *  land. */
function moveBlowPieces({
    blows,
    shown,
    pieces,
    deltaSeconds,
    camera,
    isTree,
    reach: radius,
    crownHeight,
}: MoveBlowPiecesOptions) {
    const height = isTree ? notchHeight : 0.7;
    shown.forEach((blow, slot) => {
        const group = blows.children[slot];
        if (!group) return;
        blow.seconds += deltaSeconds;
        const time = blow.seconds;
        group.visible = time < blowBits.seconds;
        if (!group.visible) return;
        const outX = -Math.sin(blow.yawRadians);
        const outZ = -Math.cos(blow.yawRadians);
        const fade = Math.max(0, 1 - Math.max(0, time - 0.45) / 0.25);
        //  Two to five leaves shake loose a blow.
        const leaves = isTree ? 2 + ((blow.hits * 3) % 4) : 0;
        group.children.forEach((child, index) => {
            const isChip = index < pieces.chips.length;
            const leaf = index - pieces.chips.length;
            const each = isChip ? pieces.chips[index] : pieces.leaves[leaf];
            if (!each) return;
            child.visible = isChip || leaf < leaves;
            const turn = each.spread * 0.9;
            const wayX = outX * Math.cos(turn) - outZ * Math.sin(turn);
            const wayZ = outX * Math.sin(turn) + outZ * Math.cos(turn);
            if (isChip) {
                const out = radius + (1.6 + each.rise * 1.2) * time;
                const up = 2.2 + each.rise * 1.6;
                child.position.set(
                    wayX * out,
                    Math.max(0.05, height + up * time - 4.9 * time * time),
                    wayZ * out,
                );
                child.rotation.set(time * 14 * each.spin, time * 9, time * 6);
                child.scale.setScalar((isTree ? 0.55 : 0.4) * fade);
                return;
            }
            const drift = (0.5 + each.rise * 0.6) * (0.6 + time);
            child.position.set(
                wayX * drift + Math.sin(time * 9 + each.spin * 3) * 0.12,
                crownHeight + each.spread * 0.4 - 1.3 * time,
                wayZ * drift,
            );
            child.quaternion.copy(camera.quaternion);
            child.rotateZ(time * 6 * each.spin + each.spread);
            child.scale.setScalar(fade);
        });
    });
}

//  Written in place each frame.
const screenRight = new Vector3();
const shakeAxis = new Vector3();
const shakeTurn = new Quaternion();

/** The marks shown: the share of its swings taken since it last stood
 *  whole, 1 for the last, and the yaw of the side they landed on. */
interface ShownMarks {
    share: number;
    yawRadians: number;
}

/** What `Marks` takes: the kind and seed of its gatherable, and the
 *  marks shown, which each swing's landing writes. */
interface MarksProps {
    kind: GatherableKind;
    seed: number;
    shown: RefObject<ShownMarks>;
    /** The tree it marks, whose trunk a notch cuts into. */
    tree: typeof treeLook;
    /** Metres out from the wall the face of the wall seam it cracks
     *  stands, or none where it marks a boulder or a tree. */
    seamFace: number | undefined;
}

//  Minecraft cracks a block in ten stages and Valheim splinters a felled
//  trunk; a notch here opens taller and creeps further round the trunk
//  each swing, so its edges show past a farmer who stands before it and
//  the trunk alone says how far it is cut, and the last goes round it as
//  it falls. Its upper face is the shadowed slope of the cut, its lower
//  the pale floor the sun finds, drawn on the bark the camera sees.
/** A notch's arc round the trunk in radians and its height in metres, at
 *  its first swing's share and as the last swing nears. */
const notch = {
    arc: { from: 1.3, to: 4.7 },
    height: { from: 0.14, to: 0.48 },
    /** The share of its height the shadowed upper face takes. */
    upperShare: 0.55,
    /** Its faces' radius against the trunk's, just over the bark. */
    bark: 1.06,
    /** The share of its own colour the pale floor glows by. */
    glow: 0.25,
};

/** A notch's arc round the trunk in radians and its height in metres at
 *  `share` of the swings that fell it, and whether it goes through, as
 *  the last swing's does. A trunk shows how many swings it has taken by
 *  it alone, so each swing's notch is wider and taller than the last. */
export function measureNotch(share: number) {
    const isThrough = share >= 1;
    return {
        arc: isThrough
            ? Math.PI * 2
            : notch.arc.from + (notch.arc.to - notch.arc.from) * share,
        height:
            notch.height.from +
            (notch.height.to - notch.height.from) * Math.min(share, 1),
        isThrough,
    };
}

/** The columns round a whole ring of a notch's face. */
const notchSegments = 32;

/** A notch face's strip: a column of two vertices each segment's edge
 *  round a whole ring, which \`writeNotchFace\` writes the arc's share of. */
function createNotchFace() {
    const columns = notchSegments + 1;
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(columns * 2 * 3), 3),
    );
    geometry.setAttribute(
        "normal",
        new BufferAttribute(new Float32Array(columns * 2 * 3), 3),
    );
    const index: number[] = [];
    for (let column = 0; column < notchSegments; column += 1) {
        const [a, b, c, d] = [
            column * 2,
            column * 2 + 1,
            column * 2 + 2,
            column * 2 + 3,
        ];
        index.push(a, c, b, b, c, d);
    }
    geometry.setIndex(index);
    return geometry;
}

/** What \`writeNotchFace\` writes: the bark's radius, the arc round it, the
 *  height of the crease the face runs from and of its edge on the bark,
 *  and whether it tapers to points at the arc's ends, as a notch seen
 *  from outside does where the cut grows shallow. */
interface NotchFaceOptions {
    radius: number;
    arc: number;
    from: number;
    to: number;
    isTapered: boolean;
}

/** Writes a notch face on the bark round \`arc\`, centred on −z: the upper
 *  face turned down into its own shadow, the lower turned up to the sun,
 *  so the cut reads as a wedge in the trunk's light. */
function writeNotchFace(
    geometry: BufferGeometry,
    { radius, arc, from, to, isTapered }: NotchFaceOptions,
) {
    const segments = Math.max(
        1,
        Math.round((arc / (Math.PI * 2)) * notchSegments),
    );
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const tilt = Math.sign(to - from);
    for (let column = 0; column <= segments; column += 1) {
        const share = column / segments;
        const angle = Math.PI + (share - 0.5) * arc;
        const [outX, outZ] = [Math.sin(angle), Math.cos(angle)];
        const taper = isTapered ? Math.sin(Math.PI * share) ** 0.6 : 1;
        const edge = from + (to - from) * taper;
        position.setXYZ(column * 2, outX * radius, from, outZ * radius);
        position.setXYZ(column * 2 + 1, outX * radius, edge, outZ * radius);
        for (const vertex of [column * 2, column * 2 + 1])
            normal.setXYZ(vertex, outX * 0.45, -tilt * 0.9, outZ * 0.45);
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
    geometry.setDrawRange(0, segments * 6);
    geometry.computeBoundingSphere();
}

/** The marks a swing leaves: a notch cut into a trunk, or cracks across
 *  a boulder, on the side the blow landed, each swing's wider and longer,
 *  written each frame from `shown`. */
function Marks({ kind, seed, shown, tree, seamFace }: MarksProps) {
    const groupRef = useRef<Group>(null);
    const cracks = useMemo(() => {
        const random = createSeededRandom(seed + 7);
        return Array.from({ length: 7 }, (_, id) => ({
            id,
            tilt: (random() - 0.5) * 2.2,
            height: 0.3 + random() * 0.65,
            across: (random() - 0.5) * 0.8,
            length: 0.35 + random() * 0.35,
        }));
    }, [seed]);
    const radius = useMemo(
        () => measureTree(tree, seed).trunkRadius,
        [tree, seed],
    );
    const faces = useMemo(
        () => ({ upper: createNotchFace(), lower: createNotchFace() }),
        [],
    );
    const drawnShareRef = useRef(-1);
    useFrame(() => {
        const group = groupRef.current;
        if (!group) return;
        const { share, yawRadians } = shown.current;
        group.visible = share > 0;
        group.rotation.y = yawRadians;
        if (kind === GatherableKind.Boulder) {
            //  One crack more each swing, each longer as the boulder
            //  weakens, so the last few swings show it about to split.
            const shownCracks = Math.ceil(share * group.children.length);
            group.children.forEach((crack, index) => {
                crack.visible = index < shownCracks;
                crack.scale.set(0.45 + 0.55 * share, 1, 1);
            });
            return;
        }
        //  Its faces are rewritten only as a swing lands.
        if (drawnShareRef.current === share) return;
        drawnShareRef.current = share;
        const { arc, height, isThrough } = measureNotch(share);
        const upperHeight = height * notch.upperShare;
        writeNotchFace(faces.upper, {
            radius: radius * notch.bark,
            arc,
            from: notchHeight,
            to: notchHeight + upperHeight,
            isTapered: !isThrough,
        });
        writeNotchFace(faces.lower, {
            radius: radius * notch.bark,
            arc,
            from: notchHeight,
            to: notchHeight - (height - upperHeight),
            isTapered: !isThrough,
        });
    });
    if (kind === GatherableKind.Tree)
        return (
            <group ref={groupRef} visible={false}>
                <mesh geometry={faces.upper}>
                    <meshLambertMaterial
                        color={colours.cutShadow}
                        side={DoubleSide}
                    />
                </mesh>
                <mesh geometry={faces.lower}>
                    {/*  Fresh-cut wood stays pale in a crown's shade. */}
                    <meshLambertMaterial
                        color={colours.cutWood}
                        emissive={colours.cutWood}
                        emissiveIntensity={notch.glow}
                        side={DoubleSide}
                    />
                </mesh>
            </group>
        );
    const reach =
        seamFace !== undefined
            ? seamFace + 0.02
            : 0.62 * (boulderLook.size / 1.4) * 0.92;
    return (
        <group ref={groupRef} visible={false}>
            {cracks.map((crack) => (
                <mesh
                    key={crack.id}
                    position={[crack.across, crack.height, -reach]}
                    rotation={[0, 0, crack.tilt]}
                >
                    <boxGeometry args={[crack.length, 0.045, 0.07]} />
                    <meshLambertMaterial color={colours.crack} />
                </mesh>
            ))}
        </group>
    );
}

/** A gatherable's looks in each state, its swings, its fall or split,
 *  and its regrowth, mounted in its entity. */
/** What `GatherableView` takes: its kind, its seed, and whether it is a
 *  planted tree. */
interface GatherableViewProps {
    kind: GatherableKind;
    seed: number;
    isPlanted: boolean;
    seeThrough: boolean;
    /** Whether a tree's trunk shows its swings as a notch. */
    hasNotch: boolean;
    seam: boolean;
    /** Whether a boulder on the floor is drawn as a geode. */
    geode: boolean;
    /** The ore of a boulder drawn as a wall seam, or none. */
    ore: OreLook | undefined;
    /** The piece of a boulder drawn set into the wall, or none. */
    face: WallFaceLook | undefined;
    /** The whole boulder's look. */
    rockLook: typeof boulderLook;
    /** The yaw the entity stands turned by, which a wall seam's dust
     *  flies out along. */
    yawRadians: number;
}

/** The top a boulder or a wall seam has: none, since only a tree falls. */
const noTop = { parts: [], cutRadius: 0 };

/** A see-through tree's marks on its crown and its wood. */
const seeThroughMarks = { decoration: true, seeThrough: true } as const;

function GatherableView({
    kind,
    seed,
    isPlanted,
    seeThrough,
    hasNotch,
    seam,
    geode,
    ore,
    face,
    rockLook,
    yawRadians,
}: GatherableViewProps) {
    const entity = useEntity();
    const lampRef = useRef<PointLightObject>(null);
    const state = useMachineState(GatherableMachine, entity);
    const particles = useParticles();
    const writer = useViewWriter();
    const [play, sounds] = useOneShots();
    const wholeRef = useRef<Group>(null);
    const standingRef = useRef<Group>(null);
    const topRef = useRef<Group>(null);
    const depletedRef = useRef<Group>(null);
    const youngRef = useRef<Group>(null);
    const bitsRef = useRef<Group>(null);
    const blowsRef = useRef<Group>(null);
    const spotRef = useRef<Group>(null);
    const sproutRef = useRef<Group>(null);
    const swingsRef = useRef<Swing[]>([]);
    //  A growing planted tree's leaf cards, the first so many; all of
    //  them once grown.
    const [cardCount, setCardCount] = useState<number | null>(null);
    const cardCountRef = useRef<number | null>(null);
    //  The marks shown: they follow a swing's landing, not its press, and
    //  a gatherable a save brought back mid-chop shows its swings taken.
    const mounted = useTrait(entity, GatherableTrait);
    const marksRef = useRef<ShownMarks>({
        share: mounted ? mounted.hits / mounted.hitsToDeplete : 0,
        yawRadians: Math.PI,
    });
    //  The blows whose chips and leaves fly, by their slot, the seconds
    //  since each landed, and where its chips fly from and toward.
    const [blowSlots, setBlowSlots] = useState(firstBlowSlots);
    const blowsShownRef = useRef<BlowShown[]>(
        Array.from({ length: firstBlowSlots }, () => ({
            seconds: Infinity,
            yawRadians: 0,
            hits: 0,
        })),
    );
    const fallRef = useRef<{ seconds: number; yawRadians: number } | null>(
        null,
    );
    const popRef = useRef<number | null>(null);
    const previousRef = useRef<GatherableState | undefined>(state);
    const isTree = kind === GatherableKind.Tree;
    const isWallSeam = !isTree && (ore !== undefined || face !== undefined);
    //  Metres out from the wall a wall seam's face stands, its chips
    //  flying from a little past it.
    const seamFace =
        ore === undefined
            ? oreSeamProportions.face
            : measureOreSeamFace(yawRadians);
    const wallSeamReach = seamFace + 0.1;
    //  A floor boulder of another size marks, splits and regrows at its
    //  own size: the kit's looks are drawn for its own boulder's.
    const rockScale = isTree || isWallSeam ? 1 : readRockScale(rockLook);
    const crownMarks = seeThrough ? seeThroughMarks : {};
    const wholeLook = isPlanted ? plantedTreeLook : treeLook;
    const youngScale = geode ? 1 : youngScales[kind] * rockScale;
    const texture = seam ? oreStone : undefined;
    const looks = useMemo(() => {
        if (isTree) {
            const measured = measureTree(wholeLook, seed);
            const young = measureTree(saplingLook, seed);
            return {
                whole: shapeTree({
                    fields: wholeLook,
                    seed,
                    readGroundHeight: flatGround,
                }),
                //  Stardew Valley fades a crown over the farmer; a crown here
                //  conceals unless the game makes it see-through. A planted
                //  tree's 2.5 m cards hang to the knee of a farmer on the
                //  trunk's east-west line, so it leaves out each card whose
                //  leaning lower edge reaches the camera's side of that
                //  line. Each faces the camera, so the rest keep the
                //  outline.
                //  ponytail: the camera's rest yaw, as `walkToLineUp` reads.
                //  A see-through tree draws them all: its window clears
                //  them round the swinger at any yaw.
                cards:
                    isPlanted && !seeThrough
                        ? measured.cards.filter(
                              ({ position, size = 2 }) =>
                                  position[2] + size * cardFrontReach < 0,
                          )
                        : measured.cards,
                young: shapeTree({
                    fields: saplingLook,
                    seed,
                    readGroundHeight: flatGround,
                }),
                youngCards: young.cards,
                depleted: shapeStump(seed),
                //  What falls on the last swing: the wood above the
                //  stump's top, so the stump stands still under it.
                top: shapeTreeTop({
                    fields: wholeLook,
                    seed,
                    cutHeight: measureStumpTop(seed),
                }),
            };
        }
        const wall =
            face !== undefined
                ? shapeWallFaceLook(face, seed)
                : ore !== undefined
                  ? shapeWallSeam(ore, seed, yawRadians)
                  : null;
        if (wall) {
            const { whole, regrowing, depleted } = wall;
            return {
                whole,
                cards: [],
                young: regrowing,
                youngCards: [],
                depleted,
                top: noTop,
            };
        }
        if (geode) {
            const { whole, open } = shapeGeode({ fields: rockLook, seed });
            return {
                whole,
                cards: [],
                young: whole,
                youngCards: [],
                depleted: open,
                top: noTop,
            };
        }
        const rubble = createMeshBuilder();
        const random = createSeededRandom(seed + 3);
        addStone(
            rubble,
            {
                center: [0, 0, 0],
                halfExtents: rubbleShape.slab,
                yawRadians: random() * Math.PI,
                seed: Math.floor(random() * 10_000),
            },
            { flat: true, topTexture: splitStone },
        );
        const { shards, reach, shardHalf } = rubbleShape;
        for (let index = 0; index < shards; index += 1) {
            const angle = (index / shards) * Math.PI * 2 + random() * 0.6;
            const out = drawBetween(random, ...reach);
            const across = drawBetween(random, ...shardHalf.across);
            addStone(
                rubble,
                {
                    center: [Math.cos(angle) * out, 0, Math.sin(angle) * out],
                    halfExtents: [
                        across,
                        drawBetween(random, ...shardHalf.up),
                        across * 0.8,
                    ],
                    yawRadians: random() * Math.PI,
                    seed: Math.floor(random() * 10_000),
                },
                { flat: true, topTexture: splitStone },
            );
        }
        return {
            whole: shapeRock({ fields: rockLook, seed, texture }),
            cards: [],
            young: shapeRock({ fields: smallRockLook, seed, texture }),
            youngCards: [],
            depleted: rubble.build(),
            top: noTop,
        };
    }, [
        isTree,
        isPlanted,
        seeThrough,
        wholeLook,
        seed,
        texture,
        geode,
        ore,
        face,
        rockLook,
        yawRadians,
    ]);
    //  A tree's stump stands as wide as its trunk where the top is cut
    //  from it, so nothing changes width as the top falls away.
    const depletedScale = useMemo((): Vector3Tuple => {
        if (isWallSeam || geode) return unitScale;
        const [across, up] = depletedScales[kind];
        const width = isTree
            ? looks.top.cutRadius / measureStump(seed).radius
            : across * rockScale;
        return [width, up * rockScale, width];
    }, [isWallSeam, geode, isTree, kind, rockScale, looks.top, seed]);
    const bitParts = useMemo(() => shapeBit(DebrisKind.Rock, seed), [seed]);
    const chipParts = useMemo(
        () =>
            geode
                ? shapeGeodeChip()
                : shapeBit(isTree ? DebrisKind.Stump : DebrisKind.Rock, seed),
        [geode, isTree, seed],
    );
    //  The crystal's mask glows white in a mesh with no glow of its own.
    const readCrystalGlow = (texture: PixelTexture) =>
        geode && texture === amethystCrystal ? { glow: geodeGlow } : undefined;
    const blowPieces = useMemo(() => readBlowPieces(seed), [seed]);
    const spotParts = useMemo(() => shapeSpot(), []);
    const shownCards = useMemo(
        () =>
            cardCount === null ? looks.cards : looks.cards.slice(0, cardCount),
        [looks.cards, cardCount],
    );
    const directions = useMemo(() => {
        const random = createSeededRandom(seed + 1);
        return Array.from({ length: bitCount }, (_, index) => {
            const angle = (index / bitCount) * Math.PI * 2 + random() * 0.6;
            return [Math.cos(angle), 2.6 + random() * 1.6, Math.sin(angle)];
        });
    }, [seed]);
    const { map } = usePixelTexture(leafCard);
    const { map: sproutMap } = usePixelTexture(sproutCard);
    const camera = useThree((three) => three.camera);

    //  A seed set in the soil thuds, as a sown row does.
    useEvent(GatherablePlantedEvent, () => play(treePlant, [0, 0.15, 0]), {
        entity,
    });
    useEvent(GatherableHitEvent, ({ entity: hit, record }) => {
        if (hit !== entity) return;
        const at = readTrait(entity, TransformTrait)?.position;
        const from =
            record.by && readTrait(record.by, TransformTrait)?.position;
        if (!at || !from) return;
        //  Toward the swinger from the gatherable, flat, and the screen's
        //  right on the ground.
        const [x, z] = [from.x - at.x, from.z - at.z];
        const reach = Math.hypot(x, z) || 1;
        const [toX, toZ] = [x / reach, z / reach];
        screenRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
        const flat = Math.hypot(screenRight.x, screenRight.z) || 1;
        const [rightX, rightZ] = [screenRight.x / flat, screenRight.z / flat];
        //  Toward the camera on the ground: the screen's down.
        const [backX, backZ] = [-rightZ, rightX];
        const isBefore = toX * backX + toZ * backZ > blowSide.frontShare;
        const [blowX, blowZ] = isBefore
            ? [toX + blowSide.right * rightX, toZ + blowSide.right * rightZ]
            : [
                  toX + blowSide.toCamera * backX,
                  toZ + blowSide.toCamera * backZ,
              ];
        swingsRef.current.push({
            seconds: 0,
            towardX: toX,
            towardZ: toZ,
            //  A yaw turns a group's −z to (−sin, −cos) of it. A wall
            //  seam's blows land on its face, out along its own +z.
            markYawRadians: isWallSeam
                ? Math.PI
                : Math.atan2(blowX, blowZ) + Math.PI,
            isLast: record.hitsLeft === 0,
            isLanded: false,
            hits: record.hits,
        });
    });

    useFrame(({ camera }, deltaSeconds) => {
        const whole = wholeRef.current;
        const standing = standingRef.current;
        const top = topRef.current;
        const depleted = depletedRef.current;
        const young = youngRef.current;
        const bits = bitsRef.current;
        const blows = blowsRef.current;
        const spot = spotRef.current;
        if (
            !whole ||
            !standing ||
            !top ||
            !depleted ||
            !young ||
            !blows ||
            !bits ||
            !spot
        )
            return;
        const read = entity.has(GatherableTrait)
            ? GatherableMachine.read(entity)
            : null;
        if (!read) return;
        const at = readTrait(entity, TransformTrait)?.position;
        //  In the world, outside the view's groups, so a floor boulder of
        //  another size scales its height and width here.
        const puff = (colour: string, count: number, metres: number, y = 0.4) =>
            at &&
            particles.spawn(meleePuff, {
                at: { x: at.x, y: at.y + y * rockScale, z: at.z },
                color: colour,
                count,
                scale: (metres * rockScale) / puffRadius,
            });
        const value = read.value;
        const previous = previousRef.current;
        //  Regrown: it pops up to its whole size.
        if (previous === "regrowing" && value === "whole") {
            //  A wall seam's face stays set in the wall.
            if (!isWallSeam) popRef.current = 0;
            marksRef.current.share = 0;
            puff(isTree ? colours.leaves : colours.dust, 14, 0.7, 0.2);
        }
        //  A seed planted throws up its soil, a planted tree grown rustles
        //  its leaves, and a stump cleared leaves its dust.
        if (previous === "empty" && value === "sprout")
            puff(colours.soil, 12, 0.5, 0.15);
        if (previous === "young" && value === "whole") {
            marksRef.current.share = 0;
            puff(colours.leaves, 16, 1.1, 2.4);
        }
        if (previous === "felled" && value === "empty")
            puff(colours.dust, 10, 0.6, 0.1);
        previousRef.current = value;
        //  The share of its wait a state has run, 0 where it has none.
        const waited = read.waitedSeconds ?? 0;
        const waitShare =
            read.secondsLeft === undefined
                ? 0
                : waited / (waited + read.secondsLeft || 1);
        const stage = Object.values<string>(TreeGrowth).includes(value)
            ? (value as TreeGrowth)
            : null;
        const plantedHeight = stage
            ? measurePlantedHeight(stage, Math.min(waitShare, 1))
            : 1;
        const cards = looks.cards.length;
        const shown = stage
            ? Math.min(
                  cards,
                  Math.ceil(
                      (cards *
                          (plantedCards.least +
                              (1 - plantedCards.least) * plantedHeight)) /
                          plantedCards.step,
                  ) * plantedCards.step,
              )
            : null;
        if (shown !== cardCountRef.current) {
            cardCountRef.current = shown;
            setCardCount(shown);
        }

        //  Each swing lands on its own beat, as the swinger's clip shows
        //  its strike, so two quick presses land twice.
        const swings = swingsRef.current;
        const { landSeconds, swingSeconds } = swingBeats;
        const shownBlows = blowsShownRef.current;
        for (const each of swings) {
            each.seconds += deltaSeconds;
            if (each.seconds < landSeconds || each.isLanded) continue;
            each.isLanded = true;
            marksRef.current = {
                share: Math.max(
                    marksRef.current.share,
                    each.hits / read.context.hitsToDeplete,
                ),
                yawRadians: each.markYawRadians,
            };
            play(isTree ? stumpPop : rockCrack, [0, 0.6, 0]);
            if (at)
                shakeCamera(writer, {
                    strength: each.isLast ? 0.5 : 0.18,
                    at,
                });
            //  Its chips, and a tree's leaves, fly from the blow.
            //  A slot whose chips have landed, or one more.
            let blow = shownBlows.find(
                ({ seconds }) => seconds >= blowBits.seconds,
            );
            if (!blow) {
                blow = { seconds: 0, yawRadians: 0, hits: 0 };
                shownBlows.push(blow);
            }
            blow.seconds = 0;
            blow.yawRadians = each.markYawRadians;
            blow.hits = each.hits;
            //  The blow's side in the world: a wall seam's face turns by
            //  its entity's yaw.
            const dustYaw = isWallSeam
                ? Math.PI + yawRadians
                : each.markYawRadians;
            const dustReach = isWallSeam ? wallSeamReach : 0.8 * rockScale;
            if (at && !isTree)
                particles.spawn(meleePuff, {
                    at: {
                        x: at.x - Math.sin(dustYaw) * dustReach,
                        y: at.y + 0.7 * rockScale,
                        z: at.z - Math.cos(dustYaw) * dustReach,
                    },
                    color: colours.dust,
                    count: 10,
                    scale: (0.45 * rockScale) / puffRadius,
                });
            if (each.isLast && isTree)
                fallRef.current = {
                    seconds: 0,
                    //  Away from the swinger, as Stardew's tree falls.
                    yawRadians:
                        Math.atan2(each.towardX, each.towardZ) + Math.PI,
                };
            if (each.isLast && !isTree) {
                puff(colours.stone, 24, 0.9);
                puff(colours.dust, 12, 0.6, 0.2);
            }
        }
        while (swings.length > 0 && swings[0].seconds >= swingSeconds + 0.6)
            swings.shift();
        if (shownBlows.length !== blowSlots) setBlowSlots(shownBlows.length);
        moveBlowPieces({
            blows,
            shown: shownBlows,
            pieces: blowPieces,
            deltaSeconds,
            camera,
            isTree,
            reach: isWallSeam ? wallSeamReach : blowReach[kind],
            crownHeight: wholeLook.height * 0.62,
        });
        const swing = swings.at(-1);
        const lastSwing = swings.find(({ isLast }) => isLast);

        //  The whole look shakes as a swing lands, falls on the last
        //  swing of a tree, and pops back once regrown.
        const fall = fallRef.current;
        const pendingLast = lastSwing !== undefined && !lastSwing.isLanded;
        whole.visible = value === "whole" || !!stage || !!fall || !!pendingLast;
        //  The blow that fells the tree cuts it: from then the top falls
        //  and the stump stands.
        standing.visible = !fall;
        top.visible = !!fall;
        whole.rotation.set(0, 0, 0);
        whole.position.set(0, 0, 0);
        whole.scale.setScalar(1);
        if (stage) {
            const width = measurePlantedWidth(plantedHeight);
            whole.scale.set(width, plantedHeight, width);
        }
        //  A sprout shows its painted card in the oak's place, which shrinks
        //  away as the sapling stage begins and the oak grows in its place.
        const sprout = sproutRef.current;
        const sproutShare =
            stage === TreeGrowth.Sprout
                ? sproutLook.from +
                  (1 - sproutLook.from) * Math.min(waitShare, 1)
                : stage === TreeGrowth.Sapling &&
                    waitShare < sproutLook.blendShare
                  ? 1 - waitShare / sproutLook.blendShare
                  : 0;
        if (sprout) {
            sprout.visible = sproutShare > 0;
            sprout.scale.setScalar(sproutShare);
            sprout.quaternion.copy(camera.quaternion);
        }
        if (stage === TreeGrowth.Sprout) whole.visible = false;
        if (stage === TreeGrowth.Sapling)
            whole.scale.multiplyScalar(1 - sproutShare);
        //  Tipped away from the latest blow, ringing back as it decays.
        if (swing?.isLanded && !swing.isLast && !isWallSeam) {
            const since = swing.seconds - swingBeats.landSeconds;
            const shake = shakes[kind];
            if (since < shake.seconds) {
                const left = 1 - since / shake.seconds;
                shakeAxis.set(-swing.towardZ, 0, swing.towardX);
                whole.quaternion.multiply(
                    shakeTurn.setFromAxisAngle(
                        shakeAxis,
                        shake.radians *
                            left *
                            left *
                            Math.cos(since * shake.frequency * Math.PI * 2),
                    ),
                );
            }
        }
        if (fall) {
            fall.seconds += deltaSeconds;
            const { fallSeconds, sinkSeconds } = fallBeats;
            const tip = Math.min(fall.seconds / fallSeconds, 1);
            const sink = Math.max(0, fall.seconds - fallSeconds);
            poseFallingTrunk(whole, {
                tip,
                yawRadians: fall.yawRadians,
                hingeHeight: measureStumpTop(seed),
                height: wholeLook.height,
                sink: Math.min(sink / sinkSeconds, 1),
            });
            if (tip >= 1 && fall.seconds - deltaSeconds < fallSeconds) {
                play(fall2, [0, 0.3, 0]);
                if (at) shakeCamera(writer, { strength: 0.6, at });
                puff(colours.leaves, 26, 1.4, 0.3);
                puff(colours.dust, 14, 0.9, 0.1);
            }
            if (sink >= sinkSeconds) fallRef.current = null;
        }
        if (popRef.current !== null) {
            popRef.current += deltaSeconds;
            const share = Math.min(popRef.current / growth.popSeconds, 1);
            whole.scale.setScalar(
                growth.to +
                    (1 - growth.to) * share +
                    growth.overshoot * Math.sin(share * Math.PI),
            );
            if (share >= 1) popRef.current = null;
        }

        depleted.visible =
            (value === "depleted" || value === "felled") && !pendingLast;
        //  A felled planted tree's stump sinks away toward its wait's end.
        const sink =
            value === "felled"
                ? Math.max(
                      0,
                      (waitShare - stumpSinkShare) / (1 - stumpSinkShare),
                  )
                : 0;
        depleted.position.y = -0.4 * sink;
        depleted.scale.set(...depletedScale).multiplyScalar(1 - 0.5 * sink);
        //  The mound and its stake while the spot stands empty, and under
        //  the tree till it outgrows its stake.
        spot.visible =
            value === "empty" || value === "sprout" || value === "sapling";
        young.visible = value === "regrowing";
        if (young.visible) {
            const share = Math.min(
                (read.waitedSeconds ?? 0) / read.context.regrowSeconds,
                1,
            );
            young.scale.setScalar(
                isWallSeam
                    ? 1
                    : (growth.from + (growth.to - growth.from) * share) *
                          youngScale,
            );
        }

        //  A split boulder's stones fly out and shrink away.
        const given =
            !isTree && lastSwing?.isLanded
                ? lastSwing.seconds - swingBeats.landSeconds
                : -1;
        //  A wall seam's face stays, so none fly from it.
        bits.visible = !isWallSeam && given >= 0 && given < 0.75;
        if (bits.visible)
            bits.children.forEach((bit, index) => {
                const [dx, up, dz] = directions[index];
                const height = Math.max(0, up * given - 4.9 * given * given);
                bit.position.set(
                    dx * 1.5 * given,
                    0.4 + height,
                    dz * 1.5 * given,
                );
                bit.rotation.set(given * 9, given * 6 * dx, given * 4);
                bit.scale.setScalar(
                    Math.max(0, 1 - Math.max(0, given - 0.45) / 0.3),
                );
            });
    });

    return (
        <group>
            <group ref={wholeRef}>
                <group ref={standingRef}>
                    {looks.whole.map(({ texture, geometry }) => (
                        <KitMesh
                            key={texture.name}
                            texture={texture}
                            geometry={geometry}
                            windBend={
                                isTree && isTreeBending(texture, wholeLook)
                            }
                            seeThrough={seeThrough}
                            {...(face?.wallFace === WallFace.AmethystCluster &&
                                texture === amethystCrystal && {
                                    glow: {
                                        color: face.fields.lightColor,
                                        ...amethystClusterProportions.glow,
                                        light: lampRef,
                                    },
                                })}
                            {...readCrystalGlow(texture)}
                        />
                    ))}
                    <group scale={rockScale} visible={hasNotch || !isTree}>
                        <Marks
                            kind={kind}
                            seed={seed}
                            shown={marksRef}
                            tree={wholeLook}
                            seamFace={isWallSeam ? seamFace : undefined}
                        />
                    </group>
                </group>
                <group ref={topRef} visible={false}>
                    {looks.top.parts.map(({ texture, geometry }) => (
                        <KitMesh
                            key={texture.name}
                            texture={texture}
                            geometry={geometry}
                            windBend
                            seeThrough={seeThrough}
                        />
                    ))}
                </group>
                {shownCards.length > 0 && (
                    <LeafCards cards={shownCards} map={map} {...crownMarks} />
                )}
            </group>
            <group ref={depletedRef} visible={false} scale={depletedScale}>
                {looks.depleted.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                        {...readCrystalGlow(texture)}
                    />
                ))}
            </group>
            <group ref={youngRef} visible={false}>
                {looks.young.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                        windBend={isTree && isTreeBending(texture, saplingLook)}
                        seeThrough={seeThrough}
                        {...readCrystalGlow(texture)}
                    />
                ))}
                {looks.youngCards.length > 0 && (
                    <LeafCards
                        cards={looks.youngCards}
                        map={map}
                        {...crownMarks}
                    />
                )}
            </group>
            <group ref={blowsRef} scale={rockScale}>
                {Array.from({ length: blowSlots }, (_, slot) => (
                    <group key={slot} visible={false}>
                        {blowPieces.chips.map((chip) => (
                            <group key={chip.id}>
                                {chipParts.map(({ texture, geometry }) => (
                                    <KitMesh
                                        key={texture.name}
                                        texture={texture}
                                        geometry={geometry}
                                        {...readCrystalGlow(texture)}
                                    />
                                ))}
                            </group>
                        ))}
                        {isTree &&
                            blowPieces.leaves.map((leaf) => (
                                <mesh key={leaf.id}>
                                    <planeGeometry args={[0.24, 0.24]} />
                                    <meshLambertMaterial
                                        map={map}
                                        alphaTest={0.5}
                                        transparent
                                        depthWrite={false}
                                        side={DoubleSide}
                                    />
                                </mesh>
                            ))}
                    </group>
                ))}
            </group>
            <group ref={sproutRef} visible={false} position-y={0.13}>
                <mesh
                    position-y={sproutLook.metres / 2}
                    scale={sproutLook.metres}
                >
                    <planeGeometry />
                    <meshLambertMaterial
                        map={sproutMap}
                        alphaTest={0.5}
                        side={DoubleSide}
                    />
                </mesh>
            </group>
            <group ref={spotRef} visible={false}>
                {spotParts.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                    />
                ))}
            </group>
            <group
                ref={bitsRef}
                name="split-stones"
                visible={false}
                scale={rockScale}
            >
                {directions.map((direction) => (
                    <group key={direction.join()}>
                        {bitParts.map(({ texture, geometry }) => (
                            <KitMesh
                                key={texture.name}
                                texture={texture}
                                geometry={geometry}
                            />
                        ))}
                    </group>
                ))}
            </group>
            {face?.wallFace === WallFace.AmethystCluster && (
                //  The crystals light the room whole or worked out, as
                //  their stubs still glow.
                <AmethystGlow
                    size={face.fields.size}
                    lightColor={face.fields.lightColor}
                    foot={0}
                    lamp={lampRef}
                />
            )}
            {sounds}
        </group>
    );
}

/** What a whole gatherable stands in the way with: its trunk, its
 *  boulder's stones, or a wall seam's face. A stump's foot or a small
 *  rock stays solid too, so a character never stands where it regrows. */
function measureGatherableCollider(
    kind: GatherableKind,
    seed: number,
    { ore, face, geode, rockLook = boulderLook }: MeasureColliderOptions = {},
): ColliderOptions[] {
    if (kind === GatherableKind.Boulder && face !== undefined)
        return [measureWallFaceCollider(face)];
    if (kind === GatherableKind.Boulder && ore !== undefined)
        return [measureOreSeamCollider(oreSeamFields.parse({ ore }), 0)];
    if (kind === GatherableKind.Boulder && geode)
        return [measureGeodeCollider({ fields: rockLook, seed })];
    if (kind === GatherableKind.Boulder)
        return measureRockCollider({ fields: rockLook, seed });
    const { radius, height } = measureStump(seed);
    return [
        {
            shape: cylinder({ radius: radius * 1.4, height: height + 1.2 }),
            offset: [0, (height + 1.2) / 2, 0],
        },
    ];
}

/** What a gatherable's collider reads besides its kind and seed. */
interface MeasureColliderOptions {
    ore?: OreLook;
    face?: WallFaceLook;
    geode?: boolean;
    rockLook?: typeof boulderLook;
}

/** What every `Gatherable` takes beside its look: its place, its rules
 *  and its prompt. */
export interface GatherableBaseProps {
    /** Its foot, on the ground. */
    position: Position;
    /** Its swings, its yield and its seconds, the game's. */
    rules: GatherableRules;
    /** Varies its shape and its turn.
     *  @defaultValue `1` */
    seed?: number;
    /** Classes on its prompt, as `InteractPrompt` merges them. */
    promptClassName?: string;
    /** Metres over its press point its prompt stands, as `InteractPrompt`'s
     *  `promptHeight` places it.
     *  @defaultValue `1.5` */
    promptHeight?: number;
    /** The picture beside its prompt's word, the item a swing gives, as
     *  `InteractPrompt`'s `image` draws it. */
    promptImage?: string;
    /** What its prompt draws in place of the key, the word and the
     *  picture while it stands whole, as `InteractPrompt`'s children
     *  draw, such as the word with a line under it naming what it gives.
     *  It reads its source with `useEntity()`. */
    promptChildren?: ReactNode;
    /** Metres from its foot a swinger reaches it from.
     *  @defaultValue `1.6` */
    radius?: number;
    //  Roblox's ProximityPrompt and `<InteractPrompt>` name the switch
    //  `enabled`; here it takes the Interact away, so the room refuses a
    //  press as the page shows none.
    /** Whether a press swings at it: false stands it as it looks, with no
     *  prompt and no press, such as a tree before the game hands out the
     *  axe.
     *  @defaultValue `true` */
    enabled?: boolean;
}

/** A gatherable tree's looks a game sets, which a planted tree takes
 *  too. */
export interface GatherableTreeProps {
    //  Off, as every option a player's eye pays for: a planted tree's
    //  crown then leaves out the cards on the camera's side of its trunk
    //  at rest yaw.
    /** Opens a window in its crown round the character the camera
     *  follows, as the `tree`'s `seeThrough` does, and a planted tree
     *  draws its whole crown. Only for a tree that hides nobody, such as
     *  a game played alone: it marks the tree decoration.
     *  @defaultValue `false` */
    seeThrough?: boolean;
    /** Cuts a notch of pale wood into its trunk at each swing, growing
     *  round it until the last swing goes through, so the trunk shows the
     *  swings taken. Off, a swing shows only its shake and its chips.
     *  @defaultValue `true` */
    notch?: boolean;
}

/** A tree, turned by its seed. */
export interface TreeLookProps extends GatherableTreeProps {
    kind: GatherableKind.Tree | `${GatherableKind.Tree}`;
    seam?: never;
    geode?: never;
    rockSize?: never;
    ore?: never;
    wallFace?: never;
    yawRadians?: never;
}

/** A boulder standing whole on the floor, turned by its seed: plain, an
 *  ore seam or a geode, never two at once. */
export type RockLookProps = RockShapeLook & (SeamLook | GeodeLook);

interface SeamLook {
    /** Draws its stones as an ore seam, crossed by veins of ore, as
     *  Stardew Valley's ore node stands apart from its stones.
     *  @defaultValue `false` */
    seam?: boolean;
    geode?: false;
}

interface GeodeLook {
    /** Draws it as a geode, a rounded stone broken open on its +z side,
     *  which the kit's camera faces, over glowing amethyst, as Stardew
     *  Valley's geode node stands apart from its ore. Its swings throw
     *  crystal chips, and its last splits it, where it lies open till it
     *  regrows.
     *  @defaultValue `false` */
    geode?: boolean;
    seam?: false;
}

/** What every boulder on the floor takes beside its look. */
interface RockShapeLook {
    kind: GatherableKind.Boulder | `${GatherableKind.Boulder}`;
    /** Metres across its main stone whole, as the `rock` object's `size`,
     *  from 0.4 to 3.5: a smaller one, such as a find on a narrow ledge,
     *  stands in less of the way. Its cracks, chips, rubble and regrowth
     *  take the same size.
     *  @defaultValue `1.7` */
    rockSize?: number;
    ore?: never;
    wallFace?: never;
    yawRadians?: never;
    seeThrough?: never;
    notch?: never;
}

/** What a piece set into a cave's wall takes beside its look: its turn
 *  about up, 0 on a north wall, its face toward +z, π/2 on a west wall,
 *  facing +x, and −π/2 on an east wall, facing −x. Its collider turns
 *  with it. */
interface WallLookTurn {
    kind: GatherableKind.Boulder | `${GatherableKind.Boulder}`;
    /** @defaultValue `0` */
    yawRadians?: number;
    seam?: never;
    geode?: never;
    rockSize?: never;
    seeThrough?: never;
    notch?: never;
}

/** A seam of `ore` set into a cave's wall, as the `ore-seam` stands: the
 *  wall behind its position, its foot at the position's height. Whole,
 *  the face shows its lumps of ore; worked out, it stands bare;
 *  regrowing, a third of its lumps are back. It stands in the way with
 *  the face's box, and a swinger works it from the floor in front. */
export interface WallSeamLookProps extends WallLookTurn {
    ore: OreLook | `${OreLook}`;
    wallFace?: never;
}

/** A piece set into a cave's wall, standing as a wall seam does: an
 *  amethyst cluster, whose crystals shrink to stubs once worked out and
 *  grow back, glowing all the while, or a room's ore vein, bare and dark
 *  once spent. Each stands in the way at its foot, its full height. */
export type WallFaceLookProps = WallLookTurn & {
    ore?: never;
} & WallFaceShape;

/** How a gatherable looks: a tree, a boulder on the floor, or a seam or
 *  a piece set into a cave's wall, each with only its own options. */
export type GatherableLookProps =
    TreeLookProps | RockLookProps | WallSeamLookProps | WallFaceLookProps;

/** What `Gatherable` takes. */
export type GatherableProps = GatherableBaseProps & GatherableLookProps;

/** What `PlantedTree` takes: a gatherable's place and prompt, and a
 *  planted tree's rules. */
export interface PlantedTreeProps
    extends Omit<GatherableBaseProps, "rules">, GatherableTreeProps {
    /** Its swings, yield, drop, stump's seconds and seed, the game's. */
    rules: PlantedTreeRules;
}

/** The behaviour's fields from a gatherable's rules or a planted
 *  tree's, which starts as an empty spot. */
function readGatherableFields(
    kind: GatherableKind,
    rules: GatherableRules | PlantedTreeRules,
) {
    const fields = {
        kind,
        hitsToDeplete: rules.hits,
        item: rules.gives?.item ?? "",
        min: rules.gives?.min ?? 0,
        max: rules.gives?.max ?? 0,
        depletedSeconds: rules.depletedSeconds,
        dropItem: rules.drop?.item ?? "",
        dropChance: rules.drop?.chance ?? 0,
        rolled: "rolled" in rules && rules.rolled === true,
    };
    if (!("plant" in rules))
        return { ...fields, regrowSeconds: rules.regrowSeconds };
    const { item, growSeconds } = rules.plant;
    return {
        ...fields,
        state: "empty" as const,
        isPlanted: true,
        plantItem: item,
        sproutSeconds: growSeconds[TreeGrowth.Sprout],
        saplingSeconds: growSeconds[TreeGrowth.Sapling],
        youngSeconds: growSeconds[TreeGrowth.Young],
    };
}

/** The context a gatherable of `kind` mounted with `rules` holds, which
 *  `carryGatherable` reads a source by where none stands, such as a kept
 *  map's. */
export const readGatherableContext = (
    kind: GatherableKind,
    rules: GatherableRules | PlantedTreeRules,
): GatherableContext => ({
    ...gatherableContext,
    ...readGatherableFields(kind, rules),
});

/** The prompt over a planted tree's empty spot: the seed it plants, or
 *  the seed missing from the player's bag, as a workshop's prompt says
 *  what is missing. */
interface PlantPromptProps extends Pick<
    GatherableProps,
    "promptClassName" | "promptHeight"
> {
    /** The seed it plants. */
    item: string;
    radius: number;
}

function PlantPrompt({
    item,
    radius,
    promptClassName,
    promptHeight,
}: PlantPromptProps) {
    //  The character's own bag, which the step writes, so the prompt
    //  stands wherever the press is taken, a headless scene included.
    const character = useCharacter();
    const isBagged = useTrait(character, InventoryTrait) !== undefined;
    const isHeld = !!character && isBagged && countItem(character, item) > 0;
    const { formatMessage, locale } = useLocale();
    const label = formatLabel(
        readLabel(readItem(item), "displayName"),
        formatMessage,
    );
    //  Lower case inside an English sentence alone: a translator's own case
    //  stands, as a German noun keeps its capital.
    const name = /^en\b/i.test(locale) ? label.toLowerCase() : label;
    return (
        <>
            <Interact
                prompt={
                    gatherableMessages[
                        isHeld
                            ? "village.gatherable.plant"
                            : "village.gatherable.needsSeed"
                    ]
                }
                radius={radius}
            />
            <InteractPrompt
                prompt={formatMessage(
                    gatherableMessages[
                        isHeld
                            ? "village.gatherable.plantItem"
                            : "village.gatherable.needsItem"
                    ],
                    { item: name },
                )}
                className={promptClassName}
                promptHeight={promptHeight}
            />
        </>
    );
}

/** A gatherable's look, its props checked: its kind, and its seam, its
 *  rock's size, its wall seam's ore or its wall face, and its turn. */
type GatherableLook = Pick<
    GatherableViewProps,
    "kind" | "seam" | "geode" | "ore" | "face" | "rockLook" | "yawRadians"
>;

/** The `OreLook` `ore` names, or a throw naming it where none does, such
 *  as a name from a game's data. */
function readOreLook(ore: OreLook | `${OreLook}`) {
    const look = Object.values(OreLook).find((each) => each === ore);
    if (!look)
        throw new Error(
            `A gatherable's ore is ${JSON.stringify(ore)}, which no OreLook names: give one of ${Object.values(OreLook).join(", ")}.`,
        );
    return look;
}

/** `look`'s props as the view draws them. */
function readGatherableLook(look: GatherableLookProps): GatherableLook {
    const wall = {
        geode: false,
        ore: undefined,
        face: undefined,
        rockLook: boulderLook,
    };
    if (look.kind === GatherableKind.Tree)
        return {
            ...wall,
            kind: GatherableKind.Tree,
            seam: false,
            yawRadians: 0,
        };
    if (look.ore !== undefined)
        return {
            ...wall,
            kind: GatherableKind.Boulder,
            seam: false,
            ore: readOreLook(look.ore),
            yawRadians: look.yawRadians ?? 0,
        };
    if (look.wallFace !== undefined)
        return {
            ...wall,
            kind: GatherableKind.Boulder,
            seam: false,
            face: readWallFaceLook(look),
            yawRadians: look.yawRadians ?? 0,
        };
    return {
        ...wall,
        kind: GatherableKind.Boulder,
        seam: look.seam ?? false,
        geode: look.geode ?? false,
        rockLook: readRockLook(look.rockSize),
        yawRadians: 0,
    };
}

interface GatherablePartProps
    extends
        Required<Pick<GatherableBaseProps, "seed" | "radius">>,
        Pick<
            GatherableBaseProps,
            | "promptClassName"
            | "promptImage"
            | "promptHeight"
            | "promptChildren"
            | "enabled"
        >,
        GatherableTreeProps {
    look: GatherableLook;
    rules: GatherableRules | PlantedTreeRules;
}

function GatherablePart({
    look,
    rules,
    seed,
    promptClassName,
    promptImage,
    promptHeight,
    promptChildren,
    radius,
    enabled = true,
    seeThrough = false,
    notch = true,
}: GatherablePartProps) {
    const { kind } = look;
    const isAccepted = useBehaviour(
        GatherableBehaviour,
        readGatherableFields(kind, rules),
    );
    const state = useMachineState(GatherableMachine, useEntity());
    if (!isAccepted) return null;
    return (
        <>
            {enabled && state === "whole" && (
                <>
                    <Interact
                        prompt={gatherableVerbs[kind].prompt}
                        radius={radius}
                    />
                    {promptChildren === undefined ? (
                        <InteractPrompt
                            className={promptClassName}
                            image={promptImage}
                            promptHeight={promptHeight}
                        />
                    ) : (
                        <InteractPrompt
                            className={promptClassName}
                            promptHeight={promptHeight}
                        >
                            {promptChildren}
                        </InteractPrompt>
                    )}
                </>
            )}
            {enabled && state === "empty" && "plant" in rules && (
                <PlantPrompt
                    item={rules.plant.item}
                    radius={radius}
                    promptClassName={promptClassName}
                    promptHeight={promptHeight}
                />
            )}
            <Views>
                <GatherableView
                    {...look}
                    seed={seed}
                    isPlanted={"plant" in rules}
                    seeThrough={seeThrough}
                    hasNotch={notch}
                />
            </Views>
        </>
    );
}

/** A tree an axe fells or a boulder a pickaxe splits, a few swings each,
 *  each swing leaving its notch or crack, which regrows over its rules'
 *  seconds. A scene that places one lists `gatherables()` among its
 *  plugins and mounts `<Particles effects={particleEffects} />`. */
export function Gatherable({
    position,
    rules,
    seed = 1,
    promptClassName,
    promptImage,
    promptHeight,
    promptChildren,
    radius = 1.6,
    enabled,
    seeThrough,
    notch,
    ...lookProps
}: GatherableProps) {
    //  Read once a look, keyed by its props' values, so the view's looks
    //  and the collider build once however often a parent renders.
    const lookKey = JSON.stringify(lookProps);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the props' values
    const look = useMemo(() => readGatherableLook(lookProps), [lookKey]);
    const collider = useMemo(
        () =>
            measureGatherableCollider(look.kind, seed, {
                ore: look.ore,
                face: look.face,
                geode: look.geode,
                rockLook: look.rockLook,
            }),
        [look, seed],
    );
    const yaw = look.yawRadians;
    //  A tree falls and a boulder splits, then each grows back.
    return (
        <KitStillContext value={false}>
            <Entity
                name={look.kind}
                position={position}
                rotation={yaw === 0 ? undefined : [0, yaw, 0]}
                collider={collider}
            >
                <GatherablePart
                    look={look}
                    rules={rules}
                    seed={seed}
                    promptClassName={promptClassName}
                    promptImage={promptImage}
                    promptHeight={promptHeight}
                    promptChildren={promptChildren}
                    radius={radius}
                    enabled={enabled}
                    seeThrough={seeThrough}
                    notch={notch}
                />
            </Entity>
        </KitStillContext>
    );
}

/** A planted tree's look, a tree's. */
const plantedTreeGatherableLook = readGatherableLook({
    kind: GatherableKind.Tree,
});

/** A spot a player plants a tree in from a seed in the bag, as Stardew
 *  Valley's and Animal Crossing's planted trees grow: it stands empty,
 *  marked by a mound and a stake, grows from its seed through a sprout, a
 *  sapling and a young tree, blending between them, to a tree an axe
 *  fells as `Gatherable`'s does. Its stump clears to an empty spot again
 *  over the rules' seconds. Its scene lists `gatherables()` as
 *  `Gatherable`'s does. */
export function PlantedTree({
    position,
    rules,
    seed = 1,
    promptClassName,
    promptImage,
    promptHeight,
    promptChildren,
    radius = 1.6,
    enabled,
    seeThrough,
    notch,
}: PlantedTreeProps) {
    const collider = useMemo(
        () => measureGatherableCollider(GatherableKind.Tree, seed),
        [seed],
    );
    return (
        <KitStillContext value={false}>
            <Entity name="planted tree" position={position} collider={collider}>
                <GatherablePart
                    look={plantedTreeGatherableLook}
                    rules={rules}
                    seed={seed}
                    promptClassName={promptClassName}
                    promptImage={promptImage}
                    promptHeight={promptHeight}
                    promptChildren={promptChildren}
                    radius={radius}
                    enabled={enabled}
                    seeThrough={seeThrough}
                    notch={notch}
                />
            </Entity>
        </KitStillContext>
    );
}
