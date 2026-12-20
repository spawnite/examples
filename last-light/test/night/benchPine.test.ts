// @vitest-environment node
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import {
    addTrait,
    createGroundSurface,
    createQuery,
    dealDamage,
    HealthTrait,
    InvulnerableTrait,
    measureLength,
    readGameSeconds,
    requireAuthority,
    setTrait,
    teleport,
    TransformTrait,
    type CharacterBotTurn,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    createGameWorld,
    loadMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import {
    addPlayer,
    removePlayer,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    countLivePine,
    bot,
    isSlamAtLoad,
    nightBench,
    loopGapShare,
    readLoopGapEnd,
    readHeldHomeNights,
    readSiegeBench,
    leanTimeline,
    pickTimeline,
    timeline,
} from "../../src/night/bench";
import { findPineBoss, PineKnobsTrait } from "../../src/pine/boss";
import { pineBossBlow } from "../../src/pine/bossRules";
import { PineEventTrait } from "../../src/pine/eventTrait";
import {
    bellWindowSeconds,
    cycleSeconds,
    nightSeconds,
} from "../../src/night/clock";
import {
    endSiege,
    isRunning,
    SiegeRosterTrait,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { ringBell } from "../../src/night/lanterns";
import { NightTrait } from "../../src/night/night.plugin";
import { spawnTestLantern } from "../group/fixtures";
import { bellLeadSeconds, readPineAliveCap } from "../../src/night/table";
import { readHeldPlaces } from "../../src/night/admission";
import { NightCutTrait } from "../../src/night/cutTrait";
import { isPineHoldingBells } from "../../src/night/pineHold";
import { readNightKnobs, setNightKnobs } from "../../src/night/knobs";
import { LanternTrait } from "../../src/lantern/lantern";
import { gameMap, gameValley } from "../../src/lantern/valley";
import { pineWard } from "../../src/pine/rules";
import { readPineFightPlaces } from "../../src/pine/locations";
import { readDepthPastLine } from "../../src/gathering/bands";
import { findPineSiege } from "../../src/pine/event";
import { stepPine } from "../../src/devtools/pine";
import { PlaytestPineStep } from "../../src/devtools/playtest";
import { readGroundHeight } from "../../src/night/ground";
import { openNight, type NightScene } from "./scene";

//  The bench's Pine: its bots at the plaza, the bell rung through the Play
//  tools' own step, and the held bells timed to the Pine's first wave, on
//  the forest edge the tests' rules read, as the Pine's own tests open it.

vi.setConfig({ testTimeout: 60_000 });

const nightStart = cycleSeconds - nightSeconds;
const sieges = createQuery(SiegeTrait);

/** The night at its start with the plaza and `lanterns`, on `bench`. */
const openPineBench = (
    bench: Parameters<typeof nightBench>[0],
    lanterns: readonly (readonly [number, number])[] = [],
) =>
    openNight({
        second: nightStart,
        lanterns,
        pine: true,
        map: "forest-edge",
        plugins: [nightBench(bench)],
    });

/** Bot `number`'s character, standing `x`, `z` metres from the Pine. */
/** What the timeline's measure `name` reads now. */
const readMeasure = (night: NightScene, name: string) =>
    Number(timeline.measures?.[name]?.read(night.world));

/** The point on the map's ground at `x`, `z`. */
const groundAt = (night: NightScene, x: number, z: number) =>
    new Vector3(x, readGroundHeight(night.world, x, z), z);

function joinBot(night: NightScene, number: number, [x, z]: [number, number]) {
    const { pine } = gameValley;
    const character = spawnBareCharacter(night.world, {
        position: groundAt(night, pine.x + x, pine.z + z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: `Bot ${number}`,
        account: `bot-${number}`,
        controlled: character,
    });
    return { player, character };
}

/** Ends the Pine's event held, through the Play tools' own step, as
 *  `player` asks it. */
const holdPine = (night: NightScene, player: PlayerEntity) =>
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        (step) => {
            stepPine(step, player, PlaytestPineStep.Hold);
        },
    );

/** The bench's siege at a lantern, not the Pine's. */
const readHomeSieges = (night: NightScene) =>
    night.world
        .query(sieges)
        .filter((siege: Entity) => siege !== findPineSiege(night.world));

describe("the bench's Pine", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    //  The Play tools' ring is the one way the bench rings it, so the
    //  event it measures is the one a creator stands in.
    it("rings the Pine once as the night's bell opens, its ringer one of its bots", async () => {
        const night = await openPineBench({ pine: 2, sieges: 0 });
        night.step(1);
        expect(findPineSiege(night.world)).toBeUndefined();
        joinBot(night, 1, [10, 0]);
        night.step(1);
        const siege = findPineSiege(night.world);
        expect(siege?.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);
        expect(siege?.get(SiegeRosterTrait)?.staker).toBe("bot-1");
        night.step(1);
        expect(findPineSiege(night.world)).toBe(siege);
        expect(timeline.measures?.pineWave?.read(night.world)).toBe(0);
    });

    //  A row that times a night with no fight is the costliest kind.
    it("throws once the Pine's ring stays refused, as on a map with no plaza", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [],
            map: "forest-edge",
            plugins: [nightBench({ pine: 1, sieges: 0 })],
        });
        joinBot(night, 1, [10, 0]);
        night.step(1);
        expect(findPineSiege(night.world)).toBeUndefined();
        expect(() => night.step(31)).toThrow(/refused "no-plaza"/);
    });

    //  A room reads the timeline between steps, so the census is the one
    //  the bench took on the step before.
    it("counts the Pine's creatures in the timeline once its first wave is out", async () => {
        const night = await openPineBench({ pine: 1, sieges: 0 });
        joinBot(night, 1, [10, 0]);
        night.step(1);
        const pine = findPineSiege(night.world);
        const record = pine?.get(SiegeTrait);
        if (!pine || !record) throw new Error("No Pine's event.");
        setTrait(requireAuthority(night.world), pine, SiegeTrait, {
            ...record,
            stageEndAtSeconds: readGameSeconds(night.world),
        });
        night.step(5);
        const standing = night.world
            .query(createQuery(SiegeShadeTrait))
            .filter((each) => each.get(SiegeShadeTrait)?.siege === pine).length;
        expect(standing).toBeGreaterThan(0);
        expect(timeline.measures?.pineCreatures?.read(night.world)).toBe(
            standing,
        );
        //  The Pine counts its creatures as it brings them out and keeps no
        //  count on its record, so the alive gauges count them themselves.
        expect(timeline.measures?.alive?.read(night.world)).toBe(standing);
        expect(leanTimeline.measures?.alive?.read(night.world)).toBe(standing);
        //  A creature felled this step still stands as an entity until the
        //  next, and holds no place.
        const felled = night.world
            .query(createQuery(SiegeShadeTrait))
            .find((each) => each.get(SiegeShadeTrait)?.siege === pine);
        const health = felled?.get(HealthTrait);
        if (!felled || !health) throw new Error("No Pine creature.");
        setTrait(requireAuthority(night.world), felled, HealthTrait, {
            ...health,
            current: 0,
        });
        expect(timeline.measures?.alive?.read(night.world)).toBe(standing - 1);
    });

    //  A looped row's window reads the Pine's waves back to back, so a
    //  fight 40 bots clear in seconds still fills it.
    it("loops the Pine where asked: rings it again as its event ends, its gather skipped", async () => {
        const night = await openPineBench({
            pine: 1,
            sieges: 0,
            loop: true,
        });
        const { player } = joinBot(night, 1, [10, 0]);
        night.step(1);
        const first = findPineSiege(night.world);
        expect(first?.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);
        //  The first event keeps its gather, which the held bells time to.
        night.step(1);
        expect(findPineSiege(night.world)).toBe(first);
        expect(first?.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);
        expect(timeline.measures?.pineWaveSteps?.read(night.world)).toBe(0);
        holdPine(night, player);
        night.step(1);
        const second = findPineSiege(night.world);
        expect(second).toBeDefined();
        expect(second).not.toBe(first);
        night.step(1);
        expect(second?.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        expect(second?.get(SiegeTrait)?.wave).toBe(1);
        const inWave = timeline.measures?.pineWaveSteps?.read(night.world);
        expect(inWave).toBeGreaterThan(0);
        for (let each = 0; each < 5; each++) night.step(1 / 60);
        expect(timeline.measures?.pineWaveSteps?.read(night.world)).toBe(
            Number(inWave) + 5,
        );
        expect(timeline.measures?.pineHeld?.read(night.world)).toBe(1);
        expect(timeline.measures?.pineWaves?.read(night.world)).toBe(1);
        //  The event the loop rang is the bench's, so its gap is shortened
        //  too: its first wave stood about 3 s.
        night.step(3);
        const fought = second?.get(SiegeTrait);
        if (!second || !fought) throw new Error("No looped event.");
        setTrait(requireAuthority(night.world), second, SiegeTrait, {
            ...fought,
            stage: SiegeStage.Gap,
            stageEndAtSeconds: readGameSeconds(night.world) + 15,
        });
        night.step(0.8);
        expect(second.get(SiegeTrait)?.stage).toBe(SiegeStage.Gap);
        night.step(1.6);
        expect(second.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        expect(second.get(SiegeTrait)?.wave).toBe(2);
    });

    //  However fast its bots clear a wave, a looped Pine stands in a wave
    //  for two thirds of its steps at 20 a second, counted in whole steps
    //  as the room's siege and the bench's pass take them: the night page's
    //  line is 0.6.
    it("lets a looped Pine stand in a wave for two thirds of its steps at 20 a second, for any waves of 1 s or longer", () => {
        const rate = 20;
        const gameGap = pineWard.gapSeconds.start;
        /** The share of an event's steps in a wave, its waves `steps` long. */
        const readShare = (steps: readonly number[]) => {
            let tick = 0;
            let inWave = 0;
            steps.forEach((length, index) => {
                const opened = tick;
                //  The siege clears the wave at the step `cleared`, and the
                //  bench's next pass sees the gap that opened at its last.
                const cleared = opened + length;
                inWave += length;
                if (index === steps.length - 1) {
                    //  Held for one step, then rung and opened at once.
                    tick = cleared + 1;
                    return;
                }
                const end = readLoopGapEnd(
                    opened / rate,
                    cleared / rate,
                    cleared / rate + gameGap,
                );
                tick = Math.max(cleared + 1, Math.ceil(end * rate - 1e-9));
            });
            return inWave / tick;
        };
        const lengths = [20, 21, 33, 60, 260, 380, 520, 600, 2_000];
        for (const first of lengths)
            for (const second of lengths)
                for (const third of lengths)
                    expect(
                        readShare([first, second, third]),
                    ).toBeGreaterThanOrEqual(2 / 3);
        expect(readLoopGapEnd(10, 23, 38)).toBeCloseTo(23 + 13 * loopGapShare);
        expect(readLoopGapEnd(10, 60, 75)).toBe(75);
    });

    //  The gap's clock reads every step, so a gap is shortened even where
    //  the Pine's last bot left the room during the wave before it.
    it("ends a looped Pine's gap early by the wave before it, its bots there or away, and leaves the game's gap without the loop", async () => {
        for (const [loop, away] of [
            [true, false],
            [true, true],
            [false, false],
        ]) {
            const night = await openPineBench({ pine: 1, sieges: 0, loop });
            const { player } = joinBot(night, 1, [10, 0]);
            night.step(1);
            const pine = findPineSiege(night.world);
            const ready = pine?.get(SiegeTrait);
            if (!pine || !ready) throw new Error("No Pine's event.");
            setTrait(requireAuthority(night.world), pine, SiegeTrait, {
                ...ready,
                stageEndAtSeconds: readGameSeconds(night.world),
            });
            night.step(1);
            expect(pine.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
            if (away) removePlayer(night.world, player);
            night.step(3);
            //  The wave clears as the room's step would end it.
            const fought = pine.get(SiegeTrait);
            if (!fought) throw new Error("No Pine's record.");
            setTrait(requireAuthority(night.world), pine, SiegeTrait, {
                ...fought,
                stage: SiegeStage.Gap,
                stageEndAtSeconds: readGameSeconds(night.world) + 15,
            });
            //  The wave stood about 4 s, so a looped gap ends about 1.6 s on.
            night.step(1.4);
            expect(pine.get(SiegeTrait)?.stage).toBe(SiegeStage.Gap);
            night.step(0.4);
            const after = pine.get(SiegeTrait);
            expect(after?.stage).toBe(loop ? SiegeStage.Wave : SiegeStage.Gap);
            expect(after?.wave).toBe(loop ? 2 : 1);
        }
    });

    //  A player's own event keeps the game's gaps, whatever the bench loops.
    it("leaves the gaps of a Pine's event a player rang to the game", async () => {
        const night = await openPineBench({ pine: 1, sieges: 0, loop: true });
        const { player } = joinBot(night, 2, [12, 0]);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                stepPine(step, player, PlaytestPineStep.Ring);
            },
        );
        joinBot(night, 1, [10, 0]);
        night.step(1);
        const pine = findPineSiege(night.world);
        const ready = pine?.get(SiegeTrait);
        if (!pine || !ready) throw new Error("No Pine's event.");
        expect(pine.get(SiegeRosterTrait)?.staker).toBe("bot-2");
        setTrait(requireAuthority(night.world), pine, SiegeTrait, {
            ...ready,
            stageEndAtSeconds: readGameSeconds(night.world),
        });
        night.step(4);
        const fought = pine.get(SiegeTrait);
        if (!fought) throw new Error("No Pine's record.");
        setTrait(requireAuthority(night.world), pine, SiegeTrait, {
            ...fought,
            stage: SiegeStage.Gap,
            stageEndAtSeconds: readGameSeconds(night.world) + 15,
        });
        night.step(3);
        expect(pine.get(SiegeTrait)?.stage).toBe(SiegeStage.Gap);
    });

    it("rings the Pine once a night without the loop, however its event ends", async () => {
        const night = await openPineBench({ pine: 1, sieges: 0 });
        const { player } = joinBot(night, 1, [10, 0]);
        night.step(1);
        const first = findPineSiege(night.world);
        holdPine(night, player);
        night.step(2);
        expect(findPineSiege(night.world)).toBe(first);
        expect(first?.get(SiegeTrait)?.stage).toBe(SiegeStage.Held);
        expect(timeline.measures?.pineHeld?.read(night.world)).toBe(1);
        expect(timeline.measures?.pineWaves?.read(night.world)).toBe(0);
    });

    it("leaves the Pine alone without its setting", async () => {
        const night = await openPineBench({ sieges: 0 });
        joinBot(night, 1, [10, 0]);
        night.step(1);
        expect(findPineSiege(night.world)).toBeUndefined();
    });

    //  So the sieges' first waves open with the Pine's, the case the bench
    //  measures, and the Pine's bots never hold a post's bell.
    it("holds the bells until the Pine's gather has a bell's lead left, its bots apart from the posts", async () => {
        const night = await openPineBench({
            pine: 1,
            sieges: 1,
            fixtures: false,
            plantHomes: true,
            waitForPosts: 1,
        });
        joinBot(night, 1, [10, 0]);
        const { character } = joinBot(night, 2, [12, 0]);
        night.step(0.5);
        //  Bot 2 walks to the home the bench planted for it.
        const home = night.world
            .queryFirst(createQuery(LanternTrait))
            ?.get(TransformTrait)?.position;
        if (!home) throw new Error("No home planted.");
        teleport(requireAuthority(night.world), character, {
            position: { x: home.x + 1.5, y: home.y, z: home.z },
            keepVelocity: false,
        });
        night.step(1);
        const pine = findPineSiege(night.world);
        const record = pine?.get(SiegeTrait);
        if (!pine || !record) throw new Error("No Pine's event.");
        expect(readHomeSieges(night)).toHaveLength(0);
        setTrait(requireAuthority(night.world), pine, SiegeTrait, {
            ...record,
            stageEndAtSeconds:
                readGameSeconds(night.world) + bellLeadSeconds + 0.5,
        });
        night.step(1);
        expect(readHomeSieges(night)).toHaveLength(1);
    });

    //  Homes rung while the Pine stands idle hold up to the bound, so the
    //  Pine's first wave opens on time over them and cuts their caps: the
    //  room's largest total in play, which `homesFirst` plans.
    it("rings the homes first where asked, the Pine once their nights run, and opens its first wave on time, cutting the homes to the bound", async () => {
        const night = await openPineBench({
            pine: 1,
            sieges: 1,
            fixtures: false,
            plantHomes: true,
            waitForPosts: 1,
            homesFirst: true,
            nightKnobs: { aliveBound: 125 },
        });
        const info = vi
            .spyOn(console, "info")
            .mockImplementation(() => undefined);
        onTestFinished(() => info.mockRestore());
        joinBot(night, 1, [10, 0]);
        const { character } = joinBot(night, 2, [12, 0]);
        night.step(0.5);
        const home = night.world
            .queryFirst(createQuery(LanternTrait))
            ?.get(TransformTrait)?.position;
        if (!home) throw new Error("No home planted.");
        //  The bell's window is open, and the Pine waits for the home.
        expect(findPineSiege(night.world)).toBeUndefined();
        teleport(requireAuthority(night.world), character, {
            position: { x: home.x + 1.5, y: home.y, z: home.z },
            keepVelocity: false,
        });
        night.step(1);
        const [homeNight] = readHomeSieges(night);
        if (!homeNight) throw new Error("No home's night.");
        night.step(1);
        const pine = findPineSiege(night.world);
        const record = pine?.get(SiegeTrait);
        if (!pine || !record) throw new Error("No Pine's event.");
        expect(record.stage).toBe(SiegeStage.Ready);
        //  A stand-in fills the bound beside the home's night but one
        //  place, as homes that ring first can in play.
        const { aliveBound } = readNightKnobs(night.world);
        const share = readPineAliveCap(readNightKnobs(night.world));
        const homePlaces = readHeldPlaces(night.world) - share;
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) =>
                setNightKnobs(step, {
                    aliveBound,
                    boundFill: aliveBound - share - homePlaces + 1,
                }),
        );
        setTrait(requireAuthority(night.world), pine, SiegeTrait, {
            ...record,
            stageEndAtSeconds: readGameSeconds(night.world) + 0.5,
        });
        night.step(1);
        expect(pine.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        expect(homeNight.get(NightCutTrait)?.aliveCap).toBe(homePlaces - 1);
        expect(readHeldPlaces(night.world)).toBe(aliveBound);
        expect(info).toHaveBeenCalledWith(
            `BENCH_HOMES_FIRST: the Pine's first wave opened with ${aliveBound} places held against the bound of ${aliveBound}, the most so far ${aliveBound + 1}.`,
        );
        //  The results keep the places held as the first wave opened,
        //  whatever the window reads after it.
        vi.stubEnv("BENCH_HOMES_FIRST", "1");
        const measures = pickTimeline().measures;
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => setNightKnobs(step, { aliveBound, boundFill: 0 }),
        );
        night.step(1 / 60);
        expect(measures?.heldPlaces?.read(night.world)).toBe(
            readHeldPlaces(night.world),
        );
        expect(readHeldPlaces(night.world)).toBeLessThan(aliveBound);
        expect(measures?.pineOpenHeld?.read(night.world)).toBe(aliveBound);
    });

    //  The loop calls a home's ended night again, which stands in for a
    //  home night that still runs as the Pine's gather ends.
    it("calls an assigned home's night again past the Pine's share where the homes ring first, and prints the plan once", async () => {
        const info = vi
            .spyOn(console, "info")
            .mockImplementation(() => undefined);
        onTestFinished(() => info.mockRestore());
        const night = await openPineBench({
            pine: 1,
            sieges: 1,
            fixtures: false,
            plantHomes: true,
            //  The room's own bench rings at the top night, at its full cap.
            level: 11,
            homeDefenders: [1],
            waitForPosts: 1,
            loop: true,
            homesFirst: true,
            nightKnobs: { aliveBound: 125 },
        });
        joinBot(night, 1, [10, 0]);
        const { character } = joinBot(night, 2, [12, 0]);
        night.step(0.5);
        const home = night.world
            .queryFirst(createQuery(LanternTrait))
            ?.get(TransformTrait)?.position;
        if (!home) throw new Error("No home planted.");
        teleport(requireAuthority(night.world), character, {
            position: { x: home.x + 1.5, y: home.y, z: home.z },
            keepVelocity: false,
        });
        night.step(1);
        const [first] = readHomeSieges(night);
        if (!first) throw new Error("No home's night.");
        night.step(1);
        expect(findPineSiege(night.world)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
        const knobs = readNightKnobs(night.world);
        const full = knobs.aliveBound + readPineAliveCap(knobs);
        const homePlaces =
            readHeldPlaces(night.world) - readPineAliveCap(knobs);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) =>
                setNightKnobs(step, {
                    aliveBound: knobs.aliveBound,
                    boundFill: knobs.aliveBound - homePlaces,
                }),
        );
        expect(readHeldPlaces(night.world)).toBe(full);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => endSiege(step, first, SiegeStage.Held),
        );
        night.step(1);
        const again = readHomeSieges(night).filter(isRunning);
        expect(again).toHaveLength(1);
        expect(again[0]).not.toBe(first);
        expect(readHeldPlaces(night.world)).toBe(full);
        const plans = info.mock.calls.filter(([line]) =>
            String(line).startsWith("BENCH_HOMES_FIRST plans"),
        );
        expect(plans).toEqual([
            [
                "BENCH_HOMES_FIRST plans 8 places for the homes and 32 for the Pine, a total of 40 against the bound of 125: the homes ring first, then the Pine, whose first wave opens as its gather ends and cuts the homes' caps where they leave its share no room.",
            ],
        ]);
    });

    //  From the Pine's first wave to its end the fight holds the bench's
    //  own rings as it holds a player's, unless the row lifts it with
    //  `ringInPine`: then a home's night called again comes back inside
    //  the fight where it fits under the bound.
    it.each([
        { label: "holds it through the looped fight", ringInPine: false },
        { label: "calls it inside the fight", ringInPine: true },
    ])(
        "takes a home's night called again in the Pine's fight: $label",
        async ({ ringInPine }) => {
            const night = await openPineBench({
                pine: 1,
                sieges: 1,
                fixtures: false,
                plantHomes: true,
                level: 11,
                homeDefenders: [1],
                waitForPosts: 1,
                loop: true,
                homesFirst: true,
                nightKnobs: { aliveBound: 125 },
                ...(ringInPine && { ringInPine }),
            });
            const { player } = joinBot(night, 1, [10, 0]);
            const defender = joinBot(night, 2, [12, 0]);
            const { character } = defender;
            night.step(0.5);
            const home = night.world
                .queryFirst(createQuery(LanternTrait))
                ?.get(TransformTrait)?.position;
            if (!home) throw new Error("No home planted.");
            teleport(requireAuthority(night.world), character, {
                position: { x: home.x + 1.5, y: home.y, z: home.z },
                keepVelocity: false,
            });
            night.step(2);
            const pine = findPineSiege(night.world);
            const record = pine?.get(SiegeTrait);
            const [first] = readHomeSieges(night).filter(isRunning);
            if (!pine || !record || !first) throw new Error("No nights.");
            const knobs = readNightKnobs(night.world);
            const share = readPineAliveCap(knobs);
            const homePlaces = readHeldPlaces(night.world) - share;
            //  Stand-in nights leave room for the Pine and the home both,
            //  and the home's night ends on the tick the gather does.
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => {
                    setNightKnobs(step, {
                        aliveBound: knobs.aliveBound,
                        boundFill: knobs.aliveBound - share - homePlaces,
                    });
                    endSiege(step, first, SiegeStage.Held);
                    setTrait(step, pine, SiegeTrait, {
                        ...record,
                        stageEndAtSeconds: readGameSeconds(step),
                    });
                },
            );
            night.step(1);
            expect(pine.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
            expect(readHomeSieges(night).filter(isRunning)).toHaveLength(
                ringInPine ? 1 : 0,
            );
            //  The load line counts the night the fight holds.
            expect(readHeldHomeNights(night.world).now).toBe(
                ringInPine ? 0 : 1,
            );
            expect(readHeldPlaces(night.world)).toBeLessThanOrEqual(
                knobs.aliveBound,
            );
            //  The loop rings the Pine again as its event ends and opens
            //  the new event's first wave at once, which holds the call
            //  again: a looped row keeps its homes only with `ringInPine`.
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => stepPine(step, player, PlaytestPineStep.Lose),
            );
            night.step(1);
            expect(findPineSiege(night.world)).not.toBe(pine);
            expect(isPineHoldingBells(night.world)).toBe(true);
            expect(readHomeSieges(night).filter(isRunning)).toHaveLength(
                ringInPine ? 1 : 0,
            );
            //  A home short its defender would not ring were the fight
            //  over, so the fight holds none of its nights.
            removePlayer(night.world, defender.player);
            night.step(1);
            expect(readHeldHomeNights(night.world).now).toBe(0);
        },
    );

    it("throws where another ring had the Pine under way before the homes rung first", async () => {
        const night = await openPineBench({
            pine: 1,
            sieges: 1,
            fixtures: false,
            plantHomes: true,
            waitForPosts: 1,
            homesFirst: true,
        });
        const { player } = joinBot(night, 1, [10, 0]);
        const { character } = joinBot(night, 2, [12, 0]);
        night.step(0.5);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                stepPine(step, player, PlaytestPineStep.Ring);
            },
        );
        expect(findPineSiege(night.world)).toBeDefined();
        const home = night.world
            .queryFirst(createQuery(LanternTrait))
            ?.get(TransformTrait)?.position;
        if (!home) throw new Error("No home planted.");
        teleport(requireAuthority(night.world), character, {
            position: { x: home.x + 1.5, y: home.y, z: home.z },
            keepVelocity: false,
        });
        expect(() => night.step(2)).toThrow(
            /BENCH_HOMES_FIRST reads the bench's own Pine/,
        );
    });

    it("rings the Pine only once the homes it planned run, whatever other home's night runs", async () => {
        const night = await openPineBench({
            pine: 1,
            sieges: 1,
            fixtures: false,
            plantHomes: true,
            waitForPosts: 1,
            homesFirst: true,
        });
        joinBot(night, 1, [10, 0]);
        joinBot(night, 2, [12, 0]);
        //  A player outside the bench, at a home of their own.
        const { pine } = gameValley;
        const at = groundAt(night, pine.x - 40, pine.z);
        const stranger = spawnTestLantern(night.world, {
            position: [at.x, at.y, at.z],
            planter: "ada",
        });
        addPlayer(night.world, {
            name: "Ada",
            account: "ada",
            controlled: spawnBareCharacter(night.world, {
                position: at,
                facing: 0,
                health: HealthTrait.schema,
            }),
        });
        const number = night.world
            .queryFirst(createQuery(NightTrait))
            ?.get(NightTrait)?.number;
        if (number === undefined) throw new Error("No night.");
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => ringBell(step, stranger, number),
        );
        night.step(1);
        //  The stranger's night runs, the planned home's not yet.
        expect(readHomeSieges(night).filter(isRunning)).toHaveLength(1);
        expect(findPineSiege(night.world)).toBeUndefined();
    });

    it("plants no home for a bot of the Pine's", async () => {
        const night = await openPineBench({
            pine: 1,
            sieges: 1,
            fixtures: false,
            plantHomes: true,
        });
        joinBot(night, 1, [10, 0]);
        joinBot(night, 2, [12, 0]);
        night.step(0.5);
        expect(
            night.world
                .query(createQuery(LanternTrait))
                .map((lantern) => lantern.get(LanternTrait)?.planter),
        ).toEqual(["bot-2"]);
    });

    //  So every home holds the same crowd, four in the worst case, however
    //  the bots' joins interleave.
    it("plants a home for each leader alone, and sends each later bot to its leader's, whatever the join order", async () => {
        vi.stubEnv("BENCH_PINE", "1");
        vi.stubEnv("BENCH_SIEGES", "2");
        const night = await openPineBench({
            pine: 1,
            sieges: 2,
            fixtures: false,
            plantHomes: true,
        });
        const planters = () =>
            night.world
                .query(createQuery(LanternTrait))
                .map((lantern) => lantern.get(LanternTrait)?.planter ?? "")
                .sort((a, b) => a.localeCompare(b));
        const late = [joinBot(night, 5, [16, 0]), joinBot(night, 4, [14, 0])];
        night.step(0.5);
        expect(planters()).toEqual([]);
        //  A player no room bot plays takes no leader's home either.
        addPlayer(night.world, {
            name: "Ada",
            account: "ada",
            controlled: spawnBareCharacter(night.world, {
                position: new Vector3(
                    gameValley.pine.x + 18,
                    0,
                    gameValley.pine.z,
                ),
                facing: 0,
                health: HealthTrait.schema,
            }),
        });
        night.step(0.5);
        expect(planters()).toEqual([]);
        joinBot(night, 3, [12, 0]);
        joinBot(night, 2, [10, 0]);
        night.step(0.5);
        expect(planters()).toEqual(["bot-2", "bot-3"]);
        const homeOf = (planter: string) => {
            const home = night.world
                .query(createQuery(LanternTrait))
                .find((each) => each.get(LanternTrait)?.planter === planter)
                ?.get(TransformTrait)?.position;
            return home && [home.x + 1.5, home.z];
        };
        const spotOf = ({ player, character }: (typeof late)[number]) => {
            const spot = bot.destination?.({
                world: night.world,
                player,
                controlled: [character],
                character,
                input: { set: () => undefined },
                send: () => undefined,
                moveSeconds: 0.05,
            });
            return spot && [spot[0], spot[2]];
        };
        //  Bot 4 is the third after the Pine's, so it joins Bot 2's home.
        expect(spotOf(late[1])).toEqual(homeOf("bot-2"));
        expect(spotOf(late[0])).toEqual(homeOf("bot-3"));
    });

    //  The worst case's players out in the dark: numbered after the Pine's,
    //  so the homes keep their crowd, and away from every post.
    it("sends the bots after the Pine's into the Deep: no home, no post, a walk past the line", async () => {
        vi.stubEnv("BENCH_PINE", "1");
        vi.stubEnv("BENCH_DEEP", "1");
        vi.stubEnv("BENCH_SIEGES", "1");
        const night = await openPineBench({
            pine: 1,
            deep: 1,
            sieges: 1,
            fixtures: false,
            plantHomes: true,
        });
        joinBot(night, 1, [10, 0]);
        const deep = joinBot(night, 2, [12, 0]);
        const home = joinBot(night, 3, [14, 0]);
        night.step(0.5);
        const lanterns = night.world.query(createQuery(LanternTrait));
        expect(
            lanterns.map((lantern) => lantern.get(LanternTrait)?.planter),
        ).toEqual(["bot-3"]);
        const turnOf = ({
            player,
            character,
        }: typeof deep): CharacterBotTurn => ({
            world: night.world,
            player,
            controlled: [character],
            character,
            input: { set: () => undefined },
            send: () => {
                throw new Error("A bot of the Deep's enrols nowhere.");
            },
            moveSeconds: 0.05,
        });
        const out = bot.destination?.(turnOf(deep));
        if (!out) throw new Error("The Deep's bot walks nowhere.");
        expect(readDepthPastLine(out[0], out[2])).toBeGreaterThan(0);
        bot.play?.(turnOf(deep));
        const post = lanterns[0]?.get(TransformTrait)?.position;
        if (!post) throw new Error("No home planted.");
        expect(bot.destination?.(turnOf(home))).toEqual([
            post.x + 1.5,
            post.y,
            post.z,
        ]);
    });

    it("rings the held bells with the Deep's bots away from every post", async () => {
        const night = await openPineBench({
            pine: 1,
            deep: 1,
            sieges: 1,
            fixtures: false,
            plantHomes: true,
            waitForPosts: 1,
        });
        joinBot(night, 1, [10, 0]);
        joinBot(night, 2, [-40, 0]);
        const { character } = joinBot(night, 3, [12, 0]);
        night.step(0.5);
        const home = night.world
            .queryFirst(createQuery(LanternTrait))
            ?.get(TransformTrait)?.position;
        if (!home) throw new Error("No home planted.");
        teleport(requireAuthority(night.world), character, {
            position: { x: home.x + 1.5, y: home.y, z: home.z },
            keepVelocity: false,
        });
        night.step(1);
        const pine = findPineSiege(night.world);
        const record = pine?.get(SiegeTrait);
        if (!pine || !record) throw new Error("No Pine's event.");
        setTrait(requireAuthority(night.world), pine, SiegeTrait, {
            ...record,
            stageEndAtSeconds:
                readGameSeconds(night.world) + bellLeadSeconds + 0.5,
        });
        night.step(1);
        expect(readHomeSieges(night)).toHaveLength(1);
    });

    it("walks a bot of the Pine's into the plaza's ward, each at its own spot, and enrols it nowhere", async () => {
        vi.stubEnv("BENCH_PINE", "2");
        const night = await openPineBench({ sieges: 0 }, [[30, 30]]);
        const turns = [1, 2].map((number): CharacterBotTurn => {
            const { player, character } = joinBot(night, number, [-30, 0]);
            return {
                world: night.world,
                player,
                controlled: [character],
                character,
                input: { set: () => undefined },
                send: () => {
                    throw new Error("A bot of the Pine's sends nothing.");
                },
                moveSeconds: 0.05,
            };
        });
        night.step(0.1);
        const spots = turns.map((turn) => bot.destination?.(turn));
        const { pine } = gameValley;
        for (const spot of spots) {
            if (!spot) throw new Error("No spot.");
            expect(
                measureLength(spot[0] - pine.x, spot[2] - pine.z),
            ).toBeLessThan(pineWard.radius.start);
        }
        expect(spots[0]).not.toEqual(spots[1]);
        for (const turn of turns) bot.play?.(turn);
        //  With one bot at the Pine, Bot 2 walks to the lantern's post.
        vi.stubEnv("BENCH_PINE", "1");
        expect(bot.destination?.(turns[1])).not.toEqual(spots[1]);
    });

    //  A room's spread or builder walks every bot to a home of its own
    //  over the Pine's walk, so the refusal comes on the first move.
    it("refuses its bots on their first move in a room whose bots spread or build", async () => {
        const night = await openPineBench({ sieges: 0 });
        const { player, character } = joinBot(night, 1, [10, 0]);
        const turn: CharacterBotTurn = {
            world: night.world,
            player,
            controlled: [character],
            character,
            input: { set: () => undefined },
            send: () => undefined,
            moveSeconds: 0.05,
        };
        vi.stubEnv("BENCH_PINE", "40");
        vi.stubEnv("BOT_SPREAD", '{"map":"valley"}');
        expect(() => bot.play?.(turn)).toThrow("drop BOT_SPREAD");
        vi.stubEnv("BOT_SPREAD", "");
        vi.stubEnv("BOT_BUILD", '{"plant":{"command":"lanterns.plant"}}');
        expect(() => bot.play?.(turn)).toThrow("drop BOT_SPREAD");
        vi.stubEnv("BOT_BUILD", "");
        vi.stubEnv("BOT_PLACES", "[[500,500]]");
        expect(() => bot.play?.(turn)).toThrow("drop BOT_SPREAD");
    });

    //  A bot's world mounts no scene, so it holds no ground to read.
    it("stands a bot of the Pine's on the map's ground in a world with none", async () => {
        vi.stubEnv("BENCH_PINE", "1");
        const world = createGameWorld(game);
        onTestFinished(() => world.destroy());
        const character = spawnBareCharacter(world, {
            position: new Vector3(0, 6, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        const player = addPlayer(world, {
            name: "Bot 1",
            account: "bot-1",
            controlled: character,
        });
        const spot = bot.destination?.({
            world,
            player,
            controlled: [character],
            character,
            input: { set: () => undefined },
            send: () => undefined,
            moveSeconds: 0.05,
        });
        if (!spot) throw new Error("No spot.");
        const surface = createGroundSurface(
            requireHeightfieldMap(await loadMap(gameMap), gameMap),
        );
        expect(spot[1]).toBeCloseTo(
            surface.readHeightAt({ x: spot[0], z: spot[2] }),
        );
    });

    // The first bot stands beside the Warden for its slam.
    it("gives the Warden a slam target at the tree during the boss bench", () => {
        vi.stubEnv("BENCH_PINE", "1");
        const world = createGameWorld(game);
        onTestFinished(() => world.destroy());
        const character = spawnBareCharacter(world, {
            position: new Vector3(0, 6, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        const player = addPlayer(world, {
            name: "Bot 1",
            account: "bot-1",
            controlled: character,
        });
        const fromPine = () => {
            const spot = bot.destination?.({
                world,
                player,
                controlled: [character],
                character,
                input: { set: () => undefined },
                send: () => undefined,
                moveSeconds: 0.05,
            });
            if (!spot) throw new Error("No spot.");
            const { pine } = gameValley;
            return Math.hypot(spot[0] - pine.x, spot[2] - pine.z);
        };
        expect(fromPine()).toBeLessThan(pineWard.radius.start);
        vi.stubEnv("BENCH_PINE_BOSS", "1");
        const feet = readPineFightPlaces(world).boss;
        const { pine } = gameValley;
        const bossDistance = Math.hypot(feet.x - pine.x, feet.z - pine.z);
        expect(Math.abs(fromPine() - bossDistance)).toBeLessThan(
            pineBossBlow.reach,
        );
    });

    //  On a running clock the bell's window closes in the Pine's gather.
    it("throws where the bells would wait for the Pine past the bell's window", async () => {
        const night = await openNight({
            second: nightStart + bellWindowSeconds - 12,
            lanterns: [],
            pine: true,
            map: "forest-edge",
            plugins: [nightBench({ pine: 1, sieges: 1, fixtures: false })],
        });
        joinBot(night, 1, [10, 0]);
        night.step(1);
        expect(findPineSiege(night.world)).toBeDefined();
        night.step(3);
        //  It throws as the window closes on the bells it holds.
        expect(() => night.step(12)).toThrow(/ROOM_HOLD_HOUR/);
    });

    it("throws where the bell's window closes before the homes rung first all run", async () => {
        const night = await openNight({
            second: nightStart + bellWindowSeconds - 12,
            lanterns: [],
            pine: true,
            map: "forest-edge",
            plugins: [
                nightBench({
                    pine: 1,
                    sieges: 1,
                    fixtures: false,
                    homesFirst: true,
                }),
            ],
        });
        joinBot(night, 1, [10, 0]);
        night.step(1);
        //  No home stands, so the Pine waits and the window closes on it.
        expect(findPineSiege(night.world)).toBeUndefined();
        expect(() => night.step(15)).toThrow(
            /BENCH_HOMES_FIRST.*ROOM_HOLD_HOUR/,
        );
    });

    it("throws where the clock leaves the bell's window while a post is unmanned", async () => {
        const night = await openPineBench({
            pine: 1,
            sieges: 1,
            fixtures: false,
            plantHomes: true,
            waitForPosts: 1,
        });
        joinBot(night, 1, [10, 0]);
        joinBot(night, 2, [-40, 0]);
        night.step(1);
        expect(findPineSiege(night.world)).toBeDefined();
        night.moveClock(nightStart + bellWindowSeconds + 5);
        expect(() => night.step(1)).toThrow(/ROOM_HOLD_HOUR/);
    });

    //  The performance thread's read of the Pine at its heaviest: its boss
    //  at launch counts with its kneels' half waves standing together.
    it("takes the bench's Pine to its last round once its crowd has joined, for that crowd, and reads the load on a slam's step", async () => {
        const night = await openPineBench({
            pine: 2,
            sieges: 0,
            pineBoss: true,
        });
        //  Just past the ward, where the boss's bots stand, spared as the
        //  room's ROOM_INVULNERABLE spares them.
        const out = pineWard.radius.start + 4;
        const bots: ReturnType<typeof joinBot>[] = [];
        const spare = (joined: ReturnType<typeof joinBot>) => {
            addTrait(
                requireAuthority(night.world),
                joined.character,
                InvulnerableTrait,
            );
            bots.push(joined);
        };
        spare(joinBot(night, 1, [out, 0]));
        expect(timeline.measures?.pineBoss?.read(night.world)).toBe(0);
        //  One of its two bots: the event runs, and the Warden waits.
        night.step(3);
        expect(findPineSiege(night.world)).toBeDefined();
        expect(findPineBoss(night.world)).toBeUndefined();
        spare(joinBot(night, 2, [-out, 0]));
        for (let tick = 0; tick < 60 && !findPineBoss(night.world); tick++)
            night.step(0.25);
        const siege = findPineSiege(night.world);
        const boss = findPineBoss(night.world);
        if (!siege || !boss) throw new Error("The Warden never came out.");
        expect(siege.get(PineEventTrait)?.wavesDone).toBe(3);
        expect(timeline.measures?.pineBoss?.read(night.world)).toBe(1);
        //  The last round's first wave opens on its own clock, for the
        //  whole crowd the bench marked active.
        night.step(pineWard.gapSeconds.start + 1);
        expect(siege.get(SiegeTrait)).toMatchObject({
            stage: SiegeStage.Wave,
            wave: 4,
            defenders: 2,
        });
        // Stand both bots within slam reach on the open side of the tree,
        // as the bench's formation does.
        const { pine } = gameValley;
        const stands = boss.get(TransformTrait)?.position;
        if (!stands) throw new Error("The Warden stands nowhere.");
        const bearing = Math.atan2(stands.z - pine.z, stands.x - pine.x);
        const nearBoss = Math.hypot(stands.x - pine.x, stands.z - pine.z) + 2;
        bots.forEach(({ character }, index) => {
            const angle = bearing + (index === 0 ? 0.1 : -0.1);
            teleport(requireAuthority(night.world), character, {
                position: groundAt(
                    night,
                    pine.x + nearBoss * Math.cos(angle),
                    pine.z + nearBoss * Math.sin(angle),
                ),
            });
        });
        //  It slams them with the wave's creatures about, and the load is
        //  read on that step.
        for (
            let tick = 0;
            tick < 120 && readMeasure(night, "pineSlams") === 0;
            tick++
        )
            night.step(0.25);
        expect(readMeasure(night, "pineSlams")).toBeGreaterThan(0);
        expect(readMeasure(night, "pineSlamCreatures")).toBeGreaterThan(1);
        //  Two bots' wave stands far short of the cap.
        expect(readMeasure(night, "pineSlamsAtLoad")).toBe(0);
        //  The bench kneels nothing: the round runs as the players' does.
        expect(timeline.measures?.pineBossKneels?.read(night.world)).toBe(0);
        expect(boss.get(HealthTrait)?.current).toBeGreaterThan(0);
    }, 120_000);

    it("leaves out of a slam's count a creature killed on its step", async () => {
        const night = await openPineBench({ pine: 1, sieges: 0 });
        joinBot(night, 1, [10, 0]);
        night.step(3);
        const siege = findPineSiege(night.world);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No event.");
        const authority = requireAuthority(night.world);
        setTrait(authority, siege, SiegeTrait, {
            ...record,
            stageEndAtSeconds: readGameSeconds(night.world),
        });
        const creatures = () =>
            night.world
                .query(createQuery(SiegeShadeTrait))
                .filter((each) => each.get(SiegeShadeTrait)?.siege === siege);
        for (let tick = 0; tick < 40 && creatures().length < 2; tick++)
            night.step(0.25);
        const standing = countLivePine(night.world, siege);
        expect(standing).toBe(creatures().length);
        expect(standing).toBeGreaterThan(1);
        //  Down, and not yet taken away.
        dealDamage(authority, creatures()[0], { amount: 100_000 });
        expect(creatures()).toHaveLength(standing);
        expect(countLivePine(night.world, siege)).toBe(standing - 1);
    });

    it("counts a slam at load with a brand in flight and three quarters of the Pine's cap standing", () => {
        expect(isSlamAtLoad({ creatures: 24, brands: 1, cap: 32 })).toBe(true);
        expect(isSlamAtLoad({ creatures: 23, brands: 1, cap: 32 })).toBe(false);
        expect(isSlamAtLoad({ creatures: 32, brands: 0, cap: 32 })).toBe(false);
    });

    it("leaves the Pine's waves to the game without the boss's setting", async () => {
        const night = await openPineBench({ pine: 1, sieges: 0 });
        joinBot(night, 1, [10, 0]);
        night.step(3);
        expect(findPineSiege(night.world)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
        expect(findPineBoss(night.world)).toBeUndefined();
    });

    //  A fleet row of the opening round runs the room itself, so the room's
    //  bench carries the knob onto each event it rings, before its first
    //  wave fixes the opening.
    it("puts the room's Pine knobs on each event it rings, before the first wave", async () => {
        const night = await openPineBench({
            pine: 2,
            sieges: 0,
            pineKnobs: {
                openingPerPlayers: 4,
                openingMost: 8,
                commonsMost: 24,
                streamFireSeconds: 4.5,
            },
        });
        joinBot(night, 1, [10, 0]);
        night.step(1);
        const siege = findPineSiege(night.world);
        expect(siege?.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);
        expect(siege?.get(PineKnobsTrait)).toMatchObject({
            openingPerPlayers: 4,
            openingMost: 8,
            commonsMost: 24,
            streamFireSeconds: 4.5,
        });
    });

    it("reads the Pine's knob settings in their ranges beside BENCH_PINE, and refuses them otherwise", () => {
        vi.stubEnv("BENCH_PINE", "100");
        vi.stubEnv("BENCH_PINE_OPENING_MOST", "8");
        vi.stubEnv("BENCH_PINE_COMMONS_MOST", "24");
        vi.stubEnv("BENCH_PINE_STREAM_FIRE", "4.5");
        expect(readSiegeBench()?.pineKnobs).toEqual({
            openingMost: 8,
            commonsMost: 24,
            streamFireSeconds: 4.5,
        });
        vi.stubEnv("BENCH_PINE_COMMONS_MOST", "200");
        expect(() => readSiegeBench()).toThrow(/BENCH_PINE_COMMONS_MOST=24/);
        vi.stubEnv("BENCH_PINE_COMMONS_MOST", "24");
        vi.stubEnv("BENCH_PINE_STREAM_FIRE", "9");
        expect(() => readSiegeBench()).toThrow(/BENCH_PINE_STREAM_FIRE=4/);
        vi.unstubAllEnvs();
        vi.stubEnv("BENCH_PINE", "100");
        vi.stubEnv("BENCH_PINE_OPENING", "4");
        expect(readSiegeBench()?.pineKnobs).toEqual({ openingPerPlayers: 4 });
        vi.stubEnv("BENCH_PINE_OPENING", "9");
        expect(() => readSiegeBench()).toThrow(/BENCH_PINE_OPENING=4/);
        vi.stubEnv("BENCH_PINE_OPENING", "2.5");
        expect(() => readSiegeBench()).toThrow(/BENCH_PINE_OPENING=4/);
        vi.unstubAllEnvs();
        vi.stubEnv("BENCH_PINE_OPENING", "4");
        expect(() => readSiegeBench()).toThrow(/name BENCH_PINE too/);
    });
    it("reads the boss's setting as 1 beside BENCH_PINE, and refuses it alone or as anything else", () => {
        vi.stubEnv("BENCH_PINE", "40");
        vi.stubEnv("BENCH_PINE_BOSS", "1");
        expect(readSiegeBench()?.pineBoss).toBe(true);
        vi.stubEnv("BENCH_PINE_BOSS", "2");
        expect(() => readSiegeBench()).toThrow(/BENCH_PINE_BOSS=1/);
        vi.unstubAllEnvs();
        vi.stubEnv("BENCH_PINE_BOSS", "1");
        expect(() => readSiegeBench()).toThrow(/name BENCH_PINE too/);
    });
});
