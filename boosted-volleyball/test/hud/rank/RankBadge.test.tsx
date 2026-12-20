// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { RankBadge } from "../../../src/hud/rank/RankBadge";
import { EmblemSize } from "../../../src/hud/rank/emblemTier";
import { RankTier } from "../../../src/lobby/rankDisplay";

//  The badge on the results and the board is the tier's sun emblem: the
//  small drawing where it stands at a line's height, the full picture on
//  the card. A board row names the whole rank to a screen reader and
//  leaves its width to the player's name.

it("draws the tier's small emblem by default and the full one at the large size", () => {
    const { container, rerender } = render(
        <RankBadge badge={{ tier: RankTier.Gold, division: 2 }} />,
    );
    const image = container.querySelector("img");
    expect(image?.getAttribute("src")).toBe("assets/rank/gold-small.webp");
    expect(image?.getAttribute("alt")).toBe("");
    expect(container.querySelector(".ss-rank-badge")).toBeTruthy();
    expect(container.querySelector(".ss-badge")).toBeNull();
    expect(container.textContent).toBe("");

    rerender(
        <RankBadge
            badge={{ tier: RankTier.Gold, division: 2 }}
            size={EmblemSize.Large}
            className="is-large"
        />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
        "assets/rank/gold.webp",
    );
    expect(container.querySelector(".ss-rank-badge.is-large")).toBeTruthy();
});

it.each([
    [RankTier.Silver, 3, "Silver III", "III"],
    [RankTier.Ace, 1, "Ace I", "I"],
    [RankTier.Gold, 2, "Gold II", "II"],
    [RankTier.Champion, null, "Champion", null],
] as const)(
    "names a %s badge where it stands alone, its division a numeral beside the emblem",
    (tier, division, name, numeral) => {
        const { container } = render(
            <RankBadge badge={{ tier, division }} isNamed />,
        );
        expect(container.querySelector("img")?.getAttribute("alt")).toBe(name);
        //  The numeral is for the eye: the emblem's name already says it.
        const mark = container.querySelector(".ss-rank-division");
        expect(mark?.textContent ?? null).toBe(numeral);
        expect(mark?.getAttribute("aria-hidden") ?? null).toBe(
            numeral === null ? null : "true",
        );
        expect(container.querySelector(".ss-rank-marks")).toBeNull();
    },
);

it("marks no division where the badge is not named", () => {
    const { container } = render(
        <RankBadge badge={{ tier: RankTier.Gold, division: 2 }} />,
    );
    expect(container.querySelector(".ss-rank-division")).toBeNull();
});

it("draws nothing beside a name for a player with no rank yet", () => {
    //  The night at a row's height reads as an empty ring, and a row with
    //  no rank shows none, as a bot's row does.
    expect(
        render(
            <RankBadge
                badge={{ tier: RankTier.Unranked, division: null }}
                isNamed
            />,
        ).container.innerHTML,
    ).toBe("");
});

it("draws nothing for an unread rank or a row with no badge", () => {
    expect(
        render(
            <RankBadge
                badge={{ tier: RankTier.Unavailable, division: null }}
            />,
        ).container.innerHTML,
    ).toBe("");
    expect(render(<RankBadge badge={null} />).container.innerHTML).toBe("");
});
