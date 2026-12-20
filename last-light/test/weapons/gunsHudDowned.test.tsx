// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readyRendererForTest } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { beforeEach, expect, vi } from "vitest";
import { GunsHud } from "../../src/weapons/GunsHud";

//  A knocked-out keeper fires nothing, so the guns' HUD draws no weapon
//  bar while down: the knockout screen holds the bottom of the screen, and
//  on a short one a bar there lifts it off the top.

const page = vi.hoisted(() => ({
    isCoarse: false,
    isDowned: false,
    bars: [] as string[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCoarsePointer: () => page.isCoarse,
    //  The touch bar names a second kind of round, which no world here
    //  holds.
    useCharacter: () => undefined,
    useWorldRead: () => false,
    Hud: ({ children }: { children: unknown }) => children,
    Tap: () => null,
}));
vi.mock("@spawnite/engine/inventory", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/inventory")>()),
    EquipmentHotbar: () => {
        page.bars.push("touch");
        return null;
    },
}));
vi.mock("../../src/weapons/WeaponBar", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/weapons/WeaponBar")>()),
    WeaponBar: () => {
        page.bars.push("desktop");
        return null;
    },
}));
vi.mock("../../src/woodsman/toolInHand", () => ({
    useIsToolInRightHand: () => false,
    useIsOwnToolInHand: () => false,
}));
vi.mock("../../src/deep/isDowned", () => ({
    useIsDowned: () => page.isDowned,
}));

beforeEach(() => {
    page.bars.length = 0;
});

async function mountHud() {
    await readyRendererForTest();
    const renderer = await create(<GunsHud />);
    await act(() => renderer.unmount());
}

it("draws the weapon bar on a desktop and on a phone while standing", async () => {
    page.isDowned = false;
    page.isCoarse = false;
    await mountHud();
    page.isCoarse = true;
    await mountHud();
    expect(page.bars).toEqual(["desktop", "touch"]);
});

it("draws no weapon bar while knocked out, on a desktop or a phone", async () => {
    page.isDowned = true;
    page.isCoarse = false;
    await mountHud();
    page.isCoarse = true;
    await mountHud();
    expect(page.bars).toEqual([]);
});
