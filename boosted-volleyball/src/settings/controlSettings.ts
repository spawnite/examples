import { create } from "zustand";
import { FlipMode } from "../car/flipAssist";

//  The car's control settings, the player's own. Only the page reads them,
//  and it holds the car's inputs from them, so the room steps the same.

export enum PracticeHintMode {
    Contextual = "contextual",
    Always = "always",
    Off = "off",
}

/** The car's control settings. */
export interface ControlNumbers {
    /** Whether a jump from the floor with W held holds W's pitch back
     *  until W is let go, S is pressed or the car air rolls: Rocket
     *  League's Keyboard Aerial Safety, on by default. */
    isAerialSafety: boolean;
    /** Which way a flip's kick goes: Assisted by default, turned toward
     *  where the ball will be near it, at the kick's own size. */
    flipMode: FlipMode;
    practiceHintMode: PracticeHintMode;
    isPracticeLandingGuide: boolean;
}

/** The settings a new page starts with. */
export const defaultControlNumbers: Readonly<ControlNumbers> = Object.freeze({
    isAerialSafety: true,
    flipMode: FlipMode.Assisted,
    practiceHintMode: PracticeHintMode.Contextual,
    isPracticeLandingGuide: false,
});

/** The control settings and their setter. */
export interface ControlSettingsStore extends ControlNumbers {
    set: (changes: Partial<ControlNumbers>) => void;
}

/** The player's control settings, kept with the camera's in the
 *  player's own record, as `./playerSettings.ts` says. */
export const useControlSettings = create<ControlSettingsStore>()((set) => ({
    ...defaultControlNumbers,
    set: (changes) => set(changes),
}));
