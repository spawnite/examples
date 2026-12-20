// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { RankCardView } from "../../../src/hud/results/ResultsBoard";
import { readRankCard } from "../../../src/hud/results/rankCard";
import { ReportState } from "../../../src/rules/result";

//  The results' card during placements draws its five slots as the Rank
//  page does: the played ones solid, the one just played marked won or
//  lost, and every one still to play the same.

it("draws every placement still to play alike", () => {
    const card = readRankCard({
        isRanked: true,
        resultState: ReportState.Settled,
        rank: {
            isRatingAvailable: true,
            ordinal: 9,
            matchesPlayed: 3,
            change: 2,
        },
        isWin: true,
    });
    if (!card) throw new Error("a placement's card");
    const { container } = render(<RankCardView card={card} />);
    const marks = [...container.querySelectorAll(".ss-res-pip")].map((pip) =>
        [...pip.classList].filter((name) => name.startsWith("is-")).join(" "),
    );
    expect(marks).toEqual([
        "is-played",
        "is-played",
        "is-played is-won",
        "",
        "",
    ]);
});

it("says the placement's count once, with this result and what comes after the fifth", () => {
    const card = readRankCard({
        isRanked: true,
        resultState: ReportState.Settled,
        rank: {
            isRatingAvailable: true,
            ordinal: 9,
            matchesPlayed: 3,
            change: 2,
        },
        isWin: true,
    });
    if (!card) throw new Error("a placement's card");
    const { container } = render(<RankCardView card={card} />);
    expect(container.textContent?.match(/Placement 3 of 5/g)).toHaveLength(1);
    expect(container.querySelector(".ss-res-rank-label")?.textContent).toBe(
        "Your rank shows after your fifth match.",
    );
});

it("draws the held tier's divisions as the Rank page's bar, the one under way outlined", () => {
    const card = readRankCard({
        isRanked: true,
        resultState: ReportState.Settled,
        rank: {
            isRatingAvailable: true,
            ordinal: 15,
            matchesPlayed: 12,
            change: 1,
        },
        isWin: true,
    });
    if (!card) throw new Error("a settled card");
    const { container } = render(<RankCardView card={card} />);
    const steps = [...container.querySelectorAll(".ss-res-rank .ss-div-step")];
    expect(
        steps.map((step) =>
            [...step.classList]
                .filter((name) => name.startsWith("is-"))
                .join(" "),
        ),
    ).toEqual(["is-lit", "is-current", ""]);
    expect(steps.map((step) => step.textContent)).toEqual(["I", "II", "III"]);
    expect(container.querySelector(".ss-steps")).toBeNull();
    //  Beside the name in the card's main row, so the card grows no row.
    expect(
        container.querySelector(".ss-res-rank-main > .ss-div-steps"),
    ).not.toBeNull();
    expect(
        container.querySelector(".ss-res-rank img")?.getAttribute("src"),
    ).toBe("assets/rank/gold.webp");
});

function settled(ordinal: number, change: number) {
    const card = readRankCard({
        isRanked: true,
        resultState: ReportState.Settled,
        rank: { isRatingAvailable: true, ordinal, matchesPlayed: 12, change },
        isWin: change > 0,
    });
    if (!card) throw new Error("a settled card");
    return card;
}

it.each([
    [
        "a step up, striped from the division's start",
        16.4,
        1.6,
        ".ss-res-rank-gain",
        "0%",
    ],
    [
        "a step down, striped back to the division's top",
        11.5,
        -1,
        ".ss-res-rank-lost",
        "75%",
    ],
])(
    "shows the match's change on the bar for %s, as the Rank page does",
    (_, ordinal, change, span, left) => {
        const { container } = render(
            <RankCardView card={settled(ordinal, change)} />,
        );
        expect(
            container.querySelector<HTMLElement>(`.ss-res-rank-bar ${span}`)
                ?.style.left,
        ).toBe(left);
    },
);

it("words the change as the Rank page does: the share, then its unit", () => {
    const { container } = render(<RankCardView card={settled(16.4, 1.6)} />);
    const change = container.querySelector(".ss-res-rank .ss-res-change");
    expect(change?.textContent).toBe("+80% of a division");
    expect(change?.querySelector(".ss-res-change-unit")?.textContent).toBe(
        "of a division",
    );
});

it("stamps the step under the name, beside where it came from, clear of the division's numerals", () => {
    const { container } = render(<RankCardView card={settled(11.5, -1)} />);
    expect(container.querySelector(".ss-res-rank-name .ss-res-stamp")).toBe(
        null,
    );
    const line = container.querySelector(".ss-res-rank-line");
    expect(line?.querySelector(".ss-res-stamp")?.textContent).toBe("Tier down");
    expect(line?.textContent).toBe("Tier downfrom Gold I");
});

it.each([
    ["a loss", 15, -0.5, "\u221225% of a division"],
    ["a change that rounds to nothing", 15, 0.004, "No rank change"],
])("words %s as the Rank page does", (_, ordinal, change, words) => {
    const { container } = render(
        <RankCardView card={settled(ordinal, change)} />,
    );
    expect(
        container.querySelector(".ss-res-rank .ss-res-change")?.textContent,
    ).toBe(words);
});

it("counts the placements beside their slots on a compact card", () => {
    const card = readRankCard({
        isRanked: true,
        resultState: ReportState.Settled,
        rank: {
            isRatingAvailable: true,
            ordinal: 9,
            matchesPlayed: 3,
            change: 2,
        },
        isWin: true,
    });
    if (!card) throw new Error("a placement's card");
    const { container } = render(<RankCardView card={card} />);
    const row = container.querySelector(".ss-res-pips");
    expect(row?.querySelector(".ss-res-pips-count")?.textContent).toBe(
        "Placement 3 of 5 · Win",
    );
    expect(row?.lastElementChild?.classList.contains("ss-res-pips-count")).toBe(
        true,
    );
});

it("leaves the slots off the fifth match's card, whose stamp says the placements are done", () => {
    const card = readRankCard({
        isRanked: true,
        resultState: ReportState.Settled,
        rank: {
            isRatingAvailable: true,
            ordinal: 13,
            matchesPlayed: 5,
            change: 2.1,
        },
        isWin: true,
    });
    if (!card) throw new Error("the fifth match's card");
    const { container } = render(<RankCardView card={card} />);
    expect(container.querySelector(".ss-res-stamp")?.textContent).toBe(
        "First rank",
    );
    expect(container.querySelector(".ss-res-pips")).toBe(null);
});
