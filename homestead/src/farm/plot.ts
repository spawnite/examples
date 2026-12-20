import { Quaternion, Vector3 } from "three";
import {
    addCoins,
    createQuery,
    defineEvent,
    defineMachine,
    defineTrait,
    emitEvent,
    findWalletHolder,
    addOrSetTrait,
    hasTrait,
    InactiveTrait,
    ControlledTrait,
    InteractedEvent,
    OneShotClipTrait,
    readEach,
    readEvents,
    readGameSeconds,
    readGameSecondsAfter,
    readSecondsSince,
    readSecondsUntil,
    removeTrait,
    setTrait,
    spendCoins,
    TransformTrait,
    teleport,
    turnTo,
    WhenAbsent,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type World,
    findController,
    isPlayer,
} from "@spawnite/engine/core";
import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import { OrderTrait } from "@spawnite/engine/orders";
import {
    CropStage,
    FieldAct,
    isGrowingCropStage,
    isSwinging,
    measureFieldAct,
    playAct,
    readVillagerDay,
    type GrowingCropStage,
} from "../kits/diorama-village";
import { isFarmCleared } from "./areas";
import { isHoeTaken } from "./hoe";
import { holdVillager } from "../kits/diorama-village/townsfolk";
import { CropChoice, FarmCrop, farmCrops, readNextCropChoice } from "./crops";
import { foundryOres, FarmItem, itemPrices } from "./items";
import { isFoundryOpen } from "./foundry";
import { FarmMap, FarmMapTrait } from "./maps";
import { isShelfFull, shelfRules } from "./mineFinds";
import { isWorkshopBuilt, mill } from "./workshops";

/** The seconds a plot's crop grows through `stage`, read from the plot
 *  as each wait begins, so one machine runs every crop. */
const readGrowSeconds =
    (stage: GrowingCropStage) =>
    ({ context }: { context: { crop: FarmCrop } }) =>
        farmCrops[context.crop].growSeconds[stage];

//  A 7 by 5 bed, 35 sheaves a harvest, a size larger than the first
//  slices' 6 by 4 (chosen by the dispatcher, 2026-11-21), so a plot
//  reads as a field from the diorama camera.
/** A plot's cells across and deep, every plot's unless it says. */
export const plotColumns = 7;
export const plotRows = 5;

//  Stardew Valley hoes a tile before it takes a seed and leaves a cut
//  crop's tile untilled again; Harvest Moon's field is hoed the same way.
//  A press here tills a whole plot in one hoe stroke, as one press sows it
//  whole, and a harvest leaves stubble until the next tilling.
/** A plot's cycle: wild behind its patch's fence until the patch opens
 *  into fallow ground, which one press tills, then tilled soil one press
 *  sows whole with a crop, which grows through its stages on that crop's
 *  seconds until one press cuts it to stubble, tilled again by a press. */
export const PlotMachine = defineMachine({
    id: "plot",
    description:
        "A crop plot's cycle: wild until its patch opens, fallow until tilled, sown with a crop, growing on that crop's seconds, ripe, then cut to stubble a tilling clears.",
    initial: "tilled",
    context: {
        columns: 6,
        rows: 4,
        planted: 0,
        //  The crop sown, kept from sowing to cutting.
        crop: FarmCrop.Wheat as FarmCrop,
        //  The plot's name, such as "meadow", which the hire's picker shows.
        name: "",
    },
    states: {
        wild: { on: { open: "fallow" } },
        fallow: { on: { till: "tilled" } },
        tilled: { on: { sow: "seeded" } },
        seeded: {
            wait: {
                seconds: readGrowSeconds(CropStage.Seeded),
                then: "sprouts",
            },
        },
        sprouts: {
            wait: {
                seconds: readGrowSeconds(CropStage.Sprouts),
                then: "growing",
            },
        },
        growing: {
            wait: {
                seconds: readGrowSeconds(CropStage.Growing),
                then: "ripe",
            },
        },
        ripe: { on: { cut: "stubble" } },
        stubble: { on: { till: "tilled" } },
    },
});

/** A state of a plot's cycle, as its machine names it. */
export type PlotState = ReturnType<typeof PlotMachine.read>["value"];

/** A plot's state: its cells, the cells sown and its cycle. */
export const PlotTrait = PlotMachine.trait;

/** Each state of the cycle as the kit's crop plot draws it. */
export const plotCropStages: Record<PlotState, CropStage> = {
    wild: CropStage.Wild,
    fallow: CropStage.Fallow,
    tilled: CropStage.Tilled,
    seeded: CropStage.Seeded,
    sprouts: CropStage.Sprouts,
    growing: CropStage.Growing,
    ripe: CropStage.Ripe,
    stubble: CropStage.Stubble,
};

/** The stage each growing stage of a plot grows into. */
export const plotGrowth: Partial<Record<PlotState, PlotState>> = {
    seeded: "sprouts",
    sprouts: "growing",
    growing: "ripe",
};

/** What `measureCropLeftSeconds` takes: the crop, the plot's state, and
 *  the seconds its stage has grown, where it grows. */
export interface CropLeftOptions {
    crop: FarmCrop;
    state: PlotState;
    waitedSeconds: number | null;
}

/** Seconds until a plot in `state` stands ripe by its own timers, with no
 *  further watering: 0 for a ripe crop, null for a plot with none
 *  growing. */
export function measureCropLeftSeconds({
    crop,
    state,
    waitedSeconds,
}: CropLeftOptions) {
    if (state === "ripe") return 0;
    let stage = plotGrowth[state];
    if (!stage) return null;
    const { growSeconds } = farmCrops[crop];
    const readSeconds = (at: PlotState) => {
        const cropStage = plotCropStages[at];
        return isGrowingCropStage(cropStage) ? growSeconds[cropStage] : 0;
    };
    let left = Math.max(0, readSeconds(state) - (waitedSeconds ?? 0));
    for (; stage !== "ripe" && stage; stage = plotGrowth[stage])
        left += readSeconds(stage);
    return left;
}

//  Hay Day's and Township's fields take whichever crop the player plants
//  each time; Farmville's farmhands and Stardew Valley's Junimos only
//  harvest. A plot keeps its crop between sowings, set at its sign, so
//  the player and the farmhand who works it both sow what it shows.
/** On a plot: the crop its next sowing plants, by whoever sows it, or
 *  Auto. */
export const PlotCropChoiceTrait = defineTrait("plotCropChoice", {
    choice: CropChoice.Auto,
});

/** On a plot's crop sign, the stake on its soil: the plot whose choice a
 *  press moves on. */
export const CropSignTrait = defineTrait(
    "cropSign",
    { plot: null as Entity | null },
    { entities: ["plot"] },
);

/** Moves each pressed crop sign's plot on to its next choice. */
export function takeCropSignPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const plot = entity?.get(CropSignTrait)?.plot;
        const choice = plot?.get(PlotCropChoiceTrait)?.choice;
        if (!plot || !choice || !record.by) continue;
        setTrait(step, plot, PlotCropChoiceTrait, {
            choice: readNextCropChoice(choice),
        });
    }
}

const cropSigns = createQuery(CropSignTrait);

/** What `chooseSignCrop` takes: the choice, and whether it goes to every
 *  plot with a sign rather than the sign's own. */
export interface ChooseSignCropOptions {
    choice: CropChoice;
    every: boolean;
}

/** Sets the crop of the plot whose sign `sign` is, or of every plot with
 *  a sign on the map, to `choice`. */
export function chooseSignCrop(
    step: AuthoritativeStep,
    sign: Entity,
    { choice, every }: ChooseSignCropOptions,
) {
    const choose = (plot: Entity | null | undefined) => {
        if (plot?.has(PlotCropChoiceTrait))
            setTrait(step, plot, PlotCropChoiceTrait, { choice });
    };
    if (!every) choose(sign.get(CropSignTrait)?.plot);
    else readEach(step.world, cropSigns, ([{ plot }]) => choose(plot));
}

/** One of a plot's press points: a press on it is a press on its plot. */
export const PlotPartTrait = defineTrait(
    "plotPart",
    { plot: null as Entity | null },
    { entities: ["plot"] },
);

/** A locked plot, land the farm does not have yet, its metres across
 *  and deep about its middle, and the coins a press at its sign pays to
 *  open it. */
export const PatchTrait = defineTrait("patch", {
    width: 8.6,
    depth: 6.6,
    price: 0,
    open: false,
});

//  The meadow's price is about a harvest and a half of wheat, reachable
//  before the mill, whose coins it never holds back: the mill and the
//  bakery need wood and stone from the stand and coins alone. The
//  village's plots cost more, as a player there sells bread at 20 coins
//  a loaf and Hazel's crate holds 24.
/** The coins each locked plot's sign asks, by the plot's name. */
export const patchPrices = {
    meadow: 100,
    woodlot: 150,
    stony: 250,
    woods: 350,
} as const;

/** On a locked plot's sign: the plot a press there buys. */
export const PatchSignTrait = defineTrait(
    "patchSign",
    { patch: null as Entity | null },
    { entities: ["patch"] },
);

/** A locked plot a press bought at its sign: who bought it and the coins
 *  it took. */
export const PatchBoughtEvent = defineEvent(
    "patchBought",
    () => ({ by: null as Entity | null, coins: 0 }),
    { entities: { by: WhenAbsent.Null } },
);

//  Hay Day shakes a button it cannot take and Stardew Valley's shop
//  plays a buzz on a purchase short of gold; a press here short of a
//  price answers, never with nothing.
/** A press a price turned away: who pressed, and the coins it asked. */
export const PressRefusedEvent = defineEvent(
    "pressRefused",
    () => ({ by: null as Entity | null, coins: 0 }),
    { entities: { by: WhenAbsent.Null } },
);

/** Tells the player controlling `by` now, alone, that a press on
 *  `entity` was short of `coins`. */
export function refusePress(
    step: AuthoritativeStep,
    entity: Entity,
    by: Entity,
    coins: number,
) {
    const player = findController(step.world, by);
    if (isPlayer(player))
        emitEvent(
            step,
            PressRefusedEvent,
            { by, coins },
            { entity, to: player },
        );
}

/** On a market stall: a press there sells what the presser carries,
 *  the dearest item first. */
export const StallTrait = defineTrait("stall", {});

/** On a stall's keeper: the villager behind the counter, who hands the
 *  coins back for what a press sells. */
export const StallKeeperTrait = defineTrait("stallKeeper");

const handOver = measureFieldAct(FieldAct.HandOver);

//  Stardew Valley's shipping bin takes goods with no one at it, and Hay
//  Day's roadside shop with a wave; Harvest Moon's shopkeepers stand at
//  the counter and take the goods over it. Here the farmer hands them
//  over, they rest on the counter a beat, and the keeper hands back.
/** A sale's beats: the seconds the goods rest on the counter, the
 *  seconds from the press to the keeper's hand back, and to the coins
 *  leaving the keeper's hand. */
export const tradeRules = {
    counterSeconds: 0.5,
    keeperSeconds: handOver.contactSeconds + 0.5,
    coinSeconds: 2 * handOver.contactSeconds + 0.5,
};

/** What a stall bought from a presser, how many, and the coins it paid. */
export const ItemsSoldEvent = defineEvent(
    "itemsSold",
    () => ({ item: "", count: 0, coins: 0, by: null as Entity | null }),
    { entities: { by: WhenAbsent.Null } },
);

/** A good the stall buys and its price. */
export interface StallGood {
    item: FarmItem;
    price: number;
}

/** `goods` the dearest first. */
const sortDearestFirst = (goods: StallGood[]) =>
    goods.sort((first, second) => second.price - first.price);

/** The items among `items` the stall prices, each with its price, the
 *  dearest first. */
const listPricedGoods = (items: readonly FarmItem[]) =>
    sortDearestFirst(
        items.flatMap((item) => {
            const price = itemPrices[item];
            return price ? [{ item, price }] : [];
        }),
    );

/** The items the stall buys from the start, each with its price, the
 *  dearest first. */
export const stallGoods = listPricedGoods(
    Object.values(FarmItem).filter((item) => !foundryOres.includes(item)),
);

/** The items the stall buys once the foundry opens, the ores among
 *  them, each with its price, the dearest first. */
export const foundryStallGoods = listPricedGoods(Object.values(FarmItem));

const fossilGood: StallGood = {
    item: FarmItem.Fossil,
    price: shelfRules.fossilPrice,
};

//  Made once, so a read in a step makes no array.
const stallGoodsWithFossil = sortDearestFirst([...stallGoods, fossilGood]);
const foundryStallGoodsWithFossil = sortDearestFirst([
    ...foundryStallGoods,
    fossilGood,
]);

/** The goods the stall buys on `world`, each with its price, the dearest
 *  first: its steady goods, the ores once the foundry opens, and a fossil
 *  once the miners' shelf is full. */
export function listStallGoods(world: World): readonly StallGood[] {
    const isOpen = isFoundryOpen(world);
    if (!isShelfFull(world)) return isOpen ? foundryStallGoods : stallGoods;
    return isOpen ? foundryStallGoodsWithFossil : stallGoodsWithFossil;
}

/** The coins the stall on `world` pays for one `item`, or undefined
 *  where it buys none yet: what the bag and the book show. */
export const readStallPrice = (world: World, item: FarmItem) =>
    listStallGoods(world).find((good) => good.item === item)?.price;

//  A held plot, patch sign or stall shows no press plate, so the player
//  reads no plate as a press that does nothing, and a click beside one
//  swings the sword as on open ground.
/** Whether the farm's plots, its patch signs and its stall take no press
 *  yet: enemies hold any of its areas, or the player has not yet taken
 *  the hoe from beside the home plot. */
export const isFarmHeld = (world: World) =>
    world.get(FarmMapTrait)?.map === FarmMap.Farm &&
    (!isFarmCleared(world) || !isHoeTaken(world));

//  From memory: Stardew Valley's shipping bin takes only what the player
//  drops in, and Hay Day's roadside shop sells the count the player
//  picks, so neither sells the last of a crop on its own. One press here
//  sells a whole kind, so the first harvest's sale would leave the mill
//  nothing to grind.
/** The `item` the stall on `world` leaves in the bag: on the farm, while
 *  the mill stands unbuilt, the wheat its first grind takes, so the first
 *  sale leaves the first flour within reach. */
export const readKeptCount = (world: World, item: FarmItem) =>
    item === mill.input.item &&
    world.get(FarmMapTrait)?.map === FarmMap.Farm &&
    !isWorkshopBuilt(world, mill.name)
        ? mill.input.count
        : 0;

/** The dearest item the stall on `world` buys that `presser` carries
 *  beyond what it keeps, its price and that count, or null where it
 *  carries none or enemies hold the stall: one press sells one kind, as
 *  Hay Day's stall takes one crate at a time. */
export function findSale(world: World, presser: Entity) {
    if (isFarmHeld(world)) return null;
    for (const { item, price } of listStallGoods(world)) {
        const count = countItem(presser, item) - readKeptCount(world, item);
        if (count > 0) return { item, price, count };
    }
    return null;
}

/** What a press cut from a plot into the presser's bag, and who pressed. */
export const PlotHarvestedEvent = defineEvent(
    "plotHarvested",
    () => ({ item: "", count: 0, by: null as Entity | null }),
    { entities: { by: WhenAbsent.Null } },
);

//  Stardew Valley's watered tile stays dark through the day it was
//  watered; the farm's day is minutes long, so its soil dries in about a
//  minute, and a watering speeds the stage it lands in, as the hire's
//  always has.
/** A watering's rules: the share of a stage's seconds it takes off, and
 *  the seconds the soil takes to dry. */
export const wateringRules = { share: 0.3, drySeconds: 60 };

/** On a plot: the state of its cycle a watering sped, or null once a cut
 *  ends the cycle, and the game seconds it was last watered at. Its soil
 *  dries over `wateringRules.drySeconds`. */
export const WateredTrait = defineTrait("watered", {
    state: null as PlotState | null,
    atSeconds: 0,
});

/** A watering a character gave a plot, on the plot, and who poured. */
export const PlotWateredEvent = defineEvent(
    "plotWatered",
    () => ({ by: null as Entity | null }),
    { entities: { by: WhenAbsent.Null } },
);

/** Whether `plot`'s stage still takes a watering: it grows, its wait has
 *  begun, and no watering has sped it. */
export function isThirsty(plot: Entity) {
    const record = plot.get(PlotTrait);
    return (
        !!record &&
        record.waitStartAtSeconds !== null &&
        isGrowingCropStage(plotCropStages[record.state]) &&
        plot.get(WateredTrait)?.state !== record.state
    );
}

/** Takes a share off the stage `plot` grows through, once a stage, and
 *  darkens its soil, poured by `by`, whose body tips the can; while
 *  `by`'s last act still plays, it waits, as a press does. */
export function waterPlot(step: AuthoritativeStep, plot: Entity, by: Entity) {
    if (!isThirsty(plot) || isActing(step.world, by)) return;
    soakPlot(step, plot);
    playFieldAct(step, by, plot, FieldAct.Pour);
    emitEvent(step, PlotWateredEvent, { by }, { entity: plot });
}

/** Darkens `plot`'s soil from now, and takes a watering's share off the
 *  stage it grows through where that stage still takes one: a can's
 *  pour, or the rain's on every plot. */
export function soakPlot(step: AuthoritativeStep, plot: Entity) {
    const record = plot.get(PlotTrait);
    if (!record) return;
    if (!isThirsty(plot) || record.waitStartAtSeconds === null) {
        addOrSetTrait(step, plot, WateredTrait, {
            state: plot.get(WateredTrait)?.state ?? null,
            atSeconds: readGameSeconds(step),
        });
        return;
    }
    const value = record.state;
    const stage = plotCropStages[value] as GrowingCropStage;
    const seconds = farmCrops[record.crop].growSeconds[stage];
    const wateredSeconds = readSecondsUntil(
        step,
        readGameSecondsAfter(step, seconds * wateringRules.share),
    );
    setTrait(step, plot, PlotTrait, {
        waitStartAtSeconds: record.waitStartAtSeconds - wateredSeconds,
    });
    addOrSetTrait(step, plot, WateredTrait, {
        state: value,
        atSeconds: readGameSeconds(step),
    });
}

/** Who cuts a plot, and whose bag its harvest goes into. */
export interface CutPlotOptions {
    /** The body that stoops to cut it. */
    by: Entity;
    /** The character whose bag takes the harvest: `by`, or the player who
     *  hired `by`. */
    into: Entity;
}

/** Cuts a ripe plot into `into`'s bag as its crop's item, `by` stooping
 *  to it, leaving its stubble, and ends the cycle's watering. */
export function cutPlot(
    step: AuthoritativeStep,
    plot: Entity,
    { by, into: character }: CutPlotOptions,
) {
    const record = plot.get(PlotTrait);
    if (!record || !plot.has(PlotMachine.is.ripe)) return;
    setTrait(step, plot, PlotTrait, { planted: 0 });
    PlotMachine.send(step, plot, "cut");
    if (plot.has(WateredTrait))
        setTrait(step, plot, WateredTrait, { state: null });
    playFieldAct(step, by, plot, FieldAct.Stoop);
    const item = farmCrops[record.crop].item;
    const count = addItem(step, character, { item, count: record.planted });
    emitEvent(
        step,
        PlotHarvestedEvent,
        { item, count, by: character },
        { entity: plot },
    );
}

/** The states with a crop in the ground. */
const plantedStates: ReadonlySet<PlotState> = new Set([
    "seeded",
    "sprouts",
    "growing",
    "ripe",
]);

//  Read from the record, not the state's tags: a plain set of the record,
//  as a job's run through skipped time writes, moves the tags only at the
//  next step's start, and a later system of the same step reads them.
/** Whether `plot` has a crop in the ground. */
/** Whether a plot in `state` holds a crop in the ground. */
export const isPlantedState = (state: PlotState) => plantedStates.has(state);

export const isPlanted = (plot: Entity) => {
    const state = plot.get(PlotTrait)?.state;
    return state !== undefined && isPlantedState(state);
};

/** Whether a hired worker's order names `plot`, so its hand, not the
 *  player's, cuts it. A read a press makes, a few times a minute. */
export function isTended(world: World, plot: Entity) {
    for (const worker of world.query(OrderTrait))
        if (worker.get(OrderTrait)?.station === plot) return true;
    return false;
}

const fieldActs: readonly string[] = Object.values(FieldAct);

//  Stardew Valley takes no tool press while the farmer's last act plays,
//  so each act a press asks for shows whole.
/** Whether `character`'s last field act or swing still plays, from its
 *  clip's start in game seconds. */
export function isActing(world: World, character: Entity) {
    if (isSwinging(world, character)) return true;
    const play = character.get(OneShotClipTrait);
    if (!play || !fieldActs.includes(play.name)) return false;
    //  The name is one of the field acts, checked on the line above.
    const { seconds } = measureFieldAct(play.name as FieldAct);
    return readSecondsSince(world, play.atSeconds) < seconds;
}

/** Whether `keeper` hands goods back or waits to: her idle between
 *  trades is no trade, so it holds no press. */
export function isKeeperTrading(world: World, keeper: Entity) {
    if (keeper.has(DueActTrait)) return true;
    return (
        keeper.get(OneShotClipTrait)?.name === FieldAct.HandOver &&
        isActing(world, keeper)
    );
}

const faceWay = new Vector3();
const faceForward = new Vector3(0, 0, -1);
const faceRotation = new Quaternion();

/** Turns an NPC, which `turnTo` refuses, to face `position` on the
 *  ground at once, through its transform as the engine asks. */
export function faceTo(
    step: AuthoritativeStep,
    character: Entity,
    position: Pick<Vector3, "x" | "z">,
) {
    const from = character.get(TransformTrait)?.position;
    if (!from) return;
    faceWay.set(position.x - from.x, 0, position.z - from.z);
    if (faceWay.lengthSq() === 0) return;
    faceRotation.setFromUnitVectors(faceForward, faceWay.normalize());
    teleport(step, character, { rotation: faceRotation });
}

/** Turns `character` to `at`'s entity and plays `act` with its body, the
 *  way it then faces, as the farmer turns to a tree before a swing; a
 *  player's character stands through the act, as `playAct` holds it. */
export function playFieldAct(
    step: AuthoritativeStep,
    character: Entity,
    at: Entity,
    act: FieldAct,
) {
    const position = at.get(TransformTrait)?.position;
    const isPlayers = character.has(ControlledTrait);
    if (position && isPlayers)
        turnTo(step, character, position, { seconds: 0 });
    else if (position) faceTo(step, character, position);
    playAct(step, character, act);
}

/** On a character: a field act it plays toward `at` once the world
 *  reaches `atSeconds` of game time, such as the keeper's hand back
 *  after the goods rest on the counter. */
export const DueActTrait = defineTrait(
    "dueAct",
    {
        act: FieldAct.HandOver,
        at: null as Entity | null,
        atSeconds: 0,
    },
    { entities: ["at"] },
);

/** What `queueFieldAct` takes: the act, whom it turns to, and the
 *  seconds from now it plays. */
export interface QueueFieldActOptions {
    act: FieldAct;
    at: Entity;
    seconds: number;
}

/** Plays `act` with `character`'s body toward `at`, `seconds` from
 *  now. */
export function queueFieldAct(
    step: AuthoritativeStep,
    character: Entity,
    { act, at, seconds }: QueueFieldActOptions,
) {
    addOrSetTrait(step, character, DueActTrait, {
        act,
        at,
        atSeconds: readGameSecondsAfter(step, seconds),
    });
}

const dueActs = createQuery(DueActTrait);
//  The step the walk below plays in, set for its length: it runs each
//  step, so its callback is made once.
let dueStep: AuthoritativeStep | null = null;
const playDueAct = (_: unknown, character: Entity) => {
    const due = character.get(DueActTrait);
    if (!dueStep || !due || readSecondsUntil(dueStep, due.atSeconds) > 0)
        return;
    //  A keeper who has left the stall since the sale hands nothing back.
    if (character.has(StallKeeperTrait) && !isKeeperServing(character)) {
        removeTrait(dueStep, character, DueActTrait);
        return;
    }
    const faceTo = due.at?.get(TransformTrait)?.position;
    //  A villager stops and turns to whom it answers, for its act.
    if (due.at && faceTo) {
        holdVillager(dueStep, character, {
            seconds: measureFieldAct(due.act).seconds,
            faceTo,
        });
        playFieldAct(dueStep, character, due.at, due.act);
    }
    removeTrait(dueStep, character, DueActTrait);
};

/** Plays each queued field act whose game time has come. */
export function playDueActs(step: AuthoritativeStep) {
    dueStep = step;
    readEach(step.world, dueActs, playDueAct);
    dueStep = null;
}

//  The keeper's post stands about 2 m behind the counter, as Stardew
//  Valley's Pierre stands behind his: a keeper further off serves no sale.
/** Metres from a stall within which its keeper serves it. */
const keeperReach = 3;

/** Whether `keeper` serves a sale now: in play, and keeping a stop of its
 *  day rather than walking between two, as Marigold does on her way to
 *  the board at noon. A keeper with no day always serves. */
const isKeeperServing = (keeper: Entity) =>
    !hasTrait(keeper, InactiveTrait) &&
    (readVillagerDay(keeper)?.isAtScheduledStop ?? true);

/** The stall keeper serving within reach of `stall`, the nearest, or null
 *  for none, as when Marigold keeps the board at noon or has gone home by
 *  the road. A press, and the guide's marker over the stall. */
export function findKeeper(world: World, stall: Entity) {
    const at = stall.get(TransformTrait)?.position;
    if (!at) return null;
    let nearest: Entity | null = null;
    let nearestDistance = keeperReach;
    for (const keeper of world.query(StallKeeperTrait)) {
        const position = keeper.get(TransformTrait)?.position;
        if (!position || !isKeeperServing(keeper)) continue;
        const distance = at.distanceTo(position);
        if (distance <= nearestDistance) {
            nearest = keeper;
            nearestDistance = distance;
        }
    }
    return nearest;
}

/** Whether `plot` lies fallow or in stubble, ready for a hoe. */
export const isTillable = (plot: Entity) =>
    plot.has(PlotMachine.is.fallow) || plot.has(PlotMachine.is.stubble);

/** Tills a fallow or stubbled `plot` with `by`'s hoe stroke. */
export function tillPlot(step: AuthoritativeStep, plot: Entity, by: Entity) {
    if (!isTillable(plot)) return;
    PlotMachine.send(step, plot, "till");
    playFieldAct(step, by, plot, FieldAct.Till);
}

/** What `sowPlot` takes: who stoops to sow, and the crop. */
export interface SowPlotOptions {
    by: Entity;
    crop: FarmCrop;
}

/** Sows a tilled `plot` whole with `crop`, `by` stooping to it. */
export function sowPlot(
    step: AuthoritativeStep,
    plot: Entity,
    { by, crop }: SowPlotOptions,
) {
    const record = plot.get(PlotTrait);
    if (!record || !plot.has(PlotMachine.is.tilled)) return;
    setTrait(step, plot, PlotTrait, {
        planted: record.columns * record.rows,
        crop,
    });
    PlotMachine.send(step, plot, "sow");
    playFieldAct(step, by, plot, FieldAct.Stoop);
}

/** The crop a plot's next sowing plants, by whoever sows it. */
export type ReadPlotCrop = (world: World, plot: Entity) => FarmCrop;

/** On a presser: the ripe plot it pressed while its last act played, and
 *  that act's start, cut as the act ends where the plot stands ripe still
 *  and no other act took over. */
export const KeptHarvestTrait = defineTrait(
    "keptHarvest",
    { plot: null as Entity | null, actAtSeconds: 0 },
    { entities: ["plot"] },
);

/** Tills a fallow or stubbled plot with a hoe's stroke, sows a tilled
 *  one whole with the crop its sign sets, waters a growing stage the
 *  can has not, and cuts a ripe one into the presser's bag; a press on a
 *  ripe plot while the presser's last act plays waits for its end, and
 *  any other then, one at a watered stage, on a plot a hire tends, or on
 *  one the farm's enemies hold, does nothing. */
function pressPlot(
    step: AuthoritativeStep,
    plot: Entity,
    presser: Entity,
    readCrop: ReadPlotCrop,
) {
    const record = plot.get(PlotTrait);
    if (!record || isFarmHeld(step.world) || isTended(step.world, plot)) return;
    if (isActing(step.world, presser)) {
        //  Stardew Valley drops it; a harvest a beat early here still counts.
        if (plot.has(PlotMachine.is.ripe))
            addOrSetTrait(step, presser, KeptHarvestTrait, {
                plot,
                actAtSeconds: presser.get(OneShotClipTrait)?.atSeconds ?? 0,
            });
        return;
    }
    if (isTillable(plot)) tillPlot(step, plot, presser);
    else if (plot.has(PlotMachine.is.tilled))
        sowPlot(step, plot, {
            by: presser,
            crop: readCrop(step.world, plot),
        });
    else if (plot.has(PlotMachine.is.ripe))
        cutPlot(step, plot, { by: presser, into: presser });
    else waterPlot(step, plot, presser);
}

/** Sells the presser's sale, as `findSale` reads it, paying its price for each into the presser's wallet, as the presser
 *  hands the goods over and the keeper hands back after their beat on
 *  the counter; a press with none, or while the presser's last act or
 *  the keeper's hand back is still to come, does nothing, so each
 *  exchange shows whole. */
function pressStall(step: AuthoritativeStep, stall: Entity, presser: Entity) {
    const sale = findSale(step.world, presser);
    const keeper = findKeeper(step.world, stall);
    if (
        !sale ||
        isActing(step.world, presser) ||
        (keeper && isKeeperTrading(step.world, keeper))
    )
        return;
    playFieldAct(step, presser, stall, FieldAct.HandOver);
    if (keeper)
        queueFieldAct(step, keeper, {
            act: FieldAct.HandOver,
            at: presser,
            seconds: tradeRules.keeperSeconds,
        });
    const count = removeItem(step, presser, {
        item: sale.item,
        count: sale.count,
    });
    const coins = count * sale.price;
    addCoins(step, findWalletHolder(step.world, presser), coins);
    emitEvent(
        step,
        ItemsSoldEvent,
        { item: sale.item, count, coins, by: presser },
        { entity: stall },
    );
}

const keptHarvests = createQuery(KeptHarvestTrait);
//  The step and crop read the walk below presses with, set for its length.
let keptStep: AuthoritativeStep | null = null;
let keptReadCrop: ReadPlotCrop | null = null;
const cutKeptHarvest = (_: unknown, presser: Entity) => {
    if (!keptStep || !keptReadCrop || isActing(keptStep.world, presser)) return;
    const kept = presser.get(KeptHarvestTrait);
    const plot = kept?.plot;
    const actAtSeconds = kept?.actAtSeconds;
    removeTrait(keptStep, presser, KeptHarvestTrait);
    //  A plot cut since, or a dash that cut the act short, leaves it stale.
    if (
        plot?.isAlive() &&
        plot.has(PlotMachine.is.ripe) &&
        presser.get(OneShotClipTrait)?.atSeconds === actAtSeconds
    )
        pressPlot(keptStep, plot, presser, keptReadCrop);
};

//  The crop's read comes in rather than from the fields job, whose
//  module reads this one's traits as it loads.
/** Answers each press on a plot, a plot's press point or a stall, a
 *  sowing planting the crop `readCrop` gives, and each harvest kept
 *  through its presser's act once the act ends. */
export function takeFarmPresses(
    step: AuthoritativeStep,
    readCrop: ReadPlotCrop,
) {
    keptStep = step;
    keptReadCrop = readCrop;
    readEach(step.world, keptHarvests, cutKeptHarvest);
    keptStep = null;
    keptReadCrop = null;
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (!entity || !presser) continue;
        const plot = entity.get(PlotPartTrait)?.plot ?? entity;
        if (plot?.has(PlotTrait)) pressPlot(step, plot, presser, readCrop);
        else if (entity.has(StallTrait)) pressStall(step, entity, presser);
    }
}

/** Whether `entity` stands inside `patch`'s rectangle. */
function isInPatch(patch: Entity, entity: Entity) {
    const middle = patch.get(TransformTrait)?.position;
    const size = patch.get(PatchTrait);
    const at = entity.get(TransformTrait)?.position;
    if (!middle || !size || !at) return false;
    return (
        Math.abs(at.x - middle.x) <= size.width / 2 &&
        Math.abs(at.z - middle.z) <= size.depth / 2
    );
}

const plots = createQuery(PlotTrait, TransformTrait);

/** Opens `patch`: its fence falls, and each plot inside it lies fallow
 *  for a tilling. */
export function openPatch(
    writer: AuthoritativeStep | Authority,
    world: World,
    patch: Entity,
) {
    const size = patch.get(PatchTrait);
    if (!size || size.open) return;
    setTrait(writer, patch, PatchTrait, { ...size, open: true });
    readEach(world, plots, (_plot, plot) => {
        if (isInPatch(patch, plot)) PlotMachine.send(writer, plot, "open");
    });
}

//  Hay Day and Township sell each new piece of land for coins at a sign
//  on it, and Stardew Valley's Robin sells farm buildings; Animal
//  Crossing's clearing of weeds and rocks to earn land read as a chore
//  here. A locked plot opens at one press
//  of its sign, where the wallet covers its price.
/** Opens the locked plot of each pressed sign whose price the presser's
 *  wallet covers, the coins taken; a press short of them buys nothing and
 *  is refused. */
export function takePatchSignPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const patch = entity?.get(PatchSignTrait)?.patch;
        const size = patch?.get(PatchTrait);
        const buyer = record.by;
        if (!entity || !patch || !size || size.open || !buyer) continue;
        if (isActing(step.world, buyer)) continue;
        const holder = findWalletHolder(step.world, buyer);
        if (!spendCoins(step, holder, size.price)) {
            refusePress(step, entity, buyer, size.price);
            continue;
        }
        openPatch(step, step.world, patch);
        playFieldAct(step, buyer, entity, FieldAct.HandOver);
        emitEvent(
            step,
            PatchBoughtEvent,
            { by: buyer, coins: size.price },
            { entity: patch },
        );
    }
}
