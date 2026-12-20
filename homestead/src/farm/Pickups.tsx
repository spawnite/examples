import { fruitPlop, holdfastCoin, pickup } from "@spawnite/assets/sounds";
import {
    readTrait,
    TransformTrait,
    useCharacter,
    useEvent,
    type EmittedEvent,
    type Entity,
} from "@spawnite/engine";
import { createRef } from "react";
import type { Vector3Tuple } from "three";
import {
    BuildStageAdvancedEvent,
    DebrisClearedEvent,
    debrisHoldSeconds,
    gatherableGiveSeconds,
    GatherableDepletedEvent,
    GatherableTrait,
    launchPickup,
    launchPickups,
    Pickups as KitPickups,
    WorkshopCollectedEvent,
    WorkshopStartedEvent,
    WorkshopTrait,
    type PickupLook,
} from "../kits/diorama-village";
import { FarmItem, isFarmItem } from "./items";
import {
    carrot,
    coin,
    cornEar,
    flourSack,
    loaf,
    log,
    rosette,
    sheaf,
    stone,
    coal,
    copperOre,
    ironOre,
    glowcaps,
    amethyst,
    ruby,
    fossil,
    acorn,
    egg,
    milkPail,
    apple,
    pear,
    applePie,
    breadPudding,
    carrotCake,
    cornMuffin,
} from "./painters";

/** The name the coins' pickups and their count go by, beside the items'. */
export const coinName = "coin";

/** The name a request's reputation flies and counts by: a rosette. */
export const reputationName = "reputation";

//  A log or a stone is a chunk the size of a sheaf or more, since at 0.7
//  and 0.6 m they read as flecks from the default zoom. A harvest's card
//  is smaller, since a plot throws eight of them and larger ones read as
//  icons over the field.
/** What flies into the character and out of it: a sheaf, a carrot or an
 *  ear of corn from a harvest, a log or a stone from clearing, a sack of flour from the mill, a loaf
 *  from the bakery and a coin from a sale, each by the name its count
 *  goes by. */
export const farmPickups = {
    [FarmItem.Wheat]: {
        name: FarmItem.Wheat,
        texture: sheaf,
        size: 0.65,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Carrot]: {
        name: FarmItem.Carrot,
        texture: carrot,
        size: 0.6,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Corn]: {
        name: FarmItem.Corn,
        texture: cornEar,
        size: 0.65,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Wood]: {
        name: FarmItem.Wood,
        texture: log,
        size: 0.95,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Stone]: {
        name: FarmItem.Stone,
        texture: stone,
        size: 0.85,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.CopperOre]: {
        name: FarmItem.CopperOre,
        texture: copperOre,
        size: 0.8,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Coal]: {
        name: FarmItem.Coal,
        texture: coal,
        size: 0.8,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.IronOre]: {
        name: FarmItem.IronOre,
        texture: ironOre,
        size: 0.8,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Glowcaps]: {
        name: FarmItem.Glowcaps,
        texture: glowcaps,
        size: 0.7,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Amethyst]: {
        name: FarmItem.Amethyst,
        texture: amethyst,
        size: 0.7,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Ruby]: {
        name: FarmItem.Ruby,
        texture: ruby,
        size: 0.6,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Fossil]: {
        name: FarmItem.Fossil,
        texture: fossil,
        size: 0.7,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Flour]: {
        name: FarmItem.Flour,
        texture: flourSack,
        size: 0.7,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Bread]: {
        name: FarmItem.Bread,
        texture: loaf,
        size: 0.7,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.TreeSeed]: {
        name: FarmItem.TreeSeed,
        texture: acorn,
        size: 0.6,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Egg]: {
        name: FarmItem.Egg,
        texture: egg,
        size: 0.45,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Milk]: {
        name: FarmItem.Milk,
        texture: milkPail,
        size: 0.65,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Apple]: {
        name: FarmItem.Apple,
        texture: apple,
        size: 0.5,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.Pear]: {
        name: FarmItem.Pear,
        texture: pear,
        size: 0.5,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.ApplePie]: {
        name: FarmItem.ApplePie,
        texture: applePie,
        size: 0.7,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.BreadPudding]: {
        name: FarmItem.BreadPudding,
        texture: breadPudding,
        size: 0.7,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.CarrotCake]: {
        name: FarmItem.CarrotCake,
        texture: carrotCake,
        size: 0.7,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [FarmItem.CornMuffin]: {
        name: FarmItem.CornMuffin,
        texture: cornMuffin,
        size: 0.6,
        popSound: fruitPlop,
        landSound: pickup,
    },
    [coinName]: {
        name: coinName,
        texture: coin,
        size: 0.5,
        popSound: pickup,
        landSound: holdfastCoin,
        //  A sale's coins shower over the counter, as Hay Day's do.
        mostInAir: 12,
    },
    [reputationName]: {
        name: reputationName,
        texture: rosette,
        size: 0.6,
        popSound: pickup,
        landSound: pickup,
    },
} as const satisfies Record<string, PickupLook>;

/** The HUD's counts a coin or a rosette flying into the player's own
 *  character lands on, at the top right. */
export const pickupTargets = {
    coins: createRef<HTMLSpanElement>(),
    reputation: createRef<HTMLSpanElement>(),
};

//  A good lands in the farmer, as Stardew Valley's and Minecraft's drops
//  do, so the eye stays on the character; the bag's button pulses at the
//  landing. Coins and reputation have no body in the world to hold them.
/** The HUD element a pickup named `name` lands on, or null for the
 *  character's chest: the coins' and the reputation's counts, and every
 *  good the character itself. */
export const readPickupLanding = (name: string) =>
    (name === coinName
        ? pickupTargets.coins
        : name === reputationName
          ? pickupTargets.reputation
          : null
    )?.current ?? null;

/** Seconds between two chunks a piece of debris throws. */
const chunkSeconds = 0.12;

/** The most pickups one payment or batch throws, and the seconds between
 *  two. */
const workshopBeats = { most: 12, stepSeconds: 0.07 };

/** Metres over the ground a workshop's pickups land in it and leave it. */
const doorHeight = 1.2;

/** Where a workshop's pickups go in and come out, before its door. */
function readDoor(workshop: Entity | null): Vector3Tuple | null {
    const at = workshop && readTrait(workshop, TransformTrait)?.position;
    return at ? [at.x, at.y + doorHeight, at.z] : null;
}

/** What a workshop takes flies from the page's own character into it, as
 *  Hay Day's goods fly into the building that uses them, and what it
 *  makes flies back out to the character. */
function useWorkshopFlights() {
    const character = useCharacter();
    const readChest = (): Vector3Tuple | null => {
        const at = character && readTrait(character, TransformTrait)?.position;
        return at ? [at.x, at.y + 0.9, at.z] : null;
    };
    //  Each delivery's share of the cost, as the stage it raised took it.
    useEvent(BuildStageAdvancedEvent, ({ entity, record }) => {
        const door = readDoor(entity);
        const chest = readChest();
        const { by, coins, items } = record;
        //  A workshop's delivery; a house's repair flies nothing.
        if (!door || !chest || !entity?.has(WorkshopTrait)) return;
        if (by !== character) return;
        const paid: [PickupLook, number][] = [];
        if (coins > 0) paid.push([farmPickups[coinName], coins]);
        for (const [item, count] of Object.entries(items))
            if (isFarmItem(item)) paid.push([farmPickups[item], count]);
        //  The coins first, then each material after them.
        paid.forEach(([look, total], index) =>
            launchPickups(look, {
                total,
                ...workshopBeats,
                from: chest,
                to: door,
                delaySeconds: index * 0.25,
            }),
        );
    });
    useEvent(
        WorkshopStartedEvent,
        ({ entity, record: { by, item, count } }) => {
            const door = readDoor(entity);
            const chest = readChest();
            if (!door || !chest || !isFarmItem(item) || by !== character)
                return;
            launchPickups(farmPickups[item], {
                total: count,
                ...workshopBeats,
                from: chest,
                to: door,
            });
        },
    );
    useEvent(
        WorkshopCollectedEvent,
        ({ entity, record: { by, item, count } }) => {
            const door = readDoor(entity);
            if (!door || !isFarmItem(item) || by !== character) return;
            launchPickups(farmPickups[item], {
                total: count,
                ...workshopBeats,
                from: door,
            });
        },
    );
}

/** A felled tree's or split boulder's yield flies, one for each it gave,
 *  into the character that gathered it, and a seed it dropped after them:
 *  in a room, maybe another player's. */
export function launchGatheredPickups({
    entity,
    record: { by, item, count, dropped, reward },
}: Pick<EmittedEvent<typeof GatherableDepletedEvent>, "entity" | "record">) {
    const at = entity && readTrait(entity, TransformTrait)?.position;
    const kind = entity && readTrait(entity, GatherableTrait)?.kind;
    if (!at || !kind || !by) return;
    const given: FarmItem[] = [];
    if (isFarmItem(item))
        for (let index = 0; index < count; index += 1) given.push(item);
    if (isFarmItem(dropped)) given.push(dropped);
    for (const { item: good, count: many } of reward ?? [])
        if (isFarmItem(good))
            for (let index = 0; index < many; index += 1) given.push(good);
    given.forEach((each, index) =>
        launchPickup(farmPickups[each], {
            from: [at.x, at.y + 0.5, at.z],
            delaySeconds: gatherableGiveSeconds[kind] + index * chunkSeconds,
            into: by,
        }),
    );
}

/** A cleared piece of debris throws its chunks into the character that
 *  cleared it. A gatherer gone before the event reached the page throws none. */
export function launchClearedPickups({
    entity,
    record: { kind, by, item, count },
}: Pick<EmittedEvent<typeof DebrisClearedEvent>, "entity" | "record">) {
    const at = entity && readTrait(entity, TransformTrait)?.position;
    if (!at || !by || !isFarmItem(item)) return;
    for (let index = 0; index < count; index += 1)
        launchPickup(farmPickups[item], {
            from: [at.x, at.y + 0.3, at.z],
            delaySeconds: debrisHoldSeconds[kind] + index * chunkSeconds,
            into: by,
        });
}

/** Every pickup in the air: the chunks each piece of debris throws as it
 *  clears, and each felled tree or split boulder as it gives, one for each
 *  it gave, and what each workshop takes and gives, a good landing in the
 *  character and a coin in the HUD where its count stands: mounted once,
 *  in the scene's `<Views>`. */
export function Pickups() {
    useWorkshopFlights();
    useEvent(GatherableDepletedEvent, launchGatheredPickups);
    useEvent(DebrisClearedEvent, launchClearedPickups);
    return <KitPickups landsOn={readPickupLanding} />;
}
