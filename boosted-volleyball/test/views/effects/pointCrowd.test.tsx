// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import {
    emitEvent,
    readGameSeconds,
    readPlayerId,
    setTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { Texture } from "three";
import { afterEach, describe, expect, vi } from "vitest";
import { game } from "../../../src/game";
import {
    MatchMode,
    MatchRoomTrait,
    newMatchRoom,
    PrivateMatchTrait,
    writePrivateMatch,
} from "../../../src/lobby/matchRoomRecord";
import { room } from "../../../src/room";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    PointScoredEvent,
} from "../../../src/rules/match";
import { Side } from "../../../src/rules/sides";
import { playPointCrowd, playPointCue } from "../../../src/sound/courtSounds";
import { PointEffects } from "../../../src/views/effects/PointEffects";
import { setTuningForTest } from "../../practice/lessonWorld";

//  The stands on a match's point: the page's handler of the room's event
//  plays their roar beside the point's cue, on the point that wins the
//  match as on any other.

//  Node paints no canvas, so the cards' sprites are blank.
vi.mock("../../../src/views/effects/effectSprites", async (importOriginal) => {
    const sprites =
        await importOriginal<
            typeof import("../../../src/views/effects/effectSprites")
        >();
    const blank = new Texture();
    return Object.fromEntries(
        Object.keys(sprites).map((name) => [name, () => blank]),
    );
});
vi.mock("../../../src/views/carEffects/carFireSprite", () => {
    const blank = new Texture();
    return { readFireLick: () => blank, readGreyFireLick: () => blank };
});
//  Node plays no sound: the point's cue and the stands, spied on.
vi.mock("../../../src/sound/courtSounds", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/sound/courtSounds")
    >()),
    preloadPointCues: () => undefined,
    playPointCue: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true })),
    playPointCrowd: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true })),
}));

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    vi.mocked(playPointCue).mockClear();
    vi.mocked(playPointCrowd).mockClear();
    vi.unstubAllGlobals();
});

describe("the stands on a match's point", () => {
    it.for([
        { name: "an ordinary point", winner: null, left: false },
        { name: "the winning point", winner: Side.Orange, left: false },
        { name: "a point after leaving", winner: null, left: true },
    ])("$name", async ({ winner, left }, { createTestWorld }) => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        const made = createTestWorld({ plugins: game.plugins, room });
        const me = addPlayer(made.world, { name: "Ada" });
        made.step(3);
        const betweenPointsSeconds = 2;
        setTuningForTest(made, { betweenPointsSeconds });
        made.world.spawn(
            MatchRoomTrait({ ...newMatchRoom(), mode: MatchMode.Private }),
        );
        const contest = made.world.spawn(PrivateMatchTrait);
        const leftPlayerIds = [readPlayerId(me)];
        renderer = await create(
            <WorldProvider world={made.world}>
                <PointEffects />
            </WorldProvider>,
        );
        //  A point as the rally calls it: the record and its event on one
        //  step.
        runAuthoritativeSystemForTest(made, (step) => {
            const match = findMatchEntity(step.world);
            if (!match) throw new Error("No match.");
            setTrait(step, match, MatchTrait, {
                phase: MatchPhase.Point,
                phaseAtSeconds: readGameSeconds(step),
                orange: 5,
                winner,
                pointSide: Side.Orange,
            });
            emitEvent(
                step,
                PointScoredEvent,
                { side: Side.Orange, x: 6, y: 1.15, z: 0 },
                { entity: match },
            );
            // Leave can land in the same frame, before the event drains.
            if (left)
                writePrivateMatch(step, {
                    record: contest,
                    change: { leftPlayerIds },
                });
        });
        if (left) {
            expect(playPointCue).not.toHaveBeenCalled();
            expect(playPointCrowd).not.toHaveBeenCalled();
            return;
        }
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(vi.mocked(playPointCue).mock.calls[0]?.[1]).toMatchObject({
            pauseSeconds: betweenPointsSeconds,
        });
        expect(playPointCrowd).toHaveBeenCalledTimes(1);
        if (!winner) {
            contest.set(PrivateMatchTrait, (record) => ({
                ...record,
                leftPlayerIds,
            }));
            await act(async () => renderer?.advanceFrames(1, 1 / 60));
            expect(
                vi.mocked(playPointCue).mock.results[0]?.value.stop,
            ).toHaveBeenCalledOnce();
            expect(
                vi.mocked(playPointCrowd).mock.results[0]?.value.stop,
            ).toHaveBeenCalledOnce();
        }
    });
});
