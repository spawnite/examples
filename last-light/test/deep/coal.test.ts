// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    addTrait,
    dealDamage,
    editList,
    HealthTrait,
    InteractTrait,
    readTickRate,
    requireAuthority,
    spawn,
    TargetableTrait,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, countItem, InventoryTrait } from "@spawnite/engine/inventory";
import {
    pressInteract,
    readHeldEvents,
    readWritableWorld,
    runAuthoritativeSystemForTest,
    setHeldWorld,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import {
    emberCoalSeconds,
    EmberCoalTrait,
    readEmberCoals,
    spawnEmberCoal,
} from "../../src/deep/coal";
import { EmberCoalPendingTrait } from "../../src/deep/traits";
import { shadeDeathSeconds } from "../../src/creatures/shadeHits";
import {
    GatherRefusal,
    GatherTrait,
    ItemsTakenEvent,
    TakeSource,
} from "../../src/gathering/gather";
import {
    Material,
    materialStack,
    readMaterialStack,
} from "../../src/gathering/resources";
import {
    createShadeTraits,
    readShadeScale,
    ShadeBandTrait,
    ShadeKind,
} from "../../src/night/shades";
import { SiegeShadeTrait } from "../../src/night/siege";
import { Band } from "../../src/gathering/bands";
import { readDeepCell, spawnDeepShade } from "../../src/deep/population";
import { isInPvpZone } from "../../src/pvp/zone";
import { pastLine, wedgeMiddleDegrees } from "../pastLine";
import { openDeep, start, type DeepScene } from "./scene";

//  The ember coal on the knockout's meadow: what a shade's death in the
//  Deep lays, how much ember it holds where player damage is off and on,
//  for how long, and the E that takes it.

/** A shade of `kind` standing at `x`, `z`, with a band-1 shade's health. */
function spawnShade(
    deepScene: DeepScene,
    kind: ShadeKind,
    at: { x: number; z: number },
) {
    return spawn(requireAuthority(deepScene.world), {
        position: [at.x, 0, at.z],
        scale: readShadeScale(kind),
        traits: [
            ...createShadeTraits(kind, null),
            HealthTrait({ current: 30, maximum: 30 }),
            TargetableTrait,
        ],
    });
}

/** Takes `shade`'s whole health, as a shot does, and steps past the
 *  reap and the body's unravel, so its coal stands. */
function kill(deepScene: DeepScene, shade: Entity) {
    dealDamage(requireAuthority(deepScene.world), shade, { amount: 1000 });
    deepScene.step(shadeDeathSeconds + 0.1);
}

/** One tick of `deepScene`'s room. */
function readTickSeconds(deepScene: DeepScene) {
    return 1 / readTickRate(deepScene.world);
}

/** The ember each coal the world holds keeps, smallest first. */
function readCoalCounts(deepScene: DeepScene) {
    return readEmberCoals(deepScene.world)
        .map((coal) => coal.get(EmberCoalTrait)?.count ?? 0)
        .sort((a, b) => a - b);
}

/** Kills one shade of each kind that carries ember at `at`, and answers
 *  the coals' counts, smallest first. */
function killOneOfEach(deepScene: DeepScene, at: { x: number; z: number }) {
    for (const kind of [ShadeKind.Shade, ShadeKind.Caster, ShadeKind.Breaker])
        kill(deepScene, spawnShade(deepScene, kind, at));
    return readCoalCounts(deepScene);
}

/** A coal of `count` ember at `character`'s feet, with its whole time. */
function layCoalAt(deepScene: DeepScene, character: Entity, count: number) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("The character stands nowhere.");
    return spawnEmberCoal(requireAuthority(deepScene.world), {
        position: { x: feet.x + 0.5, y: feet.y, z: feet.z },
        count,
        expiresAtSeconds: start + emberCoalSeconds,
    });
}

/** `character`'s press of E on `coal`, and a step for the room to take
 *  it, with each take the room announced meanwhile. */
function press(deepScene: DeepScene, character: Entity, coal: Entity) {
    pressInteract(readWritableWorld(deepScene.world), character, coal);
    const heard: {
        item: string;
        count: number;
        by: unknown;
        source: string;
    }[] = [];
    //  Tick by tick, as the world lets an event go two steps on.
    for (let tick = 0; tick < 6; tick++) {
        deepScene.step(readTickSeconds(deepScene));
        for (const { item, count, by, source } of readHeldEvents(
            deepScene.world,
            ItemsTakenEvent,
            { entity: coal },
        ))
            heard.push({ item, count, by, source });
    }
    return heard;
}

/** Fills every free slot of `character`'s bag with ore, and leaves room
 *  for `room` ember on one ember stack. */
function fillBag(deepScene: DeepScene, character: Entity, room: number) {
    const writer = requireAuthority(deepScene.world);
    addItem(writer, character, {
        item: Material.Ember,
        count: materialStack - room,
    });
    const stacks = character.get(InventoryTrait)?.stacks ?? [];
    for (let slot = 0; slot < stacks.length; slot++)
        if (!stacks[slot])
            editList(writer, character, InventoryTrait.fields.stacks).set(
                slot,
                { item: Material.Ore, count: readMaterialStack(Material.Ore) },
            );
}

/** A spot on the map, by its two ground axes. */
type Point = { x: number; z: number };

const outsideWedge = pastLine(270, 30);
const inWedge = pastLine(wedgeMiddleDegrees, 30);

describe("the ember coal", () => {
    it("lays a coal where a shade dies in the Deep, a shade 1, a caster 3 and a breaker 5, for fifteen minutes", async () => {
        const deepScene = await openDeep();
        expect(isInPvpZone(outsideWedge)).toBe(false);
        const breaker = spawnShade(deepScene, ShadeKind.Breaker, outsideWedge);
        kill(deepScene, breaker);
        const [coal] = readEmberCoals(deepScene.world);
        expect(coal.get(EmberCoalTrait)?.count).toBe(5);
        //  The design's fifteen minutes, from the step it died.
        const expiresAt = coal.get(EmberCoalTrait)?.expiresAtSeconds ?? 0;
        expect(expiresAt).toBeGreaterThanOrEqual(start + 900);
        expect(expiresAt).toBeLessThan(start + 902);
        const at = coal.get(TransformTrait)?.position;
        expect(at?.x).toBeCloseTo(outsideWedge.x, 3);
        expect(at?.z).toBeCloseTo(outsideWedge.z, 3);
        //  E takes it.
        expect(coal.get(InteractTrait)?.prompt).toBe("Take the ember");

        expect(killOneOfEach(deepScene, outsideWedge)).toEqual([1, 3, 5, 5]);
    });

    it("pays a coal by the ring the shade spawned in: a ring-3 common 3 and a ring-2 heavy 10", async () => {
        const deepScene = await openDeep();
        const common = spawnShade(deepScene, ShadeKind.Shade, outsideWedge);
        addTrait(requireAuthority(deepScene.world), common, ShadeBandTrait, {
            band: 3,
        });
        kill(deepScene, common);
        const heavy = spawnShade(deepScene, ShadeKind.Breaker, outsideWedge);
        addTrait(requireAuthority(deepScene.world), heavy, ShadeBandTrait, {
            band: 2,
        });
        kill(deepScene, heavy);
        expect(readCoalCounts(deepScene)).toEqual([3, 10]);
    });

    it("lays none for a watcher, which carries none, or for a siege's creature, whose ember heals the flame", async () => {
        const deepScene = await openDeep();
        kill(deepScene, spawnShade(deepScene, ShadeKind.Watcher, outsideWedge));
        const creature = spawnShade(deepScene, ShadeKind.Breaker, outsideWedge);
        addTrait(requireAuthority(deepScene.world), creature, SiegeShadeTrait);
        kill(deepScene, creature);
        expect(readEmberCoals(deepScene.world)).toHaveLength(0);
    });

    it("holds the PvP yield, 2.5 times, in the zone, and the plain count outside it, in a world made in PvP mode too", async () => {
        const wedge = await openDeep();
        expect(isInPvpZone(inWedge)).toBe(true);
        const [shade, caster, breaker] = killOneOfEach(wedge, inWedge);
        //  2.5, 7.5 and 12.5, the half rounded up or down by the draw.
        expect([2, 3]).toContain(shade);
        expect([7, 8]).toContain(caster);
        expect([12, 13]).toContain(breaker);

        const pvpWorld = await openDeep();
        setHeldWorld(readWritableWorld(pvpWorld.world), {
            settings: { mode: "pvp" },
        });
        //  A world made in PvP mode plays as every world: outside the
        //  wedge player damage is off, and the yield is the plain count.
        expect(isInPvpZone(outsideWedge)).toBe(false);
        expect(killOneOfEach(pvpWorld, outsideWedge)).toEqual([1, 3, 5]);

        const plain = await openDeep();
        expect(killOneOfEach(plain, outsideWedge)).toEqual([1, 3, 5]);
    });

    it("scales a coal by where its shade spawned, so a pull across the zone's line neither adds nor drops the 2.5", async () => {
        //  A heavy of depth 1, 5 embers, 12 or 13 from the zone.
        const pull = async (from: Point, to: Point) => {
            const deepScene = await openDeep();
            const shade = spawnDeepShade(requireAuthority(deepScene.world), {
                kind: ShadeKind.Breaker,
                band: Band.First,
                cell: readDeepCell(from.x, from.z),
                at: { x: from.x, y: 0, z: from.z },
            });
            runAuthoritativeSystemForTest(
                {
                    world: deepScene.world,
                    step: () => deepScene.step(readTickSeconds(deepScene)),
                },
                (step) =>
                    teleport(step, shade, {
                        position: { x: to.x, y: 0, z: to.z },
                    }),
            );
            kill(deepScene, shade);
            return readCoalCounts(deepScene);
        };
        expect(await pull(outsideWedge, inWedge)).toEqual([5]);
        const [pulledOut] = await pull(inWedge, outsideWedge);
        expect([12, 13]).toContain(pulledOut);
    });

    it("keeps the coal until its fifteen minutes end, then takes it away", async () => {
        const deepScene = await openDeep();
        kill(deepScene, spawnShade(deepScene, ShadeKind.Shade, outsideWedge));
        const [coal] = readEmberCoals(deepScene.world);
        const expiresAt = coal.get(EmberCoalTrait)?.expiresAtSeconds ?? 0;
        const writable = readWritableWorld(deepScene.world);
        setUnixSeconds(writable, expiresAt - 1);
        deepScene.step(0.5);
        expect(readEmberCoals(deepScene.world)).toHaveLength(1);
        setUnixSeconds(writable, expiresAt + 0.1);
        deepScene.step(0.1);
        expect(readEmberCoals(deepScene.world)).toHaveLength(0);
    });

    it("puts the coal's ember in the bag of any player who presses E on it, and takes the coal away", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 20, 0);
        const cy = deepScene.join("cy", 20, 10);
        const first = layCoalAt(deepScene, ada.character, 5);
        press(deepScene, ada.character, first);
        expect(countItem(ada.character, Material.Ember)).toBe(5);
        expect(first.isAlive()).toBe(false);
        //  Anyone takes one: no owner, no group.
        const second = layCoalAt(deepScene, cy.character, 3);
        press(deepScene, cy.character, second);
        expect(countItem(cy.character, Material.Ember)).toBe(3);
        expect(readEmberCoals(deepScene.world)).toHaveLength(0);
    });

    it("takes as much as the bag has room for and leaves the rest glowing, and shows a full bag", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 20, 0);
        fillBag(deepScene, character, 2);
        const coal = layCoalAt(deepScene, character, 5);
        press(deepScene, character, coal);
        expect(countItem(character, Material.Ember)).toBe(materialStack);
        expect(coal.get(EmberCoalTrait)?.count).toBe(3);

        press(deepScene, character, coal);
        expect(coal.get(EmberCoalTrait)?.count).toBe(3);
        expect(character.get(GatherTrait)?.refusal).toBe(GatherRefusal.BagFull);
    });

    it("takes nothing from a coal whose fifteen minutes ended before the step that takes it away", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 20, 0);
        const coal = layCoalAt(deepScene, character, 5);
        setUnixSeconds(
            readWritableWorld(deepScene.world),
            start + emberCoalSeconds,
        );
        press(deepScene, character, coal);
        expect(countItem(character, Material.Ember)).toBe(0);
    });

    it("lays the coal as the shade dies, held from sight and from the press until its body has unravelled, then stands it", async () => {
        const deepScene = await openDeep();
        const shade = spawnShade(deepScene, ShadeKind.Caster, outsideWedge);
        dealDamage(requireAuthority(deepScene.world), shade, { amount: 1000 });
        deepScene.step(readTickSeconds(deepScene) * 2);
        //  The world's record keeps it from the death, so a restart in the
        //  unravel brings it back.
        const [coal] = readEmberCoals(deepScene.world);
        expect(coal.get(EmberCoalTrait)?.count).toBe(3);
        expect(coal.has(EmberCoalPendingTrait)).toBe(true);
        expect(coal.has(InteractTrait)).toBe(false);
        //  Still held a tick before the body's end.
        deepScene.step(shadeDeathSeconds - readTickSeconds(deepScene) * 4);
        expect(coal.has(EmberCoalPendingTrait)).toBe(true);
        expect(coal.has(InteractTrait)).toBe(false);
        //  Standing, and E takes it, once the unravel ends.
        deepScene.step(readTickSeconds(deepScene) * 4);
        expect(coal.has(EmberCoalPendingTrait)).toBe(false);
        expect(coal.get(InteractTrait)?.prompt).toBe("Take the ember");
    });

    it("announces each accepted take with the ember it took, a partial take's included, and none for a full bag", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 20, 0);
        const whole = layCoalAt(deepScene, character, 5);
        expect(press(deepScene, character, whole)).toEqual([
            {
                item: Material.Ember,
                count: 5,
                by: character,
                source: TakeSource.Coal,
            },
        ]);
        //  Room for two of the five.
        const cy = deepScene.join("cy", 20, 10).character;
        fillBag(deepScene, cy, 2);
        const part = layCoalAt(deepScene, cy, 5);
        expect(press(deepScene, cy, part)).toEqual([
            { item: Material.Ember, count: 2, by: cy, source: TakeSource.Coal },
        ]);
        //  The bag is full: no take, and the readout says so.
        expect(press(deepScene, cy, part)).toEqual([]);
        expect(cy.get(GatherTrait)?.refusal).toBe(GatherRefusal.BagFull);
    });
});
