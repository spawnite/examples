// @vitest-environment jsdom
import { render, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";
import { BoardColumn } from "../../src/board/rules";
import { StandingColumns } from "../../src/hud/StandingViews";

//  The ranked columns read to a screen reader as one named list a column,
//  each line its place, its name and its value, and the crown as First.

describe("the standings' columns", () => {
    it("names each line's place, name and value, the leader's crown and a place pinned at the foot", () => {
        const view = render(
            <StandingColumns
                columns={[
                    {
                        column: BoardColumn.Damage,
                        title: "Damage",
                        lines: [
                            { rank: 1, name: "Ada", value: 900, isOwn: false },
                            { rank: 2, name: "Ben", value: 640, isOwn: false },
                        ],
                        pinned: {
                            rank: 9,
                            name: "You",
                            value: 120,
                            isOwn: true,
                        },
                    },
                    {
                        column: BoardColumn.Revives,
                        title: "Revives",
                        lines: [],
                        pinned: null,
                    },
                ]}
            />,
        );
        onTestFinished(view.unmount);
        const damage = view.getByRole("list", { name: "Damage" });
        expect(
            within(damage)
                .getAllByRole("listitem")
                .map((line) => line.getAttribute("aria-label")),
        ).toEqual(["1st, Ada, 900", "2nd, Ben, 640", "9th, You, 120"]);
        expect(
            within(damage).getAllByRole("img", { name: "First" }),
        ).toHaveLength(1);
        const revives = view.getByRole("list", { name: "Revives" });
        expect(revives.textContent).toContain("Nobody");
    });
});
