import { bagLesson } from "./bagLesson";
import { dodgeLesson } from "./dodgeLesson";
import { skillLesson } from "./skillLesson";
import type { GoalWords } from "./goalPlate";
import { houseRules, VillageHouse } from "./houses";
import { type FarmItem, itemNames } from "./items";
import { gladeThoughts, gladeTitle } from "./gladeThoughts";
import { GuideMoment } from "./moments";
import { innNightPrice } from "./sleep";
import { walkKey } from "./farmer";

//  A lesson takes the plate's step row in its own words, as the
//  objective page sets it, beside the chain's steps in goalPlate.ts.

const baker = houseRules[VillageHouse.Baker].villager;
const farmhand = houseRules[VillageHouse.Farmhand].villager;
const carter = houseRules[VillageHouse.CartDriver].villager;

/** `moment`'s words on the plate, the crop lesson naming `crop`. */
export function readMomentWords(
    moment: GuideMoment,
    crop: FarmItem,
): GoalWords {
    switch (moment) {
        case GuideMoment.Sleep:
            return {
                title: "Sleep at the farmhouse",
                gain: "The night passes, and the crops grow on",
            };
        case GuideMoment.Inn:
            return {
                title: "Sleep at the inn",
                gain: `A bed for ${innNightPrice} coins, and the land runs on`,
            };
        case GuideMoment.Ship:
            return {
                title: "Load the ship",
                gain: "Coins for each crate, more for a full ship",
            };
        case GuideMoment.SpecialRequest:
            return {
                title: "Fill the harbour's request",
                gain: "Coins the stall would never pay",
            };
        case GuideMoment.Home:
            return {
                title: "Buy your own house",
                gain: "A free bed in the village, once repaired",
            };
        case GuideMoment.Hill:
            return {
                title: "Open the hill",
                gain: "Three houses for the harbour's villagers",
            };
        case GuideMoment.Rain:
            return {
                title: "Rain waters the plots",
                gain: "No can needed while it falls",
            };
        case GuideMoment.Neighbour:
            return {
                title: "Fill the board's requests",
                gain: "Trust that brings a neighbour",
            };
        case GuideMoment.AnotherCrop:
            return {
                title: `Plant ${itemNames[crop].many.toLowerCase()}`,
                gain: `Choose it at the stake, and ${farmhand} plants it`,
                isGainKept: true,
            };
        case GuideMoment.NewPlot:
            return {
                title: "Open a new plot",
                gain: "More land for wheat",
            };
        case GuideMoment.VillagePlot:
            return {
                title: "Buy a village plot",
                gain: `More fields for ${farmhand} to farm`,
            };
        case GuideMoment.Woodlot:
            return {
                title: "Grow wood in the woodlot",
                gain: "Plant a seed, chop the tree it grows",
                isGainKept: true,
            };
        case GuideMoment.Barn:
            return {
                title: "Feed the barn",
                gain: "Eggs and milk at dawn",
                isGainKept: true,
            };
        case GuideMoment.VillageBakery:
            return {
                title: "Build the village bakery",
                gain: "Puddings, muffins, cakes and pies",
            };
        case GuideMoment.Larder:
            return {
                title: "Fill the larder",
                gain: `${baker} bakes from what it holds`,
            };
        case GuideMoment.HillHouse:
            return {
                title: "Repair the hill's houses",
                gain: "Villagers to run the harbour",
            };
        case GuideMoment.Cart:
            return {
                title: `Run ${carter}'s cart`,
                gain: "The farm's bread, carted to the larder",
            };
        case GuideMoment.Plate:
            return {
                title: "Your next step shows here",
                gain: "Press it for the road ahead",
                isGainKept: true,
            };
        case GuideMoment.Book:
            return {
                title: "See what bread sells for",
                gain: "Why the farm needs a mill",
            };
        case GuideMoment.Bag:
            return {
                title: "Look in your bag",
                gain: "What you carry, by type",
            };
        case GuideMoment.Customers:
            return {
                title: "Villagers buy pastries",
                gain: "Each takes one from the bakery's crate and pays",
            };
        case GuideMoment.Arrival:
            return {
                title: "The land ran while you were away",
                gain: "Each map grows and works on without you",
            };
        case GuideMoment.Snow:
            return {
                title: "Snow fell",
                gain: "It melts slowly, and the crops grow on",
            };
        case GuideMoment.Store:
            return {
                title: "Stock the harbour's store",
                gain: "Villagers sell and ship from its shelves",
            };
        case GuideMoment.Shops:
            return {
                title: "Visit the craft street's shops",
                gain: "Upgrades for the farm and its jobs",
            };
        case GuideMoment.Smith:
            return {
                title: "Meet the smith",
                gain: "His forge waits for ore from the mine",
                isGainKept: true,
            };
        //  Its own card says it; no plate shows it.
        case GuideMoment.Title:
            return { title: gladeTitle.name, gain: "" };
        //  The movement coach says it; no plate shows it.
        case GuideMoment.Run:
            return {
                title: "Move",
                gain: `One press of ${walkKey.replace(/^Key/, "")} walks, the next runs`,
            };
        //  Its own line over the bag says it, and no plate shows it.
        case GuideMoment.FirstWood:
            return { title: bagLesson.line, gain: "" };
        //  Its own line over the dash's button says it, and no plate shows it.
        case GuideMoment.Dodge:
            return { title: dodgeLesson.line, gain: "" };
        //  Its own line over the slash's button says it, and no plate shows it.
        case GuideMoment.Skills:
            return { title: skillLesson.line, gain: "" };
        //  Its own line at the bottom says it; no plate shows it.
        case GuideMoment.ThoughtWake:
        case GuideMoment.ThoughtNearAxe:
        case GuideMoment.ThoughtFellOaks:
        case GuideMoment.ThoughtCraftWeapon:
        case GuideMoment.ThoughtTrainPost:
        case GuideMoment.ThoughtDodgeDummy:
        case GuideMoment.ThoughtTravelFarm:
            return { title: gladeThoughts[moment], gain: "" };
    }
}
