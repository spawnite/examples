import {
    InputType,
    readPreferredInput,
    useSettings,
    vibrateGamepad,
} from "@spawnite/engine";
import {
    bookRumble,
    readRumble,
    type PlayingRumble,
    type RumbleEvent,
} from "./hitLook";

//  The page's one gamepad rumble: a new effect replaces the one playing,
//  so a weaker rumble waits out a stronger one.
//  ponytail: the engine's vibration plays whatever comes last and says
//  nothing of what it played; a priority on `vibrateGamepad` would
//  replace this, and with it this copy of its two conditions.

let playing: Readonly<PlayingRumble> | null = null;

/** Rumbles the pad for `event`, unless a stronger rumble still plays. */
export function playRumble(event: RumbleEvent) {
    const isTaken =
        useSettings.getState().vibration &&
        readPreferredInput() === InputType.Gamepad;
    const booked = bookRumble(
        playing,
        event,
        performance.now() / 1000,
        isTaken,
    );
    playing = booked.playing;
    if (booked.isStarted) vibrateGamepad(readRumble(event));
}
