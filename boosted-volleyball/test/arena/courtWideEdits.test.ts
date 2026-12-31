// @vitest-environment node
import { sendCommand } from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import { ArenaRefusal, arenas, readArena } from "../../src/arena/arena";
import {
    CourtSwitch,
    readEntityCourt,
    runInCourt,
    setCourtSwitch,
    sharedCourt,
} from "../../src/arena/courts";
import { carLook, PaintKey } from "../../src/car/carLook";
import { game } from "../../src/game";
import { readPracticeActivity } from "../../src/practice/activity";
import { DrillKind, drills } from "../../src/practice/drills";
import { isMatchActive } from "../../src/rules/matchState";
import { startMatch } from "../../src/rules/rally";
import { Side } from "../../src/rules/sides";
import { room } from "../../src/room";
import { TuningPreset } from "../../src/tuning/defaults";
import { readTuning, tuning, TuningRefusal } from "../../src/tuning/tuning";
import { practiceAtOnce } from "../practice/practiceRoom";
import { send, settle } from "./sameTickScenes";

//  A creator's edits that stand for the whole room, a ball radius, a
//  preset and Rebuild arena, and a car's look, while a player practices on
//  a court of their own. A creator's command reaches the room only from
//  the world's local player, since `writeCommand` sends as a bot and a
//  test room's pages are bots. So the creator, Ada, stands on the shared
//  court, and a read that falls back to the local player's court misses
//  the court of Bo's own: the check must name every court, or the
//  sender's.

/** A lobby whose creator, Ada, the local player, and Cy stand on the
 *  shared court, and whose Bo drills on a court of Bo's own. */
function openCourtBesideCreator(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({
        plugins: [...game.plugins, practiceAtOnce()],
        room,
        kind: "lobby",
    });
    const ada = addPlayer(made.world, { name: "Ada" });
    setCreatorClaim(made.world, ada, true);
    made.step(3);
    const bo = addPlayer(made.world, { name: "Bo" });
    const cy = addPlayer(made.world, { name: "Cy" });
    runAuthoritativeSystemForTest(made, (step) =>
        setCourtSwitch(step, { which: CourtSwitch.Drill, isOn: true }),
    );
    made.step(3);
    const stamp = readPracticeActivity(made.world).activityId;
    const entered = settle(
        made,
        bo,
        send(made, bo, drills.commands.startDrill, {
            drill: DrillKind.Smash,
            expectedActivityId: stamp,
        }),
    );
    expect(entered, JSON.stringify(entered)).toMatchObject({
        status: "accepted",
    });
    expect(readEntityCourt(bo)).not.toBe(sharedCourt);
    expect(readEntityCourt(ada)).toBe(sharedCourt);
    expect(readEntityCourt(cy)).toBe(sharedCourt);
    /** Sends `handle` from `player`, whom the room writes it for, and
     *  steps to its answer. */
    const answer = (
        player: typeof bo,
        handle: Parameters<typeof send>[2],
        payload: Record<string, unknown>,
    ) => settle(made, player, send(made, player, handle, payload));
    /** Steps to the answer of a command sent from Ada's page, as a
     *  creator's tool is. */
    const create = <Result>(sent: Promise<Result>) => {
        made.step(2);
        return sent;
    };
    return { made, bo, cy, answer, create };
}

it("takes a ball radius and a car's look while a court of a player's own runs an idle drill", async ({
    createTestWorld,
}) => {
    const { made, bo, answer, create } =
        openCourtBesideCreator(createTestWorld);
    const radius = await create(
        sendCommand(made.world, tuning.commands.setTuning, {
            key: "ballRadius",
            value: 1,
        }),
    );
    expect(radius, JSON.stringify(radius)).toMatchObject({
        status: "accepted",
    });
    made.step(2);
    expect(readTuning(made.world).ballRadius).toBe(1);
    const painted = answer(bo, carLook.commands.setPaint, {
        paint: PaintKey.Teal,
    });
    expect(painted, JSON.stringify(painted)).toMatchObject({
        status: "accepted",
    });
});

it("refuses a ball radius, a rebuilding preset, Rebuild arena and that court's car looks while a court of a player's own plays a match", async ({
    createTestWorld,
}) => {
    const { made, bo, cy, answer, create } =
        openCourtBesideCreator(createTestWorld);
    //  An arena 80 m long, which a preset back to the defaults would
    //  rebuild.
    const built = [
        await create(
            sendCommand(made.world, tuning.commands.setTuning, {
                key: "arenaLength",
                value: 80,
            }),
        ),
        await create(sendCommand(made.world, arenas.commands.rebuildArena, {})),
    ];
    expect(built, JSON.stringify(built)).toMatchObject([
        { status: "accepted" },
        { status: "accepted" },
    ]);
    made.step(2);
    const version = readArena(made.world)?.version;
    expect(version).toBe(2);
    //  A match on Bo's court, as the serve lesson plays one there, its
    //  empty seats filled.
    const court = readEntityCourt(bo);
    runAuthoritativeSystemForTest(made, (step) =>
        runInCourt(step.world, court, () =>
            startMatch(step, {
                first: Side.Orange,
                roster: [{ player: bo, side: Side.Orange, seat: 0 }],
            }),
        ),
    );
    made.step(1);
    expect(runInCourt(made.world, court, () => isMatchActive(made.world))).toBe(
        true,
    );
    const before = readTuning(made.world).ballRadius;
    const refused = [
        await create(
            sendCommand(made.world, tuning.commands.setTuning, {
                key: "ballRadius",
                value: before === 1 ? 1.2 : 1,
            }),
        ),
        await create(
            sendCommand(made.world, tuning.commands.applyTuningPreset, {
                preset: TuningPreset.Default,
            }),
        ),
        await create(sendCommand(made.world, arenas.commands.rebuildArena, {})),
    ];
    expect(refused, JSON.stringify(refused)).toMatchObject([
        { status: "refused", reason: TuningRefusal.InMatch },
        { status: "refused", reason: TuningRefusal.InMatch },
        { status: "refused", reason: ArenaRefusal.InMatch },
    ]);
    made.step(2);
    expect(readTuning(made.world).ballRadius).toBe(before);
    expect(readArena(made.world)?.version).toBe(version);
    //  A car's look holds still on the court whose match plays alone.
    const looks = [
        answer(bo, carLook.commands.setPaint, { paint: PaintKey.Teal }),
        answer(cy, carLook.commands.setPaint, { paint: PaintKey.Teal }),
    ];
    expect(looks, JSON.stringify(looks)).toMatchObject([
        { status: "refused", reason: "match-in-play" },
        { status: "accepted" },
    ]);
});
