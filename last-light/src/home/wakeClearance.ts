import {
    CharacterTrait,
    createQuery,
    readEach,
    ShapeType,
    TransformTrait,
    type CharacterCapsuleSize,
    type ColliderOptions,
    type World,
} from "@spawnite/engine/core";
import type { Vector3Like } from "three";
import {
    isCapsuleOverlappingBox,
    placeBoxes,
    readCapsuleNow,
} from "./boxClearance";
import type { HomeCollider } from "./kit";

export interface WakeCharacter {
    /** The bottom of the physical capsule, in world space. */
    feet: Vector3Like;
    size: CharacterCapsuleSize;
}

const charactersWithFeet = createQuery(CharacterTrait, TransformTrait);
const contactTolerance = 0.002;
// ponytail: The engine keeps the collider's placement relative to the
// character's feet private. Remove this lift when it exposes that placement.
const characterColliderLift = 0.01;

/** The room's current capsules, including a character awaiting its body. */
export function readWakeCharacters(world: World): WakeCharacter[] {
    const characters: WakeCharacter[] = [];
    readEach(world, charactersWithFeet, ([, transform], character) => {
        const { x, y, z } = transform.position;
        characters.push({
            feet: { x, y: y + characterColliderLift, z },
            size: readCapsuleNow(character),
        });
    });
    return characters;
}

/** Whether a piece's saved pose leaves every current capsule clear. */
export function canWakePieceAt(
    pose: readonly number[],
    colliders: readonly ColliderOptions[] | undefined,
    savedDoor: Readonly<Record<string, unknown>> | undefined,
    characters: readonly WakeCharacter[],
): boolean {
    if (!colliders?.length) return false;
    let openLeaf = -1;
    if (savedDoor?.isOpen === true) {
        const leaf = savedDoor.leaf;
        if (
            typeof leaf !== "number" ||
            !Number.isInteger(leaf) ||
            leaf < 0 ||
            leaf >= colliders.length
        )
            return false;
        openLeaf = leaf;
    }
    const solids: HomeCollider[] = [];
    for (const [index, collider] of colliders.entries()) {
        if (index === openLeaf || collider.trigger) continue;
        const { shape, offset, rotation } = collider;
        if (
            shape?.type !== ShapeType.Box ||
            collider.oneWay ||
            (rotation && (!Array.isArray(rotation) || rotation.length !== 3))
        )
            return false;
        solids.push({
            shape,
            offset,
            rotation: rotation as HomeCollider["rotation"],
        });
    }
    if (characters.length === 0) return true;
    const [x, y, z, qx, qy, qz, qw] = pose;
    // The saved placement has already been validated at unit scale.
    const boxes = placeBoxes(
        { x, y, z },
        { x: qx, y: qy, z: qz, w: qw },
        solids,
    );
    return !boxes.some((box) =>
        characters.some(({ feet, size }) =>
            isCapsuleOverlappingBox(feet, box, size, contactTolerance),
        ),
    );
}
