import { homePressTolerance } from "./pressTolerance";
import {
    defineTrait,
    findCharacterPlayer,
    InteractedEvent,
    InteractTrait,
    readEvents,
    readPlayerId,
    setCollider,
    setTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { findHomeLantern } from "./rules";
import { isHomePiece } from "./pieces";

//  A door and a gate: E opens and closes one for a player of the lantern's
//  group alone, as Rust's doors open for their owners. An open leaf's
//  collider turns to a trigger, so anyone walks through it.

/** Whether a door or a gate stands open, and which of its colliders is
 *  its leaf. */
export const DoorTrait = defineTrait(
    "homeDoor",
    { isOpen: false, leaf: 0 },
    { types: { leaf: "uint8" } },
);

/** The prompt a shut and an open leaf show. */
export const doorPrompts = { shut: "Open", open: "Close" } as const;

/** The moving leaf's index in each prefab's collider list. */
export const doorLeafCollider = 3;
export const gateLeafCollider = 2;

/** The traits a door or a gate starts with, its leaf the collider at
 *  `leaf`. */
export function createDoorTraits(leaf: number) {
    return [
        DoorTrait({ isOpen: false, leaf }),
        InteractTrait({
            prompt: doorPrompts.shut,
            radius: 2,
            distanceTolerance: homePressTolerance,
        }),
    ];
}

/** Opens or shuts `door`, as a press of a player of its group does. */
export function setDoorOpen(
    step: AuthoritativeStep,
    door: Entity,
    isOpen: boolean,
) {
    const record = door.get(DoorTrait);
    const interact = door.get(InteractTrait);
    if (!record || !interact || record.isOpen === isOpen) return;
    setTrait(step, door, DoorTrait, { ...record, isOpen });
    setTrait(step, door, InteractTrait, {
        prompt: isOpen ? doorPrompts.open : doorPrompts.shut,
    });
    setCollider(step, door, { trigger: isOpen }, { index: record.leaf });
}

/** Opens or shuts each door a player of its lantern's group pressed. */
export function takeDoorPresses(step: AuthoritativeStep) {
    for (const { entity: door, record: press } of readEvents(
        step,
        InteractedEvent,
    )) {
        const record = door?.get(DoorTrait);
        const piece = door?.get(PieceTrait);
        const presser = press.by;
        if (!door || !record || !piece || !presser || !isHomePiece(piece.piece))
            continue;
        const placed = {
            piece: piece.piece,
            cell: [piece.x, piece.y, piece.z] as const,
            quarterTurns: piece.quarterTurns,
        };
        const player = findCharacterPlayer(step.world, presser);
        const isFriend =
            player !== null &&
            findHomeLantern(step.world, placed, readPlayerId(player)) !== null;
        if (isFriend) setDoorOpen(step, door, !record.isOpen);
    }
}
