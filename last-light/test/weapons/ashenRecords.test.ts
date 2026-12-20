// @vitest-environment node
import {
    readFlinchRecordOffset,
    dumpKey,
    dumpState,
    HealthTrait,
    OneShotClipTrait,
    addTrait,
    dealDamage,
    readGameSeconds,
    createTransform,
    readTickRate,
    setTrait,
    spawn,
    TransformTrait,
    type TickRate,
    TargetableTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { startCast } from "@spawnite/engine/abilities";
import { readControlled } from "@spawnite/engine";
import { staggerSeconds } from "../../src/creatures/shadeHits";
import {
    captureWorldForTest,
    restoreWorldForTest,
    setTraitForTest,
} from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AshenClip, RunnerClip, ThrowerClip } from "../../src/creatures/kinds";
import { game } from "../../src/game";
import {
    commonStrikeSeconds,
    commonBite,
    commonBiteDeep,
    readStepClawSeconds,
    tellSeconds,
    throwerBrand,
} from "../../src/night/claw";
import {
    CommonFeintTrait,
    createShadeTraits,
    readKindBlowSeconds,
    readShadeScale,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../src/night/shades";
import { readShadeClipSeconds, SiegeShadeTrait } from "../../src/night/siege";
import { commonPlant } from "../../src/night/table";
import { AshenMode } from "../../src/weapons/ashenModel";
import { writeAshenRecords } from "../../src/weapons/ashenRecords";

//  Each knock the room's hits play, as the game passes it to the engine.
const knocks = vi.hoisted(
    () =>
        [] as Parameters<
            typeof import("@spawnite/engine/core").playFlinch
        >[1][],
);
vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        playFlinch: (...args: Parameters<typeof core.playFlinch>) => {
            knocks.push(args[1]);
            return core.playFlinch(...args);
        },
    };
});

//  The room's records of a common Ashen and a thrower, read in the room as
//  the step writes them, at each rate a room runs.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** A room at `tickRate`, which may step down to 20, with Ada's page and
 *  a creature of `kind` and `tier` in a common's bite's reach of her,
 *  facing her, a runner where `isRunner`. */
async function standCreature(
    kind: ShadeKind,
    tickRate: TickRate = 30,
    tier = 1,
    isRunner = false,
) {
    room = await startTestRoom({ game, tickRate, minTickRate: 20 });
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    const creature = await room.runAuthoritativeSystem((step) =>
        spawn(step, {
            position: [0, 0, -1.1],
            rotation: [0, Math.PI, 0],
            scale: readShadeScale(kind),
            traits: [
                ...createShadeTraits(kind, adas, tier, { isRunner }),
                ShadeNoticeTrait,
                HealthTrait({ current: 6000, maximum: 6000 }),
                TargetableTrait,
            ],
        }),
    );
    await room.play(0.5);
    return { creature, shooter: adas };
}

const standCommon = (tickRate?: TickRate) =>
    standCreature(ShadeKind.Shade, tickRate);

/** Seconds into its clip `entity`'s one-shot play stands at `now`. */
function readPlaySeconds(entity: Entity, now: number) {
    const play = entity.get(OneShotClipTrait)!;
    return play.start + Math.max(0, now - play.atSeconds) * play.speed;
}

/** How `readBlow` reads a blow: for `ticks`, from a cast of `ability`
 *  where `isCast`, of the play of `clip`. */
interface BlowReadOptions {
    ticks: number;
    isCast?: boolean;
    ability?: typeof commonBite;
    clip?: string;
    /** Filled with each tick's clip moment as a view draws it, from the
     *  play whose start has come, beside the claw's. */
    drawn?: { clip: number; claw: number }[];
    /** Filled at each new play's start with the clip moment the play
     *  before draws an instant earlier, held at its end, and the new
     *  play's moment. */
    handoffs?: { before: number; after: number; isHeld: boolean }[];
}

/** The clip moment `play` draws at `now`, held at its end where it has
 *  one, as a view draws it. */
function readDrawnSeconds(
    play: { start: number; speed: number; atSeconds: number; end: number },
    now: number,
) {
    const seconds = play.start + Math.max(0, now - play.atSeconds) * play.speed;
    return play.end > 0 ? Math.min(seconds, play.end) : seconds;
}

/** Each tick of its blow: its play's number and rate, its clip's moment
 *  and the claw's, read in the step after the records wrote them. The
 *  common's lunge, from its bite's cast, unless `read` names others. */
async function readBlow(
    creature: Entity,
    shooter: Entity,
    {
        ticks,
        isCast = true,
        ability = commonBite,
        clip = AshenClip.Lunge,
        drawn,
        handoffs,
    }: BlowReadOptions,
) {
    if (isCast) {
        const refusal = await room!.runAuthoritativeSystem((step) =>
            startCast(step, creature, ability, { target: shooter }),
        );
        expect(refusal).toBeUndefined();
    }
    const read: {
        plays: number;
        speed: number;
        clip: number;
        claw: number;
    }[] = [];
    //  The play a view draws until a newer one's start comes.
    let started: {
        start: number;
        speed: number;
        atSeconds: number;
        end: number;
        plays: number;
        hold: boolean;
    } | null = null;
    for (let tick = 0; tick < ticks; tick++)
        await room!.runAuthoritativeSystem((step: AuthoritativeStep) => {
            const now = readGameSeconds(step);
            const claw = readShadeClipSeconds(
                creature,
                readStepClawSeconds(step, creature),
                now,
            );
            const play = creature.get(OneShotClipTrait);
            if (play?.name === clip && now >= play.atSeconds - 1e-3) {
                if (handoffs && started && started.plays !== play.plays)
                    handoffs.push({
                        before: readDrawnSeconds(started, now - 1e-4),
                        after: readDrawnSeconds(play, now),
                        isHeld: started.hold,
                    });
                started = { ...play };
            }
            if (drawn && started && play?.name === clip && claw >= 0)
                drawn.push({ clip: readDrawnSeconds(started, now), claw });
            //  A play made this step starts on the next tick; stored
            //  moments are rounded to a tenth of a millisecond.
            if (play?.name !== clip || claw < 0 || now < play.atSeconds - 1e-3)
                return;
            read.push({
                plays: play.plays,
                speed: play.speed,
                clip: readPlaySeconds(creature, now),
                claw,
            });
        });
    return read;
}

describe("a hit's knock on a recorded Ashen", () => {
    it("throws its drawn body most of the way out on the knock's first tick, its farthest within 0.045 s, home by the knock's end", async () => {
        const { creature, shooter } = await standCommon(30);
        await room!.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 10, source: shooter }),
        );
        knocks.length = 0;
        //  The step after the damage writes its knock.
        await room!.play(0.1);
        const [knock] = knocks;
        if (!knock) throw new Error("The hit wrote no knock.");
        const flinch = {
            ...knock,
            peakShare: knock.peakShare ?? 0.3,
            atSeconds: 0,
            fromX: 0,
            fromZ: 0,
        };
        expect(flinch.seconds).toBeCloseTo(staggerSeconds);
        expect(flinch.peakShare * flinch.seconds).toBeLessThanOrEqual(0.045);
        //  What every page draws and the room judges a tick into it.
        const farthest = Math.hypot(flinch.x, flinch.z);
        const out = { x: 0, z: 0 };
        readFlinchRecordOffset(flinch, flinch.atSeconds + 1 / 30, out);
        expect(Math.hypot(out.x, out.z)).toBeGreaterThan(0.6 * farthest);
        readFlinchRecordOffset(flinch, flinch.atSeconds + staggerSeconds, out);
        expect(Math.hypot(out.x, out.z)).toBeCloseTo(0, 6);
    });
});

describe("the common Ashen's records", () => {
    it("replaces the half-rear with the hit reaction", async () => {
        const { creature, shooter } = await standCommon(20);
        const atSeconds = await room!.runAuthoritativeSystem((step) => {
            const atSeconds = readGameSeconds(step);
            addTrait(step, creature, CommonFeintTrait, { atSeconds });
            return atSeconds;
        });
        await room!.play(0.1);
        const feint = creature.get(OneShotClipTrait)!;
        expect(feint?.name).toBe(AshenClip.Notice);
        expect(
            feint.atSeconds + (feint.end - feint.start) / feint.speed,
        ).toBeCloseTo(atSeconds + 0.3, 3);
        await room!.play(0.05);
        expect(creature.get(OneShotClipTrait)).toEqual(feint);
        await room!.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 30, source: shooter }),
        );
        await room!.play(0.1);
        const hit = creature.get(OneShotClipTrait)!;
        expect([AshenClip.HitLeft, AshenClip.HitRight]).toContain(hit.name);

        await room!.runAuthoritativeSystem((step) =>
            setTrait(step, creature, CommonFeintTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
        await room!.play(0.15);
        expect(creature.get(OneShotClipTrait)).toEqual(hit);
    });

    it("ends the half-rear as a tell starts before the lunge's coil", async () => {
        const { creature, shooter } = await standCommon(20);
        await room!.runAuthoritativeSystem((step) =>
            addTrait(step, creature, CommonFeintTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
        await room!.play(0.1);
        expect(creature.get(OneShotClipTrait)?.name).toBe(AshenClip.Notice);

        const refusal = await room!.runAuthoritativeSystem((step) =>
            startCast(step, creature, commonBite, { target: shooter }),
        );
        expect(refusal).toBeUndefined();
        await room!.play(0.1);
        expect(creature.get(OneShotClipTrait)?.name).toBe("");
    });

    it.each([20, 30, 60] as const)(
        "plays its lunge's coil once through its tell's last 0.4 s and its strike once after, at %i ticks a second, on the claw's clock",
        async (tickRate) => {
            const { creature, shooter } = await standCommon(tickRate);
            expect(readTickRate(room!.world)).toBe(tickRate);
            const windUp = commonBite.settings.castSeconds ?? 0;
            expect(windUp).toBe(1);

            //  Past the release, so the strike's play is read too.
            const read = await readBlow(creature, shooter, {
                ticks: Math.ceil((windUp + 0.3) * tickRate),
            });

            const coil = tellSeconds - commonStrikeSeconds;
            const coiling = read.filter(({ clip }) => clip < coil - 1e-3);
            const striking = read.filter(({ clip }) => clip >= coil - 1e-3);
            const { coilSeconds } = commonPlant;
            expect(coiling.length).toBeGreaterThan(
                coilSeconds * tickRate * 0.7,
            );
            expect(coiling.length).toBeLessThan(coilSeconds * tickRate + 2);
            expect(striking.length).toBeGreaterThan(2);
            for (const { speed } of coiling)
                expect(speed).toBeCloseTo(coil / coilSeconds, 6);
            for (const { speed } of striking) expect(speed).toBe(1);
            expect(new Set(coiling.map(({ plays }) => plays)).size).toBe(1);
            expect(new Set(striking.map(({ plays }) => plays)).size).toBe(1);
            for (const { clip, claw } of read)
                expect(clip).toBeCloseTo(claw, 3);
        },
    );

    it("plays a ring-3 common's lunge through its 0.9 s tell's last 0.4 s at the coil's rate, then its strike at its own, on the claw's clock", async () => {
        const { creature, shooter } = await standCreature(
            ShadeKind.Shade,
            30,
            3,
        );
        const windUp = commonBiteDeep.settings.castSeconds ?? 0;
        expect(windUp).toBe(0.9);

        const read = await readBlow(creature, shooter, {
            ticks: Math.ceil((windUp + 0.3) * 30),
            ability: commonBiteDeep,
        });

        //  The coil, short of the clip's cut by the strike its lunge plays.
        const coil = tellSeconds - commonStrikeSeconds;
        //  The release's own tick draws the strike's play from the coil's
        //  end, to the play's stored tenth of a millisecond.
        const coiling = read.filter(({ clip }) => clip < coil - 1e-3);
        const striking = read.filter(({ clip }) => clip >= coil - 1e-3);
        const { coilSeconds } = commonPlant;
        expect(coiling.length).toBeGreaterThan(coilSeconds * 30 * 0.7);
        expect(striking.length).toBeGreaterThan(3);
        for (const { speed } of coiling)
            expect(speed).toBeCloseTo(coil / coilSeconds, 6);
        for (const { speed } of striking) expect(speed).toBe(1);
        //  One play through each, so the room never restarts it.
        expect(new Set(coiling.map(({ plays }) => plays)).size).toBe(1);
        expect(new Set(striking.map(({ plays }) => plays)).size).toBe(1);
        for (const { clip, claw } of read) expect(clip).toBeCloseTo(claw, 3);
    });

    it.each([
        [1, 20],
        [1, 30],
        [1, 60],
        [3, 20],
        [3, 30],
    ] as const)(
        "draws a ring-%i common's lunge on the claw's clock through its release at %i ticks a second, with no jump at the strike",
        async (ring, tickRate) => {
            const { creature, shooter } = await standCreature(
                ShadeKind.Shade,
                tickRate,
                ring,
            );
            const ability = ring === 1 ? commonBite : commonBiteDeep;
            const windUp = ability.settings.castSeconds ?? 0;
            const drawn: { clip: number; claw: number }[] = [];

            await readBlow(creature, shooter, {
                ticks: Math.ceil((windUp + 0.3) * tickRate),
                ability,
                drawn,
            });

            const coil = tellSeconds - commonStrikeSeconds;
            expect(drawn.some(({ claw }) => claw > coil + 0.05)).toBe(true);
            for (const { clip, claw } of drawn)
                expect(clip).toBeCloseTo(claw, 3);
        },
    );

    it.each([
        ["ring-1", 1, commonBite],
        ["ring-1", 2, commonBite],
        ["ring-3", 1, commonBiteDeep],
        ["ring-3", 2, commonBiteDeep],
    ] as const)(
        "draws a %s common's lunge on, never back, through a rate change that puts its release %i thirtieths off the new ticks",
        async (_, offset, ability) => {
            const { creature, shooter } = await standCreature(
                ShadeKind.Shade,
                30,
                ability === commonBite ? 1 : 3,
            );
            const windUp = ability.settings.castSeconds ?? 0;
            const boundary = room!.scheduleBoundary(20, { cause: "debt" });
            if (!boundary.isScheduled) throw new Error("No boundary.");
            //  Cast at 30 a second so the release lands at 20, off the new
            //  rate's ticks.
            let isCast = false;
            for (let tick = 0; tick < 120 && !isCast; tick++)
                await room!.runAuthoritativeSystem((step) => {
                    const now = readGameSeconds(step);
                    const after = now + windUp - boundary.atSeconds;
                    const thirtieths = Math.round(after * 30);
                    if (now >= boundary.atSeconds || after <= 0) return;
                    if (thirtieths % 3 !== offset) return;
                    expect(
                        startCast(step, creature, ability, { target: shooter }),
                    ).toBeUndefined();
                    isCast = true;
                });
            expect(isCast).toBe(true);
            const drawn: { clip: number; claw: number }[] = [];
            const handoffs: {
                before: number;
                after: number;
                isHeld: boolean;
            }[] = [];

            await readBlow(creature, shooter, {
                ticks: Math.ceil((windUp + 0.3) * 30),
                isCast: false,
                drawn,
                handoffs,
            });

            expect(readTickRate(room!.world)).toBe(20);
            //  Drawn between two ticks too: the coil an instant before the
            //  strike's start stands no later than the strike starts.
            expect(handoffs.length).toBeGreaterThan(0);
            //  The coil holds its last frame whole until the strike takes
            //  over, never fading out before it.
            for (const { before, after, isHeld } of handoffs) {
                expect(before).toBeLessThanOrEqual(after + 1e-4);
                expect(isHeld).toBe(true);
            }
            const coil = tellSeconds - commonStrikeSeconds;
            expect(drawn.some(({ claw }) => claw > coil + 0.05)).toBe(true);
            for (let index = 1; index < drawn.length; index++)
                expect(drawn[index].clip).toBeGreaterThanOrEqual(
                    drawn[index - 1].clip - 1e-4,
                );
            for (const { clip, claw } of drawn)
                expect(clip).toBeCloseTo(claw, 3);
        },
        30_000,
    );

    //  A flame-biter bites the lantern again and again, so a coil starts
    //  after the strike before it has played out, from the pose under it.
    it("fades each bite's coil in, and its strike on from the coil with no fade, through three bites in a row", async () => {
        const { creature, shooter } = await standCommon(30);
        const plays: { plays: number; start: number; fade: number }[] = [];
        let bites = 0;
        let after = 0;
        //  Three bites, each cast as soon as the claw's rest allows, and
        //  the last one's strike played through.
        for (let tick = 0; tick < 12 * 30 && after < 1.5 * 30; tick++)
            await room!.runAuthoritativeSystem((step) => {
                const play = creature.get(OneShotClipTrait);
                if (
                    play?.name === AshenClip.Lunge &&
                    play.plays !== plays.at(-1)?.plays
                )
                    plays.push({
                        plays: play.plays,
                        start: play.start,
                        fade: play.fadeSeconds,
                    });
                if (bites === 3) after++;
                else if (
                    !startCast(step, creature, commonBite, { target: shooter })
                )
                    bites++;
            });
        expect(bites).toBe(3);

        //  A coil and a strike a bite.
        expect(plays).toHaveLength(6);
        const coil = tellSeconds - commonStrikeSeconds;
        plays.forEach(({ start, fade }, index) => {
            const isCoil = index % 2 === 0;
            expect(start < coil - 1e-3, `play ${index}`).toBe(isCoil);
            expect(fade, `play ${index}`).toBe(isCoil ? 0.2 : 0);
        });
    });

    it("keeps its lunge's play through a change of rate mid-blow", async () => {
        const { creature, shooter } = await standCommon(30);
        const refusal = await room!.runAuthoritativeSystem((step) =>
            startCast(step, creature, commonBite, { target: shooter }),
        );
        expect(refusal).toBeUndefined();
        //  Past its walk on, into its coil.
        await room!.play(0.7);
        const lunge = creature.get(OneShotClipTrait);
        expect(lunge?.name).toBe(AshenClip.Lunge);
        room!.scheduleBoundary(20);

        const read = await readBlow(creature, shooter, {
            ticks: 30,
            isCast: false,
        });

        expect(readTickRate(room!.world)).toBe(20);
        //  Through its coil, the play it began with; its strike, one more.
        const coil = tellSeconds - commonStrikeSeconds;
        //  The release's own tick draws the strike's play from the coil's
        //  end, to the play's stored tenth of a millisecond.
        const coiling = read.filter(({ clip }) => clip < coil - 1e-3);
        const striking = read.filter(({ clip }) => clip >= coil - 1e-3);
        expect(coiling.length).toBeGreaterThan(3);
        expect(new Set(coiling.map(({ plays }) => plays))).toEqual(
            new Set([lunge?.plays]),
        );
        //  Samples on both sides of the release, and one strike play,
        //  played on to the strike's end within a tick at 20 a second.
        expect(striking.length).toBeGreaterThan(1);
        const strikes = new Set(striking.map(({ plays }) => plays));
        expect(strikes.size).toBe(1);
        expect(strikes.has(lunge?.plays ?? -1)).toBe(false);
        expect(striking.at(-1)!.clip).toBeGreaterThan(
            tellSeconds - 1 / 20 - 1e-3,
        );
        for (const { clip, claw } of read) expect(clip).toBeCloseTo(claw, 3);
    });

    it("writes its stalk's record once, though its speed jitters about a step's edge", async () => {
        const { creature } = await standCommon();
        const key = dumpKey(room!.world, creature);
        const readStalk = () =>
            dumpState(room!.world).entities[key]?.["spawnite:locomotion"] as
                | { mode: string; speed: number; phaseAtSeconds: number }
                | undefined;
        const tickRate = readTickRate(room!.world);
        //  3.375 m/s, the edge between the record's steps of 3.25 and 3.5,
        //  5 cm/s either side on alternate ticks: round a 3 m circle about
        //  Ada, inside its leash to her, facing the way it goes.
        let angle = 0;
        const stalk = async (seconds: number) => {
            for (let tick = 0; tick < seconds * tickRate; tick++) {
                const speed = 3.375 + (tick % 2 === 0 ? -0.05 : 0.05);
                angle += speed / (3 * tickRate);
                await room!.runAuthoritativeSystem((step) =>
                    setTrait(
                        step,
                        creature,
                        TransformTrait,
                        createTransform({
                            position: new Vector3(
                                3 * Math.sin(angle),
                                0,
                                -3 * Math.cos(angle),
                            ),
                            //  Facing -z at no turn, as the engine's
                            //  character does; its travel is along the
                            //  circle's tangent.
                            rotation: new Quaternion().setFromAxisAngle(
                                new Vector3(0, 1, 0),
                                -angle - Math.PI / 2,
                            ),
                        }),
                    ),
                );
            }
        };
        await stalk(1.5);
        const settled = readStalk();
        expect(settled?.speed).toBeGreaterThanOrEqual(3.25);
        expect(settled?.speed).toBeLessThanOrEqual(3.5);

        await stalk(3);

        //  Any write anchors the record anew at its own moment.
        expect(readStalk()).toEqual(settled);
    }, 30_000);

    it.each([
        ["during its rise", 0.2],
        ["once it swells", 0.6],
    ])(
        "keeps a runner's swell %s through a checkpoint's restore, after its fuse was cut",
        async (_, seconds) => {
            const { creature } = await standCreature(
                ShadeKind.Shade,
                30,
                1,
                true,
            );
            //  Planted at the post, its fuse burning from now.
            await room!.runAuthoritativeSystem((step) =>
                addTrait(step, creature, SiegeShadeTrait, {
                    isRunner: true,
                    burstAtSeconds: readGameSeconds(step) + 10,
                }),
            );
            await room!.play(seconds);
            const swelling = creature.get(OneShotClipTrait)!;
            expect(swelling.name).toBe(RunnerClip.SwellRise);
            const checkpoint = captureWorldForTest(room!.world);
            //  Its fuse cut, its swell ends.
            setTraitForTest(creature, SiegeShadeTrait, (shade) => ({
                ...shade,
                burstAtSeconds: -1,
            }));
            await room!.play(0.2);

            expect(
                restoreWorldForTest(room!.world, checkpoint).problems,
            ).toEqual([]);
            await room!.play(0.2);

            expect(creature.get(OneShotClipTrait)!.plays).toBe(swelling.plays);
        },
    );
});

describe("the thrower's records", () => {
    it.each([20, 30, 60] as const)(
        "plays its throw through its wind-up at the wind-up's rate, then at its own, at %i ticks a second, on the claw's clock",
        async (tickRate) => {
            const { creature, shooter } = await standCreature(
                ShadeKind.Caster,
                tickRate,
            );
            const { windUp } = readKindBlowSeconds(ShadeKind.Caster);

            //  Its wind-up, then the clip's release and recovery past it.
            const read = await readBlow(creature, shooter, {
                ticks: Math.ceil((windUp + 0.9) * tickRate),
                ability: throwerBrand,
                clip: ThrowerClip.Throw,
            });

            const windingUp = read.filter(
                ({ clip }) => clip < tellSeconds - 1e-3,
            );
            const released = read.filter(
                ({ clip }) => clip >= tellSeconds - 1e-3,
            );
            expect(windingUp.length).toBeGreaterThan(windUp * tickRate * 0.8);
            expect(released.length).toBeGreaterThan(tickRate / 2);
            for (const { speed } of windingUp)
                expect(speed).toBeCloseTo(tellSeconds / windUp, 6);
            for (const { speed } of released) expect(speed).toBe(1);
            //  One play through each, so the room never restarts it.
            expect(new Set(windingUp.map(({ plays }) => plays)).size).toBe(1);
            expect(new Set(released.map(({ plays }) => plays)).size).toBe(1);
            for (const { clip, claw } of read)
                expect(clip).toBeCloseTo(claw, 3);
        },
    );
});

describe("the runner's records", () => {
    it("holds its run until it plants, then rises into its swell and holds the swell through its fuse", async () => {
        const { creature } = await standCreature(ShadeKind.Shade, 30, 1, true);
        const key = dumpKey(room!.world, creature);
        const readMode = () =>
            (
                dumpState(room!.world).entities[key]?.[
                    "spawnite:locomotion"
                ] as { mode: string } | undefined
            )?.mode;
        await room!.runAuthoritativeSystem((step) =>
            addTrait(step, creature, SiegeShadeTrait, { isRunner: true }),
        );
        await room!.play(0.6);
        expect(creature.get(OneShotClipTrait)?.name).not.toBe(
            RunnerClip.SwellRise,
        );
        expect(readMode()).toBe(AshenMode.Prowl);

        await room!.runAuthoritativeSystem((step) =>
            setTrait(step, creature, SiegeShadeTrait, {
                burstAtSeconds: readGameSeconds(step) + 1.5,
            }),
        );
        await room!.play(0.2);
        expect(creature.get(OneShotClipTrait)?.name).toBe(RunnerClip.SwellRise);

        await room!.play(0.4);
        expect(readMode()).toBe(AshenMode.Channel);
    });
});

describe("a recorded creature's channel", () => {
    it("stops a runner's swell when its fuse is cut mid-rise, and rises again when it restarts", async () => {
        const { creature } = await standCreature(ShadeKind.Shade, 30, 1, true);
        const key = dumpKey(room!.world, creature);
        const readMode = () =>
            (
                dumpState(room!.world).entities[key]?.[
                    "spawnite:locomotion"
                ] as { mode: string } | undefined
            )?.mode;
        const startFuse = () =>
            room!.runAuthoritativeSystem((step) => {
                const fuse = {
                    isRunner: true,
                    burstAtSeconds: readGameSeconds(step) + 10,
                };
                if (creature.has(SiegeShadeTrait))
                    setTrait(step, creature, SiegeShadeTrait, fuse);
                else addTrait(step, creature, SiegeShadeTrait, fuse);
            });
        await startFuse();
        await room!.play(0.1);
        const rising = creature.get(OneShotClipTrait)!;
        expect(rising.name).toBe(RunnerClip.SwellRise);

        //  Its fuse cut, its swell ends short of the loop.
        setTraitForTest(creature, SiegeShadeTrait, (shade) => ({
            ...shade,
            burstAtSeconds: -1,
        }));
        await room!.play(0.1);
        expect(creature.get(OneShotClipTrait)?.name).toBe("");
        expect(readMode()).toBe(AshenMode.Prowl);

        await startFuse();
        await room!.play(0.1);
        const again = creature.get(OneShotClipTrait)!;
        expect(again.name).toBe(RunnerClip.SwellRise);
        expect(again.plays).toBeGreaterThan(rising.plays);
    });

    it("reads a planted runner's fuse, health, feint and notice a field at a time, with no copy of their records, through its rise, channel and cut", async () => {
        const { creature } = await standCreature(ShadeKind.Shade, 30, 1, true);
        const key = dumpKey(room!.world, creature);
        const readMode = () =>
            (
                dumpState(room!.world).entities[key]?.[
                    "spawnite:locomotion"
                ] as { mode: string } | undefined
            )?.mode;
        await room!.runAuthoritativeSystem((step) =>
            addTrait(step, creature, SiegeShadeTrait, {
                isRunner: true,
                burstAtSeconds: readGameSeconds(step) + 10,
            }),
        );
        await room!.play(0.1);
        expect(creature.get(OneShotClipTrait)?.name).toBe(RunnerClip.SwellRise);
        //  The pass once more on a tick of the burning fuse, its reads of
        //  the creature's records counted.
        const prototype = Number.prototype as unknown as {
            get(trait: unknown): unknown;
        };
        const copied = new Set<unknown>();
        await room!.runAuthoritativeSystem((step) => {
            const get = vi.spyOn(prototype, "get");
            try {
                writeAshenRecords(step);
            } finally {
                for (const [index, [trait]] of get.mock.calls.entries())
                    if (get.mock.contexts[index] === creature)
                        copied.add(trait);
                get.mockRestore();
            }
        });
        for (const trait of [
            SiegeShadeTrait,
            HealthTrait,
            CommonFeintTrait,
            ShadeNoticeTrait,
        ])
            expect(copied.has(trait)).toBe(false);
        await room!.play(0.4);
        expect(readMode()).toBe(AshenMode.Channel);
        setTraitForTest(creature, SiegeShadeTrait, (shade) => ({
            ...shade,
            burstAtSeconds: -1,
        }));
        await room!.play(0.3);
        expect(readMode()).toBe(AshenMode.Prowl);
    });
});

//  A recorded creature recoils at most once a window, which is its own:
//  a hit inside it, from any shooter, knocks it and writes no clip, so the
//  room and every page pose its zones on the walk the one record holds.
describe("a recorded creature's recoil window", () => {
    const hitClips: string[] = [
        AshenClip.HitLeft,
        AshenClip.HitRight,
        RunnerClip.HitLeft,
        RunnerClip.HitRight,
        ThrowerClip.HitLeft,
        ThrowerClip.HitRight,
    ];
    it.each([
        ["common", ShadeKind.Shade, false],
        ["runner", ShadeKind.Shade, true],
        ["thrower", ShadeKind.Caster, false],
    ] as const)(
        "knocks a %s on a hit inside its window from either shooter, and writes the walk's record on the room and a page",
        async (_, kind, isRunner) => {
            const { creature, shooter } = await standCreature(
                kind,
                30,
                1,
                isRunner,
            );
            const bo = await room!.joinPage({ name: "Bo" });
            const [bos] = readControlled(room!.world, bo.player);
            if (!bos) throw new Error("Bo's page has no woodsman.");
            const hit = async (source: Entity) => {
                await room!.runAuthoritativeSystem((step) =>
                    dealDamage(step, creature, { amount: 10, source }),
                );
                await room!.play(0.1);
            };
            await hit(shooter);
            const first = creature.get(OneShotClipTrait)!;
            expect(hitClips).toContain(first.name);
            knocks.length = 0;
            //  0.3 s and 0.6 s after it: inside its window, from Ada and
            //  from Bo, each knocked and neither recoiled.
            await room!.play(0.1);
            await hit(shooter);
            await room!.play(0.1);
            await hit(bos);
            expect(knocks).toHaveLength(2);
            expect(creature.get(OneShotClipTrait)).toEqual(first);
            //  Bo's page holds the same record, so it draws the walk once
            //  the first recoil has run, where the room poses the zones.
            await room!.play(0.1);
            expect(bo.findPageEntity(creature)?.get(OneShotClipTrait)).toEqual(
                first,
            );
            //  Past the window, the next hit recoils again.
            await room!.play(0.3);
            await hit(bos);
            const next = creature.get(OneShotClipTrait)!;
            expect(next.atSeconds).toBeGreaterThan(first.atSeconds);
            expect(hitClips).toContain(next.name);
        },
    );

    it("keeps a common's window through a feint that takes its clip's place", async () => {
        const { creature, shooter } = await standCommon(30);
        const hit = async () => {
            await room!.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 10, source: shooter }),
            );
            await room!.play(0.1);
        };
        await hit();
        const first = creature.get(OneShotClipTrait)!;
        expect(hitClips).toContain(first.name);
        //  Its recoil run, a feint takes the record 0.55 s after the hit.
        await room!.play(0.45);
        await room!.runAuthoritativeSystem((step) =>
            addTrait(step, creature, CommonFeintTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
        await room!.play(0.05);
        expect(creature.get(OneShotClipTrait)?.name).toBe(AshenClip.Notice);
        //  0.65 s after the first: inside its window.
        await hit();
        const after = creature.get(OneShotClipTrait)!;
        expect(
            hitClips.includes(after.name) && after.atSeconds > first.atSeconds,
        ).toBe(false);
    });
});
