// @vitest-environment node
import { holdInput, readControlled, readTrait } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestPage, type TestRoom } from "@spawnite/room/testing";
import { afterEach, describe, expect, it } from "vitest";
import { CarTrait, noRoll, readLocalCar } from "../../src/car/car";
import { driving } from "../../src/car/inputs";
import { game } from "../../src/game";
import { Court } from "../../src/scenes/Court";
import { startPracticeRoom } from "../practice/practiceRoom";
import { holdControls } from "./driving";

//  A right click let go and pressed again between two ticks, after a held
//  jump, at 150 ms: the step reads jump held on both ticks, and the
//  press again still fires the double jump, on the page and the room, as
//  a release and a press a tick apart do.

const timeout = 120_000;
const link = { latencyMilliseconds: 150, jitterMilliseconds: 20 };

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

enum SecondPress {
    NextTick = "next-tick",
    SameTick = "same-tick",
    ChangesOnly = "changes-only",
}

/** Hold Jump from the floor, then let go and press again in the air. */
async function jumpTwice(second: SecondPress) {
    room = await startPracticeRoom({ game, scene: Court, seed: 1 });
    const started = room;
    await started.play(0.2);
    const page = await started.joinPage({ name: "Ada", link, seed: 1 });
    await started.play(1.5);
    holdControls(page, { jump: true });
    await started.play(0.3);
    pressAgain(page, second);
    await started.play(1);
    const [car] = readControlled(started.world, page.player, CarTrait);
    const pageCar = readLocalCar(page.world);
    return {
        page:
            (pageCar && readTrait(pageCar, CarTrait)?.secondJumpSeconds) ??
            null,
        room: (car && readTrait(car, CarTrait)?.secondJumpSeconds) ?? null,
    };
}

/** Lets jump go and presses it again, before the page's next tick or a
 *  tick apart. */
function pressAgain(page: TestPage, second: SecondPress) {
    let stage = 0;
    const stop = page.onStep(() => {
        if (stage === 0) {
            if (second === SecondPress.ChangesOnly) {
                // The room can carry both changes after the press expires.
                // Reproduce that input without sending a fresh press.
                holdInput(page, driving.inputs.jump, false);
                holdInput(page, driving.inputs.jump, true);
            } else {
                holdControls(page, {});
                if (second === SecondPress.SameTick)
                    holdControls(page, { jump: true });
            }
        } else if (stage === 1 && second === SecondPress.NextTick)
            holdControls(page, { jump: true });
        else stop();
        stage += 1;
    });
}

describe("a jump pressed again between two ticks", () => {
    it(
        "fires the double jump a tick apart, the control",
        async () => {
            const seen = await jumpTwice(SecondPress.NextTick);
            expect(seen.page).toBeGreaterThan(noRoll);
            expect(seen.room).toBeGreaterThan(noRoll);
        },
        timeout,
    );

    it(
        "fires the double jump when the release and the press share a tick",
        async () => {
            const seen = await jumpTwice(SecondPress.SameTick);
            expect(seen.page).toBeGreaterThan(noRoll);
            expect(seen.room).toBeGreaterThan(noRoll);
        },
        timeout,
    );

    it(
        "ignores carried changes without a fresh jump press",
        async () => {
            const seen = await jumpTwice(SecondPress.ChangesOnly);
            expect(seen).toEqual({ page: noRoll, room: noRoll });
        },
        timeout,
    );
});
