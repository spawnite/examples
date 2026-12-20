// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    addTrait,
    CharacterTrait,
    CommandStatus,
    createQuery,
    dealDamage,
    DownedTrait,
    findCharacter,
    holdInput,
    measureLength,
    requireAuthority,
    readUnixSeconds,
    setTrait,
    teleport,
    TransformTrait,
    type Entity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    readWritableWorld,
    runStepForTest,
    WorldRole,
} from "@spawnite/engine/testing";
import { WeaponId } from "../../src/weapons/arms";
import {
    clearCombatMark,
    combatMarkSave,
    combatMarkSeconds,
    CombatMarkTrait,
    holdMarkedOutsideLight,
    noteMarkedStarts,
    readCombatMarkSeconds,
} from "../../src/pvp/mark";
import { LanternTrait } from "../../src/lantern/lantern";
import { keeperSpeeds } from "../../src/movement/speeds";
import { openDeep, start, type DeepScene } from "../deep/scene";
import { readLanternLights } from "../../src/night/lanterns";
import { openNight } from "../night/scene";
import { joinPlayer, tick } from "../night/wardNight";

//  The holds below are placed on a level-1 light 12 m round, and the
//  crossing of two such rims. They test the mark's hold at a rim, which no
//  light's size changes, so the level-1 light stays 12 m here.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  A walk on the meadow takes seconds on a loaded machine.
const timeout = 60_000;

//  The combat mark on the knockout's meadow: 30 s on both players of a
//  landing hit, started again by each, kept in the player's record in the
//  world, and a hold that keeps a marked character out of every claim's
//  light. The wedge is a stand-in, every x from `wedgeStartX`, and past
//  the home line every x from `-wedgeStartX`, as the rule's own cases have
//  it.
const { wedgeStartX } = vi.hoisted(() => ({ wedgeStartX: 20 }));
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { x: number }) => at.x >= wedgeStartX,
    isPastHomeLine: (at: { x: number }) => at.x >= -wedgeStartX,
}));

/** `from`'s revolver hit on `to`, a step taken. */
function shoot(deepScene: DeepScene, from: Entity, to: Entity) {
    const refusal = dealDamage(requireAuthority(deepScene.world), to, {
        amount: 20,
        source: from,
        weapon: WeaponId.Revolver,
    });
    deepScene.step(0.1);
    return refusal;
}

/** Ada and Bo in the wedge's dark, and a lantern at (40, 25) whose
 *  level-1 light reaches 12 m round it. */
async function openDuel() {
    const deepScene = await openDeep();
    const ada = deepScene.join("ada", 30, 0);
    const bo = deepScene.join("bo", 36, 0);
    deepScene.plant(40, 25, "cy");
    return { deepScene, ada, bo };
}

/** Metres from `character`'s feet to the lantern at (40, 25). */
function readFromLantern(character: Entity) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("The character has no place.");
    return measureLength(feet.x - 40, feet.z - 25);
}

describe("the combat mark", () => {
    it(
        "skips walker queries when the mark or start set is empty",
        async () => {
            const { deepScene, ada, bo } = await openDuel();
            const world = readWritableWorld(deepScene.world);
            const countWalks = (starts: number, holds: number) => {
                runStepForTest(world, (step) => {
                    const beforeMove = vi.fn(step.readEachPredicted);
                    const afterMove = vi.fn(step.updateEachPredicted);
                    const counted: PredictedStep = Object.create(step, {
                        readEachPredicted: { value: beforeMove },
                        updateEachPredicted: { value: afterMove },
                    });
                    noteMarkedStarts(counted);
                    holdMarkedOutsideLight(counted);
                    expect(beforeMove).toHaveBeenCalledTimes(starts);
                    expect(afterMove).toHaveBeenCalledTimes(holds);
                });
            };
            countWalks(0, 0);
            shoot(deepScene, ada.character, bo.character);
            countWalks(1, 1);

            const writer = requireAuthority(world);
            clearCombatMark(writer, ada.player);
            clearCombatMark(writer, bo.player);
            countWalks(0, 0);

            deepScene.knockOut(ada.character);
            expect(ada.character.has(DownedTrait)).toBe(true);
            addTrait(requireAuthority(world), ada.player, CombatMarkTrait, {
                untilSeconds: readUnixSeconds(world) + combatMarkSeconds,
            });
            countWalks(1, 0);
        },
        timeout,
    );

    it.each([
        { isMarked: false, expected: -0.5 },
        { isMarked: true, expected: 0.02 },
    ])(
        "holds the same crossing on the room and the page when marked is $isMarked",
        async ({ isMarked, expected }) => {
            const night = await openNight({
                second: 300,
                lanterns: [[0, 0]],
                role: WorldRole.Room,
            });
            const [light] = readLanternLights(night.world);
            const player = joinPlayer(night, "Ada", light.radius + 0.5);
            tick(night);
            const character = findCharacter(night.world, player);
            if (!character) throw new Error("Ada has no character.");
            if (isMarked)
                addTrait(
                    requireAuthority(night.world),
                    player,
                    CombatMarkTrait,
                    {
                        untilSeconds:
                            readUnixSeconds(night.world) + combatMarkSeconds,
                    },
                );
            const page = await night.joinPage({ player });
            page.receive();
            const pageCharacter = page.findPageEntity(character);
            if (!pageCharacter) throw new Error("Ada's page has no character.");
            const characters = createQuery(CharacterTrait);
            const cross = (world: World, target: Entity) => {
                runStepForTest(readWritableWorld(world), (step) => {
                    noteMarkedStarts(step);
                    step.readEachPredicted(characters, (_, walker) => {
                        if (walker !== target) return;
                        const feet = walker.get(TransformTrait)?.position;
                        if (!feet) throw new Error("Ada has no position.");
                        teleport(step, walker, {
                            position: {
                                x: light.radius - 0.5,
                                y: feet.y,
                                z: 0,
                            },
                        });
                    });
                    holdMarkedOutsideLight(step);
                });
                return target.get(TransformTrait)?.position.x;
            };
            const inRoom = cross(night.world, character);
            const onPage = cross(page.world, pageCharacter);
            expect(inRoom).toBeCloseTo(light.radius + expected, 3);
            expect(onPage).toBe(inRoom);
        },
        timeout,
    );

    it("marks the dealer and the player hit, each for 30 s", async () => {
        const { deepScene, ada, bo } = await openDuel();
        expect(combatMarkSeconds).toBe(30);
        expect(shoot(deepScene, ada.character, bo.character)).toBeNull();
        expect(readCombatMarkSeconds(deepScene.world, ada.player)).toBeCloseTo(
            30,
            0,
        );
        expect(readCombatMarkSeconds(deepScene.world, bo.player)).toBeCloseTo(
            30,
            0,
        );
    });

    it("starts both marks again on each landing hit, whoever deals it", async () => {
        const { deepScene, ada, bo } = await openDuel();
        shoot(deepScene, ada.character, bo.character);
        deepScene.jumpUnix(10);
        expect(readCombatMarkSeconds(deepScene.world, ada.player)).toBeCloseTo(
            20,
            0,
        );
        shoot(deepScene, bo.character, ada.character);
        expect(readCombatMarkSeconds(deepScene.world, bo.player)).toBeCloseTo(
            30,
            0,
        );
        expect(readCombatMarkSeconds(deepScene.world, ada.player)).toBeCloseTo(
            30,
            0,
        );
    });

    it("starts no timer of its own as a player crosses out of the zone or back in", async () => {
        const { deepScene, ada, bo } = await openDuel();
        shoot(deepScene, ada.character, bo.character);
        //  Bo out into the dark, then back into the zone, while Ada stands:
        //  his mark runs down beside hers, neither started again nor
        //  stopped.
        deepScene.jumpUnix(5);
        deepScene.moveTo(bo.character, 0, 0);
        deepScene.jumpUnix(5);
        deepScene.moveTo(bo.character, 36, 0);
        const left = readCombatMarkSeconds(deepScene.world, bo.player);
        expect(left).toBeCloseTo(
            readCombatMarkSeconds(deepScene.world, ada.player),
            3,
        );
        expect(left).toBeLessThan(20);
        expect(left).toBeGreaterThan(18);
    });

    it("marks nobody for a hit the rule refused", async () => {
        const { deepScene, ada, bo } = await openDuel();
        deepScene.moveTo(bo.character, 40, 20);
        expect(shoot(deepScene, ada.character, bo.character)).not.toBeNull();
        expect(readCombatMarkSeconds(deepScene.world, ada.player)).toBe(0);
    });

    it("clears after 30 s", { timeout }, async () => {
        const { deepScene, ada, bo } = await openDuel();
        shoot(deepScene, ada.character, bo.character);
        //  The mark is a Unix deadline, so the clock jumps rather than
        //  stepping the world through it.
        deepScene.jumpUnix(combatMarkSeconds - 1);
        expect(
            readCombatMarkSeconds(deepScene.world, ada.player),
        ).toBeGreaterThan(0);
        deepScene.jumpUnix(2);
        expect(readCombatMarkSeconds(deepScene.world, ada.player)).toBe(0);
        expect(ada.player.has(CombatMarkTrait)).toBe(false);
    });

    it("keeps the mark through a touch that gets the player up, and clears it as the player stands at home", async () => {
        const { deepScene, ada, bo } = await openDuel();
        shoot(deepScene, ada.character, bo.character);
        const knockOut = () => {
            dealDamage(requireAuthority(deepScene.world), ada.character, {
                amount: 100,
            });
            deepScene.step(0.1);
        };
        knockOut();
        //  Bo's touch gets her up where she lies, marked still.
        deepScene.moveTo(bo.character, 30, 1);
        expect(deepScene.ask(bo.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(
            readCombatMarkSeconds(deepScene.world, ada.player),
        ).toBeGreaterThan(0);
        //  Down again, she gives up and stands at home, unmarked.
        knockOut();
        expect(deepScene.ask(ada.player, "giveUp")?.status).toBe(
            CommandStatus.Accepted,
        );
        deepScene.step(0.5);
        expect(ada.character.has(DownedTrait)).toBe(false);
        expect(readCombatMarkSeconds(deepScene.world, ada.player)).toBe(0);
    });

    it("is kept in the player's record in the world, a restore past its end brings none back, and none outlasts 30 s", async () => {
        const { deepScene, ada, bo } = await openDuel();
        shoot(deepScene, ada.character, bo.character);
        const context = {
            world: deepScene.world,
            player: ada.player,
            target: ada.player,
        };
        const saved = combatMarkSave.read(context as never);
        expect(saved).toEqual(ada.player.get(CombatMarkTrait));
        expect(saved.untilSeconds).toBeGreaterThan(start + combatMarkSeconds);
        //  Bo's record restored with Ada's mark, then one already over.
        const writer = requireAuthority(deepScene.world);
        const restore = { ...context, player: bo.player, writer };
        combatMarkSave.restore(restore as never, saved);
        expect(readCombatMarkSeconds(deepScene.world, bo.player)).toBeCloseTo(
            readCombatMarkSeconds(deepScene.world, ada.player),
            1,
        );
        const fresh = await openDuel();
        combatMarkSave.restore(
            {
                world: fresh.deepScene.world,
                player: fresh.ada.player,
                target: fresh.ada.player,
                writer: requireAuthority(fresh.deepScene.world),
            } as never,
            { untilSeconds: start - 1 },
        );
        expect(fresh.ada.player.has(CombatMarkTrait)).toBe(false);
        //  A record that ends hours ahead, from a skewed clock or a bad
        //  write, comes back as 30 s at most.
        combatMarkSave.restore(
            {
                world: fresh.deepScene.world,
                player: fresh.ada.player,
                target: fresh.ada.player,
                writer: requireAuthority(fresh.deepScene.world),
            } as never,
            { untilSeconds: start + 3_600 },
        );
        expect(
            readCombatMarkSeconds(fresh.deepScene.world, fresh.ada.player),
        ).toBeLessThanOrEqual(combatMarkSeconds);
        expect(
            readCombatMarkSeconds(fresh.deepScene.world, fresh.ada.player),
        ).toBeGreaterThan(combatMarkSeconds - 5);
    });
});

describe("the hold outside the light", () => {
    /** Holds the local player's move toward `to` for `seconds`, from where
     *  `character` stands, and answers the least clearance the character's
     *  feet kept from the level-1 lights round `lights` at the end of a
     *  step: below 0 inside one. */
    function walkToward(
        deepScene: DeepScene,
        character: Entity,
        to: { x: number; z: number },
        seconds: number,
        lights: readonly (readonly [number, number])[] = [[40, 25]],
    ) {
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("The character has no place.");
        const across = to.x - feet.x;
        const along = to.z - feet.z;
        const length = Math.hypot(across, along);
        holdInput(deepScene, characters.inputs.move, {
            x: across / length,
            y: -along / length,
        });
        let clearance = Infinity;
        for (let walked = 0; walked < seconds; walked += 0.1) {
            deepScene.step(0.1);
            const at = character.get(TransformTrait)?.position;
            if (!at) throw new Error("The character has no place.");
            for (const [x, z] of lights)
                clearance = Math.min(
                    clearance,
                    measureLength(at.x - x, at.z - z) - 12,
                );
        }
        holdInput(deepScene, characters.inputs.move, { x: 0, y: 0 });
        return clearance;
    }

    const lantern = { x: 40, z: 25 };

    /** Seconds of the keeper's jog that carry `character` from where it
     *  stands 3 m past the 12 m rim of the light at `to`, with a second to
     *  get up to speed. */
    function secondsPastRim(character: Entity, to: { x: number; z: number }) {
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("The character has no place.");
        return (
            (measureLength(feet.x - to.x, feet.z - to.z) - 12 + 3) /
                keeperSpeeds.jog +
            1
        );
    }

    it(
        "keeps a marked character at the light's rim, and lets an unmarked one walk in",
        { timeout },
        async () => {
            const { deepScene, ada, bo } = await openDuel();
            //  The local player is the first to join: Ada.
            expect(findCharacter(deepScene.world, ada.player)).toBe(
                ada.character,
            );
            shoot(deepScene, ada.character, bo.character);
            //  Never inside the level-1 light's 12 m, and held at its rim.
            expect(
                walkToward(deepScene, ada.character, lantern, 8),
            ).toBeGreaterThanOrEqual(0);
            expect(readFromLantern(ada.character)).toBeLessThan(12.5);
            //  The mark over, the light takes her in.
            deepScene.jumpUnix(combatMarkSeconds);
            expect(
                walkToward(deepScene, ada.character, lantern, 3),
            ).toBeLessThan(0);
        },
    );

    it(
        "lets a marked character held at the rim still jump and fall there",
        { timeout },
        async () => {
            const { deepScene, ada, bo } = await openDuel();
            shoot(deepScene, ada.character, bo.character);
            //  Held where the two rims cross, pressing in.
            deepScene.plant(52, 25, "cy");
            deepScene.moveTo(ada.character, 46, 8);
            walkToward(deepScene, ada.character, { x: 46, z: 25 }, 4, [
                [40, 25],
                [52, 25],
            ]);
            //  Arrived where the two rims cross, so the jump is made there.
            const held = ada.character.get(TransformTrait)?.position;
            expect(held?.x).toBeCloseTo(46, 0);
            expect(held?.z).toBeCloseTo(14.6, 0);
            const rest = ada.character.get(TransformTrait)?.position.y ?? 0;
            holdInput(deepScene, characters.inputs.move, { x: 0, y: -1 });
            holdInput(deepScene, characters.inputs.jump, true);
            let highest = rest;
            for (let tick = 0; tick < 20; tick++) {
                deepScene.step(0.05);
                if (tick === 1)
                    holdInput(deepScene, characters.inputs.jump, false);
                highest = Math.max(
                    highest,
                    ada.character.get(TransformTrait)?.position.y ?? rest,
                );
            }
            holdInput(deepScene, characters.inputs.move, { x: 0, y: 0 });
            //  A whole jump's rise, not one tick's.
            expect(highest - rest).toBeGreaterThan(0.5);
        },
    );

    it(
        "keeps a marked character out of two lights that overlap, at the gap between them",
        { timeout },
        async () => {
            const { deepScene, ada, bo } = await openDuel();
            //  A second light 12 m east of the first: the two overlap.
            deepScene.plant(52, 25, "cy");
            shoot(deepScene, ada.character, bo.character);
            //  Below where the two rims cross, at (46, 14.6), walking
            //  straight at the overlap.
            deepScene.moveTo(ada.character, 46, 8);
            const lights = [
                [40, 25],
                [52, 25],
            ] as const;
            expect(
                walkToward(
                    deepScene,
                    ada.character,
                    { x: 46, z: 25 },
                    8,
                    lights,
                ),
            ).toBeGreaterThanOrEqual(0);
            //  Held where the two rims cross, the nearest unlit ground.
            const feet = ada.character.get(TransformTrait)?.position;
            expect(feet?.x).toBeCloseTo(46, 0);
            expect(feet?.z).toBeCloseTo(14.6, 0);
        },
    );

    it("leaves a marked character where a lantern lit beside it, since it crossed nothing", async () => {
        const { deepScene, ada, bo } = await openDuel();
        shoot(deepScene, ada.character, bo.character);
        const dark = deepScene.plant(30, 8, "ada", { isLit: false });
        deepScene.step(0.5);
        setTrait(
            requireAuthority(readWritableWorld(deepScene.world)),
            dark,
            LanternTrait,
            { emptyAtSeconds: start + 86_400 },
        );
        deepScene.step(0.5);
        const feet = ada.character.get(TransformTrait)?.position;
        expect(feet && measureLength(feet.x - 30, feet.z - 8)).toBeLessThan(12);
    });

    it(
        "holds the player hit at the rim too, never firing back, until the mark clears",
        { timeout },
        async () => {
            const { deepScene, ada, bo } = await openDuel();
            //  Bo shoots; Ada, the local player, is hit and marked too.
            shoot(deepScene, bo.character, ada.character);
            expect(
                walkToward(
                    deepScene,
                    ada.character,
                    lantern,
                    secondsPastRim(ada.character, lantern),
                ),
            ).toBeGreaterThanOrEqual(0);
            deepScene.jumpUnix(combatMarkSeconds);
            expect(
                walkToward(deepScene, ada.character, lantern, 3),
            ).toBeLessThan(0);
            //  In the light, she cannot be hit.
            expect(
                shoot(deepScene, bo.character, ada.character),
            ).not.toBeNull();
        },
    );
});
