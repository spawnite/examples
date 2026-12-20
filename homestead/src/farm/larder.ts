import {
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    findEntity,
    InteractedEvent,
    readEvents,
    setTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    countItemSpace,
    removeItem,
} from "@spawnite/engine/inventory";
import { FieldAct } from "../kits/diorama-village";
import { FarmItem, takeGoods } from "./items";
import { isFoundryOpen } from "./foundry";
import { foundryStallGoods, isActing, playFieldAct, stallGoods } from "./plot";
import { readUpgradeStep, Upgrade, upgradeRules } from "./upgrades";

//  The larders, the farm's rules and not the kit's: the village
//  bakery's, and the harbour's store, which is the same shelves with
//  its own goods. The bakery's:
//  shelves by the bakery that a press fills from the player's bag with
//  what the village's plots do not grow, and the baker takes each batch's
//  share from. Anno's warehouse and
//  The Settlers' flag hold goods for the next building to draw on; Hay
//  Day's silo holds what its machines take. It is a thing a cart can
//  fill too, as the next layer's cart brings the farm's bread to it.

/** Which shelves a larder is: the village bakery's, or the harbour's
 *  store, which the harbour's villagers sell and ship from. */
export enum LarderKind {
    Bakery = "bakery",
    Store = "store",
}

/** A larder's numbers: the farm's rules. */
export interface LarderRules {
    /** What its prompt calls it, such as "Larder". */
    name: string;
    /** The units it holds, every good together. */
    room: number;
    /** The units of any one good it holds. */
    goodRoom: number;
    /** The goods a press fills it with, in the order a press takes them. */
    fills: readonly FarmItem[];
    /** What its prompt says while it is empty and the bag holds none of
     *  its goods. */
    emptyLine: string;
}

/** The village bakery's larder's numbers. */
export const larderRules = {
    name: "Larder",
    //  A full batch of bread puddings takes six loaves, six pails and six
    //  eggs, so the larder holds about three batches of what the player
    //  brings at once. A morning's barn gives two eggs and two pails, so its
    //  goods build up over days, and the farm's crate of 24 loaves and a
    //  stock of flour fill the rest.
    /** The units it holds, every good together. */
    room: 60,
    //  As Hay Day's silo leaves room for every crop, no one good fills the
    //  shelves: a crate of bread leaves room for the milk and eggs a batch
    //  takes beside it, four batches of any good.
    /** The units of any one good it holds. */
    goodRoom: 24,
    /** The goods a press fills it with: what the baker takes beside the
     *  farmhand's carrots and corn. */
    fills: [
        FarmItem.Bread,
        FarmItem.Flour,
        FarmItem.Egg,
        FarmItem.Milk,
        FarmItem.Apple,
    ] as const,
    emptyLine: "Larder: bread, flour, eggs, milk, apples",
} satisfies LarderRules;

//  The harbour's store holds what the town sells and ships: every good
//  the square's stall buys, the dearest first, so a press fills it with
//  what pays most. Its room is the larder's: a full store holds about
//  five ships' orders of 10 to 12 goods, and a good's room twice the
//  largest order of one good, 12 loaves (chosen by the dispatcher on the
//  hill houses' numbers).
/** The harbour store's numbers. */
export const storeRules: LarderRules = {
    name: "Store",
    room: 60,
    goodRoom: 24,
    fills: stallGoods.map(({ item }) => item),
    emptyLine: "Store: any good the stall buys",
};

/** The store's numbers once the foundry opens: it takes the ores too,
 *  as the stall buys them, and not before, so a press never stores what
 *  the smith still needs. */
export const foundryStoreRules: LarderRules = {
    ...storeRules,
    fills: foundryStallGoods.map(({ item }) => item),
};

/** Each kind of larder's numbers. */
export const larderKinds: Record<LarderKind, LarderRules> = {
    [LarderKind.Bakery]: larderRules,
    [LarderKind.Store]: storeRules,
};

//  The bakery's numbers at each step of the cooper's larder bought, the
//  first none, made once so a read in a step makes no record.
const bakeryRulesBySteps: readonly LarderRules[] = [
    larderRules,
    ...upgradeRules[Upgrade.Larder].steps.map(({ effect }) => ({
        ...larderRules,
        ...effect,
    })),
];

/** On a larder: which it is, and the goods it holds. */
export const LarderTrait = defineTrait("larder", {
    kind: LarderKind.Bakery,
    goods: (): Partial<Record<FarmItem, number>> => ({}),
});

/** Goods a press or the baker put into the larder, on the larder. */
export const LarderFilledEvent = defineEvent(
    "larderFilled",
    () => ({
        item: FarmItem.Flour as FarmItem,
        count: 0,
        by: null as Entity | null,
    }),
    { entities: { by: WhenAbsent.Null } },
);

const larders = createQuery(LarderTrait);

/** The larder of `kind` on the map whose scene stands, or undefined
 *  where none stands: one of each kind a map. */
export const findLarder = (world: World, kind = LarderKind.Bakery) =>
    findEntity(
        world,
        larders,
        (larder) => larder.get(LarderTrait)?.kind === kind,
    );

/** The units of every good in `larder`. */
export function countLarderGoods(larder: Entity) {
    let units = 0;
    for (const count of Object.values(larder.get(LarderTrait)?.goods ?? {}))
        units += count ?? 0;
    return units;
}

/** The numbers of the larder of `kind` on `world`: its kind's own, and
 *  the bakery's room raised to what the steps of the cooper's larder
 *  bought. The store keeps its own room. */
export function readLarderRules(
    world: World,
    kind = LarderKind.Bakery,
): LarderRules {
    if (kind === LarderKind.Bakery)
        return bakeryRulesBySteps[readUpgradeStep(world, Upgrade.Larder)];
    return kind === LarderKind.Store && isFoundryOpen(world)
        ? foundryStoreRules
        : larderKinds[kind];
}

/** The units `larder` on `world` has room for: none where it is full. */
export const readLarderRoom = (world: World, larder: Entity) =>
    Math.max(
        0,
        readLarderRules(world, larder.get(LarderTrait)?.kind).room -
            countLarderGoods(larder),
    );

/** What `storeInLarder` takes: who puts in, and at most how many of
 *  each good. */
export interface StoreInLarderOptions {
    from: Entity;
    goods: Partial<Record<FarmItem, number>>;
}

/** Moves each of `goods`, as many as `from` carries up to its count,
 *  into `larder` while it has room, in their order; the units moved. */
export function storeInLarder(
    step: AuthoritativeStep,
    larder: Entity,
    { from, goods: wanted }: StoreInLarderOptions,
) {
    const goods = { ...larder.get(LarderTrait)?.goods };
    let room = readLarderRoom(step.world, larder);
    let stored = 0;
    for (const [item, most] of Object.entries(wanted) as [FarmItem, number][]) {
        const count = Math.min(countItem(from, item), most, room);
        if (count <= 0) continue;
        removeItem(step, from, { item, count });
        goods[item] = (goods[item] ?? 0) + count;
        room -= count;
        stored += count;
        emitEvent(
            step,
            LarderFilledEvent,
            { item, count, by: from },
            { entity: larder },
        );
    }
    if (stored > 0) setTrait(step, larder, LarderTrait, { goods });
    return stored;
}

/** What `takeFromLarder` takes: the good and at most how many. */
export interface TakeFromLarderOptions {
    item: FarmItem;
    count: number;
}

/** Takes up to `count` of `item` out of `larder`, as many as it holds;
 *  the count taken, which the caller puts where it goes. */
export function takeFromLarder(
    step: AuthoritativeStep,
    larder: Entity,
    { item, count }: TakeFromLarderOptions,
) {
    const held = { ...larder.get(LarderTrait)?.goods };
    const taken = takeGoods(held, { item, count });
    if (taken <= 0) return 0;
    setTrait(step, larder, LarderTrait, { goods: held });
    return taken;
}

//  The read below's scratch, written in place by each read.
const fill: Partial<Record<FarmItem, number>> = {};

/** What a press at `larder` puts in from `character`'s bag: each good it
 *  takes, in their order, as many as the bag holds while room is left,
 *  and no good past its own share of the room.
 *  The prompt and the press read the same, so the prompt never promises
 *  more than a press puts in. The record is scratch, rewritten by the
 *  next read. */
export function readLarderFill(
    world: World,
    larder: Entity,
    character: Entity,
): Readonly<Partial<Record<FarmItem, number>>> {
    for (const item of Object.keys(fill) as FarmItem[]) delete fill[item];
    let room = readLarderRoom(world, larder);
    const held = larder.get(LarderTrait)?.goods;
    const { fills, goodRoom } = readLarderRules(
        world,
        larder.get(LarderTrait)?.kind,
    );
    for (const item of fills) {
        const count = Math.min(
            countItem(character, item),
            room,
            goodRoom - (held?.[item] ?? 0),
        );
        if (count <= 0) continue;
        fill[item] = count;
        room -= count;
    }
    return fill;
}

/** Takes every good `larder` holds back into `presser`'s bag, as many of
 *  each as the bag has room for; whether it took any. */
function takeBackFromLarder(
    step: AuthoritativeStep,
    larder: Entity,
    presser: Entity,
) {
    let isTaken = false;
    for (const [item, count] of Object.entries(
        larder.get(LarderTrait)?.goods ?? {},
    ) as [FarmItem, number][]) {
        const taken = takeFromLarder(step, larder, {
            item,
            count: Math.min(count, countItemSpace(presser, item)),
        });
        if (taken <= 0) continue;
        addItem(step, presser, { item, count: taken });
        isTaken = true;
    }
    return isTaken;
}

/** Whether a press at `larder` that puts nothing in gives its goods back
 *  to `character`'s bag: where it is full, or the bag holds none of the
 *  goods it takes, never only because a good has its share. */
export const isTakingBack = (world: World, larder: Entity, character: Entity) =>
    readLarderRoom(world, larder) === 0 ||
    !readLarderRules(world, larder.get(LarderTrait)?.kind).fills.some(
        (item) => countItem(character, item) > 0,
    );

/** Answers each press at the larder: it fills from the presser's bag with
 *  what it takes, as many as fit, or, where it is full or the bag holds
 *  none of its goods, gives its goods back to the bag, so a larder filled
 *  with one good never holds the bakery up. */
export function takeLarderPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (
            !entity?.has(LarderTrait) ||
            !presser ||
            isActing(step.world, presser)
        )
            continue;
        const goods = { ...readLarderFill(step.world, entity, presser) };
        if (
            storeInLarder(step, entity, { from: presser, goods }) > 0 ||
            (isTakingBack(step.world, entity, presser) &&
                takeBackFromLarder(step, entity, presser))
        )
            playFieldAct(step, presser, entity, FieldAct.HandOver);
    }
}
