import { Quaternion, Vector3 } from "three";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { buildArenaSurface } from "../../src/arena/surface";
import { createCarState, type CarState } from "../../src/car/car";
import type { CarControls } from "../../src/car/inputs";
import {
    createHullStrike,
    noteHullStrike,
    type HullStrike,
} from "../../src/car/hullStrikes";
import { stepSprungCar, type CarCourt } from "../../src/car/sprung";
import { readKeys } from "./simulate";
import { findSideAt } from "../../src/rules/sides";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";

//  The sprung car on the arena's surface with nothing else in the world:
//  its step moves the centre of mass itself.

export const tickSeconds = 1 / 60;

/** A sprung car on the court, with its clock. */
export interface SprungDrive {
    car: CarState;
    /** The car's centre of mass: its record's own. */
    position: Vector3;
    court: CarCourt;
    seconds: number;
    tuning: Tuning;
    /** The car's hard hull strikes, as the page's own record keeps them. */
    hullStrike: HullStrike;
}

/** Rocket League's spawn height of the centre of mass, m. */
export const spawnHeight = 0.17;

/** A sprung car at `at`, its nose along -z turned `yaw`, level at the
 *  spawn height unless `at` says otherwise, on the court `tuning`'s arena
 *  makes. */
export function startSprung(
    tuning: Partial<Tuning> = {},
    {
        at = new Vector3(-8, spawnHeight, 0),
        yaw = 0,
        rotation,
    }: { at?: Vector3; yaw?: number; rotation?: Quaternion } = {},
): SprungDrive {
    const record = { ...tuningDefaults, ...tuning };
    const car = createCarState(yaw, { bars: record, at });
    if (rotation) car.rotation.copy(rotation);
    return {
        car,
        position: car.centre,
        court: {
            surface: buildArenaSurface(readArenaNumbers(record)),
            side: findSideAt(at.x),
        },
        seconds: 0,
        tuning: record,
        hullStrike: createHullStrike(),
    };
}

/** Steps the sprung car `ticks` times, holding `controls`, or what
 *  `controls` gives for each tick. */
export function runSprung(
    drive: SprungDrive,
    ticks: number,
    controls:
        Partial<CarControls> | ((tick: number) => Partial<CarControls>) = {},
    onTick?: (drive: SprungDrive, tick: number) => void,
) {
    for (let tick = 0; tick < ticks; tick++) {
        const held = typeof controls === "function" ? controls(tick) : controls;
        const struck = stepSprungCar(
            drive.car,
            readKeys(held),
            drive.court,
            drive.tuning,
            drive.seconds,
            tickSeconds,
        );
        noteHullStrike(drive.hullStrike, struck, drive.seconds);
        drive.seconds += tickSeconds;
        onTick?.(drive, tick);
    }
}

/** The ticks in `seconds`, rounded. */
export function ticksIn(seconds: number) {
    return Math.round(seconds / tickSeconds);
}
