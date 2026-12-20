// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CommandStatus, type PanelProps } from "@spawnite/engine";
import { FarmItem } from "../../src/farm/items";
import type { PackRowsProps } from "../../src/town/PackRows";
import { readReceipt, TownTrade } from "../../src/town/TownTrade";
import { TradeRefusal } from "../../src/town/trade";
import { TradeStage, trades } from "../../src/town/trade.plugin";

/** What the room's record reads as, set by each test before a render. */
const room = vi.hoisted(() => ({
    view: null as unknown,
    world: {},
    showNotice: vi.fn(),
    /** What the window last handed the player's own rows. */
    rows: null as PackRowsProps | null,
    sendCommand: vi.fn(),
}));

//  The page reads the room's trade through `useWorldRead`; here the test
//  sets what it reads, and the HUD layer draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => room.world,
    showRefusalNotice: room.showNotice,
    sendCommand: room.sendCommand,
    useWorldRead: () => room.view,
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
}));

//  The player's own goods need the drag and drop plugin's world, so the
//  test reads and changes the offer through the rows' props.
vi.mock("../../src/town/PackRows", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/town/PackRows")>()),
    PackRows: (props: PackRowsProps) => {
        room.rows = props;
        return null;
    },
}));

it("keeps a done trade's receipt until the player's own next trade", () => {
    const first = "first trade";
    const next = "next trade";
    const done = { trade: first, stage: TradeStage.Done };
    //  The room's record of it again, on a later read.
    const doneAgain = { trade: first, stage: TradeStage.Done };
    const nextDone = { trade: next, stage: TradeStage.Done };
    const table: [string, typeof done | null, typeof done | null, unknown][] = [
        ["a trade comes to done", null, done, done],
        ["the same trade reads done again", done, doneAgain, done],
        ["the room lets the trade go", done, null, done],
        ["no trade, nothing kept", null, null, null],
        [
            "the player's next trade is asked",
            done,
            { trade: next, stage: TradeStage.Asked },
            null,
        ],
        [
            "the player's next trade is open",
            done,
            { trade: next, stage: TradeStage.Open },
            null,
        ],
        [
            "a trade is cancelled",
            done,
            { trade: next, stage: TradeStage.Ended },
            null,
        ],
        ["the player's next trade comes to done", done, nextDone, nextDone],
    ];
    for (const [name, receipt, view, kept] of table)
        expect(readReceipt(receipt, view), name).toBe(kept);
});

it("keeps a done trade on the page once the room lets it go, until Done", () => {
    room.view = {
        trade: "a trade",
        revision: 3,
        stage: TradeStage.Done,
        isAsker: true,
        partnerName: "Maple",
        offers: {
            yours: { goods: [], coins: 5 },
            theirs: { goods: [{ item: FarmItem.Egg, count: 2 }], coins: 0 },
            isYourReady: true,
            isTheirReady: true,
        },
        bag: { goods: [], coins: 0 },
        refusal: null,
        isRefusalYours: false,
    };
    const view = render(<TownTrade />);
    expect(view.getByRole("group", { name: "You got" })).toBeInTheDocument();
    //  Maple asks someone else, and the room destroys this trade.
    room.view = null;
    view.rerender(<TownTrade />);
    expect(view.getByRole("group", { name: "You got" })).toBeInTheDocument();
    act(() => {
        fireEvent.click(view.getByRole("button", { name: "Done" }));
    });
    expect(view.queryByRole("group", { name: "You got" })).toBeNull();
});

it("shows a refused swap's line again each time the room refuses it", () => {
    const refuseAt = (revision: number) => ({
        trade: "a trade",
        revision,
        stage: TradeStage.Open,
        isAsker: true,
        partnerName: "Maple",
        offers: {
            yours: { goods: [], coins: 5 },
            theirs: { goods: [], coins: 0 },
            isYourReady: false,
            isTheirReady: false,
        },
        bag: { goods: [], coins: 0 },
        refusal: TradeRefusal.CoinsGone,
        isRefusalYours: true,
    });
    room.view = refuseAt(4);
    const view = render(<TownTrade />);
    expect(room.showNotice).toHaveBeenCalledTimes(1);
    //  The same refusal, read again, is no new one.
    room.view = refuseAt(4);
    view.rerender(<TownTrade />);
    expect(room.showNotice).toHaveBeenCalledTimes(1);
    room.view = refuseAt(5);
    view.rerender(<TownTrade />);
    expect(room.showNotice).toHaveBeenCalledTimes(2);
    expect(room.showNotice).toHaveBeenLastCalledWith(
        room.world,
        "Your town bag no longer holds that offer",
    );
});

it("draws the offer last sent within the bag until the room answers it, then the room's own", async () => {
    const readOpen = ({ revision = 0, bagCoins = 60, coins = 0 }) => ({
        trade: "a trade",
        revision,
        stage: TradeStage.Open,
        isAsker: true,
        partnerName: "Maple",
        offers: {
            yours: { goods: [], coins },
            theirs: { goods: [], coins: 0 },
            isYourReady: false,
            isTheirReady: false,
        },
        bag: { goods: [], coins: bagCoins },
        refusal: null,
        isRefusalYours: false,
    });
    const answers: (() => void)[] = [];
    room.sendCommand.mockImplementation(
        () =>
            new Promise((resolve) => {
                answers.push(() => resolve({ status: CommandStatus.Accepted }));
            }),
    );
    room.view = readOpen({});
    const view = render(<TownTrade />);
    act(() => room.rows!.onPackChange({ goods: [], coins: 5 }));
    act(() => room.rows!.onPackChange({ goods: [], coins: 50 }));
    //  The answer to the first offer leaves the newer one drawn.
    room.view = readOpen({ revision: 1, coins: 5 });
    view.rerender(<TownTrade />);
    await act(async () => answers[0]());
    expect(room.rows!.pack.coins).toBe(50);

    //  The room took the second, a send home lowered it and a fetch filled
    //  the bag again before the page read any of it, so the page never
    //  reads that offer as sent.
    room.view = readOpen({ revision: 3, coins: 10 });
    view.rerender(<TownTrade />);
    await act(async () => answers[1]());
    expect(room.rows!.pack.coins).toBe(10);
    act(() => {
        fireEvent.click(view.getByRole("button", { name: "Ready" }));
    });
    expect(room.sendCommand).toHaveBeenLastCalledWith(
        room.world,
        trades.commands.ready,
        { trade: "a trade", revision: 3, isReady: true },
    );

    //  A send home the room took first leaves the bag short of an offer
    //  it has yet to answer.
    act(() => room.rows!.onPackChange({ goods: [], coins: 50 }));
    expect(room.rows!.pack.coins).toBe(50);
    room.view = readOpen({ revision: 3, bagCoins: 10, coins: 10 });
    view.rerender(<TownTrade />);
    expect(room.rows!.pack.coins).toBe(10);
});
