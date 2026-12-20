// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { WorldProvider } from "@spawnite/engine";
import { createGameWorld } from "@spawnite/engine/core";
import { afterEach, expect, it, vi } from "vitest";
import { game } from "../../../src/game";
import { readEndBoard } from "../../../src/hud/endBoard";
import { Side } from "../../../src/rules/sides";
import type { MatchStats } from "../../../src/rules/stats";
import { cardWords } from "../../../src/lobby/homeContent";

//  The end of a match's board: a press on another person's row opens the
//  app's card on them, and a bot's row, a leaver's and the player's own
//  take none.
const held = vi.hoisted(() => ({
    openPlayerCard: vi.fn(() =>
        Promise.resolve({
            outcome: "done",
            refusal: null as string | null,
            message: null as string | null,
        }),
    ),
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    useQuery: () => [],
    openPlayerCard: held.openPlayerCard,
}));

const { ResultsView, Scoreboard, boardWords } =
    await import("../../../src/hud/results/ResultsBoard");

afterEach(cleanup);

const stats: MatchStats = {
    ids: ["me", "cy", "bo", "dee"],
    names: ["Me", "Cy", "Bo", "Dee"],
    sides: [Side.Orange, Side.Blue, Side.Orange, Side.Blue],
    isBots: [false, false, false, true],
    points: [1, 2, 3, 4],
    aces: [0, 0, 0, 0],
    smashes: [0, 0, 0, 0],
    blocks: [0, 0, 0, 0],
    sets: [0, 0, 0, 0],
};
const teams = readEndBoard({
    stats,
    winner: Side.Blue,
    localId: "me",
    bestId: null,
    goneIds: ["bo"],
});
const scores = { [Side.Orange]: 5, [Side.Blue]: 7 };

it("opens the app's card from another person's row alone, and keeps the focus where it was", () => {
    const onPlayerPress = vi.fn();
    render(
        <>
            <button type="button">Play again</button>
            <Scoreboard
                teams={teams}
                scores={scores}
                renderBadge={() => null}
                onPlayerPress={onPlayerPress}
            />
        </>,
    );
    const presses = screen
        .queryAllByRole("button")
        .map((button) => button.getAttribute("aria-label"))
        .filter((label) => label !== null);
    expect(presses).toEqual([boardWords.profile("Cy")]);
    const playAgain = screen.getByRole("button", { name: "Play again" });
    playAgain.focus();
    const row = screen.getByRole("button", { name: boardWords.profile("Cy") });
    expect(row.tabIndex).toBe(-1);
    expect(fireEvent.mouseDown(row)).toBe(false);
    fireEvent.click(row);
    expect(onPlayerPress).toHaveBeenCalledWith("cy");
    expect(playAgain).toHaveFocus();
});

it("takes no press while a match plays", () => {
    render(
        <Scoreboard teams={teams} scores={scores} renderBadge={() => null} />,
    );
    expect(screen.queryAllByRole("button")).toEqual([]);
});

//  The results screen in a world, its rows' presses on the mocked card.
async function pressCyOnResults(): Promise<void> {
    const world = createGameWorld(game);
    try {
        render(
            <WorldProvider world={world}>
                <ResultsView
                    className=""
                    shade={null}
                    headline={{
                        winner: Side.Blue,
                        mySide: Side.Orange,
                        orange: 5,
                        blue: 7,
                    }}
                    rankCard={null}
                    teams={teams}
                    renderBadge={() => null}
                    footer={{
                        isInPlace: false,
                        secondsLeft: 30,
                        playAgain: null,
                        backToLobby: null,
                        modeName: "Quick Play",
                        searchSeconds: 0,
                        side: Side.Orange,
                    }}
                />
            </WorldProvider>,
        );
        await act(async () =>
            fireEvent.click(
                screen.getByRole("button", { name: boardWords.profile("Cy") }),
            ),
        );
        expect(held.openPlayerCard).toHaveBeenCalledWith("cy");
    } finally {
        world.destroy();
    }
}

it("says why where the app's card did not open, such as for a player who left the room", async () => {
    held.openPlayerCard.mockResolvedValueOnce({
        outcome: "refused",
        refusal: "not-found",
        message: "That player is not in this room or the party.",
    });
    await pressCyOnResults();
    expect(
        screen.getByText("That player is not in this room or the party."),
    ).toBeTruthy();
});

it("says the card failed where the ask to the app throws", async () => {
    held.openPlayerCard.mockRejectedValueOnce(new Error("lost"));
    await pressCyOnResults();
    expect(screen.getByText(cardWords.profileFailed)).toBeTruthy();
});
