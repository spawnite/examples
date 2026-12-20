// @vitest-environment node
import { expect, it } from "vitest";
import { core, sendCommand } from "@spawnite/engine";
import {
    CommandStatus,
    requireAuthority,
    setTrait,
    TransformTrait,
} from "@spawnite/engine/core";
import { readWritableWorld, setCreatorClaim } from "@spawnite/engine/testing";
import { findPlayerGroup, GroupTrait } from "../../src/group/group";
import { findGroupHome, LanternTrait } from "../../src/lantern/lantern";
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
    BiteKind,
    SiegeLoss,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { openDeepNight } from "../deep/nightScene";
import { forestEdgeHomeGround } from "./homeGround";

//  The night actions' losses, which the result card reads: a loss to the
//  flame, and one with the runners counted at it, so the card names a
//  cause and a fix.

it.each([
    { step: PlaytestNightStep.Lose, lostTo: SiegeLoss.Flame, bites: {} },
    {
        step: PlaytestNightStep.LoseToRunners,
        //  Four bursts of 33 points put a solo's flame of 100 out, each
        //  counting its whole 33.
        lostTo: SiegeLoss.Runner,
        bites: { [BiteKind.Runner]: { count: 4, share: 1.32 } },
    },
])(
    "ends the creator's night lost as the game loses it, in its wave: $step",
    { timeout: 60_000 },
    async ({ step, lostTo, bites }) => {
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
        await send(sendCommand(scene.world, playtest.commands.plantHome, {}));
        scene.step(2);
        await send(
            sendCommand(scene.world, core.commands.holdTimeOfDay, {
                hour: nightPhases[NightPhase.Night],
                running: true,
            }),
        );
        await send(sendCommand(scene.world, playtest.commands.ringNow, {}));
        scene.step(1);
        await send(
            sendCommand(scene.world, playtest.commands.stepNight, {
                step: PlaytestNightStep.NextWave,
            }),
        );
        scene.step(1);
        expect(
            await send(
                sendCommand(scene.world, playtest.commands.stepNight, { step }),
            ),
        ).toMatchObject({ status: CommandStatus.Accepted });
        const [siege] = scene.world.query(SiegeTrait);
        const record = siege?.get(SiegeTrait);
        expect(record).toMatchObject({
            stage: SiegeStage.Lost,
            lostTo,
            flame: 0,
            wave: 1,
        });
        expect(record?.bites).toEqual(bites);
    },
);

it.each([
    { where: "Ada herself, outside the circle", planter: "ada", ben: "none" },
    { where: "a member not in the room", planter: "ben", ben: "none" },
    { where: "another member, outside the circle", planter: "ben", ben: "out" },
])(
    "refuses to ring a home whose planter is away, and keeps the night that stood there: $where",
    { timeout: 60_000 },
    async ({ planter, ben }) => {
        const scene = await openDeepNight({
            second: cycleSeconds - nightSeconds - 30,
            map: "forest-edge",
        });
        const ada = scene.join(
            "ada",
            forestEdgeHomeGround.x,
            forestEdgeHomeGround.z,
        );
        setCreatorClaim(scene.world, ada.player, true);
        scene.step(0.5);
        const send = async <Result>(sent: Promise<Result>) => {
            scene.step(0.1);
            return await sent;
        };
        const ring = () =>
            send(sendCommand(scene.world, playtest.commands.ringNow, {}));
        const nightStep = (step: PlaytestNightStep) =>
            send(
                sendCommand(scene.world, playtest.commands.stepNight, { step }),
            );
        await send(sendCommand(scene.world, playtest.commands.plantHome, {}));
        scene.step(2);
        await send(
            sendCommand(scene.world, core.commands.holdTimeOfDay, {
                hour: nightPhases[NightPhase.Night],
                running: true,
            }),
        );
        expect((await ring()).status).toBe(CommandStatus.Accepted);
        scene.step(1);
        await nightStep(PlaytestNightStep.NextWave);
        scene.step(1);
        await nightStep(PlaytestNightStep.Lose);
        scene.step(1);
        const group = findPlayerGroup(scene.world, "ada");
        const home = group && findGroupHome(scene.world, group);
        const at = home?.get(TransformTrait)?.position;
        if (!home || !at) throw new Error("Ada's planting stood no home.");
        setTrait(
            requireAuthority(readWritableWorld(scene.world)),
            home,
            LanternTrait,
            { planter },
        );
        if (ben === "out") scene.join("ben", at.x + 90, at.z);
        if (planter === "ada") scene.moveTo(ada.character, at.x + 90, at.z);
        const before = scene.world.queryFirst(SiegeTrait);
        expect(before).toBeDefined();
        expect(await ring()).toMatchObject({
            status: CommandStatus.Refused,
            reason: PlaytestRefusal.PlanterAway,
        });
        scene.step(0.5);
        expect([...scene.world.query(SiegeTrait)]).toEqual([before]);
    },
);

it("refuses before it moves the clock: a home whose planter is away rings nothing at a shut window either", async () => {
    const scene = await openDeepNight({
        second: cycleSeconds / 2,
        map: "forest-edge",
    });
    const ada = scene.join(
        "ada",
        forestEdgeHomeGround.x,
        forestEdgeHomeGround.z,
    );
    setCreatorClaim(scene.world, ada.player, true);
    scene.step(0.5);
    const send = async <Result>(sent: Promise<Result>) => {
        scene.step(0.1);
        return await sent;
    };
    await send(sendCommand(scene.world, playtest.commands.plantHome, {}));
    scene.step(1);
    const group = findPlayerGroup(scene.world, "ada");
    const home = group && findGroupHome(scene.world, group);
    const at = home?.get(TransformTrait)?.position;
    if (!group || !at) throw new Error("Ada's planting stood no home.");
    const ring = () =>
        send(sendCommand(scene.world, playtest.commands.ringNow, {}));
    //  With Ada at home the shut window is the answer.
    expect(await ring()).toMatchObject({ reason: PlaytestRefusal.BellShut });
    scene.moveTo(ada.character, at.x + 90, at.z);
    expect(await ring()).toMatchObject({
        reason: PlaytestRefusal.PlanterAway,
    });
    expect(group.get(GroupTrait)?.bellNight).toBe(-1);
    expect(scene.world.queryFirst(SiegeTrait)).toBeUndefined();
}, 60_000);
