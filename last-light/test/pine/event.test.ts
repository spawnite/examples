// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    dealDamage,
    HealthTrait,
    InteractTrait,
    addTrait,
    readGameSeconds,
    readUnixSeconds,
    requireAuthority,
    editTrait,
    setTrait,
    teleport,
    TransformTrait,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    pressInteract,
    readHeldEvents,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { addItem } from "@spawnite/engine/inventory";
import {
    cycleSeconds,
    dawnSeconds,
    daySeconds,
    duskSeconds,
    readLightNightShare,
} from "../../src/night/clock";
import { EmberCarryTrait, EmberDropTrait } from "../../src/night/embers";
import {
    noteActive,
    SiegeRosterTrait,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { readClaimLights } from "../../src/pvp/light";
import { readNightKnobs, setNightKnobs } from "../../src/night/knobs";
import { readFirstDusks } from "../../src/night/firstDusk";
import { WeaponId } from "../../src/weapons/arms";
import { sustainedFire } from "../../src/weapons/sustainedFire";
import {
    BellWaitTrait,
    findBellWait,
    isNightAdmitted,
    readHeldPlaces,
} from "../../src/night/admission";
import {
    isPineHoldingBells,
    letBenchRingInPine,
    markBenchStamp,
} from "../../src/night/pineHold";
import { NightCutTrait } from "../../src/night/cutTrait";
import { readLanternLights, ringBell } from "../../src/night/lanterns";
import { readBellNight } from "../../src/night/night.plugin";
import { helpNeighbourNight, ringHomeBell } from "../../src/devtools/night";
import { writeStart } from "../night/startNight";
import { stepPine } from "../../src/devtools/pine";
import { PlaytestPineStep, PlaytestRefusal } from "../../src/devtools/playtest";
import {
    BellRefusal,
    gatherSeconds,
    PineEnd,
    pineDarkRadius,
    pineDeadlineSeconds,
    pineWaves,
    pineWard,
    readBellRest,
    readPineFlame,
    ringerWaitSeconds,
} from "../../src/pine/rules";
import {
    PineBellAnsweredEvent,
    PineBellTrait,
    PinePostTrait,
    readPostSpot,
    restingPrompt,
    ringPrompt,
} from "../../src/pine/bell";
import {
    PineEndedEvent,
    PineEventTrait,
    PineOpeningTrait,
} from "../../src/pine/eventTrait";
import { findPineSiege, recountPine } from "../../src/pine/event";
import { PineKnobsTrait } from "../../src/pine/boss";
import { openNight, stepPastReady, type NightScene } from "../night/scene";
import { BoardTallyTrait } from "../../src/board/tally";
import {
    openPine,
    joinPlayer,
    readPost,
    readBell,
    readSiege,
    readPine,
    restBellUntilNow,
    press,
    skipStage,
    ringAndGather,
    expectPendingCap,
} from "./eventScene";

//  The Pine's event on the room, on the forest edge the tests' rules read:
//  the bell, the gather, the call-off, the counting, the timed waves and
//  the ends. Each wave's creatures come out down the roads in the
//  event's own dark. A case that needs a wave cleared takes its creatures
//  away.

//  Each case opens the forest edge and the Pine's plaza: 4 to 9.8 s at a
//  load of 38 to 43 (2026-11-19), past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

/** Collects the private answer on the tick that carries it. */
function pressAndReadAnswers(night: NightScene, character: Entity) {
    pressInteract(night.world, character, readPost(night));
    const answers: {
        refusal: BellRefusal;
        endsAtSeconds: number;
        duskAtSeconds: number;
    }[] = [];
    for (let tick = 0; tick < 3; tick++) {
        night.step(1 / 60);
        for (const reply of readHeldEvents(night.world, PineBellAnsweredEvent))
            answers.push({ ...reply });
    }
    return answers;
}

/** Stands `character` at `x`, `y`, `z` at once. */
function teleportTo(
    night: NightScene,
    character: Entity,
    x: number,
    y: number,
    z: number,
) {
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        (step) => teleport(step, character, { position: { x, y, z } }),
    );
}

/** Closes the wave's spawn window now and takes its creatures away, as a
 *  crowd that killed them all would. */
function clearWave(night: NightScene) {
    const siege = findPineSiege(night.world);
    const pine = siege?.get(PineEventTrait);
    if (!siege || !pine) throw new Error("No Pine's event.");
    const authority = requireAuthority(night.world);
    setTrait(authority, siege, PineEventTrait, {
        ...pine,
        spawnEndsAtSeconds: readGameSeconds(night.world),
    });
    const wave = siege.get(SiegeTrait)?.wave;
    for (let tick = 0; tick < 120; tick++) {
        for (const creature of night.world.query(SiegeShadeTrait)) {
            dealDamage(authority, creature, { amount: 100_000 });
        }
        night.step(0.05);
        const record = siege.get(SiegeTrait);
        if (record?.stage !== SiegeStage.Wave || record.wave !== wave) return;
    }
    throw new Error(
        `The wave was never cleared: ${night.world.query(SiegeShadeTrait).length} creatures stand.`,
    );
}

describe("the Pine's bell", () => {
    it("refuses a free bell by day and tells its presser when dusk comes", async () => {
        const night = await openPine(dawnSeconds + 60);
        const { character } = joinPlayer(night, "ada", 0, 1);
        restBellUntilNow(night);
        const answers = pressAndReadAnswers(night, character);

        expect(findPineSiege(night.world)).toBeUndefined();
        expect(answers).toHaveLength(1);
        const [answer] = answers;
        expect(answer.refusal).toBe(BellRefusal.Day);
        expect(answer.endsAtSeconds - readUnixSeconds(night.world)).toBeCloseTo(
            daySeconds - 60,
            0,
        );
    });

    it.each([BellRefusal.Resting, BellRefusal.RingerWaiting])(
        "includes dusk during the daytime %s refusal",
        async (refusal) => {
            const night = await openPine(dawnSeconds + 60);
            const { character } = joinPlayer(night, "ada", 0, 1);
            restBellUntilNow(night);
            const now = readUnixSeconds(night.world);
            const endsAtSeconds = now + 240;
            const post = readPost(night);
            const bell = post.get(PineBellTrait);
            if (!bell) throw new Error("No Pine bell.");
            setTrait(requireAuthority(night.world), post, PineBellTrait, {
                ...bell,
                restEndsAtSeconds:
                    refusal === BellRefusal.Resting ? endsAtSeconds : now,
                ringAgainAtSeconds:
                    refusal === BellRefusal.RingerWaiting
                        ? { ada: endsAtSeconds }
                        : {},
            });
            const [answer] = pressAndReadAnswers(night, character);
            expect(answer).toMatchObject({ refusal, endsAtSeconds });
            expect((answer?.duskAtSeconds ?? 0) - now).toBeCloseTo(
                daySeconds - 60,
                0,
            );
            expect(findPineSiege(night.world)).toBeUndefined();
        },
    );

    it("stands a new world's post resting through its first 45 min", async () => {
        const night = await openPine();
        const bell = readBell(night);
        expect(bell?.restEndsAtSeconds).toBeCloseTo(
            readUnixSeconds(night.world) + readBellRest(PineEnd.NewWorld),
            0,
        );
        expect(bell?.event).toBeNull();
        expect(readPost(night).get(PinePostTrait)?.restEndsAtSeconds).toBe(
            bell?.restEndsAtSeconds,
        );
    });

    it.each([
        { phase: "dusk", second: dawnSeconds + daySeconds + 1 },
        { phase: "late night", second: cycleSeconds - 30 },
    ])(
        "refuses a resting bell, and rings once rested during $phase",
        async ({ second }) => {
            const night = await openPine(second);
            const { character } = joinPlayer(night, "ada", 0, 1);
            press(night, character);
            expect(findPineSiege(night.world)).toBeUndefined();
            restBellUntilNow(night);
            press(night, character);
            expect(readSiege(night)).toMatchObject({
                stage: SiegeStage.Ready,
                waves: 3,
            });
            const siege = readSiege(night);
            expect(
                (siege?.stageEndAtSeconds ?? 0) - readGameSeconds(night.world),
            ).toBeCloseTo(gatherSeconds, 0);
            expect(readBell(night)?.ringAgainAtSeconds.ada).toBeCloseTo(
                readUnixSeconds(night.world) + ringerWaitSeconds,
                0,
            );
            expect(readBell(night)?.event).toEqual({
                wavesDone: 0,
                window: -1,
                activity: {},
            });
        },
    );

    it("answers a refused press with its reason, to the presser", async () => {
        const night = await openPine();
        const { character } = joinPlayer(night, "ada", 0, 1);
        expect(pressAndReadAnswers(night, character)).toEqual([
            {
                refusal: BellRefusal.Resting,
                endsAtSeconds: readBell(night)?.restEndsAtSeconds,
                duskAtSeconds: 0,
            },
        ]);
    });

    it("says on the post what a ring does, ringing or resting", () => {
        expect(ringPrompt).toBe(
            "Ring the Pine's bell: call everyone to defend the tree",
        );
        expect(restingPrompt).toBe(
            "The Pine's bell rests. It calls everyone to defend the tree",
        );
    });

    it("shows the resting prompt while it rests or an event runs", async () => {
        const night = await openPine();
        const prompt = () => readPost(night).get(InteractTrait)?.prompt;
        expect(prompt()).toBe(restingPrompt);
        restBellUntilNow(night);
        expect(prompt()).toBe(ringPrompt);
        const { character } = joinPlayer(night, "ada", 0, 1);
        press(night, character);
        night.step(1 / 60);
        expect(prompt()).toBe(restingPrompt);
    });
});

//  The room's bound the tests set, apart from the game's default.
const aliveBound = 125;

describe("the Pine's gather", () => {
    it("lets homes use the Pine's places before it rings", async () => {
        const night = await openPine();
        const { character } = joinPlayer(night, "ada", 0, 1);
        const home = { level: 2, defenders: 1 };
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => setNightKnobs(step, { aliveBound: 150, boundFill: 116 }),
        );
        expect(isNightAdmitted(night.world, home)).toBe(true);
        restBellUntilNow(night);
        press(night, character);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
        expect(isNightAdmitted(night.world, home)).toBe(false);
    });

    it("reserves 32 creatures from its ring through its wave and frees them at the end", async () => {
        const night = await openPine();
        const { character } = joinPlayer(night, "ada", 0, 1);
        const held = () => readHeldPlaces(night.world);
        expect(held()).toBe(0);
        restBellUntilNow(night);
        press(night, character);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
        expect(held()).toBe(32);
        skipStage(night);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
        expect(held()).toBe(32);
        night.step(0.1);
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No Pine event.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            flame: 0,
        });
        night.step(0.1);
        expect(readPine(night)?.end).toBe(PineEnd.Lost);
        expect(held()).toBe(0);
    });

    //  The first wave opens as the gather ends, whatever the room holds.
    it.each([
        { label: "the homes fit beside its share", fill: 93 },
        { label: "the room is full", fill: 125 },
    ])(
        "opens the first wave at the gather's end where $label",
        async ({ fill }) => {
            const night = await openPine();
            const { character } = joinPlayer(night, "ada", 0, 1);
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => setNightKnobs(step, { aliveBound, boundFill: fill }),
            );
            restBellUntilNow(night);
            press(night, character);
            skipStage(night);
            expect(readSiege(night)).toMatchObject({
                stage: SiegeStage.Wave,
                wave: 1,
                defenders: 1,
            });
            const pine = readPine(night);
            expect(
                (pine?.deadlineAtSeconds ?? 0) -
                    (pine?.firstWaveAtSeconds ?? 0),
            ).toBeCloseTo(900, 1);
        },
    );

    //  From the first wave to the event's end the fight holds the bells: a
    //  home's ring queues and no place is offered. During the gather a
    //  ring starts where its night fits beside the Pine's share.
    describe("with the homes' bells", () => {
        /** The plaza at dusk with one home of level 5 far from it, whose
         *  solo night holds 8 places, and Ada in the plaza. At
         *  `second`, dusk by default. */
        async function openWithHome(second = dawnSeconds + daySeconds + 1) {
            const night = await openNight({
                second,
                lanterns: [[-40, -40]],
                level: 5,
                pine: true,
                map: "forest-edge",
            });
            const { character, player } = joinPlayer(night, "ada", 0, 1);
            const ben = addPlayer(night.world, {
                name: "ben",
                account: "ben",
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(-38, 0, -40),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
            const lantern = readLanternLights(night.world)[0]?.entity;
            if (!lantern) throw new Error("No home.");
            return { night, ada: character, adaPlayer: player, ben, lantern };
        }
        /** Running nights' places, as the Play tools' stand-in holds them,
         *  and the step after, the first that reads them. */
        const fillRoom = (night: NightScene, boundFill: number) => {
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => setNightKnobs(step, { aliveBound, boundFill }),
            );
            night.step(1 / 60);
        };
        const ringHome = (night: NightScene, ben: Entity) => {
            writeStart(night.world, ben);
            night.step(1 / 60);
        };
        const readWait = (night: NightScene, lantern: Entity) =>
            findBellWait(night.world, lantern)?.get(BellWaitTrait);
        const homeNight = (night: NightScene, lantern: Entity) =>
            night.world
                .query(createQuery(SiegeTrait))
                .find((siege) => siege.get(SiegeTrait)?.lantern === lantern);
        const endPineNow = (night: NightScene, ada: PlayerEntity) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => stepPine(step, ada, PlaytestPineStep.Lose),
            );

        it("starts a home's night during the gather where it fits beside the Pine's share", async () => {
            const { night, ada, ben, lantern } = await openWithHome();
            fillRoom(night, 85);
            restBellUntilNow(night);
            press(night, ada);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
            ringHome(night, ben);
            expect(homeNight(night, lantern)).toBeDefined();
            expect(readWait(night, lantern)).toBeUndefined();
        });

        it("queues a home that rings in the fight, though its night fits, and offers it the place once the event ends", async () => {
            const { night, ada, adaPlayer, ben, lantern } =
                await openWithHome();
            restBellUntilNow(night);
            press(night, ada);
            skipStage(night);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
            expect(isPineHoldingBells(night.world)).toBe(true);
            ringHome(night, ben);
            expect(homeNight(night, lantern)).toBeUndefined();
            expect(readWait(night, lantern)).toMatchObject({
                ahead: 0,
                offeredUntilSeconds: -1,
                isMissed: false,
            });
            night.step(1 / 60);
            expect(readWait(night, lantern)?.offeredUntilSeconds).toBe(-1);
            endPineNow(night, adaPlayer);
            expect(readPine(night)?.end).toBe(PineEnd.Lost);
            expect(isPineHoldingBells(night.world)).toBe(false);
            night.step(1 / 60);
            expect(
                readWait(night, lantern)?.offeredUntilSeconds,
            ).toBeGreaterThan(0);
            ringHome(night, ben);
            expect(homeNight(night, lantern)).toBeDefined();
        });

        it("lapses an offer that stood as the first wave opened, with its turn kept and no miss", async () => {
            const { night, ada, adaPlayer, ben, lantern } =
                await openWithHome();
            fillRoom(night, 125);
            restBellUntilNow(night);
            press(night, ada);
            ringHome(night, ben);
            expect(readWait(night, lantern)?.ahead).toBe(0);
            //  85, the Pine's 32 and Ben's 8 fill the bound: his wait is
            //  offered its place during the gather.
            fillRoom(night, 85);
            expect(
                readWait(night, lantern)?.offeredUntilSeconds,
            ).toBeGreaterThan(0);
            skipStage(night);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
            expect(readWait(night, lantern)).toMatchObject({
                ahead: 0,
                offeredUntilSeconds: -1,
                isMissed: false,
            });
            //  A press on the lapsed offer starts nothing.
            ringHome(night, ben);
            expect(homeNight(night, lantern)).toBeUndefined();
            endPineNow(night, adaPlayer);
            night.step(1 / 60);
            expect(readWait(night, lantern)).toMatchObject({
                isMissed: false,
            });
            expect(
                readWait(night, lantern)?.offeredUntilSeconds,
            ).toBeGreaterThan(0);
        });

        it("opens the first wave before a ring on the gather's last tick, so the ring queues", async () => {
            const { night, ada, ben, lantern } = await openWithHome();
            restBellUntilNow(night);
            press(night, ada);
            const siege = findPineSiege(night.world);
            const record = siege?.get(SiegeTrait);
            if (!siege || !record) throw new Error("No Pine's event.");
            //  The gather ends on the tick Ben's ring lands.
            setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                ...record,
                stageEndAtSeconds: readGameSeconds(night.world),
            });
            ringHome(night, ben);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
            expect(homeNight(night, lantern)).toBeUndefined();
            expect(readWait(night, lantern)?.ahead).toBe(0);
        });

        it("cuts a running home night by attrition as the first wave opens over a full room", async () => {
            const { night, ada, ben, lantern } = await openWithHome();
            restBellUntilNow(night);
            ringHome(night, ben);
            const home = homeNight(night, lantern);
            if (!home) throw new Error("No home night.");
            stepPastReady(night);
            expect(home.get(SiegeTrait)).toMatchObject({
                stage: SiegeStage.Wave,
                aliveCap: 8,
            });
            //  The stand-in holds 88 of 125, so the Pine's 32 leave 5 for
            //  Ben's 8: his cap is cut to 5, and the room's sum to 125.
            fillRoom(night, 88);
            press(night, ada);
            skipStage(night);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
            expect(home.get(SiegeTrait)).toMatchObject({
                stage: SiegeStage.Wave,
                aliveCap: 5,
            });
            expect(readHeldPlaces(night.world)).toBe(aliveBound);
        });

        it("cuts the homes and holds the bells where the Play tools jump the gather to a later stage", async () => {
            const { night, ada, adaPlayer, ben, lantern } =
                await openWithHome();
            restBellUntilNow(night);
            ringHome(night, ben);
            const home = homeNight(night, lantern);
            if (!home) throw new Error("No home night.");
            fillRoom(night, 88);
            press(night, ada);
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) =>
                    stepPine(step, adaPlayer, PlaytestPineStep.SecondWave),
            );
            night.step(1 / 60);
            expect(isPineHoldingBells(night.world)).toBe(true);
            expect(home.get(NightCutTrait)?.aliveCap).toBe(5);
            expect(readHeldPlaces(night.world)).toBe(aliveBound);
        });

        /** Stamps `lantern`'s bell for tonight, as the clock's ring or the
         *  Play tools' does, or as the bench's own where `isBench`. */
        const stampHome = (
            night: NightScene,
            lantern: Entity,
            isBench = false,
        ) => {
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => {
                    const called = readBellNight(night.world) ?? -1;
                    ringBell(step, lantern, called);
                    if (isBench) markBenchStamp(night.world, lantern, called);
                },
            );
            night.step(1 / 60);
        };
        /** The fight opened at nightfall, where the clock starts a
         *  stamped bell's night and the Play tools ring. */
        const openFight = async () => {
            const scene = await openWithHome(
                dawnSeconds + daySeconds + duskSeconds + 1,
            );
            restBellUntilNow(scene.night);
            press(scene.night, scene.ada);
            skipStage(scene.night);
            expect(isPineHoldingBells(scene.night.world)).toBe(true);
            return scene;
        };

        it("holds a clock bell's stamp through the fight and starts its night once the event ends", async () => {
            const { night, adaPlayer, lantern } = await openFight();
            stampHome(night, lantern);
            expect(homeNight(night, lantern)).toBeUndefined();
            endPineNow(night, adaPlayer);
            night.step(1 / 60);
            expect(homeNight(night, lantern)).toBeDefined();
        });

        it("starts the bench's own stamp in the fight where the bench rings inside it, and still queues a player's ring", async () => {
            const { night, ben, lantern } = await openFight();
            letBenchRingInPine(night.world);
            ringHome(night, ben);
            expect(homeNight(night, lantern)).toBeUndefined();
            expect(readWait(night, lantern)).toBeDefined();
            stampHome(night, lantern, true);
            expect(homeNight(night, lantern)).toBeDefined();
        });

        it("holds a stamp the bench did not make, such as the Play tools' ring on the gather's last step, where the bench rings inside the fight", async () => {
            const { night, adaPlayer, lantern } = await openFight();
            letBenchRingInPine(night.world);
            stampHome(night, lantern);
            expect(homeNight(night, lantern)).toBeUndefined();
            endPineNow(night, adaPlayer);
            night.step(1 / 60);
            expect(homeNight(night, lantern)).toBeDefined();
        });

        it("holds a stamp written over the bench's own for the same night, and starts the bench's next", async () => {
            const { night, lantern } = await openFight();
            letBenchRingInPine(night.world);
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => {
                    const called = readBellNight(night.world) ?? -1;
                    ringBell(step, lantern, called);
                    markBenchStamp(night.world, lantern, called);
                    //  The Play tools' ring of the same night, over it.
                    ringBell(step, lantern, called);
                },
            );
            night.step(1 / 60);
            expect(homeNight(night, lantern)).toBeUndefined();
            stampHome(night, lantern, true);
            expect(homeNight(night, lantern)).toBeDefined();
        });

        it("refuses the Play tools' home ring and neighbour help while the fight holds the bells", async () => {
            const { night, adaPlayer, lantern } = await openFight();
            const refusals = runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => [
                    ringHomeBell(step, lantern),
                    helpNeighbourNight(step, adaPlayer, 10, 0, 10),
                ],
            );
            expect(refusals).toEqual([
                PlaytestRefusal.PineHoldsBells,
                PlaytestRefusal.PineHoldsBells,
            ]);
            night.step(1 / 60);
            expect(homeNight(night, lantern)).toBeUndefined();
        });
    });

    it("calls the event off with nobody in the plaza as the first wave opens", async () => {
        const night = await openPine();
        const { character } = joinPlayer(night, "ada", 0, 1);
        restBellUntilNow(night);
        press(night, character);
        //  She walks off the plaza before the first wave.
        const feet = editTrait(
            requireAuthority(night.world),
            character,
            TransformTrait,
        ).position;
        feet.set(feet.x + 200, feet.y, feet.z);
        const siege = findPineSiege(night.world);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No event.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            stageEndAtSeconds: readGameSeconds(night.world),
        });
        night.step(1 / 60);
        expect(readPine(night)?.end).toBe(PineEnd.CalledOff);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Retreat);
        expect(night.world.query(SiegeShadeTrait)).toHaveLength(0);
        expect(readBell(night)?.event).toBeNull();
        expect(readBell(night)?.restEndsAtSeconds).toBeCloseTo(
            readUnixSeconds(night.world) + readBellRest(PineEnd.CalledOff),
            0,
        );
        //  The ringer's own wait stands.
        expect(readBell(night)?.ringAgainAtSeconds.ada).toBeGreaterThan(
            readUnixSeconds(night.world),
        );
    });

    it("opens the first wave for everyone in the plaza, sized by them", async () => {
        const night = await openPine();
        const names = ["ada", "ben", "cal", "dee"];
        await ringAndGather(night, names);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Wave,
            wave: 1,
            defenders: 4,
            lanes: 4,
            fullFlame: readPineFlame(4),
            flame: readPineFlame(4),
            //  Some may have come out already; none may on the meadow.
            shadesLeft: 6 + 3 * 4,
            castersLeft: 0,
            breakersLeft: 0,
        });
        const pine = readPine(night);
        expect(
            (pine?.deadlineAtSeconds ?? 0) - (pine?.firstWaveAtSeconds ?? 0),
        ).toBeCloseTo(pineDeadlineSeconds, 1);
    });

    it("sizes a heavy by the counted players' best guns", async () => {
        const night = await openPine();
        const players = ["ada", "ben", "cal", "dee"].map((name, index) =>
            joinPlayer(night, name, index * 1.5, 1),
        );
        for (const { character } of players)
            addItem(requireAuthority(night.world), character, {
                item: WeaponId.Rifle,
                count: 1,
            });
        restBellUntilNow(night);
        press(night, players[0].character);
        skipStage(night);
        expect(readPine(night)?.heavyHealth).toBeCloseTo(
            (16 * 4 * sustainedFire[WeaponId.Rifle].slow) / 4,
        );
    });
});

describe("the Pine's event in its waves", () => {
    it("holds a pending stage at the alive cap and releases the next body when a place opens", async () => {
        await expectPendingCap({
            configuredCap: 16,
            expectedCap: 16,
            seconds: 25,
            openingPerPlayers: 1,
        });
    }, 120_000);

    it("opens with two hunters and streams an early flame-biter down the road", async () => {
        const night = await openPine();
        await ringAndGather(night);
        const creatures = () => night.world.query(SiegeShadeTrait);
        night.step(2);
        expect(creatures()).toHaveLength(2);
        expect(
            creatures().every((entity) => {
                const role = entity.get(SiegeShadeTrait);
                return role?.lane === 0 && !role.isRunner && !role.isFlameBiter;
            }),
        ).toBe(true);
        expect(readSiege(night)?.shadesLeft).toBe(7);

        night.step(16);
        expect(creatures()).toHaveLength(3);
        expect(
            creatures().filter(
                (entity) => entity.get(SiegeShadeTrait)?.isFlameBiter,
            ),
        ).toHaveLength(1);
        expect(readPine(night)?.spawnEndsAtSeconds).toBe(
            readPine(night)?.deadlineAtSeconds,
        );
    });

    it("opens with one for each four counted at the first wave where the knob asks, fixed for the event", async () => {
        const night = await openPine();
        const players = Array.from({ length: 16 }, (_, index) =>
            joinPlayer(
                night,
                `defender-${index}`,
                (index % 8) * 1.5,
                1 + Math.floor(index / 8) * 1.5,
            ),
        );
        restBellUntilNow(night);
        press(night, players[0].character);
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No event.");
        addTrait(requireAuthority(night.world), siege, PineKnobsTrait, {
            ...PineKnobsTrait.schema,
            openingPerPlayers: 4,
        });
        skipStage(night);
        expect(siege.get(PineOpeningTrait)?.opening).toBe(4);
        night.step(0.5);
        expect(night.world.query(SiegeShadeTrait)).toHaveLength(4);
        //  A recount moves the roads and the flame, never the opening.
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => recountPine(step, siege, ["defender-0"]),
        );
        expect(siege.get(PineOpeningTrait)?.opening).toBe(4);
    });

    it("sizes its stream commons by the counted players' fire at the first wave where the knob asks", async () => {
        const night = await openPine();
        const players = ["ada", "ben", "cal", "dee"].map((name, index) =>
            joinPlayer(night, name, index * 1.5, 1),
        );
        const authority = requireAuthority(night.world);
        for (const { character } of players)
            addItem(authority, character, { item: WeaponId.Rifle, count: 1 });
        restBellUntilNow(night);
        press(night, players[0].character);
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No event.");
        addTrait(authority, siege, PineKnobsTrait, {
            ...PineKnobsTrait.schema,
            streamFireSeconds: 3,
        });
        skipStage(night);
        const health = (3 * 4 * sustainedFire[WeaponId.Rifle].slow) / 4;
        expect(siege.get(PineOpeningTrait)?.streamHealth).toBeCloseTo(health);
        night.step(0.5);
        const commons = night.world.query(SiegeShadeTrait);
        expect(commons.length).toBeGreaterThan(0);
        for (const common of commons)
            expect(common.get(HealthTrait)?.maximum).toBeCloseTo(health);
    });

    it("sizes stage two and a faster, heavier stage three for the active roads", async () => {
        const night = await openPine();
        await ringAndGather(night, ["ada", "ben", "cal", "dee"]);
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No event.");
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                for (const player of ["ada", "ben", "cal", "dee"])
                    noteActive(step, siege, player);
            },
        );

        clearWave(night);
        skipStage(night);
        const stageTwo = readSiege(night);
        const secondCadence =
            (stageTwo?.releaseAtSeconds ?? 0) - readGameSeconds(night.world);
        expect(stageTwo).toMatchObject({
            wave: 2,
            lanes: 4,
            huntersPlanned: 18,
            bitersLeft: 4,
            runnersLeft: 1,
            castersLeft: 1,
            breakersLeft: 4,
        });
        expect(secondCadence).toBeGreaterThan(0);

        clearWave(night);
        skipStage(night);
        const stageThree = readSiege(night);
        expect(stageThree).toMatchObject({
            wave: 3,
            lanes: 4,
            huntersPlanned: 18,
            bitersLeft: 4,
            runnersLeft: 2,
            castersLeft: 1,
            breakersLeft: 8,
        });
        expect(
            (stageThree?.releaseAtSeconds ?? 0) - readGameSeconds(night.world),
        ).toBeLessThan(secondCadence);
    });
    it("lays its dark round the plaza from the first wave, and its ward as a claim's light", async () => {
        const night = await openPine();
        expect(readFirstDusks(night.world)).toHaveLength(0);
        await ringAndGather(night);
        const [column] = readFirstDusks(night.world);
        expect(column.radius).toBeCloseTo(pineDarkRadius);
        expect(
            readClaimLights(night.world).some(
                (light) => light.radius === pineWard.radius.start,
            ),
        ).toBe(true);
    });

    it("holds its dark at the whole night from the first wave, and draws it back through the dawn's light", async () => {
        const night = await openPine();
        await ringAndGather(night);
        const [opening] = readFirstDusks(night.world);
        expect(readLightNightShare(opening.clock)).toBe(1);
        expect(opening.seconds).toBeLessThan(1);
        //  The flame empties, and the event's end is moved half a dawn back.
        const siege = findPineSiege(night.world);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No event.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            flame: 0,
        });
        night.step(1 / 60);
        const pine = siege.get(PineEventTrait);
        if (!pine) throw new Error("No event.");
        expect(pine.end).toBe(PineEnd.Lost);
        setTrait(requireAuthority(night.world), siege, PineEventTrait, {
            ...pine,
            endedAtSeconds: readGameSeconds(night.world) - dawnSeconds / 2,
        });
        night.step(1 / 60);
        const [drawing] = readFirstDusks(night.world);
        expect(drawing.radius).toBeCloseTo(pineDarkRadius / 2, 0);
        const share = readLightNightShare(drawing.clock);
        expect(share).toBeGreaterThan(0);
        expect(share).toBeLessThan(1);
        //  A page draws it back on its own clock between the room's steps:
        //  a frame later at 120 Hz it stands nearer, the step unchanged.
        const at = {
            game: readGameSeconds(night.world),
            unix: readUnixSeconds(night.world),
        };
        const frame = { game: at.game + 1 / 120, unix: at.unix + 1 / 120 };
        const [stepped] = readFirstDusks(night.world, [], at);
        const [drawn] = readFirstDusks(night.world, [], frame);
        expect(drawn.radius).toBeLessThan(stepped.radius);
    });

    it("opens the next stage after its gap once the first is clear", async () => {
        const night = await openPine();
        await ringAndGather(night);
        clearWave(night);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Gap,
            shadesLeft: 0,
            //  Its result counts the wave as held.
            wavesCleared: 1,
        });
        expect(readPine(night)?.wavesDone).toBe(1);
        expect(readBell(night)?.event?.wavesDone).toBe(1);
        const gapEnd = readSiege(night)?.stageEndAtSeconds ?? 0;
        expect(gapEnd - readGameSeconds(night.world)).toBeCloseTo(
            pineWard.gapSeconds.start,
            0,
        );
        skipStage(night);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Wave,
            wave: 2,
            castersLeft: 1,
            breakersLeft: 1,
        });
    });

    it("holds once the last round's second wave is cleared with the flame standing, and rests the bell 120 min", async () => {
        const night = await openPine();
        await ringAndGather(night);
        for (let wave = 1; wave <= pineWaves; wave++) {
            clearWave(night);
            if (wave === pineWaves) break;
            expect(readPine(night)?.end).toBe("");
            skipStage(night);
        }
        expect(readPine(night)?.end).toBe(PineEnd.Held);
        expect(readPine(night)?.wavesDone).toBe(3);
        expect(readBell(night)?.restEndsAtSeconds).toBeCloseTo(
            readUnixSeconds(night.world) + readBellRest(PineEnd.Held),
            0,
        );
        //  Its dark draws back over a dawn, then the event goes.
        const siege = findPineSiege(night.world);
        const pine = siege?.get(PineEventTrait);
        if (!siege || !pine) throw new Error("No event.");
        setTrait(requireAuthority(night.world), siege, PineEventTrait, {
            ...pine,
            endedAtSeconds: readGameSeconds(night.world) - dawnSeconds,
        });
        night.step(1 / 60);
        expect(findPineSiege(night.world)).toBeUndefined();
    });

    it("is lost when the flame empties, and rests the bell 30 min", async () => {
        const night = await openPine();
        await ringAndGather(night);
        const siege = findPineSiege(night.world);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No event.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            flame: 0,
        });
        night.step(1 / 60);
        expect(readPine(night)?.end).toBe(PineEnd.Lost);
        expect(readBell(night)?.restEndsAtSeconds).toBeCloseTo(
            readUnixSeconds(night.world) + readBellRest(PineEnd.Lost),
            0,
        );
    });

    it("is lost at its deadline, 15 min from the first wave", async () => {
        const night = await openPine();
        await ringAndGather(night);
        const siege = findPineSiege(night.world);
        const pine = siege?.get(PineEventTrait);
        if (!siege || !pine) throw new Error("No event.");
        setTrait(requireAuthority(night.world), siege, PineEventTrait, {
            ...pine,
            deadlineAtSeconds: readGameSeconds(night.world),
        });
        night.step(1 / 60);
        expect(readPine(night)?.end).toBe(PineEnd.Lost);
    });

    it("sizes the next stage by everyone in its dark at the opening, active or not", async () => {
        const night = await openPine();
        const players = await ringAndGather(night, [
            "ada",
            "ben",
            "cal",
            "dee",
        ]);
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No event.");
        //  Ada strikes in the first wave; the others idle, and Dee walks
        //  out of the dark past the fight's stay.
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => noteActive(step, siege, "ada"),
        );
        clearWave(night);
        const spot = readPostSpot(night.world);
        teleportTo(
            night,
            players[3].character,
            spot.x + pineDarkRadius + 20,
            spot.y,
            spot.z,
        );
        night.step(6);
        skipStage(night);
        expect(readSiege(night)).toMatchObject({
            wave: 2,
            defenders: 3,
            lanes: 3,
        });
        expect(readSiege(night)?.aliveCap).toBe(
            readNightKnobs(night.world).pineCap,
        );
    });

    it("opens the next stage for those active lately when nobody stands in its dark", async () => {
        const night = await openPine();
        const players = await ringAndGather(night, ["ada", "ben"]);
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No event.");
        //  Both strike, then both step out of the dark past the fight's
        //  stay as the gap ends.
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                noteActive(step, siege, "ada");
                noteActive(step, siege, "ben");
            },
        );
        clearWave(night);
        const spot = readPostSpot(night.world);
        for (const { character } of players)
            teleportTo(
                night,
                character,
                spot.x + pineDarkRadius + 20,
                spot.y,
                spot.z,
            );
        night.step(6);
        skipStage(night);
        expect(readSiege(night)).toMatchObject({ wave: 2, defenders: 2 });
    });

    it("counts one in the dark and one active outside it at a stage's opening", async () => {
        const night = await openPine();
        const players = await ringAndGather(night, ["ada", "ben"]);
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No event.");
        //  Ada idles in the dark. Ben strikes, then steps out past the stay.
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => noteActive(step, siege, "ben"),
        );
        clearWave(night);
        const spot = readPostSpot(night.world);
        teleportTo(
            night,
            players[1].character,
            spot.x + pineDarkRadius + 20,
            spot.y,
            spot.z,
        );
        night.step(6);
        skipStage(night);
        expect(readSiege(night)).toMatchObject({ wave: 2, defenders: 2 });
    });

    it("sends the rest of a wave down the roads a recount adds", async () => {
        const night = await openPine();
        await ringAndGather(night);
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No event.");
        const lanesOut = () =>
            night.world
                .query(SiegeShadeTrait)
                .map((creature) => creature.get(SiegeShadeTrait)?.lane);
        //  Recounted from one road to four before any creature came out:
        //  the wave's spawns held a second, as a blocked road holds them.
        expect(lanesOut()).toEqual([]);
        const held = siege.get(SiegeTrait);
        if (held)
            setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                ...held,
                spawnAtSeconds: readGameSeconds(night.world) + 1,
            });
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) =>
                recountPine(
                    step,
                    siege,
                    Array.from({ length: 13 }, (_, index) => `p${index}`),
                ),
        );
        expect(readSiege(night)).toMatchObject({ lanes: 4, defenders: 13 });
        for (let tick = 0; tick < 220 && lanesOut().length < 3; tick++)
            night.step(0.1);
        const lanes = lanesOut();
        expect(lanes.length).toBeGreaterThanOrEqual(3);
        //  Every one came down a road the recount added, lanes 1 to 3.
        for (const lane of lanes) expect([1, 2, 3]).toContain(lane);
        expect(new Set(lanes).size).toBeGreaterThan(1);
    });

    it("sends three counted players' wave down three roads, each its own", async () => {
        const night = await openPine();
        await ringAndGather(night, ["ada", "ben", "cal"]);
        expect(readSiege(night)).toMatchObject({ lanes: 3, defenders: 3 });
        const lanesOut = () =>
            new Set(
                night.world
                    .query(SiegeShadeTrait)
                    .map((creature) => creature.get(SiegeShadeTrait)?.lane),
            );
        for (let tick = 0; tick < 600 && lanesOut().size < 3; tick++)
            night.step(0.1);
        expect([...lanesOut()].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
            0, 1, 2,
        ]);
    });

    it("lets any player run and bank the Pine's embers, which restore the flame and count them", async () => {
        const night = await openPine();
        const [{ character }] = await ringAndGather(night);
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No event.");
        for (
            let tick = 0;
            tick < 40 && night.world.query(SiegeShadeTrait).length === 0;
            tick++
        )
            night.step(0.1);
        const [creature] = night.world.query(SiegeShadeTrait);
        if (!creature) throw new Error("No creature came out.");
        dealDamage(requireAuthority(night.world), creature, {
            amount: 100_000,
        });
        let drop: Entity | undefined;
        for (let tick = 0; tick < 20 && !drop; tick++) {
            night.step(0.1);
            drop = night.world.query(EmberDropTrait)[0];
        }
        const at = drop?.get(TransformTrait)?.position;
        if (!at) throw new Error("The kill dropped no ember.");
        //  The flame low, so a banked ember shows.
        const record = siege.get(SiegeTrait);
        if (record)
            setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                ...record,
                flame: record.fullFlame / 2,
            });
        //  Its flight over, it lies where she walks over it.
        night.step(1.5);
        const landed = drop?.get(TransformTrait)?.position ?? at;
        teleportTo(night, character, landed.x, landed.y, landed.z);
        night.step(0.2);
        expect(character.get(EmberCarryTrait)?.count ?? 0).toBeGreaterThan(0);
        const spot = readPostSpot(night.world);
        teleportTo(night, character, spot.x, spot.y, spot.z + 1);
        night.step(0.2);
        expect(character.get(EmberCarryTrait)).toBeUndefined();
        expect(siege.get(SiegeTrait)?.flame).toBeGreaterThan(
            (siege.get(SiegeTrait)?.fullFlame ?? 0) / 2,
        );
        expect(
            siege.get(SiegeRosterTrait)?.activity.ada?.waves ?? 0,
        ).toBeGreaterThan(0);
        //  Each ember that restored flame counts on the board (R2-7).
        expect(
            siege.get(BoardTallyTrait)?.players.ada?.embers.value ?? 0,
        ).toBeGreaterThan(0);
    });
});

describe("a restart of the Pine's event", () => {
    it("stands a post a world saved at an older spot where the page draws it, its record kept through two restarts", async () => {
        const open = (worldRecord: unknown) =>
            openNight({
                second: dawnSeconds + daySeconds + 1,
                lanterns: [],
                pine: true,
                map: "forest-edge",
                worldRecord,
            });
        const first = await open(null);
        const post = readPost(first);
        const authority = requireAuthority(first.world);
        const bell = post.get(PineBellTrait);
        if (!bell) throw new Error("No bell.");
        //  A world saved with the post 5 m from the trunk, its rest its own.
        const spot = readPostSpot(first.world);
        const restEndsAtSeconds = bell.restEndsAtSeconds + 1234;
        setTrait(authority, post, PineBellTrait, {
            ...bell,
            restEndsAtSeconds,
        });
        teleport(authority, post, { position: { ...spot, z: spot.z - 2.5 } });
        first.step(1 / 60);
        let saved = first.readRecord();
        for (const restart of [1, 2]) {
            const next = await open(saved);
            const posts = next.world.query(PineBellTrait);
            expect(posts, `restart ${restart}`).toHaveLength(1);
            const at = posts[0].get(TransformTrait)?.position;
            expect(at?.x).toBeCloseTo(spot.x, 3);
            expect(at?.z).toBeCloseTo(spot.z, 3);
            expect(posts[0].get(PineBellTrait)?.restEndsAtSeconds).toBe(
                restEndsAtSeconds,
            );
            expect(posts[0].get(PinePostTrait)?.restEndsAtSeconds).toBe(
                restEndsAtSeconds,
            );
            //  A press from 2.5 m past the new spot, 5 m from the old, out
            //  of its reach there, reaches the post: it rests, and says so.
            const { character } = joinPlayer(next, `ada${restart}`, 0, 2.5);
            expect(pressAndReadAnswers(next, character)).toEqual([
                {
                    refusal: BellRefusal.Resting,
                    endsAtSeconds: restEndsAtSeconds,
                    duskAtSeconds: 0,
                },
            ]);
            saved = next.readRecord();
        }
    });

    it("settles an event it met running as a loss by its cleared waves, and rests the bell 30 min", async () => {
        const night = await openPine();
        const post = readPost(night);
        const bell = post.get(PineBellTrait);
        if (!bell) throw new Error("No bell.");
        //  Ada active in windows 9 and 10, Ben only in window 2.
        setTrait(requireAuthority(night.world), post, PineBellTrait, {
            ...bell,
            event: {
                wavesDone: 2,
                window: 10,
                activity: {
                    ada: { windows: (1 << 9) | (1 << 10) },
                    ben: { windows: 1 << 2 },
                },
            },
        });
        night.step(1 / 60);
        expect(
            readHeldEvents(night.world, PineEndedEvent).map((record) => ({
                ...record,
                counted: [...record.counted],
            })),
        ).toEqual([
            {
                end: PineEnd.Restart,
                wavesDone: 2,
                counted: ["ada"],
                windows: { ada: (1 << 9) | (1 << 10), ben: 1 << 2 },
            },
        ]);
        expect(readBell(night)?.event).toBeNull();
        expect(readBell(night)?.restEndsAtSeconds).toBeCloseTo(
            readUnixSeconds(night.world) + readBellRest(PineEnd.Restart),
            0,
        );
    });
});
