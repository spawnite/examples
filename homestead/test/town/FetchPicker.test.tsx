// @vitest-environment jsdom
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { OpenPlayerRecordRefusal } from "@spawnite/engine";
import { openFarm, type OpenedFarm } from "../../src/town/farmFetch";
import {
    closeFetch,
    FetchPicker,
    openFetch,
    useIsFetchOpen,
} from "../../src/town/FetchPicker";

//  The farm opens through `openFarm`, which answers here as a farm held in
//  another tab, then as refused, so the picker's own ask is what decides
//  whether it takes the farm. Its Panel draws in place.
vi.mock("../../src/town/farmFetch", () => ({
    openFarm: vi.fn(),
    fetchFromFarm: vi.fn(),
    fetchIdPrefix: "fetch-",
}));
//  The pick itself is PackPicker's, tested on its own: here its go button
//  alone stands for it.
vi.mock("../../src/town/PackPicker", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/town/PackPicker")>()),
    PackPicker: ({ goLabel }: { goLabel: string }) => (
        <button type="button">{goLabel}</button>
    ),
}));
const world = vi.hoisted(() => ({}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => world,
    Panel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const opens = vi.mocked(openFarm);

afterEach(() => {
    opens.mockReset();
});

async function askAboutTheFarm() {
    opens
        .mockResolvedValueOnce(OpenPlayerRecordRefusal.HeldInAnotherTab)
        .mockResolvedValue(OpenPlayerRecordRefusal.Unknown);
    const view = render(<FetchPicker />);
    onTestFinished(view.unmount);
    act(openFetch);
    await view.findByRole("button", { name: "Fetch from here" });
    return view;
}

const takeOvers = () =>
    opens.mock.calls.map(([, options]) => options?.takeOver);

it("takes the farm from another tab only once the player says so", async () => {
    const view = await askAboutTheFarm();
    expect(takeOvers()).toEqual([false]);

    act(
        () =>
            void fireEvent.click(
                view.getByRole("button", { name: "Fetch from here" }),
            ),
    );

    await waitFor(() => expect(takeOvers()).toEqual([false, true]));
});

it("takes nothing where the player closes the ask", async () => {
    const view = await askAboutTheFarm();

    act(
        () => void fireEvent.click(view.getByRole("button", { name: "Close" })),
    );

    expect(view.queryByRole("button", { name: "Fetch from here" })).toBeNull();
    const isOpen = render(<OpenState />);
    onTestFinished(isOpen.unmount);
    expect(isOpen.container.textContent).toBe("closed");
    expect(takeOvers()).toEqual([false]);
});

function OpenState() {
    return <>{useIsFetchOpen() ? "open" : "closed"}</>;
}

it("opens the farm again only once the app let the last open go", async () => {
    let release: (() => void) | undefined;
    const close = vi.fn(
        () =>
            new Promise<void>((resolve) => {
                release = resolve;
            }),
    );
    //  The farm opens once, held until its release lands, then refuses.
    opens
        .mockResolvedValueOnce({
            record: { close },
            stock: { goods: [], coins: 5 },
        } as unknown as OpenedFarm)
        .mockResolvedValue(OpenPlayerRecordRefusal.Unknown);
    const view = render(<FetchPicker />);
    onTestFinished(view.unmount);
    act(openFetch);
    await view.findByRole("button", { name: "Fetch" });

    act(closeFetch);
    act(openFetch);
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(opens).toHaveBeenCalledTimes(1);

    await act(async () => release?.());
    await waitFor(() => expect(opens).toHaveBeenCalledTimes(2));
});

it("opens the farm again only once an open it cancelled was withdrawn", async () => {
    const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    onTestFinished(() => logged.mockRestore());
    let withdraw: ((reason: Error) => void) | undefined;
    opens
        .mockImplementationOnce(
            () =>
                new Promise((_, reject) => {
                    withdraw = reject;
                }),
        )
        .mockResolvedValue(OpenPlayerRecordRefusal.Unknown);
    const view = render(<FetchPicker />);
    onTestFinished(view.unmount);
    act(openFetch);
    await waitFor(() => expect(opens).toHaveBeenCalledTimes(1));

    act(closeFetch);
    expect(opens.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    act(openFetch);
    await act(async () => undefined);
    expect(opens).toHaveBeenCalledTimes(1);

    await act(async () => withdraw?.(new Error("cancelled")));
    await waitFor(() => expect(opens).toHaveBeenCalledTimes(2));
    expect(logged).not.toHaveBeenCalled();
});
