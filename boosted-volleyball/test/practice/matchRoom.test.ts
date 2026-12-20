// @vitest-environment node
import {
    CommandStatus,
    sendCommand,
    type RoomKindSettings,
} from "@spawnite/engine/core";
import {
    addPlayer,
    createDevtoolsActionContext,
    it,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import { ArenaRefusal, arenas } from "../../src/arena/arena";
import { readDrillPanelActions } from "../../src/devtools/playtestActions";
import { game } from "../../src/game";
import { DrillKind, DrillRefusal, drills } from "../../src/practice/drills";
import { LitBallStrength } from "../../src/practice/litBall";
import { room } from "../../src/room";
import { readActivityStamp } from "../../src/practice/activity";
import { TuningPreset } from "../../src/tuning/defaults";
import { tuning, TuningRefusal } from "../../src/tuning/tuning";

//  A match room takes no creator's tool and runs no drill: every tuning
//  write, the rebuild and every drill command is refused in-match.

//  ponytail: no test helper opens a world as one of the game's room kinds,
//  so the engine's kind check answers "match" here. A kind option on
//  createTestWorld or startTestRoom would lift it.
vi.mock("@spawnite/engine/core", async (original) => {
    const core = await original<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        isRoomKind: (_world: unknown, kind: RoomKindSettings) =>
            kind === room.kinds?.match,
    };
});

//  The game's whole plugin list loads with the first world.
vi.setConfig({ testTimeout: 30_000 });

for (const name of ["Dig drill", "Wall read drill"])
    it(`reports a match refusal for ${name} like the other practice actions`, async ({
        createTestWorld,
    }) => {
        const { world, step } = createTestWorld({
            plugins: game.plugins,
            room,
        });
        addPlayer(world, { name: "Ada" });
        step(3);
        const action = readDrillPanelActions(world).find(
            (item) => item.name === name,
        );
        if (!action) throw new Error(`Missing practice action ${name}.`);
        const sent = action.run(
            createDevtoolsActionContext(world, {
                send: (command, payload, ...options) =>
                    sendCommand(world, command, payload, ...options),
            }),
        );
        const refused = expect(sent).rejects.toThrow(
            `${name} started was refused: in-match.`,
        );
        step(2);
        await refused;
    });

it("refuses every tuning write, the rebuild and every drill command in-match, a lit ball included", async ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins: game.plugins, room });
    const player = addPlayer(world, { name: "Ada" });
    setCreatorClaim(world, player, true);
    step(3);
    const sent = [
        sendCommand(world, tuning.commands.setTuning, {
            key: "rollPower",
            value: 12,
        }),
        sendCommand(world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.FastBall,
        }),
        sendCommand(world, arenas.commands.rebuildArena, {}),
        sendCommand(world, drills.commands.startDrill, {
            ...readActivityStamp(world),
            drill: DrillKind.Smash,
        }),
        sendCommand(
            world,
            drills.commands.resetDrill,
            readActivityStamp(world),
        ),
        sendCommand(
            world,
            drills.commands.setDrillSpawn,
            readActivityStamp(world),
        ),
        sendCommand(world, drills.commands.nextDrill, readActivityStamp(world)),
        sendCommand(
            world,
            drills.commands.previousDrill,
            readActivityStamp(world),
        ),
        sendCommand(world, drills.commands.freePlay, readActivityStamp(world)),
        sendCommand(world, drills.commands.launchLitBall, {
            ...readActivityStamp(world),
            strength: LitBallStrength.Heavy,
        }),
    ];
    step(2);
    const results = await Promise.all(sent);
    expect(results.map((result) => result.status)).toEqual(
        results.map(() => CommandStatus.Refused),
    );
    expect(
        results.map((result) => ("reason" in result ? result.reason : null)),
    ).toEqual([
        TuningRefusal.InMatch,
        TuningRefusal.InMatch,
        ArenaRefusal.InMatch,
        DrillRefusal.InMatch,
        DrillRefusal.InMatch,
        DrillRefusal.InMatch,
        DrillRefusal.InMatch,
        DrillRefusal.InMatch,
        DrillRefusal.InMatch,
        DrillRefusal.InMatch,
    ]);
});
