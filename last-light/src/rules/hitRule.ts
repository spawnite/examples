import {
    HealthTrait,
    type DamageContext,
    type HitRule,
} from "@spawnite/engine/core";
import {
    readBoostHitScale,
    readHelperHitScale,
    rosterHitRule,
    type RosterRefusal,
} from "../night/roster";
import { wardHitRule, type WardRefusal } from "../night/wardRule";
import { graceHitRule, type GraceRefusal } from "../night/grace";
import { isBetweenPlayers, pvpHitRule, type PvpRefusal } from "../pvp/rule";
import { playerHitCap, roundTiers } from "../weapons/arms";
import { readHitKind } from "../weapons/rules";
import { holdBossHit } from "../pine/boss";

//  The game's one hit rule: the PvP rule between players, the night
//  roster's on a siege's creatures, a helper's share and the boost's
//  there, the ward's on a ward night's creatures' blows, a solo get-up's
//  grace on every hit that lands on its defender, the tier of the round
//  behind a hit, the cap on one hit between players, and the Pine's
//  Warden's meter. The PvP and the ward's rules read a player target and the
//  roster's a siege's creature; the PvP rule reads a player's hit and the
//  ward's a hit with no player behind it, so none of those three refuse
//  the same hit. The grace refuses any hit that lands on its defender, so it comes
//  after the PvP's and the ward's, whose reasons a log reads first.

declare module "@spawnite/engine" {
    interface Register {
        hitRefusals:
            | `${PvpRefusal}`
            | `${RosterRefusal}`
            | `${WardRefusal}`
            | `${GraceRefusal}`;
    }
}

/** The game's hit rule, which the PvP plugin declares, read whole from its
 *  four parts.
 *  ponytail: one listed plugin declares a game's hit rule, so the four
 *  rules are joined here by hand. Engine support for multiple hit rules would let the
 *  night's plugin declare the roster's rule itself. */
export const gameHitRule: HitRule = {
    refusals: [
        ...(pvpHitRule.refusals ?? []),
        ...(rosterHitRule.refusals ?? []),
        ...(wardHitRule.refusals ?? []),
        ...(graceHitRule.refusals ?? []),
    ],
    stops: [...(pvpHitRule.stops ?? []), ...(rosterHitRule.stops ?? [])],
    findRefusal: (context) =>
        pvpHitRule.findRefusal?.(context) ??
        rosterHitRule.findRefusal?.(context) ??
        wardHitRule.findRefusal?.(context) ??
        graceHitRule.findRefusal?.(context) ??
        null,
    modifyDamage: (context) => {
        const tier = roundTiers[readHitKind(context.damage)];
        const amount =
            (pvpHitRule.modifyDamage?.(context) ?? context.damage.amount) *
            (context.targetPlayer
                ? tier.playerMultiplier
                : tier.creatureMultiplier);
        return isBetweenPlayers(context)
            ? capPlayerHit(context, amount)
            : holdBossHit(
                  context.target,
                  amount *
                      readHelperHitScale(context) *
                      readBoostHitScale(context),
                  context.damage.zone,
              );
    },
};

/** `amount`, at most `playerHitCap` of the target's full health: no one
 *  hit downs a full-health player, whatever the round, gun and zone. */
function capPlayerHit({ target }: DamageContext, amount: number) {
    const maximum = target.get(HealthTrait)?.maximum;
    return maximum === undefined
        ? amount
        : Math.min(amount, maximum * playerHitCap);
}
