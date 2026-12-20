// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readyRendererForTest } from "@spawnite/engine";
import {
    type Mesh,
    type MeshLambertMaterial,
    type Object3D,
    Texture,
} from "three";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { NeighbourFigure } from "../../src/farm/NeighbourFigure";
import { paintFrameCanvas } from "../../src/farm/neighbourGhost";

//  The sheet's image and the painted canvas need a page: a loaded
//  texture and a stand-in canvas take their places.
const sheet = vi.hoisted(() => ({ isBottomRowFirst: false }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useSpriteTexture: () => {
        const texture = new Texture();
        texture.flipY = !sheet.isBottomRowFirst;
        return texture;
    },
}));
vi.mock("../../src/farm/neighbourGhost", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    paintFrameCanvas: vi.fn(),
}));

const painted = { width: 128, height: 128 };

beforeAll(async () => {
    await readyRendererForTest();
});

/** The figures still mounted, unmounted after each test: an unmount
 *  hands each mesh its default material back. */
const mounted = new Set<() => Promise<void>>();

afterEach(async () => {
    for (const unmount of mounted) await unmount();
    mounted.clear();
    vi.mocked(paintFrameCanvas).mockReset();
    sheet.isBottomRowFirst = false;
});

/** Mounts the figure and reads its meshes. */
async function mountFigure() {
    const renderer = await create(<NeighbourFigure />);
    await act(() => renderer.advanceFrames(2, 1 / 60));
    const meshes: Mesh[] = [];
    renderer.scene.instance.traverse((object: Object3D) => {
        if ((object as Mesh).isMesh) meshes.push(object as Mesh);
    });
    mounted.add(() => renderer.unmount());
    return meshes;
}

it("draws the painted figure as a solid cut-out, with no hashed alpha that re-rolls as the camera moves", async () => {
    //  A stand-in canvas: the texture only carries it.
    vi.mocked(paintFrameCanvas).mockReturnValue(
        painted as unknown as HTMLCanvasElement,
    );
    const [figure] = await mountFigure();
    const material = figure?.material as MeshLambertMaterial;
    expect(material.map?.image).toBe(painted);
    expect(material.alphaHash).toBe(false);
    expect(material.transparent).toBe(false);
    expect(material.alphaTest).toBe(0.5);
});

it("draws no figure where the browser gave no canvas to paint it", async () => {
    vi.mocked(paintFrameCanvas).mockReturnValue(null);
    expect(await mountFigure()).toEqual([]);
});

it.each([false, true])(
    "cuts the figure from a sheet whose image holds its bottom row first where the texture says so: %s",
    async (isBottomRowFirst) => {
        sheet.isBottomRowFirst = isBottomRowFirst;
        vi.mocked(paintFrameCanvas).mockReturnValue(null);
        await mountFigure();
        expect(vi.mocked(paintFrameCanvas).mock.calls[0]?.[0]).toMatchObject({
            isBottomRowFirst,
        });
    },
);
