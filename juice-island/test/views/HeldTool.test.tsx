// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    findSocket,
    HumanoidSocket,
    Npc,
    NpcTrait,
    readyRendererForTest,
    WorldProvider,
} from "@spawnite/engine";
import { addTrait, requireAuthority } from "@spawnite/engine/core";
import { afterEach, expect, it } from "vitest";
import { HeldToolTrait, IslandTool } from "../../src/workers/helpers";
import { openIsland, renderIsland, type World } from "../island";

//  A worker the rack lends the prep knife holds it in its right hand's grip,
//  drawn by the tool rack's overlay on the worker's character.

const renderers: {
    renderer: Awaited<ReturnType<typeof create>>;
    world: World;
}[] = [];

afterEach(async () => {
    for (const { renderer, world } of renderers.splice(0))
        await renderIsland(world, () => renderer.unmount());
});

it("draws the prep knife under a worker's right grip while the rack lends it", async () => {
    const { world } = await openIsland();
    await readyRendererForTest();
    let renderer!: Awaited<ReturnType<typeof create>>;
    await renderIsland(world, async () => {
        renderer = await create(
            <WorldProvider world={world}>
                <Npc name="Lent worker" nameplate={false} />
            </WorldProvider>,
        );
    });
    renderers.push({ renderer, world });
    const worker = world
        .query(NpcTrait)
        .find((npc) => npc.get(NpcTrait)?.name === "Lent worker")!;
    await renderIsland(world, () =>
        addTrait(requireAuthority(world), worker, HeldToolTrait, {
            tool: IslandTool.PrepKnife,
            endsAtSeconds: 99999999999,
        }),
    );
    //  A frame to find the body's sockets, and one to hang the knife.
    await act(() => renderer.advanceFrames(2, 1 / 60));
    const grip = findSocket(worker, HumanoidSocket.RightGrip);
    if (!grip) throw new Error("The worker hung no right grip.");
    expect(grip.getObjectByName("prep-knife")).toBeDefined();
});
