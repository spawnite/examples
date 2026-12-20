// @vitest-environment node
import { expect, it } from "vitest";
import {
    NodeKind,
    nodeGathers,
    Tool,
    ToolItem,
} from "../../src/gathering/resources";
import {
    findBestToolSlot,
    readSwingPrompt,
} from "../../src/gathering/swingPrompt";

const stack = (item: string) => ({ item, count: 1 });
/** The start kit's hotbar: the revolver on 1, the axe on 4, the hammer on 5. */
const startHotbar = [
    stack("revolver"),
    null,
    null,
    stack(Tool.Axe),
    stack("hammer"),
    null,
];
const keyOf = (hotbarSlot: number) => String(hotbarSlot + 1);

it("says nothing while the node's tool is in hand, or on its way there", () => {
    expect(
        readSwingPrompt({
            tool: Tool.Axe,
            inHand: Tool.Axe,
            hotbar: startHotbar,
            bag: [],
            keyOf,
        }),
    ).toBeNull();
    expect(
        readSwingPrompt({
            tool: Tool.Axe,
            inHand: null,
            hotbar: startHotbar,
            selectedHotbarSlot: 3,
            bag: [],
            keyOf,
        }),
    ).toBeNull();
});

it("names the axe and its hotbar key while his hand holds a gun, another tool or nothing", () => {
    for (const inHand of [null, Tool.Pick])
        expect(
            readSwingPrompt({
                tool: Tool.Axe,
                inHand,
                hotbar: startHotbar,
                bag: [],
                keyOf,
            }),
        ).toEqual({ word: "Equip axe", key: "4" });
});

it("names the key of the best tier on the hotbar where two tiers stand there", () => {
    const hotbar = [
        null,
        null,
        null,
        stack(Tool.Pick),
        stack(Tool.Axe),
        stack(ToolItem.HeartwoodPick),
    ];
    expect(
        readSwingPrompt({
            tool: Tool.Pick,
            inHand: null,
            hotbar,
            bag: [],
            keyOf,
        }),
    ).toEqual({ word: "Equip pick", key: "6" });
});

it("finds the best tier's hotbar position, which the tracker's step names too, and none off the hotbar", () => {
    const hotbar = [null, stack(Tool.Pick), stack(ToolItem.HeartwoodPick)];
    expect(findBestToolSlot(Tool.Pick, hotbar)).toBe(2);
    expect(findBestToolSlot(Tool.Axe, hotbar)).toBe(-1);
    expect(findBestToolSlot(Tool.Pick, [])).toBe(-1);
});

it("asks for the tool on the hotbar where the bag alone holds it", () => {
    expect(
        readSwingPrompt({
            tool: Tool.Pick,
            inHand: null,
            hotbar: startHotbar,
            bag: [stack(ToolItem.BlackwoodPick)],
            keyOf,
        }),
    ).toEqual({
        word: "Put the pick on the hotbar",
        key: null,
    });
});

it("names the tool the node needs where he has none of it", () => {
    expect(
        readSwingPrompt({
            tool: Tool.Pick,
            inHand: Tool.Axe,
            hotbar: startHotbar,
            bag: [],
            keyOf,
        }),
    ).toEqual({ word: "Needs a pick", key: null });
});

it("names no verb on a swing node's Interact: none on a plain tree, the rarer kind's name alone", () => {
    expect(
        Object.fromEntries(
            [
                NodeKind.MarkedTree,
                NodeKind.OreOutcrop,
                NodeKind.Blackwood,
                NodeKind.Heartwood,
                NodeKind.SulfurVein,
            ].map((kind) => [kind, nodeGathers[kind].prompt]),
        ),
    ).toEqual({
        [NodeKind.MarkedTree]: "",
        [NodeKind.OreOutcrop]: "Ore",
        [NodeKind.Blackwood]: "Blackwood",
        [NodeKind.Heartwood]: "Heartwood",
        [NodeKind.SulfurVein]: "Sulfur",
    });
});
