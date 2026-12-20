// @vitest-environment node
import { act } from "react";
import { Vector3 } from "three";
import { expect } from "vitest";
import {
    findGroundHeight,
    InteractTrait,
    requireAuthority,
    spawn,
    spawnCharacter,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { countItem, inventory } from "@spawnite/engine/inventory";
import { addPlayer, test } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { gathering } from "../../src/gathering/gathering.plugin";
import { Gathering } from "../../src/scenes/Gathering";
import { findNodeEntity, GatherNodeTrait } from "../../src/gathering/nodes";
import { readWorldScatter } from "../../src/gathering/scatter";
import { readStrokeRoll } from "../../src/gathering/yieldDraws";
import { listChunkPlaces, readNodeYield } from "../../src/gathering/chunks";
import {
    Material,
    NodeKind,
    nodeGathers,
    nodeHealth,
    readStrokePay,
    Tool,
    toolTiers,
} from "../../src/gathering/resources";

const it = test.extend("plugins", () => game.plugins);

it(
    "places tree nodes and ore outcrops, mounts a node's Interact only near the woodsman, and lands one paid hit on a marked tree for a press",
    {
        timeout: 120_000,
    },
    async ({ scene }) => {
        const forest = await scene(Gathering);
        const { world } = forest;
        stepSeconds(forest, 0.2);
        await act(async () => undefined);
        const scatter = readWorldScatter(world);
        if (!scatter) throw new Error("The gathering scene places no nodes.");
        const kindsCount = (kind: NodeKind) =>
            scatter.sites.filter((site) => site.kind === kind).length;
        expect(scatter.sites).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    kind: NodeKind.Blackwood,
                    x: 9,
                    z: -1,
                }),
                expect.objectContaining({
                    kind: NodeKind.Heartwood,
                    x: 12,
                    z: 3,
                }),
            ]),
        );
        expect(kindsCount(NodeKind.MarkedTree)).toBeGreaterThan(100);
        expect(kindsCount(NodeKind.OreOutcrop)).toBe(73);
        //  Data, but for the few by the scene's spawn.
        expect(world.query(GatherNodeTrait).length).toBeLessThan(20);

        //  The marked tree of the map's own nearest the spawn, the woodsman
        //  beside it.
        const [site] = scatter.sites
            .filter((each) => each.kind === NodeKind.MarkedTree && each.tree)
            .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
        const out = Math.hypot(site.x, site.z);
        //  A join's spawn, under the scene's <CharacterSpawn>, so the
        //  inventory gives the start kit, the axe among it, on its first
        //  step.
        const player = addPlayer(world, { name: "Ada" });
        const character = spawnCharacter(requireAuthority(world), player, {
            position: new Vector3(
                site.x - (site.x / out) * 1.2,
                site.y + 0.5,
                site.z - (site.z / out) * 1.2,
            ),
            facing: 0,
        });
        stepSeconds(forest, 1);
        //  The start kit's axe on the hotbar's first tools slot, taken in
        //  hand, its equip played out.
        writeCommand(requireAuthority(world), player, {
            command: inventory.commands.select,
            payload: { hotbarSlot: 2 },
            entity: character,
        });
        stepSeconds(forest, 1);
        await act(async () => undefined);
        //  The scene's marked fixture by the spawn, which stands as a
        //  node near him.
        const node = findNodeEntity(world, site.id);
        if (!node) throw new Error("No node stands by the woodsman.");
        expect(node.has(InteractTrait)).toBe(true);
        //  A few near the woodsman, never the map's every node.
        expect(world.query(GatherNodeTrait).length).toBeLessThan(40);
        expect(world.query(GatherNodeTrait, InteractTrait).length).toBeLessThan(
            20,
        );
        expect(countItem(character, Tool.Axe)).toBe(1);
        //  A press of the tree's prompt, as the room takes it from the
        //  player's page, the swing command by the tree's site: one swing,
        //  one hit at the chop's strike.
        writeCommand(requireAuthority(world), player, {
            command: gathering.commands.swing,
            payload: {
                kind: site.kind,
                x: Math.round(site.x * 10),
                z: Math.round(site.z * 10),
            },
            entity: character,
        });
        stepSeconds(
            forest,
            nodeGathers[NodeKind.MarkedTree].swingSeconds + 0.2,
        );
        expect(node.get(GatherNodeTrait)?.health).toBe(nodeHealth - 3);
        //  The stroke pays its share of the tree's yield into the bag, a
        //  rich tree's three times whatever dawn the clock stands at.
        //  The start kit's axe, the first tier, on a whole tree.
        const paid = readStrokePay(
            nodeGathers[NodeKind.MarkedTree],
            readNodeYield(world, node),
            toolTiers[0],
            0,
            nodeHealth - 3,
            readStrokeRoll(site.id, nodeHealth - 3),
        );
        expect(paid).toBeGreaterThan(0);
        expect(countItem(character, Material.Wood)).toBe(paid);

        //  A tree at the map's west edge felled westward lays its chunks
        //  on the ground there, never past the edge.
        const edge = spawn(requireAuthority(world), {
            position: [-298.4, 0, -187.3],
            traits: [
                GatherNodeTrait({
                    kind: NodeKind.MarkedTree,
                    health: 0,
                    dawnsLeft: 2,
                    reach: 2,
                }),
            ],
        });
        //  Straight off the edge, and off the corner at an angle.
        const corner = spawn(requireAuthority(world), {
            position: [-298.4, 0, -298.9],
            traits: [
                GatherNodeTrait({
                    kind: NodeKind.MarkedTree,
                    health: 0,
                    dawnsLeft: 2,
                    reach: 2,
                }),
            ],
        });
        for (const [node, fall] of [
            [edge, { x: -1, z: 0 }],
            [corner, { x: -0.6, z: -0.8 }],
            [corner, { x: -0.6, z: 0.8 }],
        ] as const) {
            const places = listChunkPlaces(world, node, fall);
            expect(places).toHaveLength(
                nodeGathers[NodeKind.MarkedTree].chunks,
            );
            for (const place of places) {
                expect(Math.abs(place.x)).toBeLessThan(300);
                expect(Math.abs(place.z)).toBeLessThan(300);
                expect(findGroundHeight(world, place)).toBeCloseTo(place.y, 3);
            }
        }
    },
);
