import {
    addAudienceMember,
    addTrait,
    ConnectionState,
    ConnectionTrait,
    createQuery,
    defineTrait,
    destroy,
    DownedTrait,
    findCharacter,
    isEqualJson,
    quaternionToYaw,
    readAudienceMembers,
    readEach,
    readPlayerId,
    readPlayers,
    readRespawnRemainingSeconds,
    isEvery,
    readUnixSeconds,
    readTrait,
    removeAudienceMember,
    setTrait,
    spawnAudience,
    TransformTrait,
    type AudienceEntity,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { GroupTrait } from "./group";
import { listGroups } from "./membership";

//  Where each group's members stand, for the map and the compass at any
//  distance, and until when each lies knocked out, for the group's rows. The room keeps one record per group on an audience entity of
//  the group's connected members: the entity is visible to them alone, and
//  has no pose, so interest holds it on their pages wherever they stand
//  and a stranger's page never learns it exists. Rust shows teammates on
//  its map anywhere from a feed the server sends the team (from memory).
//  ponytail: the game's own, ahead of the engine's groups() plugin, whose
//  design keeps the same audience per group; the plugin takes it over.

/** Writes of the record a second: within a second of a move on a map, and
 *  a few bytes a member each. */
export const groupPositionsPerSecond = 4;

/** Where one group's connected members stand, in the group's order: each
 *  member's player id, place to the metre, yaw to a hundredth of a radian
 *  and knockout's end, as parallel lists, so a send carries a short list
 *  of numbers and the ids only when the members change. */
export const GroupPositionsTrait = defineTrait("groupPositions", () => ({
    /** The group's id, `GroupTrait`'s. */
    group: "",
    players: [] as string[],
    /** Metres, whole. */
    x: [] as number[],
    z: [] as number[],
    /** The way each character faces, as the map's marks turn. */
    yawRadians: [] as number[],
    /** The Unix second, to a tenth, at which each member's knockout ends
     *  without a revive, on the room's clock, or -1 while they stand, so
     *  a member's row counts a knockout down at any distance. It changes
     *  only as a member goes down, gives up or stands. */
    knockedOutUntilSeconds: [] as number[],
}));

/** `knockedOutUntilSeconds`' value for a member standing. */
export const standingUntil = -1;

/** One group's positions, as `GroupPositionsTrait` holds them. */
export type GroupPositions = DeepReadonly<
    TraitRecord<typeof GroupPositionsTrait>
>;

const shownGroups = createQuery(GroupPositionsTrait);

/** The entity that holds the positions of the group whose id is
 *  `groupId`, or null: on a page, only its own group's. */
export function findGroupPositions(
    world: World,
    groupId: string,
): Entity | null {
    let found: Entity | null = null;
    if (groupId === "") return found;
    readEach(world, shownGroups, ([record], entity) => {
        if (found === null && record.group === groupId) found = entity;
    });
    return found;
}

/** Whether `player`'s page is connected, rather than held for a rejoin. */
function isConnected(player: PlayerEntity) {
    return readTrait(player, ConnectionTrait)?.state !== ConnectionState.Held;
}

/** The record of where `members` stand, each with a character. */
function composePositions(
    step: AuthoritativeStep,
    groupId: string,
    members: readonly PlayerEntity[],
) {
    const world = step.world;
    const record = {
        group: groupId,
        players: [] as string[],
        x: [] as number[],
        z: [] as number[],
        yawRadians: [] as number[],
        knockedOutUntilSeconds: [] as number[],
    };
    const nowSeconds = readUnixSeconds(step);
    for (const member of members) {
        const character = findCharacter(world, member);
        const transform = character?.get(TransformTrait);
        if (!character || !transform) continue;
        record.knockedOutUntilSeconds.push(
            character.has(DownedTrait)
                ? Math.round(
                      (nowSeconds + readRespawnRemainingSeconds(character)) *
                          10,
                  ) / 10
                : standingUntil,
        );
        record.players.push(readPlayerId(member));
        record.x.push(Math.round(transform.position.x));
        record.z.push(Math.round(transform.position.z));
        record.yawRadians.push(
            Math.round(quaternionToYaw(transform.rotation) * 100) / 100,
        );
    }
    return record;
}

/** Keeps `audience`'s members to `members`. */
export function keepMembers(
    step: AuthoritativeStep,
    audience: AudienceEntity,
    members: readonly PlayerEntity[],
) {
    const held = readAudienceMembers(step.world, audience);
    for (const player of held)
        if (!members.includes(player))
            removeAudienceMember(step, audience, player);
    for (const player of members)
        if (!held.includes(player)) addAudienceMember(step, audience, player);
}

/** Writes each group's positions where they changed, `groupPositionsPerSecond`
 *  times a second of the room's clock: an audience of the group's connected
 *  members made, kept or ended with them. */
export function showGroupPositions(step: AuthoritativeStep) {
    const world = step.world;
    if (!isEvery(step, 1 / groupPositionsPerSecond)) return;
    const connected = new Map<string, PlayerEntity>();
    for (const player of readPlayers(world))
        if (isConnected(player)) connected.set(readPlayerId(player), player);
    const shown = new Map<string, AudienceEntity>();
    readEach(world, shownGroups, ([record], entity) => {
        //  Only this system writes the trait, on an audience it made.
        shown.set(record.group, entity as AudienceEntity);
    });
    for (const group of listGroups(world)) {
        const groupId = group.get(GroupTrait)?.id ?? "";
        const members = (group.get(GroupTrait)?.members ?? []).flatMap(
            (id) => connected.get(id) ?? [],
        );
        if (groupId === "" || members.length === 0) continue;
        const next = composePositions(step, groupId, members);
        const audience = shown.get(groupId);
        shown.delete(groupId);
        if (!audience) {
            const made = spawnAudience(step, { members });
            addTrait(step, made, GroupPositionsTrait, next);
            continue;
        }
        keepMembers(step, audience, members);
        const before = audience.get(GroupPositionsTrait);
        if (!before || !isEqualJson(before, next))
            setTrait(step, audience, GroupPositionsTrait, next);
    }
    //  A group ended, or with no member connected.
    for (const audience of shown.values()) destroy(step, audience);
}
