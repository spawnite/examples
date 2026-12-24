// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    createHeadlessGame,
    mountHeadlessScene,
    readTrait,
    requireAuthority,
    setTrait,
    stepWorld,
    type Entity,
    type World,
} from "@spawnite/engine";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { BrandTrait } from "../../src/brand/brandRecord";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { DockBoardTrait } from "../../src/dock/dockBoard";
import { FairMark, FestivalTrait, findFestival } from "../../src/dock/festival";
import { game } from "../../src/tapGame";
import { HelpersTrait } from "../../src/workers/helpers";
import { readBrandSheet } from "../../src/hud/BrandSheet";
import { readFestivalSheet } from "../../src/hud/FestivalSheet";
import { readJournal } from "../../src/hud/TrailJournal";
import {
    ContributionsTrait,
    findIslandRecord,
} from "../../src/records/islandRecord";
import { PavilionTrait } from "../../src/juice/pavilion";
import { IslandChain } from "../../src/scenes/IslandChain";
import { findTrail, TrailTrait, trailJournal } from "../../src/trail/trail";
import {
    readContributionsView,
    readDockBoardView,
    readHelpersView,
    readJuiceryView,
    readPavilionView,
} from "../../src/views/viewReads";

//  What a view's useWorldRead holds from one read to the next is its own.
//  A record the world lends dies with the frame that read it, so an answer
//  that holds one throws a frame later; an array in a record changes in
//  place, so an answer that holds one never draws again. A system's read
//  is lent the same way until its system returns, which a test can run.

const unmounts: (() => Promise<void>)[] = [];

afterEach(async () => {
    for (const unmount of unmounts.splice(0)) await unmount();
});

/** The island's stations on a development world, which lends records,
 *  with a crew member, a fair and a find in its records. */
async function mountDevIsland() {
    const { world } = await createHeadlessGame({
        game,
        scene: () => undefined,
    });
    const island = await mountHeadlessScene(IslandChain, world);
    unmounts.push(async () => {
        await island.unmount();
        world.destroy();
    });
    const authority = requireAuthority(world);
    const crew = { playerId: "ada", name: "Ada", bottles: 3, given: 2 };
    setTrait(authority, findIslandRecord(world)!, ContributionsTrait, {
        crew: [crew],
    });
    setTrait(authority, findFestival(world)!, FestivalTrait, {
        fair: {
            number: 1,
            theme: "citrus",
            targets: [10],
            bottles: 3,
            landed: [FairMark.Label],
            crew: [
                {
                    playerId: "ada",
                    name: "Ada",
                    isVisitor: false,
                    bottles: 3,
                },
            ],
            otherBottles: 0,
        },
        plaques: [
            {
                fair: 0,
                theme: "citrus",
                name: "Ada",
                atSeconds: 1,
                names: ["Ada"],
                hasOthers: false,
            },
        ],
    });
    const credit = { name: "Ada", playerId: "ada", atSeconds: 1 };
    setTrait(authority, findTrail(world)!, TrailTrait, {
        found: [{ ...credit, discovery: trailJournal[0] }],
        journal: [
            {
                ...credit,
                entry: trailJournal[0],
                finderId: "ada",
                finderName: "Ada",
                isSpecimen: false,
            },
        ],
    });
    return world;
}

const traits = [
    BrandTrait,
    ContributionsTrait,
    DockBoardTrait,
    FestivalTrait,
    HelpersTrait,
    JuiceryTrait,
    PavilionTrait,
    TrailTrait,
];

/** Adds `value` and every object in it to `into`. */
function collect(value: unknown, into: Set<unknown>) {
    if (typeof value !== "object" || value === null || into.has(value)) return;
    into.add(value);
    for (const item of Object.values(value)) collect(item, into);
}

/** The path to the first object in `value` that `held` holds, or null. */
function findHeld(
    value: unknown,
    held: Set<unknown>,
    path = "answer",
): string | null {
    if (typeof value !== "object" || value === null) return null;
    if (held.has(value)) return path;
    for (const [key, item] of Object.entries(value)) {
        const found = findHeld(item, held, `${path}.${key}`);
        if (found) return found;
    }
    return null;
}

const reads: Record<string, (world: World) => unknown> = {
    readBrandSheet,
    readContributionsView,
    readDockBoardView,
    readFestivalSheet,
    readHelpersView,
    readJournal,
    readJuiceryView,
    readPavilionView,
};

it.each(Object.entries(reads))(
    "%s holds nothing the world keeps past the read",
    async (_, read) => {
        const world = await mountDevIsland();
        const { answer, shared } = runAuthoritativeSystemForTest(
            { world, step: () => stepWorld(world) },
            () => {
                const stored = new Set<unknown>();
                for (const trait of traits)
                    for (const entity of world.query(trait))
                        collect(readTrait(entity as Entity, trait), stored);
                const answer = read(world);
                return { answer, shared: findHeld(answer, stored) };
            },
        );
        expect(shared).toBeNull();
        expect(() => JSON.stringify(answer)).not.toThrow();
    },
);
