// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    HealthTrait,
    Relevance,
    RelevanceTrait,
    requireAuthority,
    setTrait,
    readGameSeconds,
    readUnixSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import {
    cycleSeconds,
    dawnSeconds,
    NightPhase,
    nightSeconds,
    readNightClock,
    twilightSeconds,
} from "../../src/night/clock";
import {
    LanternTrait,
    type LanternLevel,
    readLanternLight,
    readLightRadius,
} from "../../src/lantern/lantern";
import { GroupTrait } from "../../src/group/group";
import {
    columnLeaveSeconds,
    firstDuskReach,
    readFirstDusks,
    readHomeColumn,
    readCameraColumnHold,
    readNightClockAt,
    readViewClocksAt,
    type ViewColumnHold,
} from "../../src/night/firstDusk";
import { readLanternLights } from "../../src/night/lanterns";
import { readSunDiscShare } from "../../src/night/arrival";
import {
    callSiege,
    destroySiegeCreatures,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { readRiseCost } from "../../src/gathering/resources";
import { giveMaterials } from "./saveFixture";
import { heldSettleSeconds, nightBackstopSeconds } from "../../src/night/table";
import { openNight, stepPastReady, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  The first bell's dusk as a page meets it: its column round the lantern,
//  the clock read inside it and past it, on the room and on a page.

const noon = dawnSeconds + 300;
const rim = readLightRadius(1);
/** Metres from the origin's post to where two first dusks' columns meet,
 *  halfway to a second post: inside both columns. */
const overlapX = rim + 10;
const sieges = createQuery(SiegeTrait);

/** A keeper at the lantern at the origin rings its first bell. */
function ringFirstBell(night: NightScene): Entity {
    return ringFirstBellAt(night, 0, "ada");
}

/** `name` rings the first bell of the lantern at `x`, 0. */
function ringFirstBellAt(night: NightScene, x: number, name: string): Entity {
    const ada = addPlayer(night.world, {
        name,
        account: name,
        controlled: spawnBareCharacter(night.world, {
            position: new Vector3(x + 2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
    night.step(1 / 60);
    writeStart(night.world, ada);
    night.step(1 / 60);
    return ada;
}

/** A keeper at the lantern at the origin rings its bell, `materials` in
 *  the bag for a rise. */
function ringBellWith(
    night: NightScene,
    materials: Parameters<typeof giveMaterials>[2],
) {
    const ada = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
    giveMaterials(night.world, ada, materials);
    night.step(1 / 60);
    writeStart(night.world, ada);
    night.step(1 / 60);
    expect(night.world.queryFirst(sieges)).toBeDefined();
}

/** Ends `siege` as `end`: a drained flame loses it on its next step, and
 *  its last wave falling holds it once the settle after it runs. */
function endOnItsStep(
    night: NightScene,
    siege: Entity,
    end: SiegeStage.Held | SiegeStage.Lost,
) {
    if (end === SiegeStage.Lost)
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            flame: 0,
        }));
    else {
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (authority) => destroySiegeCreatures(authority, siege),
        );
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            stage: SiegeStage.Wave,
            wave: record.waves,
            shadesLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
        }));
        //  The last wave falls, and the night is held once its settle runs.
        night.step(1 / 60);
        night.step(heldSettleSeconds);
    }
    night.step(1 / 60);
}

/** Checks `siege`'s column still stands a tenth of a second short of
 *  `columnLeaveSeconds` from its end's stamp, and is gone a tick past it. */
function expectGoneAtBound(night: NightScene, siege: Entity) {
    const endedAt = siege.get(SiegeTrait)?.endedAtSeconds ?? -1;
    expect(endedAt).toBeGreaterThan(0);
    const toBound = () =>
        endedAt + columnLeaveSeconds - readUnixSeconds(night.world);
    night.jumpUnix(toBound() - 0.1);
    expect(readFirstDusks(night.world)).toHaveLength(1);
    night.jumpUnix(toBound());
    expect(readFirstDusks(night.world)).toHaveLength(0);
}

describe("the first bell's column", () => {
    it("stands 20 m past the lantern's light through its night, its clock held at the night's middle past its own night's length, with no dawn", async () => {
        const night = await openNight({ second: noon });
        expect(readFirstDusks(night.world)).toHaveLength(0);
        ringFirstBell(night);
        expect(firstDuskReach).toBe(20);
        expect(readFirstDusks(night.world)).toMatchObject([
            { x: 0, z: 0, radius: rim + firstDuskReach },
        ]);
        night.jumpUnix(nightSeconds + dawnSeconds / 2);
        const [held] = readFirstDusks(night.world);
        expect(held?.clock.phase).toBe(NightPhase.Night);
        expect(held?.clock.phaseSeconds).toBeCloseTo(nightSeconds / 2, 0);
        expect(held?.radius).toBeCloseTo(rim + firstDuskReach, 5);
    });

    it.each([
        ["held", SiegeStage.Held],
        ["lost", SiegeStage.Lost],
    ] as const)(
        "draws back to the light within a few seconds of a %s night's end, long before its own dawn, and gives the view the world's light back",
        async (_, end) => {
            //  The issue asks it gone within a few seconds of the end.
            expect(columnLeaveSeconds).toBeLessThanOrEqual(5);
            const night = await openNight({ second: noon });
            ringFirstBell(night);
            stepPastReady(night);
            night.jumpUnix(120);
            const siege = night.world.queryFirst(sieges);
            const lantern = siege?.get(SiegeTrait)?.lantern;
            if (!siege || !lantern) throw new Error("No siege stands.");
            endOnItsStep(night, siege, end);
            expect(siege.get(SiegeTrait)?.stage).toBe(end);
            const [ending] = readFirstDusks(night.world);
            expect(ending?.clock.phase).toBe(NightPhase.Night);
            night.jumpUnix(columnLeaveSeconds / 2);
            const [half] = readFirstDusks(night.world);
            expect(half?.radius).toBeLessThan(rim + firstDuskReach);
            expect(half?.radius).toBeGreaterThan(rim);
            const weight = readViewClocksAt(night.world, rim + 5, 0)?.weight;
            expect(weight).toBeGreaterThan(0.2);
            expect(weight).toBeLessThan(0.8);
            expect(
                readViewClocksAt(night.world, rim + 5, 0)?.sunDiscShare,
            ).toBe(readSunDiscShare(weight ?? 0));
            //  Still there a tenth of a second short of the bound from its
            //  stamp, and gone a tick past it.
            expectGoneAtBound(night, siege);
            expect(readNightClockAt(night.world, rim + 5, 0)?.phase).toBe(
                NightPhase.Day,
            );
            expect(readViewClocksAt(night.world, rim + 5, 0)?.weight).toBe(0);
            expect(
                readViewClocksAt(night.world, rim + 5, 0)?.sunDiscShare,
            ).toBe(1);
            //  A lost night to level 2 rests nothing: its lantern stays
            //  lit, and the settled siege goes with its column.
            expect(readLanternLight(night.world, lantern)?.isLit).toBe(true);
            expect(night.world.queryFirst(sieges)).toBeUndefined();
        },
    );

    it("draws a held rise's column back from its bell's rim, though its end raised the home's light", async () => {
        const night = await openNight({ second: noon, level: 2 });
        ringBellWith(night, readRiseCost(3));
        const rim = readLightRadius(2);
        stepPastReady(night);
        night.jumpUnix(120);
        const siege = night.world.queryFirst(sieges);
        const lantern = siege?.get(SiegeTrait)?.lantern;
        if (!siege || !lantern) throw new Error("No siege stands.");
        endOnItsStep(night, siege, SiegeStage.Held);
        //  The rise its settlement gives the group grows the light.
        const group = lantern.get(LanternTrait)?.group;
        if (!group) throw new Error("No group.");
        setTraitForTest(group, GroupTrait, (record) => ({
            ...record,
            level: 3 as LanternLevel,
        }));
        night.jumpUnix(columnLeaveSeconds / 2);
        expect(readLanternLight(night.world, lantern)?.radius).toBeGreaterThan(
            rim,
        );
        const [half] = readFirstDusks(night.world);
        if (!half) throw new Error("No column.");
        expect(half.radius).toBeCloseTo(
            rim + firstDuskReach * half.presence,
            3,
        );
    });

    it.each([
        ["past its own night's length", 6],
        ["3 s short of its own night's length", 1 / 60],
    ])(
        "draws back within a few seconds of a night lost %s",
        async (_, after) => {
            const night = await openNight({ second: noon });
            ringFirstBell(night);
            stepPastReady(night);
            const siege = night.world.queryFirst(sieges);
            if (!siege) throw new Error("No siege stands.");
            const rungAt = siege.get(SiegeTrait)?.duskAtSeconds ?? 0;
            night.jumpUnix(
                nightSeconds - 3 - (readUnixSeconds(night.world) - rungAt),
            );
            //  The flame drains.
            setTraitForTest(siege, SiegeTrait, (record) => ({
                ...record,
                flame: 0,
            }));
            night.jumpUnix(after);
            expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Lost);
            expectGoneAtBound(night, siege);
        },
    );

    it("holds a night lost mid-arrival at the age it ended, on every clock a page reads it at", async () => {
        const night = await openNight({ second: noon });
        ringFirstBell(night);
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege stands.");
        const rungAt = siege.get(SiegeTrait)?.duskAtSeconds ?? 0;
        night.jumpUnix(0.8 - (readUnixSeconds(night.world) - rungAt));
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            flame: 0,
        }));
        night.step(1 / 60);
        const endedAt = siege.get(SiegeTrait)?.endedAtSeconds ?? -1;
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Lost);
        //  A page reads the column between steps, its seconds on, and its
        //  arrival stays where the night ended on each frame.
        const at = {
            game: readGameSeconds(night.world),
            unix: readUnixSeconds(night.world),
        };
        const ages = [0, 1 / 120, 2 / 120].map((later) => {
            const [column] = readFirstDusks(night.world, [], {
                game: at.game + later,
                unix: at.unix + later,
            });
            return column?.arrivalSeconds;
        });
        expect(ages[0]).toBeCloseTo(endedAt - rungAt, 6);
        expect(ages[1]).toBeCloseTo(ages[0] ?? -1, 9);
        expect(ages[2]).toBeCloseTo(ages[0] ?? -1, 9);
    });

    it("stands 20 m past a level-2 lantern's own light, where its night's wall stands", async () => {
        const night = await openNight({ second: noon, level: 2 });
        ringBellWith(night, readRiseCost(3));
        const [column] = readFirstDusks(night.world);
        expect(column?.radius).toBeCloseTo(readLightRadius(2) + 20, 5);
    });

    it("leaves a world night's home column out of the rules' dark, and its own reader draws it 20 m past the light from the bell until 5 s after its end", async () => {
        //  A repeat night at level 2 on the world's clock, as a restart
        //  puts one back: the bell itself always brings its own dusk.
        const night = await openNight({
            second: cycleSeconds - nightSeconds + 1,
            level: 2,
        });
        const siege = runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                const [lantern] = readLanternLights(step.world);
                return callSiege(step, lantern, {
                    night: 1,
                    level: lantern.level,
                    stake: {},
                    staker: "fixture",
                    isOpen: true,
                });
            },
        );
        if (!siege) throw new Error("No siege.");
        expect(readFirstDusks(night.world)).toHaveLength(0);
        expect(readHomeColumn(night.world, siege)?.radius).toBeCloseTo(
            readLightRadius(2) + 20,
            5,
        );
        stepPastReady(night);
        expect(readHomeColumn(night.world, siege)?.radius).toBeCloseTo(
            readLightRadius(2) + 20,
            5,
        );
        endOnItsStep(night, siege, SiegeStage.Lost);
        const endedAt = siege.get(SiegeTrait)?.endedAtSeconds ?? -1;
        night.jumpUnix(endedAt + 2.5 - readUnixSeconds(night.world));
        expect(readHomeColumn(night.world, siege)?.radius).toBeCloseTo(
            readLightRadius(2) + 10,
            0,
        );
        //  A page draws it back on its own clock between the room's steps:
        //  a frame later at 120 Hz it stands nearer, the step unchanged.
        const at = {
            game: readGameSeconds(night.world),
            unix: readUnixSeconds(night.world),
        };
        const frame = { game: at.game + 1 / 120, unix: at.unix + 1 / 120 };
        const stepped = readHomeColumn(night.world, siege, undefined, at);
        const drawn = readHomeColumn(night.world, siege, undefined, frame);
        expect(drawn?.radius).toBeLessThan((stepped?.radius ?? 0) - 1e-3);
        night.jumpUnix(3);
        expect(readHomeColumn(night.world, siege)).toBeUndefined();
    });

    it("draws back within a few seconds when the backstop ends a stalled night unfinished", async () => {
        const night = await openNight({ second: noon });
        ringFirstBell(night);
        stepPastReady(night);
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege stands.");
        //  A few seconds short of the backstop from the bell.
        const rungAt = siege.get(SiegeTrait)?.rungAtSeconds ?? 0;
        night.jumpUnix(
            nightBackstopSeconds - 3 - (readUnixSeconds(night.world) - rungAt),
        );
        expect(siege.get(SiegeTrait)?.stage).not.toBe(SiegeStage.Retreat);
        night.jumpUnix(6);
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Retreat);
        expectGoneAtBound(night, siege);
    });

    //  ponytail: the view still turns from one column's hour to the
    //  other's where their bells rang apart. Mixing several hours would
    //  remove that jump.
    it("hands a view inside two columns to the one that stays as the other's night ends, with no jump in its weight", async () => {
        const night = await openNight({
            second: noon,
            lanterns: [
                [0, 0],
                [50, 0],
            ],
        });
        ringFirstBell(night);
        ringFirstBellAt(night, 50, "bo");
        stepPastReady(night);
        night.jumpUnix(120);
        //  Deep inside the first, and at the second's edge: its light
        //  and the dusk's reach past it short of the second's foot.
        const atEdge = 50 - (rim + firstDuskReach);
        const hold: ViewColumnHold = { siege: null };
        const read = () =>
            readViewClocksAt(night.world, atEdge, 0, hold)?.weight ?? 0;
        expect(read()).toBe(1);
        const first = night.world
            .query(sieges)
            .find((siege) => siege.get(TransformTrait)?.position.x === 0);
        if (!first) throw new Error("No first siege.");
        setTraitForTest(first, SiegeTrait, (record) => ({
            ...record,
            flame: 0,
        }));
        night.step(1 / 60);
        let last = read();
        for (let at = 0; at < columnLeaveSeconds + 1; at += 0.25) {
            night.jumpUnix(0.25);
            const weight = read();
            expect(Math.abs(weight - last), `at ${at} s`).toBeLessThan(0.15);
            last = weight;
        }
        expect(last).toBeCloseTo(0.5, 1);
    });

    it("reads its own clock inside the column and the world's past it", async () => {
        const night = await openNight({ second: noon });
        ringFirstBell(night);
        night.jumpUnix(60);
        expect(readNightClockAt(night.world, rim + 10, 0)).toMatchObject({
            phase: NightPhase.Night,
        });
        expect(
            readNightClockAt(night.world, rim + 10, 0)?.phaseSeconds,
        ).toBeCloseTo(60, 0);
        expect(readNightClockAt(night.world, rim + 40, 0)?.phase).toBe(
            NightPhase.Day,
        );
    });

    it("reads the deeper of two first dusks where they overlap, whichever was rung first", async () => {
        for (const isOlderFirst of [true, false]) {
            const night = await openNight({
                second: noon,
                //  Far enough apart that neither ringer stands inside the
                //  other's circle, which keeps out whoever is off its list.
                lanterns: [
                    [0, 0],
                    [overlapX * 2, 0],
                ],
            });
            ringFirstBell(night);
            night.jumpUnix(40);
            ringFirstBellAt(night, overlapX * 2, "bo");
            night.jumpUnix(140);
            //  The lantern at 0 rang 180 s ago and the other 140 s
            //  ago, both short of the night's middle their clocks hold at;
            //  the second case turns the ages round, so the deeper is the
            //  one read second.
            const [first, second] = night.world.query(sieges);
            if (!isOlderFirst) {
                const older = first.get(SiegeTrait)?.duskAtSeconds ?? 0;
                const younger = second.get(SiegeTrait)?.duskAtSeconds ?? 0;
                setTrait(requireAuthority(night.world), first, SiegeTrait, {
                    ...first.get(SiegeTrait)!,
                    duskAtSeconds: younger,
                });
                setTrait(requireAuthority(night.world), second, SiegeTrait, {
                    ...second.get(SiegeTrait)!,
                    duskAtSeconds: older,
                });
            }
            //  The world's clock still at its day, so only a column's
            //  night answers.
            expect(
                readNightClockAt(night.world, overlapX, 0)?.phaseSeconds,
            ).toBeCloseTo(180, 0);
        }
    });

    it("keeps a first dusk's deeper night as the world's night falls inside its column, and the world's night at the column's dawn", async () => {
        const night = await openNight({
            second: cycleSeconds - nightSeconds - 180,
        });
        ringFirstBell(night);
        night.jumpUnix(170);
        night.moveClock(cycleSeconds - nightSeconds + 5);
        expect(readNightClock(night.world)?.phase).toBe(NightPhase.Night);
        //  Its night 170 s in against the world's 5 s: its own.
        expect(
            readNightClockAt(night.world, rim + 5, 0)?.phaseSeconds,
        ).toBeCloseTo(170, 0);
        //  Its dawn under the world's night: the world's.
        night.jumpUnix(nightSeconds - 170 + dawnSeconds / 2);
        expect(readNightClockAt(night.world, 5, 0)?.phase).toBe(
            NightPhase.Night,
        );
    });

    it("mixes a column's light in where the world's night has only just fallen, by its light, not the rules' share", async () => {
        const night = await openNight({
            second: cycleSeconds - nightSeconds - 180,
        });
        ringFirstBell(night);
        night.jumpUnix(170);
        night.moveClock(cycleSeconds - nightSeconds + 5);
        //  Both clocks stand at the night's share of 1; the world's light
        //  is still its twilight, the column's its settled night.
        const clocks = readViewClocksAt(night.world, rim + 5, 0);
        expect(clocks?.column?.phaseSeconds).toBeCloseTo(170, 0);
        expect(clocks?.weight).toBe(1);
    });

    it("draws one column's own clock where two overlap, the darker where both stand whole, never a mix of their ages, whichever was rung first", async () => {
        for (const isOlderFirst of [true, false]) {
            const night = await openNight({
                second: noon,
                lanterns: [
                    [0, 0],
                    [50, 0],
                ],
            });
            const [olderX, youngerX] = isOlderFirst ? [0, 50] : [50, 0];
            ringFirstBellAt(night, olderX, "ada");
            night.jumpUnix(190);
            ringFirstBellAt(night, youngerX, "bo");
            night.jumpUnix(10);
            const ages = new Set<number>();
            for (let x = 15; x <= 35; x += 0.5) {
                const seconds = readViewClocksAt(night.world, x, 0)?.column
                    ?.phaseSeconds;
                if (seconds !== undefined) ages.add(Math.round(seconds));
            }
            //  Each column's own night, 200 s in and the young one's drawn
            //  whole from its twilight's end, and none between.
            expect([...ages].sort((a, b) => a - b)).toEqual([
                twilightSeconds,
                200,
            ]);
            //  Where both stand whole, the deeper night.
            expect(
                readViewClocksAt(night.world, 25, 0)?.column?.phaseSeconds,
            ).toBeCloseTo(200, 0);
        }
    });

    it("keeps the column a moving view shows until the other outweighs it, so a strafe across the crossing never turns it back", async () => {
        const night = await openNight({
            second: noon,
            lanterns: [
                [0, 0],
                [50, 0],
            ],
        });
        ringFirstBellAt(night, 0, "ada");
        night.jumpUnix(190);
        ringFirstBellAt(night, 50, "bo");
        night.jumpUnix(10);
        const hold: ViewColumnHold = { siege: null };
        /** The column's seconds since its bell the view shows at `x`. */
        const read = (x: number) =>
            Math.round(
                readViewClocksAt(night.world, x, 0, hold)?.column
                    ?.phaseSeconds ?? -1,
            );
        /** Where the view turns walking from `from` to `to`. */
        const findTurn = (from: number, to: number) => {
            let last = read(from);
            const step = from < to ? 0.05 : -0.05;
            for (let x = from; from < to ? x <= to : x >= to; x += step) {
                const now = read(x);
                if (now !== last) return x;
                last = now;
            }
            return undefined;
        };
        const out = findTurn(10, 40);
        const back = findTurn(40, 10);
        expect(out).toBeDefined();
        expect(back).toBeDefined();
        //  The turn out lands past the turn back by metres of travel.
        expect((out ?? 0) - (back ?? 0)).toBeGreaterThan(2);
        //  A strafe a metre either way round the turn out shows one column.
        const shown = read(out ?? 0);
        for (let x = (out ?? 0) - 1; x <= (out ?? 0) + 1; x += 0.1)
            expect(read(x), `x ${x}`).toBe(shown);
    });

    it("keeps the camera's held column per world, so a new world's reused ids start fresh", async () => {
        const first = await openNight({ second: noon });
        const second = await openNight({ second: noon });
        expect(readCameraColumnHold(first.world)).toBe(
            readCameraColumnHold(first.world),
        );
        expect(readCameraColumnHold(first.world)).not.toBe(
            readCameraColumnHold(second.world),
        );
    });

    //  ponytail: 30 s at scale 1 holds the column store's slower step, 18 s
    //  on a runner at scale 3. Reducing the room's fixed cost would raise the budget.
    it("is every page's whatever the distance, and a page reads its clock as the room does", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
        });
        ringFirstBell(night);
        const siege = night.world.queryFirst(sieges);
        expect(siege?.get(RelevanceTrait)?.relevance).toBe(Relevance.Always);
        //  The wave opened at once: the case reads the column's night, not
        //  the bell's lead to it.
        stepPastReady(night);
        const page = await night.joinPage();
        page.receive();
        expect(readFirstDusks(page.world)).toHaveLength(1);
        expect(readNightClockAt(page.world, 0, rim + 5)?.phase).toBe(
            NightPhase.Night,
        );
        expect(readNightClockAt(page.world, 0, rim + 40)?.phase).toBe(
            NightPhase.Day,
        );
    }, 30_000);
});
