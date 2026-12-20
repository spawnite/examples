//  The credit of a guarded site's fight, as the design's Deep and its
//  sites give it: 10% of the guards' health, or a revive by a player who
//  also fought, bound when the last guard falls, so a late tag and a bare
//  last hit earn nothing. Each hit counts against the health its target
//  had when it landed, so a guardian that grows as a crowd joins dilutes
//  nobody's earlier hits. Where nobody reaches a tenth, as in a crowd of
//  eleven that splits the fight evenly, every player with half the top
//  player's share or more earns it, so a fall dealt by players always
//  credits someone. The room keeps the record on the site's watch
//  (`guards.ts`); every function here returns a new record.

/** The share of the guards' full health a player must take to earn credit by damage. */
export const creditShare = 0.1;

/** One player's contribution to a guarded site's fight. */
export interface FighterShare {
    player: string;
    healthTaken: number;
    /** Each hit's health over the full health it was dealt against. */
    share: number;
    hits: number;
    kills: number;
    revives: number;
}

/** The full health of the guards that stood and the players' contributions. */
export interface SiteFight {
    guardsHealth: number;
    fighters: readonly FighterShare[];
}

/** Creates a fight before any guards stand or players contribute. */
export function createSiteFight(): SiteFight {
    return { guardsHealth: 0, fighters: [] };
}

/** Adds a standing guard's full health to the fight. */
export function addStandingGuard(
    fight: SiteFight,
    fullHealth: number,
): SiteFight {
    return { ...fight, guardsHealth: fight.guardsHealth + fullHealth };
}

/** `fight` with `player`'s share changed by `update`, a new share where
 *  the player has none. */
function updateFighter(
    fight: SiteFight,
    player: string,
    update: (fighter: FighterShare) => FighterShare,
): SiteFight {
    const fighters = [...fight.fighters];
    const index = fighters.findIndex((fighter) => fighter.player === player);
    const fighter = fighters[index];
    if (fighter) {
        fighters[index] = update(fighter);
    } else {
        fighters.push(
            update({
                player,
                healthTaken: 0,
                share: 0,
                hits: 0,
                kills: 0,
                revives: 0,
            }),
        );
    }
    return { ...fight, fighters };
}

/** Records one hit and the health it took from a guard, as a share of
 *  the fight's full health as it stands when the hit lands. A hit that
 *  takes no health, such as one on a fallen guard, is no hit. */
export function noteGuardHit(
    fight: SiteFight,
    hit: Pick<FighterShare, "player" | "healthTaken">,
): SiteFight {
    if (hit.healthTaken <= 0) return fight;
    const share =
        fight.guardsHealth > 0 ? hit.healthTaken / fight.guardsHealth : 0;
    return updateFighter(fight, hit.player, (fighter) => ({
        ...fighter,
        healthTaken: fighter.healthTaken + hit.healthTaken,
        share: fighter.share + share,
        hits: fighter.hits + 1,
    }));
}

/** Records one killing blow on a guard, which earns no credit alone. */
export function noteGuardKill(fight: SiteFight, player: string): SiteFight {
    return updateFighter(fight, player, (fighter) => ({
        ...fighter,
        kills: fighter.kills + 1,
    }));
}

/** Records one revive for the player who performed it. */
export function noteRevive(fight: SiteFight, reviver: string): SiteFight {
    return updateFighter(fight, reviver, (fighter) => ({
        ...fighter,
        revives: fighter.revives + 1,
    }));
}

/** Returns whether any player has hit a guard in this fight. */
export function isFightJoined(fight: SiteFight): boolean {
    return fight.fighters.some((fighter) => fighter.hits > 0);
}

/** The rounding a sum of shares may fall short of a tenth by. */
const shareSlack = 1e-9;

/** Lists players who earn the clear in the order they first contributed:
 *  a tenth of the guards' health, or a revive and a hit, else, where
 *  nobody earns it so and the players together took a tenth, half the
 *  top share or more. So a bare last hit after damage no player dealt
 *  earns nothing. */
export function listCredited(fight: SiteFight): string[] {
    const credited = fight.fighters.filter(
        (fighter) =>
            fighter.share >= creditShare - shareSlack ||
            (fighter.revives > 0 && fighter.hits > 0),
    );
    if (credited.length > 0) return credited.map((fighter) => fighter.player);
    const shares = fight.fighters.map((fighter) => fighter.share);
    const top = Math.max(0, ...shares);
    const together = shares.reduce((sum, share) => sum + share, 0);
    if (top <= 0 || together < creditShare - shareSlack) return [];
    return fight.fighters
        .filter((fighter) => fighter.share >= top / 2 - shareSlack)
        .map((fighter) => fighter.player);
}
