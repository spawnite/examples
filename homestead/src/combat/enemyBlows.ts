import {
    readEvents,
    type AuthoritativeStep,
    type Entity,
    type Trait,
} from "@spawnite/engine/core";
import { cleaveFeel, hitEffects, readHitPause } from "./hitFeel";
import { CleaveStruckEvent } from "./rootcleaver";
import { SkillName, SkillStruckEvent } from "./skillHits";
import { swings, SwordStruckEvent } from "./swordplay";

/** A blow an enemy that stands its ground takes: its damage and the hit
 *  pause it holds. A guarded blow never reaches it. */
export interface EnemyBlow {
    damage: number;
    pauseSeconds: number;
}

const blow: EnemyBlow = { damage: 0, pauseSeconds: 0 };

/** Hands `take` each blow this step's sword, fissure and skills struck on
 *  an entity holding `trait`, as the Gate Root takes them but with no
 *  knockback: the farm's enemies are rooted to a post or a seedbed. */
export function takeEnemyBlows(
    step: AuthoritativeStep,
    trait: Trait,
    take: (entity: Entity, blow: Readonly<EnemyBlow>) => void,
) {
    for (const struck of readEvents(step, SwordStruckEvent)) {
        if (!struck.entity?.has(trait)) continue;
        const record = struck.record;
        blow.damage = record.damage;
        blow.pauseSeconds = hitEffects.pause
            ? readHitPause(!!swings[record.swing - 1]?.isHeavy, record.isKill)
            : 0;
        take(struck.entity, blow);
    }
    for (const struck of readEvents(step, CleaveStruckEvent)) {
        if (!struck.entity?.has(trait)) continue;
        blow.damage = struck.record.damage;
        blow.pauseSeconds = hitEffects.pause ? cleaveFeel.rootPauseSeconds : 0;
        take(struck.entity, blow);
    }
    for (const struck of readEvents(step, SkillStruckEvent)) {
        if (!struck.entity?.has(trait)) continue;
        const record = struck.record;
        const isBurn = record.skill === SkillName.Burn;
        blow.damage = record.damage;
        blow.pauseSeconds =
            hitEffects.pause && !isBurn ? record.pauseSeconds : 0;
        take(struck.entity, blow);
    }
}
