// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    dealDamage,
    DownedTrait,
    findCharacter,
    HealthTrait,
    measureLength,
    readGameSeconds,
    readTickRate,
    requireAuthority,
    RespawnTrait,
    setTrait,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    setTraitForTest,
    type WritableEntity,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { deep } from "../../src/deep/deep.plugin";
import { knockoutSeconds } from "../../src/deep/knockout";
import { WardDeathTrait } from "../../src/deep/wardDeath";
import { benchCosts, Material } from "../../src/gathering/resources";
import { BenchItem } from "../../src/lantern/benchItem";
import { craftSeconds, readCraftQueue } from "../../src/lantern/craftQueue";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { gameValley } from "../../src/lantern/valley";
import { readActivityWindow } from "../../src/night/activity";
import { dawnSeconds } from "../../src/night/clock";
import {
    SiegeRosterTrait,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import {
    outsideRespawnHealth,
    outsideRespawnSeconds,
} from "../../src/night/table";
import { readPostSpot } from "../../src/pine/bell";
import { findPineBoss } from "../../src/pine/boss";
import { findPineSiege } from "../../src/pine/event";
import { PineFallTrait } from "../../src/pine/fight";
import {
    isBossKneeling,
    PineBossTrait,
    PineEnd,
    PineEventTrait,
} from "../../src/pine/eventTrait";
import {
    hasWindow,
    pineDarkRadius,
    pineRoadOrder,
    pineWard,
} from "../../src/pine/rules";
import { readYaw } from "../../src/pine/between";
import { readOutwardYaw } from "../../src/pine/locations";
import { readGroundHeight } from "../../src/night/ground";
import { readCargoBags } from "../../src/pvp/cargo";
import { DroppedBagTrait } from "../../src/pvp/traits";
import { openNight, type NightScene } from "../night/scene";
import { runPlayAction } from "./playAction";
import { joinPlayers } from "./pineScene";

//  A death at the Pine (M-8, B-08): a player who bleeds out in its fight
//  stands inside its ward after 10 s, at 50 health, with the bag whole,
//  and counts again on the next damage dealt or taken.

const creatures = createQuery(SiegeShadeTrait);
const tick = (night: NightScene) => night.step(1 / readTickRate(night.world));

/** The forest edge by day with the Pine's plaza, and Ada, the creator,
 *  carrying 12 sulfur, with the game's knockout wait. */
async function openPine() {
    const night = await openNight({
        second: dawnSeconds + 60,
        lanterns: [],
        pine: true,
        map: "forest-edge",
    });
    const spot = readPostSpot(night.world);
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(spot.x + 120, spot.y, spot.z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const writer = requireAuthority(night.world);
    setTrait(writer, character, RespawnTrait, { seconds: knockoutSeconds });
    const ada = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    setCreatorClaim(night.world, ada, true);
    addItem(writer, character, { item: Material.Sulfur, count: 12 });
    night.step(0.5);
    return { night, ada, character };
}

/** Stands Ada in the plaza and opens the Pine's first wave. */
async function openWave(night: NightScene) {
    await runPlayAction(night, "Place: the Pine's plaza");
    await runPlayAction(night, "Night: ring the Pine's bell now");
    await runPlayAction(night, "Night: the Pine's first wave now");
    expect(findPineSiege(night.world)?.get(PineEventTrait)?.end).toBe("");
}

/** Knocks `character` out where it stands. */
function knockOut(night: NightScene, character: Entity) {
    dealDamage(requireAuthority(night.world), character, { amount: 10_000 });
    night.step(0.5);
    expect(character.has(DownedTrait)).toBe(true);
}

function giveUp(night: NightScene, player: PlayerEntity) {
    writeCommand(requireAuthority(night.world), player, {
        command: deep.commands.giveUp,
        payload: {},
    });
    tick(night);
}

/** Steps tick by tick, at most `seconds`, until `character` stands. */
function standUp(night: NightScene, character: Entity, seconds: number) {
    const ticks = Math.ceil(seconds * readTickRate(night.world));
    for (let index = 0; index < ticks; index++) {
        if (!character.has(DownedTrait)) return;
        tick(night);
    }
    expect(character.has(DownedTrait)).toBe(false);
}

/** Metres from `character`'s feet to the Pine's event's anchor. */
function readFromPine(night: NightScene, character: Entity) {
    const at = findPineSiege(night.world)?.get(TransformTrait)?.position;
    const feet = character.get(TransformTrait)?.position;
    if (!at || !feet) throw new Error("No event or no character.");
    return measureLength(feet.x - at.x, feet.z - at.z);
}

it("jumps to each Pine stage, the Warden and its kneel from Play", async () => {
    const { night } = await openPine();
    await openWave(night);
    const siege = findPineSiege(night.world);
    expect(siege?.get(SiegeTrait)?.wave).toBe(1);

    await runPlayAction(night, "Night: the Pine's second wave now");
    expect(siege?.get(SiegeTrait)?.wave).toBe(2);
    await runPlayAction(night, "Night: the Pine's third wave now");
    expect(siege?.get(SiegeTrait)?.wave).toBe(3);
    await runPlayAction(night, "Night: the Pine's boss now");
    expect(siege?.get(PineEventTrait)?.bossArrivesAtSeconds).toBeGreaterThan(0);
    night.step(4);

    const boss = findPineBoss(night.world);
    if (!boss) throw new Error("The Warden did not arrive.");
    await runPlayAction(night, "Night: the Pine's boss at its next kneel");
    expect(boss.get(PineBossTrait)?.kneels).toBe(1);
    //  It kneels on through the last round's next wave.
    night.step(pineWard.gapSeconds.start + 1);
    expect(siege?.get(SiegeTrait)).toMatchObject({
        stage: SiegeStage.Wave,
        wave: 4,
    });
    expect(isBossKneeling(boss)).toBe(true);
}, 60_000);

describe("a death at the Pine", () => {
    it.each([
        {
            behaviour: "just left the dark",
            enters: true,
            wait: 0,
            isPineFall: true,
        },
        {
            behaviour: "left the dark over five seconds ago",
            enters: true,
            wait: 5.1,
            isPineFall: false,
        },
        {
            behaviour: "never entered the dark",
            enters: false,
            wait: 0,
            isPineFall: false,
        },
    ])(
        "judges a fall outside the dark after the player $behaviour",
        async ({ enters, wait, isPineFall }) => {
            const { night, ada, character } = await openPine();
            await openWave(night);
            const authority = requireAuthority(night.world);
            const at = character.get(TransformTrait)?.position;
            if (!at) throw new Error("No character.");
            const outside = {
                x: gameValley.pine.x + pineDarkRadius + 1,
                y: at.y,
                z: gameValley.pine.z,
            };
            if (enters) {
                teleport(authority, character, { position: outside });
                tick(night);
            } else {
                const [newcomer] = joinPlayers(night, ["newcomer"]);
                teleport(authority, newcomer.character, { position: outside });
                setTrait(authority, newcomer.character, RespawnTrait, {
                    seconds: knockoutSeconds,
                });
                addItem(authority, newcomer.character, {
                    item: Material.Sulfur,
                    count: 12,
                });
                knockOut(night, newcomer.character);
                expect(newcomer.character.has(PineFallTrait)).toBe(false);
                expect(readCargoBags(night.world)).toHaveLength(1);
                return;
            }
            if (wait > 0) night.step(wait);
            knockOut(night, character);
            expect(character.has(PineFallTrait)).toBe(isPineFall);
            expect(readCargoBags(night.world)).toHaveLength(isPineFall ? 0 : 1);
            giveUp(night, ada);
            standUp(night, character, outsideRespawnSeconds + 1);
            const stood: Entity = findCharacter(night.world, ada) ?? character;
            if (isPineFall) {
                expect(readFromPine(night, stood)).toBeCloseTo(20, 1);
                expect(stood.get(HealthTrait)?.current).toBeCloseTo(50, 0);
            } else {
                expect(stood.get(HealthTrait)?.current).toBe(
                    stood.get(HealthTrait)?.maximum,
                );
            }
        },
        60_000,
    );

    it.each([0, 1])(
        "judges a fall with cargo and a craft queue when the flame went out %i steps earlier",
        async (stepsEarlier) => {
            const { night, ada, character } = await openPine();
            await openWave(night);
            const siege = findPineSiege(night.world);
            if (!siege?.has(SiegeTrait)) throw new Error("No event.");
            const authority = requireAuthority(night.world);
            const wood = benchCosts[BenchItem.Bandage][Material.Wood] ?? 0;
            addItem(authority, character, {
                item: Material.Wood,
                count: 2 * wood,
            });
            writeCommand(authority, ada, {
                command: lanterns.commands.craft,
                payload: { item: BenchItem.Bandage, count: 2 },
            });
            night.step(0.25);
            expect(readCraftQueue(character).orders).toMatchObject([
                { item: BenchItem.Bandage, count: 2 },
            ]);
            setTrait(authority, siege, SiegeTrait, { flame: 0 });
            if (stepsEarlier) tick(night);
            dealDamage(authority, character, { amount: 10_000 });
            tick(night);

            const isPineFall = stepsEarlier === 0;
            expect(siege.get(PineEventTrait)?.end).toBe(PineEnd.Lost);
            expect(character.has(DownedTrait)).toBe(true);
            expect(character.has(PineFallTrait)).toBe(isPineFall);
            expect(readCargoBags(night.world)).toHaveLength(isPineFall ? 0 : 1);
            if (isPineFall) {
                expect(countItem(character, Material.Sulfur)).toBe(12);
                expect(character.has(DroppedBagTrait)).toBe(false);
                expect(readCraftQueue(character).orders).toMatchObject([
                    { item: BenchItem.Bandage, count: 2 },
                ]);
                const before = countItem(character, BenchItem.Bandage);
                night.step(craftSeconds[BenchItem.Bandage]);
                expect(countItem(character, BenchItem.Bandage)).toBe(
                    before + 1,
                );
                expect(readCraftQueue(character).orders).toMatchObject([
                    { item: BenchItem.Bandage, count: 1 },
                ]);
            } else {
                expect(readCraftQueue(character).orders).toHaveLength(0);
                expect(character.get(DroppedBagTrait)?.isQueueCancelled).toBe(
                    true,
                );
            }
            giveUp(night, ada);
            standUp(night, character, outsideRespawnSeconds + 1);
            const stood: Entity = findCharacter(night.world, ada) ?? character;
            if (isPineFall) {
                expect(readFromPine(night, stood)).toBeCloseTo(20, 1);
                expect(stood.get(HealthTrait)?.current).toBeCloseTo(50, 0);
            } else {
                expect(stood.get(HealthTrait)?.current).toBe(
                    stood.get(HealthTrait)?.maximum,
                );
            }
        },
        60_000,
    );

    it("keeps the bag whole and raises the player on the road 20 m from the tree at 50 health", async () => {
        const { night, ada, character } = await openPine();
        await openWave(night);
        expect(readFromPine(night, character)).toBeLessThan(pineDarkRadius);
        knockOut(night, character);
        expect(readCargoBags(night.world)).toHaveLength(0);
        expect(countItem(character, Material.Sulfur)).toBe(12);
        giveUp(night, ada);
        expect(character.has(WardDeathTrait)).toBe(true);
        night.step(outsideRespawnSeconds - 1);
        expect(character.has(DownedTrait)).toBe(true);
        standUp(night, character, 1.5);
        const stood: Entity = findCharacter(night.world, ada) ?? character;
        expect(stood.get(HealthTrait)?.current).toBeCloseTo(
            outsideRespawnHealth,
            0,
        );
        expect(readFromPine(night, stood)).toBeCloseTo(20, 1);
        const feet = stood.get(TransformTrait)?.position;
        const bearing = gameValley.roadBearings[0];
        expect(feet?.x).toBeCloseTo(
            gameValley.pine.x + 20 * Math.cos(bearing),
            1,
        );
        expect(feet?.z).toBeCloseTo(
            gameValley.pine.z + 20 * Math.sin(bearing),
            1,
        );
        expect(countItem(stood, Material.Sulfur)).toBe(12);
        //  The fall's mark goes with the stand, so the next fall
        //  anywhere is judged afresh.
        expect(stood.has(PineFallTrait)).toBe(false);
    }, 60_000);

    it("raises a player who fell down an open second road on that road, facing out down it", async () => {
        const { night, ada, character } = await openPine();
        await openWave(night);
        const siege = findPineSiege(night.world);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No event.");
        //  Two roads open, the first and the one opposite it.
        const authority = requireAuthority(night.world);
        setTrait(authority, siege, SiegeTrait, { ...record, lanes: 2 });
        const road = pineRoadOrder[1];
        const bearing = gameValley.roadBearings[road];
        const x = gameValley.pine.x + 30 * Math.cos(bearing);
        const z = gameValley.pine.z + 30 * Math.sin(bearing);
        teleport(authority, character, {
            position: { x, y: readGroundHeight(night.world, x, z), z },
        });
        knockOut(night, character);
        giveUp(night, ada);
        night.step(outsideRespawnSeconds - 1);
        standUp(night, character, 1.5);
        const stood: Entity = findCharacter(night.world, ada) ?? character;
        const feet = stood.get(TransformTrait)?.position;
        expect(feet?.x).toBeCloseTo(
            gameValley.pine.x + 20 * Math.cos(bearing),
            1,
        );
        expect(feet?.z).toBeCloseTo(
            gameValley.pine.z + 20 * Math.sin(bearing),
            1,
        );
        const rotation = stood.get(TransformTrait)?.rotation;
        if (!rotation) throw new Error("No facing.");
        expect(readYaw(rotation)).toBeCloseTo(readOutwardYaw(bearing), 2);
    }, 60_000);

    it("keeps the fall at the Pine through the event's end, whether it ends before the bleed-out or during the 10 s", async () => {
        for (const endBeforeGiveUp of [true, false]) {
            const { night, ada, character } = await openPine();
            await openWave(night);
            knockOut(night, character);
            if (endBeforeGiveUp)
                await runPlayAction(night, "Night: the Pine's event held now");
            giveUp(night, ada);
            if (!endBeforeGiveUp)
                await runPlayAction(night, "Night: the Pine's event held now");
            expect(character.has(WardDeathTrait), `${endBeforeGiveUp}`).toBe(
                true,
            );
            standUp(night, character, outsideRespawnSeconds + 1);
            const stood: Entity = findCharacter(night.world, ada) ?? character;
            expect(stood.get(HealthTrait)?.current).toBeCloseTo(
                outsideRespawnHealth,
                0,
            );
            expect(readFromPine(night, stood)).toBeCloseTo(20, 1);
        }
    }, 90_000);

    it("counts the player again on the next damage a Pine creature deals them", async () => {
        const { night, character } = await openPine();
        await openWave(night);
        const siege = findPineSiege(night.world);
        const roster = siege?.get(SiegeRosterTrait);
        const pine = siege?.get(PineEventTrait);
        if (!siege || !roster || !pine) throw new Error("No event.");
        //  Nothing marked: as a player back from a death counts for
        //  nothing until they fight again.
        const activity = { ...roster.activity };
        delete activity.ada;
        setTraitForTest(siege as WritableEntity, SiegeRosterTrait, {
            activity,
            staker: roster.staker,
        });
        const creature = night.world
            .query(creatures)
            .find((each) => each.get(SiegeShadeTrait)?.siege === siege);
        if (!creature) throw new Error("No creature came out.");
        //  Out past the ward, where a creature's hit lands.
        const at = siege.get(TransformTrait)?.position;
        if (!at) throw new Error("No anchor.");
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) =>
                teleport(step, character, {
                    position: { x: at.x + 40, y: at.y, z: at.z },
                }),
        );
        tick(night);
        //  A hit that takes no health counts nobody.
        dealDamage(requireAuthority(night.world), character, {
            amount: 0,
            source: creature,
        });
        tick(night);
        expect(siege.get(SiegeRosterTrait)?.activity.ada).toBeUndefined();
        expect(
            dealDamage(requireAuthority(night.world), character, {
                amount: 1,
                source: creature,
            }),
        ).toBeNull();
        tick(night);
        const window = readActivityWindow(
            pine.firstWaveAtSeconds,
            readGameSeconds(night.world),
        );
        const marked = siege.get(SiegeRosterTrait)?.activity.ada?.waves ?? 0;
        expect(hasWindow(marked, window)).toBe(true);
    }, 60_000);

    it("drops the cargo and stands the player whole as a knockout always did, with no event running", async () => {
        const { night, ada, character } = await openPine();
        await runPlayAction(night, "Place: the Pine's plaza");
        knockOut(night, character);
        expect(readCargoBags(night.world)).toHaveLength(1);
        giveUp(night, ada);
        expect(character.has(WardDeathTrait)).toBe(false);
        const stood: Entity = findCharacter(night.world, ada) ?? character;
        expect(stood.get(HealthTrait)?.current).toBe(
            stood.get(HealthTrait)?.maximum,
        );
        expect(night.world.query(creatures)).toHaveLength(0);
        expect(findPineSiege(night.world)).toBeUndefined();
    }, 60_000);
});
