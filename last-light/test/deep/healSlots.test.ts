// @vitest-environment node
import { expect, it } from "vitest";
import {
    destroy,
    editList,
    readPlayerId,
    requireAuthority,
    setTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    findSlotGroup,
    InventoryTrait,
    moveStack,
    setUnlockedSlots,
} from "@spawnite/engine/inventory";
import {
    captureWorldForTest,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { HealItem } from "../../src/deep/heals";
import { keepEveryHealSlot } from "../../src/deep/healSlots";
import { GroupTrait } from "../../src/group/group";
import { healGroupFirstSlot, HotbarGroup } from "../../src/inventory/hotbar";
import { spawnTestGroup } from "../group/fixtures";
import { openDeep, type DeepScene } from "./scene";

/** Every keeper's bag and heal slot group, as the heal slots set them. */
const readBags = (characters: readonly Entity[]) =>
    JSON.stringify(
        characters.map((each) => [
            each.get(InventoryTrait)?.stacks,
            findSlotGroup(each, healGroupFirstSlot),
        ]),
    );

/** Steps `deepScene` once and answers whether a whole recompute of every
 *  keeper's heal slots, run after the step's own pass, would change any
 *  bag: false while the pass's skips match it. */
function isStale(deepScene: DeepScene, characters: readonly Entity[]) {
    let isChanged = false;
    runAuthoritativeSystemForTest(
        { world: deepScene.world, step: () => deepScene.step(1 / 60) },
        (step) => {
            const before = readBags(characters);
            keepEveryHealSlot(step);
            isChanged ||= readBags(characters) !== before;
        },
    );
    return isChanged;
}

it("writes each step what a whole recompute writes, while levels, members, bags, slot counts and a restore move", async () => {
    const deepScene = await openDeep();
    const writer = requireAuthority(deepScene.world);
    const joined = ["ada", "bo", "cy"].map((name, index) =>
        deepScene.join(name, index * 2, 0),
    );
    const [ada, bo, cy] = joined.map(({ player }) => readPlayerId(player));
    const characters = joined.map(({ character }) => character);
    const group = spawnTestGroup(deepScene.world, {
        level: 5,
        leader: ada,
        members: [ada, bo],
    });
    const setGroup = (change: { level?: number; members?: string[] }) => {
        const record = group.get(GroupTrait);
        if (!record) throw new Error("The group is gone.");
        setTrait(writer, group, GroupTrait, {
            ...record,
            ...change,
        } as Parameters<typeof GroupTrait>[0] & object);
    };
    const heal = healGroupFirstSlot;
    let checkpoint: ReturnType<typeof captureWorldForTest> | null = null;
    const moves: (() => void)[] = [
        () => setGroup({ level: 6 }),
        () =>
            addItem(writer, characters[0], {
                item: HealItem.Bandage,
                count: 3,
            }),
        () => (checkpoint = captureWorldForTest(deepScene.world)),
        //  A stack laid in a slot the level keeps locked, as a restore
        //  can lay one: the pass opens it or packs it down.
        () =>
            runAuthoritativeSystemForTest(
                {
                    world: deepScene.world,
                    step: () => deepScene.step(1 / 60),
                },
                (step) =>
                    editList(
                        step,
                        characters[1],
                        InventoryTrait.fields.stacks,
                    ).set(heal + 3, { item: HealItem.Bandage, count: 1 }),
            ),
        () => setGroup({ level: 10 }),
        () => moveStack(writer, characters[0], { from: heal, to: heal + 3 }),
        () => setGroup({ members: [ada] }),
        () => setGroup({ members: [ada, bo, cy] }),
        () => setGroup({ level: 1 }),
        () => {
            if (!checkpoint) throw new Error("No checkpoint was taken.");
            expect(
                restoreWorldForTest(deepScene.world, checkpoint).problems,
            ).toEqual([]);
        },
        //  A count written to the slot groups alone, as a restore's or
        //  another rule's could be: the pass sets the level's back.
        () =>
            setUnlockedSlots(writer, characters[0], {
                group: HotbarGroup.Heals,
                count: 2,
            }),
        () =>
            addItem(writer, characters[2], {
                item: HealItem.Bandage,
                count: 2,
            }),
        () => destroy(writer, group),
    ];
    const stale: number[] = [];
    for (const [index, move] of moves.entries()) {
        move();
        //  The move's own step, then one more where nothing moves.
        if (isStale(deepScene, characters)) stale.push(index);
        if (isStale(deepScene, characters)) stale.push(index);
    }
    expect(stale).toEqual([]);
}, 120_000);
