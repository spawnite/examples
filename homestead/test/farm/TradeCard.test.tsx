// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { expect, it, vi } from "vitest";
import { FarmItem } from "../../src/farm/items";
import { TradeCard } from "../../src/farm/TradeCard";

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    usePixelTexture: () => ({ map: null }),
}));

it("lets go of what it holds once, as it hides or as it unmounts first", async () => {
    const cut = vi.fn();
    const cutView = await create(
        <TradeCard
            item={FarmItem.TreeSeed}
            at={[1, 2, 3]}
            showSeconds={0}
            hideSeconds={1}
            onHidden={cut}
        />,
    );
    await cutView.advanceFrames(1, 0.1);

    await cutView.unmount();

    expect(cut).toHaveBeenCalledOnce();
    expect(cut).toHaveBeenCalledWith([1, 2, 3]);
    const hidden = vi.fn();
    const hiddenView = await create(
        <TradeCard
            item={FarmItem.TreeSeed}
            at={[1, 2, 3]}
            showSeconds={0}
            hideSeconds={1}
            onHidden={hidden}
        />,
    );
    await hiddenView.advanceFrames(3, 0.5);
    await hiddenView.unmount();
    expect(hidden).toHaveBeenCalledOnce();
});
