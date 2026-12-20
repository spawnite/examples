// @vitest-environment node
import {
    GamepadAxis,
    GamepadButton,
    type AxisInputOptions,
    type BindingOptions,
} from "@spawnite/engine/core";
import { expect, it } from "vitest";
import { driving } from "../../src/car/inputs";
import { balls } from "../../src/ball/balls";
import { drills } from "../../src/practice/drills";

//  The car's gamepad layout, Rocket League's default: the triggers drive,
//  the left stick steers and pitches, A jumps, B boosts, X slides, Y
//  turns the ball camera. The game's own verbs take the buttons Rocket
//  League leaves free: the lift the right shoulder, the set the left, and
//  the d-pad down resets a drill.

const { inputs, actions } = driving;

/** What `handle` was declared with: a handle keeps its declaration's
 *  keys and gamepad binding beside its typed face. */
function readDeclared(handle: object) {
    return handle as Pick<BindingOptions, "keys"> & {
        gamepad?: BindingOptions["gamepad"] | AxisInputOptions["gamepad"];
    };
}

it.each([
    {
        name: "throttle",
        gamepad: readDeclared(inputs.throttle).gamepad,
        want: {
            negative: [GamepadButton.LeftTrigger],
            positive: [GamepadButton.RightTrigger],
        },
    },
    {
        name: "stickPitch",
        gamepad: readDeclared(inputs.stickPitch).gamepad,
        want: GamepadAxis.LeftStickY,
    },
    {
        name: "steer",
        gamepad: readDeclared(inputs.steer).gamepad,
        want: GamepadAxis.LeftStickX,
    },
    {
        name: "stickSteer",
        gamepad: readDeclared(inputs.stickSteer).gamepad,
        want: GamepadAxis.LeftStickX,
    },
    {
        name: "boost",
        gamepad: readDeclared(inputs.boost).gamepad,
        want: [GamepadButton.East],
    },
    {
        name: "jump",
        gamepad: readDeclared(inputs.jump).gamepad,
        want: [GamepadButton.South],
    },
    {
        name: "slide",
        gamepad: readDeclared(inputs.slide).gamepad,
        want: [GamepadButton.West],
    },
    {
        name: "airRoll",
        gamepad: readDeclared(inputs.airRoll).gamepad,
        want: [GamepadButton.LeftTrigger],
    },
    {
        name: "lift",
        gamepad: readDeclared(inputs.lift).gamepad,
        want: [GamepadButton.RightShoulder],
    },
    {
        name: "ballCam",
        gamepad: readDeclared(actions.ballCam).gamepad,
        want: [GamepadButton.North],
    },
    {
        name: "set",
        gamepad: readDeclared(balls.actions.set).gamepad,
        want: [GamepadButton.LeftShoulder],
    },
    {
        name: "resetDrill",
        gamepad: readDeclared(drills.actions.resetDrill).gamepad,
        want: [GamepadButton.DpadDown],
    },
])("binds $name on the gamepad", ({ gamepad, want }) => {
    expect(gamepad).toEqual(want);
});

it("holds the pitch with the throttle on W and S, as Rocket League's keys do", () => {
    const keys = { negative: ["KeyS"], positive: ["KeyW"] };
    expect(readDeclared(inputs.throttle).keys).toEqual(keys);
    expect(readDeclared(inputs.pitch).keys).toEqual(keys);
});

it("declares the mouse first for boost and jump, so a keyboard prompt shows the button a player reaches for", () => {
    expect(readDeclared(inputs.boost).keys).toEqual(["MouseLeft", "KeyJ"]);
    expect(readDeclared(inputs.jump).keys).toEqual(["MouseRight", "KeyK"]);
});

it("leaves the keys' pitch, the aerial safety and the look off the gamepad", () => {
    expect(readDeclared(inputs.pitch).gamepad).toBeUndefined();
    expect(readDeclared(inputs.aerialSafety).gamepad).toBeUndefined();
    expect(readDeclared(actions.look).gamepad).toBeUndefined();
});

it.each([
    { name: "jumpPress", press: inputs.jumpPress, held: inputs.jump },
    { name: "boostPress", press: inputs.boostPress, held: inputs.boost },
])(
    "declares $name as a press on its held input's keys and buttons, in the car's context",
    ({ press, held }) => {
        expect(press).toMatchObject({ edge: true });
        expect(readDeclared(press).keys).toEqual(readDeclared(held).keys);
        expect(readDeclared(press).gamepad).toEqual(readDeclared(held).gamepad);
        expect(driving.contexts.car.inputs).toContain(press.name);
    },
);

it("declares the presses after every held button, so each keeps its place in a recording", () => {
    expect(Object.keys(inputs).slice(-2)).toEqual(["jumpPress", "boostPress"]);
});
