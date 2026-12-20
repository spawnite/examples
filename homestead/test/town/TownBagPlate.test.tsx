// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";
import { closeFetch, openFetch } from "../../src/town/FetchPicker";
import { TownBagStatus } from "../../src/town/townBag";
import { TownBagPlate } from "../../src/town/TownBagPlate";

const plate = vi.hoisted(() => ({
    status: undefined as string | undefined,
    coins: 12,
    sending: null,
}));

//  The plate reads the bag's status from the page's world; here it reads
//  `plate`, and its Panel draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorldRead: () => plate,
    Panel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

function openPlate(status: TownBagStatus | undefined) {
    plate.status = status;
    const view = render(<TownBagPlate />);
    onTestFinished(view.unmount);
    return view;
}

const menuRows = ["Send to the farm", "Fetch from the farm"];

it("opens the bag's menu of both ways from its coins while the bag is open", () => {
    const view = openPlate(TownBagStatus.Open);
    for (const name of menuRows)
        expect(view.queryByRole("button", { name })).toBeNull();

    act(
        () =>
            void fireEvent.click(
                view.getByRole("button", { name: "Town bag" }),
            ),
    );

    for (const name of menuRows)
        expect(view.getByRole("button", { name })).toBeTruthy();
});

it("shows no menu while the bag opens, once it is lost, or for a guest", () => {
    for (const status of [
        TownBagStatus.Opening,
        TownBagStatus.Closed,
        TownBagStatus.Guest,
        undefined,
    ]) {
        const view = openPlate(status);
        expect(view.queryByRole("button", { name: "Town bag" })).toBeNull();
        view.unmount();
    }
});

it("keeps the menu shut while a picker that moves goods shows", () => {
    act(openFetch);
    onTestFinished(() => act(closeFetch));
    const view = openPlate(TownBagStatus.Open);

    act(
        () =>
            void fireEvent.click(
                view.getByRole("button", { name: "Town bag" }),
            ),
    );

    for (const name of menuRows)
        expect(view.queryByRole("button", { name })).toBeNull();
});
