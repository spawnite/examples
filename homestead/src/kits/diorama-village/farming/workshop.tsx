import {
    defineBehaviour,
    Entity,
    Interact,
    InteractPrompt,
    RunContext,
    useBehaviour,
    useCharacter,
    useEntity,
    useMachineState,
    useTrait,
    useWallet,
    useWorld,
    useWorldRead,
    Views,
    type ColliderDeclaration,
    type ColliderOptions,
    type Position,
} from "@spawnite/engine";
import { behaviours } from "@spawnite/engine/behaviours";
import {
    addItem,
    countItem,
    countItemSpace,
    inventory,
    InventoryTrait,
    readItem,
    removeItem,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { machines } from "@spawnite/engine/machines";
import {
    anchorIfPresent,
    createQuery,
    defineEvent,
    defineMachine,
    defineTrait,
    definePlugin,
    defineSystem,
    emitEvent,
    findWalletHolder,
    ControlledTrait,
    InteractedEvent,
    Phase,
    readCoins,
    readEach,
    readEvents,
    readGameSeconds,
    readSecondsSince,
    setTrait,
    spendCoins,
    TransformTrait,
    turnTo,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity as EntityHandle,
    type EntityAuthority,
    type World,
    findController,
    isPlayer,
} from "@spawnite/engine/core";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
    isSwinging,
    playAct,
    swingFrameSeconds,
    SwingAct,
} from "../characters";
import {
    findParticipantRefusal,
    VillageRefusal,
    type VillageRefusalResult,
} from "./actions";
import { DoorTrait } from "../doors";
import type { Door } from "../schedule";
import { sleeps } from "../sleep";
import { swingTurnSeconds } from "./gatherable";
import { requireElapsedSeconds, isWaitHeld, readSleptSeconds } from "./waits";

//  A building that turns one item into another, built first with items
//  and coins, as Hay Day's bakery and Stardew Valley's mill are: Hay Day
//  sells the building for coins and shows each batch's clock over it,
//  Stardew's Robin takes wood, stone and gold, and its mill turns wheat
//  into flour the player collects. Here one press builds it once the
//  player carries the cost, one press puts as many batches in as the bag
//  holds, up to the recipe's most, and one press takes what they made.
//  A workshop that makes several goods picks one by what the bag holds,
//  as Stardew's keg does, rather than Hay Day's menu of goods, since a
//  press here carries no choice.
//  A building may rise in stages, as Stardew's Robin builds over days
//  behind a scaffold and Animal Crossing shows a frame overnight: each
//  press delivers a share of the cost under the presser's hammer.

/** What a building costs to put to work: coins from the presser's
 *  wallet and items from the presser's bag, by item name. */
export interface WorkshopCost {
    coins: number;
    items: Readonly<Record<string, number>>;
}

/** So many of an item, as the bag's verbs take it. */
export type ItemCount = Pick<ItemStack, "item" | "count">;

/** What one unit of a workshop's good takes: one item, or several, as
 *  a pie takes flour and apples. */
export type WorkshopInputs =
    | { input: ItemCount; inputs?: never }
    | { inputs: readonly ItemCount[]; input?: never };

/** A good a workshop makes: the items one unit takes and gives, the most
 *  units a batch takes, and a batch's seconds, whatever its units. */
export type WorkshopGood = WorkshopInputs & {
    /** The good's name, which its batch and the save carry. */
    name: string;
    output: ItemCount;
    most: number;
    seconds: number;
};

/** What a workshop costs and makes: its cost to build, and its own good,
 *  named for the workshop, which its entity and the save carry. `Workshop`
 *  gives its entity a `BuildStageTrait` of `cost` and `buildStages`. */
export type WorkshopRecipe = WorkshopGood & {
    cost: WorkshopCost;
    /** The presses that build it, each delivering its share of `cost`
     *  under the presser's hammer, as `readStageCost` splits it.
     *  @defaultValue `1` */
    buildStages?: number;
    /** Other goods it makes, which a press tries before its own, in
     *  order: the first whose every input the bag holds a unit of is the
     *  batch, as Stardew Valley's keg makes what the item put in decides.
     *  @defaultValue `[]` */
    alsoMakes?: readonly WorkshopGood[];
};

/** The items one unit of `good` takes. */
export const readGoodInputs = ({
    input,
    inputs,
}: WorkshopInputs): readonly ItemCount[] => inputs ?? [input];

/** The good of `recipe` named `name`: one of its `alsoMakes`, or its own
 *  for any other name, the empty one a batch of its own carries. */
export const findWorkshopGood = (
    recipe: WorkshopRecipe,
    name: string,
): WorkshopGood =>
    recipe.alsoMakes?.find((good) => good.name === name) ?? recipe;

/** The good a press on `recipe`'s workshop would put in from
 *  `character`'s bag: the first of its `alsoMakes` the bag holds a unit
 *  of, or its own. A read, for a page's panel as for the step. */
export const pickWorkshopGood = (
    character: EntityHandle,
    recipe: WorkshopRecipe,
): WorkshopGood =>
    recipe.alsoMakes?.find((good) => countBatchUnits(character, good) > 0) ??
    recipe;

/** What an idle workshop the bag can start nothing at needs: its one
 *  good's inputs, or each good's, its own first, as the panel lists them. */
const formatWorkshopNeeds = ({
    recipe,
    formatCount,
    verbs,
}: Pick<WorkshopPromptProps, "recipe" | "verbs"> &
    Required<Pick<WorkshopPromptProps, "formatCount">>) => {
    const goods = [recipe, ...(recipe.alsoMakes ?? [])];
    const needs =
        goods.length === 1
            ? readGoodInputs(recipe).map(formatCount).join(", ")
            : goods
                  .map((good) =>
                      readGoodInputs(good).map(formatCount).join(" and "),
                  )
                  .join(", or ") + ",";
    return `Needs ${needs} to ${verbs.start.toLowerCase()}`;
};

/** A workshop's life: unbuilt until the last stage of its
 *  `BuildStageTrait` rises, then idle, working a batch for the recipe's
 *  seconds, and ready until a press takes it. */
export const WorkshopMachine = defineMachine({
    id: "workshop",
    description:
        "A workshop's life: unbuilt, idle, working a batch for its seconds, then ready until a press takes what it made.",
    initial: "unbuilt",
    context: {
        recipe: "",
        good: "",
        units: 0,
        seconds: 0,
    },
    states: {
        unbuilt: { on: { build: "idle" } },
        idle: { on: { start: "working" } },
        working: {
            wait: { seconds: ({ context }) => context.seconds, then: "ready" },
        },
        ready: { on: { collect: "idle" } },
    },
});

/** A state of a workshop's life, as its machine names it. */
export type WorkshopState = ReturnType<typeof WorkshopMachine.read>["value"];

/** A workshop's state: its recipe's name, the good its batch makes,
 *  empty for the recipe's own, the units it works and their seconds, and
 *  its life. Its build's stages are its `BuildStageTrait`. */
export const WorkshopTrait = WorkshopMachine.trait;

/** A workshop whose last stage rose, and who raised it. What each stage
 *  took is its `BuildStageAdvancedEvent`'s. */
export const WorkshopBuiltEvent = defineEvent(
    "workshopBuilt",
    () => ({ by: null as EntityHandle | null }),
    { entities: { by: WhenAbsent.Null } },
);

/** A press on a building raised in stages, a workshop or a house, that
 *  raised nothing: who pressed, why, and the coins and the items by name
 *  it lacked, none where it came while the presser's swing or the site's
 *  last stage still landed, so a page can answer it rather than show
 *  nothing. */
export const BuildStageRefusedEvent = defineEvent(
    "buildStageRefused",
    () => ({
        by: null as EntityHandle | null,
        refusal: VillageRefusal.InsufficientResources as BusyOrShortRefusal,
        coins: 0,
        items: {} as Record<string, number>,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** A batch a press put in: who pressed, and an item and count taken
 *  from the presser's bag, one event for each item the batch takes. */
export const WorkshopStartedEvent = defineEvent(
    "workshopStarted",
    () => ({ by: null as EntityHandle | null, item: "", count: 0 }),
    { entities: { by: WhenAbsent.Null } },
);

/** A batch a press took: who pressed, and the item and count given into
 *  the presser's bag. */
export const WorkshopCollectedEvent = defineEvent(
    "workshopCollected",
    () => ({ by: null as EntityHandle | null, item: "", count: 0 }),
    { entities: { by: WhenAbsent.Null } },
);

/** What `findWorkshopShortfall` takes: who pays, and what. */
export interface WorkshopPayment {
    /** The bag the items come from: the presser's character. */
    character: EntityHandle;
    /** The wallet the coins come from, as `findWalletHolder` names it. */
    holder: EntityHandle;
    cost: WorkshopCost;
}

/** What `character` and `holder` lack of `cost`, as a cost of its own,
 *  or null where they hold it all. A read, for a page's prompt as for
 *  the step. */
export function findWorkshopShortfall({
    character,
    holder,
    cost,
}: WorkshopPayment): WorkshopCost | null {
    const coins = Math.max(0, cost.coins - readCoins(holder));
    const items: Record<string, number> = {};
    let isShort = coins > 0;
    for (const [item, count] of Object.entries(cost.items)) {
        const lacks = count - countItem(character, item);
        if (lacks <= 0) continue;
        items[item] = lacks;
        isShort = true;
    }
    return isShort ? { coins, items } : null;
}

/** The share of `recipe`'s cost its stage `stage`, from 0, takes. The
 *  items are dealt in turn, one of each kind round, and spread over the
 *  stages as evenly as they go, so each stage takes some wood or stone
 *  where there are as many items as stages; the coins split evenly, the
 *  odd ones on the later stages. The shares add up to the cost. */
export function readStageCost(
    { cost, buildStages = 1 }: Pick<WorkshopRecipe, "cost" | "buildStages">,
    stage: number,
): WorkshopCost {
    //  A creator's cost a game may set at run time: a fraction would deal
    //  its items forever, so it throws before the loop.
    if (!isPayableBuild({ stage, buildStages, cost }))
        throw new Error(
            `readStageCost: stage ${stage} of ${buildStages} on a cost of ${formatCostForError(cost)} is no whole, finite, nonnegative amount: give whole stages of 1 or more and whole, nonnegative coins and item counts.`,
        );
    const share = (total: number) =>
        Math.floor((total * (stage + 1)) / buildStages) -
        Math.floor((total * stage) / buildStages);
    const kinds = Object.entries(cost.items).filter(([, count]) => count > 0);
    const total = kinds.reduce((sum, [, count]) => sum + count, 0);
    const before = countDealtItems(
        kinds,
        Math.floor((total * stage) / buildStages),
    );
    const through = countDealtItems(
        kinds,
        Math.floor((total * (stage + 1)) / buildStages),
    );
    const items: Record<string, number> = {};
    for (const [item] of kinds) {
        const count = (through.get(item) ?? 0) - (before.get(item) ?? 0);
        if (count > 0) items[item] = count;
    }
    return { coins: share(cost.coins), items };
}

/** How many of each kind the first `dealt` items of a cost take, dealt one
 *  of each kind round, in the cost's order, until each kind's count is
 *  dealt. It deals a run of rounds that holds the same kinds at once, so
 *  it takes as many passes as there are kinds, whatever the counts. */
function countDealtItems(
    kinds: readonly (readonly [string, number])[],
    dealt: number,
) {
    const counts = new Map<string, number>();
    let open = kinds;
    let rounds = 0;
    let left = dealt;
    while (left > 0 && open.length > 0) {
        const fewest = Math.min(...open.map(([, count]) => count));
        const taken = Math.min(left, (fewest - rounds) * open.length);
        const whole = Math.floor(taken / open.length);
        const rest = taken - whole * open.length;
        open.forEach(([item], index) =>
            counts.set(
                item,
                (counts.get(item) ?? 0) + whole + (index < rest ? 1 : 0),
            ),
        );
        left -= taken;
        rounds += whole;
        const reached = rounds;
        open = open.filter(([, count]) => count > reached);
    }
    return counts;
}

/** The share the next stage of `site`'s `BuildStageTrait` takes, or
 *  null where it carries none or stands built. A read, for a page's
 *  prompt as for the step. Throws, as `readStageCost` does, on stages or
 *  a cost of no whole amount, which no site stands built at. */
export function readNextStageCost(site: EntityHandle) {
    const build = site.get(BuildStageTrait);
    if (!build) return null;
    if (isPayableBuild(build) && build.stage >= build.buildStages) return null;
    return readStageCost(build, build.stage);
}

/** A site a staged build raises: the stages it stands raised by, from
 *  0, the stages that build it, the whole cost they split, and the game
 *  seconds its last stage rose at, or null before its first. */
export interface BuildStage {
    stage: number;
    buildStages: number;
    cost: WorkshopCost;
    raisedAtSeconds: number | null;
}

/** On a building raised in stages, such as a workshop or a house a
 *  player repairs: its stage, its stages and their cost, as
 *  `advanceBuildStage` reads and raises them. The game sets the cost and
 *  reads the stage for what the last one unlocks; `workshops` builds a
 *  workshop at its last. */
export const BuildStageTrait = defineTrait("buildStage", {
    stage: 0,
    buildStages: 1,
    cost: (): WorkshopCost => ({ coins: 0, items: {} }),
    raisedAtSeconds: null as number | null,
});

/** A stage `advanceBuildStage` raised a site by: who paid, the stages it
 *  stands raised by now, the last of which builds it, and the share it
 *  took, its coins and its items by name. */
export const BuildStageAdvancedEvent = defineEvent(
    "buildStageAdvanced",
    () => ({
        by: null as EntityHandle | null,
        stage: 0,
        coins: 0,
        items: {} as Readonly<Record<string, number>>,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** Whether `build`'s stage, stages and cost are amounts a stage can be
 *  split and paid from: whole stages, whole coins and item counts, none
 *  negative, and small enough that each total times the stages stays a
 *  whole number, so every share is exact. */
function isPayableBuild({
    stage,
    buildStages,
    cost,
}: Pick<BuildStage, "stage" | "buildStages" | "cost">) {
    if (!Number.isSafeInteger(buildStages) || buildStages < 1) return false;
    if (!Number.isSafeInteger(stage) || stage < 0) return false;
    if (!Number.isSafeInteger(cost.coins) || cost.coins < 0) return false;
    let items = 0;
    for (const count of Object.values(cost.items)) {
        if (!Number.isSafeInteger(count) || count < 0) return false;
        items += count;
    }
    return (
        Number.isSafeInteger(cost.coins * buildStages) &&
        Number.isSafeInteger(items * buildStages)
    );
}

/** `cost` as an error names it, its fractions and NaN written out. */
const formatCostForError = ({ coins, items }: WorkshopCost) =>
    `${coins} coins${Object.entries(items)
        .map(([item, count]) => `, ${count} ${item}`)
        .join("")}`;

/** Takes `build`'s next stage share from `actor`, turned to `site` and
 *  swinging its hammer, and returns it, or says why it took nothing,
 *  before it writes anything. The caller writes the stage and the seconds
 *  it rose at. */
function takeStageShare(
    step: AuthoritativeStep,
    site: EntityHandle,
    actor: EntityHandle,
    build: BuildStage,
    expectedStage?: number,
): { share: WorkshopCost } | VillageRefusalResult {
    if (!isPayableBuild(build)) return { refusal: VillageRefusal.InvalidCost };
    const { stage, buildStages, cost, raisedAtSeconds } = build;
    if (stage >= buildStages) return { refusal: VillageRefusal.AlreadyBuilt };
    if (expectedStage !== undefined && expectedStage !== stage)
        return { refusal: VillageRefusal.StaleStage };
    //  One stage a step, so two presses on one stage pay once.
    if (raisedAtSeconds === readGameSeconds(step))
        return { refusal: VillageRefusal.SiteBusy };
    if (isSwinging(step.world, actor))
        return { refusal: VillageRefusal.ActorBusy };
    const holder = findWalletHolder(step.world, actor);
    const share = readStageCost({ cost, buildStages }, stage);
    if (findWorkshopShortfall({ character: actor, holder, cost: share }))
        return { refusal: VillageRefusal.InsufficientResources };
    for (const [item, count] of Object.entries(share.items))
        if (count > 0) removeItem(step, actor, { item, count });
    spendCoins(step, holder, share.coins);
    const at = site.get(TransformTrait)?.position;
    if (at && actor.has(ControlledTrait))
        turnTo(step, actor, at, { seconds: swingTurnSeconds });
    playAct(step, actor, SwingAct.Build);
    return { share };
}

/** The refusals of a press on a staged build its presser hears: a share
 *  it lacks, a press while the presser's swing still plays, and a press on
 *  a site that rose this step or whose last stage still rises, which a
 *  page answers as it answers a short one. */
export type BusyOrShortRefusal =
    | VillageRefusal.InsufficientResources
    | VillageRefusal.ActorBusy
    | VillageRefusal.SiteBusy;

const isHeardRefusal = (
    refusal: VillageRefusal,
): refusal is BusyOrShortRefusal =>
    refusal === VillageRefusal.InsufficientResources ||
    refusal === VillageRefusal.ActorBusy ||
    refusal === VillageRefusal.SiteBusy;

/** What `refuseBuildStage` takes: who pressed, and why the press raised
 *  nothing, as `advanceBuildStage` returned it. */
export interface RefuseBuildStageOptions {
    presser: EntityHandle;
    refusal: VillageRefusal;
}

/** Tells the player controlling `presser` now, alone, that a press on
 *  `site` raised nothing, as `BuildStageRefusedEvent`: what the next stage
 *  lacks, or that the presser's last swing still plays, or that the site
 *  rose this step or its last stage still rises. Any other refusal, such as a site already
 *  built or a stale stage, which a press does not meet, it leaves
 *  unanswered. */
export function refuseBuildStage(
    step: AuthoritativeStep,
    site: EntityHandle,
    { presser, refusal }: RefuseBuildStageOptions,
) {
    const build = site.get(BuildStageTrait);
    const player = findController(step.world, presser);
    if (!build || !isHeardRefusal(refusal) || !isPlayer(player)) return;
    const shortfall =
        refusal === VillageRefusal.InsufficientResources
            ? findWorkshopShortfall({
                  character: presser,
                  holder: findWalletHolder(step.world, presser),
                  cost: readStageCost(build, build.stage),
              })
            : { coins: 0, items: {} };
    if (shortfall)
        emitEvent(
            step,
            BuildStageRefusedEvent,
            { by: presser, refusal, ...shortfall },
            { entity: site, to: player },
        );
}

/** What `advanceBuildStage` takes: who pays, and the stage they saw the
 *  site at, where a press acts on what its player saw. */
export interface AdvanceBuildStageOptions {
    actor: EntityHandle;
    /** The stage the actor saw; another refuses as stale.
     *  @defaultValue the site's stage */
    expectedStage?: number;
}

/** What `advanceBuildStage` returns: the stages the site stands raised by
 *  now, or why it raised none. */
export type AdvanceBuildStageResult =
    { stage: number; refusal?: never } | VillageRefusalResult;

/** Raises `site`'s `BuildStageTrait` a stage: takes that stage's share of
 *  the site's cost from the actor's bag and wallet, turns the actor to it
 *  swinging its hammer, and emits `BuildStageAdvancedEvent`. The last
 *  stage of an unbuilt workshop builds it in the same call and emits
 *  `WorkshopBuiltEvent`. A site rises once a step, so a second call on it
 *  in the same step is refused and pays nothing. It checks the site, the
 *  actor, the cost and the stage before it writes anything, so a refusal
 *  leaves both as they were. */
export function advanceBuildStage(
    step: AuthoritativeStep,
    site: EntityHandle,
    { actor, expectedStage }: AdvanceBuildStageOptions,
): AdvanceBuildStageResult {
    const participants = findParticipantRefusal(step, site, actor);
    if (participants) return { refusal: participants };
    const build = site.get(BuildStageTrait);
    if (!build) return { refusal: VillageRefusal.InvalidTarget };
    const taken = takeStageShare(step, site, actor, build, expectedStage);
    if ("refusal" in taken) return taken;
    const stage = build.stage + 1;
    setTrait(step, site, BuildStageTrait, {
        stage,
        raisedAtSeconds: readGameSeconds(step),
    });
    //  In the same call that pays its last stage, so no read or save
    //  between them sees a workshop paid for and unbuilt, and before the
    //  events, so an emit refused past the events' bound leaves no write
    //  behind it undone.
    const isLastWorkshopStage =
        stage >= build.buildStages && site.has(WorkshopMachine.is.unbuilt);
    if (isLastWorkshopStage) WorkshopMachine.send(step, site, "build");
    emitEvent(
        step,
        BuildStageAdvancedEvent,
        { by: actor, stage, ...taken.share },
        { entity: site },
    );
    if (isLastWorkshopStage)
        emitEvent(step, WorkshopBuiltEvent, { by: actor }, { entity: site });
    return { stage };
}

/** The units a batch of `good` would take from `character`'s bag: as
 *  many as it holds of every input, up to the good's most. A read, for a
 *  page's prompt as for the step. */
export function countBatchUnits(character: EntityHandle, good: WorkshopGood) {
    let units = good.most;
    for (const { item, count } of readGoodInputs(good))
        units = Math.min(units, Math.floor(countItem(character, item) / count));
    return units;
}

//  Each world's recipes, as its `workshops({ recipes })` was given them,
//  by name, so a verb reads the recipe from the workshop it acts on and no
//  caller can hand one building another's, as the carrying plugin holds
//  its settings. Written at the plugin's setup alone, never in a step.
const worldRecipes = new WeakMap<World, ReadonlyMap<string, WorkshopRecipe>>();

/** The recipe `workshop` works, as `world`'s `workshops({ recipes })` was
 *  given it; throws where none was, naming the fix. */
function requireWorkshopRecipe(world: World, workshop: EntityHandle) {
    const name = workshop.get(WorkshopTrait)?.recipe ?? "";
    const recipe = worldRecipes.get(world)?.get(name);
    if (!recipe)
        throw new Error(
            `The workshop "${name}" names no recipe: list one named "${name}" in workshops({ recipes }).`,
        );
    return recipe;
}

/** Whether `good` is one of `recipe`'s goods, the recipe itself or one
 *  of its `alsoMakes`, by the object, so another recipe's good of the same
 *  name is not. */
const isRecipeGood = (recipe: WorkshopRecipe, good: WorkshopGood) =>
    good === recipe || !!recipe.alsoMakes?.includes(good);

/** What `startWorkshopBatch` takes: the good to start, the recipe itself
 *  for its own or one of its `alsoMakes`, where the caller chose it, such
 *  as a villager who bakes what a request asks; without it, the good the
 *  bag picks, as a press does. */
export interface StartWorkshopBatchOptions {
    good?: WorkshopGood;
}

/** Puts into an idle `workshop` as many units of the good `presser`'s
 *  bag picks as it holds, or of the good `options` names, up to the
 *  good's most, as a press does; a bag with less than one unit, or a
 *  workshop not idle, changes nothing, nor does a good of another
 *  workshop, which throws in development. A game calls it for a villager who
 *  works the workshop, as Fantasy Life i's and Hay Day's helpers load a
 *  machine, with the recipe the workshop was made with. Returns the units
 *  put in. */
export function startWorkshopBatch(
    step: AuthoritativeStep,
    workshop: EntityHandle,
    presser: EntityHandle,
    { good: named }: StartWorkshopBatchOptions = {},
) {
    const recipe = requireWorkshopRecipe(step.world, workshop);
    const chosen = named && isRecipeGood(recipe, named) ? named : null;
    //  The good is a typed handle, so only another workshop's good reaches
    //  here, which no type can tell from this one's: development names the
    //  fix, and a running room refuses it and keeps running.
    if (named && !chosen) {
        const problem = `The good "${named.name}" passed to the workshop "${recipe.name}" is not one of its goods: pass the recipe its workshops() was given, for its own good, or one of that recipe's alsoMakes, not a copy or another recipe's.`;
        if (import.meta.env.DEV) throw new Error(problem);
        console.error(problem);
        return 0;
    }
    if (!workshop.has(WorkshopMachine.is.idle)) return 0;
    const good = chosen ?? pickWorkshopGood(presser, recipe);
    const units = countBatchUnits(presser, good);
    if (units === 0) return 0;
    setTrait(step, workshop, WorkshopTrait, {
        good: good === recipe ? "" : good.name,
        units,
        seconds: good.seconds,
    });
    WorkshopMachine.send(step, workshop, "start");
    for (const { item, count: each } of readGoodInputs(good)) {
        const count = units * each;
        removeItem(step, presser, { item, count });
        emitEvent(
            step,
            WorkshopStartedEvent,
            { by: presser, item, count },
            { entity: workshop },
        );
    }
    return units;
}

/** Gives a ready `workshop`'s batch into `presser`'s bag, whole or not
 *  at all, as a press does: a bag with no room for all of it, or a
 *  workshop not ready, leaves the batch as it stands. Returns the item
 *  and count given, or null. */
export function collectWorkshopBatch(
    step: AuthoritativeStep,
    workshop: EntityHandle,
    presser: EntityHandle,
): ItemCount | null {
    const recipe = requireWorkshopRecipe(step.world, workshop);
    const record = workshop.get(WorkshopTrait);
    if (!record || !workshop.has(WorkshopMachine.is.ready)) return null;
    const { output } = findWorkshopGood(recipe, record.good);
    const count = record.units * output.count;
    if (countItemSpace(presser, output.item) < count) return null;
    addItem(step, presser, { item: output.item, count });
    setTrait(step, workshop, WorkshopTrait, { units: 0, good: "" });
    WorkshopMachine.send(step, workshop, "collect");
    emitEvent(
        step,
        WorkshopCollectedEvent,
        { by: presser, item: output.item, count },
        { entity: workshop },
    );
    return { item: output.item, count };
}

/** Seconds from the hammer's press to its strike, where the page stands
 *  the last stage. */
const buildStrikeSeconds = swingFrameSeconds.raise;

/** Whether `workshop` stands built by a last stage whose strike has not
 *  landed, so its page does not show it standing yet. */
function isLastStageRising(world: World, workshop: EntityHandle) {
    const raisedAt = workshop.get(BuildStageTrait)?.raisedAtSeconds;
    return (
        !workshop.has(WorkshopMachine.is.unbuilt) &&
        raisedAt !== null &&
        raisedAt !== undefined &&
        readSecondsSince(world, raisedAt) < buildStrikeSeconds
    );
}

/** Answers each press on a workshop by its state. A press on one whose
 *  last stage still rises, whoever presses, is dropped and answered, so
 *  no batch starts in a building the page does not show standing yet. */
function takeWorkshopPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (!entity?.has(WorkshopTrait) || !presser) continue;
        if (isLastStageRising(step.world, entity))
            refuseBuildStage(step, entity, {
                presser,
                refusal: VillageRefusal.SiteBusy,
            });
        else if (entity.has(WorkshopMachine.is.unbuilt)) {
            const { refusal } = advanceBuildStage(step, entity, {
                actor: presser,
            });
            if (refusal) refuseBuildStage(step, entity, { presser, refusal });
        } else if (entity.has(WorkshopMachine.is.idle))
            startWorkshopBatch(step, entity, presser);
        else collectWorkshopBatch(step, entity, presser);
    }
}

/** Runs `workshop`'s batch on by `elapsedSeconds`, as a night slept or
 *  the hours a game stood closed pass it. A batch they carry past its
 *  seconds is done: one batch however far past, which the machine's
 *  advance makes ready, in the same step where the call comes before
 *  `machines.systems.advance`. An unbuilt, idle or ready workshop and a
 *  held batch stay as they stand. `workshops` calls it on every workshop
 *  through each night `sleeps` passes; a game that runs its own nights
 *  omits `workshops.systems.advanceThroughNight` and calls it itself,
 *  never both. Throws, writing nothing, on seconds that are negative or
 *  not finite. */
export function advanceWorkshop(
    writer: EntityAuthority,
    workshop: EntityHandle,
    elapsedSeconds: number,
) {
    requireElapsedSeconds("advanceWorkshop", elapsedSeconds);
    const record = workshop.get(WorkshopTrait);
    if (
        elapsedSeconds === 0 ||
        !record ||
        record.waitStartAtSeconds === null ||
        isWaitHeld(workshop, record.waitHeldAtSeconds)
    )
        return;
    setTrait(writer, workshop, WorkshopTrait, {
        waitStartAtSeconds: record.waitStartAtSeconds - elapsedSeconds,
    });
}

const workshopQuery = createQuery(WorkshopTrait);

/** Runs every workshop's batch on through the nights slept since the last
 *  step. */
function advanceWorkshopsThroughNight(step: AuthoritativeStep) {
    const seconds = readSleptSeconds(step);
    if (seconds > 0)
        readEach(step.world, workshopQuery, (_, workshop) =>
            advanceWorkshop(step, workshop, seconds),
        );
}

/** What `workshops` takes. */
export interface WorkshopsOptions {
    /** Each workshop's cost and what it makes, by its name.
     *  @defaultValue `[]` */
    recipes?: readonly WorkshopRecipe[];
}

/** Writes so many of an item as a prompt reads it: "3 stone". */
export const formatItemCount = ({ item, count }: ItemCount) =>
    `${count} ${readItem(item).displayName.toLowerCase()}`;

/** Writes a cost as a prompt reads it: "60 coins, 2 wood, 3 stone". */
export function formatWorkshopCost({ coins, items }: WorkshopCost) {
    return [
        ...(coins > 0 ? [`${coins} coins`] : []),
        ...Object.entries(items).map(([item, count]) =>
            formatItemCount({ item, count }),
        ),
    ].join(", ");
}

/** The workshops: a press builds one with items and coins, puts a batch
 *  of its inputs in from the bag, and takes what the batch made once its
 *  seconds have run. */
export const workshops = definePlugin(
    ({ recipes = [] }: WorkshopsOptions = {}) => {
        for (const recipe of recipes) {
            const { name, cost, buildStages = 1, alsoMakes = [] } = recipe;
            if (!isPayableBuild({ stage: 0, buildStages, cost }))
                throw new Error(
                    `The workshop "${name}" costs ${formatCostForError(cost)} over buildStages ${buildStages}: give its buildStages a whole number of 1 or more, the presses that build it, and its cost whole, nonnegative coins and item counts.`,
                );
            //  A batch saves its good by name, "" for the workshop's own, and
            //  each input is counted against the bag alone.
            const names = [name, ...alsoMakes.map((good) => good.name)];
            if (names.includes("") || new Set(names).size < names.length)
                throw new Error(
                    `The workshop "${name}" makes goods named ${names.map((each) => `"${each}"`).join(", ")}: name each good once, none empty.`,
                );
            for (const good of [recipe, ...alsoMakes]) {
                const items = readGoodInputs(good).map(({ item }) => item);
                const twice = items.find(
                    (item, index) => items.indexOf(item) < index,
                );
                if (twice)
                    throw new Error(
                        `The good "${good.name}" takes ${twice} twice: list it once among its inputs, with the two counts added.`,
                    );
            }
        }
        const byName: ReadonlyMap<string, WorkshopRecipe> = new Map(
            recipes.map((recipe) => [recipe.name, recipe]),
        );
        return {
            name: "workshops",
            description:
                "Buildings bought with items and coins that turn a batch of one or more items into another over their seconds, each answering a press by its state.",
            //  As the dump and the inspector show them, one row a good, its
            //  workshop's cost on the workshop's own.
            options: recipes.flatMap((recipe) =>
                [recipe, ...(recipe.alsoMakes ?? [])].map((good) => ({
                    name: good.name,
                    coins: good === recipe ? recipe.cost.coins : 0,
                    items:
                        good === recipe
                            ? Object.entries(recipe.cost.items)
                                  .map(([item, count]) => `${count} ${item}`)
                                  .join(", ")
                            : `made at the ${recipe.name}`,
                    makes: `${readGoodInputs(good)
                        .map(({ item, count }) => `${count} ${item}`)
                        .join(
                            " and ",
                        )} into ${good.output.count} ${good.output.item}`,
                    most: good.most,
                    seconds: good.seconds,
                })),
            ),
            requires: [behaviours, inventory, machines],
            setup: (world) => {
                worldRecipes.set(world, byName);
                return () => {
                    worldRecipes.delete(world);
                };
            },
            systems: [
                defineSystem({
                    name: "takeWorkshopPresses",
                    phase: Phase.Rules,
                    description:
                        "Raises, starts or empties each pressed workshop, and emits its event.",
                    run: takeWorkshopPresses,
                }),
                defineSystem({
                    name: "advanceThroughNight",
                    phase: Phase.Rules,
                    description:
                        "Runs each workshop's batch on by the seconds each night slept skipped, before the machines advance, so a batch the night finished is ready that step.",
                    after: [anchorIfPresent(sleeps.systems.stepSleep)],
                    before: [machines.systems.advance],
                    run: advanceWorkshopsThroughNight,
                }),
            ],
        };
    },
);

export const WorkshopBehaviour = defineBehaviour({
    name: "workshop",
    trait: WorkshopTrait,
    plugin: workshops().name,
    runsOn: RunContext.Server,
    description:
        "A building a press builds with items and coins, then fills with a batch that it works for its seconds into another item.",
});

/** The state of the workshop whose look this is, from inside its
 *  `Workshop`; undefined until its trait arrives. */
export const useWorkshopState = () =>
    useMachineState(WorkshopMachine, useEntity());

/** The prompt's words for a workshop's work. */
export interface WorkshopVerbs {
    /** Put a batch in, such as `"Grind"`. */
    start: string;
    /** A batch at work, such as `"Grinding"`. */
    working: string;
}

/** What `Workshop` takes. */
export interface WorkshopProps {
    recipe: WorkshopRecipe;
    /** What its prompt calls it, such as `"the mill"`. */
    title: string;
    verbs: WorkshopVerbs;
    /** Where the player presses it, before its door, on the ground: the
     *  entity's place, which its save and its flights go by. */
    position: Position;
    /** Metres from `position` to the building's middle, where its look
     *  stands.
     *  @defaultValue `[0, 0, 0]` */
    buildingOffset?: Position;
    /** Its walls, about the building's middle, the same unbuilt and built,
     *  so the player presses from outside. */
    collider?: ColliderDeclaration;
    /** Metres from `position` its prompt reaches.
     *  @defaultValue `1.6` */
    radius?: number;
    /** The kit door, from `defineDoors`, its keeper goes in and out of,
     *  as `Residence` takes one. */
    door?: Door;
    /** Classes on its prompt, as `InteractPrompt` merges them. */
    promptClassName?: string;
    /** Metres over its press point its prompt stands, as `InteractPrompt`'s
     *  `promptHeight` places it.
     *  @defaultValue `1.5` */
    promptHeight?: number;
    /** Writes the next delivery's cost and what is missing in its prompt
     *  while it stands unbuilt; a game that shows the cost on a panel of its own, with
     *  pictures, as Hay Day and Stardew Valley do, leaves the prompt at
     *  "Build the mill".
     *  @defaultValue `true` */
    costInPrompt?: boolean;
    /** Writes so many of an item as its prompt reads it, such as a game's
     *  own plural, "8 apples", where the bag's display name has none.
     *  @defaultValue `formatItemCount` */
    formatCount?: (count: ItemCount) => string;
    /** Draws its prompt in a game's own look, given the word the kit
     *  chose for the state it is in: the words the prompt is read out by,
     *  and its inside, as `InteractPrompt`'s children draw, such as a count
     *  beside the word or a shake on `BuildStageRefusedEvent`. The press
     *  stays the kit's. Without it the engine's prompt draws the word.
     *  The kit calls it while it renders, so it calls no hook: read what
     *  it draws in the component that passes it. */
    renderPrompt?: (word: string) => WorkshopPromptDrawing;
    /** Its look, about the building's middle, which reads
     *  `useWorkshopState`. */
    children?: ReactNode;
    /** Mounted once it is built, beside it rather than in it, such as
     *  the villager the building brings, as Animal Crossing's and
     *  Fantasy Life i's buildings each bring theirs. */
    keeper?: ReactNode;
}

/** A game's own drawing of a workshop's prompt: the words it is read out
 *  by, such as the coins still lacking, and what it draws. */
export interface WorkshopPromptDrawing {
    label: string;
    children: ReactNode;
}

type WorkshopPromptProps = Pick<
    WorkshopProps,
    | "recipe"
    | "title"
    | "verbs"
    | "radius"
    | "promptClassName"
    | "promptHeight"
    | "costInPrompt"
    | "formatCount"
    | "renderPrompt"
>;

/** The prompt for the state the workshop is in and what the player's
 *  character carries: the cost, what is missing, the batch, its seconds,
 *  or what is ready. */
function WorkshopPrompt({
    recipe,
    title,
    verbs,
    radius,
    promptClassName,
    promptHeight,
    costInPrompt = true,
    formatCount = formatItemCount,
    renderPrompt,
}: WorkshopPromptProps) {
    const entity = useEntity();
    const state = useMachineState(WorkshopMachine, entity);
    const units = useTrait(entity, WorkshopTrait)?.units ?? 0;
    //  Read for its rerender: the stage the next delivery's share reads.
    const build = useTrait(entity, BuildStageTrait);
    const character = useCharacter();
    //  Read for its rerender: the bag the counts below read.
    useTrait(character, InventoryTrait);
    //  Read for its rerender: the coins the cost below reads.
    useWallet((wallet) => wallet.coins);
    const world = useWorld();
    //  Whole seconds, read again after each step, so the prompt draws
    //  again once a second.
    const secondsLeft = useWorldRead(() =>
        entity.has(WorkshopTrait)
            ? Math.ceil(WorkshopMachine.read(entity).secondsLeft ?? 0)
            : 0,
    );
    if (!state || !character || !build) return null;
    const { output } = findWorkshopGood(
        recipe,
        entity.get(WorkshopTrait)?.good ?? "",
    );
    const made = { item: output.item, count: units * output.count };
    let prompt: string;
    if (state === "unbuilt" && !costInPrompt) prompt = `Build ${title}`;
    else if (state === "unbuilt") {
        //  What the next delivery takes, the whole cost for a one-stage
        //  build.
        const cost = readStageCost(build, build.stage);
        const shortfall = findWorkshopShortfall({
            character,
            holder: findWalletHolder(world, character),
            cost,
        });
        const full = formatWorkshopCost(cost);
        const missing = shortfall && formatWorkshopCost(shortfall);
        prompt = `Build ${title}: ${full}`;
        if (missing)
            prompt += missing === full ? " · none yet" : ` · ${missing} to go`;
    } else if (state === "idle") {
        const good = pickWorkshopGood(character, recipe);
        const units = countBatchUnits(character, good);
        const inputs = readGoodInputs(good);
        prompt =
            units > 0
                ? `${verbs.start} ${inputs.map(({ item, count }) => formatCount({ item, count: units * count })).join(", ")}`
                : formatWorkshopNeeds({ recipe, formatCount, verbs });
    } else if (state === "working")
        prompt = `${verbs.working} ${formatCount(made)} · ${secondsLeft} s`;
    else prompt = `Take ${formatCount(made)}`;
    const drawing = renderPrompt?.(prompt);
    return (
        <>
            <Interact prompt={drawing?.label ?? prompt} radius={radius} />
            {drawing ? (
                <InteractPrompt
                    className={promptClassName}
                    promptHeight={promptHeight}
                >
                    {drawing.children}
                </InteractPrompt>
            ) : (
                <InteractPrompt
                    className={promptClassName}
                    promptHeight={promptHeight}
                />
            )}
        </>
    );
}

interface WorkshopPartProps
    extends
        WorkshopPromptProps,
        Pick<WorkshopProps, "children" | "buildingOffset"> {
    /** Hands the workshop's entity up, for its keeper. */
    onEntity: (entity: EntityHandle) => void;
}

function WorkshopPart({
    children,
    buildingOffset,
    onEntity,
    ...prompt
}: WorkshopPartProps) {
    //  Its batch's seconds from its spawn, which a restored wait counts.
    const isAccepted = useBehaviour(WorkshopBehaviour, {
        recipe: prompt.recipe.name,
        seconds: prompt.recipe.seconds,
    });
    const entity = useEntity();
    useEffect(() => onEntity(entity), [entity, onEntity]);
    if (!isAccepted) return null;
    return (
        <>
            <WorkshopPrompt {...prompt} />
            <Views>
                <group position={buildingOffset}>{children}</group>
            </Views>
        </>
    );
}

/** `collider` moved by `offset`, each of its parts. */
function shiftCollider(
    collider: ColliderDeclaration,
    [x, y, z]: Position = [0, 0, 0],
): ColliderDeclaration {
    const parts = Array.isArray(collider) ? collider : [collider];
    return parts.map((part: ColliderOptions) => {
        const [px, py, pz] = part.offset ?? [0, 0, 0];
        return { ...part, offset: [px + x, py + y, pz + z] };
    });
}

/** A workshop: its prompt, its walls, its look and, once built, its
 *  keeper. A scene that places one lists `workshops({ recipes })` among
 *  its plugins with its recipe. */
export function Workshop({
    position,
    collider,
    radius = 1.6,
    keeper,
    door,
    ...part
}: WorkshopProps) {
    const [entity, setEntity] = useState<EntityHandle | null>(null);
    const state = useMachineState(WorkshopMachine, entity);
    const walls = useMemo(
        () => collider && shiftCollider(collider, part.buildingOffset),
        [collider, part.buildingOffset],
    );
    const { cost, buildStages = 1 } = part.recipe;
    const traits = useMemo(
        () => [
            BuildStageTrait({ cost, buildStages }),
            ...(door ? [DoorTrait({ door: door.name })] : []),
        ],
        [cost, buildStages, door],
    );
    return (
        <>
            <Entity
                name={part.recipe.name}
                position={position}
                traits={traits}
                {...(walls && { collider: walls })}
            >
                <WorkshopPart radius={radius} onEntity={setEntity} {...part} />
            </Entity>
            {state && state !== "unbuilt" && keeper}
        </>
    );
}
