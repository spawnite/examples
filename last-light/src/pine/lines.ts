import { formatClock } from "../hud/clock";
import { BellRefusal, timedWaves } from "./rules";

/** On the event's offer and on the first shot refused outside the fight. */
export const pineJoinLine = "Step into its dark to join";

//  The words a player reads of the Pine: the bell's refusals, and the
//  Warden's name, fact and bar.

/** The line for `refusal`, with `secondsLeft` until it ends where it ends
 *  on a clock. */
export function readBellRefusalLine(
    refusal: BellRefusal,
    secondsLeft: number,
    { duskSecondsLeft = 0 }: { duskSecondsLeft?: number } = {},
): string {
    const left = formatClock(Math.max(Math.ceil(secondsLeft), 0));
    const dusk =
        duskSecondsLeft > 0
            ? `. Dusk in ${formatClock(Math.ceil(duskSecondsLeft))}`
            : "";
    switch (refusal) {
        case BellRefusal.Resting:
            return dusk
                ? `The Pine's bell rests for ${left}${dusk}`
                : `The Pine's bell rests: it rings again in ${left}`;
        case BellRefusal.RingerWaiting:
            return dusk
                ? `Your wait ends in ${left}${dusk}`
                : `You rang the Pine's bell lately: you may ring it again in ${left}`;
        case BellRefusal.Running:
            return `The Pine's event runs now${dusk}`;
        case BellRefusal.OutsidePlaza:
            return `Ring the Pine's bell from inside its plaza${dusk}`;
        case BellRefusal.Day:
            return secondsLeft > 0
                ? `Dusk in ${left}. Ring the Pine's bell then`
                : "The Pine's bell rings at dusk";
    }
}

/** The boss's name, on its bar and on the Pine's line. */
export const pineBossName = "The Pine's Warden";

/** The Pine's stage from the Warden's call to the event's end. */
const lastRoundFact = "Last round";

/** Whether an event with `wavesDone` timed waves cleared is in its last
 *  round, its gaps included. */
export const isLastRound = (wavesDone: number) => wavesDone >= timedWaves;

/** The running stage in every place that names it, the day's track, the
 *  compass, the map and the call: a timed wave by its number of the timed
 *  ones, then the last round. */
export const readPineWaveFact = (wave: number, wavesDone: number) =>
    isLastRound(wavesDone) ? lastRoundFact : `Wave ${wave} of ${timedWaves}`;

/** What the gap after wave `wave` counts down to, `countdown` from now. */
export function readPineGapFact(
    wave: number,
    wavesDone: number,
    countdown: string,
) {
    if (!isLastRound(wavesDone)) return `Wave ${wave + 1} in ${countdown}`;
    return wave > timedWaves
        ? `Last wave in ${countdown}`
        : `${lastRoundFact} in ${countdown}`;
}

/** What the Warden's bar shows: the meter of the job in hand, stopping
 *  its strike or bringing it to its knee, or none while it kneels or
 *  stands between its strikes. */
export enum BossBarMode {
    Strike = "strike",
    Kneel = "kneel",
    Kneeling = "kneeling",
    Standing = "standing",
}

/** The line under the Warden's bar in each mode. */
export const bossBarLines: Readonly<Record<BossBarMode, string>> = {
    [BossBarMode.Strike]: "Stop its strike: shoot its head",
    [BossBarMode.Kneel]: "Shoot it to make it kneel",
    [BossBarMode.Kneeling]: "Kneels through the last wave",
    [BossBarMode.Standing]: "Watch for its wind-up",
};

/** The Warden's bar in `mode` with `share` of its meter left: the meter
 *  in whole percent, none outside a meter, and the line under it. */
export function readBossBar({
    mode,
    share,
}: {
    mode: BossBarMode;
    share: number;
}) {
    const isMeter = mode === BossBarMode.Strike || mode === BossBarMode.Kneel;
    return {
        mode,
        percent: isMeter
            ? Math.round(Math.min(Math.max(share, 0), 1) * 100)
            : null,
        line: bossBarLines[mode],
    };
}
