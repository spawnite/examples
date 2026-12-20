// @vitest-environment node
import { expect } from "vitest";
import { it } from "@spawnite/engine/testing";
import { freeSpotReserve } from "../../src/lantern/packOrder";
import { listFreeSpots, readFreeSpots } from "../../src/lantern/roomPack";
import { makeSite } from "../home/site";
import { fillKept, passForRoom, standHome } from "./roomPackFixtures";

//  The room's pack for room on the tests' own map, the forest edge: the
//  survey was made for the valley, so the room packs nothing for room on
//  any other map. The room's tests on the valley are in
//  roomPackValley.test.ts.

it("packs nothing for room on a map the survey was not made for", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const [spot] = listFreeSpots(made.world);
    const dry = standHome(made, spot, 0, {
        dryForSeconds: 3_600,
        //  Too soon for the dry pack, which waits 10 min past an exit.
        awaySeconds: 60,
    });
    fillKept(made, freeSpotReserve - 1);
    expect(readFreeSpots(made.world)).toBe(freeSpotReserve - 1);
    expect(passForRoom(made).packed).toBeNull();
    expect(dry.isAlive()).toBe(true);
});
