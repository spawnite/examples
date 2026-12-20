// @vitest-environment node
import { expect, it } from "vitest";
import {
    GuideStep,
    readGuideStep,
    type GuideFacts,
} from "../../src/home/buildGuide";
import { BuildTab, buildTabs } from "../../src/home/palette";
import { HomePiece } from "../../src/home/pieces";
import { HammerMode } from "../../src/home/toolStore";

//  The walk to a chest in hand, one press at a time.

const away: GuideFacts = {
    isHolding: false,
    mode: HammerMode.Build,
    inHand: HomePiece.Floor,
    isWheelOpen: false,
    tab: BuildTab.Build,
};
const out = { ...away, isHolding: true };
const open = { ...out, isWheelOpen: true };

it.each([
    { when: "with the hammer away", facts: away, next: GuideStep.Hammer },
    { when: "with the hammer out", facts: out, next: GuideStep.Wheel },
    {
        when: "with the wheel open on another tab",
        facts: open,
        next: GuideStep.Tab,
    },
    {
        when: "with the chest's tab shown",
        facts: { ...open, tab: BuildTab.Stations },
        next: GuideStep.Piece,
    },
    {
        when: "with the chest in hand",
        facts: { ...out, inHand: HomePiece.Chest },
        next: null,
    },
    //  A press already made is never asked for.
    {
        when: "with the wheel opened again, the chest in hand",
        facts: { ...open, inHand: HomePiece.Chest },
        next: null,
    },
    {
        when: "in take-down, whose click builds nothing",
        facts: {
            ...out,
            inHand: HomePiece.Chest,
            mode: HammerMode.Remove,
        },
        next: GuideStep.Wheel,
    },
    //  One undone is asked again.
    {
        when: "with the hammer put away, the chest picked",
        facts: { ...away, inHand: HomePiece.Chest },
        next: GuideStep.Hammer,
    },
])("lights $next $when", ({ facts, next }) => {
    expect(readGuideStep(HomePiece.Chest, facts)).toBe(next);
});

it("keeps Stations the second tab, which the stylesheet lights", () => {
    expect(buildTabs.indexOf(BuildTab.Stations)).toBe(1);
});
