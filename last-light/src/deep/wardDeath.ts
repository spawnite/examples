import {
    addTrait,
    createQuery,
    defineTrait,
    DownedTrait,
    findCharacterPlayer,
    HealthTrait,
    Not,
    readEach,
    readGameSecondsAfter,
    readSecondsUntil,
    removeTrait,
    RespawningTrait,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type EntityAuthority,
} from "@spawnite/engine/core";
import { readNightKnobs } from "../night/knobs";
import { PineFallTrait } from "../pine/fight";

//  A death in the Pine's fight while its event runs (M-8): it stands in
//  the Pine's ward after 10 s more, at 50 health, where the built knockout
//  stood the character at once and whole. The knockout's home point, its
//  180 s and its touch are `knockout.ts`'s and stay as built. A home
//  night's downs are `night/downs.ts`'s, and a death anywhere else stays
//  as built.

/** On a character that fell in the Pine's fight: the game
 *  seconds it stands at home at and the health it stands with. It waits
 *  for that stand, a give-up cannot hurry it, and no touch revives it.
 *  Every page that holds it reads it, so a page offers neither. */
export const WardDeathTrait = defineTrait(
    "nightWardDeath",
    { standsAtSeconds: 0, health: 50 },
    { types: { standsAtSeconds: "float64" } },
);

const dueDeaths = createQuery(
    DownedTrait,
    RespawningTrait,
    TransformTrait,
    Not(WardDeathTrait),
);
const heldDeaths = createQuery(RespawningTrait, WardDeathTrait);

//  Scratch, written in place each step.
const dead: Entity[] = [];

/** Holds each character fallen in the Pine's fight whose wait ends this
 *  step, by the bleed-out or the give-up, for the stand's delay before the
 *  respawn stands them in its ward, and keeps every held one's wait to its
 *  stand, whatever wrote it since. After the give-up, before the respawn. */
export function holdWardDeaths(step: AuthoritativeStep) {
    dead.length = 0;
    readEach(step.world, heldDeaths, ([respawning, death], character) => {
        if (respawning.respawnAtSeconds < death.standsAtSeconds)
            dead.push(character);
    });
    for (const character of dead) {
        const respawning = character.get(RespawningTrait);
        const death = character.get(WardDeathTrait);
        if (respawning && death)
            setTrait(step, character, RespawningTrait, {
                seconds: respawning.seconds,
                respawnAtSeconds: death.standsAtSeconds,
            });
    }
    dead.length = 0;
    readEach(step.world, dueDeaths, ([respawning], character) => {
        if (readSecondsUntil(step, respawning.respawnAtSeconds) > 0) return;
        if (!character.has(PineFallTrait)) return;
        if (!findCharacterPlayer(step.world, character)) return;
        dead.push(character);
    });
    const { outsideStand } = readNightKnobs(step.world);
    for (const character of dead) {
        const respawning = character.get(RespawningTrait);
        if (!respawning) continue;
        const standsAtSeconds = readGameSecondsAfter(
            step,
            outsideStand.seconds,
        );
        setTrait(step, character, RespawningTrait, {
            seconds: respawning.seconds,
            respawnAtSeconds: standsAtSeconds,
        });
        addTrait(step, character, WardDeathTrait, {
            standsAtSeconds,
            health: outsideStand.health,
        });
    }
}

/** Stands a character that died outside on its ward night at the stand's
 *  health, as it respawns at home; any other respawn stays whole. */
export function standAfterWardDeath(
    writer: EntityAuthority,
    character: Entity,
) {
    //  Read before the clear, which ends the death's record.
    //  The fall's mark goes with any stand, whatever path led to it.
    if (character.has(PineFallTrait))
        removeTrait(writer, character, PineFallTrait);
    const stand = character.get(WardDeathTrait)?.health;
    if (stand === undefined) return;
    removeTrait(writer, character, WardDeathTrait);
    const health = character.get(HealthTrait);
    if (health)
        setTrait(writer, character, HealthTrait, {
            current: Math.min(stand, health.maximum),
        });
}
