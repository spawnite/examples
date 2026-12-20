// @vitest-environment node
import { act, isValidElement, useEffect, type ReactNode } from "react";
import { expect, vi } from "vitest";
import { characters } from "@spawnite/engine/characters";
import { addItem } from "@spawnite/engine/inventory";
import {
    holdInput,
    requireAuthority,
    setTrait,
    spawnCharacterBody,
    stepSeconds,
    stepUntil,
    teleport,
    walkTo,
} from "@spawnite/engine/core";
import type { Scene } from "@spawnite/engine/testing";
import { renderViewForTest } from "@spawnite/engine/testing/page";
import { TransformTrait } from "@spawnite/engine";
import { Vector3 } from "three";
import { findGoalRoute } from "../../src/kits/diorama-village/goalRoute";
import {
    FarmMap,
    FarmMapTrait,
    readRoadInward,
    requireRoad,
} from "../../src/farm/maps";
import {
    gateLength,
    placeGate,
    readGateSteps,
    RoadGateLook,
} from "../../src/farm/RoadGate";
import type { ThingTagProps } from "../../src/farm/ThingTag";
import { mill } from "../../src/farm/workshops";
import {
    SwordCraftedTrait,
    swordCraftWords,
    swordWoodCost,
    swordWoodWords,
} from "../../src/farm/benchWeapons";
import { FarmItem } from "../../src/farm/items";
import { DummyTrainingTrait } from "../../src/farm/dummyTraining";
import {
    PostTrainingTrait,
    postStringWords,
} from "../../src/farm/postTraining";
import { openGladeAtDummy } from "./dummyYard";
import {
    it,
    onRoad,
    openFarm,
    openMap,
    openSavedHarbour,
    openVillage,
    standAt,
    standWorkshopBuilt,
    type Farmyard,
} from "./farmyard";

/** The words of each world label drawn now. */
const drawnTags = new Set<string>();

/** The words `node` holds, its elements' children read through. */
function readWords(node: ReactNode): string {
    if (typeof node === "string" || typeof node === "number")
        return String(node);
    if (Array.isArray(node)) return node.map(readWords).join("");
    if (isValidElement<{ children?: ReactNode }>(node))
        return readWords(node.props.children);
    return "";
}

//  A label is a page's, which a node test has none of: the words it is
//  handed while mounted are what it draws.
vi.mock("../../src/farm/ThingTag", () => ({
    ThingTag: ({ children }: Pick<ThingTagProps, "children">) => {
        const words = readWords(children);
        useEffect(() => {
            drawnTags.add(words);
            return () => {
                drawnTags.delete(words);
            };
        }, [words]);
        return null;
    },
}));

/** A frame of the page's, for the label's view to read the step. */
const frameSeconds = 1 / 60;

/** A shut gate a walk once went round, how to open its map with the gate
 *  shut, and the metres along the gate from its middle the routes start
 *  at: its middle, its posts, and farther out either way. */
interface ShutGate {
    from: FarmMap;
    to: FarmMap;
    open: (scene: Scene) => Promise<Pick<Farmyard, "farm" | "character">>;
    starts: readonly number[];
    /** The metres along the gate the player walks at it from: its middle
     *  and both flanks past its posts, each on ground open to the gate. */
    walks: readonly number[];
}

const shutGates: ShutGate[] = [
    {
        from: FarmMap.Farm,
        to: FarmMap.Village,
        open: (scene) => openFarm(scene),
        starts: [-12, -3, 0, 3, 12],
        //  The scene's own player takes the same stick, and stands at the
        //  gate's middle.
        walks: [-12, -3, 1, 3, 12],
    },
    {
        from: FarmMap.Village,
        to: FarmMap.Harbour,
        open: (scene) => openVillage(scene),
        //  The map's east edge lies 7 m east of the road, and the last
        //  start stands across the brook.
        starts: [-60, -12, -3, 0, 3, 6],
        walks: [-60, -12, -3, 0, 3, 6],
    },
    {
        from: FarmMap.Harbour,
        to: FarmMap.Mine,
        open: (scene) => openSavedHarbour(scene, null),
        starts: [-12, -3, 0, 3, 12],
        walks: [-5, -3, 0, 3],
    },
];

/** The gate's middle, its road, and the way in from the gate to the map. */
function readGateLine({ from, to }: Pick<ShutGate, "from" | "to">) {
    const road = requireRoad(from, to);
    const [x, , z] = placeGate(from, to).middle;
    const arrivalY = road.end.position[1];
    const [inX, inZ] = readRoadInward(road);
    /** The point `inward` metres in from the gate and `along` along it. */
    const at = (inward: number, along: number) =>
        new Vector3(
            x + inX * inward - inZ * along,
            arrivalY,
            z + inZ * inward + inX * along,
        );
    /** Metres `point` stands in from the gate, toward the map. */
    const readInward = (point: { x: number; z: number }) =>
        (point.x - x) * inX + (point.z - z) * inZ;
    /** Metres `point` stands along the gate from its middle. */
    const readAlong = (point: { x: number; z: number }) =>
        (point.z - z) * inX - (point.x - x) * inZ;
    /** The stick held straight out at the gate, north at y 1. */
    const outward = { x: -inX, y: inZ };
    return { road, at, readInward, readAlong, outward };
}

//  First in the file, while no gate's line is read yet: a village line
//  read before would hide the harbour's gate being read on the village.
it("leaves the harbour's shut gate behind as the road back takes the player to the village, while the harbour's scene still stands", async ({
    scene,
}) => {
    const harbour = await openSavedHarbour(scene, null);
    await standAt(harbour, onRoad(FarmMap.Harbour, FarmMap.Village));
    expect(harbour.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Village);

    expect(() => stepSeconds(harbour.farm, 0.5)).not.toThrow();
}, 60_000);

for (const gate of shutGates) {
    const { from, to, open, starts, walks } = gate;

    it(`ends the route to the ${from}'s road to the ${to} at its shut gate, round either end`, async ({
        scene,
    }) => {
        const { farm } = await open(scene);
        const { road, at, readInward } = readGateLine(gate);
        //  From 3 m in off the gate, where a walk round it begins.
        for (const along of starts) {
            const feet = at(3, along);
            const route = findGoalRoute(farm.world, {
                feet,
                goal: road.position,
            });
            const label = `from ${along} m along the gate`;
            expect(route?.partial, label).toBe(true);
            for (const corner of route?.corners ?? [])
                expect(readInward(corner), label).toBeGreaterThan(0);
            //  Near the road the arrow ends at it, not where the line is
            //  cheapest to cross. Farther out the floor may not join it.
            if (Math.abs(along) > 3) continue;
            const end = route?.corners?.at(-1) ?? expect.unreachable(label);
            const before = at(1, 0);
            expect(
                Math.hypot(end.x - before.x, end.z - before.z),
                label,
            ).toBeLessThan(0.5);
        }
    }, 60_000);

    it(`stops the player walking at the ${from}'s shut gate, along its whole reach`, async ({
        scene,
    }) => {
        const { farm, character } = await open(scene);
        const { at, readInward, outward } = readGateLine(gate);
        const readStand = () => {
            const standing =
                character.get(TransformTrait)?.position ??
                expect.unreachable("no character");
            return readInward(standing);
        };
        for (const along of walks) {
            teleport(requireAuthority(farm.world), character, {
                position: at(2, along).add(new Vector3(0, 0.5, 0)),
                keepVelocity: false,
            });
            stepSeconds(farm, 0.2);
            holdInput(farm, characters.inputs.move, outward);
            stepSeconds(farm, 1.5);
            const stopped = readStand();
            stepSeconds(farm, 0.1);
            holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
            const label = `from ${along} m along the gate`;
            expect(stopped, label).toBeGreaterThan(0);
            //  At the gate, from 2 m off it, not short of it at a tree.
            expect(stopped, label).toBeLessThan(0.8);
            //  Held still there, not walked past it and put back.
            expect(readStand(), label).toBeCloseTo(stopped, 2);
        }
    }, 60_000);

    it(`says what opens the ${from}'s shut gate over it to a player who walks into it, and nothing from farther off`, async ({
        scene,
    }) => {
        const { farm, character } = await open(scene);
        const { at, outward } = readGateLine(gate);
        const step =
            readGateSteps(farm.world)?.find(({ isDone }) => !isDone) ??
            expect.unreachable("no step shuts the gate");
        teleport(requireAuthority(farm.world), character, {
            position: at(6, 0).add(new Vector3(0, 0.5, 0)),
            keepVelocity: false,
        });
        stepSeconds(farm, 0.2);
        const view = await renderViewForTest(farm.world, character, () => (
            <RoadGateLook from={from} />
        ));
        await act(() => view.advanceFrames(1, frameSeconds));
        expect([...drawnTags]).toEqual([]);

        holdInput(farm, characters.inputs.move, outward);
        stepSeconds(farm, 3);
        holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
        await act(() => view.advanceFrames(1, frameSeconds));
        expect([...drawnTags]).toEqual([`${step.title} to open the road`]);
    }, 60_000);

    it(`lets a villager walk the ${from}'s road to the ${to} past its shut gate, round the posts`, async ({
        scene,
    }) => {
        const { farm } = await open(scene);
        const { road, at, readInward, readAlong } = readGateLine(gate);
        const authority = requireAuthority(farm.world);
        const villager = spawnCharacterBody(authority, {
            position: at(3, 0).add(new Vector3(0, 0.5, 0)),
            facing: 0,
        });
        const walk = walkTo(authority, new Vector3(...road.position), villager);
        expect(walk.partial).toBe(false);
        const readStand = () =>
            villager.get(TransformTrait)?.position ??
            expect.unreachable("no villager");
        stepUntil(farm, () => readInward(readStand()) < 0, { maxSeconds: 10 });
        expect(Math.abs(readAlong(readStand()))).toBeGreaterThan(
            gateLength / 2,
        );
        stepUntil(farm, () => readInward(readStand()) < -1, { maxSeconds: 10 });
    }, 60_000);

    it(`stands a character found past the ${from}'s shut gate, as a save from before the gate reached past its posts restores one, back on the ${from}'s side`, async ({
        scene,
    }) => {
        const { farm, character } = await open(scene);
        const { at, readInward } = readGateLine(gate);
        //  Past the gate, east of its posts, where a walk round them ended.
        teleport(requireAuthority(farm.world), character, {
            position: at(-0.6, 3).add(new Vector3(0, 0.5, 0)),
            keepVelocity: false,
        });
        stepSeconds(farm, 0.5);
        await act(async () => undefined);
        const standing =
            character.get(TransformTrait)?.position ??
            expect.unreachable("no character");
        expect(readInward(standing)).toBeGreaterThan(0);
    }, 60_000);
}

it("names the next step on the farm's shut gate once one is met, and says nothing once the road opens", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { farm, character } = yard;
    const gate = shutGates[0];
    const { at } = readGateLine(gate);
    teleport(requireAuthority(farm.world), character, {
        position: at(1, 0).add(new Vector3(0, 0.5, 0)),
        keepVelocity: false,
    });
    stepSeconds(farm, 0.2);
    const view = await renderViewForTest(farm.world, character, () => (
        <RoadGateLook from={gate.from} />
    ));
    const readLine = async () => {
        stepSeconds(farm, 0.1);
        await act(() => view.advanceFrames(1, frameSeconds));
        return [...drawnTags];
    };
    const [first, second] =
        readGateSteps(farm.world) ?? expect.unreachable("the road is open");
    expect(await readLine()).toEqual([`${first.title} to open the road`]);

    standWorkshopBuilt(yard, mill.name);
    expect(await readLine()).toEqual([`${second.title} to open the road`]);

    openMap(yard, gate.to);
    expect(await readLine()).toEqual([]);
}, 60_000);

it("says the glade's lesson's next step on its shut gate to a player who walks into it, in the bench's and the post's words, and nothing once the lesson opens the road", async ({
    scene,
}) => {
    const { farm, character } = await openGladeAtDummy(scene, {
        isPostLanded: false,
    });
    const authority = requireAuthority(farm.world);
    setTrait(authority, farm.world, SwordCraftedTrait, { crafts: 0 });
    const { at } = readGateLine({ from: FarmMap.Glade, to: FarmMap.Farm });
    const view = await renderViewForTest(farm.world, character, () => (
        <RoadGateLook from={FarmMap.Glade} />
    ));
    const readLineAt = async (inward: number) => {
        teleport(requireAuthority(farm.world), character, {
            position: at(inward, 0).add(new Vector3(0, 0.5, 0)),
            keepVelocity: false,
        });
        stepSeconds(farm, 0.2);
        await act(() => view.advanceFrames(1, frameSeconds));
        return [...drawnTags];
    };
    expect(await readLineAt(6)).toEqual([]);
    expect(await readLineAt(1)).toEqual([`${swordWoodWords} to open the road`]);

    addItem(authority, character, {
        item: FarmItem.Wood,
        count: swordWoodCost,
    });
    expect(await readLineAt(1)).toEqual([
        `${swordCraftWords} to open the road`,
    ]);

    setTrait(authority, farm.world, SwordCraftedTrait, { crafts: 1 });
    //  One cut of the string landed leaves the string still to land.
    setTrait(authority, farm.world, PostTrainingTrait, { chainCuts: 1 });
    expect(await readLineAt(1)).toEqual([
        `${postStringWords} to open the road`,
    ]);

    setTrait(authority, farm.world, PostTrainingTrait, {
        chainCuts: 3,
        isComboLanded: true,
    });
    expect(await readLineAt(1)).toEqual([
        "Dodge the dummy's swing to open the road",
    ]);

    setTrait(authority, farm.world, DummyTrainingTrait, {
        isDodgeLanded: true,
        restSeconds: 0,
    });
    expect(await readLineAt(1)).toEqual([]);
}, 60_000);
