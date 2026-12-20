// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { StrictMode } from "react";
import { DataTexture } from "three";
import { expect, vi } from "vitest";
import {
    GroundTrait,
    requireAuthority,
    requireHeightfieldSurface,
    setTrait,
    WorldProvider,
} from "@spawnite/engine";
import { test } from "@spawnite/engine/testing";
import {
    fillForestCanopy,
    type FelledTree,
} from "../../src/forest/forestCanopy";
import { game } from "../../src/game";
import { FelledCanopy, listFelled } from "../../src/gathering/GatheringNodes";
import { NodeStatesTrait } from "../../src/gathering/nodes";
import { listForestSites } from "../../src/gathering/forestSites";
import { createNodeScatter } from "../../src/gathering/scatter";
import { NodeKind } from "../../src/gathering/resources";
import { ForestEdge } from "../../src/scenes/ForestEdge";

//  A felled marked tree's crown leaves the page's canopy until its renewal:
//  the gathering hands the canopy every felled stand tree, a world loaded
//  with a spent one before the canopy is planted, and none once the dawn
//  makes it whole.

const it = test.extend("plugins", () => game.plugins);

it(
    "hands the page's canopy a spent marked tree a world loaded with, and none once it stands again",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        await scene(ForestEdge, world);
        const surface = world
            .queryFirst(GroundTrait)
            ?.get(GroundTrait)?.surface;
        if (!surface) throw new Error("The forest edge laid no ground.");
        const ground = requireHeightfieldSurface(surface);
        const sites = listForestSites(
            {
                readHeight: (x, z) => ground.readHeightAt({ x, z }),
                readSlope: (x, z) => ground.readSlopeAt({ x, z }),
                half: ground.size / 2,
            },
            ground.sea,
        );
        const scatter = createNodeScatter(sites);
        const tree = sites.find(
            (site) => site.kind === NodeKind.MarkedTree && site.tree,
        );
        if (!tree) throw new Error("The forest edge marks no stand tree.");
        //  The world's states as a save restores them: the tree spent, two
        //  dawns to wait.
        const authority = requireAuthority(world);
        setTrait(authority, world, NodeStatesTrait, {
            nodes: new Map([
                [
                    tree.id,
                    { kind: NodeKind.MarkedTree, health: 0, dawnsLeft: 2 },
                ],
            ]),
        });
        const setFelled = vi.fn<(felled: readonly FelledTree[]) => void>();
        fillForestCanopy({
            options: { texture: new DataTexture(), size: [1, 1] },
            write: vi.fn(),
            install: vi.fn(),
            setFelled,
            bakeQueued: vi.fn(),
        });

        //  The gathering's felled trees as the page reads them.
        const readFelled = () =>
            new Map(listFelled(world).map(({ site, state }) => [site, state]));
        const page = await create(
            <StrictMode>
                <WorldProvider world={world}>
                    <FelledCanopy felled={readFelled()} scatter={scatter} />
                </WorldProvider>
            </StrictMode>,
        );
        expect(setFelled).toHaveBeenLastCalledWith(
            [{ x: tree.x, z: tree.z }],
            [],
        );

        //  The dawn that makes it whole.
        setTrait(authority, world, NodeStatesTrait, { nodes: new Map() });
        await page.update(
            <StrictMode>
                <WorldProvider world={world}>
                    <FelledCanopy felled={readFelled()} scatter={scatter} />
                </WorldProvider>
            </StrictMode>,
        );
        expect(setFelled).toHaveBeenLastCalledWith([], []);
        await act(async () => page.unmount());
    },
);
