// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    dealDamage,
    editList,
    requireAuthority,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    InventoryTrait,
    moveStack,
    removeItem,
} from "@spawnite/engine/inventory";
import {
    captureWorldForTest,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { Material } from "../../src/gathering/resources";
import { PackLoadTrait, writeEveryPackLoad } from "../../src/pvp/pack";
import { openDeep, type DeepScene } from "../deep/scene";

//  The pack's load on the knockout's meadow: the kinds of cargo each
//  character carries, written by the room from the bag, which every page
//  reads to draw the pack.

/** Puts `count` of `item` in `character`'s bag, and steps. */
function give(
    deepScene: DeepScene,
    character: Entity,
    item: string,
    count: number,
) {
    addItem(requireAuthority(deepScene.world), character, { item, count });
    deepScene.step(0.1);
}

/** The kinds `character`'s pack shows. */
const readKinds = (character: Entity) =>
    character.get(PackLoadTrait)?.kinds ?? [];

describe("the pack's load", () => {
    it("shows each kind of cargo carried, in one order, and never how much", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 20, 0);
        expect(readKinds(character)).toEqual([]);

        give(deepScene, character, Material.Wood, 4);
        expect(readKinds(character)).toEqual([Material.Wood]);
        const shown = character.get(PackLoadTrait);
        //  More of a kind already shown writes nothing.
        give(deepScene, character, Material.Wood, 90);
        expect(character.get(PackLoadTrait)).toBe(shown);

        give(deepScene, character, Material.Ember, 1);
        give(deepScene, character, Material.Sulfur, 3);
        expect(readKinds(character)).toEqual([
            Material.Wood,
            Material.Ember,
            Material.Sulfur,
        ]);

        removeItem(requireAuthority(deepScene.world), character, {
            item: Material.Sulfur,
            count: 3,
        });
        deepScene.step(0.1);
        expect(readKinds(character)).toEqual([Material.Wood, Material.Ember]);
    });

    it("shows no material that is no cargo, such as blackwood or ore", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 20, 0);
        give(deepScene, character, Material.Blackwood, 5);
        give(deepScene, character, Material.Heartwood, 2);
        give(deepScene, character, Material.Ore, 3);
        expect(readKinds(character)).toEqual([]);
    });

    it("writes each step what a whole pass writes, while bags, joins and a restore move", async () => {
        const deepScene = await openDeep();
        const writer = requireAuthority(deepScene.world);
        const joined = [
            deepScene.join("ada", 20, 0),
            deepScene.join("bo", 24, 0),
        ];
        const characters = joined.map(({ character }) => character);
        const [ada, bo] = characters;
        /** Steps once and answers whether a whole pass, run after the
         *  step's own, would write any load. */
        const isStale = () => {
            let isChanged = false;
            runAuthoritativeSystemForTest(
                { world: deepScene.world, step: () => deepScene.step(1 / 60) },
                (step) => {
                    const before = JSON.stringify(characters.map(readKinds));
                    writeEveryPackLoad(step);
                    isChanged ||=
                        JSON.stringify(characters.map(readKinds)) !== before;
                },
            );
            return isChanged;
        };
        let checkpoint: ReturnType<typeof captureWorldForTest> | null = null;
        const moves: (() => void)[] = [
            () => addItem(writer, ada, { item: Material.Wood, count: 4 }),
            () => addItem(writer, ada, { item: Material.Wood, count: 9 }),
            () => addItem(writer, bo, { item: Material.Sulfur, count: 2 }),
            () => {
                const { character } = deepScene.join("cy", 28, 0);
                characters.push(character);
                addItem(writer, character, {
                    item: Material.Wood,
                    count: 1,
                });
            },
            () => (checkpoint = captureWorldForTest(deepScene.world)),
            () => addItem(writer, ada, { item: Material.Ember, count: 1 }),
            //  A take: the ember leaves one pack for another on one step.
            () => {
                removeItem(writer, ada, { item: Material.Ember, count: 1 });
                addItem(writer, bo, { item: Material.Ember, count: 1 });
            },
            //  A stack moved within the bag: the kinds stay.
            () => moveStack(writer, ada, { from: 0, to: 5 }),
            //  A stack written in place, as a rule's edit writes one.
            () =>
                runAuthoritativeSystemForTest(
                    {
                        world: deepScene.world,
                        step: () => deepScene.step(1 / 60),
                    },
                    (step) =>
                        editList(step, bo, InventoryTrait.fields.stacks).set(
                            7,
                            { item: Material.Ember, count: 3 },
                        ),
                ),
            () => removeItem(writer, ada, { item: Material.Wood, count: 13 }),
            () => {
                if (!checkpoint) throw new Error("No checkpoint was taken.");
                expect(
                    restoreWorldForTest(deepScene.world, checkpoint).problems,
                ).toEqual([]);
            },
            () => dealDamage(writer, bo, { amount: 100 }),
        ];
        const stale: number[] = [];
        for (const [index, move] of moves.entries()) {
            move();
            //  The move's own step, then one more where nothing moves.
            if (isStale()) stale.push(index);
            if (isStale()) stale.push(index);
        }
        expect(stale).toEqual([]);
        expect(readKinds(ada)).toEqual([Material.Wood]);
        expect(readKinds(bo)).toEqual([]);
    }, 120_000);

    it("empties as a knockout drops the cargo in its bag", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 20, 0);
        give(deepScene, character, Material.Wood, 20);
        give(deepScene, character, Material.Sulfur, 2);
        give(deepScene, character, Material.Blackwood, 4);
        expect(readKinds(character)).toEqual([Material.Wood, Material.Sulfur]);

        dealDamage(requireAuthority(deepScene.world), character, {
            amount: 100,
        });
        deepScene.step(0.1);
        expect(readKinds(character)).toEqual([]);
    });
});
