// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    addOrSetTrait,
    ApproachSlotsTrait,
    box,
    ChaseTrait,
    createQuery,
    dealDamage,
    destroy,
    ControlledTrait,
    emitEvent,
    holdInput,
    HealthTrait,
    isNavMeshBuilt,
    isEvery,
    measureLength,
    readGameSeconds,
    onTraitChange,
    readSecondsUntil,
    requireAuthority,
    ShotJudgedEvent,
    spawn,
    teleport,
    TransformTrait,
    type Entity,
    readTickRate,
    type TickRate,
    type World,
    readTickIndex,
    readInstigator,
} from "@spawnite/engine/core";
import {
    NavMeshAround,
    readUnixSeconds,
    readWorldTick,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import {
    captureWorldForTest,
    readHeldEvents,
    changeTickRate,
    readWritableWorld,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    addTraitForTest,
    setTraitForTest,
} from "@spawnite/engine/testing";
import {
    EmberCoalPendingTrait,
    EmberCoalTrait,
    readEmberCoals,
    spawnEmberCoal,
} from "../../src/deep/coal";
import {
    composeCell,
    countDeepBodies,
    isWalkerCell,
    walkerSpacing,
    deepBodyBound,
    deepBudget,
    type DeepBudget,
    deepNoticeHoldSeconds,
    deepCellSize,
    DeepCellsTrait,
    DeepTakenTrait,
    DeepShadeState,
    DeepShadeTrait,
    deepSpawnGap,
    findDeepCellRecord,
    gunshotSeconds,
    deepRunSpeeds,
    leashReach,
    lookSeconds,
    NoticeCue,
    wildNoticeReaches,
    passSeconds,
    rankCamp,
    readCampRank,
    readCellCentre,
    readDeepCensus,
    readDeepCell,
    readLookOffsetSeconds,
    refillClearance,
    refillSeconds,
    spawnDeepShade,
    takenWaitSeconds,
    wakeReach,
} from "../../src/deep/population";
import { Band, readBand } from "../../src/gathering/bands";
import { mapHalfSize } from "../../src/lantern/claims";
import { cycleSeconds, duskSeconds, nightSeconds } from "../../src/night/clock";
import { spawnFloorReach } from "../../src/night/ground";
import { carriedLantern } from "../../src/night/light";
import { setNightKnobs } from "../../src/night/knobs";
import {
    CommonFeintTrait,
    commonTellReach,
    DeepNoticeHoldTrait,
    holdsTurn,
    measureStandOff,
    measureStrikeReach,
    ShadeBandTrait,
    shadeCapsules,
    ShadeKind,
    ShadeNoticeTrait,
    ShadeTrait,
    CommonArrivalEvent,
    CommonRingTrait,
    TellClockTrait,
} from "../../src/night/shades";
import {
    biteStandOff,
    isClawing,
    shadeDamage,
    ShadeStrikeTrait,
    tellSeconds,
} from "../../src/night/claw";
import { keeperCapsule } from "../../src/movement/keeperBody";
import { keeperSpeeds } from "../../src/movement/speeds";
import { CastingTrait } from "@spawnite/engine/abilities";
import { WeaponId } from "../../src/weapons/arms";
import { pastLine } from "../pastLine";
import { guardCell, LandmarkGuardTrait } from "../../src/deep/traits";
import {
    burntCamps,
    landmarkSites,
    watchpost,
    type BurntCampSite,
    type WatchFortSite,
} from "../../src/landmarks/sites";
import {
    findGuardian,
    findGuardianRecord,
    GuardianRecordTrait,
} from "../../src/landmarks/guardian";
import { readGuardianReturnSeconds } from "../../src/landmarks/guardianRule";
import { listGuardSlots } from "../../src/landmarks/guards";
import { openDeepNight, type DeepNightScene } from "./nightScene";
import {
    bandOneDepth,
    bandOneOnly,
    ceilingOf,
    daySecond,
    degreesFor,
    deepShades,
    openTwoWalkers,
    readCellsInReach,
    readFeet,
    readShadesByCell,
    readStandingCells,
    settle,
    testWaitSeconds,
    walkDegrees,
    withWait,
} from "./ceilingScene";
import { start } from "./scene";
import { expectCampCoverage } from "./populationWindow";
import { interestRadius } from "../../src/room";
import {
    CommonLungeTrait,
    CommonPlaceTrait,
    CommonWaitTrait,
    huntOnBeat,
    QuarryFeetTrait,
    readCommonQuarry,
    readPlaceGap,
} from "../../src/night/beat";
import {
    commonPlaces,
    commonPlant,
    creatureSpeedShare,
    readBeatSlots,
    readCommonBeat,
    startingKnobs,
} from "../../src/night/table";

/** Steps into the Deep's pass over the cells that `world` stands at, 0 on
 *  the pass's own step. */
const readPassStep = (world: World) =>
    Math.round(
        ((readGameSeconds(world) + 1e-9) % passSeconds) * readTickRate(world),
    );

//  The Deep's own shades, as the design page's "The Deep's rules" set
//  them: a population per 30 m cell by band and hour, each spawned out of
//  a player's sight, the 90 s return of an emptied cell, detection at 5,
//  9 and 17 m, and the 60 m leash.

const nightSecond = cycleSeconds - nightSeconds + 60;
const duskStart = cycleSeconds - nightSeconds - duskSeconds;

/** Kinds in their names' order. */
const sortKinds = (kinds: readonly (ShadeKind | undefined)[]) =>
    [...kinds].sort((a, b) => (a ?? "").localeCompare(b ?? ""));

/** The kinds `shades` hold, sorted. */
const readKinds = (shades: readonly Entity[]) =>
    sortKinds(shades.map((shade) => shade.get(ShadeTrait)?.kind));

/** Metres on the ground between two entities' feet. */
function readAway(from: Entity, to: Entity) {
    const a = from.get(TransformTrait)?.position;
    const b = to.get(TransformTrait)?.position;
    if (!a || !b) throw new Error("An entity has no place.");
    return measureLength(a.x - b.x, a.z - b.z);
}

interface WalkOutOptions {
    depth: number;
    startDepth?: number;
}

/** Walks `character` out from `startDepth` to `depth` metres past
 *  it along `walkDegrees`, at a walk's 5 m a second, and checks that each
 *  shade the Deep spawns on the way stood out of the player's sight,
 *  `deepSpawnGap` or more from the character as it came. For a case
 *  that needs the cells awake but no walk, start at the target depth. */
function walkOut(
    scene: DeepNightScene,
    character: Entity,
    { depth, startDepth = -10 }: WalkOutOptions,
) {
    const seen = new Set<Entity>();
    for (let past = startDepth; past <= depth; past += 2.5) {
        const at = pastLine(walkDegrees, past);
        scene.moveTo(character, at.x, at.z);
        scene.step(0.5);
        for (const shade of scene.world.query(deepShades)) {
            if (seen.has(shade)) continue;
            seen.add(shade);
            const den = shade.get(DeepShadeTrait)?.den;
            if (!den) throw new Error("A Deep shade holds no den.");
            expect(readAway(den, character)).toBeGreaterThanOrEqual(
                deepSpawnGap,
            );
        }
    }
    return seen.size;
}

/** Each cell `wakeReach` round `character` checked against its band's
 *  count at the hour. */
function expectCellsFull(
    scene: DeepNightScene,
    character: Entity,
    isNight: boolean,
    spacing = walkerSpacing,
) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("The character has no place.");
    const byCell = readShadesByCell(scene);
    const bands = new Set<Band>();
    for (let dx = -wakeReach; dx <= wakeReach; dx += 10)
        for (let dz = -wakeReach; dz <= wakeReach; dz += 10) {
            const cell = readDeepCell(feet.x + dx, feet.z + dz);
            const centre = readCellCentre(cell);
            if (
                measureLength(centre.x - feet.x, centre.z - feet.z) >
                    wakeReach ||
                Math.max(Math.abs(centre.x), Math.abs(centre.z)) > mapHalfSize
            )
                continue;
            const band = readBand(centre.x, centre.z);
            bands.add(band);
            expect(
                readKinds(byCell.get(cell) ?? []),
                `cell ${cell} in band ${band}`,
            ).toEqual(
                isWalkerCell(cell, spacing)
                    ? sortKinds(composeCell(band, isNight))
                    : [],
            );
        }
    return bands;
}

/** Stands `character` back at `past` metres past the line, 10 unless
 *  given, and waits for the shades that chased it to give up and go
 *  home. */
function standBack(scene: DeepNightScene, character: Entity, past = 10) {
    const back = pastLine(walkDegrees, past);
    scene.moveTo(character, back.x, back.z);
    scene.step(1);
}

/** A cell of `band` whose shades all stand `deepSpawnGap` and 5 m more
 *  from `character`, so none of them is in the character's sight, and
 *  with `withinWake` one whose middle lies in the character's wake, so
 *  the hour's count comes to it. */
function findFarCell(
    scene: DeepNightScene,
    character: Entity,
    band: Band,
    { withinWake = false } = {},
) {
    const feet = readFeet(character);
    const found = [...readShadesByCell(scene)].find(([cell, shades]) => {
        const centre = readCellCentre(cell);
        return (
            readBand(centre.x, centre.z) === band &&
            (!withinWake ||
                measureLength(centre.x - feet.x, centre.z - feet.z) <=
                    wakeReach) &&
            shades.every(
                (shade) => readAway(shade, character) >= deepSpawnGap + 5,
            )
        );
    });
    if (!found)
        throw new Error(
            `No band-${band} cell stands out of sight: ${JSON.stringify(
                [...readShadesByCell(scene)].map(([cell, shades]) => {
                    const centre = readCellCentre(cell);
                    return [
                        readBand(centre.x, centre.z),
                        shades.map((one) =>
                            Math.round(readAway(one, character)),
                        ),
                    ];
                }),
            )}`,
        );
    return found[0];
}

/** The game's budget with every cell standing walkers, for the cases on a
 *  cell's refill and its hour, which read one cell's shades. */
const everyCell: DeepBudget = { ...deepBudget, walkerSpacing: deepCellSize };

describe("the Deep's population", () => {
    it("passes over the cells every 0.5 game seconds at 30 ticks a second and after lowering to 20", async () => {
        const scene = await openDeepNight({ second: daySecond });
        scene.step(1 / 60);
        const cell = readDeepCell(0, 0);
        for (const tickRate of [30, 20] as const) {
            changeTickRate(scene.world, {
                atSeconds: readGameSeconds(scene.world),
                tickRate,
            });
            const passes: number[] = [];
            for (let index = 0; index < 3 * tickRate; index++) {
                if (!scene.world.has(DeepCellsTrait))
                    addTraitForTest(scene.world, DeepCellsTrait);
                setTraitForTest(scene.world, DeepCellsTrait, {
                    cells: new Map([
                        [
                            cell,
                            {
                                lost: {
                                    [ShadeKind.Shade]: 1,
                                    [ShadeKind.Caster]: 0,
                                    [ShadeKind.Breaker]: 0,
                                },
                                lostAtSeconds:
                                    readUnixSeconds(scene.world) -
                                    refillSeconds -
                                    1,
                                isEmptied: true,
                                crowd: 0,
                            },
                        ],
                    ]),
                });
                const atSeconds = readGameSeconds(scene.world);
                scene.step(1 / tickRate);
                if (!findDeepCellRecord(scene.world, cell))
                    passes.push(atSeconds);
            }
            //  Three seconds hold five or six of the grid's moments, by
            //  where the first falls; each half a second after the last.
            expect(passes.length).toBeGreaterThanOrEqual(5);
            for (let index = 1; index < passes.length; index++)
                expect(passes[index] - passes[index - 1]).toBeCloseTo(0.5, 4);
        }
    });

    it("holds the design's thinned walkers per cell by band, by day and by night", () => {
        expect(composeCell(Band.Woods, false)).toEqual([]);
        //  One in bands 1 and 2, day and night.
        for (const band of [Band.First, Band.Second])
            for (const isNight of [false, true])
                expect(composeCell(band, isNight)).toEqual([ShadeKind.Shade]);
        //  One by day and two by night deeper, a caster in band 3 and a
        //  heavy in band 4.
        expect(composeCell(Band.Third, false)).toEqual([ShadeKind.Shade]);
        expect(sortKinds(composeCell(Band.Third, true))).toEqual([
            ShadeKind.Caster,
            ShadeKind.Shade,
        ]);
        expect(composeCell(Band.Fourth, false)).toEqual([ShadeKind.Shade]);
        expect(sortKinds(composeCell(Band.Fourth, true))).toEqual([
            ShadeKind.Breaker,
            ShadeKind.Shade,
        ]);
    });

    it("stands walkers in one cell of each square of four, 60 m apart", () => {
        expect(walkerSpacing).toBe(60);
        expect(deepBudget.walkerSpacing).toBe(walkerSpacing);
        //  A budget that names no spacing stands every cell.
        expect(isWalkerCell(readDeepCell(15, 15), deepCellSize)).toBe(true);
        expect(isWalkerCell(readDeepCell(45, 15), deepCellSize)).toBe(true);
        const walkers = [];
        for (let x = -285; x < 285; x += deepCellSize)
            for (let z = -285; z < 285; z += deepCellSize)
                if (isWalkerCell(readDeepCell(x, z))) walkers.push({ x, z });
        //  A quarter of the 19 by 19 cells, give or take a row's edge.
        expect(walkers.length).toBeGreaterThanOrEqual(81);
        expect(walkers.length).toBeLessThanOrEqual(100);
        //  Each walker cell's neighbours on the grid lie 60 m off.
        for (const { x, z } of walkers) {
            expect(isWalkerCell(readDeepCell(x + 30, z))).toBe(false);
            expect(isWalkerCell(readDeepCell(x, z + 30))).toBe(false);
            expect(isWalkerCell(readDeepCell(x + 60, z + 60))).toBe(true);
        }
    });

    for (const [hour, second, isNight] of [
        ["by day", daySecond, false],
        ["by night", nightSecond, true],
    ] as const)
        it(`fills each cell a player walks toward ${hour} with its band's count, spawned out of the player's sight`, async () => {
            const scene = await openDeepNight({
                second,
                map: "forest-edge",
            });
            const inside = pastLine(walkDegrees, -10);
            const { character } = scene.join("ada", inside.x, inside.z);
            const bands = new Set<Band>();
            //  Into each band in turn: its cells fill ahead of her.
            for (const depth of [20, 70, 130, 175]) {
                expect(walkOut(scene, character, { depth })).toBeGreaterThan(0);
                scene.step(2);
                for (const band of expectCellsFull(scene, character, isNight))
                    bands.add(band);
            }
            expect(bands).toEqual(
                new Set([
                    Band.Woods,
                    Band.First,
                    Band.Second,
                    Band.Third,
                    Band.Fourth,
                ]),
            );
            //  The census counts band 4's camps and shades too.
            const census = readDeepCensus(scene.world);
            expect(census.camps[3]).toBeGreaterThan(0);
            expect(census.shades[3]).toBeGreaterThan(0);
            //  Health by band, the balance's table.
            for (const shade of scene.world.query(deepShades)) {
                const at = shade.get(DeepShadeTrait);
                if (!at) continue;
                const centre = readCellCentre(at.cell);
                const band = readBand(centre.x, centre.z);
                const kind = shade.get(ShadeTrait)?.kind;
                if (kind === ShadeKind.Shade)
                    expect(shade.get(HealthTrait)?.maximum).toBe(
                        { 1: 30, 2: 60, 3: 150, 4: 375 }[band as 1 | 2 | 3 | 4],
                    );
            }
            //  The walk out to 175 m is the case: 122 to 141 s at a load of
            //  42 to 68.
        }, 300_000);

    it("counts the standing camps and the shades of each band, a camp being a cell its shades stand in", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, { depth: 70 });
        scene.step(2);
        const camps = [0, 0, 0, 0];
        const shades = [0, 0, 0, 0];
        for (const [cell, standing] of readShadesByCell(scene)) {
            const centre = readCellCentre(cell);
            const band = readBand(centre.x, centre.z);
            camps[band - 1]++;
            shades[band - 1] += standing.length;
        }
        //  Bands 1 and 2 both stand 70 m past the line.
        expect(camps[0]).toBeGreaterThan(0);
        expect(camps[1]).toBeGreaterThan(0);
        expect(readDeepCensus(scene.world)).toEqual({
            camps,
            shades,
            emptied: [0, 0, 0, 0],
        });
        //  An emptied camp holds its place against the ceiling, so it
        //  counts apart from those its shades stand in.
        const [cell, standing] =
            [...readShadesByCell(scene)].find(([found]) => {
                const centre = readCellCentre(found);
                return readBand(centre.x, centre.z) === Band.First;
            }) ?? [];
        if (cell === undefined || !standing)
            throw new Error("No band-1 camp stood.");
        for (const shade of standing)
            dealDamage(requireAuthority(scene.world), shade, {
                amount: 1000,
            });
        scene.step(0.5);
        expect(readDeepCensus(scene.world)).toMatchObject({
            camps: [camps[0] - 1, camps[1], camps[2], camps[3]],
            emptied: [1, 0, 0, 0],
        });
    }, 120_000);

    it("takes a cell's shades away once no player comes near, and brings them back as one does", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, { depth: 20 });
        scene.step(2);
        expect(scene.world.query(deepShades).length).toBeGreaterThan(0);
        const far = pastLine(walkDegrees, -150);
        scene.moveTo(character, far.x, far.z);
        scene.step(2);
        expect(scene.world.query(deepShades)).toHaveLength(0);
        //  Gone, not killed: no coal, and the cell owes nothing.
        expect(readEmberCoals(scene.world)).toHaveLength(0);
        walkOut(scene, character, { depth: 20 });
        scene.step(2);
        expectCellsFull(scene, character, false);
    }, 120_000);

    it("drops a kill's coal, and refills an emptied cell 90 s on with no player within 80 m", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const writable = readWritableWorld(scene.world);
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, { depth: 15 });
        scene.step(2);
        //  One of band 1's cells, which holds one shade by day.
        const [cell, shades] =
            [...readShadesByCell(scene)].find(([found]) => {
                const centre = readCellCentre(found);
                return readBand(centre.x, centre.z) === Band.First;
            }) ?? [];
        if (cell === undefined || !shades)
            throw new Error("No band-1 cell filled.");
        expect(shades).toHaveLength(1);
        const [shade] = shades;
        dealDamage(requireAuthority(scene.world), shade, { amount: 1000 });
        scene.step(0.5);
        expect(
            readEmberCoals(scene.world).map(
                (coal) => coal.get(EmberCoalTrait)?.count,
            ),
        ).toEqual([1]);
        expect(findDeepCellRecord(scene.world, cell)).toMatchObject({
            lost: { [ShadeKind.Shade]: 1 },
        });
        expect(
            findDeepCellRecord(scene.world, cell)?.lostAtSeconds,
        ).toBeGreaterThanOrEqual(start);
        const centre = readCellCentre(cell);
        const isNear = () => {
            const feet = character.get(TransformTrait)?.position;
            return (
                !!feet &&
                measureLength(feet.x - centre.x, feet.z - centre.z) <=
                    refillClearance
            );
        };
        //  With her near, the cell stays empty past its 90 s.
        expect(isNear()).toBe(true);
        setUnixSeconds(writable, start + refillSeconds + 30);
        scene.step(2);
        expect(findDeepCellRecord(scene.world, cell)).toBeDefined();
        expect(readShadesByCell(scene).get(cell)).toBeUndefined();
        //  Away past 80 m, the 90 s long gone: it fills again, and
        //  stands full as she comes back.
        const far = pastLine(walkDegrees, -150);
        scene.moveTo(character, far.x, far.z);
        scene.step(2);
        expect(findDeepCellRecord(scene.world, cell)).toBeUndefined();
        walkOut(scene, character, { depth: 15 });
        scene.step(2);
        expect(readShadesByCell(scene).get(cell)).toHaveLength(1);
    }, 120_000);

    it("brings a band-3 cell's caster at dusk, and takes it away out of sight at dawn", async () => {
        // Put the player in band 3 to wake the cells. The walking and
        // spawn-distance sweep has its own day and night cases.
        const dusk = await openDeepNight({
            second: duskStart - 5,
            map: "forest-edge",
            budget: everyCell,
        });
        const inside = pastLine(walkDegrees, -10);
        const ada = dusk.join("ada", inside.x, inside.z);
        walkOut(dusk, ada.character, { depth: 150, startDepth: 150 });
        //  Back 30 m short of band 3, so
        //  a band-3 cell out of its sight lies in its wake's 60 m and
        //  stands the dusk's caster.
        standBack(dusk, ada.character, 90);
        const cell = findFarCell(dusk, ada.character, Band.Third, {
            withinWake: true,
        });
        expect(readKinds(readShadesByCell(dusk).get(cell) ?? [])).toEqual(
            sortKinds(composeCell(Band.Third, false)),
        );
        dusk.step(8);
        expect(readKinds(readShadesByCell(dusk).get(cell) ?? [])).toEqual(
            sortKinds(composeCell(Band.Third, true)),
        );
        // Repeat just before dawn.
        const dawn = await openDeepNight({
            second: cycleSeconds - 5,
            map: "forest-edge",
            budget: everyCell,
        });
        const bo = dawn.join("bo", inside.x, inside.z);
        walkOut(dawn, bo.character, { depth: 150, startDepth: 150 });
        standBack(dawn, bo.character, 90);
        const night = findFarCell(dawn, bo.character, Band.Third, {
            withinWake: true,
        });
        expect(readKinds(readShadesByCell(dawn).get(night) ?? [])).toEqual(
            sortKinds(composeCell(Band.Third, true)),
        );
        // The caster leaves when it is out of sight.
        const day = sortKinds(composeCell(Band.Third, false));
        for (let second = 0; second < 60; second++) {
            dawn.step(1);
            const kinds = readKinds(readShadesByCell(dawn).get(night) ?? []);
            if (JSON.stringify(kinds) === JSON.stringify(day)) break;
        }
        expect(readKinds(readShadesByCell(dawn).get(night) ?? [])).toEqual(day);
    }, 120_000);

    it("fills a thinned cell again 90 s after its last kill, with no player within 80 m", async () => {
        const scene = await openDeepNight({
            //  By night, when a band-3 cell holds two.
            second: nightSecond,
            map: "forest-edge",
            budget: everyCell,
        });
        const writable = readWritableWorld(scene.world);
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, { depth: 150, startDepth: 150 });
        standBack(scene, character, 90);
        const cell = findFarCell(scene, character, Band.Third);
        const before = readShadesByCell(scene).get(cell) ?? [];
        //  The kill lands between steps, before a pass over the cells,
        //  as a gun's hit does.
        while (
            !isEvery(
                { world: scene.world, tick: readWorldTick(scene.world) },
                passSeconds,
            )
        )
            scene.step(1 / 30);
        dealDamage(requireAuthority(scene.world), before[0], {
            amount: 1000,
        });
        //  It keeps its one, and spawns none in the dead one's stead.
        const seen = new Set<Entity>();
        for (let tick = 0; tick < 30; tick++) {
            scene.step(1 / 30);
            for (const shade of readShadesByCell(scene).get(cell) ?? [])
                seen.add(shade);
        }
        expect([...seen].filter((shade) => !before.includes(shade))).toEqual(
            [],
        );
        expect(readShadesByCell(scene).get(cell)).toEqual([before[1]]);
        const lostAt = findDeepCellRecord(scene.world, cell)?.lostAtSeconds;
        if (lostAt === undefined) throw new Error("The kill was not counted.");
        const far = pastLine(walkDegrees, -150);
        scene.moveTo(character, far.x, far.z);
        setUnixSeconds(writable, lostAt + refillSeconds - 5);
        scene.step(1);
        expect(findDeepCellRecord(scene.world, cell)).toBeDefined();
        setUnixSeconds(writable, lostAt + refillSeconds + 5);
        scene.step(1);
        expect(findDeepCellRecord(scene.world, cell)).toBeUndefined();
        walkOut(scene, character, { depth: 150, startDepth: 150 });
        scene.step(1);
        expect(readShadesByCell(scene).get(cell)).toHaveLength(2);
    }, 120_000);

    it("keeps a cell emptied by day empty through the dusk, its 90 s not passed", async () => {
        const scene = await openDeepNight({
            second: duskStart - 25,
            map: "forest-edge",
            budget: everyCell,
        });
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, { depth: 70 });
        standBack(scene, character);
        const cell = findFarCell(scene, character, Band.Second);
        for (const shade of readShadesByCell(scene).get(cell) ?? [])
            dealDamage(requireAuthority(scene.world), shade, {
                amount: 1000,
            });
        scene.step(1);
        expect(findDeepCellRecord(scene.world, cell)?.isEmptied).toBe(true);
        //  Into the dusk, which adds a caster: still none.
        scene.step(15);
        expect(readShadesByCell(scene).get(cell)).toBeUndefined();
    }, 120_000);

    it("keeps an emptied cell empty until its 90 s pass, though no player is near", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const writable = readWritableWorld(scene.world);
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, { depth: 15 });
        scene.step(2);
        const [cell, shades] =
            [...readShadesByCell(scene)].find(([found]) => {
                const centre = readCellCentre(found);
                return readBand(centre.x, centre.z) === Band.First;
            }) ?? [];
        if (cell === undefined || !shades)
            throw new Error("No band-1 cell filled.");
        for (const shade of shades)
            dealDamage(requireAuthority(scene.world), shade, {
                amount: 1000,
            });
        scene.step(0.5);
        const far = pastLine(walkDegrees, -150);
        scene.moveTo(character, far.x, far.z);
        setUnixSeconds(writable, start + refillSeconds - 30);
        scene.step(2);
        expect(findDeepCellRecord(scene.world, cell)).toBeDefined();
        walkOut(scene, character, { depth: 15 });
        scene.step(2);
        expect(readShadesByCell(scene).get(cell)).toBeUndefined();
    }, 120_000);

    it("spawns each shade where the navmesh round it already stands, and fills the player's cells as the player's tiles land", async () => {
        const scene = await openDeepNight({
            second: nightSecond,
            map: "forest-edge",
            //  One tile a step, so a player's tiles land over seconds,
            //  as a hundred joining at once wait at the 8 ms budget.
            navMesh: {
                around: NavMeshAround.Invokers,
                buildBudgetSeconds: 1e-6,
            },
        });
        //  The first step builds every tile its invokers ask for at
        //  once, so the player joins after it.
        scene.step(1 / 30);
        const seen = new Set<Entity>();
        /** Steps `seconds` a tick at a time, each new shade checked. */
        const stepChecked = (seconds: number) => {
            for (let tick = 0; tick < seconds * 30; tick++) {
                scene.step(1 / 30);
                for (const shade of scene.world.query(deepShades)) {
                    if (seen.has(shade)) continue;
                    seen.add(shade);
                    const feet = shade.get(TransformTrait)?.position;
                    if (!feet) throw new Error("A Deep shade has no place.");
                    expect(
                        isNavMeshBuilt(scene.world, feet, {
                            maxDistance: spawnFloorReach,
                        }),
                        `a shade that spawned by tick ${readTickIndex(readWorldTick(scene.world))}`,
                    ).toBe(true);
                }
            }
        };
        const at = pastLine(walkDegrees, 20);
        const { character } = scene.join("ada", at.x, at.z);
        stepChecked(30);
        //  Out to band 2, at a walk, each cell filling ahead of her.
        for (let past = 22.5; past <= 70; past += 2.5) {
            const to = pastLine(walkDegrees, past);
            scene.moveTo(character, to.x, to.z);
            stepChecked(0.5);
        }
        stepChecked(2);
        expect(seen.size).toBeGreaterThan(0);
        expectCellsFull(scene, character, true);
    }, 120_000);

    it("refills an emptied cell at the first pass after its 90 s on the wall, through a room's slowdown at 0.75", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const writable = readWritableWorld(scene.world);
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, { depth: 15 });
        scene.step(2);
        const [cell, shades] =
            [...readShadesByCell(scene)].find(([found]) => {
                const centre = readCellCentre(found);
                return readBand(centre.x, centre.z) === Band.First;
            }) ?? [];
        if (cell === undefined || !shades)
            throw new Error("No band-1 cell filled.");
        for (const shade of shades)
            dealDamage(requireAuthority(scene.world), shade, {
                amount: 1000,
            });
        scene.step(0.5);
        const lostAt = findDeepCellRecord(scene.world, cell)?.lostAtSeconds;
        if (lostAt === undefined)
            throw new Error("The kills were not counted.");
        const far = pastLine(walkDegrees, -150);
        scene.moveTo(character, far.x, far.z);
        //  A second of the wall before the deadline, the room slowed.
        setUnixSeconds(writable, lostAt + refillSeconds - 1, {
            speed: 0.75,
        });
        let settledAt: number | undefined;
        for (let tick = 0; tick < 3 * 45 && settledAt === undefined; tick++) {
            const before = readUnixSeconds(scene.world);
            scene.step(1 / 60);
            if (!findDeepCellRecord(scene.world, cell)) settledAt = before;
        }
        //  Not before its 90 s, and no later than the next pass over
        //  the cells, a pass's seconds counting 1 / 0.75 of the wall.
        expect(settledAt).toBeGreaterThanOrEqual(lostAt + refillSeconds);
        expect(settledAt).toBeLessThanOrEqual(
            lostAt + refillSeconds + passSeconds / 0.75,
        );
    }, 120_000);
});

/** Stands aside any player's character a shade stood at `x`, `z` would
 *  overlap, such as the scene's own at its spawn, the origin: a shade's
 *  body stood on it would be moved out of it. It goes 30 m off, past every
 *  notice of a band-1 shade. */
function clearSpot(scene: DeepNightScene, x: number, z: number) {
    const touch = shadeCapsules[ShadeKind.Shade].radius + keeperCapsule.radius;
    for (const character of scene.world.query(
        ControlledTrait,
        TransformTrait,
    )) {
        const at = character.get(TransformTrait)?.position;
        if (at && measureLength(at.x - x, at.z - z) < touch)
            scene.moveTo(character, x, z + 30);
    }
}

/** A band-2 caster of the Deep with its den at `x`, `z`, as a cell
 *  spawns one at night. */
function standCaster(scene: DeepNightScene, x: number, z: number) {
    clearSpot(scene, x, z);
    return spawnDeepShade(requireAuthority(scene.world), {
        kind: ShadeKind.Caster,
        band: Band.Second,
        cell: readDeepCell(x, z),
        at: { x, y: 0, z },
    });
}

/** A band-1 shade of the Deep with its den at `x`, `z`, as a cell
 *  spawns one. */
function standShade(scene: DeepNightScene, x: number, z: number) {
    clearSpot(scene, x, z);
    return spawnDeepShade(requireAuthority(scene.world), {
        kind: ShadeKind.Shade,
        band: Band.First,
        cell: readDeepCell(x, z),
        at: { x, y: 0, z },
    });
}

/** A player standing in band 1 at a ceiling of `count` camps there and
 *  none deeper, each camp stood before she joins in one of her lowest
 *  ranked cells out of her sight, so every other cell of hers ranks above
 *  them, inside one refill cycle. */
async function openWithCamps(count: number) {
    const scene = await openDeepNight({
        second: daySecond,
        map: "forest-edge",
        budget: bandOneOnly(count),
    });
    const at = pastLine(walkDegrees, bandOneDepth);
    const seconds = readGameSeconds(scene.world);
    expect(Math.floor((seconds + 6) / refillSeconds)).toBe(
        Math.floor(seconds / refillSeconds),
    );
    const away = (cell: number) => {
        const centre = readCellCentre(cell);
        return measureLength(centre.x - at.x, centre.z - at.z);
    };
    const stood = [...readCellsInReach(at, Band.First)]
        .filter((cell) => away(cell) > deepSpawnGap + 5)
        .sort((a, b) => readCampRank(a, seconds) - readCampRank(b, seconds))
        .slice(0, count);
    expect(stood).toHaveLength(count);
    for (const cell of stood) {
        const centre = readCellCentre(cell);
        standShade(scene, centre.x, centre.z);
    }
    scene.join("ada", at.x, at.z);
    return { scene, at, stood };
}

type Spot = { x: number; z: number };

const measureFrom = (at: Spot, cell: number) => {
    const centre = readCellCentre(cell);
    return measureLength(centre.x - at.x, centre.z - at.z);
};

/** The band-1 cells in reach of `at` whose middles lie out of the sight
 *  of `at` and of `other` and past `other`'s reach, so a camp stood in
 *  one is `at`'s alone and goes to make room: lowest ranked first. */
function readOwnCells(at: Spot, other: Spot, seconds: number) {
    return [...readCellsInReach(at, Band.First)]
        .filter(
            (cell) =>
                measureFrom(at, cell) > deepSpawnGap + 5 &&
                measureFrom(other, cell) > wakeReach,
        )
        .sort((a, b) => readCampRank(a, seconds) - readCampRank(b, seconds));
}

/** Ada and Bea at a ceiling of `count` camps in band 1 and none deeper,
 *  joined far inside the line, where they wake nothing. `runPass` stands
 *  a camp in each of `camps`, stands Ada at `adaAt` and Bea at `beaAt`
 *  before a pass that takes Ada's wakes first, and steps that one pass. */
async function openPassPair(count: number) {
    const scene = await openDeepNight({
        second: daySecond,
        map: "forest-edge",
        budget: bandOneOnly(count),
    });
    const inside = (degrees: number) =>
        pastLine(degrees, -wakeReach - deepCellSize - 10);
    const ada = scene.join("ada", inside(200).x, inside(200).z).character;
    const bea = scene.join("bea", inside(240).x, inside(240).z).character;
    //  A pass's first player turns over with its count, Ada on an even one.
    const readNext = () =>
        Math.floor(readGameSeconds(scene.world) / passSeconds + 1e-6) + 1;
    const readAhead = () =>
        readNext() * passSeconds - readGameSeconds(scene.world);
    const runPass = (camps: readonly number[], adaAt: Spot, beaAt: Spot) => {
        while (readNext() % 2 !== 0 || readAhead() < 0.2)
            scene.step(passSeconds / 4);
        const pass = readNext();
        for (const cell of camps) {
            const centre = readCellCentre(cell);
            standShade(scene, centre.x, centre.z);
        }
        scene.moveTo(ada, adaAt.x, adaAt.z);
        scene.moveTo(bea, beaAt.x, beaAt.z);
        scene.step(readAhead() + passSeconds / 4);
        expect(readNext()).toBe(pass + 1);
        //  Inside one refill cycle, so the ranks read above hold.
        expect(readGameSeconds(scene.world)).toBeLessThan(refillSeconds);
    };
    return { scene, runPass };
}

const readState = (shade: Entity) => shade.get(DeepShadeTrait)?.state;

/** Metres from her middle a common's bite strikes her within. */
const commonReach = measureStrikeReach(ShadeKind.Shade);

/** What a band-1 shade notices a player within. */
const noticeReach = wildNoticeReaches[ShadeKind.Shade];

/** Seconds a common stands on its spot as it notices a player, before it
 *  runs. */
const noticeHold = deepNoticeHoldSeconds[ShadeKind.Shade];

describe("a Deep shade", () => {
    it("drops a coal that stands at its game seconds when the room's rate falls before it", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        scene.step(0.2);
        const atSeconds = readGameSeconds(scene.world);
        const coal = spawnEmberCoal(requireAuthority(scene.world), {
            position: { x: 0, y: 0, z: 0 },
            count: 1,
            expiresAtSeconds: readUnixSeconds(scene.world) + 900,
            standsAtSeconds: atSeconds + 1,
        });
        changeTickRate(scene.world, { atSeconds, tickRate: 20 });
        while (
            coal.has(EmberCoalPendingTrait) &&
            readGameSeconds(scene.world) < atSeconds + 3
        )
            scene.step(1 / 20);
        //  A count of ticks taken at 30 a second would stand it at 1.5 s.
        const stoodAt = readGameSeconds(scene.world) - atSeconds;
        expect(stoodAt).toBeGreaterThanOrEqual(1 - 1e-6);
        expect(stoodAt).toBeLessThanOrEqual(1 + 1 / 20 + 1e-6);
    });

    it("announces only a fresh common, never a restored one", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const shade = standShade(scene, 0, 0);
        const arrivals = () => readHeldEvents(scene.world, CommonArrivalEvent);
        expect(
            readHeldEvents(scene.world, CommonArrivalEvent, { entity: shade }),
        ).toHaveLength(1);
        scene.step(0.2);
        const checkpoint = captureWorldForTest(scene.world);
        expect(restoreWorldForTest(scene.world, checkpoint).problems).toEqual(
            [],
        );
        scene.step(1 / 60);
        expect(arrivals()).toEqual([]);
    });

    it("notices a player 9 m away by the lamp every character carries lit, and no farther", async () => {
        const scene = await openDeepNight({
            second: nightSecond,
            carried: carriedLantern,
        });
        const { character } = scene.join("ada", 10, 0);
        const shade = standShade(scene, 0, 0);
        scene.step(1);
        expect(noticeReach[NoticeCue.Lamp]).toBe(9);
        expect(readState(shade)).toBe(DeepShadeState.Idle);
        scene.moveTo(character, 8, 0);
        scene.step(0.3);
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
    });

    it("notices a caster's player by a 17 m lamp and no farther, a third short of the design's 25 m", async () => {
        //  The forest's creatures were noticed from too
        //  far: each reach two thirds of what it was.
        expect(wildNoticeReaches[ShadeKind.Caster]).toEqual({
            [NoticeCue.Lamp]: 17,
            [NoticeCue.Gunshot]: 27,
        });
        //  A breaker and a guardian notice as a caster does.
        expect(wildNoticeReaches[ShadeKind.Breaker]).toEqual(
            wildNoticeReaches[ShadeKind.Caster],
        );
        expect(wildNoticeReaches[ShadeKind.Guardian]).toEqual(
            wildNoticeReaches[ShadeKind.Caster],
        );
        const scene = await openDeepNight({
            second: nightSecond,
            carried: carriedLantern,
        });
        const { character } = scene.join("ada", 18, 0);
        const caster = standCaster(scene, 0, 0);
        scene.step(0.3);
        expect(readState(caster)).toBe(DeepShadeState.Idle);
        scene.moveTo(character, 16, 0);
        scene.step(0.3);
        expect(readState(caster)).toBe(DeepShadeState.Chasing);
    });

    it("notices a caster's player by a 27 m gunshot and no farther, a third short of the design's 40 m", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", 28, 0);
        //  From where she stands, away from the caster.
        const fire = () => {
            const at = character.get(TransformTrait)?.position;
            if (!at) throw new Error("Ada has no place.");
            emitEvent(requireAuthority(scene.world), ShotJudgedEvent, {
                shooter: character,
                weapon: WeaponId.Revolver,
                origin: new Vector3(at.x, at.y + 1.5, at.z),
                end: new Vector3(at.x + 20, at.y + 1.5, at.z),
                hits: [],
            });
        };
        const caster = standCaster(scene, 0, 0);
        scene.step(0.2);
        fire();
        scene.step(0.3);
        expect(readState(caster)).toBe(DeepShadeState.Idle);
        scene.moveTo(character, 26, 0);
        fire();
        scene.step(0.3);
        expect(readState(caster)).toBe(DeepShadeState.Chasing);
    });

    it("keeps each shade's spawn band and its run speed beside the start lamp", async () => {
        const scene = await openDeepNight({
            second: nightSecond,
            carried: carriedLantern,
        });
        //  Spawn a band-2 shade within a lit start lamp's notice, past
        //  where a common brakes for its plant.
        const { character } = scene.join("ada", 6, 0);
        clearSpot(scene, 0, 0);
        const shade = spawnDeepShade(requireAuthority(scene.world), {
            kind: ShadeKind.Shade,
            band: Band.Second,
            cell: readDeepCell(0, 0),
            at: { x: 0, y: 0, z: 0 },
        });
        expect(shade.get(ShadeBandTrait)?.band).toBe(Band.Second);
        scene.step(lookSeconds + noticeHold + 0.1);
        expect(shade.get(ChaseTrait)?.speed).toBe(deepRunSpeeds[Band.Second]);
        //  Alone, so it hunts at its run, not waiting on a place.
        destroy(requireAuthority(scene.world), shade);
        const bandOne = standShade(scene, 0, 1);
        scene.moveTo(character, 6, 0.5);
        scene.step(lookSeconds + noticeHold + 0.1);
        expect(bandOne.get(ShadeBandTrait)?.band).toBe(Band.First);
        //  Its fastest as it runs in, past its notice and before its brake.
        let fastest = 0;
        for (let tick = 0; tick < 15; tick++) {
            scene.step(1 / 30);
            fastest = Math.max(fastest, bandOne.get(ChaseTrait)?.speed ?? 0);
        }
        expect(fastest).toBe(deepRunSpeeds[Band.First]);
    });

    it("notices a player 17 m away for 5 s after a gunshot", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", 0, 0);
        const shot = (weapon: WeaponId) =>
            emitEvent(requireAuthority(scene.world), ShotJudgedEvent, {
                shooter: character,
                weapon,
                origin: new Vector3(0, 1.5, 0),
                end: new Vector3(0, 1.5, 20),
                hits: [],
            });
        const near = standShade(scene, -16, 0);
        scene.step(0.5);
        expect(readState(near)).toBe(DeepShadeState.Idle);
        expect(noticeReach[NoticeCue.Gunshot]).toBe(17);
        shot(WeaponId.Revolver);
        scene.step(0.3);
        expect(readState(near)).toBe(DeepShadeState.Chasing);
        //  Past the shot's 5 s, a shade as far off hears nothing.
        scene.step(gunshotSeconds);
        const late = standShade(scene, 0, 16);
        scene.step(0.5);
        expect(readState(late)).toBe(DeepShadeState.Idle);
    });

    it("chases and strikes, then gives up 60 m from its spawn and walks back to it", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const shade = standShade(scene, -37.5, 0);
        scene.step(4);
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
        //  Its blow lands after the tell.
        expect(character.get(HealthTrait)?.current).toBeLessThan(100);
        //  She walks off east; it follows to its leash.
        const den = shade.get(DeepShadeTrait)?.den;
        if (!den) throw new Error("The shade holds no den.");
        //  Read every three ticks, over which a returning shade walks
        //  back 0.65 m. She stops 70 m from its den, inside what it notices
        //  from its leash's end, so the leash alone ends the chase.
        const stopAt = (den.get(TransformTrait)?.position.x ?? 0) + 70;
        let gaveUpAt = Infinity;
        let farthest = 0;
        for (
            let x = -33, read = 0;
            read < 600 && gaveUpAt === Infinity;
            x = Math.min(x + 0.5, stopAt), read++
        ) {
            scene.moveTo(character, x, 0);
            scene.step(1 / 15);
            farthest = Math.max(farthest, readAway(shade, den));
            if (readState(shade) === DeepShadeState.Returning)
                gaveUpAt = readAway(shade, den);
        }
        expect(leashReach).toBe(60);
        expect(gaveUpAt).toBeGreaterThanOrEqual(leashReach - 0.7);
        expect(farthest).toBeLessThan(leashReach + 0.5);
        //  Home at its den, where it watches again.
        for (let tick = 0; tick < 900; tick++) {
            if (readState(shade) !== DeepShadeState.Returning) break;
            scene.step(1 / 30);
        }
        expect(readState(shade)).toBe(DeepShadeState.Idle);
        expect(readAway(shade, den)).toBeLessThan(1.5);
    }, 60_000);

    it("marks its notice once per hunt, on the tick it turns to the hunt, and never on its way home", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", 10, 0);
        const shade = standShade(scene, 0, 0);
        const readNotice = () => shade.get(ShadeNoticeTrait)?.atSeconds;
        scene.step(1);
        expect(readNotice()).toBe(-1);
        scene.moveTo(character, 8, 0);
        scene.step(0.3);
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
        const first = readNotice() ?? -1;
        expect(first).toBeGreaterThan(0);
        expect(first).toBe(shade.get(DeepShadeTrait)?.stateAtSeconds);
        //  The chase sets it no more, nor the walk home once she is down.
        scene.step(1);
        expect(readNotice()).toBe(first);
        //  She leads it off its den, then goes down.
        scene.moveTo(character, 12, 0);
        scene.step(2);
        dealDamage(requireAuthority(scene.world), character, { amount: 100 });
        scene.step(0.3);
        expect(readState(shade)).toBe(DeepShadeState.Returning);
        for (let tick = 0; tick < 300; tick++) {
            if (readState(shade) !== DeepShadeState.Returning) break;
            scene.step(1 / 30);
        }
        expect(readState(shade)).toBe(DeepShadeState.Idle);
        expect(readNotice()).toBe(first);
        //  A new hunt is a new notice.
        const den = shade.get(DeepShadeTrait)?.den?.get(TransformTrait);
        if (!den) throw new Error("The shade holds no den.");
        scene.join("bo", den.position.x + 4.5, den.position.z);
        scene.step(0.3);
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
        expect(readNotice()).toBeGreaterThan(first);
    });

    it("holds on its spot for its kind's notice, turning to face its player, then runs", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", 10, 0);
        const shade = standShade(scene, 0, 0);
        scene.step(1);
        scene.moveTo(character, 8, 0);
        for (let tick = 0; tick < 60; tick++) {
            if (readState(shade) === DeepShadeState.Chasing) break;
            scene.step(1 / 60);
        }
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
        const hold = noticeHold;
        expect(hold).toBe(0.4);
        const from = shade.get(TransformTrait)?.position.clone();
        if (!from) throw new Error("The shade stands nowhere.");
        const moved = () => {
            const at = shade.get(TransformTrait)?.position;
            return at ? measureLength(at.x - from.x, at.z - from.z) : 0;
        };
        scene.step(hold - 0.05);
        expect(moved()).toBeLessThan(0.05);
        //  It faces her, along +x, its front along its own -z.
        const facing = new Vector3(0, 0, -1).applyQuaternion(
            shade.get(TransformTrait)?.rotation ?? new Quaternion(),
        );
        expect(facing.x).toBeGreaterThan(0.95);
        //  Then it runs at her.
        scene.step(0.3);
        expect(moved()).toBeGreaterThan(0.6);
    });

    it("marks its chase and its shade unchanged on a step it runs on as it did, so its speed is written once a step", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        //  Out of the lamp's 9 m, so it stands idle at its band's run.
        scene.join("ada", 12, 0);
        const shade = standShade(scene, 0, 0);
        scene.step(1);
        expect(readState(shade)).toBe(DeepShadeState.Idle);
        expect(shade.get(ChaseTrait)?.speed).toBe(5.5 * creatureSpeedShare);
        const writes: string[] = [];
        const stops = [
            onTraitChange(scene.world, ChaseTrait, (entity) => {
                if (entity === shade) writes.push("chase");
            }),
            onTraitChange(scene.world, ShadeTrait, (entity) => {
                if (entity === shade) writes.push("shade");
            }),
        ];
        scene.step(1 / 30);
        for (const stop of stops) stop();
        expect(writes).toEqual([]);
    });

    it("carries the hold's mark through its notice alone, standing still under it, then runs", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", 10, 0);
        const shade = standShade(scene, 0, 0);
        scene.step(1);
        expect(shade.has(DeepNoticeHoldTrait)).toBe(false);
        scene.moveTo(character, 8, 0);
        for (let tick = 0; tick < 60; tick++) {
            if (readState(shade) === DeepShadeState.Chasing) break;
            scene.step(1 / 60);
        }
        expect(shade.has(DeepNoticeHoldTrait)).toBe(true);
        const from = shade.get(TransformTrait)?.position.clone();
        if (!from) throw new Error("The shade stands nowhere.");
        const moved = () => {
            const at = shade.get(TransformTrait)?.position;
            return at ? measureLength(at.x - from.x, at.z - from.z) : 0;
        };
        //  It stands through the hold with the mark on.
        scene.step(noticeHold - 0.1);
        expect(moved()).toBeLessThan(0.05);
        expect(shade.has(DeepNoticeHoldTrait)).toBe(true);
        //  Then the mark goes and it runs.
        scene.step(0.4);
        expect(shade.has(DeepNoticeHoldTrait)).toBe(false);
        expect(moved()).toBeGreaterThan(0.6);
    });

    it("walks through a light hit that cuts its notice short", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", 10, 0);
        const shade = standShade(scene, 0, 0);
        scene.step(1);
        scene.moveTo(character, 8, 0);
        for (let tick = 0; tick < 60; tick++) {
            if (readState(shade) === DeepShadeState.Chasing) break;
            scene.step(1 / 60);
        }
        const from = shade.get(TransformTrait)?.position.clone();
        if (!from) throw new Error("The shade stands nowhere.");
        const moved = () => {
            const at = shade.get(TransformTrait)?.position;
            return at ? measureLength(at.x - from.x, at.z - from.z) : 0;
        };
        //  A tenth of its health: too light to flinch it.
        dealDamage(requireAuthority(scene.world), shade, { amount: 3 });
        //  The mark goes on the hit and the first slow steps follow.
        scene.step(0.15);
        expect(shade.has(DeepNoticeHoldTrait)).toBe(false);
        expect(moved()).toBeGreaterThan(0.05);
        scene.step(0.5);
        expect(moved()).toBeGreaterThan(0.8);
    });

    it("keeps its notice's hold through a hit that takes no health", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", 10, 0);
        const shade = standShade(scene, 0, 0);
        scene.step(1);
        scene.moveTo(character, 8, 0);
        for (let tick = 0; tick < 60; tick++) {
            if (readState(shade) === DeepShadeState.Chasing) break;
            scene.step(1 / 60);
        }
        const from = shade.get(TransformTrait)?.position.clone();
        if (!from) throw new Error("The shade stands nowhere.");
        dealDamage(requireAuthority(scene.world), shade, { amount: 0 });
        scene.step(0.15);
        const at = shade.get(TransformTrait)?.position;
        expect(shade.has(DeepNoticeHoldTrait)).toBe(true);
        expect(
            at ? measureLength(at.x - from.x, at.z - from.z) : 1,
        ).toBeLessThan(0.05);
    });

    it("plants 1.6 m from her and winds up its bite there as the engine's melee cast, landing it its ring's second-long tell on", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const shade = standShade(scene, -37.5, 0);
        for (let tick = 0; tick < 150 && !shade.has(CastingTrait); tick++)
            scene.step(1 / 30);
        const cast = shade.get(CastingTrait);
        expect(cast?.target).toBe(character);
        expect(cast?.castSeconds).toBe(readCommonBeat(1).tellSeconds);
        expect(measureStandOff(ShadeKind.Shade)).toBe(commonPlant.plantAt);
        //  It braked in to its plant, and tells from there.
        const planted = readAway(shade, character);
        expect(planted).toBeGreaterThan(commonPlant.plantAt - 0.25);
        expect(planted).toBeLessThanOrEqual(commonPlant.plantAt + 0.2);
        const health = () => character.get(HealthTrait)?.current ?? 0;
        expect(health()).toBe(100);
        //  Standing still through the tell, she takes it on its release,
        //  30 ticks of 30 a second on; the common kept its plant.
        for (let tick = 0; tick < 29; tick++) scene.step(1 / 30);
        expect(health()).toBe(100);
        expect(readAway(shade, character)).toBeLessThanOrEqual(planted + 0.02);
        expect(readAway(shade, character)).toBeGreaterThan(
            commonPlant.plantAt - 0.05,
        );
        scene.step(1 / 30);
        expect(health()).toBe(100 - shadeDamage);
        expect(shade.has(CastingTrait)).toBe(false);
    });

    it("lunges in at its release, and misses her once she stands 3.4 m off as its coil starts", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const shade = standShade(scene, -37.5, 0);
        for (let tick = 0; tick < 150 && !shade.has(CastingTrait); tick++)
            scene.step(1 / 30);
        expect(shade.has(CastingTrait)).toBe(true);
        const release = shade.get(CastingTrait)?.releaseAtSeconds ?? 0;
        while (
            readGameSeconds(scene.world) <
            release - commonPlant.coilSeconds + 0.05
        )
            scene.step(1 / 30);
        //  She goes straight away from it to 3.4 m between the two.
        const from = shade.get(TransformTrait)?.position;
        const to = character.get(TransformTrait)?.position;
        if (!from || !to) throw new Error("No place.");
        const away = measureLength(to.x - from.x, to.z - from.z);
        const back = 3.4 / away;
        scene.moveTo(
            character,
            from.x + (to.x - from.x) * back,
            from.z + (to.z - from.z) * back,
        );
        while (readGameSeconds(scene.world) < release) scene.step(1 / 30);
        const atRelease = readAway(shade, character);
        scene.step(0.3);
        //  Its lunge carried it in, short of her, and bit nothing.
        expect(readAway(shade, character)).toBeLessThan(atRelease - 0.2);
        expect(character.get(HealthTrait)?.current).toBe(100);
    });

    /** Ada on the meadow's lane clear for 50 m west at `tickRate`, a
     *  common 4.5 m east of her that has noticed her. */
    async function openLane(tickRate: TickRate, x = 44) {
        const scene = await openDeepNight({ second: nightSecond, tickRate });
        const { character } = scene.join("ada", x, 10);
        const shade = standShade(scene, x + 4.5, 10);
        for (
            let tick = 0;
            tick < 5 * tickRate && readCommonQuarry(shade) !== character;
            tick++
        )
            scene.step(1 / tickRate);
        expect(readCommonQuarry(shade)).toBe(character);
        return { scene, character, shade };
    }

    it.each([20, 30, 60] as const)(
        "closes on her and tells while she walks backwards from it at %i ticks a second, with no feint as it hunts her alone",
        async (tickRate) => {
            const { scene, character, shade } = await openLane(tickRate);
            //  She backs west at the backward walk's 0.6 of her jog, 2.25
            //  m/s. Its run gains about 0.46 m/s on it, so it plants in
            //  about 6 s.
            const startX = readFeet(character).x;
            holdInput(scene, characters.inputs.move, { x: -0.6, y: 0 });
            let ticks = 0;
            for (; ticks < 14 * tickRate && !shade.has(CastingTrait); ticks++)
                scene.step(1 / tickRate);
            holdInput(scene, characters.inputs.move, { x: 0, y: 0 });
            expect(shade.has(CastingTrait)).toBe(true);
            //  Caught walking, not pinned at an edge.
            const pace = (startX - readFeet(character).x) / (ticks / tickRate);
            expect(pace).toBeGreaterThan(0.6 * keeperSpeeds.jog - 0.3);
            expect(shade.get(CommonFeintTrait)?.atSeconds ?? -1).toBe(-1);
        },
        60_000,
    );

    it("falls behind a player who jogs straight away, and never tells", async () => {
        const { scene, character, shade } = await openLane(30);
        const before = readAway(shade, character);
        holdInput(scene, characters.inputs.move, { x: -1, y: 0 });
        let hasTold = false;
        for (let tick = 0; tick < 8 * 30; tick++) {
            scene.step(1 / 30);
            hasTold ||= shade.has(CastingTrait);
        }
        holdInput(scene, characters.inputs.move, { x: 0, y: 0 });
        expect(hasTold).toBe(false);
        expect(readAway(shade, character)).toBeGreaterThan(before + 4);
    }, 60_000);

    it("closes on a player who backs away from beyond a turn's reach, and takes its turn again", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", 44, 10);
        //  A band 2 common, 0.7 m/s faster than her backward walk, noticing
        //  her at 4.5 m, then 8.5 m behind her as she goes: its first turn
        //  lapses on its run in 6.25 m off, past a turn's reach.
        clearSpot(scene, 48.5, 10);
        const shade = spawnDeepShade(requireAuthority(scene.world), {
            kind: ShadeKind.Shade,
            band: Band.Second,
            cell: readDeepCell(48.5, 10),
            at: { x: 48.5, y: 0, z: 10 },
        });
        for (
            let tick = 0;
            tick < 150 && readCommonQuarry(shade) !== character;
            tick++
        )
            scene.step(1 / 30);
        expect(readCommonQuarry(shade)).toBe(character);
        scene.moveTo(character, 40, 10);
        holdInput(scene, characters.inputs.move, { x: -0.6, y: 0 });
        let lapsedAt = -1;
        let isTakenAgain = false;
        for (let tick = 0; tick < 13 * 30 && !isTakenAgain; tick++) {
            scene.step(1 / 30);
            const clock = character.get(TellClockTrait);
            const holds = !!clock && holdsTurn(clock, shade);
            if (!holds && lapsedAt < 0) lapsedAt = tick;
            if (holds && lapsedAt >= 0) isTakenAgain = true;
        }
        holdInput(scene, characters.inputs.move, { x: 0, y: 0 });
        expect(lapsedAt).toBeGreaterThan(0);
        expect(isTakenAgain).toBe(true);
    }, 60_000);

    it("brakes onto its plant when she stops dead from a walk while the clock holds its tell, never onto her", async () => {
        const { scene, character, shade } = await openLane(20);
        holdInput(scene, characters.inputs.move, { x: -0.6, y: 0 });
        for (
            let tick = 0;
            tick < 14 * 20 &&
            readAway(shade, character) > commonPlant.plantAt + 0.5;
            tick++
        )
            scene.step(1 / 20);
        expect(readAway(shade, character)).toBeLessThan(
            commonPlant.plantAt + 0.6,
        );
        //  She stops dead, and the clock holds the next tell a second, as
        //  another common's spacing would.
        holdInput(scene, characters.inputs.move, { x: 0, y: 0 });
        const now = readGameSeconds(scene.world);
        setTraitForTest(character, TellClockTrait, (clock) => ({
            ...clock,
            startAtSeconds: now + 1,
            endAtSeconds: now + 1,
        }));
        let nearest = Infinity;
        for (let tick = 0; tick < 20; tick++) {
            scene.step(1 / 20);
            nearest = Math.min(nearest, readAway(shade, character));
        }
        expect(shade.has(CastingTrait)).toBe(false);
        expect(nearest).toBeGreaterThan(commonPlant.plantAt - 0.05);
        //  On its plant, not short of it.
        expect(readAway(shade, character)).toBeLessThan(
            commonPlant.plantAt + 0.1,
        );
    });

    it("reads a jog pressed into the map's edge as standing, so it stops on its plant, not past it", async () => {
        //  The meadow's west edge stands 3.7 m west of her.
        const { scene, character, shade } = await openLane(20, -46);
        holdInput(scene, characters.inputs.move, { x: -1, y: 0 });
        for (
            let tick = 0;
            tick < 5 * 20 && readAway(shade, character) > commonPlant.brakeFrom;
            tick++
        )
            scene.step(1 / 20);
        //  The clock holds its tell, so its brake alone stops it.
        const now = readGameSeconds(scene.world);
        setTraitForTest(character, TellClockTrait, (clock) => ({
            ...clock,
            startAtSeconds: now + 2,
            endAtSeconds: now + 2,
        }));
        const pressed = readFeet(character).x;
        let nearest = Infinity;
        for (let tick = 0; tick < 30; tick++) {
            scene.step(1 / 20);
            nearest = Math.min(nearest, readAway(shade, character));
        }
        holdInput(scene, characters.inputs.move, { x: 0, y: 0 });
        //  She stood pressed into it the whole time.
        expect(Math.abs(readFeet(character).x - pressed)).toBeLessThan(0.05);
        expect(nearest).toBeGreaterThan(commonPlant.plantAt - 0.05);
    });

    it("never passes its plant when she runs into the map's edge with it close behind", async () => {
        //  She reaches the meadow's west edge after about 8.8 s, as it
        //  closes on its plant behind her.
        const { scene, character, shade } = await openLane(20, -18);
        holdInput(scene, characters.inputs.move, { x: -1, y: 0 });
        for (
            let tick = 0;
            tick < 12 * 20 && readAway(shade, character) > 3;
            tick++
        )
            scene.step(1 / 20);
        expect(shade.has(CastingTrait)).toBe(false);
        //  The clock holds its tell from here, inside the turn's lapse, so
        //  its brake alone stops it.
        const now = readGameSeconds(scene.world);
        setTraitForTest(character, TellClockTrait, (clock) => ({
            ...clock,
            startAtSeconds: now + 3,
            endAtSeconds: now + 3,
        }));
        let nearest = Infinity;
        let pinned = 0;
        let last = readFeet(character).x;
        for (let tick = 0; tick < 3 * 20; tick++) {
            scene.step(1 / 20);
            nearest = Math.min(nearest, readAway(shade, character));
            const x = readFeet(character).x;
            if (Math.abs(x - last) < 1e-3) pinned++;
            last = x;
        }
        holdInput(scene, characters.inputs.move, { x: 0, y: 0 });
        //  Pinned at the edge for half a second or more of it.
        expect(pinned).toBeGreaterThan(10);
        expect(nearest).toBeGreaterThan(commonPlant.plantAt - 0.02);
        expect(readAway(shade, character)).toBeLessThan(
            commonPlant.plantAt + 0.1,
        );
    });

    it("reads no pace on the first step of a hunt taken up again", async () => {
        const { scene, character, shade } = await openLane(20);
        holdInput(scene, characters.inputs.move, { x: -1, y: 0 });
        scene.step(1);
        expect(character.get(QuarryFeetTrait)?.paceX ?? 0).toBeLessThan(-3);
        //  It gives her up for two steps, and takes her up again.
        const writer = requireAuthority(scene.world);
        huntOnBeat(writer, shade, null);
        setTraitForTest(shade, ChaseTrait, { target: null });
        scene.step(1 / 20);
        scene.step(1 / 20);
        huntOnBeat(writer, shade, character);
        scene.step(1 / 20);
        expect(character.get(QuarryFeetTrait)?.paceX).toBe(0);
        holdInput(scene, characters.inputs.move, { x: 0, y: 0 });
    });

    it("keeps a waiting common's place through a checkpoint restored on its own world", async () => {
        const scene = await openDeepNight({
            second: nightSecond,
            tickRate: 20,
        });
        const { character } = scene.join("ada", 44, 10);
        const near = standShade(scene, 48.5, 10);
        const far = standShade(scene, 47.5, 12);
        const isHunting = () =>
            readCommonQuarry(near) === character &&
            readCommonQuarry(far) === character;
        for (let tick = 0; tick < 5 * 20 && !isHunting(); tick++)
            scene.step(1 / 20);
        expect(isHunting()).toBe(true);
        //  Taken before either waits on a place.
        const checkpoint = captureWorldForTest(scene.world);
        const isWaiting = (common: Entity) => {
            const target = common.get(ChaseTrait)?.target;
            return !!target && target !== character;
        };
        for (
            let tick = 0;
            tick < 3 * 20 && !isWaiting(near) && !isWaiting(far);
            tick++
        )
            scene.step(1 / 20);
        expect(isWaiting(near) || isWaiting(far)).toBe(true);
        expect(restoreWorldForTest(scene.world, checkpoint).problems).toEqual(
            [],
        );
        //  Played on from the checkpoint, one of them waits again.
        let isAgain = false;
        for (let tick = 0; tick < 3 * 20 && !isAgain; tick++) {
            scene.step(1 / 20);
            isAgain = scene.world
                .query(deepShades)
                .some((common) => isWaiting(common));
        }
        expect(isAgain).toBe(true);
    });

    /** Ada on the meadow at 20 ticks a second with two commons on her,
     *  stepped until one of them waits on a place. */
    async function openWaiting() {
        const scene = await openDeepNight({
            second: nightSecond,
            tickRate: 20,
        });
        const { character } = scene.join("ada", 44, 10);
        const commons = [
            standShade(scene, 48.5, 10),
            standShade(scene, 47.5, 12),
        ];
        const readWaiting = () =>
            commons.find((common) => {
                const target = common.get(ChaseTrait)?.target;
                return !!target && target.has(CommonPlaceTrait);
            });
        for (let tick = 0; tick < 6 * 20 && !readWaiting(); tick++)
            scene.step(1 / 20);
        const waiting = readWaiting();
        if (!waiting) throw new Error("No common waits.");
        const readPoints = () => scene.world.query(CommonPlaceTrait);
        return { scene, character, waiting, readWaiting, readPoints };
    }

    it("destroys a waiting common's point with it", async () => {
        const { scene, waiting, readPoints } = await openWaiting();
        expect(readPoints()).toHaveLength(1);
        //  Gone before the beat steps, as a camp's eviction takes it.
        destroy(requireAuthority(scene.world), waiting);
        scene.step(1 / 20);
        expect(readPoints()).toHaveLength(0);
    });

    it("counts a waiting common's half second on its place only once it stands near its ring, not on its bearing alone", async () => {
        //  One turn at a time, so three close in make a full front and the
        //  fourth common waits on its place.
        const scene = await openDeepNight({
            second: nightSecond,
            tickRate: 20,
        });
        runAuthoritativeSystemForTest(
            { world: scene.world, step: () => scene.step(1 / 20) },
            (step) => setNightKnobs(step, { beat: { slots: 1, wideSlots: 1 } }),
        );
        const { character } = scene.join("ada", 44, 10);
        const commons = [
            standShade(scene, 47, 10),
            standShade(scene, 46.5, 12),
            standShade(scene, 46.5, 8),
            standShade(scene, 46, 13.5),
        ];
        /** Steps a tick, the player's health kept full. */
        const stepOn = () => {
            const health = character.get(HealthTrait);
            if (health)
                addOrSetTrait(
                    requireAuthority(scene.world),
                    character,
                    HealthTrait,
                    {
                        ...health,
                        current: health.maximum,
                    },
                );
            scene.step(1 / 20);
        };
        const readThere = () =>
            commons.find((common) => common.get(CommonWaitTrait)?.isThere);
        for (let tick = 0; tick < 12 * 20 && !readThere(); tick++) stepOn();
        const waiting = readThere();
        if (!waiting) throw new Error("No common came onto its place.");
        const centre = character.get(TransformTrait)?.position;
        const at = waiting.get(TransformTrait)?.position;
        if (!centre || !at) throw new Error("No feet.");
        //  Out along its own bearing, 6 m past the hold ring, so it walks
        //  straight in on its place's bearing.
        const bearing = Math.atan2(at.z - centre.z, at.x - centre.x);
        const out = commonPlaces.holdRadius + 6;
        teleport(requireAuthority(scene.world), waiting, {
            position: {
                x: centre.x + Math.cos(bearing) * out,
                y: at.y,
                z: centre.z + Math.sin(bearing) * out,
            },
        });
        let outOnBearing = 0;
        let stampedOut = 0;
        for (let tick = 0; tick < 3 * 20; tick++) {
            stepOn();
            const wait = waiting.get(CommonWaitTrait);
            const feet = waiting.get(TransformTrait)?.position;
            if (!wait || !feet) continue;
            const radial = Math.hypot(feet.x - centre.x, feet.z - centre.z);
            if (radial - commonPlaces.holdRadius <= 1.5) continue;
            if (wait.isThere) outOnBearing++;
            if (wait.thereAtSeconds >= 0) stampedOut++;
        }
        //  It stood on its place's bearing while still out, and counted
        //  none of that as time on its place.
        expect(outOnBearing).toBeGreaterThan(0);
        expect(stampedOut).toBe(0);
        //  Back on its ring it counts.
        let stampedOnRing = false;
        for (let tick = 0; tick < 20 * 20 && !stampedOnRing; tick++) {
            stepOn();
            const wait = waiting.get(CommonWaitTrait);
            const feet = waiting.get(TransformTrait)?.position;
            if (wait && feet && wait.thereAtSeconds >= 0)
                stampedOnRing =
                    Math.hypot(feet.x - centre.x, feet.z - centre.z) -
                        commonPlaces.holdRadius <=
                    1;
        }
        expect(stampedOnRing).toBe(true);
    }, 60_000);

    it("keeps a waiting common's own point through a checkpoint taken while it waits", async () => {
        const { scene, waiting, readPoints } = await openWaiting();
        const point = waiting.get(ChaseTrait)?.target;
        const checkpoint = captureWorldForTest(scene.world);
        scene.step(2);
        expect(restoreWorldForTest(scene.world, checkpoint).problems).toEqual(
            [],
        );
        scene.step(1 / 20);
        //  The same point, and no second one.
        expect(waiting.get(ChaseTrait)?.target).toBe(point);
        expect(readPoints()).toHaveLength(1);
    });

    it("reads a teleport as standing still, so its brake's stop stays on its plant", async () => {
        const { scene, character, shade } = await openLane(20);
        for (
            let tick = 0;
            tick < 5 * 20 && readAway(shade, character) > 3.6;
            tick++
        )
            scene.step(1 / 20);
        expect(shade.has(CastingTrait)).toBe(false);
        //  A jump of 0.3 m keeps her inside its brake's span, where its
        //  pace reads hers.
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("No place.");
        teleport(requireAuthority(scene.world), character, {
            position: { x: feet.x - 0.3, y: feet.y, z: feet.z },
            keepVelocity: false,
        });
        expect(readAway(shade, character)).toBeLessThan(commonPlant.brakeFrom);
        const run = deepRunSpeeds[Band.First];
        for (let tick = 0; tick < 3; tick++) {
            scene.step(1 / 20);
            const chase = shade.get(ChaseTrait);
            expect(chase?.reach).toBeGreaterThanOrEqual(commonPlant.plantAt);
            expect(chase?.speed).toBeLessThan(run - 0.1);
        }
    });

    it("follows its lunge through facing her, never turned away mid-strike", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const shade = standShade(scene, -37.5, 0);
        for (let tick = 0; tick < 150 && !shade.has(CastingTrait); tick++)
            scene.step(1 / 30);
        for (let tick = 0; tick < 60 && shade.has(CastingTrait); tick++)
            scene.step(1 / 30);
        expect(shade.has(CastingTrait)).toBe(false);
        const atRelease = readAway(shade, character);
        const facing = () =>
            new Vector3(0, 0, 1).applyQuaternion(
                shade.get(TransformTrait)?.rotation ?? new Quaternion(),
            );
        const faced = facing();
        let farthest = 0;
        let turned = 0;
        for (let tick = 0; tick < 9; tick++) {
            scene.step(1 / 30);
            farthest = Math.max(farthest, readAway(shade, character));
            turned = Math.max(turned, facing().angleTo(faced));
        }
        expect(turned).toBeLessThan(Math.PI / 6);
        //  In through the strike, never back out of it.
        expect(farthest).toBeLessThan(atRelease);
        expect(readAway(shade, character)).toBeLessThan(atRelease - 0.15);
    });

    it("starts its lunge on the release's own tick, with the strike", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const shade = standShade(scene, -37.5, 0);
        for (let tick = 0; tick < 150 && !shade.has(CastingTrait); tick++)
            scene.step(1 / 30);
        expect(shade.has(CastingTrait)).toBe(true);
        let before = readAway(shade, character);
        for (let tick = 0; tick < 60 && shade.has(CastingTrait); tick++) {
            before = readAway(shade, character);
            scene.step(1 / 30);
        }
        expect(shade.has(CastingTrait)).toBe(false);
        //  The tick that released the bite moved it in already.
        expect(readAway(shade, character)).toBeLessThan(before - 0.05);
    });

    it("drops a wind-up the tick it gives up its player, and on a heavy hit's flinch", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const shade = standShade(scene, -37.5, 0);
        const windUp = () => {
            for (let tick = 0; tick < 150 && !shade.has(CastingTrait); tick++)
                scene.step(1 / 30);
            expect(shade.has(CastingTrait)).toBe(true);
        };
        const health = () => character.get(HealthTrait)?.current ?? 0;
        //  A hit of half its health flinches it, even on the tick its blow
        //  would land: the tell stops, and lands nothing.
        windUp();
        const before = health();
        const release = shade.get(CastingTrait)?.releaseAtSeconds ?? 0;
        while (readGameSeconds(scene.world) < release - 1.5 / 60)
            scene.step(1 / 60);
        dealDamage(requireAuthority(scene.world), shade, { amount: 15 });
        scene.step(1 / 60);
        expect(readGameSeconds(scene.world)).toBeCloseTo(release, 6);
        expect(shade.has(CastingTrait)).toBe(false);
        scene.step(tellSeconds);
        expect(health()).toBe(before);
        //  Down, she is given up, the tell with her.
        windUp();
        dealDamage(requireAuthority(scene.world), character, { amount: 100 });
        scene.step(1 / 30);
        expect(readState(shade)).toBe(DeepShadeState.Returning);
        expect(shade.has(CastingTrait)).toBe(false);
    });

    it("turns on a player who shoots it from 38 m with no notice of her, and not on one who shoots from past the room's 60 m", async () => {
        //  On the stretch of the meadow the leash's chase runs over. A
        //  second player stands 12 m off the far one, past its notice, so
        //  its cell keeps it, as it keeps a spare one a player can see.
        const shootFrom = async (away: number, isWatched: boolean) => {
            const scene = await openDeepNight({ second: nightSecond });
            const { character } = scene.join("ada", 45, 0);
            const shade = standShade(scene, 45 - away, 0);
            if (isWatched) scene.join("bob", 45 - away, 12);
            scene.step(0.5);
            expect(readState(shade)).toBe(DeepShadeState.Idle);
            dealDamage(requireAuthority(scene.world), shade, {
                amount: 1,
                instigator: readInstigator(scene.world, character),
            });
            scene.step(1);
            return { scene, character, shade };
        };
        expect(interestRadius).toBe(60);
        const near = await shootFrom(38, false);
        expect(readState(near.shade)).toBe(DeepShadeState.Chasing);
        expect(readCommonQuarry(near.shade)).toBe(near.character);
        //  Running at her, not standing through a notice.
        expect(readAway(near.shade, near.character)).toBeLessThan(37);
        const far = await shootFrom(65, true);
        expect(readState(far.shade)).toBe(DeepShadeState.Idle);
    }, 60_000);

    it("gives up a player who is knocked out", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const shade = standShade(scene, -37.5, 0);
        scene.step(0.5 + noticeHold);
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
        dealDamage(requireAuthority(scene.world), character, { amount: 100 });
        scene.step(1 / 30);
        expect(readState(shade)).toBe(DeepShadeState.Returning);
    });

    it("gives up when a common can reach with its bite but cannot close enough to start it", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const writer = requireAuthority(scene.world);
        for (const x of [-0.65, 0.65])
            spawn(writer, {
                position: [x, 0, 0],
                collider: { shape: box({ size: [0.2, 4, 1.5] }) },
            });
        for (const z of [-0.65, 0.65])
            spawn(writer, {
                position: [0, 0, z],
                collider: { shape: box({ size: [1.5, 4, 0.2] }) },
            });
        const { character } = scene.join("ada", 2.5, 0);
        const shade = standShade(scene, 0, 0);
        scene.step(0.8);
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
        expect(readAway(shade, character)).toBeLessThan(
            measureStrikeReach(ShadeKind.Shade),
        );
        expect(readAway(shade, character)).toBeGreaterThan(2);
        const until = readGameSeconds(scene.world) + 4.5;
        while (
            readGameSeconds(scene.world) < until &&
            readState(shade) === DeepShadeState.Chasing
        )
            scene.step(1 / 30);
        expect(shade.get(ChaseTrait)?.target).toBe(
            shade.get(DeepShadeTrait)?.den,
        );
    }, 60_000);

    it.each([
        { kind: ShadeKind.Shade, distance: 1.6, stand: standShade },
        { kind: ShadeKind.Caster, distance: 1.9, stand: standCaster },
    ])(
        "gives up when a wall blocks a $kind already close enough to attack",
        async ({ kind, distance, stand }) => {
            const scene = await openDeepNight({ second: nightSecond });
            const writer = requireAuthority(scene.world);
            for (const x of [-0.65, 0.65])
                spawn(writer, {
                    position: [x, 0, 0],
                    collider: { shape: box({ size: [0.2, 4, 1.5] }) },
                });
            for (const z of [-0.65, 0.65])
                spawn(writer, {
                    position: [0, 0, z],
                    collider: { shape: box({ size: [1.5, 4, 0.2] }) },
                });
            const { character } = scene.join("ada", distance, 0);
            const shade = stand(scene, 0, 0);
            scene.step(0.8);
            const attackDistance =
                kind === ShadeKind.Shade ? commonTellReach : 2;
            expect(readState(shade)).toBe(DeepShadeState.Chasing);
            expect(readAway(shade, character)).toBeLessThan(attackDistance);
            expect(shade.has(CastingTrait)).toBe(false);
            const until = readGameSeconds(scene.world) + 4.5;
            while (
                readGameSeconds(scene.world) < until &&
                readState(shade) === DeepShadeState.Chasing
            )
                scene.step(1 / 30);
            expect(readAway(shade, character)).toBeLessThan(attackDistance);
            expect(shade.get(ChaseTrait)?.target).toBe(
                shade.get(DeepShadeTrait)?.den,
            );
        },
        60_000,
    );

    it("gives up a stalled chase once its player is past where it could notice her from its leash", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -40, -33);
        const shade = standShade(scene, -40, -37.5);
        //  Past its notice's hold, so it has left its den.
        scene.step(0.5 + noticeHold);
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
        //  She is gone faster than it follows, as from a shade held at a
        //  bank it cannot climb: 76 m from its den, within the 77 m, it
        //  chases on, and 78 m off it gives up.
        expect(leashReach + noticeReach[NoticeCue.Gunshot]).toBe(77);
        scene.moveTo(character, 15.1, 14.84);
        scene.step(0.2);
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
        scene.moveTo(character, 16.55, 16.22);
        for (let tick = 0; tick < 12; tick++) {
            if (readState(shade) !== DeepShadeState.Chasing) break;
            scene.step(1 / 60);
        }
        expect(readState(shade)).toBe(DeepShadeState.Returning);
    });

    it("gives up a stalled caster's chase once its player is past its 87 m from its den", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -40, -33);
        const caster = standCaster(scene, -40, -37.5);
        scene.step(0.5 + deepNoticeHoldSeconds[ShadeKind.Caster]);
        expect(readState(caster)).toBe(DeepShadeState.Chasing);
        //  86 m from its den, within its 60 m leash and 27 m gunshot, it
        //  chases on, and 88 m off it gives up.
        expect(
            leashReach + wildNoticeReaches[ShadeKind.Caster][NoticeCue.Gunshot],
        ).toBe(87);
        scene.moveTo(character, 22.35, 21.73);
        scene.step(0.2);
        expect(readState(caster)).toBe(DeepShadeState.Chasing);
        scene.moveTo(character, 23.8, 23.11);
        scene.step(0.2);
        //  It gives up for its den, where it stands already, throwing
        //  from where it noticed her.
        expect(readState(caster)).not.toBe(DeepShadeState.Chasing);
        expect(caster.get(ChaseTrait)?.target).toBe(
            caster.get(DeepShadeTrait)?.den,
        );
    });

    it("goes out of sight when it cannot get home in 30 s, for its cell to stand it again", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const shade = standShade(scene, -37.5, 0);
        scene.step(0.5 + noticeHold);
        const den = shade.get(DeepShadeTrait)?.den;
        if (!den) throw new Error("The shade holds no den.");
        //  She is knocked out, and it gives up; then it is held 60 m
        //  from its den, as at a bank it cannot climb.
        dealDamage(requireAuthority(scene.world), character, {
            amount: 100,
        });
        scene.step(1 / 30);
        expect(readState(shade)).toBe(DeepShadeState.Returning);
        const hold = () => {
            if (!shade.isAlive()) return;
            teleport(requireAuthority(scene.world), shade, {
                position: { x: 20, y: 0.5, z: 0 },
                keepVelocity: false,
            });
            scene.step(0.5);
        };
        for (let half = 0; half < 56; half++) hold();
        expect(shade.isAlive()).toBe(true);
        for (let half = 0; half < 8; half++) hold();
        expect(shade.isAlive()).toBe(false);
        expect(den.isAlive()).toBe(false);
    }, 60_000);

    it("gives up a player who steps into a lantern's light", async () => {
        const scene = await openDeepNight({
            second: nightSecond,
            lanterns: [[30, 0]],
        });
        const { character } = scene.join("ada", -33, 0);
        const shade = standShade(scene, -37.5, 0);
        scene.step(0.5 + noticeHold);
        expect(readState(shade)).toBe(DeepShadeState.Chasing);
        // Leave room to see the shade return before it reaches its den.
        scene.moveTo(shade, -37.5, 4);
        expect(readCommonQuarry(shade)).toBe(character);
        scene.moveTo(character, 28, 0);
        scene.step(0.2);
        expect(readState(shade)).toBe(DeepShadeState.Returning);
        expect(readCommonQuarry(shade)).not.toBe(character);
    });
});

describe("a Deep shade's looks", () => {
    /** Whether the 20-a-second step at game second `seconds` is one of
     *  `shade`'s looks: the first at or after a moment of the
     *  `lookSeconds` grid its own offset sets. */
    function isLookStep(seconds: number, shade: Entity) {
        const periods = (at: number) =>
            Math.floor(
                (at - readLookOffsetSeconds(shade)) / lookSeconds + 1e-6,
            );
        return periods(seconds) > periods(seconds - 1 / 20);
    }

    /** The most a look waits at 20 a second: three steps past the first. */
    const longestWait = lookSeconds - 1 / 20 + 1e-6;

    it("looks for a player while idle on one step in four at 20 ticks a second, each shade on the phase its entity sets", async () => {
        expect(lookSeconds).toBe(0.2);
        const scene = await openDeepNight({
            second: nightSecond,
            tickRate: 20,
        });
        const { character } = scene.join("ada", 30, 0);
        const shades = Array.from({ length: 8 }, (_, index) => {
            const angle = (index / 8) * Math.PI * 2;
            return standShade(
                scene,
                4.5 * Math.cos(angle),
                4.5 * Math.sin(angle),
            );
        });
        //  The looks spread over the four steps of a period.
        const offsets = new Set(shades.map(readLookOffsetSeconds));
        expect(offsets.size).toBeGreaterThanOrEqual(3);
        for (const offset of offsets) {
            expect(offset).toBeGreaterThanOrEqual(0);
            expect(offset).toBeLessThan(lookSeconds);
        }
        scene.step(1);
        expect(shades.map(readState)).toEqual(
            shades.map(() => DeepShadeState.Idle),
        );
        //  The step `moveTo` takes stands her in reach.
        const movedAt = readGameSeconds(scene.world);
        scene.moveTo(character, 0, 0);
        scene.step(lookSeconds);
        for (const shade of shades) {
            expect(readState(shade)).toBe(DeepShadeState.Chasing);
            const noticedAt = shade.get(DeepShadeTrait)?.stateAtSeconds ?? -1;
            //  On one of its own looks, within four steps of her coming.
            expect(isLookStep(noticedAt, shade)).toBe(true);
            expect(noticedAt - movedAt).toBeGreaterThanOrEqual(-1e-6);
            expect(noticedAt - movedAt).toBeLessThanOrEqual(longestWait);
        }
    });

    it("looks on the same steps in a rerun, and when a shade before it in the query goes", async () => {
        /** The game second the shade at 0, 6 notices her, with the shade
         *  spawned before it destroyed or kept. */
        async function readNoticeSeconds(isFirstGone: boolean) {
            const scene = await openDeepNight({
                second: nightSecond,
                tickRate: 20,
            });
            //  Within the 40 m both stand in her sight, so neither goes as
            //  a spare, and past the lamp's 9 m.
            const { character } = scene.join("ada", 12, 0);
            const first = standShade(scene, -20, 0);
            const shade = standShade(scene, 0, 4.5);
            scene.step(1);
            if (isFirstGone) destroy(requireAuthority(scene.world), first);
            scene.moveTo(character, 0, 0);
            for (let tick = 0; tick < 8; tick++) {
                if (readState(shade) === DeepShadeState.Chasing) break;
                scene.step(1 / 20);
            }
            expect(readState(shade)).toBe(DeepShadeState.Chasing);
            return shade.get(DeepShadeTrait)?.stateAtSeconds;
        }
        const kept = await readNoticeSeconds(false);
        expect(await readNoticeSeconds(false)).toBe(kept);
        expect(await readNoticeSeconds(true)).toBe(kept);
    }, 60_000);
});

describe("the Deep's commons on one player", () => {
    it("gives every player's character a tell clock, and caps no approach slots", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        expect(character.has(TellClockTrait)).toBe(true);
        expect(character.get(ApproachSlotsTrait)).toBeUndefined();
    });

    it("tells two at a time at most, their starts the stagger apart, a front of four staying at her after their bites, the rest waiting on moving places 4.5 m round her", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const commons = [
            standShade(scene, -38, 0),
            standShade(scene, -37, 3),
            standShade(scene, -37, -3),
            standShade(scene, -30, 3.5),
            standShade(scene, -30, -3.5),
            standShade(scene, -33, 4.4),
        ];
        //  Through their notices, then a beat of 6 s.
        scene.step(2);
        for (const common of commons)
            expect(readState(common)).toBe(DeepShadeState.Chasing);
        const healthBefore = character.get(HealthTrait)?.current ?? 0;
        let mostTelling = 0;
        let nearestWaiting = Infinity;
        const starts: number[] = [];
        let waitingTicks = 0;
        let heldTicks = 0;
        const walked = new Map(commons.map((common) => [common, 0]));
        const stillTicks = new Map<Entity, number>();
        let mostStill = 0;
        let lungeTicks = 0;
        let mostInFront = 0;
        const walkedOff = new Set<Entity>();
        const last = new Map(
            commons.map((common) => [
                common,
                common.get(TransformTrait)?.position.clone(),
            ]),
        );
        for (let tick = 0; tick < 6 * 30; tick++) {
            scene.step(1 / 30);
            const clock = character.get(TellClockTrait);
            if (
                clock &&
                clock.startAtSeconds >= 0 &&
                starts.at(-1) !== clock.startAtSeconds
            )
                starts.push(clock.startAtSeconds);
            mostTelling = Math.max(
                mostTelling,
                commons.filter((one) => one.has(CastingTrait)).length,
            );
            mostInFront = Math.max(
                mostInFront,
                commons.filter(
                    (one) =>
                        !one.has(CommonWaitTrait) &&
                        !one.has(DeepNoticeHoldTrait),
                ).length,
            );
            for (const common of commons) {
                //  One that has bitten stays with her.
                if (
                    common.has(CommonWaitTrait) &&
                    (common.get(ShadeStrikeTrait)?.restEndAtSeconds ?? -1) >= 0
                )
                    walkedOff.add(common);
                //  Through its lunge's follow-through a common takes no
                //  place.
                if (common.has(CommonLungeTrait)) {
                    lungeTicks++;
                    expect(readPlaceGap(common)).toBeUndefined();
                }
                const at = common.get(TransformTrait)?.position;
                const was = last.get(common);
                let moved = Infinity;
                if (at && was) {
                    moved = measureLength(at.x - was.x, at.z - was.z);
                    walked.set(common, (walked.get(common) ?? 0) + moved);
                    was.copy(at);
                }
                //  One holding a turn and one resting after its bite, which
                //  walks back out from where its lunge carried it.
                if (
                    common.has(CastingTrait) ||
                    (clock && holdsTurn(clock, common)) ||
                    isClawing(common)
                )
                    continue;
                //  A waiting one, once the first tell began.
                if (starts.length === 0) {
                    stillTicks.set(common, 0);
                    continue;
                }
                //  One of her front, which waits at its plant.
                if (!common.has(CommonWaitTrait)) continue;
                //  Ticks in a row it stood on open ground, under a tenth of
                //  a step's speed. One pressed on another's body waits on
                //  the crowd's steering.
                const isPressed = commons.some(
                    (other) =>
                        other !== common && readAway(other, common) < 0.8,
                );
                const still =
                    moved < (0.15 * commonPlaces.stepSpeed) / 30 && !isPressed
                        ? (stillTicks.get(common) ?? 0) + 1
                        : 0;
                stillTicks.set(common, still);
                mostStill = Math.max(mostStill, still);
                const away = readAway(common, character);
                nearestWaiting = Math.min(nearestWaiting, away);
                waitingTicks++;
                if (Math.abs(away - commonPlaces.holdRadius) < 0.5) heldTicks++;
            }
        }
        expect(mostTelling).toBe(2);
        expect(lungeTicks).toBeGreaterThan(0);
        expect(starts.length).toBeGreaterThanOrEqual(3);
        for (let index = 1; index < starts.length; index++)
            expect(
                (starts[index] ?? 0) - (starts[index - 1] ?? 0),
            ).toBeGreaterThanOrEqual(startingKnobs.beat.staggerSeconds - 1e-6);
        //  The waiting ones mostly on the hold ring, none crowding her.
        expect(heldTicks / waitingTicks).toBeGreaterThan(0.5);
        expect(nearestWaiting).toBeGreaterThan(commonPlant.plantAt - 0.4);
        expect(walkedOff.size).toBe(0);
        expect(mostInFront).toBeLessThanOrEqual(
            startingKnobs.beat.slots + commonPlaces.frontSpare,
        );
        //  Each came in or lunged, and none stood still for more than a
        //  quarter of a second while it waited on its place: one whose way
        //  round runs into a rock here turns back after 0.2 s with no
        //  headway.
        for (const common of commons)
            expect(walked.get(common)).toBeGreaterThan(0.5);
        expect(mostStill).toBeLessThanOrEqual(7);
        //  One bite at most for each tell begun.
        const taken = healthBefore - (character.get(HealthTrait)?.current ?? 0);
        expect(taken).toBeGreaterThan(0);
        expect(taken).toBeLessThanOrEqual(starts.length * shadeDamage);
    }, 60_000);

    it("holds two turns or more at once from ring 3 most of the time a crowd hunts her, from a front of five", async () => {
        //  The rows that stood before the site sheet: each yard's spawns
        //  come before the commons', so the rows' count sets the commons'
        //  ids, and their ids set the phases of their sway, which this
        //  share was measured at.
        const scene = await openDeepNight({
            second: nightSecond,
            sites: landmarkSites.filter(
                (site) => !/^(camp|working|fort)-\d-\d+$/.test(site.id),
            ),
        });
        const { character } = scene.join("ada", -33, 0);
        //  Eight round her at 4 m, inside their notice, so every turn
        //  after the first few goes to one of her front.
        const commons = Array.from({ length: 8 }, (_, index) => {
            const turn = (index * 2 * Math.PI) / 8;
            return standShade(
                scene,
                -33 + 4 * Math.cos(turn),
                4 * Math.sin(turn),
            );
        });
        const writer = requireAuthority(scene.world);
        for (const common of commons)
            addOrSetTrait(writer, common, CommonRingTrait, { ring: 3 });
        expect(readBeatSlots(startingKnobs.beat, 3)).toBe(3);
        scene.step(2);
        for (const common of commons)
            expect(readState(common)).toBe(DeepShadeState.Chasing);
        //  Ticks past the first round by the turns held at once.
        const byTurns = [0, 0, 0, 0];
        let mostBitten = 0;
        for (let tick = 0; tick < 30 * 30; tick++) {
            //  She stands through every bite, so the turns run on.
            const health = character.get(HealthTrait);
            if (health)
                addOrSetTrait(writer, character, HealthTrait, {
                    ...health,
                    current: health.maximum,
                });
            scene.step(1 / 30);
            const clock = character.get(TellClockTrait);
            if (!clock || tick < 4 * 30) continue;
            const holders = commons.filter((one) => holdsTurn(clock, one));
            byTurns[holders.length] = (byTurns[holders.length] ?? 0) + 1;
            const bitten = commons.filter(
                (one) =>
                    (one.get(ShadeStrikeTrait)?.restEndAtSeconds ?? -1) >= 0,
            );
            mostBitten = Math.max(mostBitten, bitten.length);
        }
        const ticks = byTurns.reduce((sum, count) => sum + count, 0);
        const share = ((byTurns[2] ?? 0) + (byTurns[3] ?? 0)) / ticks;
        expect(share, byTurns.join(" ")).toBeGreaterThan(0.5);
        //  The front alone has bitten: three turns and two spare.
        expect(mostBitten).toBe(3 + commonPlaces.frontSpare);
    }, 120_000);

    it("sends a common that waited on a place in to its turn within 2 s of one of a full front falling", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const commons = Array.from({ length: 8 }, (_, index) => {
            const turn = (index * 2 * Math.PI) / 8;
            return standShade(
                scene,
                -33 + 4 * Math.cos(turn),
                4 * Math.sin(turn),
            );
        });
        const writer = requireAuthority(scene.world);
        const stepOn = () => {
            const health = character.get(HealthTrait);
            if (health)
                addOrSetTrait(writer, character, HealthTrait, {
                    ...health,
                    current: health.maximum,
                });
            scene.step(1 / 30);
        };
        const listWaiting = () =>
            commons.filter((one) => one.isAlive() && one.has(CommonWaitTrait));
        for (let tick = 0; tick < 8 * 30; tick++) stepOn();
        expect(listWaiting()).toHaveLength(
            8 - startingKnobs.beat.slots - commonPlaces.frontSpare,
        );
        for (let fall = 0; fall < 3; fall++) {
            const fallen = commons.find(
                (one) => one.isAlive() && !one.has(CommonWaitTrait),
            );
            if (!fallen) throw new Error("No common stands in front.");
            const before = listWaiting();
            dealDamage(writer, fallen, { amount: 1000 });
            const isComing = () =>
                before.some((one) => {
                    const clock = character.get(TellClockTrait);
                    return (
                        !one.has(CommonWaitTrait) &&
                        !!clock &&
                        holdsTurn(clock, one)
                    );
                });
            let ticks = 0;
            for (; ticks < 2 * 30 && !isComing(); ticks++) stepOn();
            expect(isComing(), `fall ${fall}`).toBe(true);
            //  Through its tell and its bite, so it stands in front.
            for (let tick = 0; tick < 4 * 30; tick++) stepOn();
        }
    }, 120_000);
});

describe("a Deep shade beside a carried lamp", () => {
    it("runs at its band's speed beside a lit lamp, slowed by nothing, and holds no pounce", async () => {
        expect(deepRunSpeeds[Band.First]).toBeCloseTo(2.71, 2);
        for (const band of [Band.Second, Band.Third, Band.Fourth] as const)
            expect(deepRunSpeeds[band]).toBeCloseTo(2.95, 2);
        for (const band of [Band.First, Band.Second] as const) {
            const scene = await openDeepNight({
                second: nightSecond,
                carried: carriedLantern,
            });
            const { character } = scene.join("ada", -15, 1.8);
            const shade = spawnDeepShade(requireAuthority(scene.world), {
                kind: ShadeKind.Shade,
                band,
                cell: readDeepCell(-23, 1.8),
                at: { x: -23, y: 0, z: 1.8 },
            });
            scene.step(0.1 + noticeHold + 0.1);
            expect(readState(shade)).toBe(DeepShadeState.Chasing);
            expect(readAway(shade, character)).toBeGreaterThan(5);
            expect(shade.get(ChaseTrait)?.speed).toBe(deepRunSpeeds[band]);
            const record = shade.get(DeepShadeTrait) ?? {};
            for (const field of [
                "pounceUntilAtSeconds",
                "edgeSinceAtSeconds",
                "slowedAtSeconds",
            ])
                expect(Object.hasOwn(record, field)).toBe(false);
        }
    }, 60_000);
});

describe("a player among the Deep's shades", () => {
    it("walks a player held between two band-1 shades in reach out between them", async () => {
        const scene = await openDeepNight({ second: nightSecond });
        const { character } = scene.join("ada", -33, 0);
        const shades = [
            standShade(scene, -37.5, 1),
            standShade(scene, -37.5, -1),
        ];
        scene.step(0.5);
        //  Off the beat and with no slot for either, as two creatures whose
        //  own rule closes on her: each closes on her own point and stands
        //  there at its bite's contact, shoulder to shoulder.
        //  The second pinned run showed the same contact.
        for (const shade of shades) {
            huntOnBeat(requireAuthority(scene.world), shade, null);
            addOrSetTrait(requireAuthority(scene.world), shade, ChaseTrait, {
                ...shade.get(ChaseTrait)!,
                target: character,
                reach: biteStandOff,
                approachSlots: false,
            });
        }
        scene.step(1.5);
        const feet = readFeet(character);
        const [firstFeet, secondFeet] = shades.map(readFeet);
        for (const shade of shades)
            expect(readAway(shade, character)).toBeLessThan(commonReach);
        //  Toward the middle of the two, from where she stands.
        const middle = {
            x: (firstFeet.x + secondFeet.x) / 2,
            z: (firstFeet.z + secondFeet.z) / 2,
        };
        const length = measureLength(middle.x - feet.x, middle.z - feet.z);
        const way = {
            x: (middle.x - feet.x) / length,
            z: (middle.z - feet.z) / length,
        };
        holdInput(scene, characters.inputs.move, { x: way.x, y: -way.z });
        //  Two seconds of her walk held that way, a tick at a time.
        let passedSeconds = Infinity;
        let along = 0;
        for (let tick = 1; tick <= 60; tick++) {
            scene.step(1 / 30);
            const at = readFeet(character);
            along = (at.x - feet.x) * way.x + (at.z - feet.z) * way.z;
            if (passedSeconds === Infinity && along > length)
                passedSeconds = tick / 30;
        }
        holdInput(scene, characters.inputs.move, { x: 0, y: 0 });
        //  Past the line through their axes inside a second, at the
        //  common's half share of her walk, and on out: held, she goes
        //  0.6 m to the touch and no further.
        expect(passedSeconds).toBeLessThan(1);
        expect(along).toBeGreaterThan(3);
    }, 60_000);
});

/** Walks `character` round the Pine at `depth` past the line from
 *  `fromDegrees` to `toDegrees`, at a walk's 5 m a second. */
function walkAround(
    scene: DeepNightScene,
    character: Entity,
    {
        depth,
        fromDegrees,
        toDegrees,
    }: { depth: number; fromDegrees: number; toDegrees: number },
) {
    const steps = Math.ceil(Math.abs(toDegrees - fromDegrees) * 2);
    for (let index = 0; index <= steps; index++) {
        const at = pastLine(
            walkDegrees +
                fromDegrees +
                ((toDegrees - fromDegrees) * index) / steps,
            depth,
        );
        scene.moveTo(character, at.x, at.z);
        scene.step(0.5);
    }
}

describe("the Deep's ceilings", () => {
    it("holds the game's ceilings per band, over the most camps the forest edge held at 100 players and band 4's 30, with the faster refill off and no taken wait", () => {
        //  37, 52 and 47 camps standing and emptied, the hundred bench's
        //  most.
        expect(deepBudget).toEqual({
            ceilings: {
                [Band.First]: 40,
                [Band.Second]: 55,
                [Band.Third]: 50,
                [Band.Fourth]: 30,
            },
            fasterRefill: false,
            takenWaitSeconds: 0,
            walkerSpacing: 60,
        });
    });

    it("stands no more of a band's camps than its ceiling, every one of them round the players who woke them", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: ceilingOf(Band.First, 2),
        });
        const at = pastLine(walkDegrees, bandOneDepth);
        const { character } = scene.join("ada", at.x, at.z);
        scene.step(2);
        expect(readCellsInReach(at, Band.First).size).toBeGreaterThan(2);
        expect(readDeepCensus(scene.world).camps[0]).toBe(2);
        //  Still two after a while, every one of them within her 60 m.
        scene.step(5);
        expect(readDeepCensus(scene.world).camps[0]).toBe(2);
        const feet = readFeet(character);
        for (const cell of readStandingCells(scene, Band.First)) {
            const centre = readCellCentre(cell);
            expect(
                measureLength(centre.x - feet.x, centre.z - feet.z),
            ).toBeLessThanOrEqual(wakeReach);
        }
    }, 120_000);

    it("stands every cell a player wakes with a ceiling of none, today's rule", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: { ceilings: null, fasterRefill: false },
        });
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, { depth: bandOneDepth });
        scene.step(2);
        expectCellsFull(scene, character, false, deepCellSize);
        //  Past the two a ceiling of two would stand.
        expect(readDeepCensus(scene.world).camps[0]).toBeGreaterThan(2);
    }, 120_000);

    it("evicts a camp no player is within 60 m of, out of sight, to stand the camp a travelling player wakes", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: ceilingOf(Band.First, 2),
        });
        const at = pastLine(walkDegrees, bandOneDepth);
        const { character } = scene.join("ada", at.x, at.z);
        scene.step(2);
        const before = readStandingCells(scene, Band.First);
        expect(before).toHaveLength(2);
        walkAround(scene, character, {
            depth: bandOneDepth,
            fromDegrees: 0,
            toDegrees: degreesFor(120, bandOneDepth),
        });
        scene.step(2);
        const after = readStandingCells(scene, Band.First);
        expect(after).toHaveLength(2);
        //  Both stand round her now, and neither is one she left.
        const feet = readFeet(character);
        for (const cell of after) {
            const centre = readCellCentre(cell);
            expect(
                measureLength(centre.x - feet.x, centre.z - feet.z),
            ).toBeLessThanOrEqual(wakeReach);
            expect(before).not.toContain(cell);
        }
    }, 120_000);

    for (const [protection, protect] of [
        [
            "chases a player",
            (scene: DeepNightScene, shade: Entity, character: Entity) => {
                const authority = requireAuthority(scene.world);
                const record = shade.get(DeepShadeTrait);
                const chase = shade.get(ChaseTrait);
                if (!record || !chase) throw new Error("No Deep shade.");
                addOrSetTrait(authority, shade, DeepShadeTrait, {
                    ...record,
                    state: DeepShadeState.Chasing,
                });
                addOrSetTrait(authority, shade, ChaseTrait, {
                    ...chase,
                    target: character,
                });
            },
        ],
        [
            "stands in a player's sight",
            (scene: DeepNightScene, shade: Entity, character: Entity) => {
                const feet = readFeet(character);
                //  30 m off her, past the 8 m it notices her at.
                teleport(requireAuthority(scene.world), shade, {
                    position: { x: feet.x + 30, y: 0.5, z: feet.z },
                    keepVelocity: false,
                });
            },
        ],
    ] as const)
        it(`never evicts a camp whose shade ${protection}, and refuses the wake instead`, async () => {
            const scene = await openDeepNight({
                second: daySecond,
                map: "forest-edge",
                budget: ceilingOf(Band.First, 1),
            });
            const start = pastLine(walkDegrees, bandOneDepth);
            const { character } = scene.join("ada", start.x, start.z);
            scene.step(2);
            const [held] = readStandingCells(scene, Band.First);
            const [shade] = readShadesByCell(scene).get(held) ?? [];
            if (held === undefined || !shade)
                throw new Error("No band-1 camp stood.");
            //  75 m from the camp's middle, along the band: past the
            //  60 m an eviction needs, inside the 90 m it sleeps at, and
            //  within 75 m of the shade's den, inside the 77 m a shade's
            //  chase gives up past, its 60 m leash and 17 m gunshot notice.
            const centre = readCellCentre(held);
            const den = shade.get(DeepShadeTrait)?.den;
            if (!den) throw new Error("The shade holds no den.");
            const denAt = readFeet(den);
            const there = Array.from({ length: 721 }, (_, index) =>
                pastLine(walkDegrees - 90 + index / 4, bandOneDepth),
            ).find((point) => {
                const away = measureLength(
                    centre.x - point.x,
                    centre.z - point.z,
                );
                const reach = readCellsInReach(point, Band.First);
                return (
                    away >= 70 &&
                    away <= 80 &&
                    measureLength(denAt.x - point.x, denAt.z - point.z) <= 75 &&
                    reach.size > 0 &&
                    !reach.has(held)
                );
            });
            if (!there) throw new Error("No point 75 m along band 1.");
            scene.moveTo(character, there.x, there.z);
            expect(
                measureLength(centre.x - there.x, centre.z - there.z),
            ).toBeGreaterThan(wakeReach);
            protect(scene, shade, character);
            scene.step(1);
            expect(shade.isAlive()).toBe(true);
            expect(readStandingCells(scene, Band.First)).toEqual([held]);
        }, 120_000);

    it("keeps no camp's eviction past its pass, so a world after a capped one loses none of its shades", async () => {
        const capped = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: ceilingOf(Band.First, 1),
        });
        const at = pastLine(walkDegrees, bandOneDepth);
        const { character } = capped.join("ada", at.x, at.z);
        capped.step(2);
        const [cell] = readStandingCells(capped, Band.First);
        const [shade] = readShadesByCell(capped).get(cell) ?? [];
        if (cell === undefined || !shade)
            throw new Error("No band-1 camp stood.");
        //  She walks off along the band until the pass that takes the
        //  camp away to stand one round her, and the capped world
        //  steps no further.
        const away = degreesFor(120, bandOneDepth);
        for (let index = 1; index <= 48 && shade.isAlive(); index++) {
            const there = pastLine(
                walkDegrees + (away * index) / 48,
                bandOneDepth,
            );
            capped.moveTo(character, there.x, there.z);
        }
        expect(shade.isAlive()).toBe(false);
        //  A world with no ceiling, its shade in the same cell.
        const open = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: { ceilings: null, fasterRefill: false },
        });
        const centre = readCellCentre(cell);
        open.join("bo", centre.x + 45, centre.z);
        const stood = spawnDeepShade(requireAuthority(open.world), {
            kind: ShadeKind.Shade,
            band: Band.First,
            cell,
            at: { x: centre.x, y: 0, z: centre.z },
        });
        open.step(1);
        expect(stood.isAlive()).toBe(true);
    }, 120_000);

    it("holds a camp whose shade died this step, before its death is counted, so the kill and the wake never stand two camps in one place", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: ceilingOf(Band.First, 1),
        });
        const start = pastLine(walkDegrees, bandOneDepth);
        const { character } = scene.join("ada", start.x, start.z);
        scene.step(2);
        const [held] = readStandingCells(scene, Band.First);
        const [shade] = readShadesByCell(scene).get(held) ?? [];
        if (held === undefined || !shade)
            throw new Error("No band-1 camp stood.");
        //  She walks 75 m off, where the camp may go to make room for
        //  one round her, and kills its shade just before that pass,
        //  as a shot between steps does.
        const centre = readCellCentre(held);
        const there = Array.from({ length: 721 }, (_, index) =>
            pastLine(walkDegrees - 90 + index / 4, bandOneDepth),
        ).find((point) => {
            const away = measureLength(centre.x - point.x, centre.z - point.z);
            const reach = readCellsInReach(point, Band.First);
            return (
                away >= 70 && away <= 80 && reach.size > 0 && !reach.has(held)
            );
        });
        if (!there) throw new Error("No point 75 m along band 1.");
        //  A step of the world's own, so every step of a pass is met.
        const tick = 1 / readTickRate(scene.world);
        while (readPassStep(scene.world) !== 1) scene.step(tick);
        scene.moveTo(character, there.x, there.z);
        while (readPassStep(scene.world) !== 0) scene.step(tick);
        dealDamage(requireAuthority(scene.world), shade, { amount: 1000 });
        for (let pass = 0; pass < 10; pass++) {
            scene.step(passSeconds);
            const { camps, emptied } = readDeepCensus(scene.world);
            expect(camps[0] + emptied[0]).toBeLessThanOrEqual(1);
        }
        expect(findDeepCellRecord(scene.world, held)?.isEmptied).toBe(true);
    }, 120_000);

    it("takes a woken camp's place only for a wake that ranks above it, so two wakes never swap places back and forth", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: ceilingOf(Band.First, 1),
        });
        const at = pastLine(walkDegrees, bandOneDepth);
        scene.join("ada", at.x, at.z);
        scene.step(2);
        //  Every pass for 10 s, inside one refill cycle: no camp goes
        //  and comes back, so no shade of band 1 is new.
        const bandOneShades = () =>
            scene.world.query(deepShades).filter((shade) => {
                const cell = shade.get(DeepShadeTrait)?.cell ?? -1;
                const centre = readCellCentre(cell);
                return readBand(centre.x, centre.z) === Band.First;
            });
        const settled = new Set(bandOneShades());
        expect(settled.size).toBeGreaterThan(0);
        for (let pass = 0; pass < 20; pass++) {
            scene.step(passSeconds);
            expect(
                bandOneShades().filter((shade) => !settled.has(shade)),
            ).toEqual([]);
        }
    }, 120_000);

    it("keeps the camps of a player with two near, though her cells rank above them, so a covered player takes no woken camp's place", async () => {
        const { scene, at, stood } = await openWithCamps(2);
        //  Ten passes inside one refill cycle: no wake of hers takes them.
        for (let pass = 0; pass < 10; pass++) {
            scene.step(passSeconds);
            expect(new Set(readStandingCells(scene, Band.First))).toEqual(
                new Set(stood),
            );
        }
        expect(readCellsInReach(at, Band.First).size).toBeGreaterThan(2);
    }, 120_000);

    it("takes a woken camp's place for a player with fewer than two camps near, with a cell of hers that ranks above it", async () => {
        const { scene, at, stood } = await openWithCamps(1);
        scene.step(passSeconds);
        const [now] = readStandingCells(scene, Band.First);
        expect(now).not.toBe(stood[0]);
        expect(readCellsInReach(at, Band.First)).toContain(now);
        const seconds = readGameSeconds(scene.world);
        expect(readCampRank(now, seconds)).toBeGreaterThan(
            readCampRank(stood[0], seconds),
        );
    }, 120_000);

    it("leaves a cell a covered player's wake refused to a player after her with no camp near", async () => {
        const { scene, runPass } = await openPassPair(2);
        //  Bea, inside the line, reaches one cell of band 1, which Ada
        //  reaches too.
        const ada = pastLine(194, 10);
        const bea = pastLine(210, -45);
        const [shared, ...others] = readCellsInReach(bea, Band.First);
        expect(others).toHaveLength(0);
        expect(measureFrom(ada, shared)).toBeLessThanOrEqual(wakeReach);
        const seconds = readGameSeconds(scene.world);
        const [lowest, next] = readOwnCells(ada, bea, seconds);
        expect(readCampRank(lowest, seconds)).toBeLessThan(
            readCampRank(shared, seconds),
        );
        //  Ada has two camps near and goes first; Bea has none.
        runPass([lowest, next], ada, bea);
        expect(new Set(readStandingCells(scene, Band.First))).toEqual(
            new Set([shared, next]),
        );
    }, 120_000);

    it("counts no camp her own wake took toward her cover, so she wakes past it", async () => {
        const { scene, runPass } = await openPassPair(2);
        //  Bea, inside the line, reaches one cell of band 1, out of Ada's
        //  reach.
        const ada = pastLine(198, 25);
        const bea = pastLine(183, -40);
        const [beas, ...others] = readCellsInReach(bea, Band.First);
        expect(others).toHaveLength(0);
        expect(measureFrom(ada, beas)).toBeGreaterThan(wakeReach);
        const seconds = readGameSeconds(scene.world);
        const [adas] = readOwnCells(ada, bea, seconds);
        expect(readCampRank(adas, seconds)).toBeLessThan(
            readCampRank(beas, seconds),
        );
        //  Ada's one camp near goes first to make room for a wake of hers,
        //  which leaves her one camp near, so her next takes Bea's.
        runPass([adas, beas], ada, bea);
        const stood = readStandingCells(scene, Band.First);
        expect(stood).toHaveLength(2);
        expect(stood).not.toContain(adas);
        expect(stood).not.toContain(beas);
    }, 120_000);

    it("counts no camp an earlier player's wake took toward a later player's cover", async () => {
        const { scene, runPass } = await openPassPair(2);
        //  Ada, inside the line, reaches one cell of band 1, out of Bea's
        //  reach, and goes first.
        const ada = pastLine(183, -40);
        const bea = pastLine(222, 20);
        const [adas, ...others] = readCellsInReach(ada, Band.First);
        expect(others).toHaveLength(0);
        expect(measureFrom(bea, adas)).toBeGreaterThan(wakeReach);
        const seconds = readGameSeconds(scene.world);
        const [lowest, next] = readOwnCells(bea, ada, seconds);
        expect(readCampRank(lowest, seconds)).toBeLessThan(
            readCampRank(adas, seconds),
        );
        //  Ada's wake takes Bea's lowest camp, which leaves Bea one camp
        //  near, so a wake of hers takes the other.
        runPass([lowest, next], ada, bea);
        const stood = readStandingCells(scene, Band.First);
        expect(stood).toContain(adas);
        expect(stood).toHaveLength(2);
        expect(stood).not.toContain(lowest);
        expect(stood).not.toContain(next);
    }, 120_000);

    it("trades places at the game's default, no taken wait, and writes no taken map", async () => {
        expect(takenWaitSeconds).toBe(0);
        const walk = await openTwoWalkers({
            ...ceilingOf(Band.First, 1),
            takenWaitSeconds: deepBudget.takenWaitSeconds,
        });
        const stood = [walk.standing];
        for (let pass = 0; pass < 24; pass++) {
            walk.place(pass % 2 ? 52 : 68, pass % 2 ? 68 : 52);
            walk.scene.step(passSeconds);
            const [now] = readStandingCells(walk.scene, Band.First);
            if (now !== undefined && now !== stood.at(-1)) stood.push(now);
        }
        //  A wake takes a camp's place as a walker steps past 60 m of
        //  it, and the room keeps no wait for any cell.
        expect(stood.length).toBeGreaterThan(1);
        expect(walk.scene.world.get(DeepTakenTrait)).toBeUndefined();
    }, 120_000);

    it("trades no camps back and forth at a ceiling while two walkers wander across the wake's line", async () => {
        const walk = await openTwoWalkers(withWait(1));
        const stood = [walk.standing];
        for (let pass = 0; pass < 24; pass++) {
            //  Out of phase: as one steps past the wake's 60 m from
            //  its camp, the other steps inside it.
            walk.place(pass % 2 ? 52 : 68, pass % 2 ? 68 : 52);
            walk.scene.step(passSeconds);
            //  The ceiling holds one camp on every pass.
            const standingNow = readStandingCells(walk.scene, Band.First);
            expect(standingNow).toHaveLength(1);
            if (standingNow[0] !== stood.at(-1)) stood.push(standingNow[0]);
        }
        //  A fresh cell of the waker's may take the camp's place, but
        //  no cell whose camp was taken comes back within its wait.
        //  Without the wait, the two camps traded on every pass. How
        //  many fresh cells take it follows the order each cycle draws.
        expect(new Set(stood).size).toBe(stood.length);
    }, 120_000);

    for (const tickRate of [30, 60] as const)
        it(`holds a taken camp's wait for its seconds of play at ${tickRate} ticks a second`, async () => {
            const walk = await openTwoWalkers(withWait(1), tickRate);
            const taken = () =>
                walk.scene.world
                    .get(DeepTakenTrait)
                    ?.waitEndsAtSeconds.get(walk.standing);
            //  The keeper steps past 60 m, so a wake of the waker's
            //  takes the camp's place.
            walk.place(68, 52);
            walk.scene.step(1);
            const until = taken();
            if (until === undefined)
                throw new Error("No wake took the camp's place.");
            const left = readSecondsUntil(walk.scene.world, until);
            expect(left).toBeGreaterThan(testWaitSeconds - 1.5);
            expect(left).toBeLessThanOrEqual(testWaitSeconds);
            //  A minute of the wall's clock is no play: as a room that
            //  runs behind, the wait holds.
            setUnixSeconds(
                readWritableWorld(walk.scene.world),
                readUnixSeconds(walk.scene.world) + 60,
            );
            walk.scene.step(1);
            expect(taken()).toBe(until);
            walk.scene.step(left - 2);
            expect(taken()).toBe(until);
            walk.scene.step(2);
            expect(taken()).toBeUndefined();
        }, 120_000);

    it("keeps a taken camp's wait through a checkpoint and its restore, refusing the cell's take until its seconds of play end", async () => {
        const walk = await openTwoWalkers(withWait(1));
        const taken = () =>
            walk.scene.world
                .get(DeepTakenTrait)
                ?.waitEndsAtSeconds.get(walk.standing);
        walk.place(68, 52);
        walk.scene.step(1);
        const until = taken();
        if (until === undefined)
            throw new Error("No wake took the camp's place.");
        const left = readSecondsUntil(walk.scene.world, until);
        //  The checkpoint, as a room takes it, through its JSON.
        const checkpoint = captureWorldForTest(walk.scene.world);
        expect(checkpoint.skipped.map(({ trait }) => trait)).not.toContain(
            "deepTaken",
        );
        //  Past the wait, the world forgets it.
        walk.scene.step(left + 1);
        expect(taken()).toBeUndefined();
        //  Restored to the checkpoint, the wait is back with the
        //  seconds it had left, and its cell's take is refused.
        expect(
            restoreWorldForTest(walk.scene.world, checkpoint).problems,
        ).toEqual([]);
        expect(taken()).toBe(until);
        expect(readSecondsUntil(walk.scene.world, until)).toBe(left);
        walk.place(52, 68);
        walk.scene.step(1);
        expect(readStandingCells(walk.scene, Band.First)).not.toContain(
            walk.standing,
        );
        walk.scene.step(left + 1);
        expect(taken()).toBeUndefined();
    }, 120_000);

    it("turns no camp over on the wall clock alone, through eight of its 90 s cycles with no play between them", async () => {
        const walk = await openTwoWalkers(bandOneOnly(1));
        const writable = readWritableWorld(walk.scene.world);
        //  Both stand still, so the one camp changes only as the rank
        //  turns over and gives whoever has no camp a cell above it, and
        //  less than one cycle of play passes.
        const { camp } = settle(walk);
        const start = readUnixSeconds(walk.scene.world);
        for (let cycle = 1; cycle <= 8; cycle++) {
            setUnixSeconds(writable, start + cycle * refillSeconds);
            walk.scene.step(passSeconds);
            expect(readStandingCells(walk.scene, Band.First)).toEqual([camp]);
        }
    }, 120_000);

    it("turns the camps' rank over every 90 s of the room's play", () => {
        const cells = [
            readDeepCell(0, 0),
            readDeepCell(30, 0),
            readDeepCell(0, 30),
        ];
        for (const cell of cells) {
            const rank = readCampRank(cell, refillSeconds);
            expect(readCampRank(cell, 2 * refillSeconds - 0.01)).toBe(rank);
            expect(readCampRank(cell, refillSeconds - 0.01)).not.toBe(rank);
            expect(rank).toBe(rankCamp(cell, 1));
        }
    });

    it("ranks the camps an eviction picks from in an order that changes each refill cycle", () => {
        const cells = [
            readDeepCell(0, 0),
            readDeepCell(30, 0),
            readDeepCell(0, 30),
        ];
        const first = (cycle: number) =>
            [...cells].sort(
                (a, b) => rankCamp(b, cycle) - rankCamp(a, cycle),
            )[0];
        const picked = new Set(
            Array.from({ length: 30 }, (_, cycle) => first(cycle)),
        );
        //  Every cell goes first in some cycle, so none always goes.
        expect(picked).toEqual(new Set(cells));
        expect(rankCamp(cells[0], 4)).toBe(rankCamp(cells[0], 4));
    });

    it("holds an emptied camp's place until it refills, so a kill stands no camp beside the killer", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: ceilingOf(Band.First, 1),
        });
        const at = pastLine(walkDegrees, bandOneDepth);
        scene.join("ada", at.x, at.z);
        scene.step(2);
        const [held] = readStandingCells(scene, Band.First);
        for (const shade of readShadesByCell(scene).get(held) ?? [])
            dealDamage(requireAuthority(scene.world), shade, {
                amount: 1000,
            });
        scene.step(5);
        expect(findDeepCellRecord(scene.world, held)?.isEmptied).toBe(true);
        expect(readCellsInReach(at, Band.First).size).toBeGreaterThan(1);
        expect(readStandingCells(scene, Band.First)).toEqual([]);
    }, 120_000);

    for (const [setting, fasterRefill, isRefilled] of [
        ["on", true, true],
        ["off", false, false],
    ] as const)
        it(`refills a camp four players emptied in 45 s with the faster refill ${setting}, and in 90 s without`, async () => {
            const scene = await openDeepNight({
                second: daySecond,
                map: "forest-edge",
                budget: { ceilings: deepBudget.ceilings, fasterRefill },
            });
            const writable = readWritableWorld(scene.world);
            const at = pastLine(walkDegrees, bandOneDepth);
            const party = ["ada", "bo", "cy", "di"].map(
                (name, index) => scene.join(name, at.x + index, at.z).character,
            );
            scene.step(2);
            const [cell] = readStandingCells(scene, Band.First);
            for (const shade of readShadesByCell(scene).get(cell) ?? [])
                dealDamage(requireAuthority(scene.world), shade, {
                    amount: 1000,
                });
            scene.step(0.5);
            const lostAt = findDeepCellRecord(scene.world, cell)?.lostAtSeconds;
            if (lostAt === undefined) throw new Error("No kill counted.");
            const far = pastLine(walkDegrees, -150);
            for (const character of party)
                scene.moveTo(character, far.x, far.z);
            //  90 s over the square root of four.
            setUnixSeconds(writable, lostAt + 50);
            scene.step(1);
            expect(findDeepCellRecord(scene.world, cell) === undefined).toBe(
                isRefilled,
            );
        }, 120_000);

    it("lets a crowded band, two separated parties and a travelling solo each meet camps over a window", async () => {
        await expectCampCoverage(12);
    }, 600_000);
});

describe("a site under its band's ceiling", () => {
    /** The first burnt camp, moved 75 m past the forest edge's line on the
     *  walks' bearing. */
    const siteCamp: BurntCampSite = {
        ...burntCamps[0],
        middle: pastLine(walkDegrees, 75),
        gateBearing: 0,
    };

    /** The band-1 cells a wild shade stands in, a site's guards left out. */
    const readWildCells = (scene: DeepNightScene) =>
        readStandingCells(scene, Band.First).filter(
            (cell) => cell !== guardCell,
        );

    /** A player 40 m off the camp at a band-1 ceiling of one camp, with the
     *  camp in the world or none: the wild camps stood after `seconds`. */
    async function standBeside(sites: readonly BurntCampSite[]) {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: bandOneOnly(1),
            sites,
        });
        scene.join("ada", siteCamp.middle.x + 40, siteCamp.middle.z);
        scene.step(3);
        return scene;
    }

    it("counts a site a player wakes as one camp, so no wild camp stands past the ceiling beside it", async () => {
        const without = await standBeside([]);
        expect(readWildCells(without)).toHaveLength(1);
        const beside = await standBeside([siteCamp]);
        expect(readWildCells(beside)).toHaveLength(0);
    }, 60_000);
});

describe("a site woken in a full band", () => {
    /** A camp 20 m past the line, a bearing away from the walker's. */
    const farCamp: BurntCampSite = {
        ...burntCamps[0],
        middle: pastLine(walkDegrees + 40, bandOneDepth),
        gateBearing: 0,
    };

    /** The band's one walker camp stood by Ada, who stays with it or
     *  steps back past its wake, inside its sleep, with Bea at the site. */
    async function wakeSite(isCampIdle: boolean) {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: bandOneOnly(1),
            sites: [farCamp],
        });
        const start = pastLine(walkDegrees, bandOneDepth);
        const ada = scene.join("ada", start.x, start.z);
        scene.step(3);
        const before = readStandingCells(scene, Band.First).filter(
            (cell) => cell !== guardCell,
        );
        expect(before).toHaveLength(1);
        if (isCampIdle) {
            //  Toward the line, past the camp's wake and inside its sleep,
            //  with no other cell of the band to wake.
            const centre = readCellCentre(before[0]);
            const inner = pastLine(walkDegrees, -62);
            const length = measureLength(inner.x - start.x, inner.z - start.z);
            const inward = {
                x: (inner.x - start.x) / length,
                z: (inner.z - start.z) / length,
            };
            const back = Array.from({ length: 27 }, (_, index) => ({
                x: centre.x + inward.x * (62 + index),
                z: centre.z + inward.z * (62 + index),
            })).find((at) => readCellsInReach(at, Band.First).size === 0);
            if (!back) throw new Error("no spot past the camp's wake");
            scene.moveTo(ada.character, back.x, back.z);
        }
        scene.join("bea", farCamp.middle.x + 40, farCamp.middle.z);
        scene.step(2);
        const guards = createQuery(LandmarkGuardTrait);
        return {
            guards: [...scene.world.query(guards)].length,
            walkers: readStandingCells(scene, Band.First).filter(
                (cell) => cell !== guardCell,
            ).length,
        };
    }

    it("takes an idle walker camp's place, so the band ends at its ceiling", async () => {
        expect(await wakeSite(true)).toEqual({
            guards: farCamp.patrol.shades + 1,
            walkers: 0,
        });
    }, 60_000);

    it("stands at once with a player at every walker camp, one camp over", async () => {
        expect(await wakeSite(false)).toEqual({
            guards: farCamp.patrol.shades + 1,
            walkers: 1,
        });
    }, 60_000);
});

describe("the room's bound on the Deep's bodies", () => {
    it("holds a woken site's room for its patrol ahead of a new wild shade", async () => {
        const siteCamp: BurntCampSite = {
            ...burntCamps[0],
            middle: pastLine(walkDegrees, 75),
            gateBearing: 0,
        };
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            sites: [siteCamp],
        });
        const writer = requireAuthority(scene.world);
        const fillers = Array.from({ length: deepBodyBound }, () =>
            spawn(writer, {
                traits: [
                    DeepShadeTrait({ cell: guardCell }),
                    HealthTrait({ current: 1, maximum: 1 }),
                ],
            }),
        );
        scene.join("ada", siteCamp.middle.x + 40, siteCamp.middle.z);
        scene.step(2);
        const guards = createQuery(LandmarkGuardTrait);
        const readGuards = () => [...scene.world.query(guards)].length;
        const freeOne = () => {
            const filler = fillers.pop();
            if (filler) destroy(writer, filler);
        };
        const readWild = () =>
            countDeepBodies(scene.world) - fillers.length - readGuards();
        expect([readGuards(), readWild()]).toEqual([0, 0]);
        //  One body falls: too few for the camp's patrol, and held for it.
        freeOne();
        scene.step(2);
        expect([readGuards(), readWild()]).toEqual([0, 0]);
        //  A second: the patrol stands whole, its loop and its outer post.
        freeOne();
        scene.step(2);
        expect(readGuards()).toBe(siteCamp.patrol.shades + 1);
        expect(readWild()).toBe(0);
    }, 60_000);

    for (const isReturn of [false, true])
        it(`holds a fort's room for its guardian ahead of a new wild shade, with one body freed ${isReturn ? "at its return" : "as a player wakes it"}`, async () => {
            const fort: WatchFortSite = {
                ...watchpost,
                id: "test-fort",
                middle: pastLine(walkDegrees, 75),
                gateBearing: 0,
                band: Band.First,
                caster: null,
                guardian: { right: 0, ahead: 0 },
            };
            const scene = await openDeepNight({
                second: daySecond,
                map: "forest-edge",
                sites: [fort],
            });
            const writer = requireAuthority(scene.world);
            const writable = readWritableWorld(scene.world);
            const fill = () =>
                Array.from(
                    {
                        length: deepBodyBound - countDeepBodies(scene.world),
                    },
                    () =>
                        spawn(writer, {
                            traits: [
                                DeepShadeTrait({ cell: guardCell }),
                                HealthTrait({ current: 1, maximum: 1 }),
                            ],
                        }),
                );
            //  On a first wake the room is full until she wakes it, then
            //  has room for its watch alone.
            const fillers = isReturn ? [] : fill();
            scene.join("ada", fort.middle.x + 40, fort.middle.z);
            scene.step(2);
            if (!isReturn) {
                const patrol = listGuardSlots(fort).length;
                for (const filler of fillers.splice(0, patrol))
                    destroy(writer, filler);
                scene.step(2);
                const guards = createQuery(LandmarkGuardTrait);
                expect([...scene.world.query(guards)]).toHaveLength(patrol);
            }
            if (isReturn) {
                const guardian = findGuardian(scene.world, fort.id);
                expect(guardian).not.toBeNull();
                if (guardian)
                    dealDamage(writer, guardian, { amount: 1_000_000 });
                scene.step(1);
                const fell =
                    findGuardianRecord(scene.world, fort.id)?.get(
                        GuardianRecordTrait,
                    )?.fellAtSeconds ?? 0;
                //  Her walkers gone, so her cells want the room it frees.
                for (const shade of scene.world.query(deepShades))
                    if (shade.get(DeepShadeTrait)?.cell !== guardCell)
                        destroy(writer, shade);
                fillers.push(...fill());
                setUnixSeconds(
                    writable,
                    fell + readGuardianReturnSeconds(Band.First),
                );
                scene.step(2);
            }
            expect(findGuardian(scene.world, fort.id)).toBeNull();
            //  A walker no player nears takes a body's place and goes
            //  inside the walkers' own pass, ahead of the guardians' next:
            //  the one body it frees is the guardian's.
            const freed = fillers.pop();
            if (freed) destroy(writer, freed);
            const away = pastLine(walkDegrees + 120, bandOneDepth);
            spawnDeepShade(writer, {
                kind: ShadeKind.Shade,
                band: Band.First,
                cell: readDeepCell(away.x, away.z),
                at: { x: away.x, y: 0, z: away.z },
            });
            scene.step(2);
            expect(findGuardian(scene.world, fort.id)).not.toBeNull();
        }, 60_000);

    it("takes an idle walker camp away for a site that waits on a full room, so the site stands once one body short", async () => {
        //  A depth-2 camp, so the site-over-ceiling rule, which takes only
        //  its own depth's camps, leaves the depth-1 walker camp alone.
        const depth = Array.from(
            { length: 60 },
            (_, index) => 60 + index * 5,
        ).find((each) => {
            const at = pastLine(walkDegrees + 40, each);
            return readBand(at.x, at.z) === Band.Second;
        });
        if (depth === undefined) throw new Error("no depth 2 on the map");
        const siteCamp: BurntCampSite = {
            ...burntCamps[0],
            band: Band.Second,
            middle: pastLine(walkDegrees + 40, depth + 20),
            gateBearing: 0,
        };
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: bandOneOnly(1),
            sites: [siteCamp],
        });
        const writer = requireAuthority(scene.world);
        //  Ada wakes depth 1's one walker camp, then steps back past its
        //  wake and inside its sleep, so it stands idle.
        const start = pastLine(walkDegrees, bandOneDepth);
        const ada = scene.join("ada", start.x, start.z);
        scene.step(3);
        const walkerCells = () =>
            readStandingCells(scene, Band.First).filter(
                (cell) => cell !== guardCell,
            );
        expect(walkerCells()).toHaveLength(1);
        const centre = readCellCentre(walkerCells()[0]);
        const inner = pastLine(walkDegrees, -62);
        const length = measureLength(inner.x - start.x, inner.z - start.z);
        const back = Array.from({ length: 27 }, (_, index) => ({
            x: centre.x + ((inner.x - start.x) / length) * (62 + index),
            z: centre.z + ((inner.z - start.z) / length) * (62 + index),
        })).find((at) => readCellsInReach(at, Band.First).size === 0);
        if (!back) throw new Error("no spot past the camp's wake");
        scene.moveTo(ada.character, back.x, back.z);
        scene.step(1);
        expect(walkerCells()).toHaveLength(1);
        //  The room fills, and Bea wakes the site, which waits.
        const fillers = Array.from(
            { length: deepBodyBound - countDeepBodies(scene.world) },
            () =>
                spawn(writer, {
                    traits: [
                        DeepShadeTrait({ cell: guardCell }),
                        HealthTrait({ current: 1, maximum: 1 }),
                    ],
                }),
        );
        scene.join("bea", siteCamp.middle.x + 40, siteCamp.middle.z);
        scene.step(2);
        const guards = createQuery(LandmarkGuardTrait);
        expect([...scene.world.query(guards)]).toHaveLength(0);
        //  Bodies fall until one short of its patrol: the idle walker camp
        //  gives its body up, and the patrol stands whole.
        const patrol = siteCamp.patrol.shades + 1;
        for (const filler of fillers.splice(0, patrol - 1))
            destroy(writer, filler);
        scene.step(2);
        expect([...scene.world.query(guards)]).toHaveLength(patrol);
        expect(walkerCells()).toHaveLength(0);
    }, 60_000);

    it.each([260, 170])(
        "waits for room under a Deep body bound of %i",
        async (bound) => {
            expect(deepBodyBound).toBe(260);
            const scene = await openDeepNight({
                second: daySecond,
                map: "forest-edge",
            });
            if (bound !== 260)
                runAuthoritativeSystemForTest(
                    { world: scene.world, step: () => scene.step(1 / 60) },
                    (step) => setNightKnobs(step, { deepBodyBound: bound }),
                );
            const writer = requireAuthority(scene.world);
            //  Other players' camps and guards, owing no cell and fielding no
            //  hunt.
            const fillers = Array.from({ length: bound }, () =>
                spawn(writer, {
                    traits: [
                        DeepShadeTrait({ cell: guardCell }),
                        HealthTrait({ current: 1, maximum: 1 }),
                    ],
                }),
            );
            const at = pastLine(walkDegrees, bandOneDepth);
            scene.join("ada", at.x, at.z);
            scene.step(3);
            expect(countDeepBodies(scene.world)).toBe(bound);
            for (const filler of fillers.slice(0, 5)) destroy(writer, filler);
            scene.step(3);
            expect(countDeepBodies(scene.world)).toBeGreaterThan(bound - 5);
            expect(countDeepBodies(scene.world)).toBeLessThanOrEqual(bound);
        },
        60_000,
    );

    it("uses the configured reach to keep a camp that already woke", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
            budget: bandOneOnly(1),
            sites: [],
        });
        const start = pastLine(walkDegrees, bandOneDepth);
        const ada = scene.join("ada", start.x, start.z);
        scene.step(3);
        const walkers = () =>
            readStandingCells(scene, Band.First).filter(
                (cell) => cell !== guardCell,
            );
        const [cell] = walkers();
        if (cell === undefined) throw new Error("No walker camp woke.");
        const centre = readCellCentre(cell);
        const inward = pastLine(walkDegrees, -62);
        const length = measureLength(inward.x - start.x, inward.z - start.z);
        scene.moveTo(
            ada.character,
            centre.x + ((inward.x - start.x) / length) * 85,
            centre.z + ((inward.z - start.z) / length) * 85,
        );
        scene.step(1);
        expect(walkers()).toContain(cell);
        runAuthoritativeSystemForTest(
            { world: scene.world, step: () => scene.step(1 / 60) },
            (step) => setNightKnobs(step, { deepSleepReach: 80 }),
        );
        scene.step(1);
        expect(walkers()).not.toContain(cell);
    }, 60_000);
});
