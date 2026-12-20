// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StagePlateName } from "../../../src/hud/private/StagePlates";
import type { StageSeat } from "../../../src/hud/private/stageModel";
import { Side } from "../../../src/rules/sides";

//  A seat's name on the setup's plate: the name gives way with an
//  ellipsis, and the page's own mark and the leader's crown beside it
//  never do.

function seat(name: string, more: Partial<StageSeat> = {}): StageSeat {
    return {
        side: Side.Blue,
        seat: 0,
        memberId: "id",
        plate: {
            name,
            isLeader: false,
            line: "",
            emblem: null,
            isMarked: false,
        },
        isYou: false,
        isAway: false,
        isInviteSeat: false,
        isLandingSeat: false,
        ...more,
    };
}

/** The game's own class of each part, beside the engine's text style. */
function readParts(parts: readonly Element[]) {
    return parts.map((part) =>
        [...part.classList].filter((name) => name.startsWith("ss-")).join(" "),
    );
}

afterEach(cleanup);

describe("StagePlateName", () => {
    it("draws the page's own mark and the crown apart from the name, which alone gives way", () => {
        const own = seat("Maximiliana_Wrenfeld", { isYou: true });
        own.plate.isLeader = true;
        const { container } = render(<StagePlateName seat={own} />);
        const name = container.querySelector(".ss-plate-name");
        expect(name).toHaveTextContent("Maximiliana_Wrenfeld (you)♛");
        const parts = [...(name?.children ?? [])];
        expect(readParts(parts)).toEqual([
            "ss-plate-name-text",
            "ss-plate-you",
            "ss-crown",
        ]);
        expect(parts[0]).toHaveTextContent(/^Maximiliana_Wrenfeld$/);
        expect(parts[1]).toHaveTextContent(/^\(you\)$/);
        expect(screen.getByLabelText("Leader")).toBe(parts[2]);
    });

    it("keeps a friend's name whole, a short one and one that ends in (you) alike", () => {
        const { container, rerender } = render(
            <StagePlateName seat={seat("Sam (you)")} />,
        );
        const read = () => [
            ...(container.querySelector(".ss-plate-name")?.children ?? []),
        ];
        expect(readParts(read())).toEqual(["ss-plate-name-text"]);
        expect(read()[0]).toHaveTextContent(/^Sam \(you\)$/);
        rerender(<StagePlateName seat={seat("Jo")} />);
        expect(readParts(read())).toEqual(["ss-plate-name-text"]);
        expect(read()[0]).toHaveTextContent(/^Jo$/);
    });
});
