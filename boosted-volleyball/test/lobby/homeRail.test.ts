// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
    RailStep,
    RailTab,
    railOrder,
    readSteppedRailTab,
    useHomeTabOffMenu,
    useRailTab,
} from "../../src/lobby/homeRail";
import { openRailTabs } from "../../src/hud/home/railScreens";

//  The rail's destinations as data: their order, where the shoulders step
//  from each, past a destination not yet built, and Home again once the
//  lobby's menu gives way to a match.

afterEach(() => useRailTab.setState({ tab: RailTab.Home }));

describe("readSteppedRailTab", () => {
    it("lists Home, Garage, Shop and Rank in the rail's order", () => {
        expect(railOrder).toEqual([
            RailTab.Home,
            RailTab.Garage,
            RailTab.Shop,
            RailTab.Rank,
        ]);
    });

    it.each([
        {
            current: RailTab.Home,
            step: RailStep.Next,
            open: [RailTab.Home, RailTab.Shop],
            to: RailTab.Shop,
        },
        {
            current: RailTab.Shop,
            step: RailStep.Next,
            open: [RailTab.Home, RailTab.Shop],
            to: RailTab.Home,
        },
        {
            current: RailTab.Home,
            step: RailStep.Previous,
            open: [RailTab.Home, RailTab.Garage, RailTab.Rank],
            to: RailTab.Rank,
        },
        {
            current: RailTab.Rank,
            step: RailStep.Previous,
            open: [RailTab.Home, RailTab.Garage, RailTab.Rank],
            to: RailTab.Garage,
        },
        {
            current: RailTab.Home,
            step: RailStep.Next,
            open: [RailTab.Home],
            to: RailTab.Home,
        },
    ])(
        "steps $step from $current to $to, past what is not open, wrapping at the ends",
        ({ current, step, open, to }) => {
            expect(
                readSteppedRailTab({ current, step, openTabs: new Set(open) }),
            ).toBe(to);
        },
    );
});

describe("the built rail", () => {
    it("steps through Home, Garage, Shop and Rank in both directions", () => {
        const tabs = [RailTab.Home, RailTab.Garage, RailTab.Shop, RailTab.Rank];
        expect([...openRailTabs]).toEqual(tabs);
        for (const [index, current] of tabs.entries()) {
            for (const step of [RailStep.Next, RailStep.Previous]) {
                const next = index + (step === RailStep.Next ? 1 : -1);
                expect(
                    readSteppedRailTab({
                        current,
                        step,
                        openTabs: openRailTabs,
                    }),
                ).toBe(tabs[(next + tabs.length) % tabs.length]);
            }
        }
    });
});

describe("useHomeTabOffMenu", () => {
    it("brings the rail back to Home once the menu gives way, as when a match starts", () => {
        useRailTab.getState().setTab(RailTab.Rank);
        const { rerender } = renderHook(
            ({ isMenu }) => useHomeTabOffMenu(isMenu),
            { initialProps: { isMenu: true } },
        );
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        rerender({ isMenu: false });
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
    });
});
