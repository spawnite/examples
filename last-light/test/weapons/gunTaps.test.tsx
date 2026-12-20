// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readyRendererForTest, type TapProps } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { beforeEach, expect, vi } from "vitest";
import { arms } from "../../src/weapons/arms.plugin";
import { GunsHud } from "../../src/weapons/GunsHud";

//  The touch buttons the guns' HUD claims hidden while no gun is drawn: a
//  tool in hand keeps Fire, which swings it, and hides Aim and Reload.

const page = vi.hoisted(() => ({
    hidden: [] as string[],
    isToolInHand: false,
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useCoarsePointer: () => true,
        //  The touch bar names a second kind of round, which no world here
        //  holds.
        useCharacter: () => undefined,
        useWorldRead: () => false,
        Hud: ({ children }: { children: unknown }) => children,
        Tap: ({ input, hidden }: TapProps) => {
            if (hidden && input) page.hidden.push(input.name);
            return null;
        },
    };
});
vi.mock("@spawnite/engine/inventory", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/inventory")>()),
    EquipmentHotbar: () => null,
}));
vi.mock("../../src/woodsman/toolInHand", () => ({
    useIsToolInRightHand: () => page.isToolInHand,
    useIsOwnToolInHand: () => page.isToolInHand,
}));

vi.mock("../../src/deep/isDowned", () => ({ useIsDowned: () => false }));

beforeEach(() => {
    page.hidden.length = 0;
});

async function mountHud() {
    await readyRendererForTest();
    const renderer = await create(<GunsHud />);
    await act(() => renderer.unmount());
}

it("leaves the Fire button to the tool in hand, which it swings, with no gun drawn", async () => {
    page.isToolInHand = true;
    await mountHud();
    expect(page.hidden).not.toContain(arms.actions.fire.name);
});

it("keeps Aim and Reload hidden with a tool in hand, and all three with an empty hand", async () => {
    page.isToolInHand = true;
    await mountHud();
    expect(page.hidden).toEqual(
        expect.arrayContaining([
            arms.actions.aim.name,
            arms.actions.reload.name,
        ]),
    );
    page.hidden.length = 0;
    page.isToolInHand = false;
    await mountHud();
    expect(page.hidden).toEqual(
        expect.arrayContaining([
            arms.actions.fire.name,
            arms.actions.aim.name,
            arms.actions.reload.name,
        ]),
    );
});
