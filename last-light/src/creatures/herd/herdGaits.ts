import { kindRunFrom, type RiggedKind } from "../../weapons/cores";
import { type CreatureFile, creatureFiles, HeavyClip } from "../kinds";

//  The moving clip and rate the herd plays a creature on the common's rig
//  at, where the herd draws it itself rather than from the room's records:
//  each paced from the stride of the file it draws, as
//  `test/creatures/ashenKinds.test.ts` pins every kind's at its speed.

/** Metres a second under which a creature stands. */
export const herdStandUnder = 0.4;

const clamp = (value: number, low: number, high: number) =>
    Math.min(high, Math.max(low, value));

/** The stalk and its rate at `speed`, or the idle where it stands, for a
 *  kind whose records play its stalk at every run: the common, the runner
 *  and the thrower, each on its own `file`'s stride. */
export function readStalkGait(
    file: CreatureFile,
    speed: number,
): readonly ["stalk" | "idle", number] {
    const stride = file.gaitSpeeds?.stalk;
    if (stride === undefined || speed <= herdStandUnder) return ["idle", 1];
    //  Up to 1.5, the flame-biter's stalk run hard at the lantern.
    return ["stalk", clamp(speed / stride, 0.45, 1.5)];
}

/** The heavy's clip and its rate at `speed`, for the heavy or a guardian,
 *  `kind`, on its own file's strides: it runs where the room's zones read
 *  it running, and walks under that. */
export function readHeavyGait(
    kind: RiggedKind,
    speed: number,
): readonly [HeavyClip, number] {
    const speeds = creatureFiles[kind].gaitSpeeds;
    if (speeds && speed > kindRunFrom[kind])
        return [HeavyClip.Gallop, clamp(speed / speeds.gallop, 0.25, 1.5)];
    if (speeds && speed > herdStandUnder)
        return [HeavyClip.Walk, clamp(speed / speeds.stalk, 0.6, 3)];
    return [HeavyClip.Idle, 1];
}
