import { holdInput } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestPage } from "@spawnite/room/testing";
import { FlipMode } from "../../src/car/flipAssist";
import { driving } from "../../src/car/inputs";
import type { CarControls } from "../../src/car/inputs";

//  A driver who uses every verb of the car in a loop of 12 s: drive,
//  steer, boost, a held jump into a forward roll, a double jump into a side
//  roll, the lift with the help leaning it, pitch and air roll, a
//  powerslide and reverse. Held on the page's own input each tick, as a
//  player's keys are.

/** Seconds the loop takes. */
export const loopSeconds = 12;

/** What the driver holds `seconds` into the loop. */
export function readScriptedControls(seconds: number): Partial<CarControls> {
    const t = seconds % loopSeconds;
    if (t < 2) return { throttle: 1 };
    if (t < 3) return { throttle: 1, steer: 1 };
    if (t < 4) return { throttle: 1, boost: true, steer: -0.5 };
    if (t < 4.3) return { jump: true, throttle: 1 };
    if (t < 4.6) return { throttle: 1 };
    //  A second press with W: the forward roll.
    if (t < 4.65) return { jump: true, throttle: 1 };
    if (t < 6.5) return { throttle: 1, steer: 0.5 };
    if (t < 6.7) return { jump: true };
    if (t < 6.9) return {};
    //  No direction: the double jump, then A: the side roll.
    if (t < 6.95) return { jump: true };
    if (t < 7.2) return {};
    if (t < 7.25) return { jump: true, steer: -1 };
    if (t < 8) return { throttle: 1 };
    if (t < 9) return { lift: true, throttle: 1, steer: 1 };
    if (t < 9.6) return { lift: true, boost: true, throttle: -1 };
    if (t < 10) return { throttle: -1 };
    if (t < 10.5) return { slide: true, steer: 1 };
    if (t < 11.3) return { throttle: 1, steer: 1, slide: true };
    return { throttle: -1, steer: -1 };
}

/** Boost and Jump as `holdControls` last held them on each page. */
const heldButtons = new WeakMap<
    TestPage,
    Pick<CarControls, "boost" | "jump">
>();

/** Holds `controls` on the page's own input, every verb at rest that it
 *  leaves out. Boost's and Jump's presses go down with their held input's
 *  rise alone, as the page's key table presses them: the harness presses a
 *  press again on each true it is given. */
export function holdControls(page: TestPage, controls: Partial<CarControls>) {
    holdInput(page, driving.inputs.throttle, controls.throttle ?? 0);
    //  W and S pitch with the throttle, unless a stick's pitch is given.
    holdInput(
        page,
        driving.inputs.pitch,
        controls.pitch ?? controls.throttle ?? 0,
    );
    holdInput(page, driving.inputs.steer, controls.steer ?? 0);
    holdInput(page, driving.inputs.boost, controls.boost ?? false);
    holdInput(page, driving.inputs.jump, controls.jump ?? false);
    const held = heldButtons.get(page) ?? { boost: false, jump: false };
    const boost = controls.boost ?? false;
    const jump = controls.jump ?? false;
    if (boost !== held.boost) holdInput(page, driving.inputs.boostPress, boost);
    if (jump !== held.jump) holdInput(page, driving.inputs.jumpPress, jump);
    heldButtons.set(page, { boost, jump });
    holdInput(page, driving.inputs.lift, controls.lift ?? false);
    holdInput(page, driving.inputs.slide, controls.slide ?? false);
    holdInput(page, driving.inputs.airRoll, controls.airRoll ?? false);
    holdInput(page, driving.inputs.stickPitch, controls.stickPitch ?? 0);
    holdInput(page, driving.inputs.stickSteer, controls.stickSteer ?? 0);
    holdInput(
        page,
        driving.inputs.aerialSafety,
        controls.aerialSafety ?? false,
    );
    const mode = controls.flipMode ?? FlipMode.Classic;
    holdInput(page, driving.inputs.flipAssist, mode === FlipMode.Assisted);
    holdInput(page, driving.inputs.flipManual, mode === FlipMode.Manual);
}

/** Drives the page's car on the loop from now on, by the page's own ticks. */
export function driveTheLoop(page: TestPage, tickSeconds: number) {
    let ticks = 0;
    page.onStep(() => {
        holdControls(page, readScriptedControls(ticks * tickSeconds));
        ticks++;
    });
}
