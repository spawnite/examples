import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import {
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    findTimeOfDay,
    InteractedEvent,
    readEach,
    readEvents,
    setTrait,
    WhenAbsent,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
} from "@spawnite/engine/core";
import { FieldAct } from "../kits/diorama-village";
import { FarmItem } from "./items";
import { isActing, playFieldAct, refusePress } from "./plot";

//  Stardew Valley's animals eat hay from the trough or grass outside and
//  give once a day, in the morning, to an animal fed the day before; Hay
//  Day's hens and cows take feed from its mill and give once their timer
//  runs. Here wheat is the feed, so the plot feeds the barn, and the barn
//  gives at dawn, as Stardew's does, once the trough was filled.
/** The barn's numbers: the sheaves one feeding takes, one for each
 *  animal, the eggs the two hens lay and the pails the cow gives at a
 *  fed barn's dawn, and the hours that bound the night. */
export const barnRules = {
    feedWheat: 3,
    eggs: 2,
    //  A bread pudding takes a pail and an egg, so a fed dawn bakes two.
    milk: 2,
    //  The diorama look's sunrise, which a sleep wakes to.
    dawnHour: 6,
    //  The evening from which the next dawn counts as the next morning.
    duskHour: 18,
};

/** On the barn's trough: whether its animals were fed for the next dawn,
 *  the eggs and pails waiting since the last, and whether the hour last
 *  read stood in the night, whose end is the dawn. */
export const BarnTrait = defineTrait("barn", {
    fed: false,
    eggs: 0,
    milk: 0,
    isNight: false,
});

/** A feeding at the trough: the wheat it took, and who pressed. */
export const BarnFedEvent = defineEvent(
    "barnFed",
    () => ({ wheat: 0, by: null as Entity | null }),
    { entities: { by: WhenAbsent.Null } },
);

/** A morning's eggs and milk a press gathered, the eggs it left lying
 *  and the pails it left standing for want of room, and who pressed. */
export const BarnCollectedEvent = defineEvent(
    "barnCollected",
    () => ({
        eggs: 0,
        milk: 0,
        lying: 0,
        standing: 0,
        by: null as Entity | null,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** A fed barn's dawn: the eggs its hens laid and the pails its cow gave. */
export const BarnLaidEvent = defineEvent("barnLaid", () => ({
    eggs: 0,
    milk: 0,
}));

/** Whether `hour` stands in the night, from dusk to dawn. */
export const isNightHour = (hour: number) =>
    hour < barnRules.dawnHour || hour >= barnRules.duskHour;

/** Whether `barn` stands fed with nothing yet to gather, so no press
 *  there does anything until its animals give at the next dawn. */
export function isBarnWaiting(barn: Entity) {
    const state = barn.get(BarnTrait);
    return !!state && state.fed && state.eggs + state.milk === 0;
}

/** What a fed trough with nothing to gather says it waits on: the good
 *  the player tracks, or both, at the next dawn. */
export function readBarnWaitWords(tracked: FarmItem | null) {
    if (tracked === FarmItem.Milk) return "Milk at dawn";
    if (tracked === FarmItem.Egg) return "Eggs at dawn";
    return "Eggs and milk at dawn";
}

/** What the guide leads to for the barn's eggs and milk. */
export enum BarnLead {
    /** The bakery's larder, where the bag's milk or eggs it lacks go. */
    Larder = "larder",
    /** The trough, where a press gathers or feeds now. */
    Trough = "trough",
    /** The road to the barn's map. */
    BarnMap = "barn-map",
    /** A crate or a plot's work here that gives the feed's wheat now. */
    WheatSource = "wheat-source",
    /** The wheat growing here, waited by. */
    WheatGrowing = "wheat-growing",
    /** The road to the map whose plots grow wheat. */
    WheatAway = "wheat-away",
    /** The barn at rest, where nothing gives the feed's wheat. */
    Rest = "rest",
    /** Where the player stands, waited at, where no map gives the feed's
     *  wheat and the barn stands on another. */
    Stay = "stay",
    /** A bed, whose sleep brings the dawn the fed barn waits on. */
    Bed = "bed",
    /** The barn, waited by until its dawn. */
    Dawn = "dawn",
}

/** Where the feed's wheat comes from on the map the player stands on. */
export enum WheatSource {
    /** A villager's crate holding some. */
    Crate = "crate",
    /** A plot to cut, water, sow or till for wheat. */
    Work = "work",
    /** Only wheat in the ground, growing. */
    Growing = "growing",
    None = "none",
}

/** What `readBarnLead` weighs: the barn's record, the wheat in the bag,
 *  whether the bag holds the milk or eggs the larder lacks, where wheat
 *  comes from here and whether another open map grows it, whether the
 *  player stands on the barn's map, and whether a bed offers the player
 *  a sleep now. */
export interface BarnLeadOptions {
    barn: Pick<TraitRecord<typeof BarnTrait>, "fed" | "eggs" | "milk">;
    wheat: number;
    isLackHeld: boolean;
    wheatHere: WheatSource;
    isWheatAway: boolean;
    isOnBarnMap: boolean;
    isBedOpen: boolean;
}

//  Stardew Valley's animals give the morning after a feed, and its bed
//  brings that morning, so a player who has fed them goes to bed. Hay
//  Day's and Township's goal cards wait on a crop growing rather than
//  send the player off for it.
/** Where the guide leads for the barn's eggs and milk, every lead the
 *  barn gives decided here: the larder while the bag holds what it
 *  lacks; the trough while the eggs and milk wait there, or while the bag
 *  holds an unfed barn's feed; while it holds less, the wheat here, the
 *  wheat growing here, the road to another map's, or with none the barn
 *  at rest, or a wait where the player stands off the barn's map; a
 *  bed while the fed barn waits on its dawn and one offers a sleep, else
 *  the barn to wait by. Off the barn's map, the road back stands for the
 *  larder, the trough and the barn. */
export function readBarnLead(options: BarnLeadOptions) {
    const { barn, wheat, isOnBarnMap } = options;
    const atBarn = (lead: BarnLead) => (isOnBarnMap ? lead : BarnLead.BarnMap);
    if (options.isLackHeld) return atBarn(BarnLead.Larder);
    if (barn.eggs + barn.milk > 0) return atBarn(BarnLead.Trough);
    if (!barn.fed && wheat >= barnRules.feedWheat)
        return atBarn(BarnLead.Trough);
    if (!barn.fed)
        switch (options.wheatHere) {
            case WheatSource.Crate:
            case WheatSource.Work:
                return BarnLead.WheatSource;
            case WheatSource.Growing:
                return BarnLead.WheatGrowing;
            case WheatSource.None:
                if (options.isWheatAway) return BarnLead.WheatAway;
                return isOnBarnMap ? BarnLead.Rest : BarnLead.Stay;
        }
    return options.isBedOpen ? BarnLead.Bed : atBarn(BarnLead.Dawn);
}

/** What a press at `barn` does for `presser`: gathers what waits, or
 *  feeds an unfed barn from a bag with the feed's wheat, or nothing. */
export function readBarnPress(barn: Entity, presser: Entity) {
    const state = barn.get(BarnTrait);
    if (!state) return null;
    if (state.eggs + state.milk > 0) return "collect" as const;
    if (!state.fed && countItem(presser, FarmItem.Wheat) >= barnRules.feedWheat)
        return "feed" as const;
    return null;
}

/** Answers each press at a barn's trough: the waiting eggs and milk into
 *  the presser's bag first, else the feed's wheat out of it. */
export function takeBarnPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (!entity?.has(BarnTrait) || !presser) continue;
        if (isActing(step.world, presser)) continue;
        const press = readBarnPress(entity, presser);
        const state = entity.get(BarnTrait);
        if (!state) continue;
        //  Short of the feed, the press is turned away as a price short of
        //  coins is, and the prompt already counts the wheat to bring.
        if (!press && !state.fed) refusePress(step, entity, presser, 0);
        if (!press) continue;
        if (press === "collect") {
            //  The dearer first, as the stall sells; what a full bag
            //  cannot take waits for the next gather.
            const milk =
                state.milk > 0
                    ? addItem(step, presser, {
                          item: FarmItem.Milk,
                          count: state.milk,
                      })
                    : 0;
            const eggs =
                state.eggs > 0
                    ? addItem(step, presser, {
                          item: FarmItem.Egg,
                          count: state.eggs,
                      })
                    : 0;
            if (eggs + milk === 0) continue;
            setTrait(step, entity, BarnTrait, {
                eggs: state.eggs - eggs,
                milk: state.milk - milk,
            });
            playFieldAct(step, presser, entity, FieldAct.Stoop);
            emitEvent(
                step,
                BarnCollectedEvent,
                {
                    eggs,
                    milk,
                    lying: state.eggs - eggs,
                    standing: state.milk - milk,
                    by: presser,
                },
                { entity },
            );
            continue;
        }
        playFieldAct(step, presser, entity, FieldAct.Stoop);
        const wheat = removeItem(step, presser, {
            item: FarmItem.Wheat,
            count: barnRules.feedWheat,
        });
        setTrait(step, entity, BarnTrait, { fed: true });
        emitEvent(step, BarnFedEvent, { wheat, by: presser }, { entity });
    }
}

const barns = createQuery(BarnTrait);

/** A fed `barn`'s morning: its hens lay and its cow gives, up to one
 *  morning's eggs and milk waiting, and its trough stands empty. Returns
 *  the eggs and milk it laid, or null for an unfed barn. */
export function layBarn(writer: Authority, barn: Entity) {
    const state = barn.get(BarnTrait);
    if (!state?.fed) return null;
    //  Read before the write, which the record reads through.
    const laid = {
        eggs: barnRules.eggs - state.eggs,
        milk: barnRules.milk - state.milk,
    };
    setTrait(writer, barn, BarnTrait, {
        fed: false,
        eggs: barnRules.eggs,
        milk: barnRules.milk,
    });
    return laid;
}

//  A sleep jumps the clock from the evening to dawn, and the clock's own
//  run passes it; either ends the night, so each counts as the morning.
/** At the dawn that ends a night, each fed barn's hens lay and its cow
 *  gives, up to one morning's eggs and milk waiting, and its trough is
 *  empty again. */
export function layAtDawn(step: AuthoritativeStep) {
    const hour = findTimeOfDay(step.world);
    if (hour === undefined) return;
    const isNight = isNightHour(hour);
    readEach(step.world, barns, ([state], barn) => {
        if (state.isNight === isNight) return;
        if (isNight || !state.fed) {
            setTrait(step, barn, BarnTrait, { isNight });
            return;
        }
        setTrait(step, barn, BarnTrait, { isNight });
        const laid = layBarn(step, barn);
        if (laid) emitEvent(step, BarnLaidEvent, laid, { entity: barn });
    });
}
