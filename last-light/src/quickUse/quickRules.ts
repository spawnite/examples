import {
    createQuery,
    DownedTrait,
    readTrait,
    Refusal,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type PredictedEntity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { countItem, HotbarTrait } from "@spawnite/engine/inventory";
import { endSprint, isSprinting } from "@spawnite/engine/sprinting";
import {
    HealRefusal,
    HealUseTrait,
    isHealItem,
    isHealJump,
    isHealSprintPress,
} from "../deep/heals";
import {
    endHeal,
    findHealRefusal,
    startHeal,
    stepHeal,
    type HealRefusalReason,
} from "../deep/healing";
import { readStandingCommands } from "../deep/downed";
import { throwFlare } from "../night/siege";
import { countFlares, findFlareNight } from "./flare";
import {
    flareThrowSeconds,
    QuickHandTrait,
    QuickItem,
    QuickRefusal,
    QuickShownTrait,
    readEmptyQuickHand,
    readQuickShown,
    type QuickHand,
} from "./quickHand";
import { quickUse } from "./quickUse.plugin";

//  Quick use's rules, on the room and on the player's own page. An item
//  taken in hand puts the hotbar's slot away and keeps it; a use runs while
//  its player holds it, and ends unspent as they let go, sprint, pick a
//  weapon or a tool, or go down, and a heal's on a jump too. A finish draws the kept slot again, and a
//  new use is a new press, as Arc Raiders' quick use item is used.

/** Every reason a quick use is refused: the heals' own and the flare's. */
export type QuickRefusalReason = HealRefusalReason | QuickRefusal;

/** Answers each quick use order of this step. */
export function takeQuickOrders(step: PredictedStep) {
    for (const order of readStandingCommands(step, [
        quickUse.commands.take,
        quickUse.commands.putAway,
        quickUse.commands.use,
        quickUse.commands.stopUse,
    ])) {
        const character = order.entity;
        const hand = readTrait(character, QuickHandTrait);
        if (!hand) {
            order.refuse(Refusal.NotHeld);
            continue;
        }
        switch (order.key) {
            case "take": {
                const { item } = order.payload;
                const refusal = findTakeRefusal(step.world, character, item);
                if (refusal) {
                    order.refuse(refusal);
                    break;
                }
                takeInHand(step, character, hand, item);
                order.accept();
                break;
            }
            case "use": {
                const refusal = startUse(step, character, {
                    hand,
                    item: order.payload.item,
                    pressedAtSeconds: order.atSeconds,
                });
                if (refusal) order.refuse(refusal);
                else order.accept();
                break;
            }
            case "putAway":
                putAway(step, character, hand);
                order.accept();
                break;
            case "stopUse":
                endUse(step, character);
                order.accept();
                break;
        }
    }
}

/** How many of `item` `character` has at hand: in the bag for a heal, of
 *  the night round them for the flare. */
export function countQuickItem(
    world: World,
    character: Entity,
    item: QuickItem,
) {
    return isHealItem(item)
        ? countItem(character, item)
        : countFlares(world, character);
}

/** Why `character` may not take `item` in hand now, or null, on either
 *  end. */
export function findTakeRefusal(
    world: World,
    character: Entity,
    item: QuickItem,
): HealRefusal.NoItem | QuickRefusal.NoFlares | null {
    if (countQuickItem(world, character, item) > 0) return null;
    return isHealItem(item) ? HealRefusal.NoItem : QuickRefusal.NoFlares;
}

/** Why `character` may not start to use `item` now, or null, on either
 *  end. */
export function findUseRefusal(
    world: World,
    character: Entity,
    item: QuickItem,
): QuickRefusalReason | null {
    if (isHealItem(item)) return findHealRefusal(character, item);
    if (character.has(DownedTrait)) return Refusal.Downed;
    return findTakeRefusal(world, character, item);
}

/** Takes `item` in `character`'s hand and selects it, over the item in
 *  hand, whose use ends unspent. The slot it puts away is read on the
 *  step's rules, after the step's picks: `stepQuickHands`. */
function takeInHand(
    step: PredictedStep,
    character: PredictedEntity,
    hand: QuickHand,
    item: QuickItem,
) {
    if (hand.inHand === item) return;
    endHeal(step, character);
    setTrait(step, character, QuickHandTrait, {
        ...hand,
        selected: item,
        inHand: item,
        isTaking: hand.isTaking || !hand.inHand,
        throwSecondsLeft: 0,
    });
}

/** What starts a use of a quick item: the hand, the item and the room's
 *  clock as the player pressed for it. */
interface QuickUseStart {
    hand: QuickHand;
    item: QuickItem;
    pressedAtSeconds: number;
}

/** Starts `character`'s use of `start.item`, the one in hand. Answers the
 *  refusal, or null. */
function startUse(
    step: PredictedStep,
    character: PredictedEntity,
    { hand, item, pressedAtSeconds }: QuickUseStart,
): QuickRefusalReason | null {
    if (character.has(DownedTrait)) return Refusal.Downed;
    if (hand.inHand !== item) return Refusal.NotHeld;
    const refusal = findUseRefusal(step.world, character, item);
    if (refusal) return refusal;
    if (isHealItem(item))
        return startHeal(step, character, { item, pressedAtSeconds });
    if (hand.throwSecondsLeft > 0) return HealRefusal.Using;
    endSprint(step, character);
    setTrait(step, character, QuickHandTrait, {
        ...hand,
        throwSecondsLeft: flareThrowSeconds,
    });
    return null;
}

/** Ends `character`'s use, spending nothing: the item stays in hand. */
function endUse(step: PredictedStep, character: PredictedEntity) {
    endHeal(step, character);
    const hand = readTrait(character, QuickHandTrait);
    if (hand?.throwSecondsLeft)
        setTrait(step, character, QuickHandTrait, {
            ...hand,
            throwSecondsLeft: 0,
        });
}

/** Puts `character`'s quick item away, its use ended unspent, and draws
 *  the slot put away for it, where no other slot is in hand already. */
function putAway(
    step: PredictedStep,
    character: PredictedEntity,
    hand: QuickHand,
) {
    if (!hand.inHand) return;
    //  Read before the hand empties, which writes the same record.
    const { isTaking, previousHotbarSlot } = hand;
    emptyHand(step, character, hand);
    if (
        isTaking ||
        previousHotbarSlot === null ||
        readSelectedSlot(character) !== null
    )
        return;
    setTrait(step, character, HotbarTrait, {
        selectedHotbarSlot: previousHotbarSlot,
    });
}

/** Empties `character`'s quick hand, its use ended unspent. */
function emptyHand(
    step: PredictedStep,
    character: PredictedEntity,
    hand: QuickHand,
) {
    endHeal(step, character);
    setTrait(
        step,
        character,
        QuickHandTrait,
        readEmptyQuickHand(hand.selected),
    );
}

/** The hotbar slot `character` has in hand, or null. */
const readSelectedSlot = (character: PredictedEntity) =>
    readTrait(character, HotbarTrait)?.selectedHotbarSlot ?? null;

const hands = createQuery(QuickHandTrait, HealUseTrait);

/** Steps each quick item in hand: puts the hotbar's slot away for one just
 *  taken, ends what a down, a pick, a sprint, a heal's jump or a bag with
 *  none left ends, and finishes a use whose time ran out. */
export function stepQuickHands(step: PredictedStep) {
    step.readEachPredicted(hands, ([hand], character) => {
        if (hand.inHand) stepHand(step, character, { ...hand });
        showQuickItem(step, character);
    });
}

/** Writes what `character`'s quick hand shows every page, from the hand
 *  this step leaves, where it changed. */
function showQuickItem(step: PredictedStep, character: PredictedEntity) {
    const hand = readTrait(character, QuickHandTrait);
    const shown = readTrait(character, QuickShownTrait);
    if (!hand || !shown) return;
    const next = readQuickShown(hand);
    if (next.item !== shown.item || next.isLit !== shown.isLit)
        setTrait(step, character, QuickShownTrait, next);
}

function stepHand(
    step: PredictedStep,
    character: PredictedEntity,
    held: QuickHand,
) {
    if (character.has(DownedTrait)) {
        emptyHand(step, character, held);
        return;
    }
    if (readTrait(character, HealUseTrait)?.isEnded) {
        putAway(step, character, held);
        return;
    }
    let hand = held;
    const slot = readSelectedSlot(character);
    if (hand.isTaking) {
        //  After the step's own picks and put-aways: the item takes the
        //  hand as they left it.
        hand = { ...hand, isTaking: false, previousHotbarSlot: slot };
        setTrait(step, character, QuickHandTrait, hand);
        if (slot !== null)
            setTrait(step, character, HotbarTrait, {
                selectedHotbarSlot: null,
            });
    } else if (slot !== null) {
        emptyHand(step, character, hand);
        return;
    }
    if (hand.inHand && !countQuickItem(step.world, character, hand.inHand)) {
        putAway(step, character, hand);
        return;
    }
    if (isSprinting(character) || isHealEnded(step, character)) {
        endUse(step, character);
        return;
    }
    if (stepHeal(step, character) || stepThrow(step, character, hand))
        putAway(step, character, hand);
}

/** Steps `character`'s throw of a flare and answers whether it was thrown
 *  on this step. */
function stepThrow(
    step: PredictedStep,
    character: PredictedEntity,
    hand: QuickHand,
) {
    if (hand.throwSecondsLeft <= 0) return false;
    const throwSecondsLeft = Math.max(
        hand.throwSecondsLeft - step.deltaSeconds,
        0,
    );
    if (throwSecondsLeft > 0) {
        setTrait(step, character, QuickHandTrait, {
            ...hand,
            throwSecondsLeft,
        });
        return false;
    }
    if (step.authoritative) throwNightFlare(step, character);
    return true;
}

/** The room's part of a throw. */
function throwNightFlare(step: AuthoritativeStep, character: PredictedEntity) {
    const night = findFlareNight(step.world, character);
    if (night) throwFlare(step, night.siege, night.lantern);
}

/** Whether a fresh press of Shift or a jump ends `character`'s heal on the
 *  tick being stepped. A flare's throw keeps both rules it had. */
function isHealEnded(step: PredictedStep, character: PredictedEntity) {
    return isHealSprintPress(step, character) || isHealJump(step, character);
}
