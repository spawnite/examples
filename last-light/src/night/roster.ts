import {
    findCharacter,
    readPlayerId,
    type DamageContext,
    type HitContext,
    type HitRule,
} from "@spawnite/engine/core";
import { readHitKind } from "../weapons/rules";
import { readBoostScale } from "./boost";
import { readHelperScale } from "../weapons/sustainedFire";
import { isHelper, isSealedOn, SiegeShadeTrait, SiegeTrait } from "./siege";
import { isPineSiege } from "../pine/eventTrait";
import { isInPineFight } from "../pine/reach";

//  The list's rule on a siege's creatures: only a player on a called
//  night's list hurts the creatures that night brought, and anyone may
//  hurt a watcher. A hit rule, so it holds wherever a hit meets
//  the creature: a shot's search and aim assist on a page.

/** Why the roster refuses a hit on a siege's creature. */
export enum RosterRefusal {
    /** The player behind the hit is not on the roster of the night the
     *  creature came for. */
    OffRoster = "off-roster",
    OutsidePineFight = "outside-pine-fight",
}

/** Why a siege creature spares a hit: its attacker is off the night's
 *  list or outside the Pine's fight. */
function findRosterRefusal({
    world,
    target,
    instigator,
}: HitContext): RosterRefusal | null {
    //  The roster, not the siege: a page holds every sealed roster, and
    //  only the sieges near it.
    const creature = target.get(SiegeShadeTrait);
    if (!creature) return null;
    //  A hit with no player behind it is no list's to refuse.
    const player = instigator?.player;
    if (!player) return null;
    if (creature.siege && isPineSiege(creature.siege)) {
        const character = findCharacter(world, player);
        return character && isInPineFight(creature.siege, character)
            ? null
            : RosterRefusal.OutsidePineFight;
    }
    const { sealedRoster } = creature;
    if (!sealedRoster) return null;
    const account = readPlayerId(player);
    return isSealedOn(sealedRoster, account) ? null : RosterRefusal.OffRoster;
}

/** The roster's hit rule. Its refusal stops a shot on the creature's
 *  body, as a shot the roster refused did nothing before. */
export const rosterHitRule: HitRule = {
    refusals: [RosterRefusal.OffRoster, RosterRefusal.OutsidePineFight],
    stops: [RosterRefusal.OffRoster, RosterRefusal.OutsidePineFight],
    findRefusal: findRosterRefusal,
};

/** The share of a hit's damage a helper's hit on a siege's creature
 *  deals: the gun's sustained fire held to the night's reference gun's
 *  (N2-25), from `readHelperScale`. 1 for every other hit. It scales the
 *  amount as it stands, the zone's multiplier in it, and reads no zone. */
export function readHelperHitScale({
    target,
    instigator,
    damage,
}: DamageContext): number {
    const siege = target.get(SiegeShadeTrait)?.siege;
    const player = instigator?.player;
    if (!siege || !player) return 1;
    const account = readPlayerId(player);
    const level = siege.get(SiegeTrait)?.level;
    if (level === undefined || !isHelper(siege, account)) return 1;
    return readHelperScale(
        damage.weapon ?? undefined,
        level,
        readHitKind(damage),
    );
}

/** What the siege's boost multiplies a player's hit on its creatures by,
 *  member or helper alike: 1 for every other hit. */
export function readBoostHitScale({
    target,
    instigator,
}: DamageContext): number {
    const siege = target.get(SiegeShadeTrait)?.siege;
    const boost = siege?.get(SiegeTrait)?.boost;
    if (boost === undefined || !instigator?.player) return 1;
    return readBoostScale(boost).gun;
}
