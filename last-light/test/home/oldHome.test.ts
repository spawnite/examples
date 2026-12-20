// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect } from "vitest";
import {
    inUnits,
    Material as Gathered,
    materialUnits,
} from "../../src/gathering/kinds";
import {
    box,
    defineGame,
    definePrefab,
    destroy,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import {
    buildingSaves,
    demolishPiece,
    PieceTrait,
} from "@spawnite/engine/building";
import { it, runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { StorageTrait, type ItemStack } from "@spawnite/engine/inventory";
import { game } from "../../src/game";
import type { PlacedPiece } from "../../src/home/layout";
import { Facing, HomePiece, Material, pieceRows } from "../../src/home/pieces";
import { homeSaves } from "../../src/home/save";
import { ChestTrait, KilnTrait } from "../../src/home/traits";
import { LanternTrait } from "../../src/lantern/lantern";
import { LanternPieceTrait, lanternSave } from "../../src/lantern/save";
import { openWorldRecord } from "../world/worldRecord";
import { groundY, makeSite } from "./site";

//  A home saved before the home's rules changed, loaded on them. The
//  fixture is the world's record of a home built on the base's own
//  placement before the clear ring, the two storeys, the stairs' support,
//  the slope roof's retirement and the roof's check against trees: a
//  two-storey house up a ramp under gable roofs with a door, a lean-to
//  under a single slope with a torch on it, a shed of low walls under a
//  gable roof, a gable eave through a trunk, a torch half a metre over
//  the ground, a chest 1 m from the post, and a chest and a kiln holding
//  what they held. It keeps each kind's price on the base beside it.

const fixture = JSON.parse(
    readFileSync(new URL("./oldHome.fixture.json", import.meta.url), "utf8"),
) as {
    home: PlacedPiece[];
    costs: Record<string, Partial<Record<Material, number>>>;
    record: unknown;
};

const worldGame = defineGame({
    name: "home-world",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
    worldSaves: { lanterns: lanternSave, ...buildingSaves, ...homeSaves },
});

/** The trunk the house's south eave passed through, as the map's scatter
 *  stands one: a fixed solid. */
const trunk = definePrefab("oldHomeTestTrunk", {
    collider: { shape: box({ size: [0.3, 10, 0.3] }) },
});

/** A piece's place as one string, to compare sets of them. */
const placeOf = ({ piece, cell, quarterTurns }: PlacedPiece) =>
    `${piece} ${cell.join(",")} ${quarterTurns}`;

it("stands an old home's every piece where it stood, drops none when one goes, and keeps its stores and prices", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const writer = requireAuthority(made.world);
    //  The record brings its own lantern.
    destroy(writer, made.lantern);
    spawn(writer, trunk, { position: [159, groundY + 5, 147.7] });
    made.step();
    openWorldRecord(made.world, fixture.record, { game: worldGame });
    made.step();
    const [lantern] = made.world.query(LanternTrait);
    const standing = () =>
        made.world.query(PieceTrait).flatMap((entity) => {
            const record = entity.get(PieceTrait)!;
            return [
                placeOf({
                    piece: record.piece as HomePiece,
                    cell: [record.x, record.y, record.z],
                    quarterTurns: record.quarterTurns,
                }),
            ];
        });
    //  Every piece where it stood, on its lantern's land.
    expect(standing().sort()).toEqual(fixture.home.map(placeOf).sort());
    for (const entity of made.world.query(PieceTrait))
        expect(entity.get(LanternPieceTrait)?.lantern).toBe(lantern);
    //  The chest keeps its stacks and the kiln its queue. The record is
    //  from before the material units, so its counts load in them once.
    const chest = made.world
        .query(ChestTrait)
        .find((entity) => entity.get(PieceTrait)?.x === 79)!;
    expect(chest.get(StorageTrait)?.stacks.slice(0, 5)).toEqual([
        { item: Material.Wood, count: 7 * materialUnits[Material.Wood] },
        null,
        null,
        null,
        { item: "ore", count: 3 * materialUnits[Gathered.Ore] },
    ] satisfies (ItemStack | null)[]);
    const [kiln] = made.world.query(KilnTrait);
    expect(kiln.get(KilnTrait)?.queue).toHaveLength(3);
    //  Taking the kiln down weighs every piece round it on today's support
    //  rule, and none falls: the ramp, the lean-to's slope, the shed's
    //  gable on its low walls, the torch on its footing.
    expect(
        runAuthoritativeSystemForTest(made, (step) => demolishPiece(step, kiln))
            .refusal,
    ).toBeUndefined();
    for (let tick = 0; tick < 5; tick++) made.step();
    const kilnAt = placeOf(
        fixture.home.find((piece) => piece.piece === HomePiece.Kiln)!,
    );
    expect(standing().sort()).toEqual(
        fixture.home
            .map(placeOf)
            .filter((place) => place !== kilnAt)
            .sort(),
    );
    //  Each kind the base built costs what it cost there, in the new units.
    for (const [piece, cost] of Object.entries(fixture.costs))
        expect([
            piece,
            pieceRows[piece as HomePiece].facings[Facing.Wood].cost,
        ]).toEqual([piece, inUnits(cost)]);
});
