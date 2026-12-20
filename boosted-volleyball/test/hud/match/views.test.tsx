// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MeterPlate } from "../../../src/hud/match/MeterPlate";
import { Moment } from "../../../src/hud/match/Moment";
import { CenterKind, readClock } from "../../../src/hud/scoreboard";
import { ScoreBlock } from "../../../src/hud/match/ScoreBlock";
import { SetKeyState, type PipRow } from "../../../src/hud/match/matchMarks";
import { Side } from "../../../src/rules/sides";

//  The match HUD's views from their states: the score's pips and serve,
//  the moment under it, and the plate's set key and bars. The engine's
//  prompt draws as a cap that names its input.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...actual,
        InputPrompt: ({ input }: { input: { name: string } }) => (
            <kbd>{input.name}</kbd>
        ),
    };
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

const score = {
    points: { [Side.Orange]: 4, [Side.Blue]: 3 },
    serving: Side.Orange,
    center: { label: "TO", value: "7", isUrgent: false },
};
const row = (used: number, rest: Partial<PipRow> = {}): PipRow => ({
    side: Side.Orange,
    used,
    total: 3,
    isLast: used === 2,
    isFull: used === 3,
    ...rest,
});

/** Each pip's classes under `side`. */
function readPips(container: HTMLElement, side: "orange" | "blue") {
    const pips = container.querySelector(`.ss-pips.is-${side}`);
    return {
        isHidden: pips?.classList.contains("is-hidden") ?? true,
        isIdle: pips?.classList.contains("is-idle") ?? false,
        isFull: pips?.classList.contains("is-full") ?? false,
        pips: [...(pips?.querySelectorAll(".ss-pip") ?? [])].map((pip) =>
            ["is-on", "is-last"].filter((name) => pip.classList.contains(name)),
        ),
    };
}

/** Load the kit last, so its default ink wins any tie in specificity. */
function renderStyled(view: ReactElement) {
    const css = ["match/match.css", "kit/kit.css"]
        .map((file) =>
            readFileSync(join(__dirname, "../../../src/hud", file), "utf8"),
        )
        .join("\n");
    return render(
        <div className="ss-hud">
            <style>{css}</style>
            {view}
        </div>,
    );
}

describe("ScoreBlock", () => {
    it.each([Side.Orange, Side.Blue])(
        "shows the scoring digit in %s when that side scores",
        (side) => {
            const { container } = renderStyled(
                <ScoreBlock {...score} pips={null} scoring={side} />,
            );
            const digit = container.querySelector(
                `.is-${side} .ss-score-digit > *`,
            );
            expect(digit?.textContent).toBe(String(score.points[side]));
            const style = getComputedStyle(digit!);
            // jsdom keeps custom properties as var() references.
            expect(style.color).toBe("var(--ss-team)");
            expect(style.getPropertyValue("--ss-team")).toBe(
                `var(--ss-${side})`,
            );
        },
    );

    it("pulses just the scoring plate and respects reduced motion", () => {
        const { container } = renderStyled(
            <ScoreBlock {...score} pips={null} scoring={Side.Blue} />,
        );
        const [orange, blue] = container.querySelectorAll(".ss-score-side");
        expect(getComputedStyle(blue).animation).toContain("ss-score-flash");
        expect(getComputedStyle(orange).animation).not.toContain(
            "ss-score-flash",
        );
        container.classList.add("ss-still");
        expect(getComputedStyle(blue).animation).toBe("none");
    });

    it("lights the pips under the side holding the ball, and keeps the other side's three empty and quiet", () => {
        const { container } = render(<ScoreBlock {...score} pips={row(1)} />);
        expect(readPips(container, "orange")).toEqual({
            isHidden: false,
            isIdle: false,
            isFull: false,
            pips: [["is-on"], [], []],
        });
        expect(readPips(container, "blue")).toEqual({
            isHidden: false,
            isIdle: true,
            isFull: false,
            pips: [[], [], []],
        });
    });

    it("keeps both rows as the ball crosses, so the row never appears or vanishes", () => {
        const { container, rerender } = render(
            <ScoreBlock {...score} pips={row(2)} />,
        );
        rerender(
            <ScoreBlock
                {...score}
                pips={row(0, { side: Side.Blue, isLast: false })}
            />,
        );
        expect(readPips(container, "orange")).toMatchObject({
            isHidden: false,
            isIdle: true,
            pips: [[], [], []],
        });
        expect(readPips(container, "blue")).toMatchObject({
            isHidden: false,
            isIdle: false,
            pips: [[], [], []],
        });
    });

    it("draws the side's last touch in gold, and a full row", () => {
        const last = render(<ScoreBlock {...score} pips={row(2)} />);
        expect(readPips(last.container, "orange").pips).toEqual([
            ["is-on"],
            ["is-on"],
            ["is-last"],
        ]);
        cleanup();
        const full = render(<ScoreBlock {...score} pips={row(3)} />);
        expect(readPips(full.container, "orange")).toMatchObject({
            isFull: true,
            pips: [["is-on"], ["is-on"], ["is-on"]],
        });
    });

    it("plays a new final touch's flash anew, even on the same row", () => {
        const flash = (flashAt: number) => row(3, { flashAt });
        const { container, rerender } = render(
            <ScoreBlock {...score} pips={flash(1)} />,
        );
        const first = container.querySelector(".ss-pips.is-orange");
        rerender(<ScoreBlock {...score} pips={flash(1)} />);
        expect(container.querySelector(".ss-pips.is-orange")).toBe(first);
        rerender(<ScoreBlock {...score} pips={flash(1.25)} />);
        expect(container.querySelector(".ss-pips.is-orange")).not.toBe(first);
    });

    it("keeps the same row and pip nodes through touches, crossings and a flash's end", () => {
        const blue = (used: number): PipRow => ({
            ...row(used),
            side: Side.Blue,
        });
        const { container, rerender } = render(
            <ScoreBlock {...score} pips={row(0)} />,
        );
        const orange = container.querySelector(".ss-pips.is-orange");
        const blueRow = container.querySelector(".ss-pips.is-blue");
        const pips = [...(orange?.querySelectorAll(".ss-pip") ?? [])];
        const steps: Array<[PipRow | null, Partial<Record<Side, PipRow>>]> = [
            [row(1), {}],
            [row(2), {}],
            [blue(0), {}],
            [blue(1), {}],
            [row(0), {}],
            [row(1), {}],
            [blue(0), { [Side.Orange]: row(3, { flashAt: 2 }) }],
            [blue(0), {}],
            [null, {}],
        ];
        for (const [pipsRow, flashes] of steps) {
            rerender(
                <ScoreBlock {...score} pips={pipsRow} flashes={flashes} />,
            );
            const now = container.querySelector(".ss-pips.is-orange");
            expect(now).toBe(orange);
            expect(container.querySelector(".ss-pips.is-blue")).toBe(blueRow);
            expect(pips).toHaveLength(3);
            pips.forEach((pip, index) =>
                expect(now?.children[index]).toBe(pip),
            );
        }
    });

    it("moves the new and gold pips in place, so each starts its animation from its class", () => {
        const { container, rerender } = render(
            <ScoreBlock {...score} pips={row(1)} />,
        );
        const pips = [
            ...container.querySelectorAll(".ss-pips.is-orange .ss-pip"),
        ];
        expect(pips[0]?.matches(".is-on.is-new")).toBe(true);
        rerender(<ScoreBlock {...score} pips={row(2)} />);
        expect(
            pips.map((pip) =>
                [...pip.classList]
                    .filter((name) => name.startsWith("is-"))
                    .join(" "),
            ),
        ).toEqual(["is-on", "is-on is-new", "is-last"]);
        expect(
            container
                .querySelector(".ss-pips.is-orange")
                ?.getAttribute("aria-label"),
        ).toBe("2 of 3 touches used");
        rerender(<ScoreBlock {...score} pips={null} />);
        expect(
            pips.map((pip) =>
                [...pip.classList]
                    .filter((name) => name.startsWith("is-"))
                    .join(" "),
            ),
        ).toEqual(["", "", ""]);
        expect(
            container
                .querySelector(".ss-pips.is-orange")
                ?.hasAttribute("aria-label"),
        ).toBe(false);
    });

    it("replays a final touch's flash that follows another, and keeps the row after it", () => {
        const flash = (flashAt: number) => ({
            [Side.Orange]: row(3, { flashAt }),
        });
        const { container, rerender } = render(
            <ScoreBlock {...score} pips={row(2)} />,
        );
        const before = container.querySelector(".ss-pips.is-orange");
        rerender(<ScoreBlock {...score} pips={row(2)} flashes={flash(1)} />);
        const first = container.querySelector(".ss-pips.is-orange");
        expect(first).toBe(before);
        expect(first?.classList.contains("is-flash")).toBe(true);
        rerender(<ScoreBlock {...score} pips={row(2)} flashes={flash(1.5)} />);
        const second = container.querySelector(".ss-pips.is-orange");
        expect(second).not.toBe(first);
        expect(second?.classList.contains("is-flash")).toBe(true);
        rerender(<ScoreBlock {...score} pips={row(2)} />);
        expect(container.querySelector(".ss-pips.is-orange")).toBe(second);
        expect(second?.classList.contains("is-flash")).toBe(false);
    });

    it("flashes both sides' final touches at once, over the live pips", () => {
        const flashes = {
            [Side.Orange]: row(3, { flashAt: 10 }),
            [Side.Blue]: row(3, { side: Side.Blue, flashAt: 10.25 }),
        };
        const { container } = render(
            <ScoreBlock
                {...score}
                pips={row(1, { side: Side.Blue })}
                flashes={flashes}
            />,
        );
        for (const side of ["orange", "blue"] as const)
            expect(
                container.querySelector(`.ss-pips.is-${side}`)?.className,
            ).toContain("is-flash");
    });

    it("hangs the lockout tag under the side's score while the player's own touch is the newest", () => {
        const { container } = render(
            <ScoreBlock {...score} pips={row(2, { ownAt: 1 })} />,
        );
        const tags = [...container.querySelectorAll(".ss-lockout")];
        expect(tags).toHaveLength(1);
        expect(tags[0].classList.contains("is-orange")).toBe(true);
        expect(tags[0].textContent).toBe("NOT YOU");
        expect(tags[0].querySelector("svg")).not.toBeNull();
        expect(container.querySelector(".ss-pip.is-own")).toBeNull();
    });

    it.each([
        ["a teammate's touch", row(1)],
        ["the other side's row", row(1, { side: Side.Blue })],
    ])("hangs no lockout tag on %s", (_, pips) => {
        const { container } = render(<ScoreBlock {...score} pips={pips} />);
        expect(container.querySelector(".ss-lockout")).toBeNull();
    });

    it("hangs the tag under the blue score for a blue player", () => {
        const { container } = render(
            <ScoreBlock
                {...score}
                pips={row(1, { side: Side.Blue, ownAt: 0 })}
            />,
        );
        expect(
            container
                .querySelector(".ss-lockout")
                ?.classList.contains("is-blue"),
        ).toBe(true);
    });

    it("marks the serve clock apart from the side clock", () => {
        const serve = render(
            <ScoreBlock
                {...score}
                pips={null}
                center={{
                    ...readClock(CenterKind.Serve, 8),
                    isServe: true,
                }}
            />,
        );
        expect(
            serve.container.querySelector(".ss-score-mid.is-serve")
                ?.textContent,
        ).toBe("SERVE8s");
        cleanup();
        const side = render(
            <ScoreBlock
                {...score}
                pips={null}
                center={{ label: "", value: ":08", isUrgent: false }}
            />,
        );
        expect(
            side.container.querySelector(".ss-score-mid.is-serve"),
        ).toBeNull();
    });

    it("draws a full row from state with no flash, as a page joining mid-rally does", () => {
        const { container } = render(<ScoreBlock {...score} pips={row(3)} />);
        const pips = container.querySelector(".ss-pips.is-orange");
        expect(pips?.className).toContain("is-full");
        expect(pips?.className).not.toContain("is-flash");
    });

    it.each([
        ["orange", Side.Orange, [true, false]],
        ["blue", Side.Blue, [false, true]],
        ["no side", null, [false, false]],
    ] as const)(
        "lights the scoring digit of %s for the point's beat",
        (_, scoring, lit) => {
            const { container } = render(
                <ScoreBlock {...score} pips={null} scoring={scoring} />,
            );
            const sides = [...container.querySelectorAll(".ss-score-side")];
            expect(
                sides.map((side) => side.classList.contains("is-scoring")),
            ).toEqual(lit);
        },
    );

    it("draws both rows empty and quiet with no side holding the ball, as through the serve and the point", () => {
        const { container } = render(<ScoreBlock {...score} pips={null} />);
        for (const side of ["orange", "blue"] as const)
            expect(readPips(container, side)).toEqual({
                isHidden: false,
                isIdle: true,
                isFull: false,
                pips: [[], [], []],
            });
    });

    it("hides both rows with the touch limit off", () => {
        const { container } = render(
            <ScoreBlock {...score} pips={null} pipTotal={0} />,
        );
        expect(readPips(container, "orange").isHidden).toBe(true);
        expect(readPips(container, "blue").isHidden).toBe(true);
    });

    it("marks the serving plate", () => {
        const { container } = render(<ScoreBlock {...score} pips={null} />);
        const serving = container.querySelector(".ss-serve-tri");
        expect(serving?.closest(".ss-score-side")?.className).toContain(
            "is-orange",
        );
    });
});

describe("Moment", () => {
    it("draws the point's slab in the scorer's side, with its caption", () => {
        const { container } = render(
            <Moment
                moment={{
                    kind: "point",
                    side: Side.Blue,
                    scorer: "KAI",
                    words: "scored",
                    slab: "POINT",
                }}
            />,
        );
        expect(container.querySelector(".ss-slab")?.className).toContain(
            "is-blue",
        );
        expect(container.querySelector(".ss-slab")?.textContent).toBe("POINT");
        expect(container.querySelector(".ss-caption")?.textContent).toBe(
            "KAI scored",
        );
    });

    it("draws the serve line with its count, and nothing in play", () => {
        const serve = render(
            <Moment
                moment={{
                    kind: "serve",
                    words: "YOUR SERVE",
                    count: 3,
                    call: null,
                }}
            />,
        );
        expect(serve.container.textContent).toBe("YOUR SERVE3");
        cleanup();
        expect(render(<Moment moment={null} />).container.innerHTML).toBe("");
    });

    it("draws the first serve's beat with the serving side under it, in its colour", () => {
        const { container } = render(
            <Moment
                moment={{
                    kind: "count",
                    beat: "3",
                    serve: { side: Side.Blue, words: "BLUE SERVES" },
                }}
            />,
        );
        expect(container.querySelector(".ss-count-beat")?.textContent).toBe(
            "3",
        );
        const serve = container.querySelector(".ss-count-serve");
        expect(serve?.textContent).toBe("BLUE SERVES");
        expect(serve?.classList.contains("is-blue")).toBe(true);
    });

    it.each(["orange", "blue"] as const)(
        "draws the lockout tag's glyph in the fault colour and its words white under the %s score",
        (team) => {
            const side = team === "orange" ? Side.Orange : Side.Blue;
            const { container } = renderStyled(
                <ScoreBlock {...score} pips={row(1, { side, ownAt: 0 })} />,
            );
            const shapes = [
                ...container.querySelectorAll(".ss-lockout-glyph svg *"),
            ];
            expect(shapes.length).toBeGreaterThan(0);
            for (const shape of shapes)
                expect(getComputedStyle(shape).color).toBe("var(--ss-fault)");
            const words = container.querySelector(
                ".ss-lockout > :not(.ss-lockout-glyph)",
            );
            expect(words?.textContent).toBe("NOT YOU");
            expect(getComputedStyle(words!).color).toBe("rgb(255, 255, 255)");
        },
    );

    it.each([
        [Side.Orange, "YOUR SERVE", "var(--ss-orange-hot)"],
        [Side.Blue, "BLUE SERVES", "var(--ss-blue-hot)"],
    ])(
        "colours the %s serve line's text, past the HUD's own ink rule",
        (side, words, color) => {
            const { container } = renderStyled(
                <Moment
                    moment={{
                        kind: "count",
                        beat: "3",
                        serve: { side, words },
                    }}
                />,
            );
            const text = container.querySelector(".ss-count-serve > *");
            expect(text?.textContent).toBe(words);
            expect(getComputedStyle(text!).color).toBe(color);
        },
    );

    it("draws GO! as its own start beat, with no serving side", () => {
        const { container } = render(
            <Moment moment={{ kind: "count", beat: "GO!", serve: null }} />,
        );
        const beat = container.querySelector(".ss-count-beat");
        expect(beat?.textContent).toBe("GO!");
        expect(beat?.classList.contains("is-go")).toBe(true);
        expect(container.querySelector(".ss-count-serve")).toBeNull();
    });

    it("draws the winning point's slab with the match's word", () => {
        const { container } = render(
            <Moment
                moment={{
                    kind: "point",
                    side: Side.Orange,
                    scorer: "You",
                    words: "scored",
                    slab: "MATCH",
                }}
            />,
        );
        expect(container.querySelector(".ss-slab")?.textContent).toBe("MATCH");
    });

    it("draws the serve's call above the serve line, gold at a match point, and alone for the other players", () => {
        const both = render(
            <Moment
                moment={{
                    kind: "serve",
                    words: "YOUR SERVE",
                    count: null,
                    call: { words: "MATCH POINT", isGold: true },
                }}
            />,
        );
        const call = both.container.querySelector(".ss-call");
        expect(call?.textContent).toBe("MATCH POINT");
        expect(call?.className).toContain("is-gold");
        expect(both.container.querySelector(".ss-serve-line")).not.toBeNull();
        cleanup();
        const alone = render(
            <Moment
                moment={{
                    kind: "serve",
                    words: null,
                    count: null,
                    call: { words: "WIN BY 2", isGold: false },
                }}
            />,
        );
        expect(alone.container.textContent).toBe("WIN BY 2");
        expect(alone.container.querySelector(".ss-serve-line")).toBeNull();
        expect(
            alone.container.querySelector(".ss-call")?.className,
        ).not.toContain("is-gold");
    });
});

describe("MeterPlate", () => {
    const setKey = (state: SetKeyState, left = 0) => ({
        state,
        left,
        cooldownSeconds: 8,
    });

    /** Sizes the rim, with the key's corner, where jsdom has no layout. */
    const drawRimAt = (
        contentRect: DOMRect,
        top: string,
        bottom = top,
        stroke = "2px",
    ) =>
        vi.stubGlobal(
            "ResizeObserver",
            class {
                constructor(
                    private read: (entries: { contentRect: DOMRect }[]) => void,
                ) {}
                observe(rim: SVGSVGElement) {
                    rim.style.fontSize = "50px";
                    rim.style.strokeWidth = stroke;
                    const key = rim.parentElement?.querySelector("kbd");
                    if (key) {
                        key.style.borderTopLeftRadius = top;
                        key.style.borderBottomLeftRadius = bottom;
                    }
                    this.read([{ contentRect }]);
                }
                disconnect = vi.fn();
            },
        );

    it("fills boost's ten segments and lift's bar from their shares", () => {
        const { container } = render(
            <MeterPlate
                boost={0.62}
                lift={0.4}
                setKey={setKey(SetKeyState.Ready)}
            />,
        );
        const segments = [...container.querySelectorAll(".ss-boost-seg")];
        expect(segments).toHaveLength(10);
        expect(
            segments.map((segment) =>
                (segment as HTMLElement).style.getPropertyValue("--fill"),
            ),
        ).toEqual([
            ...Array.from({ length: 6 }, () => "100.0%"),
            "20.0%",
            "0.0%",
            "0.0%",
            "0.0%",
        ]);
        const lift = container.querySelector<HTMLElement>(".ss-lift-fill");
        expect(lift?.style.scale).toBe("0.4 1");
    });

    it("draws lift over boost, each with its mark, its word and its track", () => {
        const { container } = render(
            <MeterPlate
                boost={1}
                lift={1}
                setKey={setKey(SetKeyState.Ready)}
            />,
        );
        const strips = [...container.querySelectorAll(".ss-meter")];
        expect(strips.map((strip) => strip.textContent)).toEqual([
            "LIFT",
            "BOOST",
        ]);
        for (const strip of strips) {
            expect(strip.querySelector("svg")).toHaveAttribute(
                "aria-hidden",
                "true",
            );
            expect(strip.querySelectorAll(".ss-track")).toHaveLength(1);
        }
        const tag = container.querySelector(".ss-setkey");
        expect(tag?.textContent).toBe("balls.setSET");
        expect(tag?.nextElementSibling).toHaveClass("ss-bars");
    });

    it.each([
        [SetKeyState.Ready, "is-ready", false, false],
        [SetKeyState.Cooling, "is-cooling", true, false],
        [SetKeyState.Locked, "is-locked", true, true],
    ])("draws the set key %s", (state, className, hasRim, hasLock) => {
        drawRimAt(new DOMRect(0, 0, 140, 54), "12px");
        const { container } = render(
            <MeterPlate boost={1} lift={1} setKey={setKey(state, 0.6)} />,
        );
        const key = container.querySelector(".ss-setkey");
        expect(key?.className).toContain(className);
        expect(key?.querySelector(".ss-setkey-rim") !== null).toBe(hasRim);
        if (hasRim) {
            expect(key?.innerHTML).not.toMatch(/-gradient\(/i);
            const rim = key?.querySelector(".ss-setkey-rim path");
            expect(rim?.getAttribute("d")).toMatch(/^M70 0 H129 A11 11 /);
            const sweep = key?.querySelector(".ss-setkey-rim animate");
            expect(sweep?.getAttribute("from")).toBe("0.6");
            expect(sweep?.getAttribute("dur")).toBe("4.8s");
        }
        expect(key?.querySelector(".ss-setkey-lock")).toBeNull();
        expect(key?.querySelector(".sr-only")?.textContent).toBe(
            hasLock ? "Locked out" : undefined,
        );
        expect(key?.querySelector("kbd")?.textContent).toBe("balls.set");
    });

    it("draws a locked key's rim only while its cooldown runs", () => {
        drawRimAt(new DOMRect(0, 0, 140, 54), "12px");
        const { container } = render(
            <MeterPlate
                boost={1}
                lift={1}
                setKey={setKey(SetKeyState.Locked)}
            />,
        );
        const key = container.querySelector(".ss-setkey");
        expect(key?.querySelector(".ss-setkey-rim")).toBeNull();
        expect(key?.className).not.toContain("has-rim");
    });

    it("keeps one rim, its sweep unchanged, as a locked key unlocks into its cooldown", () => {
        drawRimAt(new DOMRect(0, 0, 140, 54), "12px");
        const { container, rerender } = render(
            <MeterPlate
                boost={1}
                lift={1}
                setKey={setKey(SetKeyState.Locked, 0.6)}
            />,
        );
        const rim = container.querySelector(".ss-setkey-rim");
        expect(rim).not.toBeNull();
        expect(container.querySelector(".ss-setkey")?.className).toContain(
            "has-rim",
        );
        rerender(
            <MeterPlate
                boost={1}
                lift={1}
                setKey={setKey(SetKeyState.Cooling, 0.6)}
            />,
        );
        expect(container.querySelector(".ss-setkey-rim")).toBe(rim);
        const sweep = rim?.querySelector("animate");
        expect(sweep?.getAttribute("from")).toBe("0.6");
        expect(sweep?.getAttribute("dur")).toBe("4.8s");
    });

    it("hides a locked key's outline under its rim, as a cooling key's", () => {
        drawRimAt(new DOMRect(0, 0, 40, 40), "12px");
        const { container } = renderStyled(
            <MeterPlate
                boost={1}
                lift={1}
                setKey={setKey(SetKeyState.Locked, 0.6)}
            />,
        );
        const key = container.querySelector<HTMLElement>(".ss-setkey kbd")!;
        key.classList.add("ss-glyph");
        key.dataset.keyCode = "KeyF";
        expect(getComputedStyle(key).boxShadow).toBe("none");
    });

    it.each([
        [
            "a face button's disc",
            ["50%"],
            "M20 0 H20 A20 20 0 0 1 40 20 V20 A20 20 0 0 1 20 40 H20 A20 20 0 0 1 0 20 V20 A20 20 0 0 1 20 0 Z",
        ],
        [
            "a shoulder's two corners",
            ["13px", "5px"],
            "M20 0 H28 A12 12 0 0 1 40 12 V36 A4 4 0 0 1 36 40 H4 A4 4 0 0 1 0 36 V12 A12 12 0 0 1 12 0 Z",
        ],
        [
            "a d-pad, which has no corner",
            ["0px"],
            "M20 0 H25 A15 15 0 0 1 40 15 V25 A15 15 0 0 1 25 40 H15 A15 15 0 0 1 0 25 V15 A15 15 0 0 1 15 0 Z",
        ],
    ] as const)("traces %s as it cools", (_, [top, bottom], outline) => {
        drawRimAt(new DOMRect(0, 0, 40, 40), top, bottom);
        const { container } = render(
            <MeterPlate
                boost={1}
                lift={1}
                setKey={setKey(SetKeyState.Cooling, 0.6)}
            />,
        );
        for (const path of container.querySelectorAll(".ss-setkey-rim path"))
            expect(path.getAttribute("d")).toBe(outline);
    });

    it("keeps the rim inside a key whose outline is thicker, as at 4K", () => {
        drawRimAt(new DOMRect(0, 0, 40, 40), "13px", "13px", "4px");
        const { container } = render(
            <MeterPlate
                boost={1}
                lift={1}
                setKey={setKey(SetKeyState.Cooling, 0.6)}
            />,
        );
        expect(
            container.querySelector(".ss-setkey-rim path")?.getAttribute("d"),
        ).toMatch(/^M20 0 H29 A11 11 /);
    });

    it.each([
        ["a letter", { keyCode: "KeyF" }, true, "13.44px"],
        ["a word", { keyCode: "ShiftLeft" }, true, "10.56px"],
        ["a mouse button", { keyCode: "MouseLeft" }, true, "13.44px"],
        ["a shoulder", { gamepadGlyph: "left-shoulder" }, true, "10.56px"],
        ["a d-pad's cross", { gamepadGlyph: "dpad-up" }, false, "13.44px"],
    ])("outlines %s in place of its light cap", (_, data, isOutlined, size) => {
        const { container } = renderStyled(
            <MeterPlate
                boost={1}
                lift={1}
                setKey={setKey(SetKeyState.Ready)}
            />,
        );
        const key = container.querySelector<HTMLElement>(".ss-setkey kbd")!;
        key.classList.add("ss-glyph");
        Object.assign(key.dataset, data);
        const { boxShadow, fontSize } = getComputedStyle(key);
        expect(boxShadow.startsWith("inset 0 0 0 max(1.5px")).toBe(isOutlined);
        // jsdom takes an em from its 16 px page.
        expect(fontSize).toBe(size);
        key.closest(".ss-setkey")?.classList.add("is-cooling");
        if (isOutlined) expect(getComputedStyle(key).boxShadow).toBe("none");
    });

    it("keeps no set key where it is hidden, and marks an empty boost", () => {
        const { container } = render(
            <MeterPlate boost={0} lift={1} setKey={null} />,
        );
        expect(container.querySelector(".ss-setkey")).toBeNull();
        expect(container.querySelector(".ss-meters")?.className).toContain(
            "is-empty-boost",
        );
    });
});
