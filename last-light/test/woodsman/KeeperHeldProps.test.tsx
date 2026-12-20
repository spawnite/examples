// @vitest-environment node
import { useLayoutEffect, type ReactNode } from "react";
import { act, create } from "@react-three/test-renderer";
import {
    createGameWorld,
    hasTrait,
    ItemInHandTrait,
    readyRendererForTest,
    WorldProvider,
    type Entity,
} from "@spawnite/engine";
import {
    addTraitForTest,
    runAfterPoseForTest,
    setTraitForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { Object3D, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { healClips, HealItem } from "../../src/deep/heals";
import { game } from "../../src/game";
import { ToolItem } from "../../src/gathering/kinds";
import { Tool } from "../../src/gathering/tool";
import { hammerItem } from "../../src/home/materials";
import {
    noQuickShown,
    QuickItem,
    QuickShownTrait,
} from "../../src/quickUse/quickHand";
import { KeeperHeldProps } from "../../src/woodsman/KeeperHeldProps";
import { litFlareMaterial } from "../../src/woodsman/heldPropLooks";
import { ToolCarryAction, ToolCarryTrait } from "../../src/woodsman/toolCarry";
import { ToolFinish } from "../../src/woodsman/toolFinish";
import { setMountedTool } from "../../src/woodsman/toolInHand";
import { readToolMaterial } from "../../src/woodsman/toolLooks";
import { WeaponId } from "../../src/weapons/arms";
import { useGunPage } from "../../src/weapons/gunStore";
import { toolModels } from "../../src/woodsman/toolModels";
import { WoodsmanTool } from "../../src/woodsman/WoodsmanTool";

//  What the keeper's hand draws, from the records every page receives:
//  the real `KeeperHeldProps` and `WoodsmanTool` mounted on one world, each
//  pose run as the engine runs it after it poses him. No body is drawn, so
//  the upper body's drawn clip is the one this file names. Mocked:
//  `ModelView`, which records the model and the material it is handed,
//  `HeldItem`, which draws its children only inside a body's overlay, and
//  `readCurrentClip`. test/woodsman/heldProps.room.test.ts reads the same
//  records off a second page.

const drawn = vi.hoisted(() => ({
    models: new Set<{ name: string; material: unknown; pivot: unknown }>(),
    upperClip: null as string | null,
}));

/** The mocked `ModelView`: in the page's set of drawn models while it is
 *  mounted. */
function RecordedModel({
    name,
    material,
    pivot,
}: {
    name: string;
    material?: unknown;
    pivot?: unknown;
}) {
    useLayoutEffect(() => {
        const model = { name, material, pivot };
        drawn.models.add(model);
        return () => {
            drawn.models.delete(model);
        };
    }, [name, material, pivot]);
    return null;
}

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ModelView: RecordedModel,
        HeldItem: ({ children }: { children: ReactNode }) => <>{children}</>,
        readCurrentClip: () =>
            drawn.upperClip === null
                ? undefined
                : { clip: drawn.upperClip, timeSeconds: 0.1, play: 1 },
    };
});

const undo: (() => unknown)[] = [];
afterEach(async () => {
    for (const each of undo.splice(0).reverse()) await each();
    drawn.upperClip = null;
});

/** A keeper with `right` in his hand, both views mounted; `pose` runs his
 *  pose twice, as a view mounts a frame after it first draws, and answers
 *  the model his hand draws, if one. */
async function mountKeeper(right: string | null) {
    const world = createGameWorld(game);
    undo.push(() => world.destroy());
    const character: Entity = spawnBareCharacter(world, {
        position: new Vector3(),
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    //  The spawn may add either record already.
    const hand = { right, left: null };
    if (character.has(ItemInHandTrait))
        setTraitForTest(character, ItemInHandTrait, hand);
    else addTraitForTest(character, ItemInHandTrait, hand);
    if (hasTrait(character, QuickShownTrait))
        setTraitForTest(character, QuickShownTrait, noQuickShown);
    else addTraitForTest(character, QuickShownTrait, noQuickShown);
    await readyRendererForTest();
    const view = await create(
        <WorldProvider world={world}>
            <WoodsmanTool entity={character} />
            <KeeperHeldProps entity={character} />
        </WorldProvider>,
    );
    undo.push(() => act(() => view.unmount()));
    const root = new Object3D();
    const pose = () => {
        act(() => runAfterPoseForTest(character, root));
        act(() => runAfterPoseForTest(character, root));
        expect(drawn.models.size).toBeLessThanOrEqual(1);
        return [...drawn.models][0];
    };
    return { character, pose };
}

/** The page's own keeper with the revolver out, then put away: his
 *  hands carry it to the holster for the stow's length, which a held page
 *  clock never ends. */
async function mountWithRevolverPutAway() {
    act(() => useGunPage.setState({ drawn: WeaponId.Revolver }));
    undo.push(() => useGunPage.setState({ drawn: null }));
    const mounted = await mountKeeper(null);
    act(() => useGunPage.setState({ drawn: null }));
    return mounted;
}

describe("the keeper's hand on a page", () => {
    it.each<[string, string | null, string | null, string]>([
        ["the hammer selected", hammerItem, null, "build-hammer"],
        [
            "the bandage's wrap",
            null,
            healClips[HealItem.Bandage].name,
            "bandage-roll",
        ],
        [
            "the tonic's drink",
            null,
            healClips[HealItem.Tonic].name,
            "tonic-bottle",
        ],
    ])("draws %s in his hand", async (_, right, upperClip, model) => {
        drawn.upperClip = upperClip;
        const { pose } = await mountKeeper(right);
        //  Drawn at its file's origin, where its hold was fitted.
        expect(pose()).toMatchObject({
            name: `assets/forest/${model}.glb`,
            pivot: "origin",
        });
    });

    it("draws the flare from its take, and lit for its throw", async () => {
        const { character, pose } = await mountKeeper(null);
        act(() =>
            setTraitForTest(character, QuickShownTrait, {
                item: QuickItem.Flare,
                isLit: false,
            }),
        );
        expect(pose()).toEqual({
            name: "assets/forest/hand-flare.glb",
            material: undefined,
            pivot: "origin",
        });
        act(() =>
            setTraitForTest(character, QuickShownTrait, {
                item: QuickItem.Flare,
                isLit: true,
            }),
        );
        expect(pose()).toEqual({
            name: "assets/forest/hand-flare.glb",
            material: litFlareMaterial,
            pivot: "origin",
        });
    });

    it("draws the bottle from the drink's first frame, though the revolver was still being put away", async () => {
        const { pose } = await mountWithRevolverPutAway();
        drawn.upperClip = healClips[HealItem.Tonic].name;
        expect(pose()).toMatchObject({
            name: "assets/forest/tonic-bottle.glb",
        });
    });

    it("lets the bottle go as the revolver is drawn again while the drink's clip still fades", async () => {
        const { pose } = await mountKeeper(null);
        drawn.upperClip = healClips[HealItem.Tonic].name;
        expect(pose()).toMatchObject({
            name: "assets/forest/tonic-bottle.glb",
        });
        act(() => useGunPage.setState({ drawn: WeaponId.Revolver }));
        undo.push(() => useGunPage.setState({ drawn: null }));
        expect(pose()).toBeUndefined();
    });

    it("draws the flare from its take, though the revolver was still being put away", async () => {
        const { character, pose } = await mountWithRevolverPutAway();
        act(() =>
            setTraitForTest(character, QuickShownTrait, {
                item: QuickItem.Flare,
                isLit: false,
            }),
        );
        expect(pose()).toMatchObject({ name: "assets/forest/hand-flare.glb" });
    });

    it("draws the hammer selected after a flare that took the hand from a stowing revolver", async () => {
        const { character, pose } = await mountWithRevolverPutAway();
        act(() =>
            setTraitForTest(character, QuickShownTrait, {
                item: QuickItem.Flare,
                isLit: false,
            }),
        );
        expect(pose()).toMatchObject({ name: "assets/forest/hand-flare.glb" });
        act(() => {
            setTraitForTest(character, QuickShownTrait, noQuickShown);
            setTraitForTest(character, ItemInHandTrait, {
                right: hammerItem,
                left: null,
            });
        });
        expect(pose()).toMatchObject({
            name: "assets/forest/build-hammer.glb",
        });
    });

    it("draws no hammer while a tool's return still holds the hand", async () => {
        const { character, pose } = await mountKeeper(hammerItem);
        act(() => setMountedTool(character, Tool.Axe));
        undo.push(() => setMountedTool(character, null));
        expect(pose()).toBeUndefined();
    });

    it("draws the flare from its take, and no tool, though the axe's return still holds the hand", async () => {
        const { character, pose } = await mountKeeper(ToolItem.HeartwoodAxe);
        act(() =>
            addTraitForTest(character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Carry,
                play: 1,
            }),
        );
        expect(pose()).toMatchObject({ name: toolModels[Tool.Axe] });
        act(() => {
            setTraitForTest(character, ItemInHandTrait, {
                right: null,
                left: null,
            });
            setTraitForTest(character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Unequip,
                play: 1,
            });
            setTraitForTest(character, QuickShownTrait, {
                item: QuickItem.Flare,
                isLit: true,
            });
        });
        expect(pose()).toMatchObject({
            name: "assets/forest/hand-flare.glb",
            material: litFlareMaterial,
        });
    });

    it("draws no tool through a return the page first saw already under way", async () => {
        const { character, pose } = await mountKeeper(hammerItem);
        act(() =>
            addTraitForTest(character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Unequip,
                play: 1,
            }),
        );
        expect(pose()).toBeUndefined();
    });

    it("draws no tool through a return first seen under way, though the hotbar names that tool again", async () => {
        const { character, pose } = await mountKeeper(ToolItem.HeartwoodAxe);
        act(() =>
            addTraitForTest(character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Unequip,
                play: 1,
            }),
        );
        expect(pose()).toBeUndefined();
    });

    it("never dresses a returning pick in the axe's finish it saw before", async () => {
        const { character, pose } = await mountKeeper(ToolItem.HeartwoodAxe);
        act(() =>
            addTraitForTest(character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Carry,
                play: 1,
            }),
        );
        pose();
        act(() => {
            setTraitForTest(character, ItemInHandTrait, {
                right: hammerItem,
                left: null,
            });
            setTraitForTest(character, ToolCarryTrait, {
                tool: Tool.Pick,
                action: ToolCarryAction.Unequip,
                play: 2,
            });
        });
        expect(pose()).toBeUndefined();
    });

    it("draws a return the page saw carried in its tier's finish", async () => {
        const { character, pose } = await mountKeeper(ToolItem.HeartwoodAxe);
        act(() =>
            addTraitForTest(character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Carry,
                play: 1,
            }),
        );
        pose();
        act(() => {
            setTraitForTest(character, ItemInHandTrait, {
                right: hammerItem,
                left: null,
            });
            setTraitForTest(character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Unequip,
                play: 1,
            });
        });
        expect(pose()).toMatchObject({
            name: toolModels[Tool.Axe],
            material: readToolMaterial(ToolFinish.Heartwood),
        });
    });

    it.each<[string, ToolFinish]>([
        [Tool.Axe, ToolFinish.Starter],
        [ToolItem.BlackwoodAxe, ToolFinish.Blackwood],
        [ToolItem.HeartwoodAxe, ToolFinish.Heartwood],
    ])("dresses the carried %s in its tier's finish", async (item, finish) => {
        const { character, pose } = await mountKeeper(item);
        act(() =>
            addTraitForTest(character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Carry,
                play: 0,
            }),
        );
        expect(pose()).toMatchObject({
            name: toolModels[Tool.Axe],
            material: readToolMaterial(finish),
        });
    });
});
