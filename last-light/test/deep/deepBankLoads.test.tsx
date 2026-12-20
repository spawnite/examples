// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { DeepBankView } from "../../src/deep/DeepBankView";

//  The bank's drawing code loads after the first load: the view draws
//  nothing till it lands, then draws the bank. A load that fails is
//  deepBankLoadFails.test.tsx's.

vi.mock("../../src/deep/DeepBankDraw", () => ({
    DeepBankDraw: () => <group name="deep-bank" />,
}));

it("draws the bank once its code lands", async () => {
    const renderer = await create(<DeepBankView />);
    await act(async () => {
        await new Promise((settle) => setTimeout(settle, 0));
    });
    expect(
        renderer.scene.findAll((node) => node.props.name === "deep-bank"),
    ).toHaveLength(1);
    await act(() => renderer.unmount());
});
