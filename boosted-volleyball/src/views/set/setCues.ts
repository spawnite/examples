import type { Entity } from "@spawnite/engine/core";
import type { Vector3 } from "three";
import { create } from "zustand";
import { SetTier } from "../../ball/set";
import type { LaunchLog } from "../ball/hitAnchor";
import {
    createFlashClock,
    startFlash,
    tickFlash,
    type FlashClock,
} from "../ball/hitFlashes";

//  A set's animation on the page: a press pulse in the reach's bands on the
//  setter's page, and a short column of light from the set up to the
//  rising ball on every page, coloured by the set's tier. The ball's own
//  rim stays the struck ball's, so a set's catch draws none. Nothing here
//  is stored or replicated: the numbers are the page's own.

/** A set's tier colours, in the bands and the column: green for a clean
 *  set and violet for a loose one, both far from the sides' orange and
 *  blue, the sand and the white lines. */
export const setTierColors: Readonly<Record<SetTier, string>> = {
    [SetTier.Clean]: "#7cf29a",
    [SetTier.Loose]: "#c87cff",
};

/** Whether the reach's bands stand under the car while a set is in
 *  reach, not only on a press: a devtools switch, off for players, who
 *  read the standing bands as debug circles. */
export const useStandingSetBands = create<{
    isShown: boolean;
    show: (isShown: boolean) => void;
}>()((set) => ({
    isShown: false,
    show: (isShown) => set({ isShown }),
}));

/** The press pulse in the bands: its seconds, and how far the pressed
 *  band draws in toward the ball's shadow at its start, metres. */
export const setPress = { seconds: 0.08, pullIn: 0.15 };

/** The column of light on the lift: its seconds, its width in metres
 *  and its brightness. */
export const setLift = { seconds: 0.3, width: 0.22, brightness: 1.4 };

/** The set's tier of the hit `setTier` names, or null where it is no
 *  set. */
export function readSetTier(setTier: string) {
    if (setTier === SetTier.Clean) return SetTier.Clean;
    if (setTier === SetTier.Loose) return SetTier.Loose;
    return null;
}

/** The tier a set's column shows for the hit `setTier` names, or null
 *  where it is no set or plays only the dim cue of a contested guess,
 *  which waits for the room's word. */
export function readCueTier(setTier: string, isDim: boolean) {
    return isDim ? null : readSetTier(setTier);
}

/** The column `seconds` into it, or null past its life: its foot as a
 *  share of the way from the set up to the ball, rising slowly and then
 *  fast, so the column fades from the bottom, and its opacity, falling
 *  as it goes. */
export function readLiftShape(seconds: number) {
    if (seconds < 0 || seconds >= setLift.seconds) return null;
    const share = seconds / setLift.seconds;
    return { foot: share * share, opacity: 1 - share };
}

/** The column of the contact `touch` `age` seconds into its flash, or
 *  null: it draws only for a set's full contact while the ball still
 *  flies the launch the set made, as `isOwned` reads it, so a refusal, a
 *  later hit or a reset ends it with the burst. */
export function readColumnShape(
    touch: { setTier: SetTier | null; isDim: boolean },
    age: number,
    isOwned: boolean,
) {
    if (!isOwned || touch.isDim || !touch.setTier) return null;
    return readLiftShape(age);
}

/** Writes into `foot` the ball's foot at its launch of count `launch`,
 *  as `log` holds it now: the room's word of a launch the page guessed
 *  moves it, and the column keeps its clock. Answers false, leaving
 *  `foot` as it was, where the log no longer holds that launch. */
export function placeColumnFoot(
    foot: Vector3,
    log: LaunchLog,
    launch: number,
    radius: number,
) {
    const made = log.records.find((held) => held.launches === launch);
    if (!made) return false;
    foot.copy(made.position);
    foot.y -= radius;
    return true;
}

/** A contact as a set's colour reads it. */
interface SetContact {
    ball: Entity | null;
    car: Entity | null;
    launch: number;
    isDim: boolean;
    setTier: SetTier | null;
}

/** Takes the room's word of a hit on `ball` that plays no new contact,
 *  as its confirmation of the page's own guess: where it names the
 *  contact `touch` draws, its tier becomes the room's, and the column
 *  keeps its age. Answers whether it was that contact. */
export function reconcileSetTier(
    touch: SetContact,
    ball: Entity,
    hit: { car: Entity | null; launch: number; setTier: string },
) {
    if (touch.ball !== ball || touch.car !== hit.car) return false;
    if (touch.launch !== hit.launch) return false;
    touch.setTier = readCueTier(hit.setTier, touch.isDim);
    return true;
}

/** A set's press by the player's own car: the setter, its tier, and its
 *  clock, started when the page takes it. */
export interface SetPressCue {
    car: Entity | null;
    tier: SetTier;
    clock: FlashClock;
}

/** The newest press a page's ball views took, owned with them, so views
 *  mounted again start with none. */
export interface SetPresses {
    cue: SetPressCue | null;
}

/** A page's presses, none yet. */
export function createSetPresses(): SetPresses {
    return { cue: null };
}

/** Notes a press by `car` at `tier` as the newest. The hit's flash notes
 *  it as it rumbles the pad, once for each of the player's own hits, from
 *  the guess, dim or full, or the room's word, whichever comes first, and
 *  again for a hit after the room refused one. Its clock reads 0 on the
 *  next frame, whenever between two frames the press arrives. */
export function noteSetPress(
    presses: SetPresses,
    { car, tier }: { car: Entity | null; tier: SetTier },
) {
    const clock = createFlashClock();
    startFlash(clock);
    presses.cue = { car, tier, clock };
}

/** Moves the newest press's clock on by a frame of `deltaSeconds`, and
 *  answers its age, or null with none. One view ticks it each frame,
 *  whatever the player drives, so a press is over in its seconds. */
export function tickSetPress(presses: SetPresses, deltaSeconds: number) {
    return presses.cue ? tickFlash(presses.cue.clock, deltaSeconds) : null;
}

/** The press pulse `seconds` into it: 1 at the press, falling to 0 at its
 *  end and after. */
export function readPressPulse(seconds: number) {
    if (seconds < 0 || seconds >= setPress.seconds) return 0;
    const left = 1 - seconds / setPress.seconds;
    return left * left;
}

/** The pulse `cue` draws `age` seconds into it, as `tickSetPress` reads
 *  it, around `localCar`, the car the player drives now, or null: only
 *  the setter's own car pulses. */
export function readPressPulseFor(
    cue: SetPressCue | null,
    localCar: Entity | null,
    age: number | null,
) {
    if (!cue || age === null || !localCar || cue.car !== localCar) return null;
    const pulse = readPressPulse(age);
    return pulse > 0 ? { tier: cue.tier, pulse } : null;
}
