import {
    measureLength,
    readPlayerId,
    readPlayerName,
    readUnixSeconds,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    buildRefusalLines,
    type BuildRefusalReason,
    type BuildRefusalResult,
} from "@spawnite/engine/building";
import { Vector3 } from "three";
import { findPlayerGroup, GroupTrait, setGroupRecord } from "../group/group";
import { isGroupCalling, joinGroup, listGroups } from "../group/membership";
import { readCellAt, readNearestLevel } from "../home/layout";
import { HomeRefusal, homeRefusalLines } from "../home/rules";
import { findGroupHome } from "../lantern/lantern";
import { raiseLevel, readNextLevel as readLevelAfter } from "../lantern/levels";
import { readGroundHeight } from "../night/ground";
import { findRunningNight } from "./night";
import { PlaytestRefusal } from "./playtest";

//  The play check's reads and writes of the sender's home, shared by the
//  plugin's commands and the first hour's states.

/** The cells round a lantern planted at `at`, 3 m off on each side and
 *  ahead, nearest the character's line first, at the ground's level under
 *  each: where the page tries the chest. */
export function listChestCells(
    world: World,
    at: { x: number; z: number },
    ahead: { x: number; z: number },
) {
    const cells: Vector3[] = [];
    for (const [right, forth] of chestOffsets) {
        const x = at.x + ahead.x * forth - ahead.z * right;
        const z = at.z + ahead.z * forth + ahead.x * right;
        cells.push(
            new Vector3(
                readCellAt(x),
                readNearestLevel(readGroundHeight(world, x, z)),
                readCellAt(z),
            ),
        );
    }
    return cells;
}

/** Where the chest is tried round its lantern, metres to the character's
 *  right and ahead: beside it on each side, then past it and before it. */
const chestOffsets = [
    [3, 0],
    [-3, 0],
    [0, 4],
    [3, 3],
    [-3, 3],
    [0, -4],
] as const;

/** The sender's group's home, or why there is none. */
export function findSenderHome(world: World, player: PlayerEntity) {
    const group = findPlayerGroup(world, readPlayerId(player));
    if (!group) return PlaytestRefusal.NoGroup;
    return findGroupHome(world, group) ?? PlaytestRefusal.NoHome;
}

/** Raises the sender's group's home through the game's own rise, one
 *  held rising night at a time, to `level`, or one level where `level` is
 *  0. Answers the level reached, or why not. */
export function raiseHome(
    step: AuthoritativeStep,
    player: PlayerEntity,
    level: number,
) {
    const home = findSenderHome(step.world, player);
    if (typeof home === "string") return home;
    const group = findPlayerGroup(step.world, readPlayerId(player));
    const record = group?.get(GroupTrait);
    if (!record) return PlaytestRefusal.NoGroup;
    if (findRunningNight(step.world, home))
        return PlaytestRefusal.NightUnderWay;
    if (readLevelAfter(record.level) === null) return PlaytestRefusal.TopLevel;
    const target = level === 0 ? record.level + 1 : level;
    if (target <= record.level) return PlaytestRefusal.AtLevel;
    let reached: number = record.level;
    const roster = [readPlayerId(player)];
    while (reached < target) {
        const raised = raiseLevel(step, home, roster, readUnixSeconds(step));
        if ("refusal" in raised) break;
        reached = raised.level;
    }
    //  A home past level 1 has rung its first bell, as a saved one reads.
    if (reached >= 2 && group && !record.hasRung)
        setGroupRecord(step, group, { hasRung: true });
    return reached;
}

/** What `plantHome` answers of its chest: placed, the home rule's support
 *  refusal, or the build rule's own. The chest stands by the room's
 *  placement, which names no player, so of the home's rules only the
 *  support judges it (`judgeHomePiece`). */
export const chestOutcomes = [
    "placed",
    HomeRefusal.Unsupported,
    ...(Object.keys(buildRefusalLines) as BuildRefusalReason[]),
] as const;
export type ChestOutcome = (typeof chestOutcomes)[number];

/** The chest's outcome from its placement's refusal, `placed` where it
 *  stands.
 *  ponytail: the build rule hands the home rule's refusal over as its line
 *  alone, so the support's line is matched back to its code; a code on the
 *  engine's `BuildRefusalResult` would lift it. */
export function readChestOutcome(
    refused: BuildRefusalResult | null,
): ChestOutcome {
    if (refused === null) return "placed";
    return refused.detail === homeRefusalLines[HomeRefusal.Unsupported]
        ? HomeRefusal.Unsupported
        : refused.refusal;
}

/** The line a player reads for the chest's outcome. */
export function readChestOutcomeLine(outcome: ChestOutcome): string {
    if (outcome === "placed") return "with a chest in its light";
    const line =
        outcome === HomeRefusal.Unsupported
            ? homeRefusalLines[outcome]
            : buildRefusalLines[outcome];
    return `but no chest: ${line}`;
}

/** How far from the lantern a member who joins by the play check stands,
 *  in metres: inside every level's ring. */
const joinerMetres = 3;

/** Puts the sender in the group whose home stands nearest them, their own
 *  aside, and stands them `joinerMetres` from its lantern, each joiner an
 *  eighth of a turn on from the last, so a second page of a play check
 *  joins the first page's home. Answers why not, or null. */
export function joinNearestHome(
    step: AuthoritativeStep,
    player: PlayerEntity,
    character: Entity,
): PlaytestRefusal.NoOtherHome | PlaytestRefusal.GroupClosed | null {
    const id = readPlayerId(player);
    const own = findPlayerGroup(step.world, id);
    const feet = character.get(TransformTrait)?.position;
    let nearest: {
        group: Entity;
        at: { x: number; z: number };
        metres: number;
    } | null = null;
    for (const group of listGroups(step.world)) {
        const at =
            group !== own &&
            findGroupHome(step.world, group)?.get(TransformTrait)?.position;
        if (!at || !feet) continue;
        const metres = measureLength(at.x - feet.x, at.z - feet.z);
        if (!nearest || metres < nearest.metres)
            nearest = { group, at, metres };
    }
    if (!nearest) return PlaytestRefusal.NoOtherHome;
    //  A home whose night is fought would hold the join to its settlement,
    //  and the check stands nobody inside a ring that is not theirs yet.
    if (isGroupCalling(step.world, nearest.group))
        return PlaytestRefusal.GroupClosed;
    const joined = joinGroup(
        step,
        nearest.group,
        { player: id, name: readPlayerName(player) },
        readUnixSeconds(step),
    );
    if (joined !== null) return PlaytestRefusal.GroupClosed;
    const members = nearest.group.get(GroupTrait)?.members.length ?? 1;
    const turn = ((members - 1) * Math.PI) / 4;
    const x = nearest.at.x + Math.sin(turn) * joinerMetres;
    const z = nearest.at.z + Math.cos(turn) * joinerMetres;
    teleport(step, character, {
        position: { x, y: readGroundHeight(step.world, x, z), z },
        keepVelocity: false,
    });
    return null;
}
