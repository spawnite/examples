import {
    ControlledTrait,
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    findCharacter,
    findCharacterPlayer,
    findEntity,
    findWalletHolder,
    InteractChoiceTrait,
    measureLength,
    Not,
    readCoins,
    readEach,
    readEvents,
    setTrait,
    spendCoins,
    TransformTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countItem, removeItem } from "@spawnite/engine/inventory";
import { FieldAct } from "../kits/diorama-village";
import { forgeOffers, isCraftStreetBuilt } from "./craftStreet";
import { FarmItem } from "./items";
import { LeftMapTrait } from "./maps";
import {
    isActing,
    isThirsty,
    playFieldAct,
    PlotTrait,
    PlotWateredEvent,
    refusePress,
    soakPlot,
} from "./plot";
import { isShopOpen } from "./shops";
import { ForgedTrait, ForgeTool, isForged } from "./forged";

//  The smith's forge on the craft street, the farm's rules and not the
//  kit's. Stardew Valley's Clint upgrades a tool for bars and gold, and
//  Sun Haven's and Forager's better tools swing for more; here the smith
//  forges each of three tools once, for the mine's copper ore and coins, at the
//  shops' hours, and each changes a thing the player does on every map.

/** On the forge's anvil, where a press opens its offers. */
export const ForgeTrait = defineTrait("forge", {});

const forges = createQuery(ForgeTrait);

/** The forge's anvil, where the harbour stands. */
export const findForge = (world: World) => findEntity(world, forges);

/** Whether the forge works now: its anvil stands on a built street and
 *  the smith keeps the shops' hours, the same rule a forging is refused
 *  by. */
export const isForgeWorking = (world: World) =>
    !!findForge(world) && isCraftStreetBuilt(world) && isShopOpen(world);

/** The cheapest tool not yet forged, by its copper ore, or null once all
 *  three are. */
export function findCheapestForging(world: World): ForgeTool | null {
    let cheapest: ForgeTool | null = null;
    for (const tool of Object.values(ForgeTool))
        if (
            !isForged(world, tool) &&
            (cheapest === null ||
                forgeOffers[tool].copperOre < forgeOffers[cheapest].copperOre)
        )
            cheapest = tool;
    return cheapest;
}

/** A tool the smith forged, on the forge, and for whom. */
export const ToolForgedEvent = defineEvent(
    "toolForged",
    () => ({ tool: ForgeTool.Pickaxe as ForgeTool, by: null as Entity | null }),
    { entities: { by: WhenAbsent.Null } },
);

/** Why a forging was turned away. */
export enum ForgeRefusal {
    NoCharacter = "no-character",
    StreetShut = "street-shut",
    SmithAway = "smith-away",
    TooFar = "too-far",
    Forged = "forged",
    ShortCopperOre = "short-copper-ore",
    ShortCoins = "short-coins",
}

/** What `forgeTool` takes: who asks, and for which tool. */
export interface ForgeToolOptions {
    buyer: Entity;
    tool: ForgeTool;
}

/** Forges `tool` for `buyer` at the anvil: the street built, the smith
 *  in the shops' hours, the anvil the buyer's press would choose, the tool
 *  not forged yet, and the bag and the wallet covering its ore and coins, both taken
 *  together or neither. Returns the refusal, or null once forged. A
 *  short bag or wallet shakes the anvil's prompt and pulses the coins,
 *  as every short press does. */
export function forgeTool(
    step: AuthoritativeStep,
    { buyer, tool }: ForgeToolOptions,
): ForgeRefusal | null {
    const forge = findForge(step.world);
    if (!forge || !isCraftStreetBuilt(step.world))
        return ForgeRefusal.StreetShut;
    if (!isShopOpen(step.world)) return ForgeRefusal.SmithAway;
    //  The press point the anvil's prompt and card answer to, so a farmer
    //  forges only where the card opens, and never from beside the smith.
    const choice = findCharacterPlayer(step.world, buyer)?.get(
        InteractChoiceTrait,
    )?.interactable;
    if (choice !== forge) return ForgeRefusal.TooFar;
    if (isForged(step.world, tool)) return ForgeRefusal.Forged;
    const { copperOre, coins } = forgeOffers[tool];
    if (countItem(buyer, FarmItem.CopperOre) < copperOre) {
        refusePress(step, forge, buyer, coins);
        return ForgeRefusal.ShortCopperOre;
    }
    if (!spendCoins(step, findWalletHolder(step.world, buyer), coins)) {
        refusePress(step, forge, buyer, coins);
        return ForgeRefusal.ShortCoins;
    }
    removeItem(step, buyer, { item: FarmItem.CopperOre, count: copperOre });
    setTrait(step, step.world, ForgedTrait, {
        tools: [...(step.world.get(ForgedTrait)?.tools ?? []), tool],
    });
    if (!isActing(step.world, buyer))
        playFieldAct(step, buyer, forge, FieldAct.HandOver);
    emitEvent(step, ToolForgedEvent, { tool, by: buyer }, { entity: forge });
    return null;
}

/** Whether `player`'s bag and wallet cover `tool`, not yet forged, which
 *  the forge's card reads to light it. */
export function canForge(world: World, player: Entity, tool: ForgeTool) {
    const character = findCharacter(world, player);
    const { copperOre, coins } = forgeOffers[tool];
    return (
        !!character &&
        !isForged(world, tool) &&
        countItem(character, FarmItem.CopperOre) >= copperOre &&
        readCoins(findWalletHolder(world, character)) >= coins
    );
}

//  A plot's middle stands 8 to 10 m from its neighbour's, with about 3 m
//  of path between their soil, so the reach runs from edge to edge.
/** Metres from a watered plot's soil within which the wide can's pour
 *  waters every thirsty plot's soil too. */
export const wideCanReach = 4;

/** Metres between the soil of `plot` and of `other`, 0 where they touch:
 *  each a plot's columns by its rows, a metre a cell. */
function measurePlotGap(plot: Entity, other: Entity) {
    const at = plot.get(TransformTrait)?.position;
    const otherAt = other.get(TransformTrait)?.position;
    const size = plot.get(PlotTrait);
    const otherSize = other.get(PlotTrait);
    if (!at || !otherAt || !size || !otherSize) return Infinity;
    const across = Math.max(
        0,
        Math.abs(at.x - otherAt.x) - (size.columns + otherSize.columns) / 2,
    );
    const deep = Math.max(
        0,
        Math.abs(at.z - otherAt.z) - (size.rows + otherSize.rows) / 2,
    );
    return measureLength(across, deep);
}

const standingPlots = createQuery(PlotTrait, TransformTrait, Not(LeftMapTrait));

/** The plots a pour reaches this step, kept at module scope so the
 *  system builds no array. */
const reached: Entity[] = [];

/** Waters every thirsty plot within `wideCanReach` of `poured`'s soil,
 *  a hand's tended plot among them, as the wide can's splash does. */
export function splashWideCan(step: AuthoritativeStep, poured: Entity) {
    reached.length = 0;
    readEach(step.world, standingPlots, (_, plot) => {
        if (
            plot !== poured &&
            isThirsty(plot) &&
            measurePlotGap(poured, plot) <= wideCanReach
        )
            reached.push(plot);
    });
    for (const plot of reached) soakPlot(step, plot);
}

/** Splashes from each plot the player poured on, once the wide can is
 *  forged. A villager's own pour keeps a can of theirs. */
export function pourWideCan(step: AuthoritativeStep) {
    //  Read before the can is forged too, so it starts from its own pours.
    const waterings = readEvents(step, PlotWateredEvent);
    if (!isForged(step.world, ForgeTool.WateringCan)) return;
    for (const { entity, record } of waterings)
        if (entity && record.by?.has(ControlledTrait))
            splashWideCan(step, entity);
}
