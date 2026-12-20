// @vitest-environment node
import { describe, expect, it } from "vitest";
import { healClips, HealItem } from "../../src/deep/heals";
import { toolTiers, ToolItem } from "../../src/gathering/kinds";
import { Tool } from "../../src/gathering/tool";
import { hammerItem } from "../../src/home/materials";
import {
    noQuickShown,
    QuickItem,
    type QuickShown,
} from "../../src/quickUse/quickHand";
import {
    HeldProp,
    readHeldProp,
    type HeldPropInput,
} from "../../src/woodsman/heldProps";
import {
    readShownFinish,
    readToolFinish,
    type ShownFinishInput,
    ToolFinish,
} from "../../src/woodsman/toolFinish";

//  What the keeper holds in his hand on any page, from what every page
//  receives: the hotbar's item in his right hand, his upper body's clip
//  and the quick item he shows. test/woodsman/heldProps.room.test.ts reads
//  the same answer off a second page in a room.

const flare: QuickShown = { item: QuickItem.Flare, isLit: false };
const litFlare: QuickShown = { item: QuickItem.Flare, isLit: true };

const free: HeldPropInput = {
    rightItem: null,
    upperClip: null,
    quickShown: noQuickShown,
    isGunShown: false,
    isToolInHand: false,
};

describe("the prop in the keeper's hand", () => {
    it.each<[string, Partial<HeldPropInput>, HeldProp | null]>([
        ["an empty hand", {}, null],
        ["the hammer selected", { rightItem: hammerItem }, HeldProp.Hammer],
        [
            "the bandage's wrap",
            { upperClip: healClips[HealItem.Bandage].name },
            HeldProp.Bandage,
        ],
        [
            "the tonic's drink",
            { upperClip: healClips[HealItem.Tonic].name },
            HeldProp.Tonic,
        ],
        ["the flare taken in hand", { quickShown: flare }, HeldProp.Flare],
        ["the flare's use", { quickShown: litFlare }, HeldProp.LitFlare],
        //  The axe and the pick are the tool view's, never a prop.
        ["the axe selected", { rightItem: Tool.Axe }, null],
        ["a gun selected", { rightItem: "revolver" }, null],
    ])("holds %s as %s", (_, input, prop) => {
        expect(readHeldProp({ ...free, ...input })).toBe(prop);
    });

    it.each<[string, Partial<HeldPropInput>, HeldProp | null]>([
        [
            "the hammer while a tool's return holds the hand",
            { rightItem: hammerItem, isToolInHand: true },
            null,
        ],
        [
            "the lit flare while a tool's return holds the hand",
            { quickShown: litFlare, isToolInHand: true },
            HeldProp.LitFlare,
        ],
        [
            "the tonic while a tool's return holds the hand",
            { upperClip: healClips[HealItem.Tonic].name, isToolInHand: true },
            HeldProp.Tonic,
        ],
        [
            "the hammer while a gun holds the hand",
            { rightItem: hammerItem, isGunShown: true },
            null,
        ],
        [
            "the flare while a gun holds the hand",
            { quickShown: flare, isGunShown: true },
            null,
        ],
        [
            "a fading tonic while a gun drawn again holds the hand",
            { upperClip: healClips[HealItem.Tonic].name, isGunShown: true },
            null,
        ],
    ])("decides %s, the hand holding one thing", (_, input, prop) => {
        expect(readHeldProp({ ...free, ...input })).toBe(prop);
    });

    it("shows a heal's item through its clip over the hammer the hotbar last named", () => {
        expect(
            readHeldProp({
                ...free,
                rightItem: hammerItem,
                upperClip: healClips[HealItem.Bandage].name,
            }),
        ).toBe(HeldProp.Bandage);
    });
});

describe("the finish each tool tier wears", () => {
    it.each<[string, ToolFinish]>([
        [Tool.Axe, ToolFinish.Starter],
        [Tool.Pick, ToolFinish.Starter],
        [ToolItem.BlackwoodAxe, ToolFinish.Blackwood],
        [ToolItem.BlackwoodPick, ToolFinish.Blackwood],
        [ToolItem.HeartwoodAxe, ToolFinish.Heartwood],
        [ToolItem.HeartwoodPick, ToolFinish.Heartwood],
    ])("draws %s as %s", (item, finish) => {
        expect(readToolFinish(item)).toBe(finish);
    });

    it("names a finish for every tier the bench makes", () => {
        const finishes = new Set(
            toolTiers.map(({ item }) => readToolFinish(item)),
        );
        expect(finishes).toEqual(new Set(Object.values(ToolFinish)));
    });

    const blackwoodAxe = { tool: Tool.Axe, finish: ToolFinish.Blackwood };
    it.each<[string, Partial<ShownFinishInput>, ToolFinish | null]>([
        [
            "a carried axe, by the tier the hotbar names",
            { rightItem: ToolItem.BlackwoodAxe },
            ToolFinish.Blackwood,
        ],
        [
            "a return, by the finish seen carried, once the hotbar names the hammer",
            { rightItem: hammerItem, isReturning: true, seen: blackwoodAxe },
            ToolFinish.Blackwood,
        ],
        [
            "a return, by the finish seen carried, though the hotbar names another tier of it",
            {
                rightItem: ToolItem.HeartwoodAxe,
                isReturning: true,
                seen: blackwoodAxe,
            },
            ToolFinish.Blackwood,
        ],
        [
            "a return seen carried by no page, though the hotbar names that tool",
            { rightItem: ToolItem.HeartwoodAxe, isReturning: true },
            null,
        ],
        [
            "a returning pick, never by the axe's finish",
            {
                shownTool: Tool.Pick,
                rightItem: hammerItem,
                isReturning: true,
                seen: blackwoodAxe,
            },
            null,
        ],
        [
            "a carried axe, never by the pick's tier",
            { rightItem: ToolItem.HeartwoodPick, seen: blackwoodAxe },
            ToolFinish.Blackwood,
        ],
    ])("dresses %s", (_, input, finish) => {
        expect(
            readShownFinish({
                rightItem: null,
                shownTool: Tool.Axe,
                isReturning: false,
                seen: null,
                ...input,
            }),
        ).toBe(finish);
    });
});
