import {
    findPlayerBehind,
    readInstigator,
    readPlayerId,
    TransformTrait,
    type DamageContext,
    type Entity,
    type HitContext,
    type HitRule,
    type HitZone,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { findPlayerGroup, isGroupMember } from "../group/group";
import { isGunId, WeaponId } from "../weapons/arms";
import { readCombatMarkSeconds } from "./combatMark";
import { isInClaimLightAt } from "./light";
import { isPastHomeLine, isInPvpZone } from "./zone";

//  The PvP part of the game's hit rule, `../hitRule.ts`, the one place
//  every path asks whether a player's hit on another lands and what it
//  deals: the shot's search, aim assist and `dealDamage`, on the room and
//  on the player's page alike. A player is hot while standing where player
//  damage is on or while marked, and a hit between two players lands only
//  when both are hot, as the PvP page says. Members of one group never
//  hurt each other, a claim's light and the home line keep everyone in
//  them safe, and a hit that lands deals the balance's PvP column, as the
//  design page's "The lanterns in PvP", "The dark and the modes" and "The
//  shot budgets" set them. Hits from and on creatures, and a player's own,
//  are left as they are.

/** Why the rule refuses a hit between two players, in the order it asks. */
export enum PvpRefusal {
    /** The two are members of one group, anywhere. */
    SameGroup = "same-group",
    /** One of the two stands in a claim's light. */
    InLight = "in-light",
    /** One of the two stands inside the home line, marked or not. */
    InsideLine = "inside-line",
    /** One of the two is not hot: outside the PvP zone and unmarked. */
    OutsidePvp = "outside-pvp",
}

/** The refusals whose target stops a shot on its body, rather than let it
 *  pass through as through an ally. None: a protected player is passed,
 *  chosen for the light line's play read, which may add
 *  `PvpRefusal.InLight` here. */
export const stoppingRefusals: readonly PvpRefusal[] = [];

/** Each gun's PvP damage a hit on the body, the design's PvP column at
 *  the tier each gun has now. The start revolver's 25 downs a player's 100
 *  in four hits, 2.4 s at its 0.8 s cycle, inside the 2 to 3 s aimed for the
 *  first tier; its double action's 17 takes six, 2 s. The blackwood
 *  refit's 25 takes four, 1.2 s, and the heartwood's 38 three, 0.8 s.
 *  Typed by the gun, so a gun the arms add fails to compile until it has
 *  its PvP damage. */
export const pvpDamage: Readonly<Record<WeaponId, number>> = {
    [WeaponId.Revolver]: 25,
    [WeaponId.DoubleActionRevolver]: 17,
    [WeaponId.BlackwoodRevolver]: 25,
    [WeaponId.HeartwoodRevolver]: 38,
    //  The long gun: 60 at every tier, 90 on a weak spot, so no hit downs a
    //  player at full health.
    [WeaponId.SingleShotRifle]: 60,
    [WeaponId.RifledSingleShot]: 60,
    [WeaponId.Rifle]: 60,
    [WeaponId.HeartwoodRifle]: 60,
};

/** Times a gun's PvP damage a hit on a player's weak spot deals: the
 *  design's 1.5x, against a creature's 2x. */
export const pvpWeakSpotMultiplier = 1.5;

/** The weak spot on every player's character: the head, at the PvP
 *  multiplier, a sphere round where the lantern-keeper's head stands
 *  through his clips. Its place and size are estimates for the play read. */
export const playerHeadZone: HitZone = {
    name: "head",
    multiplier: pvpWeakSpotMultiplier,
    at: { x: 0, y: 1.6, z: 0 },
    radius: 0.15,
};

/** Why a hit between players refuses for `entity`'s side alone, by where
 *  it stands and whether `player` is marked, or null where that side is
 *  hot: in a claim's light, inside the home line, then not hot. */
export function findSideRefusal(
    world: World,
    entity: Entity,
    player: PlayerEntity,
): PvpRefusal | null {
    const at = entity.get(TransformTrait)?.position;
    if (!at) return null;
    if (isInClaimLightAt(world, at.x, at.z)) return PvpRefusal.InLight;
    if (!isPastHomeLine(at)) return PvpRefusal.InsideLine;
    if (isInPvpZone(at)) return null;
    return readCombatMarkSeconds(world, player) > 0
        ? null
        : PvpRefusal.OutsidePvp;
}

/** The refusals in the order a side's are weighed: the first either side
 *  gives names the refusal. */
const sideOrder = [
    PvpRefusal.InLight,
    PvpRefusal.InsideLine,
    PvpRefusal.OutsidePvp,
] as const;

/** Whether `first` and `second` are members of one group. */
function isSameGroup(world: World, first: PlayerEntity, second: PlayerEntity) {
    const group = findPlayerGroup(world, readPlayerId(first));
    return group !== null && isGroupMember(group, readPlayerId(second));
}

/** Whether the hit is one player's on another's. */
export function isBetweenPlayers({
    instigator,
    targetPlayer,
    isSelf,
}: HitContext) {
    return (
        !isSelf &&
        targetPlayer !== null &&
        instigator !== null &&
        instigator.player !== null
    );
}

/** Why a hit between two players does not land: one group first, then the
 *  light, the home line and a side that is not hot, on either side. Null
 *  for a hit that lands, and for every hit not between two players. */
export function findPvpRefusal(context: HitContext): PvpRefusal | null {
    const { world, target, targetPlayer, instigator, isSelf } = context;
    if (isSelf || !targetPlayer || !instigator?.player) return null;
    if (isSameGroup(world, instigator.player, targetPlayer))
        return PvpRefusal.SameGroup;
    const near = findSideRefusal(world, target, targetPlayer);
    const far = findSideRefusal(world, instigator.entity, instigator.player);
    for (const refusal of sideOrder)
        if (near === refusal || far === refusal) return refusal;
    return null;
}

/** Why `dealer`'s hit on `target` would not land by the PvP rule, as the
 *  room and the page both judge it, or null: what the refusal line and a
 *  test read. */
export function readPvpRefusal(
    world: World,
    dealer: Entity,
    target: Entity,
): PvpRefusal | null {
    const instigator = readInstigator(world, dealer);
    //  The player behind the target as the engine finds it: a page holds
    //  another player's character apart from the player's record.
    const targetPlayer = findPlayerBehind(world, target);
    return findPvpRefusal({
        world,
        target,
        targetPlayer,
        instigator,
        isSelf:
            dealer === target ||
            (targetPlayer !== null && instigator.player === targetPlayer),
        damage: null,
    });
}

/** The health a landing hit deals: a gun's PvP damage, times 1.5 on the
 *  head, between two players, and the amount asked for every other. */
export function modifyPvpDamage(context: DamageContext): number {
    const { damage } = context;
    if (!isBetweenPlayers(context) || !damage.weapon || !isGunId(damage.weapon))
        return damage.amount;
    const onBody = pvpDamage[damage.weapon];
    return damage.zone === playerHeadZone.name
        ? onBody * pvpWeakSpotMultiplier
        : onBody;
}

/** The PvP part of the game's hit rule. */
export const pvpHitRule: HitRule = {
    refusals: [
        PvpRefusal.SameGroup,
        PvpRefusal.InLight,
        PvpRefusal.InsideLine,
        PvpRefusal.OutsidePvp,
    ],
    stops: stoppingRefusals,
    findRefusal: findPvpRefusal,
    modifyDamage: modifyPvpDamage,
};
