import type { Vector3Like } from "three";
import { findCameraFreeLook, readCameraFraming } from "@spawnite/engine";
import {
    CharacterTrait,
    readControlled,
    readLocalPlayer,
    measureLength,
    readPlayerId,
    readPlayers,
    TransformTrait,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { findSideRefusal } from "../pvp/rule";

//  Whom the player looks at to invite, as Rust's team invitation reads the
//  player under the crosshair within a few metres (Facepunch's team wiki,
//  read 2026-11-20): another player's character near the player's own,
//  nearest the middle of the camera's view.

/** Where `player`'s character stands as this world holds it. A page holds
 *  another player's character within its reach, but only its own player's
 *  link to it, so the read goes through the characters the player
 *  controls, as the group's vitals do. */
export function readCharacterPosition(world: World, player: PlayerEntity) {
    return readControlled(world, player, CharacterTrait)[0]?.get(TransformTrait)
        ?.position;
}

/** Metres from the player's character another may stand to be invited by
 *  a look: two arms' reach and a step, an estimate. */
export const lookInviteReach = 4;

/** Whether a character at `other` stands beside one at `own`. Reach counts
 *  height too, so a player on a ledge above or a floor below is not. */
export function isInInviteReach(own: Vector3Like, other: Vector3Like) {
    return (
        Math.hypot(other.x - own.x, other.y - own.y, other.z - own.z) <=
        lookInviteReach
    );
}

/** Whether a player may be offered to another by nearness, by a look or
 *  in the group window's list: within the look's reach, and with neither
 *  open to the other's hits where they stand. No line of sight is read, so
 *  a name offered where players fight would tell of one behind cover. */
export function isOfferedByNearness(pair: {
    isInReach: boolean;
    isOwnSafe: boolean;
    isOtherSafe: boolean;
}) {
    return pair.isInReach && pair.isOwnSafe && pair.isOtherSafe;
}

/** Whether another player's hit refuses for `player`'s side where their
 *  character stands, as the PvP rule weighs a side: in a claim's light,
 *  inside the home line, or unmarked outside the PvP zone. */
function isSafeFromPlayers(world: World, player: PlayerEntity) {
    const character = readControlled(world, player, CharacterTrait)[0];
    return (
        character !== undefined &&
        findSideRefusal(world, character, player) !== null
    );
}

/** Whether `other` may be offered to `player` by nearness, as
 *  `isOfferedByNearness` decides from where their characters stand. */
export function isOfferedByLook(
    world: World,
    player: PlayerEntity,
    other: PlayerEntity,
) {
    const own = readCharacterPosition(world, player);
    const at = readCharacterPosition(world, other);
    return (
        !!own &&
        !!at &&
        isOfferedByNearness({
            isInReach: isInInviteReach(own, at),
            isOwnSafe: isSafeFromPlayers(world, player),
            isOtherSafe: isSafeFromPlayers(world, other),
        })
    );
}

/** Degrees off the view's middle, on the ground, a character may stand
 *  and still be the one looked at, an estimate. */
const lookInviteDegrees = 20;

/** The other player whose character `player` looks at from `eye` along
 *  `forward`, or null: within `lookInviteReach` of the player's own
 *  character, and the one nearest the middle of the view on the ground.
 *  ponytail: no line of sight is read, so where players cannot hurt each
 *  other a wall within the reach does not hide a player, and where they
 *  can nobody is offered; the engine's page-side view ray with a hit test
 *  lifts it. */
export function findLookedPlayer(
    world: World,
    player: PlayerEntity,
    eye: Vector3Like,
    forward: Vector3Like,
): PlayerEntity | null {
    const own = readCharacterPosition(world, player);
    const ahead = measureLength(forward.x, forward.z);
    if (!own || ahead === 0) return null;
    const id = readPlayerId(player);
    const limit = Math.cos((lookInviteDegrees * Math.PI) / 180);
    let best: PlayerEntity | null = null;
    let bestCosine = limit;
    for (const other of readPlayers(world)) {
        if (readPlayerId(other) === id) continue;
        const at = readCharacterPosition(world, other);
        if (!at) continue;
        if (!isOfferedByLook(world, player, other)) continue;
        const toX = at.x - eye.x;
        const toZ = at.z - eye.z;
        const away = measureLength(toX, toZ);
        if (away === 0) continue;
        const cosine = (toX * forward.x + toZ * forward.z) / (away * ahead);
        if (cosine >= bestCosine) {
            best = other;
            bestCosine = cosine;
        }
    }
    return best;
}

/** Where an orbit camera at `azimuthRadians` and `distance` about
 *  `target` stands on the ground, and the way it looks, as camera-controls
 *  places its orbit: x from the sine, z from the cosine. */
export function readLookRay(
    target: { x: number; z: number },
    azimuthRadians: number,
    distance: number,
) {
    const x = Math.sin(azimuthRadians);
    const z = Math.cos(azimuthRadians);
    return {
        eye: { x: target.x + x * distance, y: 0, z: target.z + z * distance },
        forward: { x: -x, y: 0, z: -z },
    };
}

/** The other player the local player's camera looks at, or null, read
 *  from the engine's camera framing on the page, so it needs no canvas.
 *  Nobody while a free look holds or returns: the framing then gives the
 *  look's anchor, not the view on the screen. */
export function readLookedPlayer(world: World): PlayerEntity | null {
    if (findCameraFreeLook(world) !== null) return null;
    const player = readLocalPlayer(world);
    const framing = readCameraFraming(world);
    const own = player && readCharacterPosition(world, player);
    if (!player || !framing || !own) return null;
    const { eye, forward } = readLookRay(
        own,
        framing.azimuthRadians,
        framing.distance,
    );
    return findLookedPlayer(world, player, eye, forward);
}
