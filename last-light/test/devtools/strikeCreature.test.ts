// @vitest-environment node
import { expect } from "vitest";
import { core, sendCommand } from "@spawnite/engine";
import { CommandStatus, requireAuthority, spawn } from "@spawnite/engine/core";
import {
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import { fillStandInResult } from "../../src/devtools/board";
import { findPlayerGroup, GroupTrait } from "../../src/group/group";
import {
    cycleSeconds,
    NightPhase,
    nightPhases,
    nightSeconds,
} from "../../src/night/clock";
import { playtest } from "../../src/devtools/playtest.plugin";
import {
    PlaytestNightStep,
    PlaytestRefusal,
} from "../../src/devtools/playtest";
import {
    SiegeShadeTrait,
    SiegeTrait,
    spawnSealedRoster,
} from "../../src/night/siege";
import { NightResultTrait } from "../../src/night/result";
import { BoardTallyTrait } from "../../src/board/tally";
import { openDeepNight } from "../deep/nightScene";
import { forestEdgeHomeGround } from "./homeGround";

//  The creator's strike on the nearest siege creature: a hit through the
//  shot's own path, so the night's rule reads a defender's strike in its
//  wave. A held rising night raises the home whoever struck, as the list
//  fixed at the bell wins the night.

/** Holds the creator's first night, rising, with a strike in its last
 *  wave where `isStruck`; answers the group's level after and the night's
 *  result. */
async function holdFirstNight(isStruck: boolean) {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds - 30,
        map: "forest-edge",
    });
    const { player } = scene.join(
        "ada",
        forestEdgeHomeGround.x,
        forestEdgeHomeGround.z,
    );
    setCreatorClaim(scene.world, player, true);
    scene.step(0.5);
    const send = async <Result>(sent: Promise<Result>) => {
        scene.step(0.1);
        return await sent;
    };
    const strike = () =>
        send(sendCommand(scene.world, playtest.commands.strikeCreature, {}));
    //  With no siege's creature within reach, there is nothing to strike.
    expect(await strike()).toMatchObject({
        status: CommandStatus.Refused,
        reason: PlaytestRefusal.NoCreature,
    });
    await send(sendCommand(scene.world, playtest.commands.plantHome, {}));
    //  The first home raises no creature, so a planting is no target.
    scene.step(2);
    expect(scene.world.query(SiegeShadeTrait)).toHaveLength(0);
    expect(await strike()).toMatchObject({
        status: CommandStatus.Refused,
        reason: PlaytestRefusal.NoCreature,
    });
    await send(
        sendCommand(scene.world, core.commands.holdTimeOfDay, {
            hour: nightPhases[NightPhase.Night],
            running: true,
        }),
    );
    expect(
        await send(sendCommand(scene.world, playtest.commands.ringNow, {})),
    ).toMatchObject({ status: CommandStatus.Accepted });
    //  Each wave brought on in turn, to the last.
    for (;;) {
        const stepped = await send(
            sendCommand(scene.world, playtest.commands.stepNight, {
                step: PlaytestNightStep.NextWave,
            }),
        );
        if (stepped.status !== CommandStatus.Accepted) {
            expect(stepped).toMatchObject({
                reason: PlaytestRefusal.LastWave,
            });
            break;
        }
        scene.step(1);
    }
    if (isStruck)
        expect(await strike()).toMatchObject({
            status: CommandStatus.Accepted,
        });
    //  The tally as the fight left it, before the hold.
    const struck = structuredClone(
        scene.world.queryFirst(BoardTallyTrait)?.get(BoardTallyTrait),
    );
    await send(
        sendCommand(scene.world, playtest.commands.stepNight, {
            step: PlaytestNightStep.Hold,
        }),
    );
    scene.step(3);
    return {
        level: findPlayerGroup(scene.world, "ada")?.get(GroupTrait)?.level,
        result: scene.world.queryFirst(NightResultTrait)?.get(NightResultTrait),
        struck,
    };
}

it(
    "strikes the nearest siege creature, so a rising night held after a strike in its last wave raises the home",
    { timeout: 60_000 },
    async () => {
        const { level, result, struck } = await holdFirstNight(true);
        expect(level).toBe(2);
        //  A night someone fought keeps its own tally: the strike's
        //  damage, and no stand-in's.
        const row = result?.rows[0];
        const account = row?.account ?? "";
        expect(row?.damage).toBeGreaterThan(0);
        expect(row?.damage).toBe(
            Math.round(struck?.players[account]?.damage.value ?? -1),
        );
        expect(row?.creatures).toBe(struck?.kills[account] ?? 0);
    },
);

it(
    "raises the home on a held rising night where no defender struck in the last wave",
    { timeout: 60_000 },
    async () => {
        const { level, result } = await holdFirstNight(false);
        expect(level).toBe(2);
        //  Nobody fought it: the play tool's plate shows stand-in numbers.
        expect(result?.rows[0]).toMatchObject({
            creatures: 31,
            damage: 1600,
        });
        expect(result?.lowestFlame).toBe(0.41);
    },
);

it("keeps the names the night's start met where the play tool writes stand-in numbers", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: [] });
    const authority = requireAuthority(made.world);
    const siege = spawn(authority, {
        traits: [
            SiegeTrait({
                sealedRoster: spawnSealedRoster(authority, ["ada", "ben"]),
            }),
            //  Ben left before a hit: only the start named him.
            BoardTallyTrait({ names: { ada: "Ada", ben: "Ben" } }),
        ],
    });
    runAuthoritativeSystemForTest(made, (step) =>
        fillStandInResult(step, siege),
    );
    expect(siege.get(BoardTallyTrait)?.names).toEqual({
        ada: "Ada",
        ben: "Ben",
    });
});
