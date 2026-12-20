// @vitest-environment node
import { describe, expect } from "vitest";
import { it } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { readHomeLevel } from "../../src/group/group";
import { spawnTestGroup, spawnWaitingGroup } from "./fixtures";

//  The level a player's own pay reads: the group that lists them, or the
//  old group whose packed home waits for them, or 1.

describe("a player's home level", () => {
    it("reads the group that lists the player before a home that waits for them", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        spawnWaitingGroup(world, "ada", 10);
        spawnTestGroup(world, { level: 4, leader: "ada" });
        expect(readHomeLevel(world, "ada")).toBe(4);
    });

    it("reads the home that waits for a player no group lists", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        spawnWaitingGroup(world, "ada", 7);
        expect(readHomeLevel(world, "ada")).toBe(7);
        expect(readHomeLevel(world, "ben")).toBe(1);
    });
});
