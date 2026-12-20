import { act, create } from "@react-three/test-renderer";
import { isValidElement, type ReactNode } from "react";
import { expect, vi } from "vitest";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import { GuideStep } from "../../src/farm/guide";
import { VillageBoard } from "../../src/farm/VillageBoard";
import { it, openFarm } from "./farmyard";
import { standGuideAt } from "./guideYard";

//  Every plate the board hangs is drawn in drei's Html; the mock keeps
//  what each plate mounted now would draw.
const plates = vi.hoisted(() => new Map<symbol, unknown>());

vi.mock("@react-three/drei", async (importOriginal) => {
    const { useEffect, useRef } = await import("react");
    return {
        ...(await importOriginal<typeof import("@react-three/drei")>()),
        Html: ({ children }: { children: ReactNode }) => {
            const key = useRef(Symbol("plate")).current;
            plates.set(key, children);
            useEffect(() => () => void plates.delete(key), [key]);
            return null;
        },
    };
});

/** The words a plate's markup holds, nested elements' words included. */
function readWords(node: unknown): string {
    if (typeof node === "string" || typeof node === "number")
        return String(node);
    if (Array.isArray(node)) return node.map(readWords).join(" ");
    if (isValidElement<{ children?: ReactNode }>(node))
        return readWords(node.props.children);
    return "";
}

it("hangs no line under its cards on the move-in mark", async ({ scene }) => {
    await readyRendererForTest();
    const yard = await openFarm(scene);
    await standGuideAt(yard, GuideStep.FillRequests);
    const view = await create(
        <WorldProvider world={yard.farm.world}>
            <VillageBoard position={[0, 0, 0]} />
        </WorldProvider>,
    );
    await act(async () => view.advanceFrames(2, 1 / 60));

    const words = [...plates.values()].map(readWords).join(" ");
    await act(async () => view.unmount());
    expect(words).not.toMatch(/moves in/);
}, 60_000);
