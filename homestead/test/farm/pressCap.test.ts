// @vitest-environment jsdom
import { expect, onTestFinished } from "vitest";
import {
    engineActions,
    readBoundKeys,
    readInteractKeyLabel,
    trackMovementKeys,
} from "@spawnite/engine";
import { it } from "./farmyard";

//  Every press plate on the farm, the engine's stock ones included, reads
//  Click on a computer, while Space still presses it.

it("reads Click on a press plate's cap, and binds the press to Space", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    onTestFinished(trackMovementKeys(window, world));
    expect(readInteractKeyLabel()).toBe("Click");
    expect(readBoundKeys(engineActions.interact)).toEqual(["Space"]);
});
