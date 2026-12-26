// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    toggleChristmas,
    useChristmasSwitch,
} from "../../src/christmas/season";
import { readSeasonHat, useSeasonHat } from "../../src/farm/villagerHat";
import { HatStyle } from "../../src/kits/diorama-village/characters";

describe("readSeasonHat", () => {
    it("puts each kind drawn in a Santa hat in it in the season, and no one else or out of it", () => {
        for (const kind of ["villager", "elder", "smith", "miner"] as const) {
            expect(readSeasonHat(kind, true)).toBe(HatStyle.Santa);
            expect(readSeasonHat(kind, false)).toBeUndefined();
        }
        expect(readSeasonHat("chicken", true)).toBeUndefined();
    });
});

describe("useSeasonHat", () => {
    afterEach(() => {
        act(() => useChristmasSwitch.setState({ isForced: false }));
        vi.useRealTimers();
    });

    it("puts the hat on a villager when the devtools hold the season on", () => {
        vi.useFakeTimers({ now: new Date(2027, 6, 1), toFake: ["Date"] });
        const { result } = renderHook(() => useSeasonHat("villager"));
        expect(result.current).toBeUndefined();
        act(() => {
            toggleChristmas();
        });
        expect(result.current).toBe(HatStyle.Santa);
    });
});
