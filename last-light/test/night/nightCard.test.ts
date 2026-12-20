// @vitest-environment node
import { describe, expect, it } from "vitest";
import { addOrSetTrait, requireAuthority } from "@spawnite/engine/core";
import { LessonsSeenTrait, readLessonsSeen } from "../../src/hud/lessons";
import { nightCardLeadSeconds, nightCardMark } from "../../src/night/nightCard";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { bellLeadSeconds } from "../../src/night/table";
import { openWardNight } from "./wardNight";

//  The card before the first wave of a player's first night: the room
//  holds the wave for it while a defender has not seen it, and marks it
//  seen on every defender as the wave opens.

const timeout = 30_000;

/** The one siege's stage. */
const readStage = (scene: Awaited<ReturnType<typeof openWardNight>>) =>
    scene.night.world.query(SiegeTrait)[0]?.get(SiegeTrait)?.stage;

describe("the first night's card", () => {
    it(
        "holds the first wave for it, then marks it seen on both defenders",
        { timeout },
        async () => {
            const scene = await openWardNight(2, [[0, 0]], { isInLead: true });
            scene.night.step(bellLeadSeconds + 1);
            expect(readStage(scene)).toBe(SiegeStage.Ready);
            scene.night.step(nightCardLeadSeconds - bellLeadSeconds);
            expect(readStage(scene)).toBe(SiegeStage.Wave);
            for (const player of scene.players)
                expect(readLessonsSeen(player)).toEqual([nightCardMark]);
        },
    );

    it(
        "holds it for a newcomer beside a defender who saw it",
        { timeout },
        async () => {
            const scene = await openWardNight(2, [[0, 0]], {
                isInLead: true,
                beforeStart: (players, world) =>
                    addOrSetTrait(
                        requireAuthority(world),
                        players[1],
                        LessonsSeenTrait,
                        { seen: [nightCardMark] },
                    ),
            });
            scene.night.step(bellLeadSeconds + 1);
            expect(readStage(scene)).toBe(SiegeStage.Ready);
        },
    );

    it(
        "keeps the bell's own lead once every defender saw it, and on a later night",
        { timeout },
        async () => {
            const seen = await openWardNight(1, [[0, 0]], {
                isInLead: true,
                beforeStart: (players, world) =>
                    addOrSetTrait(
                        requireAuthority(world),
                        players[0],
                        LessonsSeenTrait,
                        { seen: [nightCardMark] },
                    ),
            });
            seen.night.step(bellLeadSeconds + 0.5);
            expect(readStage(seen)).toBe(SiegeStage.Wave);
            const later = await openWardNight(1, [[0, 0]], {
                isInLead: true,
                level: 2,
            });
            later.night.step(bellLeadSeconds + 0.5);
            expect(readStage(later)).toBe(SiegeStage.Wave);
            expect(readLessonsSeen(later.players[0])).toEqual([]);
        },
    );
});
