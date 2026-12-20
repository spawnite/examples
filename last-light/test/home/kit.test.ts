// @vitest-environment node
import { expect, it } from "vitest";
import {
    BodyTrait,
    type ColliderOptions,
    ColliderTrait,
    readTrait,
    requireAuthority,
    ShapeType,
    spawn,
} from "@spawnite/engine/core";
import { it as testWorld } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { homePieces } from "../../src/home/kit";
import { HomePiece } from "../../src/home/pieces";

//  A returning piece moves a keeper out of its boxes alone, so a piece
//  with any other shape would close on a keeper unchecked.
it("declares every home piece's colliders as boxes turned by angles", () => {
    for (const piece of Object.values(HomePiece)) {
        const declared = homePieces[piece].collider;
        const list: readonly ColliderOptions[] = Array.isArray(declared)
            ? declared
            : [declared];
        for (const collider of list) {
            expect(collider.shape?.type, piece).toBe(ShapeType.Box);
            const turn = collider.rotation as readonly number[] | undefined;
            expect(turn === undefined || turn.length === 3, piece).toBe(true);
        }
    }
});

//  A night's sweep takes a piece's collisions by its body's mask alone and
//  gives the body back every layer, as `fade.ts` declares. A body that
//  meets fewer would return meeting more, and a collider with a mask of
//  its own would go on meeting its layers while its piece is gone.
testWorld(
    "stands every home piece with a body meeting every layer and colliders that keep to it",
    ({ createTestWorld }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        for (const piece of Object.values(HomePiece)) {
            const entity = spawn(requireAuthority(world), homePieces[piece], {
                position: [0, 0, 0],
            });
            expect(
                readTrait(entity, BodyTrait)?.collisionMask,
                piece,
            ).toBeNull();
            const colliders = readTrait(entity, ColliderTrait)?.colliders;
            expect(colliders?.length, piece).toBeGreaterThan(0);
            for (const collider of colliders ?? [])
                expect(collider.collisionMask, piece).toBeNull();
        }
    },
);
