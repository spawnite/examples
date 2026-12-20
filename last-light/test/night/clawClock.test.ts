// @vitest-environment node
import { expect, it } from "vitest";
import {
    isAimedReleaseOver,
    measureClawSeconds,
    strikeRestSeconds,
} from "../../src/night/claw";
import { blowSeconds } from "../../src/night/table";

//  The clock a page plays a creature's strike clip on, read tick by tick
//  across its release. On the page whose own character it is aimed at,
//  the tell runs on that page's clock, which leads the room's streamed
//  state, so the cast is still streamed past the page's deadline: these
//  read that lead, which a world played alone never has.

const rate = 30;
/** A common's wind-up, which the clock counts the strike from. */
const tellSeconds = blowSeconds.common.windUp;
const releaseTick = 100;
/** Ticks the aimed page's own clock leads the room's newest streamed
 *  step, as a playtest's page did (2 ticks, 2026-11-08). */
const lead = 2;

/** The clip's seconds on the aimed page at its own tick `page`, with the
 *  room's streamed state `lead` ticks behind it: the cast streamed until
 *  the release, then the rest's record. */
function readAimed(page: number) {
    const streamed = page - lead;
    const isCasting = streamed < releaseTick;
    return measureClawSeconds({
        cast: isCasting
            ? {
                  castSeconds: tellSeconds,
                  releaseAtSeconds: releaseTick / rate,
                  isAimedHere: true,
                  secondsLeft: (releaseTick - streamed) / rate,
              }
            : null,
        restEndAtSeconds:
            (isCasting
                ? releaseTick - 60
                : releaseTick + strikeRestSeconds * rate) / rate,
        streamedRestLeft: isCasting
            ? 0
            : (releaseTick + strikeRestSeconds * rate - streamed) / rate,
        aimedReleaseAtSeconds: releaseTick / rate,
        //  Read every tick, the page first plays the strike at the release.
        aimedStrikeSeconds:
            page >= releaseTick ? releaseTick / rate : undefined,
        pageSeconds: page / rate,
        tickRate: rate,
    });
}

it("runs the strike straight on past the tell on the page it is aimed at, never holding the blow", () => {
    //  A blow held until the room's release landed read as a parked bite
    //  for the page's lead and the stream's delay.
    const seconds = Array.from({ length: 12 }, (_, step) =>
        readAimed(releaseTick - 4 + step),
    );
    for (let step = 1; step < seconds.length; step++)
        expect(seconds[step] - seconds[step - 1]).toBeCloseTo(1 / rate, 6);
    expect(readAimed(releaseTick)).toBeCloseTo(tellSeconds, 6);
});

it("counts a bystander's strike at the room's streamed step, as before", () => {
    const streamedSecondsLeft = 0.1;
    expect(
        measureClawSeconds({
            cast: {
                castSeconds: tellSeconds,
                releaseAtSeconds: releaseTick / rate,
                isAimedHere: false,
                secondsLeft: streamedSecondsLeft,
            },
            restEndAtSeconds: -1,
            streamedRestLeft: 0,
            aimedReleaseAtSeconds: undefined,
            aimedStrikeSeconds: undefined,
            pageSeconds: (releaseTick + 5) / rate,
            tickRate: rate,
        }),
    ).toBeCloseTo(tellSeconds - streamedSecondsLeft, 6);
    expect(
        measureClawSeconds({
            cast: null,
            restEndAtSeconds: (releaseTick + 36) / rate,
            streamedRestLeft: 1,
            aimedReleaseAtSeconds: undefined,
            aimedStrikeSeconds: undefined,
            pageSeconds: 0,
            tickRate: rate,
        }),
    ).toBeCloseTo(tellSeconds + strikeRestSeconds - 1, 6);
});

it("plays no strike outside a blow and its rest, nor after a cancel", () => {
    //  The rest ran out on the aimed page's clock.
    expect(readAimed(releaseTick + strikeRestSeconds * rate + 1)).toBe(-1);
    //  A cancel starts no rest: the record is the blow before's.
    expect(
        measureClawSeconds({
            cast: null,
            restEndAtSeconds: (releaseTick - 60) / rate,
            streamedRestLeft: 0,
            aimedReleaseAtSeconds: releaseTick / rate,
            aimedStrikeSeconds: undefined,
            pageSeconds: (releaseTick + 3) / rate,
            tickRate: rate,
        }),
    ).toBe(-1);
});

it("counts a later blow aimed at another player at the room's streamed step, not the remembered one's clock", () => {
    //  A blow at this page at tick 100, then one at another player at
    //  tick 160: the second's rest runs to 196, past the first's.
    const secondRelease = releaseTick + 60;
    const streamedRestLeft = 0.9;
    expect(
        measureClawSeconds({
            cast: null,
            restEndAtSeconds: (secondRelease + strikeRestSeconds * rate) / rate,
            streamedRestLeft,
            aimedReleaseAtSeconds: releaseTick / rate,
            aimedStrikeSeconds: releaseTick / rate,
            pageSeconds: (secondRelease + 4) / rate,
            tickRate: rate,
        }),
    ).toBeCloseTo(tellSeconds + strikeRestSeconds - streamedRestLeft, 6);
});

it("keeps the aimed blow's clock until the room's rest ends too, so a page far ahead never restarts the strike", () => {
    const restEndTick = releaseTick + strikeRestSeconds * rate;
    //  The page leads the stream by 34 ticks: its own strike ran out at
    //  136 while the room's rest still runs.
    const page = restEndTick + 4;
    const options = {
        cast: null,
        restEndAtSeconds: restEndTick / rate,
        streamedRestLeft: (restEndTick - (page - 34)) / rate,
        aimedReleaseAtSeconds: releaseTick / rate,
        aimedStrikeSeconds: releaseTick / rate,
        pageSeconds: page / rate,
        tickRate: rate,
    };
    expect(measureClawSeconds(options)).toBe(-1);
    expect(isAimedReleaseOver(options)).toBe(false);
    //  Once the room's rest ends, the blow is forgotten and stays over.
    const ended = { ...options, streamedRestLeft: 0 };
    expect(isAimedReleaseOver(ended)).toBe(true);
    expect(
        measureClawSeconds({ ...ended, aimedReleaseAtSeconds: undefined }),
    ).toBe(-1);
    //  A later blow's rest forgets it as well.
    expect(
        isAimedReleaseOver({
            ...options,
            restEndAtSeconds: (restEndTick + 60) / rate,
        }),
    ).toBe(true);
});

it("starts the strike at the tell's end on the page it is aimed at when a hitch carries the page past the release", () => {
    //  The page's clock jumped 9 ticks past the release between two reads:
    //  the strike plays from its start rather than skipping its bite.
    const firstRead = (releaseTick + 9) / rate;
    const read = (page: number) =>
        measureClawSeconds({
            cast: null,
            restEndAtSeconds: (releaseTick + strikeRestSeconds * rate) / rate,
            streamedRestLeft: 1,
            aimedReleaseAtSeconds: releaseTick / rate,
            aimedStrikeSeconds: firstRead,
            pageSeconds: page / rate,
            tickRate: rate,
        });
    expect(read(releaseTick + 9)).toBeCloseTo(tellSeconds, 6);
    expect(read(releaseTick + 10)).toBeCloseTo(tellSeconds + 1 / rate, 6);
});
