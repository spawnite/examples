// @vitest-environment jsdom
import { act, render, renderHook, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";
import { setTraitForTest, it as worldIt } from "@spawnite/engine/testing";
import {
    countBites,
    countCreaturesLeft,
    LevelTag,
    BellLine,
    isLastMarked,
    lastMarkSeconds,
    NightLead,
    NightStrip,
    type NightStripProps,
    useCreatureMarks,
    WaveCleared,
    type WaveClearedProps,
} from "../../src/hud/NightStrip";
import {
    HealthTrait,
    readGameSeconds,
    requireAuthority,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { WorldProvider } from "@spawnite/engine";
import {
    BiteKind,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";

//  The night's strip under the compass: the seal and the lantern's bar
//  first, then the wave and the creatures left, red only under a third.

/** Two nights' records, as the strip tells them apart. */
const [first, second] = [1, 2] as unknown as Entity[];

const wave: NightStripProps = {
    night: first,
    stage: SiegeStage.Wave,
    wave: 2,
    waves: 4,
    left: 12,
    share: 0.8,
    level: 3,
    bites: 0,
    nextWaveSeconds: 0,
    waveSecondsLeft: null,
    carried: 0,
};

const show = (overrides: Partial<NightStripProps> = {}) => {
    const view = render(<NightStrip {...wave} {...overrides} />);
    onTestFinished(view.unmount);
    return view;
};

describe("the wave cleared", () => {
    const read = (overrides: Partial<WaveClearedProps>) => {
        const view = render(
            <WaveCleared
                stage={SiegeStage.Gap}
                wave={1}
                waves={3}
                nextWaveSeconds={8}
                {...overrides}
            />,
        );
        const text = view.queryByLabelText("The wave cleared")?.textContent;
        view.unmount();
        return text;
    };

    it("says between two waves which is cleared and the seconds to the next, never 0", () => {
        expect(read({})).toBe("Wave 1 clearedNext wave in 8");
        expect(read({ wave: 2, nextWaveSeconds: 0 })).toBe(
            "Wave 2 clearedNext wave in 1",
        );
    });

    it("says nothing before the first wave, in a wave and after the last", () => {
        expect(read({ wave: 0 })).toBeUndefined();
        expect(read({ stage: SiegeStage.Ready, wave: 0 })).toBeUndefined();
        expect(read({ stage: SiegeStage.Wave })).toBeUndefined();
        expect(read({ wave: 3 })).toBeUndefined();
    });
});

describe("the night's lead line", () => {
    const read = (stage: SiegeStage, wave: number) => {
        const view = render(<NightLead stage={stage} wave={wave} />);
        const text = view.queryByLabelText("The night's start")?.textContent;
        view.unmount();
        return text;
    };

    it("tells the player what to do while the first wave gathers", () => {
        expect(read(SiegeStage.Ready, 0)).toBe("Protect your lantern");
    });

    it("says nothing once the first wave is out, between waves or after the night", () => {
        expect(read(SiegeStage.Wave, 1)).toBeUndefined();
        expect(read(SiegeStage.Gap, 1)).toBeUndefined();
        expect(read(SiegeStage.Held, 3)).toBeUndefined();
    });
});
describe("the night's strip", () => {
    it("reads the seal and the lantern's share first, then the wave and the creatures left", () => {
        const view = show();
        const strip = view.getByRole("group", { name: "The lantern's night" });
        //  The seal's level, 3, stands in its glass.
        expect(strip.textContent).toBe("3Lantern80%Wave 2 / 412 left");
        expect(view.getByRole("img", { name: "Level 3" })).not.toBeNull();
        expect(
            view
                .getByRole("meter", { name: "Lantern flame" })
                .getAttribute("aria-valuenow"),
        ).toBe("80");
    });

    it("counts the first wave down to its last second, never to 0, and leaves a gap's count to the cleared row", () => {
        const strip = (seconds: number, at: number) =>
            show({ stage: SiegeStage.Gap, wave: at, nextWaveSeconds: seconds })
                .getAllByRole("group", { name: "The lantern's night" })
                .at(-1)?.textContent;
        expect(strip(12, 1)).toMatch(/^3Lantern80%Wave 2 next$/);
        //  The tick the count runs out, before the wave opens.
        expect(strip(0, 0)).toMatch(/^3Lantern80%Wave 1 in 0:01$/);
        expect(strip(30, 0)).toMatch(/^3Lantern80%Wave 1 in 0:30$/);
    });

    it("shows the wave's time limit only in its last 2 minutes, red under 30 s", () => {
        const find = (overrides: Partial<NightStripProps>) =>
            within(show(overrides).container).queryByRole("timer", {
                name: "Time to clear the wave",
            }) ?? undefined;
        const timer = (waveSecondsLeft: number | null) =>
            find({ waveSecondsLeft });
        expect(timer(null)).toBeUndefined();
        expect(timer(121)).toBeUndefined();
        expect(timer(120)?.textContent).toBe("2:00 to clear");
        expect(timer(31)?.classList.contains("ll-urgent")).toBe(false);
        expect(timer(29)?.textContent).toBe("0:29 to clear");
        expect(timer(29)?.classList.contains("ll-urgent")).toBe(true);
        expect(timer(0)?.textContent).toBe("0:00 to clear");
        //  Between waves no limit runs.
        expect(
            find({ stage: SiegeStage.Gap, wave: 1, waveSecondsLeft: 60 }),
        ).toBeUndefined();
    });

    it("calls no wave past the night's last, in the settle after it falls", () => {
        const strip = (at: number) =>
            show({
                stage: SiegeStage.Gap,
                wave: at,
                waves: 3,
                nextWaveSeconds: 5,
            })
                .getAllByRole("group", { name: "The lantern's night" })
                .at(-1)?.textContent;
        //  The lantern leads; the wave's words follow it.
        expect(strip(3)).toMatch(/^3Lantern\d+%The last wave is down$/);
        expect(strip(2)).toMatch(/Wave 3 next/);
        expect(strip(2)).not.toMatch(/last wave/);
    });

    it.each([
        { share: 0.34, isLow: false },
        { share: 1 / 3, isLow: false },
        { share: 0.33, isLow: true },
    ])(
        "turns the bar and the count red only under a third: $share",
        ({ share, isLow }) => {
            const view = show({ share });
            const strip = view.getByRole("group", {
                name: "The lantern's night",
            });
            const bar = view.getByRole("meter", { name: "Lantern flame" });
            expect(strip.classList.contains("ll-low")).toBe(isLow);
            expect(bar.classList.contains("ll-low")).toBe(isLow);
            expect(view.getByText("12").style.color).toBe(
                isLow ? "var(--hud-harm-ink)" : "",
            );
        },
    );

    it("pulses the bar once at each rise of its own night's bites, never on mount or on another night", () => {
        const meter = () => view.getByRole("meter", { name: "Lantern flame" });
        //  A page that joins mid-night shows the bites so far unpulsed.
        const view = show({ bites: 2 });
        const bar = meter();
        expect(bar.classList).not.toContain("ll-bit");
        view.rerender(<NightStrip {...wave} bites={2} share={0.7} />);
        expect(meter()).toBe(bar);
        //  A new bite draws the bar again, which starts its pulse again.
        view.rerender(<NightStrip {...wave} bites={3} />);
        const bitten = meter();
        expect(bitten).not.toBe(bar);
        expect(bitten.classList).toContain("ll-bit");
        //  Another night's count shown in its place starts no pulse, and
        //  its own next bite does.
        view.rerender(<NightStrip {...wave} night={second} bites={9} />);
        expect(meter()).toBe(bitten);
        view.rerender(<NightStrip {...wave} night={second} bites={10} />);
        expect(meter()).not.toBe(bitten);
    });

    it("counts the bites over every kind, and the creatures to come and standing", () => {
        expect(
            countBites({
                [BiteKind.Runner]: { count: 2, share: 2 / 3 },
                [BiteKind.Heavy]: { count: 1, share: 0.04 },
            }),
        ).toBe(3);
        expect(countBites({})).toBe(0);
        expect(
            countCreaturesLeft(
                {
                    shadesLeft: 3,
                    castersLeft: 1,
                    breakersLeft: 0,
                    runnersLeft: 2,
                    bitersLeft: 1,
                },
                4,
            ),
        ).toBe(11);
    });
});

describe("the last creature's mark", () => {
    it("shows once the room's record has held the wave's last creature 5 s of the game clock, and never while it holds none", () => {
        expect(isLastMarked({ lastAtSeconds: -1 }, 100)).toBe(false);
        expect(
            isLastMarked({ lastAtSeconds: 90 }, 90 + lastMarkSeconds - 0.1),
        ).toBe(false);
        expect(isLastMarked({ lastAtSeconds: 90 }, 90 + lastMarkSeconds)).toBe(
            true,
        );
    });
});

describe("the creature marks", () => {
    worldIt(
        "mark the last creature from the room's moment, at once on a strip mounted again",
        ({ createTestWorld }) => {
            const { world, step } = createTestWorld({ plugins: [] });
            const authority = requireAuthority(world);
            const start = readGameSeconds(world);
            const siege = spawn(authority, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 1,
                        waves: 3,
                        lastAtSeconds: start,
                    }),
                ],
            });
            spawn(authority, {
                position: [4, 0, 0],
                traits: [
                    SiegeShadeTrait({ siege }),
                    HealthTrait({ current: 10, maximum: 10 }),
                ],
            });
            const mount = () =>
                renderHook(() => useCreatureMarks(siege), {
                    wrapper: ({ children }) => (
                        <WorldProvider world={world}>{children}</WorldProvider>
                    ),
                });
            const stepTo = (seconds: number) =>
                act(() => {
                    while (readGameSeconds(world) - start < seconds) step();
                });
            const first = mount();
            stepTo(lastMarkSeconds - 1);
            expect(first.result.current).toEqual([]);
            first.unmount();
            const again = mount();
            onTestFinished(again.unmount);
            stepTo(lastMarkSeconds + 0.1);
            expect(again.result.current.map((mark) => mark.isLast)).toEqual([
                true,
            ]);
        },
    );
});

describe("the flame-biters' marks", () => {
    worldIt(
        "mark each flame-biter beside each runner on the night that teaches them, and none on another",
        ({ createTestWorld }) => {
            const { world } = createTestWorld({ plugins: [] });
            const authority = requireAuthority(world);
            const siege = spawn(authority, {
                traits: [
                    SiegeTrait({ stage: SiegeStage.Wave, wave: 2, waves: 3 }),
                ],
            });
            const standAt = (
                x: number,
                kind: { isRunner?: boolean; isFlameBiter?: boolean },
            ) =>
                spawn(authority, {
                    position: [x, 0, 0],
                    traits: [
                        SiegeShadeTrait({ siege, ...kind }),
                        HealthTrait({ current: 10, maximum: 10 }),
                    ],
                });
            standAt(4, {});
            standAt(8, { isRunner: true });
            standAt(12, { isFlameBiter: true });
            const markedAt = (marksBiters: boolean) => {
                const marks = renderHook(
                    () => useCreatureMarks(siege, marksBiters),
                    {
                        wrapper: ({ children }) => (
                            <WorldProvider world={world}>
                                {children}
                            </WorldProvider>
                        ),
                    },
                );
                const xs = marks.result.current.map((mark) => mark.x);
                marks.unmount();
                return xs;
            };
            expect(markedAt(true)).toEqual([8, 12]);
            expect(markedAt(false)).toEqual([8]);
        },
    );

    worldIt(
        "turn a first-night flame-biter's diamond red where it stands last, as any last creature",
        ({ createTestWorld }) => {
            const { world, step } = createTestWorld({ plugins: [] });
            const authority = requireAuthority(world);
            const start = readGameSeconds(world);
            const siege = spawn(authority, {
                traits: [
                    SiegeTrait({ stage: SiegeStage.Wave, wave: 2, waves: 3 }),
                ],
            });
            const biter = spawn(authority, {
                position: [12, 0, 0],
                traits: [
                    SiegeShadeTrait({ siege, isFlameBiter: true }),
                    HealthTrait({ current: 10, maximum: 10 }),
                ],
            });
            setTraitForTest(siege, SiegeTrait, {
                lastAtSeconds: start,
                last: biter,
            });
            act(() => {
                while (readGameSeconds(world) - start < lastMarkSeconds) step();
            });
            const marks = renderHook(() => useCreatureMarks(siege, true), {
                wrapper: ({ children }) => (
                    <WorldProvider world={world}>{children}</WorldProvider>
                ),
            });
            onTestFinished(marks.unmount);
            expect(
                marks.result.current.map(({ x, isLast, isFlameBiter }) => ({
                    x,
                    isLast,
                    isFlameBiter,
                })),
            ).toEqual([{ x: 12, isLast: true, isFlameBiter: true }]);
        },
    );
});

describe("the last creature's mark past the page's interest", () => {
    worldIt(
        "stands where the room's record holds the creature, on a page that holds none",
        ({ createTestWorld }) => {
            const { world, step } = createTestWorld({ plugins: [] });
            const authority = requireAuthority(world);
            const start = readGameSeconds(world);
            const siege = spawn(authority, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 1,
                        waves: 3,
                        lastAtSeconds: start,
                        lastX: 39,
                        lastY: 1,
                        lastZ: -2,
                    }),
                ],
            });
            const marks = renderHook(() => useCreatureMarks(siege), {
                wrapper: ({ children }) => (
                    <WorldProvider world={world}>{children}</WorldProvider>
                ),
            });
            onTestFinished(marks.unmount);
            act(() => {
                while (readGameSeconds(world) - start < lastMarkSeconds) step();
            });
            expect(marks.result.current).toMatchObject([
                { isLast: true, x: 39, y: 1, z: -2 },
            ]);
        },
    );
});

describe("the last creature's one mark", () => {
    for (const { name, held } of [
        { name: "a page that holds another creature", held: ["other"] },
        { name: "a page that holds two others", held: ["other", "other"] },
        { name: "a page that holds the room's last", held: ["last"] },
    ])
        worldIt(
            `stands once, on the creature the room names, on ${name}`,
            ({ createTestWorld }) => {
                const { world, step } = createTestWorld({ plugins: [] });
                const authority = requireAuthority(world);
                const start = readGameSeconds(world);
                const siege = spawn(authority, {
                    traits: [
                        SiegeTrait({
                            stage: SiegeStage.Wave,
                            wave: 1,
                            waves: 3,
                        }),
                    ],
                });
                const standAt = (x: number) =>
                    spawn(authority, {
                        position: [x, 0, 0],
                        traits: [
                            SiegeShadeTrait({ siege }),
                            HealthTrait({ current: 10, maximum: 10 }),
                        ],
                    });
                //  The room's last: held on the page only where the case says.
                const last = held.includes("last") ? standAt(4) : world.spawn();
                held.forEach((kind, index) => {
                    if (kind === "other") standAt(10 + index);
                });
                setTraitForTest(siege, SiegeTrait, {
                    lastAtSeconds: start,
                    last,
                    lastX: 39,
                    lastY: 1,
                    lastZ: -2,
                });
                const marks = renderHook(() => useCreatureMarks(siege), {
                    wrapper: ({ children }) => (
                        <WorldProvider world={world}>{children}</WorldProvider>
                    ),
                });
                onTestFinished(marks.unmount);
                act(() => {
                    while (readGameSeconds(world) - start < lastMarkSeconds)
                        step();
                });
                expect(marks.result.current).toMatchObject([
                    held.includes("last")
                        ? { isLast: true, x: 4, z: 0 }
                        : { isLast: true, x: 39, y: 1, z: -2 },
                ]);
            },
        );
});

describe("the top bar's level and the next night's line", () => {
    it("reads the seal and the level on the bar's side", () => {
        const view = render(<LevelTag level={12} />);
        onTestFinished(view.unmount);
        const tag = view.getByRole("group", { name: "Your home lantern" });
        expect(tag.textContent).toBe("12Level 12");
        expect(view.getByRole("img", { name: "Level 12" })).not.toBeNull();
    });

    it("reads the bell's state with its clock, and none where it has none", () => {
        const view = render(
            <>
                <BellLine bell="Bell rests" seconds={125} isResting />
                <BellLine
                    bell="Tonight is ready: ring the bell"
                    seconds={0}
                    isResting={false}
                />
            </>,
        );
        onTestFinished(view.unmount);
        expect(
            view
                .getAllByRole("group", { name: "The next night" })
                .map((line) => line.textContent),
        ).toEqual(["Bell rests2:05", "Tonight is ready: ring the bell"]);
    });
});
