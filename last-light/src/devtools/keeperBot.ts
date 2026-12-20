import {
    addBotPlayer,
    addTrait,
    dealDamage,
    HealthTrait,
    isPlayer,
    readPlayerId,
    readPlayerName,
    readUnixSeconds,
    createQuery,
    defineTrait,
    findCharacter,
    kick,
    Reach,
    readEach,
    setTrait,
    teleport,
    TransformTrait,
    writeInput,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { selectHotbarSlot } from "@spawnite/engine/inventory";
import { Quaternion, Vector3 } from "three";
import { findPlayerGroup } from "../group/group";
import { isGroupCalling, joinGroup, leaveGroup } from "../group/membership";
import { readGroundHeight } from "../night/ground";
import { arms } from "../weapons/arms.plugin";
import { PlaytestRefusal, readYaw } from "./playtest";

//  The second keeper a creator's playtest stands beside its own: a bot
//  player of the room, with the start revolver drawn, that raises it on a
//  press, so a hold, its feet and its aim can be watched from outside.
//  It also lies knocked out in the creator's group, ahead, past the page's
//  reach or behind, so the group's marks for a downed member can be read.
//  ponytail: it aims and does not fire, since a bot with no page has no
//  fire path in a room; the engine's room-side fire for a bot lifts it.

/** On a playtest's bot player: the creator who stood it, whether it aims,
 *  and the heading it holds. A room's state, never saved or sent. */
export const KeeperBotTrait = defineTrait(
    "playtestKeeperBot",
    { by: "", isAiming: false, heading: 0 },
    { reach: Reach.Authority },
);

/** Metres to the creator's right the keeper bot stands. */
export const keeperBotAside = 3;

const keeperBots = createQuery(KeeperBotTrait);
//  Written in place for each stand.
const forward = new Vector3();
const up = new Vector3(0, 1, 0);
const facing = new Quaternion();

/** The keeper bot `by` stood, or null. */
export function findKeeperBot(world: World, by: string): Entity | null {
    let found: Entity | null = null;
    readEach(world, keeperBots, ([record], bot) => {
        if (record.by === by) found = bot;
    });
    return found;
}

/** Stands `by`'s keeper bot `keeperBotAside` metres to the right of
 *  `creator`, facing the same way with the start revolver drawn, adding
 *  the bot first where `by` has none. Answers the bot, or null where the
 *  room had no seat for it. */
export function standKeeperBot(
    step: AuthoritativeStep,
    creator: Entity,
    by: string,
): Entity | null {
    const transform = creator.get(TransformTrait);
    if (!transform) return null;
    let bot = findKeeperBot(step.world, by);
    if (!bot) {
        bot = addBotPlayer(step, { name: "Keeper bot" });
        if (!bot) return null;
        addTrait(step, bot, KeeperBotTrait, { by });
    }
    const character = findCharacter(step.world, bot);
    if (!character) return null;
    forward.set(0, 0, -1).applyQuaternion(transform.rotation);
    forward.y = 0;
    forward.normalize();
    const x = transform.position.x - forward.z * keeperBotAside;
    const z = transform.position.z + forward.x * keeperBotAside;
    const heading = readYaw(-forward.x, -forward.z);
    teleport(step, character, {
        position: { x, y: readGroundHeight(step.world, x, z), z },
        rotation: facing.setFromAxisAngle(up, heading),
        keepVelocity: false,
    });
    //  The start revolver every keeper joins with, its plain rounds
    //  endless: the weapons' first hotbar slot.
    selectHotbarSlot(step, character, 0);
    const record = bot.get(KeeperBotTrait);
    if (record) setTrait(step, bot, KeeperBotTrait, { ...record, heading });
    return bot;
}

/** Metres ahead of the creator, along the way it faces, the keeper bot
 *  lies knocked out for each act: in sight, past the page's 60 m reach,
 *  and behind the camera. */
export const knockedOutAlong = {
    ahead: 20,
    far: 90,
    behind: -12,
} as const;

/** Stands `by`'s keeper bot, puts it in the group of `creatorPlayer`, and
 *  lays it knocked out `along` metres ahead of `creator`, behind for a
 *  negative `along`. Answers why it did not, or null: a group that takes
 *  no member now sends the bot out again, so no bot lies outside it. */
export function knockOutKeeperBot(
    step: AuthoritativeStep,
    creatorPlayer: PlayerEntity,
    creator: Entity,
    along: number,
):
    | PlaytestRefusal.NoGroup
    | PlaytestRefusal.NoSeat
    | PlaytestRefusal.GroupClosed
    | null {
    const by = readPlayerId(creatorPlayer);
    const group = findPlayerGroup(step.world, by);
    const transform = creator.get(TransformTrait);
    if (!group || !transform) return PlaytestRefusal.NoGroup;
    //  A siege holds a join in the roster until it settles, which a bot
    //  sent out again would keep, so it refuses before the bot is asked;
    //  a bot in the group already needs no join.
    const stood = findKeeperBot(step.world, by);
    const isMember =
        isPlayer(stood) &&
        findPlayerGroup(step.world, readPlayerId(stood)) === group;
    if (!isMember && isGroupCalling(step.world, group))
        return PlaytestRefusal.GroupClosed;
    const bot = standKeeperBot(step, creator, by);
    const character = bot && findCharacter(step.world, bot);
    if (!isPlayer(bot) || !character) return PlaytestRefusal.NoSeat;
    const id = readPlayerId(bot);
    if (findPlayerGroup(step.world, id) !== group) {
        //  A full group refuses before it writes anything, so the bot
        //  goes out again and lies outside no group's marks.
        const joined = joinGroup(
            step,
            group,
            { player: id, name: readPlayerName(bot) },
            readUnixSeconds(step),
        );
        if (joined !== null) {
            dismissKeeperBot(step, by);
            return PlaytestRefusal.GroupClosed;
        }
    }
    forward.set(0, 0, -1).applyQuaternion(transform.rotation);
    forward.y = 0;
    forward.normalize();
    const x = transform.position.x + forward.x * along;
    const z = transform.position.z + forward.z * along;
    teleport(step, character, {
        position: { x, y: readGroundHeight(step.world, x, z), z },
        rotation: character.get(TransformTrait)?.rotation ?? facing,
        keepVelocity: false,
    });
    //  Down as a hit downs a keeper: the reap lays it in the knockout.
    const health = character.get(HealthTrait);
    if (health && health.current > 0)
        dealDamage(step, character, { amount: health.current });
    return null;
}

/** Raises or lowers the revolver of `by`'s keeper bot; false where `by`
 *  has none. */
export function aimKeeperBot(
    step: AuthoritativeStep,
    by: string,
    isAiming: boolean,
): boolean {
    const bot = findKeeperBot(step.world, by);
    const record = bot?.get(KeeperBotTrait);
    if (!bot || !record) return false;
    setTrait(step, bot, KeeperBotTrait, { ...record, isAiming });
    return true;
}

/** Sends `by`'s keeper bot out of the room; false where `by` has none, or
 *  where its group's siege holds its leave, which keeps the bot. The
 *  creator's dismissal is then refused and pressed again after the siege;
 *  a bot whose creator left the room is sent by `tendSeatBots` once the
 *  siege settles. */
export function dismissKeeperBot(step: AuthoritativeStep, by: string): boolean {
    const bot = findKeeperBot(step.world, by);
    if (!bot) return false;
    //  It leaves the group a knocked-out act put it in, by the game's own
    //  leave, so no group keeps the account of a bot that left: the room
    //  gives that account to the next bot in the seat.
    const id = isPlayer(bot) ? readPlayerId(bot) : "";
    const group = id === "" ? null : findPlayerGroup(step.world, id);
    if (group && leaveGroup(step, group, id, { by: id }, readUnixSeconds(step)))
        return false;
    kick(step, bot, { message: "The playtest's keeper bot is dismissed." });
    return true;
}

/** Whether `by`'s keeper bot belongs to a group whose siege holds every
 *  leave until it settles, so a dismissal would leave it a member. */
export function isKeeperBotHeld(world: World, by: string): boolean {
    const bot = findKeeperBot(world, by);
    const group = isPlayer(bot) && findPlayerGroup(world, readPlayerId(bot));
    return !!group && isGroupCalling(world, group);
}

/** Writes each keeper bot's input for the next tick: its held heading,
 *  and its aim while it aims. */
export function writeKeeperBotInputs(step: AuthoritativeStep): void {
    readEach(step.world, keeperBots, ([record], bot) => {
        writeInput(step, bot, {
            handle: characters.inputs.heading,
            value: record.heading,
        });
        writeInput(step, bot, {
            handle: arms.inputs.aiming,
            value: record.isAiming,
        });
    });
}
