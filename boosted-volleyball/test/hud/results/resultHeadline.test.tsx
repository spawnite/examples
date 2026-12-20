// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { ResultHeadline } from "../../../src/hud/results/ResultsBoard";
import { Side } from "../../../src/rules/sides";

//  The headline's word and slab, by the same rule as the verdict's own
//  word: Victory for a winner, Defeat for a loser, the winning side for a
//  spectator, whose slab stands as a winner's. The score stays
//  under the verdict.
it.each([
    { mySide: Side.Orange, word: "Victory", isLoss: false },
    { mySide: Side.Blue, word: "Defeat", isLoss: true },
    { mySide: null, word: "Orange wins", isLoss: false },
])("heads $mySide's page with $word", ({ mySide, word, isLoss }) => {
    const { container } = render(
        <ResultHeadline
            winner={Side.Orange}
            mySide={mySide}
            orange={7}
            blue={5}
        />,
    );
    expect(container.querySelector(".ss-res-verdict-word")?.textContent).toBe(
        word,
    );
    const slab = container.querySelector(".ss-res-verdict-slab");
    expect(slab?.classList.contains("is-loss")).toBe(isLoss);
    expect(slab?.classList.contains("is-win")).toBe(!isLoss);
    expect(container.querySelector(".ss-res-score")?.textContent).toBe("7 – 5");
});
