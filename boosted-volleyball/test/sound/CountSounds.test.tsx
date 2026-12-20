// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatchPhase, MatchTrait } from "../../src/rules/match";
import type { CountBeat } from "../../src/sound/countBeats";
import { CountSounds } from "../../src/sound/CountSounds";

//  The serve's count as the court mounts it, its engine hooks standing in
//  for a room: the beats each serve's count sounds, at the seconds of the
//  page's clock the HUD draws them by.

/** The page the hooks read, and what the view played, each beat at its
 *  seconds since the count began. */
const page = vi.hoisted(() => ({
    world: {},
    seconds: 0,
    record: undefined as Record<string, unknown> | undefined,
    tuning: { countdownSeconds: 1 },
    played: [] as { beat: CountBeat; atSeconds: number }[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => page.world,
}));
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    readSecondsSince: (_world: unknown, atSeconds: number) =>
        page.seconds - atSeconds,
}));
vi.mock("../../src/rules/match", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/rules/match")>()),
    findMatchEntity: () =>
        page.record && {
            get: (trait: unknown) =>
                trait === MatchTrait ? page.record : undefined,
        },
}));
vi.mock("../../src/tuning/tuning", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/tuning/tuning")>()),
    readTuning: () => page.tuning,
}));
vi.mock("../../src/sound/courtSounds", () => ({
    playCountCue: (beat: CountBeat) => {
        page.played.push({ beat, atSeconds: page.seconds });
    },
}));

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    Object.assign(page, {
        seconds: 0,
        record: undefined,
        tuning: { countdownSeconds: 1 },
        played: [],
    });
});

function drawFrame() {
    return act(async () => renderer?.advanceFrames(1, 1 / 50));
}

/** Runs a match's count from second 0 to 2 s past GO! at 50 frames a
 *  second, the room's play arriving `delaySeconds` after the page's GO!,
 *  and gives the beats and when each sounded. */
async function runCount(
    score: { orange: number; blue: number },
    goSeconds: number,
    delaySeconds = 0.1,
) {
    await act(async () => {
        renderer = await create(<CountSounds />);
    });
    for (let frame = 0; frame <= (goSeconds + 2) * 50; frame++) {
        page.seconds = frame / 50;
        page.record =
            page.seconds < goSeconds + delaySeconds
                ? { ...score, phase: MatchPhase.Countdown, phaseAtSeconds: 0 }
                : {
                      ...score,
                      phase: MatchPhase.Playing,
                      phaseAtSeconds: goSeconds,
                  };
        await drawFrame();
    }
    return page.played;
}

describe("CountSounds", () => {
    it("ticks 3, 2 and 1 as the first serve's count begins, then sounds GO! as the serve goes live", async () => {
        expect(await runCount({ orange: 0, blue: 0 }, 3)).toEqual([
            { beat: 3, atSeconds: 0 },
            { beat: 2, atSeconds: 1 },
            { beat: 1, atSeconds: 2 },
            { beat: "go", atSeconds: 3 },
        ]);
    });

    it("plays nothing while the first count waits for the pages, then every beat of the count", async () => {
        await act(async () => {
            renderer = await create(<CountSounds />);
        });
        const countAtSeconds = 10;
        for (let frame = 0; frame <= (countAtSeconds + 3.5) * 50; frame++) {
            page.seconds = frame / 50;
            const isWaitingForPages = page.seconds < countAtSeconds;
            page.record = {
                orange: 0,
                blue: 0,
                phase: MatchPhase.Countdown,
                phaseAtSeconds: isWaitingForPages ? 0 : countAtSeconds,
                isWaitingForPages,
            };
            await drawFrame();
        }
        expect(page.played).toEqual([
            { beat: 3, atSeconds: 10 },
            { beat: 2, atSeconds: 11 },
            { beat: 1, atSeconds: 12 },
            { beat: "go", atSeconds: 13 },
        ]);
    });

    it("ticks 1 as a later serve's count begins, then sounds GO!", async () => {
        expect(await runCount({ orange: 1, blue: 0 }, 1)).toEqual([
            { beat: 1, atSeconds: 0 },
            { beat: "go", atSeconds: 1 },
        ]);
    });

    it("follows a longer tuned count from its own first number", async () => {
        page.tuning = { countdownSeconds: 4 };
        expect(
            (await runCount({ orange: 2, blue: 3 }, 4)).map(({ beat }) => beat),
        ).toEqual([4, 3, 2, 1, "go"]);
    });

    it("plays nothing with no match", async () => {
        await act(async () => {
            renderer = await create(<CountSounds />);
        });
        await act(async () => renderer?.advanceFrames(5, 1 / 50));
        expect(page.played).toEqual([]);
    });
});
