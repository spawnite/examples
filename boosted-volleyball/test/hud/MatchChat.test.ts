// @vitest-environment node
import { ControlledTrait, NetworkIdTrait } from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { expect } from "vitest";
import { readChatSide } from "../../src/hud/MatchChat";
import { Side, SideTrait } from "../../src/rules/sides";

it("colors the sender by their own car and leaves unseated messages neutral", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    for (const side of [Side.Orange, Side.Blue]) {
        const id = side === Side.Orange ? "1" : "2";
        const controller = world.spawn(NetworkIdTrait({ id }));
        world.spawn(ControlledTrait({ controller }), SideTrait({ side }));
    }
    expect(readChatSide(world, "1")).toBe(Side.Orange);
    expect(readChatSide(world, "2")).toBe(Side.Blue);
    expect(readChatSide(world, "3")).toBeNull();
    expect(readChatSide(world, null)).toBeNull();
});
