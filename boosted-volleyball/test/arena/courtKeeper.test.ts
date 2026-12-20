// @vitest-environment node
import {
    addAudienceMember,
    definePlugin,
    defineSystem,
    Phase,
    readAudienceMembers,
    readVisibility,
    removeAudienceMember,
    setVisibility,
    spawnAudience,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { afterEach, expect, it, vi } from "vitest";
import { runCourtSystem } from "../../src/arena/courts";
import { game } from "../../src/game";
import { startPracticeRoom } from "../practice/practiceRoom";

//  What the courts cost a room whose players all stay on the shared court:
//  the keeper stands its audiences once and then writes nothing, and a
//  court's system runs once a tick.

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        addAudienceMember: vi.fn(core.addAudienceMember),
        readAudienceMembers: vi.fn(core.readAudienceMembers),
        readVisibility: vi.fn(core.readVisibility),
        removeAudienceMember: vi.fn(core.removeAudienceMember),
        setVisibility: vi.fn(core.setVisibility),
        spawnAudience: vi.fn(core.spawnAudience),
    };
});

//  The keeper's pass reads each membership and visibility, so a read too
//  says the pass ran.
const keeperCalls = {
    addAudienceMember,
    readAudienceMembers,
    readVisibility,
    removeAudienceMember,
    setVisibility,
    spawnAudience,
};

/** How often each of the keeper's calls ran since the last clear: a
 *  count, since a call's arguments hold the whole world. */
function countKeeperCalls() {
    return Object.fromEntries(
        Object.entries(keeperCalls).map(([name, call]) => [
            name,
            vi.mocked(call).mock.calls.length,
        ]),
    );
}

/** Counts the room's ticks and a court system's runs in them. */
function countCourtRuns(counts: { ticks: number; runs: number }) {
    return definePlugin(() => ({
        name: "test-court-runs",
        systems: [
            defineSystem({
                name: "count",
                phase: Phase.Rules,
                run: (step: AuthoritativeStep) => {
                    counts.ticks++;
                    runCourtSystem(step, () => counts.runs++);
                },
            }),
        ],
    }));
}

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
});

it("stands five audiences once, makes no keeper pass between joins, and runs a court system once a tick, with only the shared court in use", async () => {
    const counts = { ticks: 0, runs: 0 };
    const room = await startPracticeRoom({
        game,
        scene: () => null,
        seed: 1,
        testPlugins: [countCourtRuns(counts)()],
    });
    close = () => room.close();
    await room.play(0.2);
    expect(countKeeperCalls().spawnAudience).toBe(5);
    for (const [index, name] of ["Ada", "Bo"].entries())
        await room.joinPage({ name, seed: index + 1 });
    await room.play(1);
    for (const call of Object.values(keeperCalls)) vi.mocked(call).mockClear();
    counts.ticks = 0;
    counts.runs = 0;

    await room.play(3);
    expect(countKeeperCalls()).toEqual({
        addAudienceMember: 0,
        readAudienceMembers: 0,
        readVisibility: 0,
        removeAudienceMember: 0,
        setVisibility: 0,
        spawnAudience: 0,
    });
    expect(counts.ticks).toBeGreaterThan(150);
    expect(counts.runs).toBe(counts.ticks);
}, 120_000);
