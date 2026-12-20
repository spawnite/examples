// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    addOrSetTrait,
    CharacterCapsuleTrait,
    ChaseTrait,
    createQuery,
    dealDamage,
    HealthTrait,
    requireAuthority,
    spawn,
    TargetableTrait,
    Faction,
    teleport,
    TransformTrait,
    ModelTrait,
    PrefabTrait,
    readField,
    readGameSeconds,
    readSecondsUntil,
    destroy,
    setTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { readGroundHeight } from "../../src/night/ground";
import {
    addTellClock,
    CommonFeintTrait,
    CommonRingTrait,
    createShadeTraits,
    holdsTurn,
    readTurnSlot,
    readShadeScale,
    readTellOpenAtSeconds,
    ShadeKind,
    ShadeTrait,
    shadeCapsules,
    strikeAt,
    TellClockTrait,
} from "../../src/night/shades";
import {
    commonPlaces,
    readCommonBeat,
    startingKnobs,
    type NightKnobOverrides,
} from "../../src/night/table";
import { setNightKnobs } from "../../src/night/knobs";
import { Spark } from "../../src/lantern/sparks";
import { stepCommonBeats } from "../../src/night/beat";
import { CastingTrait } from "@spawnite/engine/abilities";
import { ashenPrefab, throwerPrefab } from "../../src/creatures/ashenPrefab";
import { ashenModelName, throwerModelName } from "../../src/weapons/ashenNames";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { readCoreZone, readHitZones } from "../../src/weapons/cores";
import { readRiseCost } from "../../src/gathering/resources";
import models from "../../src/models.json";
import {
    guardianScale,
    heavyScale,
    throwerScale,
    wardenScale,
} from "../../src/creatures/kindScales";
import {
    endWait,
    openNight,
    quickenReleases,
    stepPastReady,
    type NightScene,
} from "./scene";
import { giveMaterials } from "./saveFixture";
import { writeStart } from "./startNight";

//  These cases run on the engine's 100 m meadow, whose valley has the Pine
//  at its middle, as the night's watchers and the bench read it.
vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const nightStart = cycleSeconds - nightSeconds;
const shades = createQuery(ShadeTrait, TransformTrait);
const siegeShades = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);
const sieges = createQuery(SiegeTrait);

/** The look each kind stands in, as its view draws it: each baked file
 *  to its top at its draw scale, the watcher's hood, and the thrower's and
 *  the heavy's rest poses. */
const lookHeights: Record<ShadeKind, number> = {
    [ShadeKind.Shade]: models.ashen.bounds.max[1],
    [ShadeKind.Watcher]: models.watcher.bounds.max[1],
    //  The thrower and the heavy on the common's rig, each drawn at its
    //  scale.
    [ShadeKind.Caster]: models["ashen-thrower"].bounds.max[1] * throwerScale,
    [ShadeKind.Breaker]: models["ashen-heavy"].bounds.max[1] * heavyScale,
    //  The heavy at the guardian's scale.
    [ShadeKind.Guardian]:
        models["ashen-heavy"].bounds.max[1] * heavyScale * guardianScale,
    //  The warden's crown, where the heavy's head stands at its scale: its
    //  antlers rise past it, thin tines a shot passes through, as through
    //  a tree's twigs, so no zone reaches them.
    [ShadeKind.Warden]:
        models["ashen-heavy"].bounds.max[1] * heavyScale * wardenScale,
};

/** The capsule each of `found` carries, by its kind. */
function readCapsules(found: Iterable<Entity>, into: Map<ShadeKind, object>) {
    for (const shade of found) {
        const kind = shade.get(ShadeTrait)?.kind;
        const capsule = shade.get(CharacterCapsuleTrait);
        if (kind === undefined) continue;
        into.set(kind, {
            radius: capsule?.radius,
            height: capsule?.height,
            pushSpeedShare: capsule?.pushSpeedShare,
        });
    }
}

/** Rings the bell for a defender standing in the light, who stakes the
 *  night to `level`. */
function ringBell(night: NightScene, level: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(1, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player: Entity = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    giveMaterials(night.world, player, readRiseCost(level));
    writeStart(night.world, player);
    night.step(1 / 60);
    stepPastReady(night);
}

describe("a creature's body", () => {
    it("cuts each kind a siege brings to its look: the common, the thrower and the heavy", async () => {
        //  The night to level 7 brings throwers from its second wave and
        //  a heavy in its last.
        const night = await openNight({
            second: nightStart + 1,
            level: 6,
            //  The rise to 7 takes a spark.
            sparks: [Spark.Any],
        });
        ringBell(night, 7);
        quickenReleases(night);
        const seen = new Map<ShadeKind, object>();
        for (let second = 0; second < 240; second++) {
            const siege = night.world.queryFirst(sieges)?.get(SiegeTrait);
            if (siege?.stage === SiegeStage.Held) break;
            //  The case reads the waves' bodies, not the gaps between them.
            endWait(night);
            readCapsules(night.world.query(siegeShades), seen);
            //  Each wave falls at once, so the next comes out.
            for (const shade of night.world.query(shades))
                dealDamage(requireAuthority(night.world), shade, {
                    amount: 1000,
                });
            night.step(1);
        }
        expect(Object.fromEntries(seen)).toEqual({
            [ShadeKind.Shade]: shadeCapsules[ShadeKind.Shade],
            [ShadeKind.Caster]: shadeCapsules[ShadeKind.Caster],
            [ShadeKind.Breaker]: shadeCapsules[ShadeKind.Breaker],
        });
        //  Every wave of the night is the case: 36.8 s at a load of about
        //  35.
    }, 120_000);

    it("reaches each kind's drawn top with its shot body, its spark inside it", () => {
        for (const kind of Object.values(ShadeKind)) {
            const { radius, height } = shadeCapsules[kind];
            //  The body it walks in stays the room's: never over the 0.35 m
            //  navmesh's walker on the common, the bulk of a siege, so it
            //  walks the mesh with no clearance read.
            if (kind === ShadeKind.Shade)
                expect(radius).toBeLessThanOrEqual(0.35);
            //  A shot meets the capsule and every zone, which reach the
            //  look's top, whatever the capsule's height.
            const top = Math.max(
                height,
                ...readHitZones(kind).map(
                    ({ at, to, radius: reach }) =>
                        Math.max(at.y, to?.y ?? at.y) + reach,
                ),
            );
            //  Within 12 cm, or that share of the warden's scale over the
            //  heavy's, as its whole body is drawn larger.
            const slack = 0.12 * (kind === ShadeKind.Warden ? wardenScale : 1);
            expect(top, kind).toBeGreaterThanOrEqual(lookHeights[kind] - slack);
            expect(top, kind).toBeLessThanOrEqual(lookHeights[kind] + slack);
            if (kind === ShadeKind.Watcher) continue;
            const { at, radius: core } = readCoreZone(kind);
            expect(at.y - core, kind).toBeGreaterThanOrEqual(0);
            expect(at.y + core, kind).toBeLessThanOrEqual(top);
        }
    });

    it("gives a watcher no spark to strike, and a shot at it no health to take", () => {
        expect(
            readHitZones(ShadeKind.Watcher).map(({ multiplier }) => multiplier),
        ).not.toContain(2);
    });
});

describe("a creature's model", () => {
    it("dresses every common Ashen and every thrower in its model and its prefab, which its herd draws, and no other kind", async () => {
        const night = await openNight({ second: 600 });
        const writer = requireAuthority(night.world);
        const worn = (kind: ShadeKind) => {
            const creature = spawn(writer, {
                position: [0, 0, 0],
                scale: readShadeScale(kind),
                traits: createShadeTraits(kind, null),
            });
            return [
                readField(creature, ModelTrait, "name"),
                readField(creature, PrefabTrait, "name"),
            ];
        };

        expect(worn(ShadeKind.Shade)).toEqual([
            ashenModelName,
            ashenPrefab.name,
        ]);
        expect(worn(ShadeKind.Caster)).toEqual([
            throwerModelName,
            throwerPrefab.name,
        ]);
        for (const kind of [ShadeKind.Breaker, ShadeKind.Watcher])
            expect(worn(kind)).toEqual([undefined, undefined]);
    });
});

describe("a player's tell clock", () => {
    /** The beat with one wind-up at a time on a player, in every ring. */
    const oneSlot = { slots: 1, wideSlots: 1 };

    it("lets one common on a player tell at a time with one slot, the next a ring's spacing after the last began and never before it ended, and bars none from a wall", async () => {
        //  Noon: no night's creature but these.
        const night = await openNight({ second: 600 });
        const writer = requireAuthority(night.world);
        //  Out on the open meadow, clear of the Pine at its middle.
        const at = (x: number, z: number): [number, number, number] => [
            x,
            readGroundHeight(night.world, x, z),
            z,
        ];
        const character = spawn(writer, {
            position: at(20, 20),
            traits: [
                TargetableTrait({ faction: Faction.Friendly }),
                HealthTrait({ current: 100, maximum: 100 }),
            ],
        });
        addTellClock(writer, character);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => setNightKnobs(step, { beat: oneSlot }),
        );
        const wall = spawn(writer, {
            position: at(31.4, 20),
            traits: [
                TargetableTrait({ faction: Faction.Friendly }),
                HealthTrait({ current: 100, maximum: 100 }),
            ],
        });
        //  Three planted round her at 1.5 to 1.6 m, the nearest first, and
        //  one at 2.9 m, past where a common plants.
        const spawnCommon = (target: Entity, x: number, z: number) =>
            spawn(writer, {
                position: at(x, z),
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, null),
                    TargetableTrait,
                    HealthTrait({ current: 30, maximum: 30 }),
                    ChaseTrait({ target, speed: 0, reach: 4 }),
                ],
            });
        const planted = [
            spawnCommon(character, 21.5, 20),
            spawnCommon(character, 20, 21.6),
            spawnCommon(character, 18.6, 19.2),
        ];
        const far = spawnCommon(character, 20, 17.1);
        const run = (strike: (step: AuthoritativeStep) => void) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                strike,
            );
        const strikeAll = () =>
            run((step) => {
                for (const common of [...planted, far])
                    strikeAt(step, common, { target: character });
            });
        const starts: { common: Entity; atSeconds: number }[] = [];
        let mostTelling = 0;
        for (let tick = 0; tick < 4 * 60; tick++) {
            strikeAll();
            const telling = [...planted, far].filter((one) =>
                one.has(CastingTrait),
            );
            mostTelling = Math.max(mostTelling, telling.length);
            const clock = character.get(TellClockTrait);
            if (
                clock?.turn &&
                clock.tellAtSeconds >= 0 &&
                starts.at(-1)?.atSeconds !== clock.startAtSeconds
            )
                starts.push({
                    common: clock.turn,
                    atSeconds: clock.startAtSeconds,
                });
        }
        expect(mostTelling).toBe(1);
        expect(starts.length).toBeGreaterThanOrEqual(2);
        //  The nearest tells first, and the one past its plant never does.
        expect(starts[0]?.common).toBe(planted[0]);
        expect(starts.some(({ common }) => common === far)).toBe(false);
        //  Ring 1's spacing between two tells' starts, each after the last
        //  one's 1.0 s tell ended.
        const spacing = readCommonBeat(1).spacingSeconds;
        for (let index = 1; index < starts.length; index++) {
            const gap =
                (starts[index]?.atSeconds ?? 0) -
                (starts[index - 1]?.atSeconds ?? 0);
            expect(gap).toBeGreaterThanOrEqual(spacing - 1e-6);
            expect(gap).toBeLessThan(spacing + 0.1);
        }
        //  Each tell landed its bite on her.
        expect(character.get(HealthTrait)?.current).toBeLessThan(100);
        //  A wall carries no clock: all three wind up on it at once.
        const onWall = [0, 0.4, -0.4].map((z) => spawnCommon(wall, 30, 20 + z));
        run((step) => {
            for (const common of onWall)
                expect(strikeAt(step, common, { target: wall })).toBe(true);
        });
        expect(onWall.every((one) => one.has(CastingTrait))).toBe(true);
    });

    /** A player at noon on the open meadow, her clock on the beat's
     *  `beat` knobs, and `places` commons planted round her, each of
     *  `ring`, every one striking at her each tick for `seconds`. Answers
     *  the tells' starts with their bearings round her, and the most that
     *  told at once. */
    async function tellRound(
        beat: NightKnobOverrides["beat"],
        places: readonly (readonly [number, number])[],
        {
            ring = 1,
            seconds = 6,
            held = [],
            each,
        }: {
            ring?: number;
            seconds?: number;
            /** The commons, by index, whose strikes something holds. */
            held?: readonly number[];
            /** Run in each tick's step before the strikes. */
            each?: (
                step: AuthoritativeStep,
                tick: number,
                commons: Entity[],
                character: Entity,
            ) => void;
        } = {},
    ) {
        const night = await openNight({ second: 600 });
        const writer = requireAuthority(night.world);
        const at = (x: number, z: number): [number, number, number] => [
            x,
            readGroundHeight(night.world, x, z),
            z,
        ];
        const character = spawn(writer, {
            position: at(20, 20),
            traits: [
                TargetableTrait({ faction: Faction.Friendly }),
                HealthTrait({ current: 1000, maximum: 1000 }),
            ],
        });
        addTellClock(writer, character);
        const commons = places.map(([x, z]) =>
            spawn(writer, {
                position: at(20 + x, 20 + z),
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, null),
                    TargetableTrait,
                    HealthTrait({ current: 30, maximum: 30 }),
                    ChaseTrait({ target: character, speed: 0, reach: 4 }),
                ],
            }),
        );
        const run = (strike: (step: AuthoritativeStep) => void) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                strike,
            );
        run((step) => {
            setNightKnobs(step, { beat });
            for (const common of commons)
                addOrSetTrait(step, common, CommonRingTrait, { ring });
        });
        const starts: { common: Entity; atSeconds: number }[] = [];
        let mostTelling = 0;
        const together: Entity[][] = [];
        const wasTelling = new Set<Entity>();
        for (let tick = 0; tick < seconds * 60; tick++) {
            run((step) => {
                each?.(step, tick, commons, character);
                commons.forEach((common, index) => {
                    if (common.isAlive())
                        strikeAt(step, common, {
                            target: character,
                            isHeld: held.includes(index),
                        });
                });
            });
            const telling = commons.filter(
                (one) => one.isAlive() && one.has(CastingTrait),
            );
            mostTelling = Math.max(mostTelling, telling.length);
            if (telling.length > 1) together.push(telling);
            for (const common of commons) {
                const isTelling = telling.includes(common);
                if (isTelling && !wasTelling.has(common))
                    starts.push({
                        common,
                        atSeconds: readGameSeconds(night.world),
                    });
                if (isTelling) wasTelling.add(common);
                else wasTelling.delete(common);
            }
        }
        const bearing = (common: Entity) => {
            const index = commons.indexOf(common);
            const [x, z] = places[index] ?? [0, 0];
            return Math.atan2(z, x);
        };
        return { commons, starts, mostTelling, together, bearing, character };
    }

    it("lets two commons tell on a player at once as the beat starts, their starts the stagger apart, from two sides", async () => {
        //  East, north and a third 23 degrees round from east, all within
        //  their plant.
        const { commons, starts, mostTelling, together, bearing } =
            await tellRound({}, [
                [1.5, 0],
                [0, 1.6],
                [1.45, 0.65],
            ]);
        expect(mostTelling).toBe(2);
        const sorted = starts
            .map(({ atSeconds }) => atSeconds)
            .sort((a, b) => a - b);
        for (let index = 1; index < sorted.length; index++)
            expect(
                (sorted[index] ?? 0) - (sorted[index - 1] ?? 0),
            ).toBeGreaterThanOrEqual(startingKnobs.beat.staggerSeconds - 1e-6);
        //  Never the east two together: a quarter turn apart or more.
        for (const pair of together) {
            const [first, second] = pair;
            const turn = Math.abs(bearing(first) - bearing(second));
            expect(Math.min(turn, 2 * Math.PI - turn)).toBeGreaterThanOrEqual(
                Math.PI / 2 - 1e-6,
            );
        }
        expect(together.length).toBeGreaterThan(0);
        expect(
            commons.every((one) => starts.some(({ common }) => common === one)),
        ).toBe(true);
    });

    it("widens the beat to three at once from ring 3 as the beat starts, and keeps two below it", async () => {
        //  Three a third of a turn apart round her.
        const round = [0, 1, 2].map(
            (third) =>
                [
                    1.5 * Math.cos((third * 1.5 * Math.PI) / 3),
                    1.5 * Math.sin((third * 1.5 * Math.PI) / 3),
                ] as const,
        );
        //  A ring 3 tell runs 0.9 s, so three overlap only where each
        //  starts under 0.45 s after the last.
        expect(2 * startingKnobs.beat.staggerSeconds).toBeLessThan(
            readCommonBeat(3).tellSeconds,
        );
        const wide = await tellRound({}, round, { ring: 3 });
        expect(wide.mostTelling).toBe(3);
        const narrow = await tellRound({}, round, { ring: 1 });
        expect(narrow.mostTelling).toBe(2);
    });

    it("starts each tell on the first tick its stagger allows", async () => {
        const { starts } = await tellRound({}, [
            [1.5, 0],
            [0, 1.6],
            [-1.55, 0],
        ]);
        const sorted = starts
            .map(({ atSeconds }) => atSeconds)
            .sort((a, b) => a - b);
        //  No start a tick late: within half a tick of the stagger.
        expect(sorted.length).toBeGreaterThan(1);
        expect((sorted[1] ?? 0) - (sorted[0] ?? 0)).toBeLessThan(
            startingKnobs.beat.staggerSeconds + 0.5 / 60,
        );
    });

    it("gives up a turn whose common came round to the side of a tell before its own began", async () => {
        //  East, telling at once, and north, 3.2 m off and out of its
        //  plant, which takes the second turn and holds it untold.
        let isMoved = false;
        const { starts, commons, together } = await tellRound(
            {},
            [
                [1.7, 0],
                [0, 3.2],
            ],
            {
                seconds: 1.2,
                each: (step, tick, [, north], character) => {
                    const clock = character.get(TellClockTrait);
                    if (isMoved || !clock || !north || !holdsTurn(clock, north))
                        return;
                    //  It comes round inside the east one's quarter turn,
                    //  within its plant.
                    const at = character.get(TransformTrait)?.position;
                    if (!at) return;
                    teleport(step, north, {
                        position: {
                            x: at.x + 1.7 * Math.cos(Math.PI / 3),
                            y: at.y,
                            z: at.z + 1.7 * Math.sin(Math.PI / 3),
                        },
                    });
                    isMoved = true;
                },
            },
        );
        expect(isMoved).toBe(true);
        expect(starts.some(({ common }) => common === commons[0])).toBe(true);
        expect(together).toEqual([]);
    });

    it.each([
        ["one slot", { slots: 1, wideSlots: 1 }],
        ["two slots", {}],
    ] as const)(
        "passes a lapsed turn to a farther common on its side, with %s, rather than back to the nearer one that cannot tell",
        async (_name, beat) => {
            //  The nearer, east, never starts its tell; the farther, 60
            //  degrees round, can.
            const { starts, commons } = await tellRound(
                beat,
                [
                    [1.5, 0],
                    [
                        1.65 * Math.cos(Math.PI / 3),
                        1.65 * Math.sin(Math.PI / 3),
                    ],
                ],
                { seconds: 8, held: [0] },
            );
            expect(starts.some(({ common }) => common === commons[1])).toBe(
                true,
            );
        },
    );

    it("starts no tell from the side of one under way, though its common came round on the step its stagger opened", async () => {
        //  East, telling at once, and north, out of its plant, holding the
        //  second turn untold until it steps in 40 degrees from the east
        //  one as its tell may start.
        let isMoved = false;
        const { together } = await tellRound(
            {},
            [
                [1.7, 0],
                [0, 3.2],
            ],
            {
                seconds: 1.5,
                each: (step, _tick, [, north], character) => {
                    const clock = character.get(TellClockTrait);
                    if (isMoved || !clock || !north || !holdsTurn(clock, north))
                        return;
                    if (
                        readSecondsUntil(step, readTellOpenAtSeconds(clock)) > 0
                    )
                        return;
                    const at = character.get(TransformTrait)?.position;
                    if (!at) return;
                    teleport(step, north, {
                        position: {
                            x: at.x + 1.7 * Math.cos((40 * Math.PI) / 180),
                            y: at.y,
                            z: at.z + 1.7 * Math.sin((40 * Math.PI) / 180),
                        },
                    });
                    isMoved = true;
                },
            },
        );
        expect(isMoved).toBe(true);
        expect(together).toEqual([]);
    });

    it("ends the last tell as its common is destroyed in it, with one slot", async () => {
        let goneAt = -1;
        let endAt = Infinity;
        let isFreed = false;
        await tellRound({ slots: 1, wideSlots: 1 }, [[1.5, 0]], {
            seconds: 1,
            each: (step, _tick, [common], character) => {
                const clock = character.get(TellClockTrait);
                if (!clock) return;
                if (goneAt >= 0) {
                    if (endAt === Infinity) {
                        endAt = clock.endAtSeconds;
                        isFreed =
                            clock.turn === null && clock.tellAtSeconds < 0;
                    }
                    return;
                }
                if (!common?.has(CastingTrait)) return;
                goneAt = readGameSeconds(step);
                destroy(step, common);
            },
        });
        expect(goneAt).toBeGreaterThan(0);
        expect(isFreed).toBe(true);
        expect(endAt).toBeLessThan(goneAt + 2 / 60);
    });

    it("ends the last tell as its common is destroyed after the clocks settle, though another takes its slot on the same step", async () => {
        //  East, telling, and one beside it on its side, which takes no turn
        //  while east tells.
        let goneAt = -1;
        let endAt = Infinity;
        let tellingFor = 0;
        await tellRound(
            {},
            [
                [1.7, 0],
                [2.6, 1.5],
            ],
            {
                seconds: 1.5,
                each: (step, _tick, [east, beside], character) => {
                    if (goneAt >= 0 || !east || !beside) return;
                    if (!east.has(CastingTrait) || beside.has(CastingTrait))
                        return;
                    if (++tellingFor < 30) return;
                    goneAt = readGameSeconds(step);
                    //  Destroyed after this step's settle, as a siege's
                    //  advance destroys one, then the beat.
                    destroy(step, east);
                    stepCommonBeats(step);
                    endAt =
                        character.get(TellClockTrait)?.endAtSeconds ?? Infinity;
                },
            },
        );
        expect(goneAt).toBeGreaterThan(0);
        expect(endAt).toBeLessThanOrEqual(goneAt);
    });

    it("keeps an untold turn beside a tell freed earlier on the same step", async () => {
        //  East, telling at once, and north, out of its plant, holding the
        //  second turn untold.
        let movedAt = -1;
        let keptAt = -1;
        let isKept: boolean | null = null;
        await tellRound(
            {},
            [
                [1.7, 0],
                [0, 3.2],
            ],
            {
                seconds: 1.5,
                each: (step, tick, [east, north], character) => {
                    const clock = character.get(TellClockTrait);
                    if (!clock || !east || !north) return;
                    const slot = readTurnSlot(clock, north);
                    if (movedAt >= 0) {
                        if (isKept === null)
                            isKept = !!slot && clock[slot.at] === keptAt;
                        return;
                    }
                    if (!east.has(CastingTrait) || !slot) return;
                    //  The east one turns away mid tell, so the step frees
                    //  its turn, and the north one comes round inside its
                    //  side on the same step.
                    setTrait(step, east, ChaseTrait, { target: null });
                    const at = character.get(TransformTrait)?.position;
                    if (!at) return;
                    teleport(step, north, {
                        position: {
                            x: at.x + 3.2 * Math.cos(Math.PI / 4),
                            y: at.y,
                            z: at.z + 3.2 * Math.sin(Math.PI / 4),
                        },
                    });
                    keptAt = clock[slot.at];
                    movedAt = tick;
                },
            },
        );
        expect(movedAt).toBeGreaterThanOrEqual(0);
        expect(isKept).toBe(true);
    });

    it("frees a turn untold once its common hunts the player no more", async () => {
        let freedAt = -1;
        let leftAt = -1;
        await tellRound(
            {},
            [
                [1.7, 0],
                [0, 3.2],
            ],
            {
                seconds: 2,
                each: (step, tick, all, character) => {
                    const clock = character.get(TellClockTrait);
                    const north = all[1];
                    if (!clock || !north) return;
                    if (leftAt < 0 && holdsTurn(clock, north)) {
                        //  It turns away before its tell, and so does the
                        //  east one, so no common hunts her.
                        for (const common of all)
                            setTrait(step, common, ChaseTrait, {
                                target: null,
                            });
                        leftAt = tick;
                    } else if (
                        leftAt >= 0 &&
                        freedAt < 0 &&
                        !holdsTurn(clock, north)
                    )
                        freedAt = tick;
                },
            },
        );
        expect(leftAt).toBeGreaterThanOrEqual(0);
        expect(freedAt - leftAt).toBeLessThanOrEqual(2);
    });

    it("frees the turn when its tell is cancelled, so the next waits only for the spacing with one slot", async () => {
        const night = await openNight({ second: 600 });
        const writer = requireAuthority(night.world);
        const at = (x: number, z: number): [number, number, number] => [
            x,
            readGroundHeight(night.world, x, z),
            z,
        ];
        const character = spawn(writer, {
            position: at(20, 20),
            traits: [
                TargetableTrait({ faction: Faction.Friendly }),
                HealthTrait({ current: 100, maximum: 100 }),
            ],
        });
        addTellClock(writer, character);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => setNightKnobs(step, { beat: oneSlot }),
        );
        const common = spawn(writer, {
            position: at(21.5, 20),
            traits: [
                ...createShadeTraits(ShadeKind.Shade, null),
                TargetableTrait,
                HealthTrait({ current: 30, maximum: 30 }),
                ChaseTrait({ target: character, speed: 0, reach: 4 }),
            ],
        });
        const run = (strike: (step: AuthoritativeStep) => void) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                strike,
            );
        for (let tick = 0; tick < 30 && !common.has(CastingTrait); tick++)
            run((step) => strikeAt(step, common, { target: character }));
        const started = character.get(TellClockTrait);
        expect(started?.turn).toBe(common);
        expect(started?.tellAtSeconds).toBeGreaterThanOrEqual(0);
        //  A flinch holds it a third of the way in: the tell is cancelled.
        night.step(0.3);
        run((step) =>
            strikeAt(step, common, { target: character, isHeld: true }),
        );
        night.step(1 / 60);
        const ended = character.get(TellClockTrait);
        expect(common.has(CastingTrait)).toBe(false);
        expect(ended?.turn).toBeNull();
        expect(ended?.endAtSeconds).toBeLessThan(
            (started?.startAtSeconds ?? 0) + 0.5,
        );
        expect(readTellOpenAtSeconds(ended!)).toBeCloseTo(
            (started?.startAtSeconds ?? 0) + readCommonBeat(1).spacingSeconds,
        );
        expect(character.get(HealthTrait)?.current).toBe(100);
    });
    it("holds a common picked next off its tell until its feint ends, even from within its plant", async () => {
        const night = await openNight({ second: 600 });
        const writer = requireAuthority(night.world);
        const at = (x: number, z: number): [number, number, number] => [
            x,
            readGroundHeight(night.world, x, z),
            z,
        ];
        const character = spawn(writer, {
            position: at(20, 20),
            traits: [
                TargetableTrait({ faction: Faction.Friendly }),
                HealthTrait({ current: 100, maximum: 100 }),
            ],
        });
        addTellClock(writer, character);
        //  Already within its plant, as a common that rested beside her
        //  after its bite stands when the clock picks it.
        const common = spawn(writer, {
            position: at(21.6, 20),
            traits: [
                ...createShadeTraits(ShadeKind.Shade, null),
                TargetableTrait,
                HealthTrait({ current: 30, maximum: 30 }),
                ChaseTrait({ target: character, speed: 0, reach: 4 }),
            ],
        });
        const run = (strike: (step: AuthoritativeStep) => void) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                strike,
            );
        let feintAt = -1;
        run((step) => {
            feintAt = readGameSeconds(step);
            setTrait(step, character, TellClockTrait, {
                turn: common,
                turnAtSeconds: feintAt,
                pickAtSeconds: feintAt,
            });
            addOrSetTrait(step, common, CommonFeintTrait, {
                atSeconds: feintAt,
            });
        });
        let toldAt = -1;
        for (let tick = 0; tick < 60 && toldAt < 0; tick++)
            run((step) => {
                if (strikeAt(step, common, { target: character }))
                    toldAt = readGameSeconds(step);
            });
        expect(toldAt).toBeGreaterThanOrEqual(
            feintAt + commonPlaces.feintSeconds - 1e-6,
        );
        //  On the first tick the feint has ended, at 60 a second.
        expect(toldAt).toBeLessThan(
            feintAt + commonPlaces.feintSeconds + 1 / 60 - 1e-6,
        );
    });
});
