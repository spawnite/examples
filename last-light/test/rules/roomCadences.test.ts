// @vitest-environment node
import {
    defineRoom,
    readWorldTick,
    readTickIndex,
} from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { expect } from "vitest";
import { isRoomScanDue, roomCadences } from "../../src/rules/roomCadences";

it("runs the shifted scans in distinct slots at 20 Hz", ({
    createTestWorld,
}) => {
    const { step, world } = createTestWorld({
        room: defineRoom({ tickRate: 20 }),
    });
    const slots = [
        ["keepSiteStates", [1, 11, 21, 31]],
        ["keepResultAudiences", [3, 8, 13, 18, 23, 28, 33, 38]],
        ["showKilnIron", [4, 9, 14, 19, 24, 29, 34, 39]],
        ["packHomesForRoom", [7]],
    ] as const;
    expect(
        Object.entries(roomCadences)
            .filter(([, cadence]) => cadence.offsetSeconds > 0)
            .map(([name]) => name)
            .sort(),
    ).toEqual(slots.map(([name]) => name).sort());

    const observed = slots.map((): number[] => []);
    for (let elapsed = 0; elapsed < 40; elapsed++) {
        const tick = readWorldTick(world);
        slots.forEach(([name], index) => {
            if (isRoomScanDue({ tick, world }, name))
                observed[index].push(readTickIndex(tick));
        });
        step();
    }
    expect(observed).toEqual(slots.map(([, ticks]) => ticks));
});
