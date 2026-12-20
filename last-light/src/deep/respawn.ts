import {
    addOrSetTrait,
    addTrait,
    createQuery,
    defineSave,
    defineTrait,
    DownedTrait,
    findCharacter,
    findCharacterPlayer,
    HealthTrait,
    Not,
    Reach,
    readEach,
    readPlayerId,
    readUnixSeconds,
    Refusal,
    removeTrait,
    respawnCharacter,
    RespawnTrait,
    setTrait,
    TransformTrait,
    yawToQuaternion,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type TickSource,
    type World,
} from "@spawnite/engine/core";
import { Quaternion, type Vector3Like } from "three";
import { z } from "@spawnite/schema";
import { readGroundHeight } from "../night/ground";
import { isHeldByNight } from "../night/siege";
import { isPineFall } from "../pine/fight";
import { OwnerOnlyDropTrait } from "../pvp/traits";
import { isInPvpZone, isPastHomeLine } from "../pvp/zone";
import { endHealsOverTime } from "./healing";
import { readHomeRingSeed, resolveHomeStandDestination } from "./homeRing";
import {
    findHomeLantern,
    giveUp,
    readHomeRespawn,
    readPineStand,
} from "./knockout";

//  The stuck-escape Respawn action: always open to a standing player, with
//  one free valley respawn every four real hours (saved per-world on the
//  player's record) that keeps bag, cargo and craft queue. Any other valley
//  respawn drops an owner-only cargo bag and stands the player at home on
//  the same step; past the home line (the Deep or the PvP zone) it drops
//  by today's knockout rules and stands immediately without spending the
//  free clock; during a home night or the Pine fight it follows that night
//  or fight's knockout rules without spending the free clock.

/** Real seconds between free valley respawns: four hours. */
export const freeRespawnCooldownSeconds = 4 * 3_600;

/** Seconds the confirm button is held before sending the respawn command. */
export const respawnHoldSeconds = 3;

/** Why the room refused a respawn command. */
export enum RespawnRefusal {
    /** The player controls no character with health. */
    NoCharacter = "no-character",
    /** The governing respawn mode changed between confirmation and receipt. */
    Changed = "changed",
}

/** Which rule governs a player's respawn from where they stand right now. */
export enum RespawnMode {
    /** In the valley with the 4-hour free respawn ready: keeps everything. */
    Free = "free",
    /** In the valley with the free respawn spent: drops an owner-only bag. */
    ValleyDrop = "valley-drop",
    /** Past the home line in the Deep: drops a group-openable bag. */
    DeepDrop = "deep-drop",
    /** Inside the PvP zone: drops a bag anyone can open. */
    PvpDrop = "pvp-drop",
    /** Defending a home night in its arena: that night's knockout rules. */
    HomeNight = "home-night",
    /** Inside the Pine's fight: the Pine fall rules. */
    PineFight = "pine-fight",
}

/** On a player entity: the Unix second from which the next valley respawn
 *  is free. Sent to the owner alone so the menu shows the row's state. */
export const FreeRespawnTrait = defineTrait(
    "deepFreeRespawn",
    { nextFreeAtSeconds: 0 },
    { reach: Reach.Owner, types: { nextFreeAtSeconds: "float64" } },
);

/** On a character downed by the Respawn command: stands up on the same
 *  step through `giveUp` where allowed. */
export const ImmediateRespawnTrait = defineTrait(
    "deepImmediateRespawn",
    {},
    { reach: Reach.Authority },
);

/** Keeps the player's free-respawn clock across reconnects and restarts. */
export const freeRespawnSave = defineSave({
    scopes: ["player"],
    perWorld: true,
    version: 1,
    schema: z.object({ nextFreeAtSeconds: z.number() }),
    read: ({ world, player }) => {
        const next = player.get(FreeRespawnTrait)?.nextFreeAtSeconds ?? 0;
        return {
            nextFreeAtSeconds: next > readUnixSeconds(world) ? next : 0,
        };
    },
    restore: ({ world, writer, player }, saved) => {
        const now = readUnixSeconds(world);
        if (!Number.isFinite(saved.nextFreeAtSeconds)) return;
        //  Never outlast a whole cooldown from now, whatever a skewed clock
        //  or an edited record kept.
        const nextFreeAtSeconds = Math.min(
            saved.nextFreeAtSeconds,
            now + freeRespawnCooldownSeconds,
        );
        if (nextFreeAtSeconds > now)
            addOrSetTrait(writer, player, FreeRespawnTrait, {
                nextFreeAtSeconds,
            });
        else if (player.has(FreeRespawnTrait))
            removeTrait(writer, player, FreeRespawnTrait);
    },
});

/** Seconds left until `player`'s free valley respawn is ready, 0 if ready. */
export function readFreeRespawnRemainingSeconds(
    source: TickSource,
    player: PlayerEntity,
): number {
    const next = player.get(FreeRespawnTrait)?.nextFreeAtSeconds ?? 0;
    const remaining = next - readUnixSeconds(source);
    return remaining > 0 ? remaining : 0;
}

/** Whether `player`'s free valley respawn is ready at `source`'s clock. */
export function isFreeRespawnReady(
    source: TickSource,
    player: PlayerEntity,
): boolean {
    return readFreeRespawnRemainingSeconds(source, player) <= 0;
}

/** Which respawn rule applies to `player`'s `character` right now. */
export function readRespawnMode(
    world: World,
    player: PlayerEntity,
    character: Entity,
): RespawnMode {
    if (isHeldByNight(world, readPlayerId(player)))
        return RespawnMode.HomeNight;
    if (isPineFall(world, character)) return RespawnMode.PineFight;
    const position = character.get(TransformTrait)?.position;
    if (position && isInPvpZone(position)) return RespawnMode.PvpDrop;
    if (position && isPastHomeLine(position)) return RespawnMode.DeepDrop;
    return isFreeRespawnReady(world, player)
        ? RespawnMode.Free
        : RespawnMode.ValleyDrop;
}

const immediateDowned = createQuery(ImmediateRespawnTrait, DownedTrait);
const staleImmediate = createQuery(ImmediateRespawnTrait, Not(DownedTrait));
const staleOwnerDrop = createQuery(OwnerOnlyDropTrait, Not(DownedTrait));

//  Scratch written in place during step cleanup.
const scratchRotation = new Quaternion();
const pendingImmediate: Entity[] = [];
const pendingCleanup: Entity[] = [];

/** Picks the free-respawn destination and facing for `player`: a fresh spot
 *  at the lit home's edge, else the Pine stand for a dark home or a
 *  group with no home, else the scene's spawn point for a player in no group. */
function resolveFreeRespawnDestination(
    step: AuthoritativeStep,
    player: PlayerEntity,
    character: Entity,
): {
    position: Vector3Like;
    rotation?: { x: number; y: number; z: number; w: number };
} {
    const home = findHomeLantern(step.world, player);
    if (home?.isLit) {
        const seed = readHomeRingSeed(step.world, player, character);
        const spot = resolveHomeStandDestination({
            world: step.world,
            home,
            pine: readPineStand(step.world),
            player,
            character,
            seed,
        });
        return {
            position: spot.position,
            rotation:
                spot.facing === undefined
                    ? undefined
                    : yawToQuaternion(spot.facing, scratchRotation),
        };
    }
    const point = readHomeRespawn(step.world, player);
    if (point) return { position: point.position };
    const spawnPoint = character.get(RespawnTrait)?.point;
    if (spawnPoint) return { position: spawnPoint };
    return { position: { x: 0, y: readGroundHeight(step.world, 0, 0), z: 0 } };
}

/** Runs `player`'s Respawn command on `step`. Refuses `changed` when the
 *  room's governing mode differs from `confirmedMode`. */
export function requestRespawn(
    step: AuthoritativeStep,
    player: PlayerEntity,
    confirmedMode: RespawnMode,
): RespawnRefusal | Refusal.Downed | null {
    const character = findCharacter(step.world, player);
    if (!character) return RespawnRefusal.NoCharacter;
    if (character.has(DownedTrait)) return Refusal.Downed;
    const health = character.get(HealthTrait);
    if (health && health.current <= 0) return Refusal.Downed;

    const mode = readRespawnMode(step.world, player, character);
    if (mode !== confirmedMode) return RespawnRefusal.Changed;

    if (mode === RespawnMode.Free) {
        addOrSetTrait(step, player, FreeRespawnTrait, {
            nextFreeAtSeconds:
                readUnixSeconds(step) + freeRespawnCooldownSeconds,
        });
        endHealsOverTime(step, character);
        const target = resolveFreeRespawnDestination(step, player, character);
        respawnCharacter(step, character, {
            position: target.position,
            rotation: target.rotation,
            evenIfNotDown: true,
        });
        return null;
    }

    if (!health) return RespawnRefusal.NoCharacter;
    if (mode === RespawnMode.ValleyDrop && !character.has(OwnerOnlyDropTrait))
        addTrait(step, character, OwnerOnlyDropTrait);
    if (!character.has(ImmediateRespawnTrait))
        addTrait(step, character, ImmediateRespawnTrait);
    setTrait(step, character, HealthTrait, { current: 0 });
    return null;
}

/** Calls `giveUp` on each character marked `ImmediateRespawnTrait` this
 *  step so valley and Deep/PvP respawns stand up without a second click. */
export function finishImmediateRespawns(step: AuthoritativeStep) {
    pendingImmediate.length = 0;
    readEach(step.world, immediateDowned, (_traits, character) => {
        pendingImmediate.push(character);
    });
    for (const character of pendingImmediate) {
        removeTrait(step, character, ImmediateRespawnTrait);
        const player = findCharacterPlayer(step.world, character);
        if (player) giveUp(step, player);
    }

    //  Scrub any tag left on a standing character (for instance if a heal
    //  prevented the reap on that step) so it never leaks to a later down.
    pendingCleanup.length = 0;
    readEach(step.world, staleImmediate, (_traits, character) => {
        pendingCleanup.push(character);
    });
    for (const character of pendingCleanup)
        removeTrait(step, character, ImmediateRespawnTrait);

    pendingCleanup.length = 0;
    readEach(step.world, staleOwnerDrop, (_traits, character) => {
        pendingCleanup.push(character);
    });
    for (const character of pendingCleanup)
        removeTrait(step, character, OwnerOnlyDropTrait);
}
