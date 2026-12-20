// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { RiseCause, useRiseCause } from "../../src/views/Rising";

//  Why a piece rises, read from the island's record as it opens rather
//  than from when its first frame draws: a level's piece waits for the
//  land, a purchase rises at once, and what stood as the page arrived
//  draws standing.

interface Watch {
    level: number | undefined;
    isOpen: boolean;
}

function watch(first: Watch) {
    return renderHook(
        ({ level, isOpen }: Watch) => useRiseCause(level, isOpen),
        { initialProps: first },
    );
}

it("draws standing what stood as the island's record arrived", () => {
    const { result, rerender } = watch({ level: undefined, isOpen: false });
    rerender({ level: 6, isOpen: true });
    expect(result.current).toBe(RiseCause.Standing);
});

it("raises a piece its level opened as the level's, for as long as it stands", () => {
    const { result, rerender } = watch({ level: 4, isOpen: false });
    rerender({ level: 5, isOpen: true });
    expect(result.current).toBe(RiseCause.Level);
    rerender({ level: 5, isOpen: true });
    expect(result.current).toBe(RiseCause.Level);
});

it("raises a plot bought just after its level as a purchase", () => {
    const { result, rerender } = watch({ level: 4, isOpen: false });
    rerender({ level: 5, isOpen: false });
    rerender({ level: 5, isOpen: true });
    expect(result.current).toBe(RiseCause.Purchase);
});
