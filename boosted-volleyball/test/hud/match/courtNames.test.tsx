// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
    CourtMarksView,
    readNamedMarks,
    type MarksShown,
} from "../../../src/hud/match/CourtMarks";
import { MateMode } from "../../../src/hud/match/matchMarks";
import { Side } from "../../../src/rules/sides";

//  The player's "Show other players' names" setting in a match: off, no
//  opponent's name and no teammate's name draw, and the teammate's cue to
//  play stays, since it is the rules' and not a name.

afterEach(cleanup);

const shown: MarksShown = {
    isBallMarked: false,
    mate: MateMode.Plain,
    side: Side.Orange,
    name: "KAI",
    foes: ["ADA", "BO"],
};

it("keeps every name while the setting is on", () => {
    expect(readNamedMarks(shown, true)).toEqual(shown);
});

it("draws no name with the setting off, and no plain teammate mark", () => {
    expect(readNamedMarks(shown, false)).toEqual({
        ...shown,
        mate: null,
        name: "",
        foes: [],
    });
});

it("keeps the teammate's cue to play or to stay off with the setting off", () => {
    for (const mate of [MateMode.Must, MateMode.Dim])
        expect(readNamedMarks({ ...shown, mate }, false)).toMatchObject({
            mate,
            name: "",
            foes: [],
        });
});

it("draws the chevron with no pill where the teammate has no name", () => {
    const { container } = render(
        <CourtMarksView
            ball={null}
            mate={{ x: 0, y: 0, mode: MateMode.Must }}
            edge={null}
            name=""
            team={Side.Orange}
        />,
    );
    const mate = container.querySelector(".ss-mate");
    expect(mate?.querySelector(".ss-mate-pill")).toBeNull();
    expect(mate?.querySelector("svg")).not.toBeNull();
    expect(container.querySelector(".ss-edge .ss-mate-pill")).toBeNull();
});

it("draws the crossed ball alone in the pill for a teammate off the ball", () => {
    const { container } = render(
        <CourtMarksView
            ball={null}
            mate={{ x: 0, y: 0, mode: MateMode.Dim }}
            edge={null}
            name=""
            team={Side.Orange}
        />,
    );
    const pill = container.querySelector(".ss-mate .ss-mate-pill");
    expect(pill?.querySelector("svg")).not.toBeNull();
    expect(pill?.textContent).toBe("");
});
