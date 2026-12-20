// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import {
    createGroundSurface,
    readUnixSeconds,
    requireAuthority,
    requireWorldId,
    spawn,
} from "@spawnite/engine/core";
import { it, setHeldWorld } from "@spawnite/engine/testing";
import { heightfieldMapSchema } from "@spawnite/schema";
import valleyMap from "../../src/maps/valley.json";
import { game } from "../../src/game";
import { cycleSeconds } from "../../src/night/clock";
import { GatherNodeTrait } from "../../src/gathering/nodes";
import {
    listForestSites,
    type PlacedSite,
} from "../../src/gathering/forestSites";
import { readSiteId } from "../../src/gathering/bands";
import { NodeKind } from "../../src/gathering/resources";
import {
    isRichSite,
    readMostYield,
    readRichDraw,
    richNodeShare,
    richYieldTimes,
    type RichDraw,
} from "../../src/gathering/rich";

//  The views this reads by path, as an import, which `--changed` follows
//  to select it.
void import.meta.glob("../../src/**/*.tsx", { query: "?raw" });

const valley = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
//  The forest's rules over the valley's own ground, as every page lists it.
const sites = listForestSites(
    {
        readHeight: (x, z) => valley.readHeightAt({ x, z }),
        readSlope: (x, z) => valley.readSlopeAt({ x, z }),
        half: valley.size / 2,
    },
    valley.sea,
);

/** What `findTrees` looks for. */
interface FindTreesOptions {
    draw: RichDraw;
    /** Where the walk along +x starts. */
    fromX: number;
    count: number;
    /** Whether `draw` makes each rich or plain. */
    isRich: boolean;
}

/** Marked trees along +x from `fromX`, the first `count` that `draw` makes
 *  rich or plain, as `isRich` asks. */
function findTrees({ draw, fromX, count, isRich }: FindTreesOptions) {
    const found: PlacedSite[] = [];
    for (let x = fromX; found.length < count; x += 0.1) {
        const at = Math.round(x * 10) / 10;
        const site: PlacedSite = {
            id: readSiteId(NodeKind.MarkedTree, at, 0),
            kind: NodeKind.MarkedTree,
            x: at,
            y: 0,
            z: 0,
            reach: 1.6,
        };
        if (isRichSite(site, draw) === isRich) found.push(site);
    }
    return found;
}

/** The ids of the valley's sites `draw` makes rich. */
function listRich(draw: RichDraw) {
    return new Set(
        sites.filter((site) => isRichSite(site, draw)).map((site) => site.id),
    );
}

it("draws about one node in thirty rich over the valley at each dawn", () => {
    expect(richNodeShare).toBeCloseTo(1 / 30);
    let rich = 0;
    const dawns = 10;
    for (let dawn = 0; dawn < dawns; dawn++) {
        const drawn = listRich({ worldHash: 7, dawn });
        rich += drawn.size;
    }
    const share = rich / (sites.length * dawns);
    expect(share).toBeGreaterThan(richNodeShare * 0.9);
    expect(share).toBeLessThan(richNodeShare * 1.1);
});

it("draws a new set at each dawn and its own set in each world", () => {
    const first = listRich({ worldHash: 7, dawn: 100 });
    const next = listRich({ worldHash: 7, dawn: 101 });
    const otherWorld = listRich({ worldHash: 8, dawn: 100 });
    const overlap = (a: Set<string>, b: Set<string>) =>
        [...a].filter((id) => b.has(id)).length / a.size;
    //  Two independent draws share about a thirtieth of their sites.
    expect(overlap(first, next)).toBeLessThan(0.15);
    expect(overlap(first, otherWorld)).toBeLessThan(0.15);
    expect(listRich({ worldHash: 7, dawn: 100 })).toEqual(first);
});

it("reads the dawn from the wall clock's cycle and the world from the one it holds, so a restart at noon draws the same set", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    setHeldWorld(made.world, { id: requireWorldId("valley-one") });
    const draw = readRichDraw(made.world, 5 * cycleSeconds + 10);
    //  Noon of the same cycle, as a room opened again then reads it.
    const restarted = createTestWorld({ plugins: game.plugins });
    setHeldWorld(restarted.world, { id: requireWorldId("valley-one") });
    expect(readRichDraw(restarted.world, 5 * cycleSeconds + 900)).toEqual(draw);
    expect(draw.dawn).toBe(5);
    //  The next cycle opens on the next dawn.
    expect(readRichDraw(made.world, 6 * cycleSeconds).dawn).toBe(6);
    //  Another world draws by another hash.
    setHeldWorld(made.world, { id: requireWorldId("valley-two") });
    expect(readRichDraw(made.world, 5 * cycleSeconds).worldHash).not.toBe(
        draw.worldHash,
    );
});

it("caps rich yields at three times the largest plain yield, a tree's at its highest draw", () => {
    expect(
        [NodeKind.OreOutcrop, NodeKind.MarkedTree].map(readMostYield),
    ).toEqual([192, 72 * richYieldTimes]);
});

it("draws no mark on a rich node: its entity sends no richness, and no view reads the dawn's draw", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    const draw = readRichDraw(made.world, readUnixSeconds(made.world));
    const [tree] = findTrees({ draw, fromX: 3, count: 1, isRich: true });
    const node = spawn(requireAuthority(made.world), {
        position: [tree.x, 0, 0],
        traits: [
            GatherNodeTrait({
                siteId: tree.id,
                kind: NodeKind.MarkedTree,
                reach: 1.6,
            }),
        ],
    });
    const record = node.get(GatherNodeTrait);
    expect(record).toBeDefined();
    expect(Object.keys(record ?? {})).not.toContain("harvest");
    //  A view that drew a rich node apart, as the glint did, would read the
    //  draw: none of the game's views imports it.
    const source = fileURLToPath(new URL("../../src", import.meta.url));
    const views = readdirSync(source, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".tsx"))
        .filter((file) =>
            /from "[./]*(gathering\/)?rich"/.test(
                readFileSync(join(source, file), "utf8"),
            ),
        );
    expect(views).toEqual([]);
});
