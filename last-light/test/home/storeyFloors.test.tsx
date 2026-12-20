// @vitest-environment node
import { createGroundSurface, GroundTrait } from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    destroy,
    removeTrait,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import { it, noteWorldChanged } from "@spawnite/engine/testing";
import { heightfieldMapSchema } from "@spawnite/schema";
import { expect, vi } from "vitest";
import "../../src/home/kit";
import { HomePiece } from "../../src/home/pieces";
import { readHomeStoreyFills } from "../../src/home/StoreyFills";
import { readFloorUnder } from "../../src/home/storeyFloors";
import forestEdgeMap from "../../src/maps/forest-edge.json";

//  A storey's fill reads the floors of its own block alone through
//  `storeyFloors.ts`, so a floor placed or taken away updates only that
//  block's fill across the base.

//  A piece's models load files a node page cannot fetch.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ModelView: () => null,
}));
//  The fill's light needs a Game's light pool, which no case here has.
vi.mock("../../src/forest/SunFill", () => ({ SunFill: () => null }));
//  The torch's flame loads its atlas, which a node page has no image for.
vi.mock("../../src/lantern/PaintedFlame", () => ({
    PaintedFlame: () => null,
    torchFlame: {},
}));

const ground = createGroundSurface(heightfieldMapSchema.parse(forestEdgeMap));

/** A piece's record, wherever it stands. */
const pieceRecord = (piece: HomePiece = HomePiece.Floor) =>
    PieceTrait({
        piece,
        x: 0,
        y: 0,
        z: 0,
        quarterTurns: 0,
        variant: "",
        placedBy: "",
        isStored: false,
        storedBy: "",
    });

it("updates only the fill of the block a floor comes to or leaves, in a base of 200 pieces", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    world.spawn(GroundTrait({ surface: ground }));
    //  Fifty blocks 4 m apart, each a floor on the ground, a roof a storey
    //  over it and two more pieces, as a large base stands.
    const blocks = Array.from({ length: 50 }, (_, index) => ({
        x: (index % 10) * 4 + 2,
        z: Math.floor(index / 10) * 4 + 2,
    }));
    const roofs = blocks.map(({ x, z }) => {
        const base = ground.readHeightAt({ x, z });
        spawn(writer, { position: [x, base, z], traits: [pieceRecord()] });
        for (const piece of [HomePiece.Wall, HomePiece.Chest])
            spawn(writer, {
                position: [x + 1.5, base, z],
                traits: [pieceRecord(piece)],
            });
        return spawn(writer, {
            position: [x, base + 6, z],
            traits: [pieceRecord(HomePiece.Roof)],
        });
    });
    const readRoofFills = () =>
        new Map(
            readHomeStoreyFills(world)
                .filter((fill) => roofs.includes(fill.entity))
                .map((fill) => [
                    fill.entity,
                    { y: fill.y, distance: fill.distance },
                ]),
        );
    const before = readRoofFills();
    expect(before.size).toBe(roofs.length);
    //  A floor a storey up in the first block, then taken away.
    const first = blocks[0];
    const placed = spawn(writer, {
        position: [first.x, ground.readHeightAt(first) + 3, first.z],
        traits: [pieceRecord()],
    });
    //  The step that took the placement ends, as a room's does.
    noteWorldChanged(world);
    const withFloor = readRoofFills();
    const changedOnPlace = roofs.filter(
        (roof) =>
            withFloor.get(roof)?.y !== before.get(roof)?.y ||
            withFloor.get(roof)?.distance !== before.get(roof)?.distance,
    );
    expect(changedOnPlace).toEqual([roofs[0]]);
    destroy(writer, placed);
    noteWorldChanged(world);
    expect(readRoofFills()).toEqual(before);
});

it("reads no floor that was taken away, lost its record or left its slot to another piece", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const site = { x: 2, z: 2, cover: 10, ground: 0 };
    const placeFloor = () =>
        spawn(writer, { position: [2, 3, 2], traits: [pieceRecord()] });
    let floor = placeFloor();
    expect(readFloorUnder(world, site)).toBe(3);
    //  Taken away, and its slot taken by a wall standing higher at the
    //  same place, which a handle kept from the floor would read.
    destroy(writer, floor);
    const wall = spawn(writer, {
        position: [2, 5, 2],
        traits: [pieceRecord(HomePiece.Wall)],
    });
    expect(readFloorUnder(world, site)).toBe(0);
    destroy(writer, wall);
    //  Placed and taken away again and again at one site.
    for (let round = 0; round < 20; round += 1) {
        floor = placeFloor();
        expect(readFloorUnder(world, site)).toBe(3);
        destroy(writer, floor);
        expect(readFloorUnder(world, site)).toBe(0);
    }
    //  A floor that loses its record and stays in the world.
    floor = placeFloor();
    expect(readFloorUnder(world, site)).toBe(3);
    removeTrait(writer, floor, PieceTrait);
    expect(readFloorUnder(world, site)).toBe(0);
});
