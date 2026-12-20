// @vitest-environment node
import { useThree } from "@react-three/fiber";
import { act } from "@react-three/test-renderer";
import { renderViewForTest } from "@spawnite/engine/testing/page";
import { Mesh, type Scene } from "three";
import { expect } from "vitest";
import { BarnTrait, barnRules } from "../../src/farm/barn";
import { TroughGoods } from "../../src/farm/BarnTrough";
import { it, openVillage } from "./farmyard";

it("stands a pail at the barn's door for each pail of milk waiting, each in its own place", async ({
    scene,
}) => {
    const { farm } = await openVillage(scene);
    const [barn] = farm.world.query(BarnTrait);
    if (!barn) throw new Error("no barn on the village");
    barn.set(BarnTrait, { fed: false, eggs: 0, milk: barnRules.milk });
    let viewScene: Scene | undefined;
    function ReadScene() {
        viewScene = useThree((state) => state.scene);
        return null;
    }
    const view = await renderViewForTest(farm.world, barn, () => (
        <>
            <TroughGoods />
            <ReadScene />
        </>
    ));
    await act(() => view.advanceFrames(1, 1 / 60));

    const cards: Mesh[] = [];
    viewScene?.traverse((object) => {
        if (object instanceof Mesh) cards.push(object);
    });
    expect(cards).toHaveLength(barnRules.milk);
    const places = new Set(
        cards.map(({ position }) => position.toArray().join()),
    );
    expect(places.size).toBe(barnRules.milk);
}, 60_000);
