// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { BufferGeometry, Mesh, MeshBasicMaterial } from "three";
import { expect, it, vi } from "vitest";
import { CourtGlass } from "../../../src/views/court/CourtGlass";
import { useIsHomeShown } from "../../../src/views/venue/useSceneWhere";

vi.mock("../../../src/views/venue/useSceneWhere", () => ({
    useIsHomeShown: vi.fn(),
}));

it("warms the glass on Home and shows it only on the court", async () => {
    const geometry = new BufferGeometry();
    const material = new MeshBasicMaterial();
    const cage = () => <CourtGlass geometry={geometry} material={material} />;
    vi.mocked(useIsHomeShown).mockReturnValue(true);
    const renderer = await create(cage());
    function countDraws() {
        let draws = 0;
        renderer.scene.instance.traverseVisible((object) => {
            if (object instanceof Mesh && object.material === material) draws++;
        });
        return draws;
    }
    try {
        expect(countDraws()).toBe(0);
        const warm = renderer.scene.instance.getObjectByName("warm copies");
        expect(warm?.getObjectByProperty("material", material)).toBeInstanceOf(
            Mesh,
        );
        vi.mocked(useIsHomeShown).mockReturnValue(false);
        await renderer.update(cage());
        expect(countDraws()).toBe(1);
        vi.mocked(useIsHomeShown).mockReturnValue(true);
        await renderer.update(cage());
        expect(countDraws()).toBe(0);
    } finally {
        await renderer.unmount();
        geometry.dispose();
        material.dispose();
    }
});
