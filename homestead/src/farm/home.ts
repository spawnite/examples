import {
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    findEntity,
    findWalletHolder,
    InteractedEvent,
    readEvents,
    setTrait,
    spendCoins,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import type { Position } from "@spawnite/engine";
import {
    BuildStageTrait,
    FieldAct,
    RoofTexture,
    WallTexture,
} from "../kits/diorama-village";
import { villagePlaces } from "../maps/villagePlaces";
import { raiseRepairStage } from "./houses";
import { FarmItem } from "./items";
import { isActing, playFieldAct, refusePress } from "./plot";

//  Graveyard Keeper and most role-playing games set a paid inn night
//  beside a free bed at a home the player owns, and Stardew Valley sells
//  its farmhouse's upgrades once each from the carpenter. The village's
//  last boarded house is the player's to buy at its sign, as a locked
//  plot is, and to repair in stages as the villagers' houses are; whole,
//  it is a bed that costs nothing.

//  The farm's seasons are seven days, so the house pays for itself in
//  one season of nights at the inn: 80 coins at the sign and 60 over the
//  repair, 140 coins, seven nights at 20. Wood and stone carry no stall
//  price, so they count in no payback. It costs under the farmhand's 150
//  coins, the cheapest villager's house, with that house's wood and
//  stone, as a smaller house of planks and thatch. A first pick,
//  to tune after playing.
/** The player's house: its price at the sign, its repair's cost and
 *  stages, and its place and look. */
export const homeRules = {
    price: 80,
    cost: {
        coins: 60,
        items: { [FarmItem.Wood]: 6, [FarmItem.Stone]: 3 },
    },
    buildStages: 3,
    position: villagePlaces.home,
    sign: villagePlaces.homeSign,
    signYawRadians: villagePlaces.homeSignYawRadians,
    width: 5,
    depth: 4,
    wall: WallTexture.Planks,
    roof: RoofTexture.Thatch,
    stories: 1 as const,
    seed: 83,
    signSeed: 85,
};

/** The house's door's foot, in the middle of its front. */
export const homeDoorPosition: Position = [
    homeRules.position[0],
    homeRules.position[1],
    homeRules.position[2] + homeRules.depth / 2,
];

/** On the player's house: whether the player has bought it. Its repair's
 *  stages are the kit's `BuildStageTrait` beside it. */
export const HomeTrait = defineTrait("home", { isBought: false });

/** A house its sign sold, on the house, and to whom. */
export const HomeBoughtEvent = defineEvent(
    "homeBought",
    () => ({ by: null as Entity | null }),
    { entities: { by: WhenAbsent.Null } },
);

/** On the house's sign: the house a press there buys. */
export const HomeSignTrait = defineTrait(
    "homeSign",
    { home: null as Entity | null },
    { entities: ["home"] },
);

const homes = createQuery(HomeTrait);

/** The player's house, where the village stands. */
export const findHome = (world: World) => findEntity(world, homes);

/** Whether `home` is bought and its repair stands finished. */
export function isHomeWhole(home: Entity) {
    const build = home.get(BuildStageTrait);
    return (
        !!home.get(HomeTrait)?.isBought &&
        !!build &&
        build.stage >= build.buildStages
    );
}

/** Buys the house at each pressed sign whose price the presser's wallet
 *  covers; a press short of it buys nothing and is refused. */
export function takeHomeSignPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const home = entity?.get(HomeSignTrait)?.home;
        const buyer = record.by;
        if (!entity || !home || !buyer || home.get(HomeTrait)?.isBought)
            continue;
        if (isActing(step.world, buyer)) continue;
        if (
            !spendCoins(
                step,
                findWalletHolder(step.world, buyer),
                homeRules.price,
            )
        ) {
            refusePress(step, entity, buyer, homeRules.price);
            continue;
        }
        setTrait(step, home, HomeTrait, { isBought: true });
        playFieldAct(step, buyer, entity, FieldAct.HandOver);
        emitEvent(step, HomeBoughtEvent, { by: buyer }, { entity: home });
    }
}

/** Raises the bought house's repair a stage at each press that pays
 *  one; an unbought house takes no press. */
export function takeHomePresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (entity?.get(HomeTrait)?.isBought && presser)
            raiseRepairStage(step, entity, presser);
    }
}
