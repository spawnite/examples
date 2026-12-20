import type { Position } from "@spawnite/engine";
import { measureLength, readTrait, type World } from "@spawnite/engine/core";
import { HayknotAct, HayknotTrait } from "../combat/hayknots";
import { isDodgeResting } from "./dodgeCue";
import { DodgeShowingTrait, ShowingAct } from "./dodgeShowing";
import { gladeThoughtMoments } from "./gladeThoughts";
import {
    findDummy,
    findGoalPlace,
    findGuideWaypoint,
    findPlayersCharacter,
    GuideStep,
    isBuyingWoodlot,
    readFoot,
    readLedStep,
    readMouthBuild,
    readShipDockHour,
} from "./guide";
import { FarmItem } from "./items";
import { RoadTrait } from "./maps";
import { findShownOrder, OrderKind } from "./bestOrder";
import { GatherableTrait } from "../kits/diorama-village";
import { isMomentWaiting } from "./moments";

//  What the guide's dog barks, and what it means: two to four words, which
//  a player reads at a glance while they walk. The wording is a first
//  draft for review in play.

/** Each line's meaning, shown in brackets after the bark. */
export const dogLines = {
    comeAlong: "This way!",
    axe: "Grab the axe!",
    oaks: "Chop these!",
    bench: "Make a sword!",
    post: "Hit the dummy!",
    watchMe: "Watch me!",
    stepBack: "Step back!",
    nowYou: "Now you!",
    dodged: "Good one!",
    road: "Home is north!",
    clear: "Clear them out!",
    hoe: "Grab the hoe!",
    dig: "Dig here!",
    sow: "Plant wheat!",
    water: "Water grows it faster!",
    grow: "Let it grow!",
    harvest: "It's ready!",
    sell: "Sell it here!",
    market: "To the market!",
    gather: "Wood and stone!",
    build: "Build here!",
    grind: "Make flour!",
    bake: "Bake bread!",
    hire: "Hire them!",
    meet: "Say hello!",
    repair: "Repair this house!",
    open: "Open it up!",
    cart: "Watch the cart!",
    order: "Fill the order!",
    request: "Fill the request!",
    onward: "Down the road!",
    ship: "Load the ship!",
    wait: "Wait for the ship!",
    forge: "To the smith!",
    bridge: "Over the bridge!",
    mine: "Mine here!",
} as const;

/** One of the dog's lines. */
export type DogLineName = keyof typeof dogLines;

/** The line each step opens on. A step a villager or the board names
 *  aloud, such as the board's requests, has none: one voice at a time. */
const stepLines: Partial<Record<GuideStep, DogLineName>> = {
    [GuideStep.FellOaks]: "oaks",
    [GuideStep.CraftWeapon]: "bench",
    [GuideStep.TrainPost]: "post",
    [GuideStep.TravelFarm]: "road",
    [GuideStep.ClearLane]: "clear",
    [GuideStep.ClearYard]: "clear",
    [GuideStep.Till]: "dig",
    [GuideStep.Sow]: "sow",
    [GuideStep.Water]: "water",
    [GuideStep.Grow]: "grow",
    [GuideStep.Harvest]: "harvest",
    [GuideStep.Sell]: "sell",
    [GuideStep.ClearStall]: "clear",
    [GuideStep.Gather]: "gather",
    [GuideStep.ClearMeadow]: "clear",
    [GuideStep.BuildMill]: "build",
    [GuideStep.Grind]: "grind",
    [GuideStep.BuildBakery]: "build",
    [GuideStep.Bake]: "bake",
    [GuideStep.Hire]: "hire",
    [GuideStep.MeetElder]: "meet",
    [GuideStep.RepairFarmhand]: "repair",
    [GuideStep.HireFarmhand]: "hire",
    [GuideStep.RepairWoodcutter]: "repair",
    [GuideStep.HireWoodcutter]: "hire",
    [GuideStep.BuildVillageBakery]: "build",
    [GuideStep.RepairBaker]: "repair",
    [GuideStep.HireBaker]: "hire",
    [GuideStep.RepairCartDriver]: "repair",
    [GuideStep.HireCartDriver]: "hire",
    [GuideStep.CartRun]: "cart",
    [GuideStep.FillOrder]: "order",
    [GuideStep.TravelHarbour]: "onward",
    [GuideStep.MeetHarbour]: "meet",
    [GuideStep.BuildQuay]: "build",
    [GuideStep.LoadShip]: "ship",
    [GuideStep.OpenHill]: "open",
    [GuideStep.RepairStallkeeper]: "repair",
    [GuideStep.HireStallkeeper]: "hire",
    [GuideStep.RepairQuayHand]: "repair",
    [GuideStep.HireQuayHand]: "hire",
    [GuideStep.RepairCarter]: "repair",
    [GuideStep.BuildCraftStreet]: "build",
    [GuideStep.ShipOnItsOwn]: "wait",
    [GuideStep.TravelMine]: "onward",
    [GuideStep.MineCopper]: "mine",
    [GuideStep.MineWorkings]: "mine",
    [GuideStep.ForgeTool]: "forge",
    [GuideStep.CrossDrift]: "bridge",
    [GuideStep.HireMiner]: "hire",
    [GuideStep.CutVein]: "mine",
};

/** The line past the last chapter, by the kind of order the plate shows,
 *  and with none the market's, where the plate sends the player then. */
const orderLines: Record<OrderKind, DogLineName> = {
    [OrderKind.Ship]: "ship",
    [OrderKind.Request]: "request",
};

/** The line `step` opens on, past the last chapter the line of the
 *  `order` the plate shows, before the dog's place picks between it and
 *  leading on. */
export function readStepLine(
    step: GuideStep,
    order: OrderKind | null,
): DogLineName | null {
    if (step === GuideStep.BestOrder)
        return order ? orderLines[order] : "market";
    return stepLines[step] ?? toolLines[step] ?? null;
}

/** The showing's lines, which come back with each showing. */
export const showingLines: readonly DogLineName[] = [
    "watchMe",
    "stepBack",
    "nowYou",
];

/** Metres from a tool to pull at which the dog names it. */
const toolReach = 3.5;

/** The line that names each tool the player pulls free, near it. */
const toolLines: Partial<Record<GuideStep, DogLineName>> = {
    [GuideStep.PullAxe]: "axe",
    [GuideStep.TakeHoe]: "hoe",
};

/** Metres from a site to build, repair or open, a villager to hire or the
 *  forge at which the dog names the work, about where it stands in view:
 *  from afar it only leads on. */
const siteReach = 8;

/** The lines that name the work at a site, said only near it. */
const siteLines: ReadonlySet<DogLineName> = new Set([
    "build",
    "repair",
    "open",
    "mine",
    "bridge",
    "hire",
    "forge",
]);

/** The showing's line for what the dog does now. */
function readShowingLine(world: World): DogLineName | null {
    const held = world.get(DodgeShowingTrait);
    const dummy = findDummy(world);
    const knot = dummy && readTrait(dummy, HayknotTrait);
    switch (held?.act) {
        case ShowingAct.Call:
        case ShowingAct.RunIn:
            return "watchMe";
        case ShowingAct.Dare:
            return knot?.act === HayknotAct.Tell ? "stepBack" : "watchMe";
        case ShowingAct.HopBack:
        case ShowingAct.Watch:
            return "stepBack";
        case ShowingAct.HandOver:
            return "nowYou";
        default:
            return null;
    }
}

/** The line the moment asks of the dog, or null for none, such as while a
 *  thought of the player's own stands: one voice at a time. */
export function readDogLine(world: World): DogLineName | null {
    if (gladeThoughtMoments.some((moment) => isMomentWaiting(world, moment)))
        return null;
    const shown = readShowingLine(world);
    if (shown) return shown;
    const step = readLedStep(world);
    if (isDodgeResting(world, step)) return "dodged";
    //  Short of the sword's wood, the bench's step leads to an oak: the
    //  dog names the oaks, and keeps quiet while the oak regrows.
    const woodLead =
        step === GuideStep.CraftWeapon ? findGuideWaypoint(world) : undefined;
    if (woodLead?.need === FarmItem.Wood)
        return woodLead.isWaiting
            ? null
            : readStepLine(GuideStep.FellOaks, null);
    const toolLine = toolLines[step];
    //  Alder's hire waits on the woodlot, bought at its sign, and a room
    //  of the mine on its boarded mouth.
    const isOpening =
        isBuyingWoodlot(world, step) || !!readMouthBuild(world, step);
    const waypoint =
        step === GuideStep.ForgeTool ? findGuideWaypoint(world) : undefined;
    //  Short of the copper a tool takes, the forge's step leads to a seam.
    const isForgeSeam = !!waypoint?.entity.has(GatherableTrait);
    const character = findPlayersCharacter(world);
    //  Past the last chapter, the order the plate shows.
    const order =
        step === GuideStep.BestOrder && character
            ? (findShownOrder(world, character)?.kind ?? null)
            : null;
    const stepLine = isOpening
        ? "open"
        : isForgeSeam
          ? "mine"
          : readStepLine(step, order);
    //  Corin's own load: a lead to the ship's goods or the store is a way
    //  to go, and a rest waits on the ship only while none stands berthed.
    //  A berthed one waits on Corin or a good's source, which nothing names.
    if (step === GuideStep.ShipOnItsOwn) {
        const lead = findGuideWaypoint(world);
        if (lead && !lead.isResting && !lead.isWaiting) return "comeAlong";
        return readShipDockHour(world, step) === undefined ? null : stepLine;
    }
    const isSiteLine = stepLine !== null && siteLines.has(stepLine);
    if (!toolLine && !isSiteLine) return stepLine;
    const feet = readFoot(character);
    const lead = waypoint ?? findGuideWaypoint(world);
    //  A lead that waits, such as a villager home for the night, has
    //  nowhere to point.
    if (!character || !feet || lead?.isWaiting) return null;
    const readAway = ([x, , z]: Position) =>
        measureLength(feet[0] - x, feet[2] - z);
    if (toolLine) {
        const tool = readFoot(lead?.entity);
        if (!tool) return null;
        return readAway(tool) > toolReach ? "comeAlong" : toolLine;
    }
    //  Short of a good the guide marks its source, and off the site's map
    //  or its room a road: the dog names the work only at the site itself.
    const place = isForgeSeam
        ? lead?.entity
        : lead?.need === undefined
          ? findGoalPlace(world, character, step)
          : undefined;
    const site = place && !place.has(RoadTrait) ? readFoot(place) : undefined;
    return site && readAway(site) <= siteReach ? stepLine : "comeAlong";
}
