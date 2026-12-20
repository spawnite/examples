import {
    findCharacterPlayer,
    readPlayerId,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { findRunningSiege } from "../night/homeNight";
import {
    findLantern,
    readLanternLights,
    type LanternLight,
} from "../night/lanterns";
import { isDefender, SiegeStage, SiegeTrait } from "../night/siege";

//  The flare a player has at hand: one of the flares of the night fought
//  at the home whose light holds the player, where the player is on its
//  list. A night starts with its own count and no bag holds one.

/** The night whose flare a player throws, with its lantern. */
export interface FlareNight {
    siege: Entity;
    lantern: LanternLight;
    /** Flares left in it. */
    flares: number;
}

/** The night whose flares `character` has at hand, or null: none in the
 *  bell's lead, where nothing strikes yet. On the room and on the
 *  player's own page. */
export function findFlareNight(
    world: World,
    character: Entity,
): FlareNight | null {
    const feet = character.get(TransformTrait)?.position;
    const player = findCharacterPlayer(world, character);
    if (!feet || !player) return null;
    const lantern = findLantern(readLanternLights(world), feet);
    if (!lantern?.isLit) return null;
    const siege = findRunningSiege(world, lantern.entity);
    const fought = siege?.get(SiegeTrait);
    if (!siege || !fought || fought.stage === SiegeStage.Ready) return null;
    if (!isDefender(siege, readPlayerId(player))) return null;
    return { siege, lantern, flares: fought.flares };
}

/** The flares `character` has at hand. */
export function countFlares(world: World, character: Entity): number {
    return findFlareNight(world, character)?.flares ?? 0;
}
