// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import {
    AuthorityTrait,
    readPlayerId,
    RunContext,
    useSettings,
    WorldProvider,
} from "@spawnite/engine";
import { addPlayer, it, runAfterPoseForTest } from "@spawnite/engine/testing";
import { Bone, Color, Mesh, Object3D } from "three";
import { afterEach, expect } from "vitest";
import { MarketCrates } from "../../../src/market/controls/MarketCrates";
import {
    readLetters,
    shortenName,
} from "../../../src/market/controls/MarketPlate";
import { readMarketColour } from "../../../src/market/controls/marketColour";
import { MarketLoadTrait } from "../../../src/market/market";

function body(x: number) {
    const root = new Object3D();
    root.position.x = x;
    for (const name of ["Middle2.L", "Middle2.R", "Head"]) {
        const bone = new Bone();
        bone.name = name;
        root.add(bone);
    }
    return root;
}

afterEach(() => useSettings.setState({ showPlayerNames: true }));

it("names the page's own player once a friend is in the world", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const ada = world.spawn(MarketLoadTrait);
    const player = addPlayer(world, { name: "Ada", controlled: ada });
    ada.add(AuthorityTrait({ context: RunContext.Client }));
    const page = await create(
        <WorldProvider world={world}>
            <MarketCrates />
        </WorldProvider>,
    );
    const find = (name: string) => page.scene.instance.getObjectByName(name);
    try {
        expect(find("local-plate")).toBeUndefined();
        const ben = await act(async () => world.spawn(MarketLoadTrait));
        act(() => {
            addPlayer(world, { name: "Ben", controlled: ben });
        });
        runAfterPoseForTest(ada, body(3));
        await act(async () => {
            await page.advanceFrames(1, 1 / 60);
        });
        const plate = find("local-plate");
        expect(plate?.visible).toBe(true);
        expect(plate?.position.x).toBe(3);
        const pill = find("plate-pill");
        if (!(pill instanceof Mesh)) throw new Error("Missing pill");
        const colours = pill.geometry.getAttribute("color");
        const paint = new Color().fromBufferAttribute(
            colours,
            colours.count - 1,
        );
        expect(`#${paint.getHexString()}`).toBe(
            readMarketColour(world, readPlayerId(player)),
        );
        // Pill and name share one order, or two plates would mix.
        const meshes = plate?.getObjectsByProperty("isMesh", true) ?? [];
        expect(meshes.length).toBeGreaterThan(1);
        const orders = meshes.map((mesh) => mesh.parent?.renderOrder);
        expect(new Set(orders)).toEqual(new Set([1000]));
        await act(() => useSettings.setState({ showPlayerNames: false }));
        expect(find("local-plate")).toBeUndefined();
        await act(() => useSettings.setState({ showPlayerNames: true }));
        expect(find("local-plate")).toBeDefined();
        act(() => ben.destroy());
        expect(find("local-plate")).toBeUndefined();
    } finally {
        await page.unmount();
    }
});

it("keeps a long name short", () => {
    expect(shortenName("Ada")).toBe("Ada");
    expect(shortenName("👩‍🌾".repeat(20))).toBe(`${"👩‍🌾".repeat(13)}…`);
    expect(shortenName("Captain Citrus the Third")).toBe("Captain Citru…");
});

it("grows the letters with the character on a large screen", () => {
    expect(readLetters({ width: 390, height: 844 })).toBe(15);
    expect(readLetters({ width: 844, height: 390 })).toBe(15);
    expect(readLetters({ width: 1920, height: 1080 })).toBe(26);
});
