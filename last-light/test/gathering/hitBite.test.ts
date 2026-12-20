// @vitest-environment node
import { Vector3 } from "three";
import { expect, it } from "vitest";
import { pickBite } from "../../src/gathering/bite";
import { placeHitBite } from "../../src/gathering/NodeResponses";
import {
    placeSite,
    readStoneFaceRadius,
    readStoneSite,
} from "../../src/gathering/forestSites";
import { NodeKind, nodeHealth } from "../../src/gathering/resources";
import { readStoneContact } from "../../src/gathering/stoneFace";

//  Where a hit's chips leave: a stone's from the point the striker's body
//  drew, else from its contact toward his feet, the one the room's reach
//  and the warp read, so a camera turned before the strike moves nothing.

/** A whole ore rock at the origin on flat ground. */
const site = placeSite(
    { id: "hit-bite-rock", kind: NodeKind.OreOutcrop, x: 0, z: 0 },
    () => 0,
);
const feet = { x: -1.6, y: 0, z: 0.4 };
/** The way toward the camera, which the stroke's bearing never reads. */
const toward = { x: 0, z: 1 };

it("throws a stone's chips from the point its striker's body drew", () => {
    const drawn = { x: -0.7, y: 0.31, z: 0.2 };
    const bite = placeHitBite(new Vector3(), {
        kind: NodeKind.OreOutcrop,
        reach: site.reach,
        at: site,
        toward,
        drawn,
        feet,
        site,
        health: nodeHealth,
    });
    expect(bite.toArray()).toEqual([drawn.x, drawn.y, drawn.z]);
});

it("throws them from the stone's contact where the drawn point stands off its face, as a stroke on his upper body alone can draw it", () => {
    const contact = readStoneContact(readStoneSite(site, nodeHealth), feet)!;
    const drawn = { x: contact.x - 0.5, y: contact.y + 0.2, z: contact.z };
    const bite = placeHitBite(new Vector3(), {
        kind: NodeKind.OreOutcrop,
        reach: site.reach,
        at: site,
        toward,
        drawn,
        feet,
        site,
        health: nodeHealth,
    });
    expect(bite.toArray()).toEqual([contact.x, contact.y, contact.z]);
});

it("throws them from the stone's contact toward the striker's feet where no drawn point is fresh, whatever way the camera faces", () => {
    const bite = placeHitBite(new Vector3(), {
        kind: NodeKind.OreOutcrop,
        reach: site.reach,
        at: site,
        toward,
        drawn: undefined,
        feet,
        site,
        health: nodeHealth,
    });
    const contact = readStoneContact(readStoneSite(site, nodeHealth), feet)!;
    expect(bite.toArray()).toEqual([contact.x, contact.y, contact.z]);
    expect(bite.y).toBeCloseTo(pickBite.up, 6);
    //  On the striker's side of the stone, not the camera's.
    expect(bite.x).toBeLessThan(0);
});

it("keeps the stroke's height over the feet at its face from its reach where no site holds the stone", () => {
    const bite = placeHitBite(new Vector3(), {
        kind: NodeKind.OreOutcrop,
        reach: site.reach,
        at: site,
        toward,
        drawn: undefined,
        feet,
        site: undefined,
        health: nodeHealth,
    });
    expect(bite.toArray().map((value) => Number(value.toFixed(6)))).toEqual([
        0,
        pickBite.up,
        Number(readStoneFaceRadius(site).toFixed(6)),
    ]);
});
