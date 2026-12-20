import {
    readGameSeconds,
    addOrSetTrait,
    addTrait,
    CharacterTrait,
    createQuery,
    dealHealing,
    defineEvent,
    DiedEvent,
    DownedTrait,
    EventReplication,
    findCharacter,
    findCharacterPlayer,
    findController,
    HealthTrait,
    isPlayer,
    measureLength,
    readEach,
    readEvents,
    readPlayerId,
    readRespawnPoint,
    removeTrait,
    RespawningTrait,
    setRespawnPoint,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type EntityAuthority,
    type PlayerEntity,
    type RespawnOptions,
    type World,
    type ReadonlyVector3,
} from "@spawnite/engine/core";
import { findPlayerGroup } from "../group/group";
import { gameValley } from "../lantern/valley";
import { readGroundHeight } from "../night/ground";
import { isHeldByNight } from "../night/siege";
import { WardDeathTrait } from "./wardDeath";
import { endHealsOverTime } from "./healing";
import {
    isHomeRespawnPointKept,
    readHomeRingSeed,
    resolveHomeStandDestination,
} from "./homeRing";
import { isPineFall, PineFallTrait } from "../pine/fight";
import { readPineRiseFor } from "../pine/locations";
import {
    findGroupHome,
    readLanternLight,
    type LanternLight,
} from "../lantern/lantern";

//  The knockout, the Deep's PvE rule from day one: a player at no health
//  lies down for three minutes, and any player's touch gets them up at half
//  health. After the three minutes, or on the give-up button, the player
//  stands again at their home lantern. The engine's respawn keeps the wait
//  and stands the character; this file names the wait, the place and the
//  touch.

/** Seconds a knocked-out player lies before standing at home. */
export const knockoutSeconds = 180;

/** The clip a knocked-out player's character holds, lying on its front,
 *  which `forestAvatars.ts` registers. */
export const downedClip = "downed";

/** Seconds `downedClip` runs before it holds the lying pose. */
export const downedSeconds = 1.3;

/** The clip a revived player's character plays as it gets up where it
 *  lay, from `downedClip`'s end to the idle's stand, which
 *  `forestAvatars.ts` registers. */
export const getUpClip = "get-up";

/** Seconds `getUpClip` runs, through which the character takes no move. */
export const getUpSeconds = 1.833;

/** The respawn the scene's `<CharacterSpawn>` takes: the knockout's wait,
 *  lying in `downedClip`. Where the character stands is the player's
 *  respawn point, which `keepHomeRespawns` sets to the home lantern as the
 *  player goes down. */
export const knockoutRespawn: RespawnOptions = {
    seconds: knockoutSeconds,
    downedClip,
    getUpClip,
};

/** Metres from a downed character's feet within which another player's
 *  touch gets them up: about the chest's 2 m reach, an estimate for the
 *  playtest. */
export const reviveReach = 2;

/** The share of the maximum health a touch gets a player up with. */
export const reviveShare = 0.5;

/** Why a revive was refused. */
export enum ReviveRefusal {
    /** No downed player lies within `reviveReach` of the reviver. */
    NobodyDown = "nobody-down",
}

/** Why a give-up was refused. */
export enum GiveUpRefusal {
    /** The player's character is standing. */
    NotDown = "not-down",
    /** The player defends a home night fought now: a teammate or the
     *  wave's end gets them up in its arena. */
    InNight = "in-night",
}

/** Metres from the Pine's trunk a player who comes back there, or leaves
 *  a group from inside its land, stands, on the plaza. */
const pineStandMetres = 8;

/** The plaza's spot beside the Pine. */
export function readPineStand(world: World) {
    const x = gameValley.pine.x + pineStandMetres;
    const z = gameValley.pine.z;
    return { x, y: readGroundHeight(world, x, z), z };
}

/** The lantern `player` comes back at: their group's home while it burns,
 *  or null for a player whose group keeps none. */
export function findHomeLantern(
    world: World,
    player: PlayerEntity,
): LanternLight | null {
    const group = findPlayerGroup(world, readPlayerId(player));
    const home = group && findGroupHome(world, group);
    return home ? readLanternLight(world, home) : null;
}

/** Where `player` comes back: their group's home while it burns, and the
 *  Pine while it burns no light, after a lost night or with an empty
 *  tank, or while their group keeps no home at all, so nobody lands in the
 *  dark; null, the spawn, for a player in no group, as a newcomer
 *  starts. */
export function readHomeRespawn(
    world: World,
    player: PlayerEntity,
): { position: { x: number; y: number; z: number } } | null {
    const home = findHomeLantern(world, player);
    if (home?.isLit) return { position: home.position };
    if (home || findPlayerGroup(world, readPlayerId(player)))
        return { position: readPineStand(world) };
    return null;
}

/** Points `player`'s next respawn where `readHomeRespawn` says, as a
 *  knockout does and as a change of group does, so a respawn never stands
 *  a player behind a former group's doors. At a lit home, picks a clear
 *  spot at the edge of its light facing the lantern, and keeps it while
 *  the player stays down. */
export function pointHomeRespawn(
    authority: EntityAuthority,
    world: World,
    player: PlayerEntity,
    forceFresh = false,
) {
    const home = findHomeLantern(world, player);
    if (home?.isLit) {
        const character = findCharacter(world, player);
        const request = {
            world,
            home,
            pine: readPineStand(world),
            player,
            character,
        };
        const current = forceFresh ? null : readRespawnPoint(player);
        if (current && isHomeRespawnPointKept(request, current.position))
            return;
        const seed = readHomeRingSeed(world, player, character);
        setRespawnPoint(
            authority,
            player,
            resolveHomeStandDestination({ ...request, seed }),
        );
        return;
    }
    setRespawnPoint(authority, player, readHomeRespawn(world, player));
}

/** Points `player`'s pending respawn again where `readHomeRespawn` says,
 *  while the player lies knocked out: as their group changes, or the home
 *  goes dark during the wait. A standing player has no pending respawn. */
export function refreshHomeRespawn(
    authority: EntityAuthority,
    world: World,
    player: PlayerEntity,
) {
    if (findCharacter(world, player)?.has(DownedTrait))
        pointHomeRespawn(authority, world, player, true);
}

/** Points each player knocked out this step at their group's home, so the
 *  engine's respawn stands them there once the wait or the give-up ends
 *  it, or at the Pine while the home burns no light; a player with no home
 *  comes back at the spawn. One knocked out in the Pine's fight comes back
 *  at its rise point. Every step, before the respawn, it points
 *  each knocked-out player again, so a home that went dark during the wait
 *  sends its member to the Pine. */
export function keepHomeRespawns(step: AuthoritativeStep) {
    const world = step.world;
    for (const { entity } of readEvents(step, DiedEvent)) {
        if (!entity) continue;
        //  A fall in the Pine's fight is marked as it lands, so the stand
        //  stays the Pine's whatever the event does after (M-8).
        if (!entity.has(PineFallTrait) && isPineFall(world, entity))
            addTrait(step, entity, PineFallTrait);
        pointRespawn(step, entity, true);
    }
    readEach(world, downed, (_, character) =>
        pointRespawn(step, character, false),
    );
}

/** Points the respawn of `character`'s player at home, or inside the
 *  Pine's gateway after a fall in its fight. */
function pointRespawn(
    step: AuthoritativeStep,
    character: Entity,
    forceFresh: boolean,
) {
    const world = step.world;
    const player = findCharacterPlayer(world, character);
    if (!player) return;
    if (character.has(PineFallTrait))
        setRespawnPoint(step, player, readPineRiseFor(world, character));
    else pointHomeRespawn(step, world, player, forceFresh);
}

const downed = createQuery(DownedTrait, CharacterTrait, TransformTrait);

/** The downed player's character nearest `reviver` within `reviveReach`,
 *  or null: on the room, and on a page that holds both characters. */
export function findDownedInReach(
    world: World,
    reviver: Entity,
): Entity | null {
    const at = reviver.get(TransformTrait)?.position;
    if (!at) return null;
    let nearest: Entity | null = null;
    let nearestAway = reviveReach;
    readEach(world, downed, ([, { position }], entity) => {
        //  Dead outside on its ward night: it stands at home, untouched.
        if (entity.has(WardDeathTrait)) return;
        //  The controller's link reaches every page that holds the
        //  character; the player's own link to it reaches its owner alone,
        //  so a page would find nobody to revive.
        const controller = findController(world, entity);
        if (!controller || !isPlayer(controller)) return;
        const away = measureAway(position, at);
        if (away <= nearestAway) {
            nearest = entity;
            nearestAway = away;
        }
    });
    return nearest;
}

const measureAway = (from: ReadonlyVector3, to: ReadonlyVector3) =>
    measureLength(from.x - to.x, from.y - to.y, from.z - to.z);

/** Whether `reviver` stands within `reviveReach` of `character`. */
export function isInReviveReach(character: Entity, reviver: Entity) {
    const at = reviver.get(TransformTrait)?.position;
    const lies = character.get(TransformTrait)?.position;
    return !!at && !!lies && measureAway(lies, at) <= reviveReach;
}

/** A revive the room accepted, on the reviver's character: who revived
 *  whom, by stable player id. It stays on the room, where a guarded
 *  site's fight counts it toward credit (`src/landmarks/credit.ts`). */
export const RevivedEvent = defineEvent(
    "deepRevived",
    { reviver: "", revived: "" },
    { replication: EventReplication.AuthorityOnly },
);

/** Gets `character` up where it lies at `reviveShare` of its health, by
 *  `reviver`'s touch, ending its wait for the respawn. */
export function revive(
    step: AuthoritativeStep,
    character: Entity,
    reviver: Entity,
) {
    const health = character.get(HealthTrait);
    if (!health) return;
    //  Health above zero first: the next reap downs a character at zero
    //  again.
    dealHealing(step, character, {
        amount: health.maximum * reviveShare - health.current,
        source: reviver,
    });
    //  The night's end and the solo get-up stand a player here, which can
    //  come before the step's own cleanup of the downed.
    endHealsOverTime(step, character);
    removeTrait(step, character, DownedTrait);
    if (character.has(PineFallTrait))
        removeTrait(step, character, PineFallTrait);
    if (character.has(WardDeathTrait))
        removeTrait(step, character, WardDeathTrait);
    forgetHome(step, findCharacterPlayer(step.world, character));
}

/** Drops `player`'s respawn point once the knockout it served is over, so
 *  it holds only while the player lies down. */
export function forgetHome(
    writer: EntityAuthority,
    player: PlayerEntity | null,
) {
    if (player) setRespawnPoint(writer, player, null);
}

/** Ends `player`'s knockout now: the engine's respawn stands the character
 *  at the home lantern on its next pass. Answers the refusal, or null. */
export function giveUp(
    step: AuthoritativeStep,
    player: PlayerEntity,
): GiveUpRefusal | null {
    const character = findCharacter(step.world, player);
    if (!character?.has(DownedTrait)) return GiveUpRefusal.NotDown;
    if (isHeldByNight(step.world, readPlayerId(player)))
        return GiveUpRefusal.InNight;
    //  Dead outside on its ward night: its stand at home is already set.
    if (character.has(WardDeathTrait)) return null;
    //  A fresh spot at stand-up, so one that went dark or was taken while
    //  the player lay down is not used.
    if (!character.has(PineFallTrait))
        pointHomeRespawn(step, step.world, player, true);
    addOrSetTrait(step, character, RespawningTrait, {
        seconds: knockoutSeconds,
        respawnAtSeconds: readGameSeconds(step),
    });
    return null;
}
