import { islandLevels } from "../land/levels";
import { BoatOffer } from "../dock/boat";
import { Palette, palettes } from "../brand/palettes";
import { bookSlots } from "../juice/bottleBook";
import { blends, isBlend, Recipe } from "../juice/recipes";
import { findDockTaskRow } from "../dock/dockBoard";
import { FairMark, findFairThemeById } from "../dock/festival";
import {
    HelperJob,
    HelperTraining,
    readPressName,
    findJobTraining,
    nameTraining,
} from "../workers/helpers";
import { IslandAction, type IslandLogEntry } from "../records/islandRecord";
import { pavilionStages } from "../juice/pavilion";
import { findTrailDiscovery } from "../trail/trail";
import { findUpgradeCard } from "./shopCatalog";

//  A log line in words, as the menu's log and the toasts both say it.

/** "an orange", "a lime". */
function withArticle(word: string) {
    return `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;
}

/** An upgrade by its shop card's name, "faster handle". */
function nameUpgrade(upgrade: string) {
    const name = findUpgradeCard(upgrade)?.item.name;
    return (name ?? upgrade.replaceAll("-", " ")).toLowerCase();
}

/** A recipe log line's press and recipe, from its `0:citrus-twist`. */
function readRecipeThing(thing: string) {
    const [press, recipe] = thing.split(":");
    const known = Object.values(Recipe).find((each) => each === recipe);
    return { press: Number(press), recipe: known ?? Recipe.Plain };
}

/** The pavilion's stage a build log line names, from its `pavilion:1`. */
function readStageThing(thing: string) {
    return pavilionStages[Number(thing.split(":")[1])];
}

/** A recipe as the board names it: "plain juice", "Citrus Twist". */
export function nameRecipe(recipe: Recipe) {
    return isBlend(recipe) ? blends[recipe].name : "plain juice";
}

/** The HUD's picture of a recipe: its blend's, or the plain bottle. */
export function readRecipePicture(recipe: Recipe) {
    return isBlend(recipe) ? recipe : "juice-bottle";
}

/** Each boat offer as its card names it. */
export const offerNames: Record<BoatOffer, string> = {
    [BoatOffer.Trader]: "The island trader",
    [BoatOffer.Contract]: "Captain Rosa's contract",
    [BoatOffer.Rush]: "Captain Rosa's rush order",
};

/** An offer log line's offer, from its thing. */
function readOfferThing(thing: string) {
    return Object.values(BoatOffer).find((each) => each === thing);
}

/** A training log line's job and training, from its `bottler:speed`. */
function readTrainingThing(thing: string) {
    const [job, training] = thing.split(":");
    return {
        job:
            Object.values(HelperJob).find((each) => each === job) ??
            HelperJob.Picker,
        training:
            Object.values(HelperTraining).find((each) => each === training) ??
            HelperTraining.None,
    };
}

/** A bottle book slot, by its key. */
function findSlot(key: string) {
    return bookSlots.find((slot) => slot.key === key);
}

/** Each fair mark's picture, the award it lands. */
export const markPictures: Record<FairMark, string> = {
    [FairMark.Label]: "fair-label",
    [FairMark.Pennant]: "fair-pennant",
    [FairMark.Plaque]: "fair-plaque",
};

/** Who did it: the player, or the crew for a hired islander. */
export function nameActor({ name }: IslandLogEntry) {
    return name || "The crew";
}

/** The HUD's picture of what the entry acted on, as its shop card shows
 *  it: a fruit's tree, an upgrade, a piece, a hire's job, a recipe or a
 *  bottle. */
export function readActionPicture({ action, thing }: IslandLogEntry) {
    if (action === IslandAction.Planted) return `${thing}-tree`;
    if (action === IslandAction.SetRecipe)
        return readRecipePicture(readRecipeThing(thing).recipe);
    if (action === IslandAction.Built)
        return readStageThing(thing)?.picture ?? "pavilion-bar";
    if (action === IslandAction.Bought)
        return findUpgradeCard(thing)?.item.picture ?? "shop-crate";
    if (action === IslandAction.ChoseOffer) return "boat";
    if (action === IslandAction.FirstSold)
        return findSlot(thing)?.picture ?? "juice-bottle";
    if (action === IslandAction.PickedGolden) return `${thing}-golden`;
    if (action === IslandAction.Finished || action === IslandAction.Chose)
        return findDockTaskRow(thing)?.picture ?? "boat";
    if (action === IslandAction.Trained) return readTrainingThing(thing).job;
    if (action === IslandAction.Found || action === IslandAction.BroughtHome)
        return findTrailDiscovery(thing)?.picture ?? "mangrove-trail";
    if (action === IslandAction.TideLaid) return "mangrove-trail";
    if (action === IslandAction.FairMark) {
        const mark = Object.values(FairMark).find((each) => each === thing);
        return mark ? markPictures[mark] : "fair-pennant";
    }
    if (action === IslandAction.FairOpened) return "fair-pennant";
    if (action === IslandAction.HidPlaqueName) return "fair-plaque";
    if (action === IslandAction.ClearedBookName)
        return findSlot(thing)?.picture ?? "juice-bottle";
    if (action === IslandAction.Branded) return "island-brand";
    if (action === IslandAction.Leveled)
        return islandLevels[Number(thing) - 1]?.picture ?? "second-cove";
    if (action === IslandAction.Hired && thing === "worker")
        return "island-worker";
    return thing;
}

/** What the entry's player did: "planted a lime tree". */
export function describeAction({ action, thing }: IslandLogEntry) {
    switch (action) {
        case IslandAction.Planted:
            return `planted ${withArticle(thing)} tree`;
        case IslandAction.Bought:
            return `bought the ${nameUpgrade(thing)}`;
        case IslandAction.Placed:
            return `placed ${withArticle(thing)}`;
        case IslandAction.Moved:
            return `moved ${withArticle(thing)}`;
        case IslandAction.Stored:
            return `stored ${withArticle(thing)}`;
        case IslandAction.Hired:
            return `hired ${withArticle(thing)}`;
        case IslandAction.Trained: {
            const { job, training } = readTrainingThing(thing);
            const known = findJobTraining(job, training);
            return `trained the ${job}s in ${known ? nameTraining(known).toLowerCase() : training}`;
        }
        case IslandAction.SetRecipe: {
            const { press, recipe } = readRecipeThing(thing);
            return `set the ${readPressName(press)} to ${nameRecipe(recipe)}`;
        }
        case IslandAction.ChoseOffer: {
            const offer = readOfferThing(thing);
            const name = offer ? offerNames[offer] : thing;
            return `chose ${name.replace(/^The /, "the ")} for the next boat`;
        }
        case IslandAction.FirstSold:
            return `sold the first ${findSlot(thing)?.name ?? thing}`;
        case IslandAction.Built: {
            const name = readStageThing(thing)?.name ?? "a stage";
            return `finished the pavilion's stage: ${name}`;
        }
        case IslandAction.PickedGolden:
            return `picked the first golden ${thing}`;
        case IslandAction.Finished:
            return `finished ${findDockTaskRow(thing)?.name ?? "a dock task"}`;
        case IslandAction.Chose:
            return `chose ${findDockTaskRow(thing)?.name ?? "a dock task"}`;
        case IslandAction.TideLaid:
            return "filled a boat, and a new tide reached the mangrove trail";
        case IslandAction.Found:
            return `found the ${findTrailDiscovery(thing)?.name ?? "find"} on the mangrove trail`;
        case IslandAction.BroughtHome:
            return `brought the ${findTrailDiscovery(thing)?.name ?? "find"} home`;
        case IslandAction.Learned:
            return `learned ${blends[Recipe.MangroveCooler].name} from the trail's pages`;
        case IslandAction.FairMark:
            return `loaded the fair to its ${thing}`;
        case IslandAction.FairOpened:
            return `The ${findFairThemeById(thing)?.name ?? "fair"} is on: every bottle loaded onto a boat counts`;
        case IslandAction.HidPlaqueName:
            return "hid a name on a fair's plaque";
        case IslandAction.ClearedBookName:
            return `cleared the name on the ${findSlot(thing)?.name ?? thing} in the bottle book`;
        case IslandAction.Branded:
            return describeBranding(thing);
        case IslandAction.Leveled:
            return `upgraded the island to level ${thing}`;
    }
}

/** The entry's whole line: "Ada planted a lime tree", or a fair's
 *  opening, which nobody did, alone. */
export function describeEntry(entry: IslandLogEntry) {
    if (entry.action === IslandAction.FairOpened) return describeAction(entry);
    return `${nameActor(entry)} ${describeAction(entry)}`;
}

/** A brand change as its log line says it, from its `name`,
 *  `label:lagoon` or `signature:lime-juice`. */
function describeBranding(thing: string) {
    const [part, value = ""] = thing.split(":");
    if (part === "label") {
        const palette = Object.values(Palette).find((each) => each === value);
        return `put the ${palette ? palettes[palette].name : value} label on the brand`;
    }
    if (part === "signature")
        return `made ${findSlot(value)?.name ?? value} the brand's signature`;
    return "renamed the brand";
}

/** A day of the year, "12 Oct", in the player's own order. */
export const shortDate = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
});

/** How long ago, as World of Warcraft's guild bank log says it: "now",
 *  "5m ago", "2h ago", "3d ago". */
export function formatAgo(atSeconds: number, nowSeconds: number) {
    const seconds = Math.max(0, nowSeconds - atSeconds);
    if (seconds < 60) return "now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86_400)}d ago`;
}
