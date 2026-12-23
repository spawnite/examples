// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CommandStatus, type PanelProps } from "@spawnite/engine";
import { TownTrade } from "../../src/town/TownTrade";
import { TradeRefusal } from "../../src/town/trade";
import { TradeStage, trades } from "../../src/town/trade.plugin";

/** The room as the page reads it, its answers held until a test gives
 *  them. */
const room = vi.hoisted(() => ({
    view: null as unknown,
    world: {},
    showNotice: vi.fn(),
    showRefusal: vi.fn(),
    sendCommand: vi.fn(),
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => room.world,
    showRefusalNotice: room.showNotice,
    showCommandRefusal: room.showRefusal,
    sendCommand: room.sendCommand,
    useWorldRead: () => room.view,
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
    Draggable: ({ children }: { children: React.ReactNode }) => (
        <div>{children}</div>
    ),
    DropTarget: ({ children }: { children: React.ReactNode }) => (
        <div>{children}</div>
    ),
}));

/** An open trade in which the player offers `coins` of 150. */
const readOpen = (revision: number, coins: number) => ({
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
    bag: { goods: [], coins: 150 },
    refusal: null,
    isRefusalYours: false,
});

/** The trade at 20 coins, and what a player does in it. `answer` settles
 *  the last command, the room's offer at `coins` by then. */
function openTrade() {
    let settle: (result: unknown) => void = () => undefined;
    room.sendCommand.mockImplementation(
        () => new Promise((resolve) => (settle = resolve)),
    );
    room.view = readOpen(1, 20);
    const view = render(<TownTrade />);
    const field = () => view.getByRole("textbox", { name: "Coins to offer" });
    return {
        view,
        field,
        type: (text: string) => {
            act(() => field().focus());
            fireEvent.input(field(), { target: { value: text } });
        },
        /** A mouse press on the main button, as a browser runs one: the
         *  press moves the focus off the field unless the page keeps it. */
        press: async (whileHeld?: () => Promise<void>) => {
            const button = view.getByRole("button", {
                name: /^(Ready|Set coins)$/,
            });
            if (fireEvent.mouseDown(button)) act(() => field().blur());
            await whileHeld?.();
            fireEvent.mouseUp(button);
            fireEvent.click(button);
        },
        answer: (result: unknown, revision: number, coins: number) =>
            act(async () => {
                room.view = readOpen(revision, coins);
                settle(result);
            }),
    };
}

const accepted = { status: CommandStatus.Accepted };

/** The offers and the Readys sent, in order. */
const readSent = () =>
    room.sendCommand.mock.calls.map(([, command, payload]) =>
        command === trades.commands.ready
            ? { ready: payload.revision }
            : { coins: payload.coins },
    );

beforeEach(() => vi.clearAllMocks());

it("sets the typed coins at the main button, then readies the offer the room took", async () => {
    const { view, field, type, press, answer } = openTrade();
    type("123");
    await press();
    expect(readSent()).toEqual([{ coins: 123 }]);
    //  The player's own amount is no offer changed under them.
    expect(room.showNotice).not.toHaveBeenCalled();
    await answer(accepted, 2, 123);
    expect(field()).toHaveValue("123");
    expect(view.queryByRole("button", { name: "Set coins" })).toBeNull();
    await press();
    expect(readSent()).toEqual([{ coins: 123 }, { ready: 2 }]);
});

it("readies no typed amount the bag capped before the player sees it", async () => {
    const { field, type, press, answer } = openTrade();
    type("999");
    //  A room near the player answers before the finger lifts.
    await press(async () => {
        if (readSent().length > 0) await answer(accepted, 2, 150);
    });
    expect(readSent()).toEqual([{ coins: 150 }]);
    await answer(accepted, 2, 150);
    expect(field()).toHaveValue("150");
    await press();
    expect(readSent()).toEqual([{ coins: 150 }, { ready: 2 }]);
});

it("readies nothing where the room refuses the typed amount", async () => {
    const { field, type, press, answer } = openTrade();
    const refused = {
        status: CommandStatus.Refused,
        reason: TradeRefusal.CoinsGone,
    };
    type("123");
    await press(async () => {
        if (readSent().length > 0) await answer(refused, 1, 20);
    });
    await answer(refused, 1, 20);
    expect(room.showRefusal.mock.lastCall?.[1]).toBe(refused);
    expect(readSent()).toEqual([{ coins: 123 }]);
    expect(field()).toHaveValue("20");
});

it("offers Ready again once Enter or leaving the field sets the coins", async () => {
    for (const leave of [
        (field: HTMLElement) => fireEvent.keyDown(field, { key: "Enter" }),
        (field: HTMLElement) => act(() => field.blur()),
    ]) {
        const { view, field, type, press } = openTrade();
        type("123");
        leave(field());
        //  The room has yet to answer, so the press says so and waits.
        expect(view.getByRole("button", { name: "Ready" })).toBeEnabled();
        await press();
        expect(room.showNotice).toHaveBeenLastCalledWith(
            room.world,
            "Your offer is on its way: press Ready again in a moment",
        );
        expect(readSent()).toEqual([{ coins: 123 }]);
        view.unmount();
        vi.clearAllMocks();
    }
});
