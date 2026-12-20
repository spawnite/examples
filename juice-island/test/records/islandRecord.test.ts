// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { requireAuthority, requireWorldId, setTrait } from "@spawnite/engine";
import { addPlayer, setHeldWorld } from "@spawnite/engine/testing";
import {
    addContribution,
    ContributionsTrait,
    findIslandRecord,
    IslandAction,
    islandLogLength,
    mostContributors,
    readContributions,
    readIslandLog,
    readStamps,
    stampPassport,
    writeIslandLog,
} from "../../src/records/islandRecord";
import { mountIsland, unmountIslands } from "../hud/islandWorld";

//  The island's record of bottles loaded, which keeps a bounded crew.

afterEach(unmountIslands);

it("keeps a new contributor's bottles on a full record, and forgets the one who loaded least but never a pavilion giver", async () => {
    const { world } = await mountIsland();
    const authority = requireAuthority(world);
    setTrait(authority, findIslandRecord(world)!, ContributionsTrait, {
        crew: Array.from({ length: mostContributors }, (_, index) => ({
            playerId: `p${index}`,
            name: `P${index}`,
            bottles: index + 5,
            //  p0 loaded least, but gave the pavilion a bottle.
            given: index === 0 ? 1 : 0,
        })),
    });
    const ben = addPlayer(world, { name: "Ben" });

    addContribution(authority, world, ben, { bottles: 1 });
    addContribution(authority, world, ben, { bottles: 1 });

    const crew = readContributions(world);
    expect(crew).toHaveLength(mostContributors);
    expect(crew.find((each) => each.name === "Ben")?.bottles).toBe(2);
    expect(crew.some((each) => each.playerId === "p0")).toBe(true);
    expect(crew.some((each) => each.playerId === "p1")).toBe(false);
    expect(crew.some((each) => each.playerId === "p2")).toBe(true);
});

it("keeps the log's newest lines at its length, dropping the oldest", async () => {
    const { world } = await mountIsland();
    const authority = requireAuthority(world);
    for (let line = 0; line <= islandLogLength; line++)
        writeIslandLog(authority, world, {
            player: null,
            action: IslandAction.Planted,
            thing: `tree-${line}`,
        });

    const log = readIslandLog(world);
    expect(log).toHaveLength(islandLogLength);
    expect(log[0].thing).toBe("tree-1");
    expect(log.at(-1)?.thing).toBe(`tree-${islandLogLength}`);
});

it("stamps a newcomer's passport once for each island the player loads at", async () => {
    const { world } = await mountIsland();
    const authority = requireAuthority(world);
    const ben = addPlayer(world, { name: "Ben" });

    setHeldWorld(world, { id: requireWorldId("w1"), name: "Mango Cay" });
    stampPassport(authority, world, ben);
    stampPassport(authority, world, ben);
    setHeldWorld(world, { id: requireWorldId("w2"), name: "Lime Rock" });
    stampPassport(authority, world, ben);

    expect(readStamps(ben).map(({ world, name }) => ({ world, name }))).toEqual(
        [
            { world: "w1", name: "Mango Cay" },
            { world: "w2", name: "Lime Rock" },
        ],
    );
});
