// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { Texture } from "three";
import { expect, vi } from "vitest";
import { WorldProvider, type InstancedModelProps } from "@spawnite/engine";
import { test } from "@spawnite/engine/testing";
import { ForestDressing } from "../../src/forest/ForestDressing";
import type { HeldClearings } from "../../src/gathering/useClearings";
import { game } from "../../src/game";
import { ForestEdge } from "../../src/scenes/ForestEdge";

//  The homes' clearings the dressing reads, set by the test, and each set
//  the dressing renders. The page loads no model or image here.
const drawn = vi.hoisted(() => ({
    rows: [] as InstancedModelProps[],
    held: {
        clearings: [],
        fresh: [],
        change: 1,
    } as HeldClearings,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    loadImageTexture: () => new Texture(),
    InstancedModel: (props: InstancedModelProps) => {
        drawn.rows.push(props);
        return null;
    },
    useParticles: () => ({ spawn: vi.fn(), follow: vi.fn() }),
}));
vi.mock("../../src/gathering/useClearings", () => ({
    useClearings: () => drawn.held,
}));

const it = test.extend("plugins", () => game.plugins);

it(
    "renders again as a home's land changes only the young growth sets whose copies it leaves out, never the stand's, an idle shrink set or one an earlier home's land still filters",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        await scene(ForestEdge, world);
        const view = () => (
            <WorldProvider world={world}>
                <ForestDressing />
            </WorldProvider>
        );
        const page = await create(view());
        try {
            //  The dressing plants in a task after the page's mount.
            await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
            const young = drawn.rows.filter(
                ({ groundCover, instances }) =>
                    groundCover === true && instances.length > 0,
            );
            const spruce = young[0]?.instances[0];
            if (!spruce) throw new Error("The plot needs young growth.");
            const [x, , z] = spruce.position;

            drawn.rows.length = 0;
            drawn.held = {
                clearings: [{ x, z, radius: 0.5 }],
                fresh: [],
                change: 2,
            };
            await act(async () => page.update(view()));

            //  No set of the stand, and no shrink set while nothing shrinks.
            const standing = drawn.rows.filter(
                ({ groundCover }) => groundCover !== true,
            );
            expect(standing.map(({ model }) => model)).toEqual([]);
            //  The cleared copy's set renders without it; every other young
            //  set keeps its copies and renders nothing.
            const rendered = drawn.rows.filter(
                ({ groundCover }) => groundCover === true,
            );
            expect(rendered.length).toBeGreaterThan(0);
            expect(rendered.length).toBeLessThan(young.length);
            for (const row of rendered)
                expect(
                    row.instances.some(
                        ({ position }) => position === spruce.position,
                    ),
                ).toBe(false);

            //  A second home whose land takes only another model's copy:
            //  the first's set, still filtered by the first clearing, keeps
            //  its list and renders nothing.
            const first = young.find(({ instances }) =>
                instances.includes(spruce),
            )?.model;
            const far = (at: readonly number[]) =>
                young
                    .filter(({ model }) => model === first)
                    .every(({ instances }) =>
                        instances.every(
                            ({ position }) =>
                                Math.hypot(
                                    position[0] - at[0],
                                    position[2] - at[2],
                                ) > 1,
                        ),
                    );
            const other = young
                .filter(({ model }) => model !== first)
                .flatMap(({ instances }) => instances)
                .find(({ position }) => far(position));
            if (!other) throw new Error("The plot needs a second model.");
            drawn.rows.length = 0;
            drawn.held = {
                clearings: [
                    { x, z, radius: 0.5 },
                    { x: other.position[0], z: other.position[2], radius: 0.5 },
                ],
                fresh: [],
                change: 3,
            };
            await act(async () => page.update(view()));
            const again = drawn.rows.filter(
                ({ groundCover }) => groundCover === true,
            );
            expect(again.length).toBeGreaterThan(0);
            expect(again.map(({ model }) => model)).not.toContain(first);
        } finally {
            await page.unmount();
        }
    },
);
