// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    box,
    addOrSetTrait,
    ChaseTrait,
    CommandStatus,
    createQuery,
    dealDamage,
    DownedTrait,
    findCharacter,
    HealthTrait,
    measureLength,
    ModelTrait,
    readEvents,
    readField,
    readGameSeconds,
    readTickRate,
    readPlayerId,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    type Entity,
    type PlayerEntity,
    stepUntil,
} from "@spawnite/engine/core";
import {
    captureWorldForTest,
    removePlayer,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    WorldRole,
} from "@spawnite/engine/testing";
import {
    building,
    placePiece as placeHomePiece,
} from "@spawnite/engine/building";
import { getUpSeconds } from "../../src/deep/knockout";
import { BoostStep, readBoostScale } from "../../src/night/boost";
import { homePieces } from "../../src/home/kit";
import { linkPieceLantern } from "../../src/home/settle";
import { levelMetres, storeyLevels } from "../../src/home/layout";
import { giveMaterials } from "../../src/home/materials";
import { HomePiece, Material } from "../../src/home/pieces";
import { HomeGoneTrait } from "../../src/home/traits";
import { LanternTrait } from "../../src/lantern/lantern";
import * as ground from "../../src/night/ground";
import { readGroundHeight } from "../../src/night/ground";
import { setTestGroup } from "../group/fixtures";
import { CastingTrait } from "@spawnite/engine/abilities";
import { CommonHuntTrait, readPlaceGap } from "../../src/night/beat";
import { EmberCarryTrait, EmberDropTrait } from "../../src/night/embers";
import { setNightKnobs } from "../../src/night/knobs";
import { readLanternLights } from "../../src/night/lanterns";
import {
    holdsTurn,
    measureStandOff,
    ShadeKind,
    ShadeTrait,
    TellClockTrait,
} from "../../src/night/shades";
import { ashenModelName, runnerModelName } from "../../src/weapons/ashenNames";
import {
    BiteKind,
    isHeldByNight,
    putOutFlame,
    readSiegeSpeed,
    RunnerBurstEvent,
    SiegeLoss,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import {
    arenaPastRim,
    commonPlaces,
    homeGapSeconds,
    flameBiter,
    NightLightHeal,
    nightCommonSpeed,
    readNightRow,
    runner,
    soloGetUp,
    startingKnobs,
} from "../../src/night/table";
import { openNextWave } from "../../src/devtools/night";
import { BoardTallyTrait } from "../../src/board/tally";
import { NightResultTrait } from "../../src/night/result";
import { endWait, type NightScene } from "./scene";
import {
    joinPlayer,
    openWardNight,
    playToFirstWave,
    stepToFirstWave,
    tick,
} from "./wardNight";

//  The cases stand homes and neighbours on the 100 m meadow, placed for a
//  level-1 light of 12 m, so it stays 12 m here. The light's size has its
//  own cases in test/home/firstHomeRoom.test.ts and test/lantern/.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  The home night: the bell invites the Deep into the home's column, the
//  hunters come for the players wherever they stand, the runner goes for
//  the lantern and bursts there, the embers heal the flame, and the night
//  is lost when the flame goes out or every defender is down at once.

vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const sieges = createQuery(SiegeTrait);
const creatures = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);
const drops = createQuery(EmberDropTrait, TransformTrait);

const readSiegeEntity = (night: NightScene) => {
    const siege = night.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    return siege;
};
const readSiege = (night: NightScene) => {
    const record = readSiegeEntity(night).get(SiegeTrait);
    if (!record) throw new Error("No siege.");
    return record;
};
const radius = (night: NightScene) => readLanternLights(night.world)[0].radius;
const living = (night: NightScene) =>
    night.world
        .query(creatures)
        .filter(
            (each) =>
                each.isAlive() && (each.get(HealthTrait)?.current ?? 0) > 0,
        );

/** The player `hunter` hunts on the beat, or null. */
const huntOf = (hunter: Entity) => hunter.get(CommonHuntTrait)?.quarry ?? null;

/** The living creatures of the night that hunt its players. */
const hunters = (night: NightScene) =>
    living(night).filter(
        (each) =>
            !each.get(SiegeShadeTrait)?.isRunner &&
            !each.get(SiegeShadeTrait)?.isFlameBiter &&
            each.get(ShadeTrait)?.kind === ShadeKind.Shade,
    );

/** Stands `entity` at `x`, `z` and steps a tick. */
function place(night: NightScene, entity: Entity, x: number, z: number) {
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => teleport(step, entity, { position: { x, y: 0, z } }),
    );
}

/** An 8 m pen of eight low walls round the post, x and z -4 to 4 m,
 *  `player`'s, stood as the room stands a saved one: a player no longer
 *  builds the low wall. */
async function buildPen(night: NightScene, player: PlayerEntity) {
    for (const along of [-2, 0])
        for (const [x, z, quarterTurns] of [
            [-2, along, 0],
            [2, along, 0],
            [along, -3, 1],
            [along, 1, 1],
        ] as const)
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => tick(night) },
                (step) => {
                    const result = placeHomePiece(
                        step,
                        homePieces[HomePiece.LowWall],
                        {
                            cell: [
                                x,
                                Math.round(
                                    readGroundHeight(
                                        night.world,
                                        x * 2,
                                        z * 2,
                                    ) / levelMetres,
                                ),
                                z,
                            ],
                            quarterTurns,
                            placedBy: readPlayerId(player),
                        },
                    );
                    if (!result.entity)
                        throw new Error(`The pen's wall: ${result.refusal}`);
                    linkPieceLantern(step, result.entity);
                },
            );
}

/** Places `piece` at cell `x`, `y`, `z`, `character` on the ground 2.5 m
 *  on the post's side of it, as the player builds it. */
async function placePiece(
    night: NightScene,
    character: Entity,
    piece: HomePiece,
    {
        x,
        y,
        z,
        quarterTurns,
    }: { x: number; y: number; z: number; quarterTurns: number },
) {
    place(
        night,
        character,
        x * 2 - Math.sign(x * 2) * 2.5,
        z * 2 - Math.sign(z * 2) * 2.5,
    );
    night.step(0.5);
    const sent = sendCommand(night.world, building.commands.place, {
        piece: homePieces[piece].name,
        x,
        y,
        z,
        quarterTurns,
        variant: "",
    });
    night.step(1 / 60);
    expect((await sent).status).toBe(CommandStatus.Accepted);
}

/** The post at the origin, whose night is rung, and a neighbour's lantern
 *  at `x`, `z`, whose light covers the pieces a case builds there. A night
 *  takes only its own home's pieces, so the neighbour's stand. */
const besideNeighbour = (
    x: number,
    z: number,
): readonly (readonly [number, number])[] => [
    [0, 0],
    [x, z],
];

/** Makes `player` the neighbour's lantern's planter and its group's one
 *  member, so each piece the player builds is the neighbour's home's. */
function standNeighbour(night: NightScene, player: PlayerEntity) {
    const lantern = night.world
        .query(LanternTrait, TransformTrait)
        .find((each) => {
            const at = each.get(TransformTrait)?.position;
            return at !== undefined && Math.hypot(at.x, at.z) > 1;
        });
    if (!lantern) throw new Error("No neighbour's lantern.");
    setTrait(requireAuthority(night.world), lantern, LanternTrait, {
        planter: readPlayerId(player),
    });
    setTestGroup(night.world, lantern, {
        leader: readPlayerId(player),
        members: [readPlayerId(player)],
    });
}

const characterOf = (night: NightScene, player: PlayerEntity) => {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    return character;
};

/** Kills `creature` and steps a tick. */
function kill(night: NightScene, creature: Entity) {
    dealDamage(requireAuthority(night.world), creature, { amount: 10_000 });
    tick(night);
}

/** Kills every living creature of the wave until the gap opens. */
function clearWave(night: NightScene) {
    actUntilWaveEnds(night, () => {
        for (const creature of living(night)) kill(night, creature);
    });
}

/** Runs `act`, which steps the world itself, then steps half a second,
 *  until the wave ends, within 120 s of game time that counts the act's
 *  own steps, and fails where an act ran past that: an act, not a read,
 *  so it keeps its own cadence rather than run on every tick of a
 *  `stepUntil`. */
function actUntilWaveEnds(night: NightScene, act: () => void) {
    const endSeconds = readGameSeconds(night.world) + 120;
    const isOver = () => readGameSeconds(night.world) > endSeconds;
    while (readSiege(night).stage === SiegeStage.Wave) {
        if (readGameSeconds(night.world) >= endSeconds) break;
        act();
        if (isOver()) break;
        if (readSiege(night).stage !== SiegeStage.Wave) return;
        //  Half a second, or the whole ticks left before the deadline.
        const tickSeconds = 1 / readTickRate(night.world);
        const ticksLeft = Math.floor(
            (endSeconds - readGameSeconds(night.world)) / tickSeconds,
        );
        if (ticksLeft <= 0) break;
        night.step(Math.min(0.5, ticksLeft * tickSeconds));
        if (isOver()) break;
    }
    if (readSiege(night).stage !== SiegeStage.Wave && !isOver()) return;
    throw new Error("The wave did not end within 120 s.");
}

/** Turns the night's first living creature into a runner at `x`, `z`. */
function placeRunner(night: NightScene, x: number, z: number) {
    stepUntil(night, () => living(night).length > 0, { maxSeconds: 60 });
    return makeRunner(night, living(night)[0], x, z);
}

/** Turns `creature` into a runner at `x`, `z`. */
function makeRunner(night: NightScene, creature: Entity, x: number, z: number) {
    const record = creature.get(SiegeShadeTrait);
    if (!record) throw new Error("No creature.");
    setTrait(requireAuthority(night.world), creature, SiegeShadeTrait, {
        ...record,
        isRunner: true,
    });
    place(night, creature, x, z);
    return creature;
}

/** Steps a tick, answering the runner bursts the room emitted in it. */
function tickBursts(night: NightScene) {
    return runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) =>
            readEvents(step, RunnerBurstEvent).map(({ record }) => ({
                ...record,
            })),
    );
}

/** Where `creature` stands on the ground, copied. */
function readFeet(creature: Entity) {
    const at = creature.get(TransformTrait)?.position;
    if (!at) throw new Error("No creature stands.");
    return { x: at.x, z: at.z };
}

/** Whether `creature`, a runner, is planted for its fuse. */
const isPlanted = (creature: Entity) =>
    (creature.get(SiegeShadeTrait)?.burstAtSeconds ?? -1) >= 0;

/** Turns `creature` into a flame-biter at `x`, `z`. */
function makeBiter(night: NightScene, creature: Entity, x: number, z: number) {
    const record = creature.get(SiegeShadeTrait);
    if (!record) throw new Error("No creature.");
    setTrait(requireAuthority(night.world), creature, SiegeShadeTrait, {
        ...record,
        isFlameBiter: true,
    });
    place(night, creature, x, z);
    return creature;
}

/** Steps `seconds` in ticks, killing each living creature but `kept` on
 *  each, so no hunter bites a player meanwhile. */
function stepAlone(night: NightScene, kept: Entity, seconds: number) {
    const ticks = Math.round(seconds * readTickRate(night.world));
    for (let at = 0; at < ticks; at++) {
        for (const creature of living(night))
            if (creature !== kept)
                dealDamage(requireAuthority(night.world), creature, {
                    amount: 10_000,
                });
        tick(night);
    }
}

/** The flame-biters' bites on the night's flame. */
const readBiterBites = (night: NightScene) =>
    readSiege(night).bites[BiteKind.FlameBiter] ?? { count: 0, share: 0 };

/** Downs `player`'s character and steps a tick. */
function down(night: NightScene, player: PlayerEntity) {
    dealDamage(requireAuthority(night.world), characterOf(night, player), {
        amount: 10_000,
    });
    tick(night);
}

describe("the home night's hunters", () => {
    it("come for a player standing inside the light, bite there, and drain nothing at the rim", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        stepUntil(
            night,
            () =>
                living(night).some(
                    (creature) =>
                        creature.get(ChaseTrait)?.target === character,
                ),
            { maxSeconds: 30 },
        );
        const full = readSiege(night).fullFlame;
        stepUntil(
            night,
            () => (character.get(HealthTrait)?.current ?? 100) < 100,
            { maxSeconds: 40 },
        );
        expect(readSiege(night).flame).toBe(full);
    }, 60_000);

    it("keep after a player who outruns them on open ground past the unreachable count", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        const [hunter] = living(night);
        place(night, hunter, -12, 6);
        place(night, character, -9, 6);
        stepUntil(night, () => huntOf(hunter) === character, {
            maxSeconds: 5,
        });
        //  A sprint of 6.25 m/s, faster than the hunter, for 6 s: the gap
        //  only grows, and the way stays open.
        for (let x = -9; x < 28; x += 3.125) {
            place(night, character, x, 6);
            night.step(0.5);
        }
        expect(huntOf(hunter)).toBe(character);
    }, 60_000);

    it("keep after a player who stays 0.75 m past their reach, ahead of them, for 6 s", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        const [hunter] = living(night);
        place(night, hunter, -12, 6);
        const gap = measureStandOff(ShadeKind.Shade) + 0.75;
        place(night, character, -12 + gap, 6);
        stepUntil(night, () => huntOf(hunter) === character, {
            maxSeconds: 5,
        });
        //  Each tick the player stands the same gap ahead of where the
        //  hunter has come, so it never comes 0.5 m nearer.
        const rate = readTickRate(night.world);
        for (let at = 0; at < 6 * rate; at += 1) {
            const feet = hunter.get(TransformTrait)?.position;
            if (!feet) throw new Error("No hunter.");
            const { x, y, z } = feet;
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => tick(night) },
                (step) =>
                    teleport(step, character, {
                        position: { x: x + gap, y, z },
                        keepVelocity: false,
                    }),
            );
        }
        expect(huntOf(hunter)).toBe(character);
    }, 60_000);

    it("turn on the lantern once they neither come nearer a player nor move for 4 s", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        const [hunter] = living(night);
        place(night, character, -4, 6);
        place(night, hunter, -12, 6);
        stepUntil(night, () => huntOf(hunter) === character, {
            maxSeconds: 5,
        });
        //  Held where it stands each tick, as at the foot of a building
        //  its player stands on.
        const hold = (seconds: number) => {
            const ticks = Math.round(seconds * readTickRate(night.world));
            for (let at = 0; at < ticks; at += 1) place(night, hunter, -12, 6);
        };
        hold(3.5);
        expect(huntOf(hunter)).toBe(character);
        hold(1);
        expect(hunter.get(ChaseTrait)?.target).toBe(readSiegeEntity(night));
    }, 60_000);

    it("turn on the lantern under a player pacing on a spot no route reaches, however far they follow", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        const [hunter] = living(night);
        place(night, hunter, -12, 6);
        const rate = readTickRate(night.world);
        //  6 m to and fro at 2 m/s, 5 m up, as on a ledge, out of a bite's
        //  reach.
        let isTurned = false;
        for (let at = 0; at < 10 * rate && !isTurned; at += 1) {
            const leg = (at / rate) % 6;
            const x = -10 + (leg < 3 ? leg : 6 - leg) * 2;
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => tick(night) },
                (step) =>
                    teleport(step, character, {
                        position: { x, y: 5, z: 6 },
                        keepVelocity: false,
                    }),
            );
            isTurned =
                hunter.get(ChaseTrait)?.target === readSiegeEntity(night);
        }
        expect(isTurned).toBe(true);
    }, 60_000);

    /** A ward night for `defenders`, the first standing on a floor a
     *  storey up: a 4 m room east of the post, x 4 to 8 m and z 0 to 4 m,
     *  with a floor on its walls, floor on the navmesh that no route from
     *  the ground reaches. The neighbour's post stands south of the room.
     *  Answers the floor's top. */
    async function openStoreyNight(defenders = 1) {
        const { night, players } = await openWardNight(
            defenders,
            besideNeighbour(6, -5),
        );
        const [player] = players;
        const character = characterOf(night, player);
        standNeighbour(night, player);
        giveMaterials(requireAuthority(night.world), character, {
            [Material.Wood]: 400,
        });
        const base = Math.round(
            readGroundHeight(night.world, 6, 2) / levelMetres,
        );
        for (const [x, z, quarterTurns] of [
            [2, 0, 0],
            [4, 0, 0],
            [2, -1, 1],
            [2, 1, 1],
        ] as const)
            await placePiece(night, character, HomePiece.Wall, {
                x,
                y: base,
                z,
                quarterTurns,
            });
        await placePiece(night, character, HomePiece.Floor, {
            x: 2,
            y: base + storeyLevels,
            z: 0,
            quarterTurns: 0,
        });
        night.step(2);
        //  The night's sweep left the neighbour's pieces standing.
        expect(night.world.query(HomeGoneTrait)).toHaveLength(0);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        const top = (base + storeyLevels) * levelMetres + 0.3;
        return { night, players, character, top };
    }

    /** Stands `character` on the floor's east edge, 0.5 m in, to and fro
     *  along it, `at` ticks in. */
    function paceStorey(
        night: NightScene,
        character: Entity,
        top: number,
        at: number,
    ) {
        const rate = readTickRate(night.world);
        const leg = (at / rate) % 6;
        const z = 0.5 + (leg < 3 ? leg : 6 - leg);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) =>
                teleport(step, character, {
                    position: { x: 7.5, y: top, z },
                    keepVelocity: false,
                }),
        );
        return z;
    }

    it("turn on the lantern under a player pacing on a floor a storey up", async () => {
        const { night, character, top } = await openStoreyNight();
        const [hunter] = living(night);
        place(night, hunter, 11, 2);
        const rate = readTickRate(night.world);
        let isTurned = false;
        for (let at = 0; at < 10 * rate && !isTurned; at += 1) {
            paceStorey(night, character, top, at);
            isTurned =
                hunter.get(ChaseTrait)?.target === readSiegeEntity(night);
        }
        expect(isTurned).toBe(true);
    }, 120_000);

    it("hunt a farther player it can reach over a nearer one on a floor a storey up", async () => {
        const { night, players, character, top } = await openStoreyNight(2);
        const other = characterOf(night, players[1]);
        const [hunter] = living(night);
        place(night, hunter, 11, 2);
        const rate = readTickRate(night.world);
        let isOnOther = false;
        for (let at = 0; at < 3 * rate && !isOnOther; at += 1) {
            paceStorey(night, character, top, at);
            place(night, other, -6, 4);
            isOnOther = huntOf(hunter) === other;
        }
        expect(isOnOther).toBe(true);
    }, 120_000);

    it("hand a turn to no hunter farther than 5.5 m from its player, so none runs in from the wall and turns back", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        let turns = 0;
        let farthest = 0;
        const held = new Set<Entity>();
        //  The first night's first wave releases one each 12 s.
        for (let at = 0; at < 80 && turns < 4; at += 1 / 30) {
            tick(night);
            const clock = character.get(TellClockTrait);
            if (!clock) continue;
            for (const hunter of hunters(night)) {
                if (!holdsTurn(clock, hunter)) {
                    held.delete(hunter);
                    continue;
                }
                if (held.has(hunter)) continue;
                held.add(hunter);
                turns++;
                const from = hunter.get(TransformTrait)?.position;
                const to = character.get(TransformTrait)?.position;
                if (from && to)
                    farthest = Math.max(
                        farthest,
                        measureLength(from.x - to.x, from.z - to.z),
                    );
            }
        }
        expect(turns).toBe(4);
        expect(farthest).toBeLessThanOrEqual(commonPlaces.holdRadius + 1.1);
    }, 60_000);

    it("keep the player a hunter holds a turn on through its run in, though the other stands nearer it", async () => {
        const { night, players } = await openWardNight(2);
        const [first, second] = players.map((player) =>
            characterOf(night, player),
        );
        let hunter: Entity | undefined;
        let quarry: Entity | null = null;
        for (let at = 0; at < 40 && !hunter; at += 1 / 30) {
            tick(night);
            hunter = hunters(night).find((each) => {
                const on = huntOf(each);
                const clock = on?.get(TellClockTrait);
                return (
                    !!clock &&
                    holdsTurn(clock, each) &&
                    !each.has(CastingTrait) &&
                    measureLength(
                        (each.get(TransformTrait)?.position.x ?? 0) -
                            (on?.get(TransformTrait)?.position.x ?? 0),
                        (each.get(TransformTrait)?.position.z ?? 0) -
                            (on?.get(TransformTrait)?.position.z ?? 0),
                    ) > 3.5
                );
            });
            quarry = hunter ? huntOf(hunter) : null;
        }
        if (!hunter || !quarry) throw new Error("No hunter ran in on a turn.");
        //  The other player stands 1.5 m off its side, nearer it than its
        //  own.
        const other = quarry === first ? second : first;
        const from = hunter.get(TransformTrait)?.position;
        const to = quarry.get(TransformTrait)?.position;
        if (!from || !to) throw new Error("No place.");
        const length = measureLength(to.x - from.x, to.z - from.z);
        place(
            night,
            other,
            from.x - (1.5 * (to.z - from.z)) / length,
            from.z + (1.5 * (to.x - from.x)) / length,
        );
        tick(night);
        tick(night);
        const there = other.get(TransformTrait)?.position;
        const at = hunter.get(TransformTrait)?.position;
        expect(
            there && at && measureLength(there.x - at.x, there.z - at.z),
        ).toBeLessThan(2);
        const clock = quarry.get(TellClockTrait);
        expect(clock && holdsTurn(clock, hunter)).toBe(true);
        expect(huntOf(hunter)).toBe(quarry);
    }, 60_000);

    it("turn a hunter holding a turn on a player who leaves the arena to the player still in it", async () => {
        const { night, players } = await openWardNight(2);
        const [first, second] = players.map((player) =>
            characterOf(night, player),
        );
        let hunter: Entity | undefined;
        for (let at = 0; at < 40 && !hunter; at += 1 / 30) {
            tick(night);
            hunter = hunters(night).find((each) => {
                const clock = huntOf(each)?.get(TellClockTrait);
                return (
                    !!clock && holdsTurn(clock, each) && !each.has(CastingTrait)
                );
            });
        }
        const quarry = hunter && huntOf(hunter);
        if (!hunter || !quarry) throw new Error("No hunter ran in on a turn.");
        const other = quarry === first ? second : first;
        const from = hunter.get(TransformTrait)?.position;
        if (!from) throw new Error("No place.");
        //  The other beside the hunter, the quarry well past the arena's
        //  rim, where its turn still holds until it lapses.
        place(night, other, from.x + 1.5, from.z);
        const lantern = readLanternLights(night.world)[0];
        place(
            night,
            quarry,
            lantern.x + lantern.radius + arenaPastRim + 8,
            lantern.z,
        );
        tick(night);
        tick(night);
        expect(huntOf(hunter)).toBe(other);
    }, 60_000);

    it("hunt on the beat round their player, those with no turn waiting on places at the knobs' speed", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        //  A bench's slower common.
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => setNightKnobs(step, { commonSpeed: 4.2 }),
        );
        stepUntil(night, () => hunters(night).length >= 3, { maxSeconds: 30 });
        let fastest = 0;
        for (let at = 0; at < 2; at += 1 / 30) {
            tick(night);
            for (const hunter of hunters(night))
                fastest = Math.max(fastest, hunter.get(ChaseTrait)?.speed ?? 0);
        }
        const hunting = hunters(night);
        expect(
            hunting.map((hunter) => hunter.get(CommonHuntTrait)?.quarry),
        ).toEqual(hunting.map(() => character));
        expect(
            hunting.filter((hunter) => readPlaceGap(hunter) !== undefined)
                .length,
        ).toBeGreaterThanOrEqual(hunting.length - startingKnobs.beat.slots);
        expect(fastest).toBeCloseTo(4.2, 5);
        //  The night's own without the knob.
        expect(readSiegeSpeed(hunting[0])).toBe(nightCommonSpeed);
    }, 60_000);

    it("keep a hunter waiting on its place on its player past the unreachable count", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        stepUntil(night, () => hunters(night).length >= 3, { maxSeconds: 30 });
        const siege = readSiegeEntity(night);
        let waited = 0;
        for (let at = 0; at < 20; at += 1) {
            //  She stands whatever bites land, so no down turns them.
            const health = character.get(HealthTrait);
            if (health)
                setTrait(
                    requireAuthority(night.world),
                    character,
                    HealthTrait,
                    {
                        ...health,
                        current: health.maximum,
                    },
                );
            night.step(0.5);
            for (const hunter of hunters(night)) {
                expect(hunter.get(ChaseTrait)?.target).not.toBe(siege);
                if (readPlaceGap(hunter) !== undefined) waited += 0.5;
            }
        }
        expect(waited).toBeGreaterThan(8);
    }, 60_000);

    it("turn a hunter holding a turn on a player who steps where no route reaches her to the player it can reach", async () => {
        const { night, players } = await openWardNight(
            2,
            besideNeighbour(6, 0),
        );
        const [ada, ben] = players.map((player) => characterOf(night, player));
        standNeighbour(night, players[0]);
        giveMaterials(requireAuthority(night.world), ada, {
            [Material.Wood]: 400,
        });
        await buildPen(night, players[0]);
        night.step(2);
        stepUntil(night, () => hunters(night).length > 0, { maxSeconds: 30 });
        const [hunter] = hunters(night);
        const killRest = () => {
            for (const creature of living(night))
                if (creature !== hunter)
                    dealDamage(requireAuthority(night.world), creature, {
                        amount: 10_000,
                    });
        };
        //  She stands outside the pen with it 4 m off, Ben out past the
        //  arena's wall, where no turn he held keeps it, until it holds a
        //  turn on her.
        place(night, ben, 45, 12);
        place(night, ada, 10, 0);
        place(night, hunter, 14, 0);
        let isTurnOnHer = false;
        for (let at = 0; at < 90 && !isTurnOnHer; at += 1) {
            killRest();
            tick(night);
            const clock = ada.get(TellClockTrait);
            isTurnOnHer =
                !!clock &&
                holdsTurn(clock, hunter) &&
                !hunter.has(CastingTrait);
        }
        expect(isTurnOnHer).toBe(true);
        //  She steps inside the pen, it stands 2.8 m off her outside it,
        //  and Ben 5 m from it where a route reaches him.
        place(night, ada, 3.2, 0);
        place(night, hunter, 6, 0);
        place(night, ben, 9, 4);
        let isOnBen = false;
        for (let at = 0; at < 90 && !isOnBen; at += 1) {
            killRest();
            place(night, ada, 3.2, 0);
            isOnBen = huntOf(hunter) === ben;
        }
        expect(isOnBen).toBe(true);
    }, 120_000);

    it("bite no player who stands 0.8 m inside a pen of low walls, and turn on the lantern from her, as no route reaches her", async () => {
        //  The neighbour's post east of the pen.
        const { night, players } = await openWardNight(
            1,
            besideNeighbour(6, 0),
        );
        const [player] = players;
        const character = characterOf(night, player);
        standNeighbour(night, player);
        giveMaterials(requireAuthority(night.world), character, {
            [Material.Wood]: 400,
        });
        await buildPen(night, player);
        night.step(2);
        //  The night's sweep left the neighbour's pieces standing.
        expect(night.world.query(HomeGoneTrait)).toHaveLength(0);
        stepUntil(night, () => hunters(night).length > 0, { maxSeconds: 30 });
        const [hunter] = hunters(night);
        place(night, hunter, 6, 0);
        const rate = readTickRate(night.world);
        let tells = 0;
        let bites = 0;
        let wasTelling = false;
        let nearest = Infinity;
        let onHer = 0;
        let onLantern = 0;
        let ticks = 0;
        for (let at = 0; at < 60 * rate; at += 1) {
            //  The one hunter alone, so every turn is its own.
            for (const creature of living(night))
                if (creature !== hunter)
                    dealDamage(requireAuthority(night.world), creature, {
                        amount: 10_000,
                    });
            place(night, character, 3.2, 0);
            const isTelling = hunter.has(CastingTrait);
            if (isTelling && !wasTelling) tells += 1;
            wasTelling = isTelling;
            const from = hunter.get(TransformTrait)?.position;
            if (from) {
                const metres = Math.hypot(from.x - 3.2, from.z);
                nearest = Math.min(nearest, metres);
            }
            if (huntOf(hunter) === character) onHer += 1;
            if (hunter.get(ChaseTrait)?.target === readSiegeEntity(night))
                onLantern += 1;
            ticks += 1;
            const health = character.get(HealthTrait);
            if (health && health.current < health.maximum) {
                bites += 1;
                setTrait(
                    requireAuthority(night.world),
                    character,
                    HealthTrait,
                    {
                        ...health,
                        current: health.maximum,
                    },
                );
            }
        }
        //  At its plant within a tell's reach, but the wall stands in its
        //  sight, which a cast needs to start. Within its bite's reach of
        //  her body, it still gives her up for the lantern, as no route
        //  joins her floor to its own.
        expect(nearest).toBeLessThan(2.6);
        expect({ tells, bites }).toEqual({ tells: 0, bites: 0 });
        expect(onHer).toBeGreaterThan(0);
        expect(onLantern).toBeGreaterThan(0);
    }, 120_000);

    it("names the flame as what was lost when it goes out while the solo lies", async () => {
        const { night, players } = await openWardNight(1);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        const [hunter] = living(night);
        place(night, hunter, 3, 0);
        down(night, players[0]);
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            { ...readSiege(night), flame: 0.5 },
        );
        stepUntil(
            night,
            () =>
                [SiegeStage.Lost, SiegeStage.Held].includes(
                    readSiege(night).stage,
                ),
            { maxSeconds: soloGetUp.seconds - 0.5 },
        );
        expect(readSiege(night).stage).toBe(SiegeStage.Lost);
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Flame);
    }, 60_000);
});

describe("the home night's runner", () => {
    //  Use the live test after the home fade sweep takes every
    //  home piece in the arena out of the creatures' way from the bell, so
    //  this branch adds no burst for a runner a wall stops.
    it.todo(
        "reaches the post and bursts there past the home's walls round the lantern",
    );

    it.each([1, 2])(
        "ignores the players, plants at the post and bursts for 33 points of the flame after its fuse, for %i defenders",
        async (defenders) => {
            const { night, players } = await openWardNight(defenders);
            const character = characterOf(night, players[0]);
            place(night, character, 6, 0);
            const creature = placeRunner(night, 4, 0);
            const full = readSiege(night).fullFlame;
            expect(readSiege(night).lowestFlame).toBe(1);
            stepUntil(
                night,
                () =>
                    (creature.get(SiegeShadeTrait)?.burstAtSeconds ?? -1) >= 0,
                { maxSeconds: 10 },
            );
            expect(creature.get(ChaseTrait)?.target).toBe(
                readSiegeEntity(night),
            );
            expect(creature.has(CastingTrait)).toBe(false);
            night.step(runner.fuseSeconds + 0.2);
            expect(creature.isAlive()).toBe(false);
            //  Fixed points at every roster: 100 for one, 175 for two.
            expect(readSiege(night).flame).toBeCloseTo(full - 33, 5);
            //  The result's lowest flame, a share of the full flame.
            expect(readSiege(night).lowestFlame).toBeCloseTo(
                (full - 33) / full,
                5,
            );
        },
        60_000,
    );

    //  The flame step makes a bigger buffer: a burst takes the same fixed
    //  points as on a night with no boost, out of a bigger flame.
    it("bursts for its fixed points on a night with the bigger flame", async () => {
        const { night, players } = await openWardNight(1);
        place(night, characterOf(night, players[0]), 6, 0);
        const siege = readSiegeEntity(night);
        const record = readSiege(night);
        const full = record.fullFlame * readBoostScale(BoostStep.Flame).flame;
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            boost: BoostStep.Flame,
            fullFlame: full,
            flame: full,
        });
        const creature = placeRunner(night, 4, 0);
        stepUntil(night, () => isPlanted(creature), { maxSeconds: 10 });
        night.step(runner.fuseSeconds + 0.2);
        expect(creature.isAlive()).toBe(false);
        expect(readSiege(night).flame).toBeCloseTo(
            full - runner.burstPoints,
            5,
        );
    }, 60_000);

    //  The fuse's tell is a creature that has stopped, and every page
    //  crouches it there, so the room moves it no further from the plant,
    //  and every page plays its burst where it stood.
    it("stands where it plants for its whole fuse, and bursts there", async () => {
        const { night } = await openWardNight(1);
        const creature = placeRunner(night, 4, 0);
        const ticks = 10 * readTickRate(night.world);
        for (let at = 0; at < ticks && !isPlanted(creature); at++) tick(night);
        const planted = readFeet(creature);
        const bursts: { x: number; z: number }[] = [];
        let last = planted;
        for (let at = 0; at < ticks && creature.isAlive(); at++) {
            last = readFeet(creature);
            bursts.push(...tickBursts(night));
        }
        expect(creature.isAlive()).toBe(false);
        expect(last.x).toBeCloseTo(planted.x, 3);
        expect(last.z).toBeCloseTo(planted.z, 3);
        expect(bursts).toHaveLength(1);
        expect(bursts[0].x).toBeCloseTo(planted.x, 3);
        expect(bursts[0].z).toBeCloseTo(planted.z, 3);
    }, 60_000);

    //  Its chase reaches every page as the room holds it: a reach the wire
    //  carries as a number, which it would write as null for an infinity.
    it("sends a planted runner's chase to the page as the room holds it", async () => {
        const { night, players } = await openWardNight(1, [[0, 0]], {
            role: WorldRole.Room,
        });
        const page = await night.joinPage({ player: players[0] });
        const creature = placeRunner(night, 4, 0);
        const ticks = 10 * readTickRate(night.world);
        for (let at = 0; at < ticks && !isPlanted(creature); at++) tick(night);
        expect(isPlanted(creature)).toBe(true);
        tick(night);
        page.receive();
        page.step();
        page.receive();
        const reach = creature.get(ChaseTrait)?.reach;
        expect(Number.isFinite(reach)).toBe(true);
        expect(page.findPageEntity(creature)?.get(ChaseTrait)?.reach).toBe(
            reach,
        );
    }, 60_000);

    //  The crowd never moves a planted runner, so one pressed into it
    //  gives way the whole overlap and the runner holds.
    it("holds its place through its fuse as another creature presses into it", async () => {
        const { night } = await openWardNight(1);
        stepUntil(night, () => living(night).length > 1, { maxSeconds: 60 });
        const [creature, other] = living(night);
        makeRunner(night, creature, 4, 0);
        const ticks = 10 * readTickRate(night.world);
        for (let at = 0; at < ticks && !isPlanted(creature); at++) tick(night);
        const planted = readFeet(creature);
        for (let at = 0; at < ticks && creature.isAlive(); at++) {
            //  Stood a hand's width off its middle each tick, so the two
            //  overlap on every tick of the fuse.
            place(night, other, planted.x + 0.1, planted.z);
            if (!creature.isAlive()) break;
            const stands = creature.get(TransformTrait)!.position;
            expect(stands.x).toBeCloseTo(planted.x, 3);
            expect(stands.z).toBeCloseTo(planted.z, 3);
        }
        expect(creature.isAlive()).toBe(false);
    }, 60_000);

    //  The anchor is written each tick from the plant, so a runner that
    //  stops being one lets the crowd move it again.
    it("clears a planted runner's anchor once it is no runner", async () => {
        const { night } = await openWardNight(1);
        const creature = placeRunner(night, 4, 0);
        const ticks = 10 * readTickRate(night.world);
        for (let at = 0; at < ticks && !isPlanted(creature); at++) tick(night);
        //  Anchored from the tick after it plants.
        tick(night);
        expect(creature.get(ChaseTrait)?.crowdAnchored).toBe(true);
        setTrait(requireAuthority(night.world), creature, SiegeShadeTrait, {
            ...creature.get(SiegeShadeTrait)!,
            isRunner: false,
        });
        tick(night);
        expect(creature.isAlive()).toBe(true);
        expect(creature.get(ChaseTrait)?.crowdAnchored).toBe(false);
    }, 60_000);

    it("parts arriving runners before they start their fuses", async () => {
        const { night, players } = await openWardNight(1, [[0, 0]], {
            role: WorldRole.Room,
        });
        place(night, characterOf(night, players[0]), -8, 0);
        stepUntil(night, () => living(night).length > 2, { maxSeconds: 60 });
        const [middle, left, right] = living(night);
        //  Stood between ticks, so the tick that plants them reads the
        //  overlap in its every phase, and inside the runner's reach of the
        //  post, so its chase stands it still. Answers where each stands
        //  after that tick, which it holds from then on.
        const stand = (spots: [runner: Entity, x: number, z: number][]) => {
            const authority = requireAuthority(night.world);
            for (const [runner, x, z] of spots) {
                setTrait(authority, runner, SiegeShadeTrait, {
                    ...runner.get(SiegeShadeTrait)!,
                    isRunner: true,
                });
                teleport(authority, runner, { position: { x, y: 0, z } });
            }
            for (const [runner, x, z] of spots) {
                const feet = readFeet(runner);
                expect(measureLength(feet.x - x, feet.z - z)).toBeLessThan(0.1);
            }
            expect(spots.some(([runner]) => isPlanted(runner))).toBe(false);
            tick(night);
            return spots.map(([runner]) => readFeet(runner));
        };
        const expectAt = (runner: Entity, spot: { x: number; z: number }) => {
            const stands = readFeet(runner);
            expect(stands.x).toBeCloseTo(spot.x, 3);
            expect(stands.z).toBeCloseTo(spot.z, 3);
        };
        const isAnchored = (runner: Entity) =>
            runner.get(ChaseTrait)?.crowdAnchored;
        const expectApart = (one: Entity, other: Entity) => {
            const [at, by] = [readFeet(one), readFeet(other)];
            //  Two bodies' 0.35 m radii apart.
            expect(
                measureLength(at.x - by.x, at.z - by.z),
            ).toBeGreaterThanOrEqual(0.7 - 1e-3);
        };
        stand([
            [middle, 1.2, 0.2],
            [left, 1.2, -0.2],
        ]);
        expect([middle, left].filter(isPlanted)).toHaveLength(1);
        expectApart(middle, left);
        tick(night);
        expect([middle, left].map(isAnchored)).toEqual([true, true]);
        const pair = [middle, left].map(readFeet);
        const [third] = stand([[right, 1.2, -0.6]]);
        expect(isPlanted(right)).toBe(false);
        expect([middle, left].map(isAnchored)).toEqual([true, true]);
        expect(isAnchored(right)).toBe(false);
        expectAt(middle, pair[0]);
        expectAt(left, pair[1]);
        expectApart(left, right);
        expectApart(middle, right);
        const runners = [middle, left, right];
        const spots = [...pair, third];
        //  The third is anchored from the next tick, where it stands.
        const bursts: { x: number; z: number }[] = tickBursts(night);
        expect(isAnchored(right)).toBe(true);
        expectAt(right, third);
        //  A standing tick clears and sets each anchor in one visit, which
        //  leaves the chase as it was, so `onChange` hears nothing. The
        //  engine's crowd rank test pins the write hook's side.
        const heard = new Set<Entity>();
        const stopHearing = night.world.onChange(ChaseTrait, (entity) =>
            heard.add(entity),
        );
        bursts.push(...tickBursts(night));
        stopHearing();
        expect(runners.filter((runner) => heard.has(runner))).toEqual([]);
        const ticks = 10 * readTickRate(night.world);
        for (let at = 0; at < ticks && runners.some((r) => r.isAlive()); at++) {
            runners.forEach((runner, index) => {
                if (runner.isAlive()) expectAt(runner, spots[index]);
            });
            bursts.push(...tickBursts(night));
        }
        //  One burst at each runner's held spot.
        expect(bursts).toHaveLength(3);
        const unmatched = [...spots];
        for (const burst of bursts) {
            const index = unmatched.findIndex(
                (spot) =>
                    measureLength(burst.x - spot.x, burst.z - spot.z) < 1e-3,
            );
            expect(index).toBeGreaterThanOrEqual(0);
            unmatched.splice(index, 1);
        }
    }, 60_000);

    /** Opens a night with three creatures and a stand that places them
     *  between ticks and returns the next tick's bursts. */
    async function openThreeRunners() {
        const { night, players } = await openWardNight(1, [[0, 0]], {
            role: WorldRole.Room,
        });
        place(night, characterOf(night, players[0]), -8, 0);
        stepUntil(night, () => living(night).length > 2, { maxSeconds: 60 });
        const runners = living(night).slice(0, 3);
        const stand = (spots: [runner: Entity, x: number, z: number][]) => {
            const authority = requireAuthority(night.world);
            for (const [runner, x, z] of spots) {
                setTrait(authority, runner, SiegeShadeTrait, {
                    ...runner.get(SiegeShadeTrait)!,
                    isRunner: true,
                });
                //  Stood still there, whatever pace it walked at before.
                teleport(authority, runner, {
                    position: { x, y: 0, z },
                    keepVelocity: false,
                });
            }
            return tickBursts(night);
        };
        return { night, runners, stand };
    }

    const isAnchored = (runner: Entity) =>
        runner.get(ChaseTrait)?.crowdAnchored === true;

    it("bursts three runners that arrive together clear of each other", async () => {
        const { night, runners, stand } = await openThreeRunners();
        const [left, right, third] = runners;
        const bursts = stand([
            [left, 1.2, 0.1],
            [right, 1.2, -0.1],
            [third, 1.25, 0],
        ]);
        expect(runners.filter(isPlanted)).toHaveLength(1);
        const ticks = 10 * readTickRate(night.world);
        for (let at = 0; at < ticks && runners.some((r) => r.isAlive()); at++)
            bursts.push(...tickBursts(night));
        expect(bursts).toHaveLength(3);
        //  No burst within two bodies' 0.35 m radii of another.
        for (const [index, one] of bursts.entries())
            for (const other of bursts.slice(index + 1))
                expect(
                    measureLength(one.x - other.x, one.z - other.z),
                ).toBeGreaterThanOrEqual(0.7 - 1e-3);
    }, 60_000);

    it("waits to plant when a third runner has no room between two anchors", async () => {
        const { night, runners, stand } = await openThreeRunners();
        const [left, right, third] = runners;
        stand([
            [left, 1.2, 0.4],
            [right, 1.2, -0.4],
        ]);
        tick(night);
        expect([left, right].map(isAnchored)).toEqual([true, true]);
        const settled = [left, right].map(readFeet);
        stand([[third, 1.2, 0]]);
        expect(isPlanted(third)).toBe(false);
        /** Whether `one` overlaps another living runner: closer than two
         *  bodies' 0.35 m radii. */
        const overlapsAny = (one: Entity) =>
            runners.some((other) => {
                if (other === one || !other.isAlive()) return false;
                const [at, by] = [readFeet(one), readFeet(other)];
                return measureLength(at.x - by.x, at.z - by.z) < 0.7 - 1e-3;
            });
        let overlapping = 0;
        let wasAnchoredAlone = false;
        const ticks = 10 * readTickRate(night.world);
        for (let at = 0; at < ticks && third.isAlive(); at++) {
            const pairLived = left.isAlive() || right.isAlive();
            tick(night);
            if (!third.isAlive()) break;
            for (const [index, runner] of [left, right].entries())
                if (runner.isAlive()) {
                    //  Pressed on, an anchored runner never moves.
                    expect(isAnchored(runner)).toBe(true);
                    expect(readFeet(runner).x).toBeCloseTo(settled[index].x, 6);
                    expect(readFeet(runner).z).toBeCloseTo(settled[index].z, 6);
                }
            if (overlapsAny(third)) {
                overlapping++;
                expect(isPlanted(third)).toBe(false);
                expect(isAnchored(third)).toBe(false);
            }
            //  The tick after the pair burst, their places hold it no more.
            if (!pairLived) {
                expect(isAnchored(third)).toBe(true);
                wasAnchoredAlone = true;
            }
        }
        //  Each case arose.
        expect(overlapping).toBeGreaterThan(0);
        expect(wasAnchoredAlone).toBe(true);
    }, 60_000);

    it.each(["mid-fuse", "as the fuse expires"])(
        "clears a runner shoved onto an anchor %s before either bursts",
        async (when) => {
            const { night, runners, stand } = await openThreeRunners();
            const [first, second] = runners;
            stand([
                [first, 1, 0],
                [second, 1.7, 0],
            ]);
            tick(night);
            expect([first, second].map(isAnchored)).toEqual([true, true]);
            const still = readFeet(first);
            if (when === "as the fuse expires") {
                const step = requireAuthority(night.world);
                const deadline = readGameSeconds(night.world);
                for (const runner of [first, second])
                    setTrait(step, runner, SiegeShadeTrait, {
                        burstAtSeconds: deadline,
                    });
            }
            const bursts = stand([[second, 1.2, 0]]);
            expect(bursts).toHaveLength(0);
            expect(first.isAlive()).toBe(true);
            expect(readFeet(first)).toEqual(still);
            expect(isPlanted(second)).toBe(false);
            const ticks = 5 * readTickRate(night.world);
            for (
                let at = 0;
                at < ticks && (first.isAlive() || second.isAlive());
                at++
            )
                bursts.push(...tickBursts(night));
            expect(bursts).toHaveLength(2);
            expect(bursts[0]).toMatchObject(still);
            expect(
                measureLength(
                    bursts[0].x - bursts[1].x,
                    bursts[0].z - bursts[1].z,
                ),
            ).toBeGreaterThanOrEqual(0.7 - 1e-3);
        },
        60_000,
    );

    it("keeps the stationary anchor after restoring a runner shove", async () => {
        const { night, runners, stand } = await openThreeRunners();
        const [older, stationary] = runners;
        stand([[older, 1.7, 0]]);
        tick(night);
        stand([[stationary, 1, 0]]);
        expect([older, stationary].map(isAnchored)).toEqual([true, true]);
        const at = readFeet(stationary);
        teleport(requireAuthority(night.world), older, {
            position: { x: 1.2, y: 0, z: 0 },
        });
        const checkpoint = captureWorldForTest(night.world);
        tick(night);
        expect(isPlanted(older)).toBe(false);
        expect(restoreWorldForTest(night.world, checkpoint).problems).toEqual(
            [],
        );
        tick(night);
        expect(isPlanted(older)).toBe(false);
        expect(isAnchored(stationary)).toBe(true);
        expect(readFeet(stationary)).toEqual(at);
    }, 60_000);

    it("waits for a visible ring when a shove puts the next burst on it", async () => {
        const { night, runners, stand } = await openThreeRunners();
        const [first, second] = runners;
        stand([
            [first, 1, 0],
            [second, 1.7, 0],
        ]);
        const step = requireAuthority(night.world);
        const now = readGameSeconds(night.world);
        setTrait(step, first, SiegeShadeTrait, { burstAtSeconds: now });
        setTrait(step, second, SiegeShadeTrait, {
            burstAtSeconds: now + 2 / readTickRate(night.world),
        });
        const opened = tickBursts(night);
        expect(opened).toHaveLength(1);
        const firstAt = readGameSeconds(night.world);
        const delayed = stand([[second, 1.6, 0]]);
        for (
            let tick = 0;
            tick < readTickRate(night.world) && second.isAlive();
            tick++
        )
            delayed.push(...tickBursts(night));
        expect(delayed).toHaveLength(1);
        expect(
            measureLength(
                delayed[0].x - opened[0].x,
                delayed[0].z - opened[0].z,
            ),
        ).toBeLessThan(0.7);
        expect(readGameSeconds(night.world) - firstAt).toBeGreaterThanOrEqual(
            0.55 * 1.13,
        );
    }, 60_000);

    it("gives both anchors a separation step when one runner is shoved between them", async () => {
        const { night, runners, stand } = await openThreeRunners();
        const [left, right, shoved] = runners;
        stand([
            [left, 1.2, 0.4],
            [right, 1.2, -0.4],
            [shoved, 1.2, 1.2],
        ]);
        expect(runners.map(isAnchored)).toEqual([true, true, true]);
        const step = requireAuthority(night.world);
        const now = readGameSeconds(night.world);
        for (const runner of runners)
            setTrait(step, runner, SiegeShadeTrait, { burstAtSeconds: now });
        expect(stand([[shoved, 1.2, 0]])).toHaveLength(0);
        expect([left, right].map(isAnchored)).toEqual([true, true]);
    }, 60_000);

    it("waits to plant when a wall holds a runner against an anchor", async () => {
        const { night, runners, stand } = await openThreeRunners();
        const [first, second, third] = runners;
        //  The third, a hunter here, walks nowhere near the wall.
        kill(night, third);
        spawn(requireAuthority(night.world), {
            position: [1.8, 0, 0],
            collider: { shape: box({ size: [0.2, 3, 4] }) },
        });
        for (const z of [-0.6, 0.6])
            spawn(requireAuthority(night.world), {
                position: [1, 0, z],
                collider: { shape: box({ size: [2, 3, 0.2] }) },
            });
        night.step(0.2);
        stand([[first, 1.05, 0]]);
        tick(night);
        expect(isAnchored(first)).toBe(true);
        const still = readFeet(first);
        const bursts = stand([[second, 1.33, 0]]);
        expect(isPlanted(second)).toBe(false);
        for (let at = 0; at < 4 * readTickRate(night.world); at++) {
            if (!first.isAlive()) break;
            expect(isPlanted(second)).toBe(false);
            expect(readFeet(first)).toEqual(still);
            bursts.push(...tickBursts(night));
        }
        expect(bursts).toHaveLength(1);
        const firstAt = readGameSeconds(night.world);
        expect(bursts[0]).toMatchObject(still);
        expect(second.isAlive()).toBe(true);
        expect(isPlanted(second)).toBe(false);
        tick(night);
        expect(isPlanted(second)).toBe(true);
        const later = [];
        for (
            let tick = 0;
            tick < 3 * readTickRate(night.world) && second.isAlive();
            tick++
        )
            later.push(...tickBursts(night));
        expect(later).toHaveLength(1);
        expect(
            measureLength(later[0].x - bursts[0].x, later[0].z - bursts[0].z),
        ).toBeLessThan(0.7);
        expect(readGameSeconds(night.world) - firstAt).toBeGreaterThanOrEqual(
            runner.fuseSeconds,
        );
    }, 60_000);

    //  A burst that puts the flame out ends the night in its step, which
    //  takes every planted runner with it: the room names the one burst.
    it("emits one burst for the runner that puts the flame out, though another planted goes with it", async () => {
        const { night } = await openWardNight(1);
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            { ...readSiege(night), flame: 10 },
        );
        stepUntil(night, () => living(night).length > 1, { maxSeconds: 60 });
        const [first, second] = living(night);
        makeRunner(night, first, 1, 0);
        makeRunner(night, second, -1, 0);
        const ticks = 10 * readTickRate(night.world);
        for (
            let at = 0;
            at < ticks && !(isPlanted(first) && isPlanted(second));
            at++
        )
            tick(night);
        const firstAt = first.get(SiegeShadeTrait)!.burstAtSeconds;
        setTrait(requireAuthority(night.world), second, SiegeShadeTrait, {
            ...second.get(SiegeShadeTrait)!,
            burstAtSeconds: firstAt + 0.2,
        });
        const bursts: { x: number }[] = [];
        for (
            let at = 0;
            at < ticks && readSiege(night).stage !== SiegeStage.Lost;
            at++
        )
            bursts.push(...tickBursts(night));
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Runner);
        expect(second.isAlive()).toBe(false);
        expect(bursts).toHaveLength(1);
        expect(bursts[0].x).toBeGreaterThan(0);
    }, 60_000);

    //  A kill on the tick before the burst is due cancels it: the room
    //  bursts a runner standing with its health, never one it killed. The
    //  other runner, planted beside it, still bursts, so the night can.
    it("bursts for nothing when killed on the last tick of its fuse, as the runner beside it bursts", async () => {
        const { night } = await openWardNight(1);
        stepUntil(night, () => living(night).length > 1, { maxSeconds: 60 });
        const [killed, other] = living(night);
        makeRunner(night, killed, 1, 0);
        makeRunner(night, other, -1, 0);
        const ticks = 10 * readTickRate(night.world);
        for (
            let at = 0;
            at < ticks && !(isPlanted(killed) && isPlanted(other));
            at++
        )
            tick(night);
        const burstAt = killed.get(SiegeShadeTrait)!.burstAtSeconds;
        setTrait(requireAuthority(night.world), other, SiegeShadeTrait, {
            ...other.get(SiegeShadeTrait)!,
            burstAtSeconds: burstAt,
        });
        const tickSeconds = 1 / readTickRate(night.world);
        for (
            let at = 0;
            at < ticks && readGameSeconds(night.world) + tickSeconds < burstAt;
            at++
        )
            tick(night);
        const flame = readSiege(night).flame;
        dealDamage(requireAuthority(night.world), killed, { amount: 10_000 });
        const bursts: { x: number }[] = [];
        for (let at = 0; at < ticks && other.isAlive(); at++)
            bursts.push(...tickBursts(night));
        expect(other.isAlive()).toBe(false);
        expect(bursts).toHaveLength(1);
        expect(bursts[0].x).toBeLessThan(0);
        expect(readSiege(night).flame).toBeCloseTo(
            flame - runner.burstPoints,
            5,
        );
    }, 60_000);

    it("bursts for nothing when killed in its fuse", async () => {
        const { night } = await openWardNight(1);
        const creature = placeRunner(night, 1, 0);
        const full = readSiege(night).fullFlame;
        stepUntil(
            night,
            () => (creature.get(SiegeShadeTrait)?.burstAtSeconds ?? -1) >= 0,
            { maxSeconds: 10 },
        );
        night.step(runner.fuseSeconds / 2);
        kill(night, creature);
        night.step(runner.fuseSeconds);
        expect(readSiege(night).flame).toBe(full);
    }, 60_000);

    it("puts the flame out with a burst that takes exactly what was left", async () => {
        const { night } = await openWardNight(1);
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            { ...readSiege(night), flame: runner.burstPoints },
        );
        const creature = placeRunner(night, 1, 0);
        stepUntil(
            night,
            () => (creature.get(SiegeShadeTrait)?.burstAtSeconds ?? -1) >= 0,
            { maxSeconds: 10 },
        );
        night.step(runner.fuseSeconds + 0.2);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Lost,
            lostTo: SiegeLoss.Runner,
        });
    }, 60_000);

    it("comes out as the table holds it in the second wave of the night to level 3, its first, from the arena's wall, wearing its own model", async () => {
        const { night } = await openWardNight(1, undefined, { level: 2 });
        expect(readSiege(night).level).toBe(3);
        clearWave(night);
        night.step(homeGapSeconds - 0.5);
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        const seen = new Set<Entity>();
        const runners: Entity[] = [];
        const outFrom: number[] = [];
        let runnerOut: number | undefined;
        const models = new Map<Entity, string | undefined>();
        //  Read each creature on the tick it comes out, before it walks,
        //  from the gap's last half second to the second wave's end.
        for (let ticks = 0; ticks < 60 * 60; ticks++) {
            for (const creature of living(night)) {
                if (seen.has(creature)) continue;
                seen.add(creature);
                models.set(creature, readField(creature, ModelTrait, "name"));
                const at = creature.get(TransformTrait)?.position;
                if (!at) continue;
                if (creature.get(SiegeShadeTrait)?.isRunner) {
                    runners.push(creature);
                    runnerOut ??= measureLength(at.x, at.z);
                }
                outFrom.push(measureLength(at.x, at.z));
            }
            for (const creature of living(night)) kill(night, creature);
            const { stage, wave } = readSiege(night);
            if (wave === 2 && stage !== SiegeStage.Wave) break;
            tick(night);
        }
        //  The second wave's hunters, flame-biters and runners as the table
        //  holds them, the biters on the common's model.
        const row = readNightRow(3);
        const hunters = row.waves[1] + (row.flameBiters?.[1] ?? 0);
        const runnerCount = row.runners?.[1] ?? 0;
        expect(runnerCount).toBe(1);
        expect(seen.size).toBe(hunters + runnerCount);
        expect(runners).toHaveLength(runnerCount);
        //  The room judges a runner's hits on the zones of the model it
        //  wears, which its herd draws.
        const worn = [...models.values()];
        for (const runner of runners)
            expect(models.get(runner)).toBe(runnerModelName);
        expect(worn.filter((name) => name === ashenModelName)).toHaveLength(
            hunters,
        );
        //  Each comes out from 19 m past the light, the wall's first try,
        //  inward to 9 m where a spot is taken, so one at least comes out
        //  at the wall, past the old ward night's 10 m.
        const past = outFrom.map((out) => out - radius(night));
        expect(Math.max(...past)).toBeGreaterThan(18.5);
        //  The first runner comes out at its lane's first or second spot,
        //  19 or 17 m past the light, where a hunter just took the first.
        expect((runnerOut ?? 0) - radius(night)).toBeGreaterThan(16.5);
        for (const out of past) {
            expect(out).toBeGreaterThan(8.5);
            expect(out).toBeLessThan(19.5);
        }
    }, 60_000);
});

describe("the first wave the other cases open at", () => {
    it("is reached from the bell, and restores to the wave a night plays to", async () => {
        /** Ten seconds past a night's first wave, reached by `reach`. */
        const readNight = async (reach: (night: NightScene) => void) => {
            //  Closed here, so the next night's world takes its place.
            let close: (() => Promise<void>) | undefined;
            const { night } = await openWardNight(1, undefined, {
                isInLead: true,
                keepClose: (given) => {
                    close = given;
                },
            });
            try {
                expect(readSiege(night).stage).toBe(SiegeStage.Ready);
                expect(living(night)).toHaveLength(0);
                reach(night);
                expect(readSiege(night).stage).toBe(SiegeStage.Wave);
                night.step(10);
                expect(living(night).length).toBeGreaterThan(0);
                const {
                    image,
                    blobs,
                    tick: at,
                } = captureWorldForTest(night.world);
                return { image, blobs, at };
            } finally {
                await close?.();
            }
        };
        const played = await readNight(playToFirstWave);
        await readNight(stepToFirstWave);
        const restored = await readNight((night) => {
            expect(stepToFirstWave(night)).toBe(true);
        });
        expect(restored).toEqual(played);
    }, 60_000);
});

describe("the home night's spawn search", () => {
    it("passes unavailable samples to reach built floor in the same band", async () => {
        const { night } = await openWardNight(1, undefined, { isInLead: true });
        const rim = radius(night);
        const check = ground.checkSiegeSpawn;
        const search = vi
            .spyOn(ground, "checkSiegeSpawn")
            .mockImplementation((step, options) => {
                const { x, z, to } = options;
                if (measureLength(x - to.x, z - to.z) - rim > 16)
                    return options.routeProgress
                        ? ground.SpawnCheck.Unavailable
                        : ground.SpawnCheck.Spent;
                return check(step, options);
            });
        try {
            endWait(night);
            stepUntil(night, () => living(night).length > 0, {
                maxSeconds: 2,
            });
            expect(living(night).length).toBeGreaterThan(0);
        } finally {
            search.mockRestore();
        }
    }, 60_000);

    it("spawns on a later sweep after the outer floor becomes available", async () => {
        const { night } = await openWardNight(1, undefined, { isInLead: true });
        const rim = radius(night);
        const check = ground.checkSiegeSpawn;
        let isOuterFloorAvailable = false;
        let reachedInnermost = false;
        let checkedAvailableFloor = false;
        const search = vi
            .spyOn(ground, "checkSiegeSpawn")
            .mockImplementation((step, options) => {
                const { x, z, to } = options;
                const distance = measureLength(x - to.x, z - to.z) - rim;
                if (distance < 9.5) reachedInnermost = true;
                if (isOuterFloorAvailable && distance > 18.5) {
                    checkedAvailableFloor = true;
                    return check(step, options);
                }
                return ground.SpawnCheck.Unavailable;
            });
        try {
            endWait(night);
            night.step(3);
            expect(reachedInnermost).toBe(true);
            expect(living(night)).toHaveLength(0);
            isOuterFloorAvailable = true;
            stepUntil(night, () => living(night).length > 0, { maxSeconds: 2 });
            expect(checkedAvailableFloor).toBe(true);
        } finally {
            search.mockRestore();
        }
    }, 60_000);

    it.each([false, true])(
        "continues the same spawn at a checkpoint (budget stop: %s)",
        async (isSpent) => {
            const { night } = await openWardNight(1, undefined, {
                isInLead: true,
            });
            const points: Array<
                [number, number, ground.SpawnRoute | null, boolean]
            > = [];
            const check = ground.checkSiegeSpawn;
            let isPreparing = true;
            const search = vi
                .spyOn(ground, "checkSiegeSpawn")
                .mockImplementation((step, options) => {
                    points.push([
                        options.x,
                        options.z,
                        options.routeProgress?.remaining ?? null,
                        options.routeProgress?.isOtherRouteUnavailable ?? false,
                    ]);
                    if (!isPreparing) return check(step, options);
                    if (isSpent && points.length === 2) {
                        if (options.routeProgress) {
                            options.routeProgress.remaining =
                                ground.SpawnRoute.Lantern;
                            options.routeProgress.isOtherRouteUnavailable = true;
                        }
                        return ground.SpawnCheck.Spent;
                    }
                    return ground.SpawnCheck.Blocked;
                });
            try {
                endWait(night);
                stepUntil(night, () => points.length > 0, {
                    maxSeconds: 1,
                });
                expect(points.length).toBeGreaterThan(1);
                const pausedAt = points[1];
                const checkpoint = captureWorldForTest(night.world);
                isPreparing = false;
                points.length = 0;
                stepUntil(night, () => living(night).length > 0, {
                    maxSeconds: 1,
                });
                const next = points[0];
                if (isSpent) {
                    expect(next).toEqual([
                        pausedAt[0],
                        pausedAt[1],
                        "lantern",
                        true,
                    ]);
                }
                //  The birth finished that search. Restoring the checkpoint
                //  must bring back the pending search along with the siege.
                expect(
                    restoreWorldForTest(night.world, checkpoint).problems,
                ).toEqual([]);
                expect(living(night)).toHaveLength(0);
                points.length = 0;
                stepUntil(night, () => points.length > 0, { maxSeconds: 1 });
                expect(points[0]).toEqual(next);
            } finally {
                search.mockRestore();
            }
        },
        60_000,
    );

    it.each([true, false])(
        "continues inward on a retry with inner floor available: %s",
        async (hasInnerFloor) => {
            const { night } = await openWardNight(1, undefined, {
                isInLead: true,
            });
            const rim = radius(night);
            const check = ground.checkSiegeSpawn;
            const distances: number[] = [];
            const search = vi
                .spyOn(ground, "checkSiegeSpawn")
                .mockImplementation((step, options) => {
                    const { x, z, to } = options;
                    const pastRim = measureLength(x - to.x, z - to.z) - rim;
                    distances.push(Math.round(pastRim));
                    if (hasInnerFloor && pastRim < 16)
                        return check(step, options);
                    return ground.SpawnCheck.Blocked;
                });
            try {
                //  Played: the search is changed for this case alone.
                playToFirstWave(night);
                night.step(2);
                expect(distances).toContain(19);
                expect(distances).toContain(17);
                expect(distances).toContain(15);
                if (hasInnerFloor)
                    expect(living(night).length).toBeGreaterThan(0);
                else {
                    expect(distances).toContain(9);
                    expect(living(night)).toHaveLength(0);
                    expect(readSiege(night).stage).toBe(SiegeStage.Wave);
                }
            } finally {
                search.mockRestore();
            }
        },
        60_000,
    );
});

describe("the home night's flame-biter", () => {
    it("passes a player to the lantern and bites the flame until killed, and never bites a player", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        //  The player stands on its way in, between it and the post.
        place(night, character, 5, 0);
        const biter = makeBiter(night, living(night)[0], 12, 0);
        const full = readSiege(night).fullFlame;
        for (let at = 0; at < 30 && readBiterBites(night).count === 0; at++)
            stepAlone(night, biter, 0.5);
        expect(readBiterBites(night).count).toBe(1);
        expect(biter.get(ChaseTrait)?.target).toBe(readSiegeEntity(night));
        expect(readSiege(night).flame).toBeCloseTo(full - 1, 5);
        //  One point every 1.7 s while it stands.
        stepAlone(night, biter, flameBiter.intervalSeconds * 4 + 0.1);
        expect(readBiterBites(night).count).toBe(5);
        expect(readSiege(night).flame).toBeCloseTo(full - 5, 5);
        expect(character.get(HealthTrait)?.current).toBe(100);
        expect(biter.has(CastingTrait)).toBe(false);
        kill(night, biter);
        stepAlone(night, biter, flameBiter.intervalSeconds * 2);
        expect(readSiege(night).flame).toBeCloseTo(full - 5, 5);
    }, 60_000);

    it("bites the same 1 point for two defenders, of their 175", async () => {
        const { night } = await openWardNight(2);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        const biter = makeBiter(night, living(night)[0], 3, 0);
        const full = readSiege(night).fullFlame;
        expect(full).toBe(175);
        for (let at = 0; at < 30 && readBiterBites(night).count === 0; at++)
            stepAlone(night, biter, 0.5);
        expect(readSiege(night).flame).toBeCloseTo(full - 1, 5);
    }, 60_000);

    it("names the flame-biters as what put the flame out", async () => {
        const { night } = await openWardNight(1);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        const biter = makeBiter(night, living(night)[0], 3, 0);
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            { ...readSiege(night), flame: 1.5 },
        );
        for (
            let at = 0;
            at < 30 && readSiege(night).stage !== SiegeStage.Lost;
            at++
        )
            stepAlone(night, biter, 0.5);
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Flame);
        expect(Object.keys(readSiege(night).bites)).toEqual([
            BiteKind.FlameBiter,
        ]);
    }, 60_000);

    it("comes out as the table holds it in the second wave of the night to level 2, on the common's model, with no runner", async () => {
        const { night } = await openWardNight(1);
        clearWave(night);
        const seen = new Set<Entity>();
        const biters: Entity[] = [];
        const models: (string | undefined)[] = [];
        for (let ticks = 0; ticks < 60 * 60; ticks++) {
            for (const creature of living(night)) {
                if (seen.has(creature)) continue;
                seen.add(creature);
                models.push(readField(creature, ModelTrait, "name"));
                const record = creature.get(SiegeShadeTrait);
                expect(record?.isRunner).toBe(false);
                if (record?.isFlameBiter) {
                    biters.push(creature);
                    expect(creature.get(ChaseTrait)?.target).toBe(
                        readSiegeEntity(night),
                    );
                }
            }
            for (const creature of living(night)) kill(night, creature);
            const { stage, wave } = readSiege(night);
            if (wave === 2 && stage !== SiegeStage.Wave) break;
            tick(night);
        }
        const row = readNightRow(2);
        expect(biters).toHaveLength(row.flameBiters?.[1] ?? 0);
        expect(biters).toHaveLength(1);
        expect(seen.size).toBe(row.waves[1] + biters.length);
        expect(models.every((name) => name === ashenModelName)).toBe(true);
    }, 60_000);
});

describe("the playtest's next wave", () => {
    it("leaves no flame-biter or runner still to come in the gap it opens mid-wave", async () => {
        const { night } = await openWardNight(1);
        clearWave(night);
        stepUntil(
            night,
            () =>
                readSiege(night).stage === SiegeStage.Wave &&
                readSiege(night).wave === 2,
            { maxSeconds: 60 },
        );
        expect(readSiege(night).bitersLeft).toBe(1);
        const gap = runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => {
                const siege = readSiegeEntity(night);
                expect(openNextWave(step, siege)).toBeNull();
                return { ...siege.get(SiegeTrait) };
            },
        );
        expect(gap).toMatchObject({
            stage: SiegeStage.Gap,
            shadesLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
        });
    }, 60_000);
});

describe("the home night's embers", () => {
    it("heal 3% of the flame at once when a defender walks over one, and the wave's end collects the rest", async () => {
        const { night, players } = await openWardNight(1);
        const siege = readSiegeEntity(night);
        const character = characterOf(night, players[0]);
        stepUntil(night, () => living(night).length >= 2, { maxSeconds: 30 });
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...readSiege(night),
            flame: 50,
        });
        const full = readSiege(night).fullFlame;
        const [first] = living(night);
        place(night, first, 5, 5);
        kill(night, first);
        night.step(1.5);
        const [drop] = night.world.query(drops);
        const at = drop.get(TransformTrait)?.position;
        if (!at) throw new Error("No drop.");
        expect(measureLength(at.x - 5, at.z - 5)).toBeLessThan(2);
        place(night, character, at.x, at.z);
        tick(night);
        expect(readSiege(night).flame).toBeCloseTo(50 + full * 0.03, 5);
        expect(night.world.query(drops)).toHaveLength(0);
        //  The rest fall far from the player, and their embers lie.
        place(night, character, 0, 0);
        const flame = readSiege(night).flame;
        let left = 0;
        actUntilWaveEnds(night, () => {
            for (const creature of living(night)) {
                place(night, creature, -6, 0);
                kill(night, creature);
            }
            left = Math.max(left, night.world.query(drops).length);
        });
        expect(left).toBeGreaterThan(0);
        expect(night.world.query(drops)).toHaveLength(0);
        expect(readSiege(night).flame).toBeGreaterThan(flame);
    }, 60_000);
});

describe("the home night's embers on the result", () => {
    it("count every ember a defender picks up, one into a full flame too", async () => {
        const { night, players } = await openWardNight(1);
        const siege = readSiegeEntity(night);
        const character = characterOf(night, players[0]);
        const account = readPlayerId(players[0]);
        stepUntil(night, () => living(night).length >= 1, { maxSeconds: 30 });
        //  The flame stands full, so this ember restores none.
        const full = readSiege(night).fullFlame;
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...readSiege(night),
            flame: full,
        });
        const [first] = living(night);
        place(night, first, 5, 5);
        kill(night, first);
        night.step(1.5);
        const [drop] = night.world.query(drops);
        const at = drop.get(TransformTrait)?.position;
        if (!at) throw new Error("No drop.");
        place(night, character, at.x, at.z);
        tick(night);
        expect(night.world.query(drops)).toHaveLength(0);
        expect(siege.get(BoardTallyTrait)?.players[account]?.embers.value).toBe(
            1,
        );
    }, 60_000);
});

describe("the home night's embers, carried Pine embers in the bag", () => {
    it("still heal the flame at a touch when the bag holds its most Pine embers", async () => {
        const { night, players } = await openWardNight(1);
        const siege = readSiegeEntity(night);
        const character = characterOf(night, players[0]);
        //  Three of the Pine's night's embers, a siege of its own.
        const pine = spawn(requireAuthority(night.world), {
            traits: [SiegeTrait({})],
        });
        addOrSetTrait(
            requireAuthority(night.world),
            character,
            EmberCarryTrait,
            { siege: pine, count: 3 },
        );
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...readSiege(night),
            flame: 50,
        });
        const full = readSiege(night).fullFlame;
        const [first] = living(night);
        place(night, first, 5, 5);
        kill(night, first);
        night.step(1.5);
        const [drop] = night.world.query(drops);
        const at = drop.get(TransformTrait)?.position;
        if (!at) throw new Error("No drop.");
        place(night, character, at.x, at.z);
        tick(night);
        expect(readSiege(night).flame).toBeCloseTo(50 + full * 0.03, 5);
    }, 60_000);
});

describe("the home night's downs", () => {
    it("gets a solo up once, at half health after 5 s, and loses the night to the second down", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        down(night, players[0]);
        expect(character.has(DownedTrait)).toBe(true);
        //  Up 5 s after the down and at most 3 ticks late: the downs see
        //  the down on the next tick, and the revive lands after it. Whole
        //  ticks, since a sum of tick lengths rounds a fourth tick under.
        const rate = readTickRate(night.world);
        let downTicks = 1;
        while (character.has(DownedTrait) && downTicks < 6 * rate) {
            tick(night);
            downTicks++;
        }
        expect(downTicks).toBeGreaterThanOrEqual(5 * rate);
        expect(downTicks).toBeLessThanOrEqual(5 * rate + 3);
        //  The light heals no one while the night is fought.
        expect(character.get(HealthTrait)?.current).toBe(50);
        expect(readSiege(night).stage).toBe(SiegeStage.Wave);
        //  Past the get-up's grace, which no hit meets.
        night.step(getUpSeconds + soloGetUp.graceAfterClipSeconds);
        down(night, players[0]);
        tick(night);
        expect(readSiege(night).stage).toBe(SiegeStage.Lost);
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Downs);
    }, 60_000);

    it("gets a group's downed defender up at the wave's end, and loses the night when every defender is down at once", async () => {
        const { night, players } = await openWardNight(2);
        const [first, second] = players;
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        down(night, first);
        night.step(soloGetUp.seconds + 1);
        expect(characterOf(night, first).has(DownedTrait)).toBe(true);
        clearWave(night);
        tick(night);
        expect(characterOf(night, first).has(DownedTrait)).toBe(false);
        night.step(homeGapSeconds + 0.5);
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        down(night, first);
        down(night, second);
        tick(night);
        expect(readSiege(night).stage).toBe(SiegeStage.Lost);
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Downs);
    }, 60_000);

    it("leaves out a defender far outside the arena, so the night is lost when every defender in it is down", async () => {
        const { night, players } = await openWardNight(2);
        const [first, second] = players;
        stepUntil(night, () => living(night).length > 0, { maxSeconds: 30 });
        place(night, characterOf(night, second), 100, 0);
        down(night, first);
        tick(night);
        expect(readSiege(night).stage).toBe(SiegeStage.Lost);
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Downs);
    }, 60_000);

    it("holds only the defenders inside its arena, so one far outside may give up", async () => {
        const { night, players } = await openWardNight(2);
        place(night, characterOf(night, players[1]), 100, 0);
        expect(isHeldByNight(night.world, "p0")).toBe(true);
        expect(isHeldByNight(night.world, "p1")).toBe(false);
    }, 60_000);

    it("ends the night on the tick a runner's burst puts the flame out, so no ember banked after it can keep the cause", async () => {
        const { night } = await openWardNight(1);
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            { ...readSiege(night), flame: 10 },
        );
        placeRunner(night, 1, 0);
        const ticks = 10 * readTickRate(night.world);
        for (let at = 0; at < ticks && readSiege(night).flame > 0; at++)
            tick(night);
        expect(readSiege(night).flame).toBe(0);
        expect(readSiege(night).stage).toBe(SiegeStage.Lost);
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Runner);
    }, 60_000);

    it("names a runner's burst as what put the flame out", async () => {
        const { night } = await openWardNight(1);
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            { ...readSiege(night), flame: 10 },
        );
        placeRunner(night, 1, 0);
        stepUntil(night, () => readSiege(night).stage === SiegeStage.Lost, {
            maxSeconds: 10,
        });
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Runner);
        //  The burst that put the flame out counts among the night's bites,
        //  with its whole third, however little flame was left.
        const { bites } = readSiege(night);
        expect(Object.keys(bites)).toEqual([BiteKind.Runner]);
        expect(bites[BiteKind.Runner]?.count).toBe(1);
        expect(bites[BiteKind.Runner]?.share).toBeCloseTo(
            runner.burstPoints / readSiege(night).fullFlame,
            9,
        );
    }, 60_000);
});

describe("the home night's arena", () => {
    it("turns a defender back at its wall", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        const wall = radius(night) + arenaPastRim;
        place(night, character, wall + 2, 0);
        tick(night);
        const at = character.get(TransformTrait)?.position;
        expect(at?.x).toBeLessThanOrEqual(wall);
        expect(at?.x).toBeGreaterThan(wall - 1);
    }, 60_000);

    it("keeps out a player who is not on the night's list during its waves", async () => {
        const { night } = await openWardNight(1);
        clearWave(night);
        night.step(homeGapSeconds + 0.5);
        const stranger = joinPlayer(night, "stranger", 0, 0);
        tick(night);
        const character = characterOf(night, stranger);
        const wall = radius(night) + arenaPastRim;
        place(night, character, wall - 2, 0);
        tick(night);
        expect(
            character.get(TransformTrait)?.position.x,
        ).toBeGreaterThanOrEqual(wall);
    }, 60_000);

    it("credits a home night's creature to the defender whose hit downed it, refuses a hit from off the list, and counts one no player downed in the total alone", async () => {
        const { night, players } = await openWardNight(2);
        const [ada, ben] = players;
        stepUntil(night, () => living(night).length >= 2, { maxSeconds: 30 });
        const [shared, unclaimed] = living(night);
        const stranger = joinPlayer(night, "stranger", 30, 0);
        tick(night);
        const authority = requireAuthority(night.world);
        //  Ben wounds it and Ada downs it: the kill is Ada's alone.
        dealDamage(authority, shared, {
            amount: 10,
            source: characterOf(night, ben),
        });
        dealDamage(authority, shared, {
            amount: 1_000,
            source: characterOf(night, ada),
        });
        //  The roster refuses a hit from a player off the night's list.
        dealDamage(authority, unclaimed, {
            amount: 1_000,
            source: characterOf(night, stranger),
        });
        tick(night);
        expect(unclaimed.get(HealthTrait)?.current).toBeGreaterThan(0);
        dealDamage(authority, unclaimed, { amount: 1_000 });
        tick(night);
        tick(night);
        expect(readSiegeEntity(night).get(BoardTallyTrait)?.kills).toEqual({
            [readPlayerId(ada)]: 1,
        });
        expect(readSiege(night).kills).toBe(2);
    }, 60_000);

    it("counts a wave cleared among the waves held of a night lost in the gap after it", async () => {
        const { night } = await openWardNight(1);
        clearWave(night);
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => putOutFlame(step, readSiegeEntity(night), {}),
        );
        tick(night);
        expect(readSiege(night).stage).toBe(SiegeStage.Lost);
        expect(
            night.world.queryFirst(NightResultTrait)?.get(NightResultTrait)
                ?.wavesHeld,
        ).toBe(1);
    }, 60_000);

    it("names a listed player who left before the settlement without a hit, by the name the night's start met", async () => {
        const { night, players } = await openWardNight(2);
        const [, ben] = players;
        removePlayer(night.world, ben);
        tick(night);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => putOutFlame(step, readSiegeEntity(night), {}),
        );
        tick(night);
        expect(
            night.world
                .queryFirst(NightResultTrait)
                ?.get(NightResultTrait)
                ?.rows.map(({ account, name }) => [account, name]),
        ).toEqual([
            ["p0", "p0"],
            ["p1", "p1"],
        ]);
    }, 60_000);

    it("turns a defender back at its wall from the bell, through the bell's lead", async () => {
        const { night, players } = await openWardNight(1, undefined, {
            isInLead: true,
        });
        expect(readSiege(night).stage).toBe(SiegeStage.Ready);
        const character = characterOf(night, players[0]);
        const wall = radius(night) + arenaPastRim;
        place(night, character, wall + 2, 0);
        tick(night);
        expect(character.get(TransformTrait)?.position.x).toBeLessThanOrEqual(
            wall,
        );
    }, 60_000);

    it("keeps a player off the list out from the bell, through its lead", async () => {
        const { night } = await openWardNight(1, undefined, { isInLead: true });
        const stranger = joinPlayer(night, "stranger", 30, 0);
        tick(night);
        const character = characterOf(night, stranger);
        place(night, character, 15, 0);
        tick(night);
        expect(
            character.get(TransformTrait)?.position.x,
        ).toBeGreaterThanOrEqual(radius(night) + arenaPastRim);
    }, 60_000);

    it("lets a defender walk inside it freely", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        place(night, character, 15, 0);
        tick(night);
        expect(character.get(TransformTrait)?.position.x).toBeCloseTo(15, 1);
    }, 60_000);
});

describe("the light in a home night", () => {
    const health = (character: Entity) =>
        character.get(HealthTrait)?.current ?? Number.NaN;
    /** Steps `seconds` in half seconds, killing every creature that came
     *  out, so no bite moves `character`'s health. */
    const stepClear = (night: NightScene, seconds: number) => {
        for (let at = 0; at < seconds; at += 0.5) {
            for (const creature of living(night)) kill(night, creature);
            night.step(0.5);
        }
    };

    it("heals no defender in the column while the night is fought, and heals again once it ends", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        expect(readSiege(night).stage).toBe(SiegeStage.Wave);
        dealDamage(requireAuthority(night.world), character, { amount: 60 });
        stepClear(night, 10);
        expect(health(character)).toBe(40);

        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            {
                ...readSiege(night),
                stage: SiegeStage.Held,
            },
        );
        stepClear(night, 5);
        //  The light's 2 a second (src/deep/healing.ts): 10 in 5 s.
        expect(health(character)).toBeCloseTo(50, 0);
    }, 60_000);

    it("heals again in the column the moment the room's knob turns the heal back on", async () => {
        const { night, players } = await openWardNight(1);
        const character = characterOf(night, players[0]);
        dealDamage(requireAuthority(night.world), character, { amount: 60 });
        stepClear(night, 2);
        expect(health(character)).toBe(40);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => setNightKnobs(step, { lightHeal: NightLightHeal.Heals }),
        );
        stepClear(night, 5);
        expect(health(character)).toBeGreaterThan(48);
    }, 60_000);

    it("heals a player by a home with no night running while a neighbour's night is fought", async () => {
        const { night } = await openWardNight(1, [
            [0, 0],
            [-45, 0],
        ]);
        const [, next] = readLanternLights(night.world);
        expect(45 - next.radius).toBeGreaterThan(radius(night) + arenaPastRim);
        const neighbour = characterOf(
            night,
            joinPlayer(night, "neighbour", -45, 2),
        );
        dealDamage(requireAuthority(night.world), neighbour, { amount: 60 });
        stepClear(night, 5);
        expect(health(neighbour)).toBeCloseTo(50, 0);
    }, 60_000);
});
