// @vitest-environment node
import { expect } from "vitest";
import { PieceTrait } from "@spawnite/engine/building";
import {
    castRay,
    readPlayerId,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { findPlayerGroup, GroupTrait } from "../../src/group/group";
import {
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { furnishHome } from "../../src/devtools/furnish";
import { HomePiece } from "../../src/home/pieces";
import { LanternPieceTrait } from "../../src/lantern/save";
import { readShelter } from "../../src/home/tables";
import { at, makeSite, mustPlace } from "../home/site";

//  The play check's furnished cabin: every piece of it stands on open
//  ground east of the sender's lantern.

it("places the whole cabin east of the sender's lantern, raising the home to its level", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const answer = runAuthoritativeSystemForTest(made, (step) =>
        furnishHome(step, made.player),
    );
    expect(answer).toEqual({ placed: 14, asked: 14 });
    expect(
        findPlayerGroup(made.world, readPlayerId(made.player))?.get(GroupTrait)
            ?.level,
    ).toBeGreaterThanOrEqual(3);
    //  Every piece east of the lantern, the roof deck a storey over the
    //  floor.
    const lanternX = made.lantern.get(TransformTrait)!.position.x;
    const placed = made.world.query(PieceTrait, TransformTrait);
    for (const piece of placed)
        expect(piece.get(TransformTrait)!.position.x).toBeGreaterThan(lanternX);
    const floors = placed
        .filter((piece) => piece.get(PieceTrait)?.piece === HomePiece.Floor)
        .map((piece) => piece.get(TransformTrait)!.position.y);
    expect(Math.max(...floors) - Math.min(...floors)).toBeGreaterThan(2);
    //  The ramp rises south to the deck: two rays down onto its open run
    //  north of the deck, a metre off the west wall's line, both meet the
    //  ramp itself, the southern higher, and its slope reaches the deck's
    //  height at its south end, 2 m from its middle, under the deck's edge.
    made.step();
    const ramp = placed.find(
        (piece) => piece.get(PieceTrait)?.piece === HomePiece.Ramp,
    );
    const rampAt = ramp?.get(TransformTrait)?.position ?? new Vector3();
    const deck = Math.max(...floors);
    const readTop = (z: number) => {
        const hit = castRay(made.world, {
            from: new Vector3(rampAt.x + 1, deck + 6, z),
            direction: new Vector3(0, -1, 0),
            maxDistance: 20,
        });
        return hit && hit.entity === ramp ? hit.point.y : NaN;
    };
    const near = readTop(rampAt.z + 0.5);
    const far = readTop(rampAt.z + 1.8);
    expect(near).toBeGreaterThan(far);
    //  Within the slab's own thickness, whose top the rays meet.
    expect(Math.abs(near + ((near - far) / 1.3) * 2.5 - deck)).toBeLessThan(
        0.25,
    );
    //  The ramp on the north side, past the floors.
    const floorZ = placed
        .filter((piece) => piece.get(PieceTrait)?.piece === HomePiece.Floor)
        .map((piece) => piece.get(TransformTrait)!.position.z);
    expect(ramp?.get(TransformTrait)!.position.z).toBeGreaterThan(
        Math.max(...floorZ),
    );
    const names = made.world
        .query(PieceTrait)
        .map((piece) => piece.get(PieceTrait)?.piece);
    for (const piece of [
        HomePiece.Door,
        HomePiece.Window,
        HomePiece.Chest,
        HomePiece.Kiln,
        HomePiece.Ramp,
        HomePiece.CraftingTable,
    ])
        expect(names).toContain(piece);
    expect(readCabinShelter(made.world)).toEqual([""]);
});

/** The shelter of each crafting table in `world`: "" where a cover of its
 *  home stands over it. */
function readCabinShelter(world: World) {
    return world
        .query(PieceTrait)
        .filter(
            (piece) => piece.get(PieceTrait)?.piece === HomePiece.CraftingTable,
        )
        .map((table) => readShelter(world, table));
}

it("places the cabin's small kiln when the sender's group already has one", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    //  A kiln west of the lantern, clear of the cabin's footprint.
    await mustPlace(made, HomePiece.Kiln, at(72, 0, 75));
    const answer = runAuthoritativeSystemForTest(made, (step) =>
        furnishHome(step, made.player),
    );
    expect(answer).toEqual({ placed: 14, asked: 14 });
    const kilns = made.world
        .query(PieceTrait)
        .filter((piece) => piece.get(PieceTrait)?.piece === HomePiece.Kiln);
    expect(kilns).toHaveLength(2);
});

/** Asserts the cabin stands whole and on its lantern's land with the
 *  lantern, its post standing, `dx`, `dz` from the site's. */
function expectWholeCabin(
    createTestWorld: CreateTestWorld,
    dx: number,
    dz: number,
) {
    const made = makeSite(createTestWorld, {
        level: 1,
        lanternOffset: [dx, dz],
        isPost: true,
    });
    const answer = runAuthoritativeSystemForTest(made, (step) =>
        furnishHome(step, made.player),
    );
    expect({ dx, dz, answer }).toEqual({
        dx,
        dz,
        answer: { placed: 14, asked: 14 },
    });
    //  Every piece on the lantern's land, so its night takes it.
    made.step();
    const unlinked = made.world
        .query(PieceTrait)
        .filter(
            (piece) => piece.get(LanternPieceTrait)?.lantern !== made.lantern,
        )
        .map((piece) => piece.get(PieceTrait)?.piece);
    expect({ dx, dz, unlinked }).toEqual({ dx, dz, unlinked: [] });
    //  Its crafting table under the roof deck, wherever the cabin snapped.
    expect({ dx, dz, shelter: readCabinShelter(made.world) }).toEqual({
        dx,
        dz,
        shelter: [""],
    });
}

it("places the whole cabin wherever its lantern stands within a block", ({
    createTestWorld,
}) => {
    //  The cabin snaps to the block grid, so its far corner moves up to a
    //  block from the lantern as the lantern moves within one.
    for (const dx of [0, 1.3, 2.6, 3.9])
        for (const dz of [0, 1.3, 2.6, 3.9])
            expectWholeCabin(createTestWorld, dx, dz);
});

it("places the whole cabin a block on where its west wall would meet the lantern's post", ({
    createTestWorld,
}) => {
    //  Either side of the shift, at both ends of the block's depth, where
    //  the shifted kiln stands farthest from the lantern.
    for (const dx of [1.5, 1.67, 1.9, 1.99])
        for (const dz of [0, 3.99]) expectWholeCabin(createTestWorld, dx, dz);
});
