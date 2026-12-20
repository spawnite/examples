// @vitest-environment node
import { expect, it } from "vitest";
import { readHomeSpot } from "../../src/workers/workplaces";
import { readIslanderName, readIslanderTag } from "../../src/hud/crew";
import { join, openIsland, spawnWorker } from "../island";

it("names a worker by its place, the page's own islander You, and another player's islander by name", async () => {
    const { world } = await openIsland();
    const worker = spawnWorker(world, 1, readHomeSpot(1));
    const ada = join(world, { name: "Ada" });
    const bo = join(world, { name: "Bo", at: readHomeSpot(0) });

    expect(readIslanderName(world, worker, ada.player)).toBe("Worker 2");
    expect(readIslanderName(world, ada.character, ada.player)).toBe("You");
    expect(readIslanderName(world, bo.character, ada.player)).toBe("Bo");
});

it("tags a worker's mark with its number, the page's own islander's with You, and a crewmate's with an initial, even one named You", async () => {
    const { world } = await openIsland();
    const worker = spawnWorker(world, 1, readHomeSpot(1));
    const ada = join(world, { name: "Ada" });
    const you = join(world, { name: "You", at: readHomeSpot(0) });

    expect(readIslanderTag(world, worker, ada.player)).toBe("2");
    expect(readIslanderTag(world, ada.character, ada.player)).toBe("You");
    expect(readIslanderTag(world, you.character, ada.player)).toBe("Y");
});
