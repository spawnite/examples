import {
    readGameSeconds,
    readUnixSeconds,
    type TickSource,
} from "@spawnite/engine/core";
import {
    duskSeconds,
    nightSeconds,
    NightPhase,
    readFirstDuskClock,
    readNightClock,
    type NightClock,
} from "./clock";
import type { SiegeRecord } from "./siege";
import { SiegeStage } from "./siegeStage";

/** The night number a first bell's own dusk carries: it falls on no
 *  night of the world's, so neither a restart's put-back nor the world's
 *  night reads it as one of its own. */
export const ownNight = -1;

/** Whether `record` is a first bell's own dusk, on a clock of its own. */
export const isFirstDusk = (record: Pick<SiegeRecord, "duskAtSeconds">) =>
    record.duskAtSeconds >= 0;

/** Seconds into its own night a bell's dusk holds at while its night
 *  runs: the night's middle, as the Pine's dark holds, so a night with no
 *  timer never pales toward a dawn a player could read as one. */
export const ownNightHeldSeconds = nightSeconds / 2;

/** Seconds into `record`'s own night at Unix second `nowSeconds`: from its
 *  bell, held at `ownNightHeldSeconds` while the night runs, and from
 *  there on toward its dawn once it ended. */
export function readOwnDuskSeconds(
    record: Pick<SiegeRecord, "duskAtSeconds" | "endedAtSeconds">,
    nowSeconds: number,
) {
    if (record.endedAtSeconds < 0)
        return Math.min(nowSeconds - record.duskAtSeconds, ownNightHeldSeconds);
    return (
        Math.min(
            record.endedAtSeconds - record.duskAtSeconds,
            ownNightHeldSeconds,
        ) +
        nowSeconds -
        record.endedAtSeconds
    );
}

/** The Unix second `record`'s bell struck at, which its arrival's beats
 *  count from: its own dusk's where a first bell brought one. */
export const readBellAtSeconds = (
    record: Pick<SiegeRecord, "duskAtSeconds" | "rungAtSeconds">,
) => (isFirstDusk(record) ? record.duskAtSeconds : record.rungAtSeconds);

/** The clock `record`'s night runs on at the clock of `source`: its own
 *  dusk's where a first bell brought one, else the world's `clock`. */
export function readSiegeClock(
    source: TickSource,
    record: Pick<SiegeRecord, "duskAtSeconds" | "endedAtSeconds">,
    clock: NightClock,
): NightClock {
    return isFirstDusk(record)
        ? readFirstDuskClock(
              readOwnDuskSeconds(record, readUnixSeconds(source)),
          )
        : clock;
}

/** Whether the day has come back on `clock`: its dawn or its day. */
export const isDayBack = ({ phase }: NightClock) =>
    phase === NightPhase.Dawn || phase === NightPhase.Day;

/** The game seconds `record`'s next wave opens at, at the clock of
 *  `source`: its stage's end, and for a first wave rung in the dusk the
 *  nightfall where that is later, as `advanceSieges` opens it (N2-16). So
 *  a page's count and the wave's call meet the wave. On the room or a
 *  page. */
export function readWaveOpensAt(
    source: TickSource,
    record: Pick<
        SiegeRecord,
        "stage" | "stageEndAtSeconds" | "duskAtSeconds" | "endedAtSeconds"
    >,
) {
    if (record.stage !== SiegeStage.Ready) return record.stageEndAtSeconds;
    const clock = readNightClock("tick" in source ? source.world : source);
    if (!clock) return record.stageEndAtSeconds;
    const siegeClock = readSiegeClock(source, record, clock);
    if (siegeClock.phase !== NightPhase.Dusk) return record.stageEndAtSeconds;
    return Math.max(
        record.stageEndAtSeconds,
        readGameSeconds(source) + duskSeconds - siegeClock.phaseSeconds,
    );
}
