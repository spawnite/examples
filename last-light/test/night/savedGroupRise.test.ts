// @vitest-environment node
import { expect, it } from "vitest";
import {
    core,
    createQuery,
    readGameplayLight,
    requireAuthority,
    sendCommand,
} from "@spawnite/engine";
import {
    CommandStatus,
    readUnixSeconds,
    setTrait,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { setCreatorClaim } from "@spawnite/engine/testing";
import { readRiseCost } from "../../src/gathering/resources";
import {
    findPlayerGroup,
    GroupTrait,
    setGroupRecord,
} from "../../src/group/group";
import {
    findGroupHome,
    LanternTrait,
    readTankSeconds,
} from "../../src/lantern/lantern";
import { grantSpark } from "../../src/lantern/levels";
import { Spark } from "../../src/lantern/sparks";
import {
    cycleSeconds,
    NightPhase,
    nightPhases,
    nightSeconds,
} from "../../src/night/clock";
import { isBellHeld, SiegeTrait } from "../../src/night/siege";
import { PlaytestNightStep } from "../../src/devtools/playtest";
import { playtest } from "../../src/devtools/playtest.plugin";
import { openDeepNight } from "../deep/nightScene";
import { writeLocalStart } from "./startNight";
import { forestEdgeHomeGround } from "../devtools/homeGround";

//  A group in the shape a published level-6 save loads, its band-1 sparks
//  held, played on through the room's own bell and light. The load itself
//  is test/lantern/save.test.ts's.

const sieges = createQuery(SiegeTrait);

it(
    "plays a level-6 group holding band-1 sparks on: one ring, a replay on the full stake, then the rise on a band-2 spark that keeps them",
    { timeout: 120_000 },
    async () => {
        const scene = await openDeepNight({
            second: cycleSeconds - nightSeconds - 30,
            map: "forest-edge",
        });
        const { player, character } = scene.join(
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
        expect(
            await send(
                sendCommand(scene.world, playtest.commands.raiseHome, {
                    level: 6,
                }),
            ),
        ).toMatchObject({ status: CommandStatus.Accepted });
        const group = findPlayerGroup(scene.world, "ada");
        const home = group && findGroupHome(scene.world, group);
        if (!group || !home) throw new Error("Ada planted no home.");
        const writer = requireAuthority(scene.world);
        //  The saved record: level 6 and two band-1 sparks never spent.
        setGroupRecord(writer, group, {
            sparks: [Spark.BandOne, Spark.BandOne],
        });
        scene.step(0.5);
        expect(readGameplayLight(home)?.rings).toBe(1);
        await send(
            sendCommand(scene.world, core.commands.holdTimeOfDay, {
                hour: nightPhases[NightPhase.Night],
                running: true,
            }),
        );
        /** Rings with the rise's stake in the bag, holds the night it
         *  opens, and answers that night's level. */
        const ringAndHold = async () => {
            for (const [item, count] of Object.entries(readRiseCost(7)))
                if (count) addItem(writer, character, { item, count });
            writeLocalStart(scene.world);
            scene.step(0.1);
            const opened = scene.world.queryFirst(sieges)?.get(SiegeTrait);
            for (;;) {
                const stepped = await send(
                    sendCommand(scene.world, playtest.commands.stepNight, {
                        step: PlaytestNightStep.NextWave,
                    }),
                );
                if (stepped.status !== CommandStatus.Accepted) break;
                scene.step(1);
            }
            //  A held night raises the home only with a defender's strike
            //  in its last wave.
            expect(
                await send(
                    sendCommand(
                        scene.world,
                        playtest.commands.strikeCreature,
                        {},
                    ),
                ),
            ).toMatchObject({ status: CommandStatus.Accepted });
            await send(
                sendCommand(scene.world, playtest.commands.stepNight, {
                    step: PlaytestNightStep.Hold,
                }),
            );
            scene.step(3);
            //  An ended night keeps the bell until its column draws back.
            for (let second = 0; second < 300; second++) {
                const ended = scene.world.queryFirst(sieges)?.get(SiegeTrait);
                if (!ended || !isBellHeld(ended, readUnixSeconds(scene.world)))
                    break;
                scene.step(1);
            }
            return opened?.level;
        };
        //  7 asks a band-2 spark, so the bell calls a replay of 6.
        expect(await ringAndHold()).toBe(6);
        expect(group.get(GroupTrait)).toMatchObject({
            level: 6,
            sparks: [Spark.BandOne, Spark.BandOne],
        });
        grantSpark(writer, group, Spark.BandTwo);
        //  From level 4 a home holds one night between nightfalls, so the
        //  rise would wait for the next: the replay's stamp is cleared
        //  rather than waiting the world's day out.
        const held = group.get(GroupTrait);
        if (!held) throw new Error("The group holds no record.");
        setTrait(writer, group, GroupTrait, {
            ...held,
            members: [...held.members],
            sparks: [...held.sparks],
            riseHeldAtSeconds: -1,
            replayHeldAtSeconds: -1,
        });
        //  A saved tank past level 7's keeps its fuel through the rise.
        const savedEmpty = readUnixSeconds(scene.world) + 160 * 3600;
        setTrait(writer, home, LanternTrait, { emptyAtSeconds: savedEmpty });
        expect(await ringAndHold()).toBe(7);
        expect(savedEmpty).toBeGreaterThan(
            readUnixSeconds(scene.world) + readTankSeconds(7),
        );
        //  The night's reserve comes back on top, a few seconds' fuel.
        const emptyAt = home.get(LanternTrait)?.emptyAtSeconds ?? 0;
        expect(emptyAt).toBeGreaterThanOrEqual(savedEmpty);
        expect(emptyAt - savedEmpty).toBeLessThan(60);
        expect(group.get(GroupTrait)).toMatchObject({
            level: 7,
            sparks: [Spark.BandOne, Spark.BandOne],
        });
        scene.step(0.5);
        expect(readGameplayLight(home)?.rings).toBe(2);
    },
);
