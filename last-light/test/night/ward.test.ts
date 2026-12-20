// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Material } from "../../src/gathering/kinds";
import { readCommonQuarry } from "../../src/night/beat";
import { Vector3 } from "three";
import {
    AbilityProjectileTrait,
    CastingTrait,
} from "@spawnite/engine/abilities";
import {
    ChaseTrait,
    ChaseSlotTrait,
    CommandStatus,
    createQuery,
    destroy,
    dealDamage,
    findCharacter,
    findCommandResult,
    HealthTrait,
    measureLength,
    readGameSeconds,
    readGameSecondsAfter,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    StatsTrait,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
    type HitContext,
    type PlayerEntity,
    stepUntil,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import {
    bellWindowSeconds,
    cycleSeconds,
    dawnSeconds,
    duskSeconds,
    nightSeconds,
    readWardClock,
    readCycleClock,
} from "../../src/night/clock";
import {
    LanternTrait,
    readLanternLights as readLanternRecords,
    readLightRadius,
    readTankSeconds,
} from "../../src/lantern/lantern";
import { gameHitRule } from "../../src/rules/hitRule";
import { rosterHitRule } from "../../src/night/roster";
import { WardRefusal } from "../../src/night/wardRule";
import { readLanternLights } from "../../src/night/lanterns";
import { readClaimLights } from "../../src/pvp/light";
import { BiteKind, gatherWards, tendCreatures } from "../../src/night/siege";
import { markWave } from "../../src/night/activity";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { ashenKinds, ShadeKind, ShadeTrait } from "../../src/night/shades";
import {
    ownNight,
    readSealedAccounts,
    readWaveOpensAt,
    SiegeRosterTrait,
    SiegeLoss,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
    columnLeaveSeconds,
    endSiege,
    flaresPerNight,
    fuelPauseSeconds,
} from "../../src/night/siege";
import {
    bellLeadSeconds,
    heldSettleSeconds,
    blowDamage,
    blowSeconds,
    heavyWardBlow,
    heavyWardReach,
    homeGapSeconds,
    nightBackstopSeconds,
    hunterUnreachableSeconds,
    readAshenHealth,
    readFullFlame,
} from "../../src/night/table";
import {
    blowLeverStat,
    homeThrowerBrand,
    throwerBrand,
} from "../../src/night/claw";
import { giveMaterials } from "./saveFixture";
import {
    openNight,
    quickenReleases,
    stepPastReady,
    type NightScene,
} from "./scene";
import { throwTestFlare } from "./throwTestFlare";
import { readRiseCost } from "../../src/gathering/resources";
import { Spark } from "../../src/lantern/sparks";
import { roadPosts, type RoadPostSite } from "../../src/landmarks/sites";
import { writeStart } from "./startNight";
import { stepToFirstWave } from "./wardNight";
import { nightCardLeadSeconds } from "../../src/night/nightCard";

//  The home night's flame, bell, waves, hunters and elite creatures.

//  The cases stand level-1 homes 50 m apart on the meadow, placed for a
//  12 m light, and a hunter's climb is timed on it. They test the ward,
//  which no light's size changes, so the level-1 light stays 12 m here.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  These cases run on the engine's 100 m meadow, whose valley has the Pine
//  at its middle.
vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const nightStart = cycleSeconds - nightSeconds;
const duskStart = nightStart - duskSeconds;
const sieges = createQuery(SiegeTrait);
const lanterns = createQuery(LanternTrait);
const creatures = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);

/** A player whose character stands at `x`, `z`, as a room joins one. */
function joinPlayer(night: NightScene, name: string, x: number, z = 0) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, z),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
}

type Order = "ring" | "enrol";

/** `player` asks the night for `order` and answers the night's answer. */
function ask(night: NightScene, player: Entity, order: Order) {
    const authority = requireAuthority(night.world);
    const sent =
        order === "ring"
            ? writeStart(night.world, player)
            : writeCommand(authority, player, {
                  command: nightPlugin.commands[order],
                  payload: {},
              });
    night.step(1 / 60);
    return findCommandResult(night.world, player, sent);
}

/** `ringer` opens the scene's lantern's night, each of `helpers` asks
 *  onto its card, and `ringer` rings: the list the bell fixes. */
function ringWith(night: NightScene, ringer: Entity, helpers: Entity[]) {
    const lantern = night.world.queryFirst(lanterns);
    if (!lantern) throw new Error("No lantern.");
    writeCommand(requireAuthority(night.world), ringer, {
        command: nightPlugin.commands.openNight,
        payload: { lantern, isOpen: true },
    });
    night.step(1 / 60);
    for (const helper of helpers)
        expect(ask(night, helper, "enrol")?.status).toBe(
            CommandStatus.Accepted,
        );
    return ask(night, ringer, "ring");
}

const readSiege = (night: NightScene) =>
    night.world.queryFirst(sieges)?.get(SiegeTrait);

const readEmptyAt = (night: NightScene) =>
    night.world.queryFirst(lanterns)?.get(LanternTrait)?.emptyAtSeconds ?? 0;

/** Kills every creature of the night. */
function killAll(night: NightScene) {
    for (const creature of night.world.query(creatures))
        dealDamage(requireAuthority(night.world), creature, { amount: 1000 });
    night.step(1 / 60);
}

/** Sets the running siege's flame to `flame` points. */
function setFlame(night: NightScene, flame: number) {
    const siege = night.world.queryFirst(sieges);
    const record = siege?.get(SiegeTrait);
    if (!siege || !record) throw new Error("No siege.");
    setTrait(requireAuthority(night.world), siege, SiegeTrait, {
        ...record,
        flame,
    });
}

/** Steps second by second, killing every creature, until `isThere`. */
function fightUntil(
    night: NightScene,
    isThere: (siege: NonNullable<ReturnType<typeof readSiege>>) => boolean,
) {
    for (let second = 0; second < 180; second++) {
        const siege = readSiege(night);
        if (siege && isThere(siege)) return;
        killAll(night);
        night.step(1);
    }
    throw new Error("The night never got there.");
}

describe("the ward's flame", () => {
    it.each([1, 2, 4, 8])(
        "burns 100 x S(n), unrounded, for %i defenders listed at the bell",
        async (defenders) => {
            const night = await openNight({ second: nightStart + 1 });
            //  On a ring 2 m out, inside the circle, where each asks.
            const players = Array.from({ length: defenders }, (_, index) => {
                const angle = (index / defenders) * Math.PI * 2;
                return joinPlayer(
                    night,
                    `p${index}`,
                    2 * Math.cos(angle),
                    2 * Math.sin(angle),
                );
            });
            ringWith(night, players[0], players.slice(1));
            stepPastReady(night);
            expect(readSiege(night)).toMatchObject({
                stage: SiegeStage.Wave,
                defenders,
                fullFlame: readFullFlame(defenders),
                flame: readFullFlame(defenders),
            });
        },
        20_000,
    );

    it("keeps the list's full flame and its share at every wave, an idle member counted", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 1);
        const ben = joinPlayer(night, "ben", 2);
        ringWith(night, ada, [ben]);
        stepPastReady(night);
        expect(readSiege(night)?.fullFlame).toBe(readFullFlame(2));
        fightUntil(night, (siege) => siege.stage === SiegeStage.Gap);
        //  Set the half-full flame after the wave collects its embers.
        setFlame(night, readFullFlame(2) / 2);
        night.step(homeGapSeconds);
        expect(readSiege(night)).toMatchObject({
            wave: 2,
            defenders: 2,
            fullFlame: readFullFlame(2),
            flame: readFullFlame(2) / 2,
        });
    }, 60_000);
});

describe("the ward's bell", () => {
    //  The cases that step the bell's lead or more: 14 to 26 s at a load
    //  of 45 to 69 (2026-11-19), on a 30 s lead, so more than twice that.
    const leadTimeout = 60_000;

    it("rings through the dusk and the night's first 120 s", () => {
        const dusk = readWardClock(readCycleClock(duskStart + 1));
        expect(dusk).toMatchObject({
            isBellOpen: true,
            bellSecondsLeft: duskSeconds - 1 + bellWindowSeconds,
        });
        expect(readWardClock(readCycleClock(nightStart + 100))).toMatchObject({
            isBellOpen: true,
            bellSecondsLeft: bellWindowSeconds - 100,
        });
        expect(
            readWardClock(readCycleClock(nightStart + bellWindowSeconds))
                .isBellOpen,
        ).toBe(false);
        expect(readWardClock(readCycleClock(duskStart - 1)).isBellOpen).toBe(
            false,
        );
    });

    it(
        "is rung in the world's dusk on its own dusk, its first wave the bell's lead after the ring and not at the world's nightfall",
        async () => {
            const night = await openNight({
                second: nightStart - 60,
                level: 3,
                sparks: [Spark.BandOne],
            });
            const ada = joinPlayer(night, "ada", 2);
            giveMaterials(night.world, ada, readRiseCost(4));
            expect(ask(night, ada, "ring")?.status).toBe(
                CommandStatus.Accepted,
            );
            expect(readSiege(night)).toMatchObject({
                night: ownNight,
                stage: SiegeStage.Ready,
                level: 4,
            });
            //  The line counts the bell's lead, which the wave's call
            //  sounds 5 s before.
            night.step(1);
            const record = readSiege(night);
            if (!record) throw new Error("No siege.");
            expect(
                readWaveOpensAt(night.world, record) -
                    readGameSecondsAfter(night.world, 0),
            ).toBeCloseTo(bellLeadSeconds - 1 - 2 / 60, 0);
            night.step(bellLeadSeconds - 3);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
            night.step(3);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
        },
        leadTimeout,
    );

    it(
        "files a dusk bell's siege under its own night: a helper on its card is listed, and a second ring while it runs is refused",
        async () => {
            //  Rung in the world's dusk, a second earlier than the bell's
            //  lead before the nightfall: its own lead opens the wave.
            const night = await openNight({
                second: nightStart - (bellLeadSeconds + 1),
                level: 3,
                sparks: [Spark.BandOne],
            });
            const ada = joinPlayer(night, "ada", 2);
            const ben = joinPlayer(night, "ben", 1);
            //  The rise's cost twice: the first ring stakes one.
            giveMaterials(night.world, ada, readRiseCost(4));
            giveMaterials(night.world, ada, readRiseCost(4));
            ringWith(night, ada, [ben]);
            expect(readSealedAccounts(night.world.queryFirst(sieges)!)).toEqual(
                ["ada", "ben"],
            );
            night.step(bellLeadSeconds + 2);
            expect(readSiege(night)).toMatchObject({
                stage: SiegeStage.Wave,
                night: ownNight,
            });
            expect(ask(night, ada, "ring")).toMatchObject({
                status: CommandStatus.Refused,
                reason: "fought",
            });
            expect(night.world.query(sieges)).toHaveLength(1);
            expect(readSiege(night)?.flares).toBe(flaresPerNight);
        },
        leadTimeout,
    );

    it(
        "opens the first wave 9 s after a ring less than 9 s before the nightfall",
        async () => {
            const night = await openNight({
                second: nightStart - 5,
                level: 3,
                sparks: [Spark.BandOne],
            });
            const ada = joinPlayer(night, "ada", 2);
            giveMaterials(night.world, ada, readRiseCost(4));
            ask(night, ada, "ring");
            expect(readSiege(night)?.level).toBe(4);
            //  The design's 9 s, so a changed lead fails here.
            expect(bellLeadSeconds).toBe(9);
            night.step(bellLeadSeconds - 1);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
            night.step(2);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
        },
        leadTimeout,
    );

    it.each([1, 2] as const)(
        "brings its own dusk at any hour for the night from level %i, its first wave after the bell's lead, the first night's card's 19.5 s while a defender has not seen it",
        async (level) => {
            const lead = level === 1 ? nightCardLeadSeconds : bellLeadSeconds;
            const night = await openNight({ second: dawnSeconds + 60, level });
            const ada = joinPlayer(night, "ada", 2);
            giveMaterials(night.world, ada, readRiseCost(level + 1));
            ask(night, ada, "ring");
            expect(readSiege(night)).toMatchObject({
                night: ownNight,
                stage: SiegeStage.Ready,
                level: level + 1,
            });
            expect(bellLeadSeconds).toBe(9);
            night.step(lead - 1);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
            night.step(2);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
        },
        leadTimeout,
    );

    it("rings the first bell by day with no piece built: only its own rules refuse it", async () => {
        const night = await openNight({ second: dawnSeconds + 60 });
        const ada = joinPlayer(night, "ada", 2);
        expect(night.world.query(createQuery(PieceTrait))).toHaveLength(0);
        expect(ask(night, ada, "ring")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readSiege(night)).toMatchObject({
            night: ownNight,
            level: 2,
        });
    }, 20_000);

    it("rings the night to level 4 by day, on its own dusk", async () => {
        const night = await openNight({
            second: dawnSeconds + 60,
            level: 3,
            sparks: [Spark.BandOne],
        });
        const ada = joinPlayer(night, "ada", 2);
        giveMaterials(night.world, ada, readRiseCost(4));
        expect(ask(night, ada, "ring")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readSiege(night)).toMatchObject({ night: ownNight, level: 4 });
    });

    it("rings a level-2 replay by day, on its own dusk like a rise", async () => {
        const night = await openNight({ second: dawnSeconds + 60, level: 2 });
        const ada = joinPlayer(night, "ada", 2);
        //  One ember short of the rise to 3, so the bell calls a replay.
        const stake = readRiseCost(3);
        giveMaterials(night.world, ada, {
            ...stake,
            ember: (stake.ember ?? 0) - 1,
        });
        expect(ask(night, ada, "ring")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readSiege(night)).toMatchObject({ night: ownNight, level: 2 });
    });
});

describe("the ward's waves and end", () => {
    it("opens the next wave 12 s after a wave's last creature falls", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        quickenReleases(night);
        ask(night, ada, "ring");
        stepPastReady(night);
        tickUntil(night, 30, () => {
            if (readSiege(night)?.stage === SiegeStage.Gap) return true;
            for (const creature of readCreatures(night))
                dealDamage(requireAuthority(night.world), creature, {
                    amount: 1000,
                });
            return false;
        });
        night.step(homeGapSeconds - 1);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Gap);
        night.step(1.5);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Wave,
            wave: 2,
        });
    }, 60_000);

    it("runs on past its own night's length with the flame standing: a home night is held only when its last wave falls", async () => {
        const night = await openNight({ second: nightStart + 1, level: 2 });
        const ada = joinPlayer(night, "ada", 2);
        ask(night, ada, "ring");
        stepPastReady(night);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
        //  Past its own night's length, the flame held up through it.
        const duskAt = readSiege(night)?.duskAtSeconds ?? 0;
        night.jumpUnix(
            duskAt + nightSeconds + 1 - readUnixSeconds(night.world),
        );
        const siege = night.world.queryFirst(sieges);
        for (let tick = 0; tick < 120; tick++) {
            const record = siege?.get(SiegeTrait);
            if (!siege || record?.stage !== SiegeStage.Wave) break;
            setFlame(night, record.fullFlame);
            night.step(1 / 60);
        }
        expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
        expect(night.world.queryFirst(lanterns)).toBeDefined();
    }, 20_000);

    it("is lost when the flame reaches nothing", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        ask(night, ada, "ring");
        stepPastReady(night);
        setFlame(night, 0);
        night.step(1 / 60);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Lost);
    }, 20_000);
});

describe("the bell after a lost night", () => {
    it("rings again only once the lost night's column has drawn back, so each arrival plays whole on clean ground", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        ask(night, ada, "ring");
        stepPastReady(night);
        setFlame(night, 0);
        for (let tick = 0; tick < 60 && !readSiege(night)?.isSettled; tick++)
            night.step(1 / 60);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Lost);
        expect(readSiege(night)?.isSettled).toBe(true);
        //  Settled, its column still draws back: the bell waits.
        expect(ask(night, ada, "ring")).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-now",
        });
        expect(readSiege(night)?.stage).toBe(SiegeStage.Lost);
        night.jumpUnix(columnLeaveSeconds);
        night.step(1 / 60);
        expect(ask(night, ada, "ring")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
    }, 20_000);
});

describe("the tank during a ward night", () => {
    it("holds its fuel from the bell to the night's end: the stamp moves later by the night's length", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        const before = readEmptyAt(night);
        const rungAt = readUnixSeconds(night.world);
        ask(night, ada, "ring");
        //  The bell holds the clock: the stamp stands, and the hold is the
        //  bell's moment.
        expect(readEmptyAt(night)).toBe(before);
        expect(
            night.world.queryFirst(lanterns)?.get(LanternTrait)
                ?.pausedAtSeconds,
        ).toBe(rungAt);
        //  The longest hold runs past the backstop by a last wave's settle
        //  and its bodies' fall.
        expect(fuelPauseSeconds).toBeGreaterThan(
            nightBackstopSeconds + heldSettleSeconds,
        );
        //  A minute and a half of the Unix clock in the wait, so the stamp
        //  reads the whole time from the bell, not the second stepped.
        night.jumpUnix(90);
        stepPastReady(night);
        setFlame(night, 0);
        night.step(1 / 60);
        const length = readUnixSeconds(night.world) - rungAt;
        expect(readSiege(night)?.isSettled).toBe(true);
        expect(readEmptyAt(night)).toBeCloseTo(before + length, 1);
        expect(
            night.world.queryFirst(lanterns)?.get(LanternTrait)
                ?.pausedAtSeconds,
        ).toBe(-1);
    }, 20_000);

    it("credits the tank to the night's end, not to a stalled step that settles it later", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        const before = readEmptyAt(night);
        const rungAt = readUnixSeconds(night.world);
        ask(night, ada, "ring");
        night.jumpUnix(60);
        stepPastReady(night);
        //  The night ends on one step, and a stalled room's next step,
        //  40 s of the Unix clock on, settles it.
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                const siege = step.world.queryFirst(sieges);
                if (siege) endSiege(step, siege, SiegeStage.Lost);
            },
        );
        const endedAt = readSiege(night)?.endedAtSeconds ?? NaN;
        night.jumpUnix(40);
        night.step(1 / 60);
        expect(
            night.world.queryFirst(lanterns)?.get(LanternTrait)
                ?.pausedAtSeconds,
        ).toBe(-1);
        expect(readEmptyAt(night)).toBeCloseTo(before + endedAt - rungAt, 1);
    }, 20_000);

    it("credits a held night's tank at most 40 minutes 30 s, however long a stalled room held it", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        const before = readEmptyAt(night);
        const rungAt = readUnixSeconds(night.world);
        ask(night, ada, "ring");
        stepPastReady(night);
        //  Held, its end stamped 3,000 s after the bell, as a room that
        //  stalled through the night's last settle stamps it.
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                const siege = step.world.queryFirst(sieges);
                if (!siege) return;
                endSiege(step, siege, SiegeStage.Held);
                setTrait(step, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    endedAtSeconds: rungAt + 3_000,
                });
            },
        );
        night.step(1 / 60);
        expect(readEmptyAt(night)).toBeCloseTo(before + 2_430, 0);
    }, 20_000);

    it("spares a running night's hold however its lantern is written, and lets go of one whose siege went unsettled", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        const lantern = night.world.queryFirst(lanterns);
        if (!lantern) throw new Error("No lantern.");
        ask(night, ada, "ring");
        stepPastReady(night);
        const pausedAt = lantern.get(LanternTrait)?.pausedAtSeconds ?? -1;
        expect(pausedAt).toBeGreaterThanOrEqual(0);
        //  A write to the lantern mid-night, as a feed makes one.
        setTrait(requireAuthority(night.world), lantern, LanternTrait, {
            emptyAtSeconds:
                (lantern.get(LanternTrait)?.emptyAtSeconds ?? 0) + 60,
        });
        night.step(1);
        expect(lantern.get(LanternTrait)?.pausedAtSeconds).toBe(pausedAt);
        //  The siege taken away with its night unsettled, as a playtest's
        //  reset does: the next step lets the clock run.
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege.");
        destroy(requireAuthority(night.world), siege);
        night.step(1 / 60);
        expect(lantern.get(LanternTrait)?.pausedAtSeconds).toBe(-1);
    }, 20_000);

    it.each([1, 2])(
        "lets go of an unsettled siege's hold when %i other sieges start on the step it goes",
        async (started) => {
            const night = await openNight({ second: nightStart + 1 });
            const ada = joinPlayer(night, "ada", 2);
            const lantern = night.world.queryFirst(lanterns);
            if (!lantern) throw new Error("No lantern.");
            ask(night, ada, "ring");
            stepPastReady(night);
            night.step(1);
            expect(
                lantern.get(LanternTrait)?.pausedAtSeconds,
            ).toBeGreaterThanOrEqual(0);
            //  The siege taken away as other homes' sieges start, so the
            //  room's count of sieges holds or grows.
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => {
                    const siege = step.world.queryFirst(sieges);
                    if (!siege) return;
                    destroy(step, siege);
                    for (let index = 0; index < started; index++) {
                        spawn(step, {
                            position: [0, 0, 0],
                            traits: [
                                SiegeTrait({
                                    stage: SiegeStage.Lost,
                                    isSettled: true,
                                }),
                                SiegeRosterTrait(),
                            ],
                        });
                    }
                },
            );
            night.step(1 / 60);
            expect(lantern.get(LanternTrait)?.pausedAtSeconds).toBe(-1);
        },
        20_000,
    );

    it("lets the clock run again for a lantern a restart left held with no night, crediting the time held up to the backstop", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const lantern = night.world.queryFirst(lanterns);
        if (!lantern) throw new Error("No lantern.");
        const now = readUnixSeconds(night.world);
        const before = readEmptyAt(night);
        //  Saved mid-night 100 s after its bell, its night gone with the
        //  room.
        setTrait(requireAuthority(night.world), lantern, LanternTrait, {
            pausedAtSeconds: now - 100,
        });
        night.step(1 / 60);
        expect(lantern.get(LanternTrait)?.pausedAtSeconds).toBe(-1);
        expect(readEmptyAt(night)).toBeCloseTo(before + 100, 1);
    }, 20_000);

    it("reads a lantern a restart left held as its fuel stands on the room's first step, so a tank spent past the backstop rings no bell", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        const lantern = night.world.queryFirst(lanterns);
        if (!lantern) throw new Error("No lantern.");
        //  One second of fuel at a bell 40:01 ago: the backstop's credit
        //  leaves it dry now.
        const now = readUnixSeconds(night.world);
        const pausedAt = now - nightBackstopSeconds - 1;
        setTrait(requireAuthority(night.world), lantern, LanternTrait, {
            emptyAtSeconds: pausedAt + 1,
            pausedAtSeconds: pausedAt,
        });
        expect(ask(night, ada, "ring")).toMatchObject({
            status: CommandStatus.Refused,
            reason: "no-lantern",
        });
        expect(readSiege(night)).toBeUndefined();
    }, 20_000);

    it("keeps a nearly empty lantern lit through a home night that runs past half an hour", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        //  Ten seconds of fuel left at the bell.
        const lantern = night.world.queryFirst(lanterns);
        if (!lantern) throw new Error("No lantern.");
        setTrait(requireAuthority(night.world), lantern, LanternTrait, {
            emptyAtSeconds: readUnixSeconds(night.world) + 10,
        });
        ask(night, ada, "ring");
        stepPastReady(night);
        //  The fight runs on, its flame held up, a minute short of the
        //  backstop.
        const rungAt = readSiege(night)?.rungAtSeconds ?? 0;
        night.jumpUnix(
            rungAt + nightBackstopSeconds - 60 - readUnixSeconds(night.world),
        );
        setFlame(night, readSiege(night)?.fullFlame ?? 0);
        night.step(1);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Wave);
        expect(readLanternRecords(night.world)[0].isLit).toBe(true);
    }, 20_000);

    it("fills the tank whole on a held rise, after the night's hold ends", async () => {
        //  The rise to 3, rung in the bell's window on the world's
        //  night and held by its waves falling.
        const night = await openNight({ second: nightStart + 1, level: 2 });
        const ada = joinPlayer(night, "ada", 2);
        giveMaterials(night.world, ada, readRiseCost(3));
        ask(night, ada, "ring");
        expect(readSiege(night)?.level).toBe(3);
        stepPastReady(night);
        const siege = night.world.queryFirst(sieges);
        for (let second = 0; second < 180; second++) {
            const record = siege?.get(SiegeTrait);
            if (!siege || !record || record.stage === SiegeStage.Held) break;
            setFlame(night, record.fullFlame);
            //  Ada active in the wave, as a strike marks her.
            const roster = siege.get(SiegeRosterTrait)!;
            setTrait(requireAuthority(night.world), siege, SiegeRosterTrait, {
                staker: roster.staker,
                activity: {
                    ada: {
                        wave: record.wave,
                        waves: markWave(
                            roster.activity.ada?.waves ?? 0,
                            record.wave,
                        ),
                    },
                },
            });
            killAll(night);
            //  A tick at a time, since the tank burns again once the
            //  night settles.
            for (let tick = 0; tick < 60; tick++) {
                if (readSiege(night)?.isSettled) break;
                night.step(1 / 60);
            }
            if (readSiege(night)?.isSettled) break;
        }
        expect(readSiege(night)?.isSettled).toBe(true);
        const [light] = readLanternRecords(night.world);
        expect(light.level).toBe(3);
        expect(light.fuelSeconds).toBeCloseTo(readTankSeconds(3), 0);
        //  A whole night of the stream, a tick at a time.
    }, 90_000);
});

/** Opens a ward night at `level` for `defenders` on a ring 2 m round the
 *  lantern at `x`, `z`, each enrolled, and steps to its first wave: the
 *  players, the ringer first. */
function openWard(
    night: NightScene,
    defenders: number,
    { x = 0, z = 0, prefix = "p" } = {},
) {
    const players = Array.from({ length: defenders }, (_, index) => {
        const angle = (index / defenders) * Math.PI * 2;
        const player = joinPlayer(
            night,
            `${prefix}${index}`,
            x + 2 * Math.cos(angle),
            z + 2 * Math.sin(angle),
        );
        giveMaterials(night.world, player, {
            ember: 40,
            [Material.Wood]: 20,
        });
        return player;
    });
    ask(night, players[0], "ring");
    for (const player of players.slice(1)) ask(night, player, "enrol");
    return players;
}

const tick = (night: NightScene) => night.step(1 / readTickRate(night.world));

const readCreatures = (night: NightScene) => night.world.query(creatures);

/** The siege of the lantern nearest `x`, `z`. */
function findSiegeNear(night: NightScene, x: number) {
    return night.world.query(sieges).find((siege) => {
        const at = siege.get(TransformTrait)?.position;
        return at !== undefined && Math.abs(at.x - x) < 1;
    });
}

/** The hit context of `creature`'s blow on `player`'s character. */
function blowOn(night: NightScene, creature: Entity, player: PlayerEntity) {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    return {
        world: night.world,
        target: character,
        targetPlayer: player,
        instigator: {
            entity: creature,
            player: null,
            team: null,
            match: null,
            matchNumber: 0,
        },
        isSelf: false,
        damage: null,
    } as HitContext;
}

/** Stands `player`'s character at `x`, `z`. */
function moveTo(night: NightScene, player: PlayerEntity, x: number, z: number) {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => teleport(step, character, { position: { x, y: 0, z } }),
    );
}

describe("the ward's hold", () => {
    //  A siege's spawn reads the night's light field, which draws the
    //  lanterns and the carried lamps alone, so a post's light is refused apart.
    it("brings no creature out of the dark inside a road post's light across its lane", async () => {
        const post: RoadPostSite = {
            ...roadPosts[0],
            middle: { x: 0, z: 26 },
            gateBearing: 0,
        };
        const night = await openNight({
            second: nightStart + 1,
            sites: [post],
        });
        openWard(night, 1);
        const siege = findSiegeNear(night, 0);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No siege.");
        //  Every lane through the post's light.
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            laneAngle: Math.PI / 2,
            lanes: 1,
        });
        stepToFirstWave(night);
        const seen = new Set<Entity>();
        const ticks = 20 * readTickRate(night.world);
        for (let index = 0; index < ticks; index++) {
            tick(night);
            for (const creature of readCreatures(night)) {
                if (seen.has(creature)) continue;
                seen.add(creature);
                const at = creature.get(TransformTrait)!.position;
                expect(
                    measureLength(at.x - post.middle.x, at.z - post.middle.z),
                ).toBeGreaterThan(post.lightRadius);
            }
        }
        expect(seen.size).toBeGreaterThan(0);
    }, 60_000);

    //  A room continued from a checkpoint into a ward wave holds no ward
    //  of the step before, so its first step reads this step's.
    it("brings no creature out in a road post's light on a continued room's first step", async () => {
        const post: RoadPostSite = {
            ...roadPosts[0],
            middle: { x: 0, z: 26 },
            gateBearing: 0,
        };
        const night = await openNight({
            second: nightStart + 1,
            sites: [post],
        });
        openWard(night, 1);
        const siege = findSiegeNear(night, 0);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No siege.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            laneAngle: Math.PI / 2,
            lanes: 1,
        });
        night.step(bellLeadSeconds - 1);
        const seen = new Set<Entity>();
        const ticks = 20 * readTickRate(night.world);
        for (let index = 0; index < ticks; index++) {
            //  Each tick read as a continued room's first step: the
            //  process holds no ward of the step before.
            gatherWards([]);
            tick(night);
            for (const creature of readCreatures(night)) {
                if (seen.has(creature)) continue;
                seen.add(creature);
                const at = creature.get(TransformTrait)!.position;
                expect(
                    measureLength(at.x - post.middle.x, at.z - post.middle.z),
                ).toBeGreaterThan(post.lightRadius);
            }
        }
        expect(seen.size).toBeGreaterThan(0);
    }, 120_000);

    //  A ward night's flare throws nothing, so no creature lands in a
    //  post's light past the home's rim, where a built night's throw
    //  would land it.
    it("lands no creature a flare throws inside a road post's light beside the lantern", async () => {
        //  A post whose light covers the ring a flare would land a
        //  creature on, toward it, past the home's rim.
        const post: RoadPostSite = {
            ...roadPosts[0],
            middle: { x: 0, z: 18 },
            gateBearing: 0,
        };
        const night = await openNight({
            second: nightStart + 1,
            sites: [post],
        });
        openWard(night, 1);
        const siege = findSiegeNear(night, 0);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No siege.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            laneAngle: -Math.PI / 2,
        });
        stepToFirstWave(night);
        stepUntil(night, () => readCreatures(night).length > 0, {
            maxSeconds: 60,
        });
        const rim = readLanternLights(night.world)[0].radius;
        const landingFrom = rim + 1;
        expect(post.lightRadius).toBeGreaterThan(post.middle.z - landingFrom);
        //  Inside the home's light, on the post's side.
        const [creature] = readCreatures(night);
        const standZ = rim - 2;
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) =>
                teleport(step, creature, {
                    position: { x: 0, y: 0, z: standZ },
                }),
        );
        const flares = readSiege(night)?.flares ?? 0;
        throwTestFlare(night);
        expect(readSiege(night)?.flares).toBe(flares - 1);
        const z = creature.get(TransformTrait)?.position.z ?? 0;
        expect(z).toBeLessThan(rim);
        expect(z).toBeCloseTo(standZ, 0);
    }, 60_000);

    it.each([
        ["whose rims touch", 12],
        ["whose rims stand 2 m apart", 13],
    ] as const)(
        "brings creatures past two wards %s to a defender behind them inside 60 s",
        async (_, half) => {
            const night = await openNight({
                second: nightStart + 1,
                lanterns: [
                    [-half, 0],
                    [half, 0],
                ],
            });
            const [ada] = openWard(night, 1, { x: -half });
            const siege = findSiegeNear(night, -half);
            const record = siege?.get(SiegeTrait);
            if (!siege || !record) throw new Error("No siege.");
            //  The lane comes from the south, so the way to the defender
            //  in the north runs through where the two wards meet.
            setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                ...record,
                laneAngle: Math.atan2(-20, half),
            });
            stepToFirstWave(night);
            moveTo(night, ada, 0, 22);
            const reached = new Set<Entity>();
            const ticks = 60 * readTickRate(night.world);
            for (let index = 0; index < ticks; index++) {
                tick(night);
                const character = findCharacter(night.world, ada);
                const feet = character?.get(TransformTrait)?.position;
                //  Kept standing, so the hunt never ends on a knockout.
                if (character)
                    setTrait(
                        requireAuthority(night.world),
                        character,
                        HealthTrait,
                        {
                            current: 100,
                            maximum: 100,
                        },
                    );
                for (const creature of readCreatures(night)) {
                    const at = creature.get(TransformTrait)?.position;
                    if (
                        feet &&
                        at &&
                        //  On the ring of places round the defender.
                        measureLength(at.x - feet.x, at.z - feet.z) < 6
                    )
                        reached.add(creature);
                }
                const living = readCreatures(night);
                if (
                    living.length > 0 &&
                    living.every((creature) => reached.has(creature))
                )
                    break;
            }
            expect(readCreatures(night).length).toBeGreaterThan(0);
            for (const creature of readCreatures(night))
                expect(reached.has(creature)).toBe(true);
        },
        120_000,
    );
});

describe("a home night's blow", () => {
    it("lands inside the light on its own defender and refuses a player off its roster", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const [ada] = openWard(night, 1);
        const ben = joinPlayer(night, "ben", 40);
        stepPastReady(night);
        stepUntil(night, () => readCreatures(night).length > 0, {
            maxSeconds: 60,
        });
        const [hunter] = readCreatures(night);
        expect(
            gameHitRule.findRefusal?.(blowOn(night, hunter, ada)),
        ).toBeNull();
        moveTo(night, ada, 30, 0);
        expect(
            gameHitRule.findRefusal?.(blowOn(night, hunter, ada)),
        ).toBeNull();
        expect(gameHitRule.findRefusal?.(blowOn(night, hunter, ben))).toBe(
            WardRefusal.OffNight,
        );
    }, 60_000);
});

describe("two home nights side by side", () => {
    it("keep their own creatures, flames and rosters", async () => {
        const night = await openNight({
            second: nightStart + 1,
            lanterns: [
                [-25, 0],
                [25, 0],
            ],
        });
        const [ada] = openWard(night, 1, { x: -25, prefix: "a" });
        const [ben] = openWard(night, 1, { x: 25, prefix: "b" });
        stepPastReady(night);
        const west = findSiegeNear(night, -25);
        const east = findSiegeNear(night, 25);
        const adaCharacter = findCharacter(night.world, ada);
        const benCharacter = findCharacter(night.world, ben);
        if (!west || !east || !adaCharacter || !benCharacter)
            throw new Error("No sieges or defenders.");
        expect(readSealedAccounts(west)).toEqual(["a0"]);
        expect(readSealedAccounts(east)).toEqual(["b0"]);
        const readHunters = (siege: Entity) =>
            readCreatures(night).filter(
                (creature) => creature.get(SiegeShadeTrait)?.siege === siege,
            );
        stepUntil(
            night,
            () => readHunters(west).length > 0 && readHunters(east).length > 0,
            { maxSeconds: 15 },
        );
        for (const creature of readCreatures(night)) {
            const siege = creature.get(SiegeShadeTrait)?.siege;
            expect(siege === west || siege === east).toBe(true);
            expect(creature.get(ShadeTrait)?.lantern).toBe(
                siege?.get(SiegeTrait)?.lantern,
            );
            expect(readCommonQuarry(creature)).toBe(
                siege === west ? adaCharacter : benCharacter,
            );
        }
        const [westHunter] = readHunters(west);
        expect(
            rosterHitRule.findRefusal?.({
                ...blowOn(night, westHunter, ada),
                target: westHunter,
                targetPlayer: null,
                instigator: {
                    entity: benCharacter,
                    player: ben,
                    team: null,
                    match: null,
                    matchNumber: 0,
                },
            }),
        ).toBe("off-roster");
        expect(gameHitRule.findRefusal?.(blowOn(night, westHunter, ben))).toBe(
            WardRefusal.OffNight,
        );

        const flame = (siege: Entity) => siege.get(SiegeTrait)?.flame ?? 0;
        for (const [own, other, defender, x] of [
            [west, east, ada, -25],
            [east, west, ben, 25],
        ] as const) {
            const [hunter] = readHunters(own);
            const before = flame(own);
            const otherBefore = flame(other);
            moveTo(night, defender, x, 40);
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => tick(night) },
                (step) =>
                    teleport(step, hunter, {
                        position: { x: x + 3, y: 0, z: 0 },
                    }),
            );
            //  The hunter finds no way to the defender, turns on its own
            //  lantern after `hunterUnreachableSeconds` and strikes it. The
            //  west one first climbs about 25 m toward its defender to where
            //  its route ends, 12.1 s to the strike at a hunter's 2.5 m/s.
            stepUntil(night, () => flame(own) < before, {
                maxSeconds: hunterUnreachableSeconds + 14,
            });
            expect(hunter.get(ChaseTrait)?.target).toBe(own);
            expect(flame(other)).toBe(otherBefore);
            moveTo(night, defender, x + 2, 0);
        }
    }, 120_000);
});

/** Brings one creature of `kind` out of the dark down a lane, as a wave
 *  brings it, in place of the running wave's: the wave's counts change
 *  before its creatures die, so the wave holds open and no other comes. */
function bringOne(
    night: NightScene,
    kind: ShadeKind.Caster | ShadeKind.Breaker,
) {
    const siege = night.world.queryFirst(sieges);
    const record = siege?.get(SiegeTrait);
    if (!siege || !record) throw new Error("No siege.");
    const authority = requireAuthority(night.world);
    setTrait(authority, siege, SiegeTrait, {
        ...record,
        shadesLeft: 0,
        runnersLeft: 0,
        bitersLeft: 0,
        castersLeft: kind === ShadeKind.Caster ? 1 : 0,
        breakersLeft: kind === ShadeKind.Breaker ? 1 : 0,
        spawnAtSeconds: 0,
        releaseAtSeconds: 0,
    });
    for (const creature of night.world.query(creatures))
        dealDamage(authority, creature, { amount: 100_000 });
    let found: Entity | undefined;
    tickUntil(night, 5, () => {
        found = readCreatures(night).find(
            (each) =>
                each.get(ShadeTrait)?.kind === kind &&
                (each.get(HealthTrait)?.current ?? 0) > 0,
        );
        return found !== undefined;
    });
    if (!found) throw new Error(`No ${kind} came out.`);
    return found;
}

/** A hunter of the running wave, once one is out. */
function takeHunter(night: NightScene) {
    let found: Entity | undefined;
    tickUntil(night, 30, () => {
        found = readCreatures(night).find(
            (each) =>
                !each.get(SiegeShadeTrait)?.isRunner &&
                each.get(ShadeTrait)?.kind === ShadeKind.Shade,
        );
        return found !== undefined;
    });
    if (!found) throw new Error("No hunter came out.");
    return found;
}

/** Metres `creature` stands past its night's rim, the lantern's at 0, 0. */
function readPastRim(night: NightScene, creature: Entity) {
    const at = creature.get(TransformTrait)?.position;
    const [ward] = readLanternLights(night.world);
    if (!at || !ward) throw new Error("No creature or ward.");
    return measureLength(at.x - ward.x, at.z - ward.z) - ward.radius;
}

/** Ticks until `isThere`, at most `seconds`. */
function tickUntil(night: NightScene, seconds: number, isThere: () => boolean) {
    const ticks = Math.round(seconds * readTickRate(night.world));
    for (let index = 0; index < ticks; index++) {
        if (isThere()) return;
        tick(night);
    }
    throw new Error(`Not there in ${seconds} s.`);
}

const flameOf = (night: NightScene) => readSiege(night)?.flame ?? 0;

describe("the ward night's thrower", () => {
    it("hunts a defender in the light and brands them, never draining the flame from range", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const [ada] = openWard(night, 1);
        stepToFirstWave(night);
        const thrower = bringOne(night, ShadeKind.Caster);
        const character = findCharacter(night.world, ada);
        const radius = readLightRadius(1);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) =>
                teleport(step, thrower, {
                    position: { x: radius + 10, y: 0, z: 0 },
                }),
        );
        const before = flameOf(night);
        let cast = false;
        tickUntil(night, 20, () => {
            cast ||=
                thrower.get(CastingTrait)?.ability === homeThrowerBrand.name;
            return cast;
        });
        expect(thrower.get(ChaseTrait)?.target).toBe(character);
        night.step(5);
        expect(flameOf(night)).toBe(before);
        expect(readSiege(night)?.bites).toEqual({});
    }, 60_000);

    it("brands a defender from inside the light once the first wave is out", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const [ada] = openWard(night, 1);
        stepToFirstWave(night);
        const thrower = bringOne(night, ShadeKind.Caster);
        const character = findCharacter(night.world, ada);
        const radius = readLightRadius(1);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) =>
                teleport(step, thrower, {
                    position: { x: radius - 4, y: 0, z: 0 },
                }),
        );
        let cast = false;
        tickUntil(night, 20, () => {
            cast ||=
                thrower.get(CastingTrait)?.ability === homeThrowerBrand.name;
            return cast;
        });
        expect(thrower.get(ChaseTrait)?.target).toBe(character);
        expect(readPastRim(night, thrower)).toBeLessThan(0);
    }, 60_000);

    it("closes on a defender it cannot reach, by its route, rather than standing at a ring", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const [ada] = openWard(night, 1);
        stepPastReady(night);
        const thrower = bringOne(night, ShadeKind.Caster);
        const character = findCharacter(night.world, ada);
        const radius = readLightRadius(1);
        moveTo(night, ada, -(radius + 6), 0);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) =>
                teleport(step, thrower, {
                    position: { x: radius + 25, y: 0, z: 0 },
                }),
        );
        const away = () => {
            const at = thrower.get(TransformTrait)?.position;
            const to = character?.get(TransformTrait)?.position;
            return at && to ? measureLength(at.x - to.x, at.z - to.z) : 0;
        };
        const far = away();
        night.step(6);
        expect(thrower.get(ChaseTrait)?.target).toBe(character);
        expect(away()).toBeLessThan(far - 5);
    }, 60_000);
});

describe("the ward night's brand", () => {
    it("keeps the wild's rule on a brand of the wild's own name once its thrower is gone", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const [ada] = openWard(night, 1);
        const ben = joinPlayer(night, "ben", 200);
        stepPastReady(night);
        const brand = spawn(requireAuthority(night.world), {
            traits: [AbilityProjectileTrait({ ability: throwerBrand.name })],
        });
        const refuse = (player: PlayerEntity) =>
            gameHitRule.findRefusal?.(blowOn(night, brand, player)) ?? null;
        //  Outside the light it lands, in a home night's arena or not.
        expect(refuse(ben)).toBeNull();
        moveTo(night, ben, readLightRadius(1) + 6, 0);
        expect(refuse(ben)).toBeNull();
        //  In the light, the light keeps the player, as it always did.
        expect(refuse(ada)).toBe(WardRefusal.InWard);
    }, 60_000);

    it("lands a home brand whose thrower is gone on nobody, wherever the player stands and whoever's night it is", async () => {
        const night = await openNight({
            second: nightStart + 1,
            lanterns: [
                [-25, 0],
                [25, 0],
            ],
        });
        const [ada] = openWard(night, 1, { x: -25, prefix: "a" });
        const [bea] = openWard(night, 1, { x: 25, prefix: "b" });
        const radius = readLightRadius(1);
        const brand = spawn(requireAuthority(night.world), {
            traits: [
                AbilityProjectileTrait({ ability: homeThrowerBrand.name }),
            ],
        });
        //  In a night's light, in its arena's dark, where the two arenas
        //  meet, in the other night's arena only, and past both.
        const stands: [PlayerEntity, number][] = [
            [ada, -25],
            [ada, -25 - radius - 5],
            [ada, 0],
            [bea, 12],
            [ada, 80],
        ];
        const refusals = () =>
            stands.map(([player, x]) => {
                moveTo(night, player, x, 0);
                return gameHitRule.findRefusal?.(blowOn(night, brand, player));
            });
        const none = stands.map(() => WardRefusal.OffNight);
        expect(refusals()).toEqual(none);
        stepPastReady(night);
        expect(refusals()).toEqual(none);
    }, 60_000);

    it("refuses a living home thrower's brand on a player off its roster, and lands it on its defender in the light", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const [ada] = openWard(night, 1);
        const ben = joinPlayer(night, "ben", 200);
        const radius = readLightRadius(1);
        stepPastReady(night);
        const thrower = bringOne(night, ShadeKind.Caster);
        moveTo(night, ben, radius + 5, 0);
        expect(
            gameHitRule.findRefusal?.(blowOn(night, thrower, ada)),
        ).toBeNull();
        expect(gameHitRule.findRefusal?.(blowOn(night, thrower, ben))).toBe(
            WardRefusal.OffNight,
        );
    }, 60_000);
});

describe("a tie between two defenders", () => {
    it.each([
        [ShadeKind.Shade, 0],
        [ShadeKind.Shade, 1],
        [ShadeKind.Breaker, 0],
        [ShadeKind.Breaker, 1],
    ] as const)(
        "goes to the player who joined first, though their account sorts last, for a %s whoever of them rang: %i",
        async (kind, rings) => {
            const night = await openNight({ second: nightStart + 1 });
            const ben = joinPlayer(night, "ben", 2);
            const ada = joinPlayer(night, "ada", -2);
            ringWith(
                night,
                rings === 0 ? ben : ada,
                rings === 0 ? [ada] : [ben],
            );
            //  Both on the list, whose own order is the account's.
            expect(readSealedAccounts(night.world.queryFirst(sieges)!)).toEqual(
                ["ada", "ben"],
            );
            stepToFirstWave(night);
            const creature =
                kind === ShadeKind.Breaker
                    ? bringOne(night, kind)
                    : takeHunter(night);
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => tick(night) },
                (step) => {
                    const [ward] = readLanternLights(night.world);
                    const z = ward.radius + 6;
                    const stand = (entity: Entity, x: number) =>
                        teleport(step, entity, { position: { x, y: 0, z } });
                    stand(creature, 0);
                    for (const [player, x] of [
                        [ben, 3],
                        [ada, -3],
                    ] as const) {
                        const character = findCharacter(night.world, player);
                        if (character) stand(character, x);
                    }
                    setTrait(step, creature, ChaseTrait, {
                        ...creature.get(ChaseTrait)!,
                        target: creature.get(SiegeShadeTrait)?.siege ?? null,
                    });
                    tendCreatures(
                        step,
                        readLanternLights(night.world),
                        readClaimLights(step),
                    );
                },
            );
            expect(
                kind === ShadeKind.Breaker
                    ? creature.get(ChaseTrait)?.target
                    : readCommonQuarry(creature),
            ).toBe(findCharacter(night.world, ben));
        },
        120_000,
    );
});

describe("the ward night's heavy", () => {
    it("strikes the ward from the rim, from no slot: 8 flame its 1.2 s wind-up after it arrives, then 8 every 4 s", async () => {
        const night = await openNight({ second: nightStart + 1 });
        openWard(night, 1);
        stepToFirstWave(night);
        const heavy = bringOne(night, ShadeKind.Breaker);
        const nextBlow = () =>
            heavy.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
        tickUntil(night, 60, () => nextBlow() >= 0);
        expect(nextBlow() - readGameSeconds(night.world)).toBeCloseTo(
            blowSeconds.heavy.windUp,
            1,
        );
        expect(heavy.get(ChaseSlotTrait)?.slot ?? null).toBeNull();
        expect(readPastRim(night, heavy)).toBeLessThan(2.5);
        const first = nextBlow();
        const before = flameOf(night);
        tickUntil(night, 2, () => readGameSeconds(night.world) > first);
        expect(before - flameOf(night)).toBeCloseTo(heavyWardBlow.flame, 3);
        expect(nextBlow()).toBeCloseTo(
            first + heavyWardBlow.intervalSeconds,
            1,
        );
        night.step(heavyWardBlow.intervalSeconds);
        expect(before - flameOf(night)).toBeCloseTo(2 * heavyWardBlow.flame, 3);
        const fullFlame = readSiege(night)?.fullFlame ?? 1;
        expect(readSiege(night)?.bites[BiteKind.Heavy]?.count).toBe(2);
        expect(readSiege(night)?.bites[BiteKind.Heavy]?.share).toBeCloseTo(
            (2 * heavyWardBlow.flame) / fullFlame,
            6,
        );
    }, 60_000);

    it("weighs each blow at the full flame of its moment, so a blow after the flame grew weighs less", async () => {
        const night = await openNight({ second: nightStart + 1 });
        openWard(night, 1);
        stepToFirstWave(night);
        const heavy = bringOne(night, ShadeKind.Breaker);
        const nextBlow = () =>
            heavy.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
        tickUntil(night, 60, () => nextBlow() >= 0);
        const first = nextBlow();
        tickUntil(night, 2, () => readGameSeconds(night.world) > first);
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No night.");
        const fullFlame = record.fullFlame;
        //  More defenders enrol: the full flame doubles before the second.
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            fullFlame: 2 * fullFlame,
        });
        night.step(heavyWardBlow.intervalSeconds);
        expect(readSiege(night)?.bites[BiteKind.Heavy]?.count).toBe(2);
        expect(readSiege(night)?.bites[BiteKind.Heavy]?.share).toBeCloseTo(
            heavyWardBlow.flame / fullFlame +
                heavyWardBlow.flame / (2 * fullFlame),
            6,
        );
    }, 60_000);

    it("puts the flame out with its blows and names the flame as the loss's cause", async () => {
        const night = await openNight({ second: nightStart + 1 });
        openWard(night, 1);
        stepToFirstWave(night);
        const heavy = bringOne(night, ShadeKind.Breaker);
        const nextBlow = () =>
            heavy.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
        tickUntil(night, 60, () => nextBlow() >= 0);
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No night.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            flame: heavyWardBlow.flame / 2,
        });
        tickUntil(night, 6, () => readSiege(night)?.stage === SiegeStage.Lost);
        expect(readSiege(night)?.lostTo).toBe(SiegeLoss.Flame);
        expect(readSiege(night)?.flame).toBe(0);
    }, 60_000);

    it("lands no blow once it is killed, though its blow falls due on the tick it dies", async () => {
        const night = await openNight({ second: nightStart + 1 });
        openWard(night, 1);
        stepToFirstWave(night);
        const heavy = bringOne(night, ShadeKind.Breaker);
        const nextBlow = () =>
            heavy.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
        tickUntil(night, 60, () => nextBlow() >= 0);
        const due = nextBlow();
        tickUntil(
            night,
            2,
            () =>
                readGameSeconds(night.world) + 1.5 / readTickRate(night.world) >
                due,
        );
        //  Killed on the tick before its blow lands, and reaped a tick
        //  after it would have.
        const health = heavy.get(HealthTrait);
        if (!health) throw new Error("No health.");
        setTrait(requireAuthority(night.world), heavy, HealthTrait, {
            ...health,
            current: 0,
        });
        const before = flameOf(night);
        tick(night);
        tick(night);
        expect(flameOf(night)).toBe(before);
        expect(readSiege(night)?.bites).toEqual({});
    }, 60_000);

    it("turns on a player outside within 6 m, keeps the player to its leash, strikes for 30, and stays on the ward when shot from farther off", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const [ada] = openWard(night, 1);
        stepToFirstWave(night);
        const heavy = bringOne(night, ShadeKind.Breaker);
        const siege = night.world.queryFirst(sieges);
        const character = findCharacter(night.world, ada);
        if (!character) throw new Error("No character.");
        tickUntil(
            night,
            60,
            () => (heavy.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1) >= 0,
        );
        const target = () => heavy.get(ChaseTrait)?.target;
        /** Stands the player `metres` straight out from the heavy. */
        const standOut = (metres: number) => {
            const at = heavy.get(TransformTrait)?.position;
            if (!at) throw new Error("No heavy.");
            const away = measureLength(at.x, at.z);
            moveTo(
                night,
                ada,
                at.x + (at.x / away) * metres,
                at.z + (at.z / away) * metres,
            );
        };
        //  Shot from 15 m out, it stays on the ward.
        standOut(15);
        dealDamage(requireAuthority(night.world), heavy, { amount: 10 });
        night.step(1);
        expect(target()).toBe(siege);
        //  Past its reach, inside its leash: it does not turn.
        standOut(heavyWardReach.turnReach + 1);
        tick(night);
        expect(target()).toBe(siege);
        //  Within its reach it turns, and keeps the player to its leash.
        standOut(heavyWardReach.turnReach - 1);
        tick(night);
        expect(target()).toBe(character);
        standOut(heavyWardReach.leashReach - 0.5);
        tick(night);
        expect(target()).toBe(character);
        standOut(heavyWardReach.leashReach + 1);
        tick(night);
        expect(target()).toBe(siege);
        //  Its claw strikes a player who stands by it for 30.
        standOut(2);
        tickUntil(
            night,
            10,
            () => (character.get(HealthTrait)?.current ?? 100) < 100,
        );
        expect(character.get(HealthTrait)?.current).toBe(
            100 - blowDamage.heavy,
        );
    }, 60_000);
});

describe("the ward night's kinds by tier", () => {
    it.each([
        [1, 2],
        [12, 12],
    ] as const)(
        "gives a thrower and a heavy their health at a level-%i lantern's night to level %i, with the lever at 1",
        async (level, nightLevel) => {
            const night = await openNight({ second: nightStart + 1, level });
            openWard(night, 1);
            stepToFirstWave(night);
            expect(readSiege(night)?.level).toBe(nightLevel);
            for (const kind of [ShadeKind.Caster, ShadeKind.Breaker] as const) {
                const creature = bringOne(night, kind);
                expect(creature.get(HealthTrait)?.maximum).toBe(
                    readAshenHealth(nightLevel)[ashenKinds[kind]],
                );
                expect(creature.get(StatsTrait)?.[blowLeverStat]?.base).toBe(0);
            }
        },
        60_000,
    );
});
