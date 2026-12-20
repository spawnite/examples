// @vitest-environment node
import { assert, expect } from "vitest";
import {
    castRayAll,
    QueryCharacters,
    sphere,
    TransformTrait,
    type ColliderOptions,
} from "@spawnite/engine/core";
import { it, runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { readHomeColliders } from "../../src/home/kit";
import { HomePiece } from "../../src/home/pieces";
import { gableBoard } from "../../src/home/PieceViews";
import {
    canWakePieceAt,
    readWakeCharacters,
    type WakeCharacter,
} from "../../src/home/wakeClearance";
import { makeSite } from "./site";

function capsule(x: number, y: number, z: number, height = 1.4): WakeCharacter {
    return { feet: new Vector3(x, y, z), size: { radius: 0.28, height } };
}

interface ClearanceCase {
    name: string;
    piece?: HomePiece;
    colliders?: readonly ColliderOptions[];
    characters: readonly WakeCharacter[];
    savedDoor?: { isOpen: boolean; leaf: number };
    canWake: boolean;
    pose?: readonly number[];
}

const atOrigin = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1] as const;
const cases: ClearanceCase[] = [
    {
        name: "a gable board just above a same-step arrival's feet",
        piece: HomePiece.GableRoof,
        characters: [capsule(0, 0.295, gableBoard.across)],
        canWake: false,
    },
    {
        name: "a downed character in the middle of a wall",
        piece: HomePiece.Wall,
        characters: [capsule(0, 0, 0)],
        canWake: false,
    },
    {
        name: "a floor with the capsule crown below its deck",
        piece: HomePiece.Floor,
        characters: [capsule(0, -1.48, 0)],
        canWake: false,
    },
    {
        name: "the same floor with the character crouched clear",
        piece: HomePiece.Floor,
        characters: [capsule(0, -1.48, 0, 0.8)],
        canWake: true,
    },
    {
        name: "a creature under an upper floor",
        piece: HomePiece.Floor,
        characters: [
            {
                feet: { x: 0, y: -0.75, z: 0 },
                size: { radius: 0.38, height: 0.76 },
            },
        ],
        canWake: false,
    },
    {
        name: "the floor surface the capsule stands on",
        piece: HomePiece.Floor,
        characters: [capsule(0, 0, 0)],
        canWake: true,
    },
    {
        name: "a translated quarter-turn gable",
        piece: HomePiece.GableRoof,
        pose: [8, 3, 12, 0, Math.SQRT1_2, 0, Math.SQRT1_2, 1, 1, 1],
        characters: [capsule(8 + gableBoard.across, 3.295, 12)],
        canWake: false,
    },
    {
        name: "the middle of a saved-open door",
        piece: HomePiece.Door,
        savedDoor: { isOpen: true, leaf: 3 },
        characters: [capsule(0, 0, 0)],
        canWake: true,
    },
    {
        name: "the jamb of that saved-open door",
        piece: HomePiece.Door,
        savedDoor: { isOpen: true, leaf: 3 },
        characters: [capsule(0, 0, 1.3)],
        canWake: false,
    },
    {
        name: "the lintel of that saved-open door",
        piece: HomePiece.Door,
        savedDoor: { isOpen: true, leaf: 3 },
        characters: [capsule(0, 1.3, 0)],
        canWake: false,
    },
    {
        name: "the middle of a saved-shut door",
        piece: HomePiece.Door,
        savedDoor: { isOpen: false, leaf: 3 },
        characters: [capsule(0, 0, 0)],
        canWake: false,
    },
    {
        name: "a trigger without a solid",
        colliders: [{ shape: sphere({ radius: 2 }), trigger: true }],
        characters: [capsule(0, 0, 0)],
        canWake: true,
    },
    {
        name: "an unsupported solid",
        colliders: [{ shape: sphere({ radius: 2 }) }],
        characters: [capsule(0, 0, 0)],
        canWake: false,
    },
    {
        name: "a missing declaration even in an empty site",
        characters: [],
        canWake: false,
    },
    {
        name: "an empty site with known solids",
        piece: HomePiece.Wall,
        characters: [],
        canWake: true,
    },
    {
        name: "a distant capsule before the one inside a solid",
        piece: HomePiece.Wall,
        characters: [capsule(32, 0, 0), capsule(0, 0, 0)],
        canWake: false,
    },
];

it.for(cases)("judges $name for a wake", (row) => {
    const colliders = row.piece ? readHomeColliders(row.piece) : row.colliders;
    expect(
        canWakePieceAt(
            row.pose ?? atOrigin,
            colliders,
            row.savedDoor,
            row.characters,
        ),
    ).toBe(row.canWake);
});

it.for([
    {
        name: "clears the real capsule at a ceiling",
        direction: -1,
        depth: 0.0018,
        canWake: true,
    },
    {
        name: "blocks the real capsule at a ceiling",
        direction: -1,
        depth: 0.0022,
        canWake: false,
    },
    {
        name: "clears the real capsule at a floor",
        direction: 1,
        depth: 0.0018,
        canWake: true,
    },
    {
        name: "blocks the real capsule at a floor",
        direction: 1,
        depth: 0.0022,
        canWake: false,
    },
] as const)("$name", ({ direction, depth, canWake }, { createTestWorld }) => {
    const made = makeSite(createTestWorld);
    const { character, world } = made;
    runAuthoritativeSystemForTest(made, (step) => {
        const position = character.get(TransformTrait)?.position;
        assert(position, "The keeper needs a position");
        const { x, z } = position;
        const hit = castRayAll(step, {
            from: { x, y: position.y - direction * 3, z },
            direction: { x: 0, y: direction, z: 0 },
            maxDistance: 4,
            characters: QueryCharacters.Include,
        }).find(({ entity }) => entity === character);
        assert(hit, "Expected the ray to hit the physical capsule");
        // Place the near face at a measured depth into the physical collider.
        const colliders = readHomeColliders(HomePiece.Floor);
        const [slab] = colliders;
        const slabFace =
            (slab.offset?.[1] ?? 0) + (direction * slab.shape.size[1]) / 2;
        const y = hit.point.y + direction * depth - slabFace;
        const pose = [x, y, z, ...atOrigin.slice(3)];
        expect(
            canWakePieceAt(
                pose,
                colliders,
                undefined,
                readWakeCharacters(world),
            ),
        ).toBe(canWake);
    });
});
