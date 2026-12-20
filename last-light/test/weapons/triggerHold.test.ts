// @vitest-environment node
import { useLoading } from "@spawnite/engine";
import { expect, it, onTestFinished } from "vitest";
import { isTriggerPressHeld } from "../../src/weapons/triggerHold";

//  The trigger's press fires nothing under the loading screen, at the
//  first load and at a scene change, where the cursor's capture outlives
//  the screen rising: alone, its fire command would run with the steps.

it("holds a press while the loading screen covers the game, and lets it fire once the screen lifts", () => {
    useLoading.setState({ covered: true });
    onTestFinished(() => useLoading.setState({ covered: false }));
    expect(isTriggerPressHeld()).toBe(true);

    useLoading.setState({ covered: false });
    expect(isTriggerPressHeld()).toBe(false);
});
