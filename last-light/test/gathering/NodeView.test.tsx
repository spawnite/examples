// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    RefTrait,
    WorldProvider,
} from "@spawnite/engine";
import {
    readTrait,
    requireAuthority,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { Group } from "three";
import { expect, vi } from "vitest";
import { readSiteId } from "../../src/gathering/bands";
import { SiteLook } from "../../src/gathering/GatheringNodes";
import { GatherNodeTrait } from "../../src/gathering/nodes";
import { type PlacedSite } from "../../src/gathering/forestSites";
import { NodeKind } from "../../src/gathering/resources";

//  A node's look on the page, as `GatheringNodes` draws one for each site in
//  sight, is its entity's view once the room has sent the entity: the
//  entity's placement is the look, so the prompt of the Interact the room
//  gives the node stands on it, and the engine draws no empty view of its
//  own beside it. A look with no entity yet binds nothing, and binds the
//  entity once it arrives.

//  A swing node's prompt needs the canvas's fiber context; this file reads
//  only the binding.
vi.mock("../../src/gathering/SwingNodePrompt", () => ({
    SwingNodePrompt: () => null,
}));

const site: PlacedSite = {
    id: readSiteId(NodeKind.MarkedTree, 2.4, -1.2),
    kind: NodeKind.MarkedTree,
    x: 2.4,
    y: 6.7,
    z: -1.2,
    reach: 2,
};

it("binds the node's entity to its look once the room has sent it, and lets it go when the entity leaves or the look goes", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const node = spawn(requireAuthority(world), {
        position: [site.x, site.y, site.z],
        traits: [GatherNodeTrait({ siteId: site.id, kind: site.kind })],
    });
    await readyRendererForTest();
    const draw = (entity: Entity | null) => (
        <WorldProvider world={world}>
            {entity && <SiteLook site={site} entity={entity} />}
        </WorldProvider>
    );
    //  As data alone: no view, and no entity bound.
    const renderer = await create(draw(null));
    expect(readTrait(node, RefTrait)).toBeUndefined();
    //  The room sends the node: the look is its view, at the site.
    await act(async () => renderer.update(draw(node)));
    const drawn = readTrait(node, RefTrait)?.object;
    expect(drawn).toBeInstanceOf(Group);
    expect(drawn?.position.toArray()).toEqual([site.x, site.y, site.z]);
    //  Out of the room's reach and back: let go, then bound again.
    await act(async () => renderer.update(draw(null)));
    expect(readTrait(node, RefTrait)?.object).not.toBe(drawn);
    await act(async () => renderer.update(draw(node)));
    expect(readTrait(node, RefTrait)?.object).toBeInstanceOf(Group);
    await act(() => renderer.unmount());
});
