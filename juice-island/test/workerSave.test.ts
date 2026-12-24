// @vitest-environment node
import { readFileSync } from "node:fs";
import { join as joinPath } from "node:path";
import { expect, it } from "vitest";
import { defineTrait } from "@spawnite/engine/core";
import {
    readEachSaveRecords,
    writeEachSaveRecords,
} from "@spawnite/engine/testing";
import { readJuicery, readHelpers } from "../src/juice/stations";
import { readIslandLevel } from "../src/juice/upgrades";
import {
    HelperTraining,
    isChoreTaught,
    teachableChores,
} from "../src/workers/helpers";
import { game } from "../src/tapGame";
import { readActionPicture } from "../src/hud/islandLog";
import { IslandAction } from "../src/records/islandRecord";
import { checkpoint, openBareIsland, openIsland, step } from "./island";

//  An island saved before the hands were renamed workers keeps the
//  workers it bought, read from the record's old `hands` count, and plays
//  as it did, every chore taught and taken over.

const key = "game.helpers";

/** The helpers record as version 1 kept it, its workers named hands. */
const helpersBeforeWorkers = defineTrait(
    "islandHelpersBeforeWorkers",
    {
        pickedPlots: 0,
        pressers: 0,
        bottlers: 0,
        pickerTraining: HelperTraining.None,
        presserTraining: HelperTraining.None,
        bottlerTraining: HelperTraining.None,
        hands: 2,
    },
    {
        types: {
            pickedPlots: "uint8",
            pressers: "uint8",
            bottlers: "uint8",
            hands: "uint8",
        },
    },
);

const fixture = JSON.parse(
    readFileSync(
        joinPath(import.meta.dirname, "fixtures/island-before-lists.json"),
        "utf8",
    ),
) as { world: { each: { versions: Record<string, number> } } };
const stored = readEachSaveRecords(fixture.world.each);

/** The fixture's helpers record, by its id, and a copy of its part. */
function findHelpers() {
    for (const [id, record] of Object.entries(stored)) {
        const part = record?.parts?.[key];
        if (record && part)
            return { id, record, part: structuredClone(part) } as const;
    }
    throw new Error("The fixture holds no helpers record.");
}

/** Opens the fixture's island with its helpers record at its stored
 *  version, holding `hands`. */
async function openWithHands(hands: number) {
    const { id, record, part } = findHelpers();
    const each = writeEachSaveRecords(game, {
        saves: {
            [key]: {
                version: fixture.world.each.versions[key],
                trait: helpersBeforeWorkers,
            },
        },
        records: {
            [id]: { ...record, parts: { [key]: { ...part, hands } } },
        },
    });
    return openIsland({ ...fixture, world: { ...fixture.world, each } });
}

it("keeps the workers an island bought before the rename, and saves them as workers", async () => {
    expect(fixture.world.each.versions[key]).toBe(1);
    const island = await openWithHands(4);

    expect(readHelpers(island.world)?.workers).toBe(4);
    const saved = checkpoint(island) as typeof fixture;
    const part = readEachSaveRecords(saved.world.each)[findHelpers().id]!.parts[
        key
    ];
    expect(part).toMatchObject({ workers: 4 });
    expect(part).not.toHaveProperty("hands");
    expect(saved.world.each.versions[key]).toBe(
        game.worldSaves.helpers.version,
    );
});

it("counts every chore taught and taken over on an island saved before the teaching", async () => {
    const island = await openWithHands(2);
    const helpers = readHelpers(island.world);

    for (const chore of teachableChores)
        expect(isChoreTaught(helpers, chore)).toBe(true);
    expect(helpers?.takenOverChores).toBe(helpers?.taughtChores);
});

it("opens a fresh island with no chore taught, once it steps", async () => {
    const island = await openBareIsland();
    step(island.world);
    const helpers = readHelpers(island.world);

    for (const chore of teachableChores)
        expect(isChoreTaught(helpers, chore)).toBe(false);
    expect(helpers?.takenOverChores).toBe(0);
});

it("names a hire the log kept as a hand a worker, and draws the worker's picture for it", () => {
    const step = game.worldSaves.log.migrations?.[3];
    const hand = { id: 4, action: IslandAction.Hired, thing: "hand" };
    const picker = { id: 5, action: IslandAction.Hired, thing: "picker" };

    expect(step?.({ entries: [hand, picker] })).toEqual({
        entries: [{ ...hand, thing: "worker" }, picker],
    });
    expect(
        readActionPicture({
            ...hand,
            thing: "worker",
            playerId: "ada",
            name: "Ada",
            atSeconds: 0,
        }),
    ).toBe("island-worker");
});

it("counts every chore taught on an island saved before it kept a helpers record, once it steps", async () => {
    const saved: unknown = JSON.parse(
        readFileSync(
            joinPath(
                import.meta.dirname,
                "fixtures/island-before-juicery.json",
            ),
            "utf8",
        ),
    );
    const island = await openIsland(saved, 1_800_000_000);
    step(island.world);

    const helpers = readHelpers(island.world);
    for (const chore of teachableChores)
        expect(isChoreTaught(helpers, chore)).toBe(true);
    expect(helpers?.takenOverChores).toBe(helpers?.taughtChores);
});

it("keeps the two workers of an island saved before it kept a helpers record, and gives a fresh island none", async () => {
    const saved: unknown = JSON.parse(
        readFileSync(
            joinPath(
                import.meta.dirname,
                "fixtures/island-before-juicery.json",
            ),
            "utf8",
        ),
    );
    const island = await openIsland(saved, 1_800_000_000);
    step(island.world);
    expect(readHelpers(island.world)?.workers).toBe(2);

    const fresh = await openBareIsland();
    step(fresh.world);
    expect(readHelpers(fresh.world)?.workers).toBe(0);
    //  A count a save names is kept, a fresh island's none among them.
    const again = await openBareIsland(checkpoint(fresh));
    step(again.world);
    expect(readHelpers(again.world)?.workers).toBe(0);
});

it("keeps a saved island's untaught chores untaught, and a fresh island's, once each steps", async () => {
    const fresh = await openBareIsland();
    step(fresh.world);
    expect(readHelpers(fresh.world)?.taughtChores).toBe(0);

    const again = await openBareIsland(checkpoint(fresh));
    step(again.world);
    expect(readHelpers(again.world)?.taughtChores).toBe(0);
});

it("counts every chore taught on an island saved before the hires, though it is saved again before its first step", async () => {
    const saved: unknown = JSON.parse(
        readFileSync(
            joinPath(
                import.meta.dirname,
                "fixtures/island-before-juicery.json",
            ),
            "utf8",
        ),
    );
    const first = await openIsland(saved, 1_800_000_000);
    const again = await openIsland(checkpoint(first), 1_800_000_000);
    step(again.world);

    const helpers = readHelpers(again.world);
    for (const chore of teachableChores)
        expect(isChoreTaught(helpers, chore)).toBe(true);
    expect(helpers?.workers).toBe(2);
    //  Saved before the Juicery too, it keeps the level that opens all it
    //  had: its east plots and the east press.
    expect(readIslandLevel(readJuicery(again.world))).toBe(5);
});
