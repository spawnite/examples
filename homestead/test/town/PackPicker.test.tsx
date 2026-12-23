// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { PanelProps } from "@spawnite/engine";
import { FarmItem } from "../../src/farm/items";
import {
    lastLoadLine,
    PackPicker,
    PackStage,
    type PackPickerProps,
} from "../../src/town/PackPicker";
import type { TradeStock } from "../../src/town/trade";

//  The HUD's slots and dnd-kit live in a Game; here the sheet draws in
//  place, and its drags and drops are plain boxes.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
    Draggable: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropTarget: ({ children }: { children: ReactNode }) => (
        <div>{children}</div>
    ),
}));

const bag: TradeStock = {
    goods: [{ item: FarmItem.Wheat, count: 40 }],
    coins: 2,
};
const empty: TradeStock = { goods: [], coins: 0 };

/** The picker over `bag`, its calls spied. */
function openPicker(
    options: Partial<Pick<PackPickerProps, "pack" | "stage" | "emptyLabel">>,
) {
    const onGo = vi.fn();
    const onCancel = vi.fn();
    const onPackChange = vi.fn();
    const view = render(
        <PackPicker
            open
            title="Take to town"
            bag={bag}
            pack={options.pack ?? empty}
            onPackChange={onPackChange}
            stage={options.stage ?? PackStage.Packing}
            goLabel="Go to town"
            emptyLabel={options.emptyLabel}
            onGo={onGo}
            onCancel={onCancel}
        />,
    );
    onTestFinished(view.unmount);
    return { view, onGo, onCancel, onPackChange };
}

describe("PackPicker", () => {
    it("takes the pack down as the bag shrinks while the player packs, and not once it is on its way", () => {
        const picker = openPicker({ pack: bag });
        const sold: TradeStock = {
            goods: [{ item: FarmItem.Wheat, count: 12 }],
            coins: 2,
        };
        const rerender = (stage: PackStage) =>
            picker.view.rerender(
                <PackPicker
                    open
                    title="Take to town"
                    bag={sold}
                    pack={bag}
                    onPackChange={picker.onPackChange}
                    stage={stage}
                    goLabel="Go to town"
                    onGo={picker.onGo}
                    onCancel={picker.onCancel}
                />,
            );
        rerender(PackStage.Sending);
        expect(picker.onPackChange).not.toHaveBeenCalled();
        rerender(PackStage.Packing);
        expect(picker.onPackChange).toHaveBeenCalledWith(sold);
    });

    it("goes with nothing where nothing is packed, and with the pack where one is", () => {
        const nothing = openPicker({ emptyLabel: "Go with nothing" });
        fireEvent.click(
            nothing.view.getByRole("button", { name: "Go with nothing" }),
        );
        expect(nothing.onGo).toHaveBeenCalledOnce();
        nothing.view.unmount();

        const packed = openPicker({
            emptyLabel: "Go with nothing",
            pack: { goods: [{ item: FarmItem.Wheat, count: 5 }], coins: 0 },
        });
        expect(
            packed.view.getByRole("button", { name: "Go to town" }),
        ).toBeEnabled();
    });

    it("unpacks every good and coin at one press, and offers none with nothing packed", () => {
        const packed = openPicker({ pack: bag });
        fireEvent.click(
            packed.view.getByRole("button", { name: "Unpack all" }),
        );
        expect(packed.onPackChange).toHaveBeenCalledWith(empty);
        packed.view.unmount();

        const { view } = openPicker({});
        expect(view.queryByRole("button", { name: "Unpack all" })).toBeNull();
    });

    //  The town door, the send home and the fetch all open this sheet, and
    //  its one press sends the load, so a typed amount would leave before
    //  the player saw it capped.
    it("shows the packed coins as a count, with no field to type them into", () => {
        const { view } = openPicker({ pack: { goods: [], coins: 2 } });
        expect(
            view.getByRole("img", { name: "2 coins, your offer" }),
        ).toBeInTheDocument();
        expect(view.queryByRole("textbox")).toBeNull();
        expect(view.getByRole("button", { name: "Clear coins" })).toBeEnabled();
    });

    it("closes from the X in its corner, with no Cancel beside the main button", () => {
        const { view, onCancel } = openPicker({});
        fireEvent.click(view.getByRole("button", { name: "Close" }));
        expect(onCancel).toHaveBeenCalledOnce();
        expect(view.queryByRole("button", { name: "Cancel" })).toBeNull();
    });

    it("waits for a pick where the sheet has no way to go empty", () => {
        const { view } = openPicker({});
        expect(view.getByRole("button", { name: "Go to town" })).toBeDisabled();
    });

    it("locks while the pack is on its way, with no way to cancel", () => {
        const { view } = openPicker({
            stage: PackStage.Sending,
            pack: { goods: [{ item: FarmItem.Wheat, count: 5 }], coins: 0 },
        });
        expect(
            view.getByRole("button", { name: "On its way…" }),
        ).toBeDisabled();
        expect(view.queryByRole("button", { name: "Close" })).toBeNull();
    });

    it("locks while a load that never left comes back, and says so", () => {
        const { view } = openPicker({
            stage: PackStage.Returning,
            pack: { goods: [{ item: FarmItem.Wheat, count: 5 }], coins: 0 },
        });
        expect(
            view.getByRole("button", { name: "Coming back…" }),
        ).toBeDisabled();
        expect(view.queryByRole("button", { name: "Close" })).toBeNull();
    });

    it("offers only to go with nothing while the last load waits", () => {
        const { view, onGo } = openPicker({
            stage: PackStage.Waiting,
            emptyLabel: "Go with nothing",
        });
        expect(view.getByText(lastLoadLine)).toBeInTheDocument();
        expect(view.queryByRole("group", { name: "Bag" })).toBeNull();
        fireEvent.click(view.getByRole("button", { name: "Go with nothing" }));
        expect(onGo).toHaveBeenCalledOnce();
    });
});
