// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { GamepadButton, type TakeInputOptions } from "@spawnite/engine";
import { afterEach, expect, it, vi } from "vitest";
import { RankView } from "../../../src/hud/rank/RankPage";
import {
    readRankPage,
    type RankFacts,
    type RankPlay,
} from "../../../src/hud/rank/rankPageModel";

//  The panels the page hands the input to, as the pad's route reads them.
const takers = new Set<TakeInputOptions>();

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        takeInput: (options: TakeInputOptions = {}) => {
            takers.add(options);
            return () => takers.delete(options);
        },
    };
});

afterEach(() => takers.clear());

function isTaken(button: GamepadButton) {
    return [...takers].some((taker) => taker.onGamepad?.(button) === true);
}

const placed: RankFacts = {
    isRatingAvailable: true,
    ordinal: 15,
    matchesPlayed: 9,
    blockedSecondsLeft: 0,
    blockedStatus: null,
    change: 0.36,
};

function view(isEnabled: boolean) {
    return readRankPage({
        rank: placed,
        hasQueueService: true,
        play: {
            isEnabled,
            reason: isEnabled ? null : "Sam is away",
            isOverCap: false,
            search: null,
        },
    });
}

/** An element's state classes, `is-*`, joined. */
function readMarks(element: Element) {
    return [...element.classList]
        .filter((name) => name.startsWith("is-"))
        .join(" ");
}

const shut: RankPlay = {
    isEnabled: false,
    reason: null,
    isOverCap: false,
    search: null,
};

/** The page for `rank` with Play Ranked as `play` gives it. */
function viewOf(rank: RankFacts | null, play: Partial<RankPlay> = {}) {
    return readRankPage({
        rank,
        hasQueueService: true,
        play: { ...shut, isEnabled: true, ...play },
    });
}

it("gives the focus back to Play Ranked when it opens again after closing in hand, its reason on the plate meanwhile", () => {
    const onPlay = vi.fn();
    const play = () =>
        document.querySelector<HTMLButtonElement>(".ss-rank-play button");
    const { rerender } = render(<RankView view={view(true)} onPlay={onPlay} />);
    expect(document.activeElement).toBe(play());
    rerender(<RankView view={view(false)} onPlay={onPlay} />);
    expect(play()?.classList.contains("is-locked")).toBe(true);
    expect(
        document.querySelector(".ss-rank-play .ss-k-plate.is-inform")
            ?.textContent,
    ).toBe("Sam is away");
    rerender(<RankView view={view(true)} onPlay={onPlay} />);
    expect(play()?.classList.contains("is-locked")).toBe(false);
    expect(document.activeElement).toBe(play());
});

it("takes a second Select while a pressed Play Ranked waits closed", () => {
    const onPlay = vi.fn();
    const { rerender } = render(<RankView view={view(true)} onPlay={onPlay} />);
    expect(isTaken(GamepadButton.South)).toBe(false);
    rerender(<RankView view={view(false)} onPlay={onPlay} />);
    expect(isTaken(GamepadButton.South)).toBe(true);
    expect(isTaken(GamepadButton.DpadUp)).toBe(false);
    rerender(<RankView view={view(true)} onPlay={onPlay} />);
    expect(isTaken(GamepadButton.South)).toBe(false);
});

it("leaves Select to the panel when Play Ranked opens closed", () => {
    render(<RankView view={view(false)} onPlay={vi.fn()} />);
    expect(isTaken(GamepadButton.South)).toBe(false);
});

it("draws the wall lowest first, each tier's emblem, the held one open with YOU", () => {
    const { container } = render(
        <RankView view={view(true)} onPlay={vi.fn()} />,
    );
    const columns = [...container.querySelectorAll(".ss-wall-col")];
    expect(
        columns.map((column) =>
            column.querySelector("img")?.getAttribute("src"),
        ),
    ).toEqual([
        "assets/rank/bronze.webp",
        "assets/rank/silver.webp",
        "assets/rank/gold.webp",
        "assets/rank/platinum.webp",
        "assets/rank/diamond.webp",
        "assets/rank/ace.webp",
        "assets/rank/champion.webp",
    ]);
    const held = container.querySelectorAll(".ss-wall-col.is-held");
    expect(held).toHaveLength(1);
    expect(held[0]?.querySelector(".ss-wall-you")?.textContent).toBe("You");
    expect(container.querySelectorAll(".ss-wall-you")).toHaveLength(1);
    expect(
        [
            ...container.querySelectorAll(
                ".ss-wall-col:not(.is-held) .ss-wall-name",
            ),
        ].map((name) => name.textContent),
    ).toEqual(["Bronze", "Silver", "Platinum", "Diamond", "Ace", "Champion"]);
});

it("leads with the held tier's emblem, its name, the bar and the last change", () => {
    const { container } = render(
        <RankView view={view(true)} onPlay={vi.fn()} />,
    );
    const hero = container.querySelector(".ss-wall-col.is-held");
    expect(
        hero?.querySelector(".ss-rank-hero-emblem")?.getAttribute("src"),
    ).toBe("assets/rank/gold.webp");
    expect(hero?.querySelector(".ss-rank-tier")?.textContent).toBe("Gold II");
    //  Worded as the results' card words it: the share, then its unit.
    expect(hero?.querySelector(".ss-rank-change")?.textContent).toBe(
        "Last match +18% of a division",
    );
    expect(hero?.querySelector(".ss-rank-change-label")?.textContent).toBe(
        "Last match",
    );
    expect(
        hero?.querySelector(".ss-rank-change")?.classList.contains("is-gain"),
    ).toBe(true);
});

it("lays the bar out as the results' card does: the change at its top right, a tick at the fill, the next division under its end", () => {
    const { container } = render(
        <RankView view={view(true)} onPlay={vi.fn()} />,
    );
    const detail = container.querySelector(
        ".ss-wall-col.is-held .ss-rank-detail",
    );
    const words = detail?.querySelector(".ss-rank-words");
    const children = [...(words?.children ?? [])];
    expect(children).toHaveLength(2);
    expect(children[0].classList.contains("ss-bar-fill-words")).toBe(true);
    expect(children[1].classList.contains("ss-rank-change")).toBe(true);
    //  The label is for a reader that cannot see the stripe; the eye reads
    //  the change by its colour and its place, as on the card.
    expect(
        words
            ?.querySelector(".ss-rank-change-label")
            ?.classList.contains("sr-only"),
    ).toBe(true);
    const meter = detail?.querySelector(".ss-rank-meter");
    expect(meter?.querySelector<HTMLElement>(".ss-rank-end")?.style.left).toBe(
        `${(view(true).progress ?? 0) * 100}%`,
    );
    expect(meter?.nextElementSibling?.classList.contains("ss-bar-next")).toBe(
        true,
    );
    //  The bar's end names the next division as a step, as the ladders of
    //  ranked games do.
    expect(meter?.nextElementSibling?.textContent).toBe("Next: Gold III");
    expect(detail?.querySelector(".ss-rank-underbar")).toBe(null);
});

it("keeps one offline message and the locked button together with no tier held", () => {
    const offline = readRankPage({
        rank: { ...placed, isRatingAvailable: false },
        hasQueueService: false,
        play: shut,
    });
    const { container } = render(<RankView view={offline} onPlay={vi.fn()} />);
    expect(
        container.querySelector(".ss-rank-hero-emblem")?.getAttribute("src"),
    ).toBe("assets/rank/offline.webp");
    expect(container.textContent?.match(/Ranked is offline/g)).toHaveLength(1);
    expect(
        container.querySelector(".ss-rank-hero .ss-rank-sub")?.textContent,
    ).toBe("Try Quick Play, Practice or a Custom match instead.");
    expect(container.querySelector(".ss-rank-play .ss-k-plate")).toBeNull();
    expect(
        container.querySelectorAll("ol.ss-wall > li.ss-wall-col"),
    ).toHaveLength(7);
    expect(container.querySelectorAll(".ss-wall-col.is-held")).toHaveLength(0);
    expect(container.querySelectorAll(".ss-div-step.is-lit")).toHaveLength(0);
    expect(container.querySelector(".ss-wall-you")).toBe(null);
    const button = container.querySelector<HTMLButtonElement>(
        ".ss-rank-play button",
    );
    expect(button?.disabled).toBe(true);
    expect(container.querySelector(".ss-rank-change")).toBe(null);
});

it("marks the division under way, leaves its share to the bar below and draws no divisions under the closed tiers", () => {
    const { container } = render(
        <RankView view={view(true)} onPlay={vi.fn()} />,
    );
    expect(
        container.querySelectorAll(".ss-wall-col:not(.is-held) .ss-div-step"),
    ).toHaveLength(0);
    const steps = [
        ...container.querySelectorAll(".ss-wall-col.is-held .ss-div-step"),
    ];
    expect(steps.map(readMarks)).toEqual(["is-lit", "is-current", ""]);
    expect(steps.map((step) => step.textContent)).toEqual(["I", "II", "III"]);
    expect((steps[1] as HTMLElement).style.getPropertyValue("--share")).toBe(
        "",
    );
});

it("puts the title above the emblem with the count, the five pips alike and the line beside it", () => {
    const { container } = render(
        <RankView
            view={viewOf({ ...placed, ordinal: 4, matchesPlayed: 3 })}
            onPlay={vi.fn()}
        />,
    );
    const hero = container.querySelector(".ss-rank-hero");
    expect(
        [...(hero?.children ?? [])].map((child) =>
            [...child.classList].filter((name) => name.startsWith("ss-")),
        ),
    ).toEqual([["ss-rank-tier"], ["ss-rank-hero-row"]]);
    expect(hero?.querySelector(".ss-rank-tier")?.textContent).toBe(
        "Placement matches",
    );
    const row = hero?.querySelector(".ss-rank-hero-row");
    expect(row?.firstElementChild?.getAttribute("src")).toBe(
        "assets/rank/unranked.webp",
    );
    expect(row?.querySelector(".ss-rank-sub")?.textContent).toBe(
        "3 of 5 played",
    );
    expect(
        [...container.querySelectorAll(".ss-rank-pip")].map(readMarks),
    ).toEqual(["is-played", "is-played", "is-played", "", ""]);
});

it("opens a first visit with Play Ranked ready, five matches to the rank", () => {
    const { container } = render(
        <RankView
            view={viewOf({ ...placed, ordinal: 0, matchesPlayed: 0 })}
            onPlay={vi.fn()}
        />,
    );
    expect(container.querySelector(".ss-rank-tier")?.textContent).toBe(
        "Earn your rank",
    );
    expect(
        container.querySelector(".ss-rank-hero .ss-rank-sub")?.textContent,
    ).toBe("0 of 5 played");
    expect(container.querySelectorAll(".ss-rank-pip.is-played")).toHaveLength(
        0,
    );
    expect(container.querySelectorAll(".ss-rank-pip")).toHaveLength(5);
    const button = container.querySelector<HTMLButtonElement>(
        ".ss-rank-play button",
    );
    expect(button?.disabled).toBe(false);
    expect(button?.textContent).toContain("Play Ranked");
});

it("draws an unavailable rank's Play Ranked open as on any rank, under the clouded sun", () => {
    const { container } = render(
        <RankView
            view={viewOf({ ...placed, isRatingAvailable: false })}
            onPlay={vi.fn()}
        />,
    );
    expect(
        container.querySelector(".ss-rank-hero-emblem")?.getAttribute("src"),
    ).toBe("assets/rank/unavailable.webp");
    const button = container.querySelector<HTMLButtonElement>(
        ".ss-rank-play button",
    );
    expect(button?.disabled).toBe(false);
    expect(readMarks(button!)).toBe("");
});

it("closes Play Ranked in one style while the queue is offline, the rank kept on the wall", () => {
    const { container } = render(
        <RankView
            view={readRankPage({
                rank: placed,
                hasQueueService: false,
                play: shut,
            })}
            onPlay={vi.fn()}
        />,
    );
    expect(
        container.querySelector(".ss-wall-col.is-held .ss-rank-tier")
            ?.textContent,
    ).toBe("Gold II");
    const button = container.querySelector<HTMLButtonElement>(
        ".ss-rank-play button",
    );
    expect(button?.disabled).toBe(true);
    expect(readMarks(button!)).toBe("is-locked");
    expect(button?.querySelector(".ss-k-lock")).not.toBe(null);
    //  The reason on the kit's informing plate, directly over the button.
    const plate = container.querySelector(
        ".ss-rank-play .ss-k-plate.is-inform",
    );
    expect(plate?.textContent).toBe(
        "Ranked is offline. Try Quick Play, Practice or a Custom match instead.",
    );
    expect(plate?.nextElementSibling).toBe(button);
});

it("shows the player's own search as Searching, closed with no mark of its own and no reason, the strip's spinner the one", () => {
    const onPlay = vi.fn();
    const { container } = render(
        <RankView
            view={viewOf(placed, {
                isEnabled: false,
                reason: "Searching. Cancel above to switch mode.",
                search: { isLeader: true },
            })}
            onPlay={onPlay}
        />,
    );
    const button = container.querySelector<HTMLButtonElement>(
        ".ss-rank-play button",
    );
    expect(button?.disabled).toBe(true);
    expect(button?.textContent).toContain("Searching");
    expect(button?.textContent).not.toMatch(/cancel/i);
    expect(readMarks(button!)).toBe("is-busy");
    expect(container.querySelector(".ss-k-lock")).toBe(null);
    expect(container.querySelector(".ss-rank-spinner")).toBe(null);
    expect(container.querySelector(".ss-k-plate")).toBe(null);
});

it("shows a search the player cannot cancel as Searching, closed, who leads it on the plate, and no second spinner", () => {
    const { container } = render(
        <RankView
            view={viewOf(placed, {
                isEnabled: false,
                reason: "Jamie is searching",
                search: { isLeader: false },
            })}
            onPlay={vi.fn()}
        />,
    );
    const button = container.querySelector<HTMLButtonElement>(
        ".ss-rank-play button",
    );
    expect(button?.disabled).toBe(true);
    expect(button?.textContent).toContain("Searching");
    expect(readMarks(button!)).toBe("is-locked");
    expect(
        container.querySelector(".ss-rank-play .ss-k-plate.is-inform")
            ?.textContent,
    ).toBe("Jamie is searching");
    expect(container.querySelector(".ss-rank-spinner")).toBe(null);
});

it("keeps the leader's own search under way while it ends, as when Cancel was pressed or a match was found: no lock and no plate", () => {
    const { container } = render(
        <RankView
            view={viewOf(placed, {
                isEnabled: false,
                reason: "Modes open once the search ends",
                search: { isLeader: true },
            })}
            onPlay={vi.fn()}
        />,
    );
    const button = container.querySelector<HTMLButtonElement>(
        ".ss-rank-play button",
    );
    expect(readMarks(button!)).toBe("is-busy");
    expect(container.querySelector(".ss-k-plate")).toBe(null);
});

it("says what a block's clock counts to a reader that cannot see it", () => {
    const { container } = render(
        <RankView
            view={viewOf({ ...placed, blockedSecondsLeft: 161 })}
            onPlay={vi.fn()}
        />,
    );
    expect(container.querySelector(".ss-rank-play .sr-only")?.textContent).toBe(
        "Time left on your Ranked cooldown.",
    );
    expect(
        render(
            <RankView view={view(false)} onPlay={vi.fn()} />,
        ).container.querySelector(".ss-rank-play .sr-only"),
    ).toBe(null);
});

it("shows Champion its honour alone, with no bar and no change", () => {
    const { container } = render(
        <RankView
            view={viewOf({
                ...placed,
                ordinal: 37,
                matchesPlayed: 90,
                change: 1.2,
            })}
            onPlay={vi.fn()}
        />,
    );
    expect(container.querySelector(".ss-rank-bar")).toBe(null);
    expect(container.querySelector(".ss-rank-change")).toBe(null);
    expect(container.querySelector(".ss-rank-explain")?.textContent).toBe(
        "You are at the top of the ladder.",
    );
    expect(
        container.querySelector(".ss-rank-explain + .ss-rank-note")
            ?.textContent,
    ).toBe("A loss can move you down.");
});

it("stamps the fifth match's first rank in the open column, the line under it", () => {
    const { container } = render(
        <RankView
            view={viewOf({
                ...placed,
                ordinal: 13,
                matchesPlayed: 5,
                change: 2.1,
            })}
            onPlay={vi.fn()}
        />,
    );
    expect(
        container.querySelector(".ss-wall-col.is-held .ss-rank-reveal")
            ?.textContent,
    ).toBe("First rank");
    expect(container.querySelector(".ss-rank-explain")?.textContent).toBe(
        "From your 5 placement matches.",
    );
    expect(
        readRankPage({ rank: placed, hasQueueService: true, play: shut })
            .reveal,
    ).toBe(null);
});

it("draws a loading crest, not Unranked's night, while the rank loads", () => {
    const { container } = render(
        <RankView view={viewOf(null)} onPlay={vi.fn()} />,
    );
    expect(container.querySelector(".ss-rank-loading-crest")).not.toBe(null);
    expect(container.querySelector(".ss-rank-hero img")).toBe(null);
    //  The page's own title, the line and a skeleton of the bar beside the
    //  crest, and Play Ranked closed with no lock: loading is no penalty.
    const title = container.querySelector(".ss-rank-tier");
    expect(title?.textContent).toBe("Your rank");
    expect(readMarks(title!)).toBe("");
    expect(
        container.querySelector(".ss-rank-hero .ss-rank-sub")?.textContent,
    ).toBe("Loading");
    expect(
        container.querySelectorAll(".ss-rank-skeleton > *").length,
    ).toBeGreaterThan(0);
    const button = container.querySelector<HTMLButtonElement>(
        ".ss-rank-play button",
    );
    expect(button?.disabled).toBe(true);
    expect(readMarks(button!)).toBe("is-busy");
    expect(container.querySelector(".ss-k-lock")).toBe(null);
    expect(container.querySelector(".ss-rank-spinner")).toBe(null);
});

it("counts a leaver's block down inside the closed Play Ranked, its cause on the plate over it", () => {
    const { container } = render(
        <RankView
            view={viewOf({ ...placed, blockedSecondsLeft: 161 })}
            onPlay={vi.fn()}
        />,
    );
    const button = container.querySelector<HTMLButtonElement>(
        ".ss-rank-play button",
    );
    expect(button?.disabled).toBe(true);
    expect(readMarks(button!)).toBe("is-locked");
    expect(button?.querySelector(".ss-k-clock")?.textContent).toBe("2:41");
    expect(button?.getAttribute("aria-label")).toBe("Play Ranked 2:41");
    //  No chip beside the button: the cause stands on the plate above it.
    const plate = container.querySelector(
        ".ss-rank-play .ss-k-plate.is-inform",
    );
    expect(plate?.textContent).toBe("You left a Ranked match");
    expect(plate?.nextElementSibling).toBe(button);
});

it("says a change that rounds to nothing in the results card's words", () => {
    const { container } = render(
        <RankView
            view={viewOf({ ...placed, change: 0.004 })}
            onPlay={vi.fn()}
        />,
    );
    expect(container.querySelector(".ss-rank-change")?.textContent).toBe(
        "Last match No rank change",
    );
});
