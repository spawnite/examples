import type { Entity } from "@spawnite/engine";

//  A heavy hit's accents, which the hit's view starts and other views draw:
//  the striker's own camera kick and the striker's drawn car holding its
//  pose. A start between two frames
//  waits for the next frame that reads it, which is its first: the time
//  before the hit's word arrived is no part of it. One page draws one court,
//  so each accent is the page's one.

/** One accent's start, on the clock of the frame that first read it. */
interface Accent {
    isPending: boolean;
    startedAt: number;
}

const kick: Accent = { isPending: false, startedAt: -Infinity };
const hold: Accent & { car: Entity | null } = {
    isPending: false,
    startedAt: -Infinity,
    car: null,
};

function start(accent: Accent) {
    accent.isPending = true;
}

/** The seconds since `accent` started, at `now` on the reader's clock. */
function readAge(accent: Accent, now: number) {
    if (accent.isPending) {
        accent.isPending = false;
        accent.startedAt = now;
    }
    return now - accent.startedAt;
}

/** Kicks the player's own camera. */
export function startCameraKick() {
    start(kick);
}

/** The seconds since the camera's kick started. */
export function readCameraKickAge(now: number) {
    return readAge(kick, now);
}

/** Holds `car`'s drawn pose. */
export function startPoseHold(car: Entity) {
    hold.car = car;
    start(hold);
}

/** The seconds since `car`'s pose hold started, or null for a car with
 *  none. */
export function readPoseHoldAge(car: Entity, now: number) {
    if (hold.car !== car) return null;
    return readAge(hold, now);
}
