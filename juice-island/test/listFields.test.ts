import { readFileSync } from "node:fs";
import { join as joinPath } from "node:path";
import { expect, it } from "vitest";
import { readTrait } from "@spawnite/engine/core";
import {
    BookSet,
    BottleBookTrait,
    findBottleBook,
} from "../src/juice/bottleBook";
import { BoatTrait, findBoat } from "../src/dock/boat";
import { DockBoardTrait, findDockBoard } from "../src/dock/dockBoard";
import { FestivalTrait, findFestival } from "../src/dock/festival";
import {
    ContributionsTrait,
    findIslandRecord,
    IslandAction,
    IslandLogTrait,
} from "../src/records/islandRecord";
import { Palette } from "../src/brand/palettes";
import { findPavilion, PavilionTrait } from "../src/juice/pavilion";
import { findTrail, HidingPlace, TrailTrait } from "../src/trail/trail";
import { openIsland, type Saved } from "./island";

/** What each list field held when the fixture was saved, by plain arrays
 *  before the island's traits moved to `list` fields. */
export const written = {
    book: {
        filled: [
            {
                slot: "lime-juice",
                playerId: "ada",
                name: "Ada",
                atSeconds: 1_800_000_010,
            },
            {
                slot: "orange-juice",
                playerId: "",
                name: "",
                atSeconds: 1_800_000_020,
            },
        ],
        awarded: [{ set: BookSet.Orchard, atSeconds: 1_800_000_030 }],
    },
    log: {
        entries: [
            {
                id: 1,
                action: IslandAction.Planted,
                thing: "lime",
                playerId: "ada",
                name: "Ada",
                atSeconds: 1_800_000_001,
            },
            {
                id: 2,
                action: IslandAction.FirstSold,
                thing: "lime-juice",
                playerId: "",
                name: "",
                atSeconds: 1_800_000_002,
            },
        ],
    },
    contributions: {
        crew: [{ playerId: "ada", name: "Ada", bottles: 14, given: 3 }],
    },
    dockBoard: {
        places: [
            { task: "pick-fruit", target: 12, count: 5, draw: 3 },
            { refillsAtSeconds: 1_800_000_500, finished: "pick-oranges" },
        ],
        earned: ["first", "second"],
    },
    festival: {
        plaques: [
            {
                fair: 1,
                theme: "Citrus",
                name: "Lime Fair",
                atSeconds: 1_800_000_100,
                names: ["Ada", "Bo"],
                hasOthers: true,
            },
        ],
        labels: [Palette.Lagoon],
        pennants: [Palette.Coral, Palette.Hibiscus],
    },
    trail: {
        tides: [{ tide: "tide-1", atSeconds: 1_800_000_200 }],
        searched: [HidingPlace.CrabPot, HidingPlace.Crate],
        found: [
            {
                discovery: "wild-lime-cutting",
                playerId: "ada",
                name: "Ada",
                atSeconds: 1_800_000_210,
            },
        ],
        journal: [
            {
                entry: "wild-lime-cutting",
                finderId: "ada",
                finderName: "Ada",
                playerId: "ada",
                name: "Ada",
                atSeconds: 1_800_000_220,
                isSpecimen: false,
            },
        ],
    },
    boat: { asks: [6, 4], loaded: [3, 1], loose: [3, 1] },
    pavilion: { delivered: [5, 2] },
};

it("opens an island saved before its traits held list fields with every list as it was saved", async () => {
    const saved: Saved = JSON.parse(
        readFileSync(
            joinPath(import.meta.dirname, "fixtures/island-before-lists.json"),
            "utf8",
        ),
    );
    const { world } = await openIsland(saved, 1_800_001_000);

    expect(readTrait(findBottleBook(world)!, BottleBookTrait)).toEqual(
        written.book,
    );
    const record = findIslandRecord(world)!;
    expect(readTrait(record, IslandLogTrait)).toEqual(written.log);
    expect(readTrait(record, ContributionsTrait)).toEqual(
        written.contributions,
    );
    expect(readTrait(findDockBoard(world)!, DockBoardTrait)).toMatchObject(
        written.dockBoard,
    );
    expect(readTrait(findFestival(world)!, FestivalTrait)).toMatchObject(
        written.festival,
    );
    expect(readTrait(findTrail(world)!, TrailTrait)).toMatchObject(
        written.trail,
    );
    expect(readTrait(findBoat(world)!, BoatTrait)).toMatchObject(written.boat);
    expect(readTrait(findPavilion(world)!, PavilionTrait)).toMatchObject(
        written.pavilion,
    );
});
