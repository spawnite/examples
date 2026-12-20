import {
    axisInput,
    buttonInput,
    definePlugin,
    GamepadAxis,
    GamepadButton,
    inputContext,
    pageAction,
    type BindingOptions,
} from "@spawnite/engine/core";
import { FlipMode } from "./flipAssist";

//  The car's held inputs, the driving context that lists them and the cars'
//  collision layer, declared by a plugin of their own that imports no other
//  module of the game but the flip's mode, which imports none: car.ts reads these handles, and arena.ts reads
//  car.ts as it loads, so the cars plugin, which reads arena.ts, cannot
//  hold them. No verb reads a key: each reads a value of `CarControls`.
//  The gamepad follows Rocket League's default layout.

/** Boost's and Jump's keys and buttons, each declared once for its held
 *  input and its press. */
const boostBindings = {
    keys: ["MouseLeft", "KeyJ"],
    gamepad: [GamepadButton.East],
} as const satisfies Pick<BindingOptions, "keys" | "gamepad">;
const jumpBindings = {
    keys: ["MouseRight", "KeyK"],
    gamepad: [GamepadButton.South],
} as const satisfies Pick<BindingOptions, "keys" | "gamepad">;

/** The car's held inputs, which ride every tick to the room. */
const carInputs = {
    /** W drives, S brakes and reverses, as the right and left triggers do.
     *  In the air, a push along the nose. */
    throttle: axisInput(-1, 1, {
        keys: { negative: ["KeyS"], positive: ["KeyW"] },
        gamepad: {
            negative: [GamepadButton.LeftTrigger],
            positive: [GamepadButton.RightTrigger],
        },
        displayName: "Throttle and reverse",
        description: "Drives forward and back, and pushes the car in the air.",
    }),
    /** The keys' pitch in the air and the roll's forward and back: W and
     *  S, with the throttle. The keyboard aerial safety holds it back. No
     *  name, so the key list keeps W and S under the throttle. */
    pitch: axisInput(-1, 1, {
        keys: { negative: ["KeyS"], positive: ["KeyW"] },
        description:
            "Pitches the car in the air with W and S, nose down on W, and aims the roll forward and back.",
    }),
    /** A gamepad's pitch: the left stick's forward and back, apart from the
     *  triggers and the keys, so the keyboard aerial safety never holds it
     *  back. No name, so the key list leaves it out. */
    stickPitch: axisInput(-1, 1, {
        gamepad: GamepadAxis.LeftStickY,
        description:
            "Pitches the car in the air with the left stick, nose down forward, and aims the roll.",
    }),
    /** A and D, or the left stick across. In the air, yaw, air roll with
     *  the powerslide, and the roll's sides. */
    steer: axisInput(-1, 1, {
        keys: { negative: ["KeyA"], positive: ["KeyD"] },
        gamepad: GamepadAxis.LeftStickX,
        displayName: "Steer",
        description: "Steers, and yaws the car in the air.",
    }),
    /** The left stick across alone, beside the steer that sums it with A
     *  and D: it tells a flip asked by the stick from one asked by the
     *  keys, whose steer reads the same at the end of the stick's travel.
     *  No name, so the key list leaves it out. */
    stickSteer: axisInput(-1, 1, {
        gamepad: GamepadAxis.LeftStickX,
        description:
            "The left stick across, which aims a flip across the ball.",
    }),
    /** The rear boost: the left mouse button, J, or B. The mouse comes
     *  first, so a keyboard prompt names the button a player reaches for. */
    boost: buttonInput({
        ...boostBindings,
        displayName: "Boost",
        description: "Pushes the car along its nose.",
    }),
    /** Jump, double jump and the roll: the right mouse button, K, or A. */
    jump: buttonInput({
        ...jumpBindings,
        displayName: "Jump",
        description:
            "Jumps, and in the air jumps again, or rolls with a direction held.",
    }),
    /** The lift booster under the chassis. */
    lift: buttonInput({
        keys: ["Space"],
        gamepad: [GamepadButton.RightShoulder],
        displayName: "Lift booster",
        description: "Pushes the car along its roof, square to the boost.",
    }),
    /** Powerslide on the ground, air roll in the air. */
    slide: buttonInput({
        keys: ["ShiftLeft"],
        gamepad: [GamepadButton.West],
        displayName: "Powerslide and air roll",
        description:
            "Lets the car slide on the ground, and rolls it with the steering in the air.",
    }),
    /** Air roll alone, Rocket League's Default preset on the left trigger:
     *  in the air the steering rolls the car while it is held, as with the
     *  powerslide. It shares the trigger with the reverse, and the keys'
     *  air roll is the powerslide's Left Shift. No name, so the key list
     *  leaves it out. */
    airRoll: buttonInput({
        gamepad: [GamepadButton.LeftTrigger],
        description: "Rolls the car with the steering in the air.",
    }),
    /** Keyboard aerial safety, which no binding holds: the page holds it
     *  while the player's switch is on, so the room steps the same hold.
     *  It holds back the keys' pitch alone. No name, so the key list
     *  leaves it out. */
    aerialSafety: buttonInput({
        description:
            "Holds W's pitch back after a jump with W held, until W is let go, S is pressed or the car air rolls.",
        //  A mode the player's switch holds, so a hitch keeps it as set.
        retainOnTimeout: true,
    }),
    /** The flip's Assisted mode, which no binding holds: the page holds
     *  it while the player's setting is Assisted, so the room steps the
     *  same kick. No name, so the key list leaves it out. */
    flipAssist: buttonInput({
        description:
            "Turns a flip's kick near the ball toward where the ball will be.",
        retainOnTimeout: true,
    }),
    /** The flip's Manual mode, held as the Assisted one is. Neither held
     *  is Classic, so a car with no setting flips as Rocket League's. */
    flipManual: buttonInput({
        description: "Tilts a flip's kick down along the car's own pitch.",
        retainOnTimeout: true,
    }),
    /** Jump's press, on Jump's keys and button. A tap whose press and
     *  release reach the room in one late input reads Jump up on every
     *  tick, and the room still runs a press up to `lateEdgeSeconds` late,
     *  once. Last, so every earlier button keeps its place in a recording.
     *  Listed in Jump's row of the key list. ponytail: a press kept beside
     *  a held input by hand; an engine button that is held and rescued as a
     *  press would lift it, and a player rebind must move both. */
    jumpPress: buttonInput({
        ...jumpBindings,
        edge: true,
        description: "Jump's press, which a late page still delivers once.",
    }),
    /** Boost's press, as Jump's: it starts the boost's shortest run. */
    boostPress: buttonInput({
        ...boostBindings,
        edge: true,
        description: "Boost's press, which a late page still delivers once.",
    }),
};

/** The driving: the car's inputs, the context every car's wheel names,
 *  above the engine's own, the cars' collision layer, and the camera's
 *  keys, which only the page reads. */
export const driving = definePlugin(() => ({
    name: "driving",
    description:
        "The car's held inputs, the context a car's wheel names, the cars' collision layer and the ball camera's key.",
    inputs: carInputs,
    contexts: {
        car: inputContext({
            priority: 10,
            inputs: [
                "throttle",
                "pitch",
                "stickPitch",
                "steer",
                "stickSteer",
                "boost",
                "jump",
                "lift",
                "slide",
                "airRoll",
                "aerialSafety",
                "flipAssist",
                "flipManual",
                "jumpPress",
                "boostPress",
            ],
        }),
    },
    collisionLayers: ["cars"],
    actions: {
        /** The middle mouse button held: the mouse looks round, and the
         *  release returns to the chosen view. */
        look: pageAction({
            keys: ["MouseMiddle"],
            displayName: "Look",
            description: "Looks round with the mouse while held.",
        }),
        /** C or Y: the ball camera on or off. */
        ballCam: pageAction({
            keys: ["KeyC"],
            gamepad: [GamepadButton.North],
            displayName: "Ball cam",
            description:
                "Turns the camera onto the ball, or back behind the car.",
        }),
    },
}));

/** One tick of a driver's input, as every verb reads it: from the player's
 *  page, or from a bot's `writeInput`. */
export interface CarControls {
    /** -1 to 1: forward is +1. */
    throttle: number;
    /** -1 to 1, nose down is +1: the keys' pitch in the air and the roll's
     *  forward and back. Keys and bots hold it with the throttle. */
    pitch: number;
    /** -1 to 1, nose down is +1: a gamepad's left stick, forward and back,
     *  which adds to `pitch` and which the aerial safety never holds. */
    stickPitch: number;
    /** -1 to 1: right is +1. */
    steer: number;
    /** -1 to 1, right is +1: a gamepad's left stick across, which `steer`
     *  already holds, apart from the keys. */
    stickSteer: number;
    boost: boolean;
    jump: boolean;
    /** Whether Boost was pressed this tick. True with `boost` on a press
     *  the room reads on time, and alone for a tap that reached it late. */
    wasBoostPressed: boolean;
    /** Whether Jump was pressed this tick, as `wasBoostPressed`. */
    wasJumpPressed: boolean;
    lift: boolean;
    slide: boolean;
    /** Air roll alone, a gamepad's left trigger: the steering rolls the
     *  car in the air, as with `slide`. */
    airRoll: boolean;
    /** Whether a jump or a lift from the floor with W held holds W's
     *  pitch back: the player's switch, on keys alone. */
    aerialSafety: boolean;
    /** Which way a flip's kick goes: the player's setting. */
    flipMode: FlipMode;
}

/** No input: what a car with no driver reads. */
export const restingControls: Readonly<CarControls> = Object.freeze({
    throttle: 0,
    pitch: 0,
    stickPitch: 0,
    steer: 0,
    stickSteer: 0,
    boost: false,
    jump: false,
    wasBoostPressed: false,
    wasJumpPressed: false,
    lift: false,
    slide: false,
    airRoll: false,
    aerialSafety: false,
    flipMode: FlipMode.Classic,
});

/** Puts every move in `into` at rest, the drive, the turn, the boost, the
 *  jump and the flip, their presses, the lift, the slide and the air roll,
 *  and keeps the player's two modes, which move nothing: what a car held
 *  for a match's count reads. A move held through GO! acts on GO!'s tick. */
export function holdMoves(into: CarControls): CarControls {
    into.throttle = 0;
    into.pitch = 0;
    into.stickPitch = 0;
    into.steer = 0;
    into.stickSteer = 0;
    into.boost = false;
    into.jump = false;
    into.wasBoostPressed = false;
    into.wasJumpPressed = false;
    into.lift = false;
    into.slide = false;
    into.airRoll = false;
    return into;
}

/** Whether the powerslide's key or the air roll's trigger is held, which
 *  turns the steering from yaw to roll in the air. */
export function isAirRollHeld(controls: CarControls) {
    return controls.slide || controls.airRoll;
}

/** The keys' pitch a take-off from the floor with `controls` holds back:
 *  1 for W, -1 for S, 0 for none, with the aerial safety on and no air
 *  roll steering. */
export function readTakeOffHold(controls: CarControls) {
    if (
        !controls.aerialSafety ||
        (isAirRollHeld(controls) && controls.steer !== 0)
    )
        return 0;
    return Math.sign(controls.pitch);
}

/** Holds the pitch with the throttle, as W and S hold both: a bot drives
 *  as the keys do. Returns `controls`. */
export function pitchWithThrottle(controls: CarControls): CarControls {
    controls.pitch = controls.throttle;
    return controls;
}
