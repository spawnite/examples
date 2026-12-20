// @vitest-environment node
import { Vector3 } from "three";
import { expect, it } from "vitest";
import type { Entity, World } from "@spawnite/engine";
import { findStrikeEdge, noteBladeEdge } from "../../src/woodsman/bladeEdge";

it("takes a hit's striker's own point for its chips, never a nearer gatherer's edge, and none where the hit names no striker", () => {
    //  The edges are kept by world and entity, so stand-ins serve.
    const world = {} as World;
    const striker = 7 as Entity;
    const neighbour = 8 as Entity;
    //  The striker's pick point low on a stone 0.7 m off, and a neighbour's
    //  hatchet edge waist high nearer the node, both fresh.
    noteBladeEdge(world, {
        woodsman: striker,
        point: new Vector3(0.7, 0.32, 0),
        atSeconds: 10,
    });
    noteBladeEdge(world, {
        woodsman: neighbour,
        point: new Vector3(0.1, 1.05, 0),
        atSeconds: 10,
    });
    expect(findStrikeEdge(world, { nowSeconds: 10.1, striker })?.y).toBe(0.32);
    expect(findStrikeEdge(world, { nowSeconds: 10.1 })).toBeUndefined();
    //  A striker whose point is stale lends nothing, not the neighbour's.
    expect(
        findStrikeEdge(world, { nowSeconds: 10.5, striker }),
    ).toBeUndefined();
});
