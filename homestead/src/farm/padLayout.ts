import { GamepadButton } from "@spawnite/engine/core";

//  The farm's whole pad layout in one table, so moving an action to
//  another button is one line. The face buttons follow Cult of the
//  Lamb's and Stardew Valley's console layouts: A presses, X swings, B
//  dodges, and Y, the top face button, opens the bag, as Animal
//  Crossing's, Minecraft's and My Time at Portia's do. The book sits on
//  LT, as Animal Crossing's phone sits on ZL, because a trigger passes
//  through an open window to close it where the d-pad and the bumpers
//  move its focus and its tabs. The d-pad's down calls the horse, as
//  Tears of the Kingdom's whistle does, and its left, up and right step
//  into the card row at hand, which A then presses, as Zelda's and
//  Portia's d-pads open a list. The skill wheel opens on a held LB, as
//  Tears of the Kingdom's ability wheel does, and the map on View. Start
//  is the engine's menu, never the game's.
/** Each farm action's pad button. */
export const farmPadButtons = {
    interact: GamepadButton.South,
    attack: GamepadButton.West,
    dash: GamepadButton.East,
    slash: GamepadButton.RightShoulder,
    spin: GamepadButton.RightTrigger,
    skillWheel: GamepadButton.LeftShoulder,
    toggleBag: GamepadButton.North,
    toggleBook: GamepadButton.LeftTrigger,
    toggleMap: GamepadButton.Select,
    ride: GamepadButton.DpadDown,
    cardRow: [
        GamepadButton.DpadLeft,
        GamepadButton.DpadUp,
        GamepadButton.DpadRight,
    ],
} as const satisfies Record<string, GamepadButton | readonly GamepadButton[]>;
