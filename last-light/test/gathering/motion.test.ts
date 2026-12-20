// @vitest-environment node
import { expect, it } from "vitest";
import type { Entity, World } from "@spawnite/engine";
import {
    fellingLean,
    noteEarlyHit,
    noteFellingStrike,
    noteNodeHit,
    readLean,
    readNodeMotion,
    readTilt,
    takeEarlyHit,
    takeLanding,
} from "../../src/gathering/motion";
import { treeFallSeconds } from "../../src/gathering/kinds";

it("keeps what a page heard of a node's hits by its entity number, apart for each world", () => {
    //  Two worlds, as a scene replaced or a reconnect makes, each with an
    //  entity of the same number.
    const first = {} as World;
    const second = {} as World;
    const node = 41 as Entity;
    noteNodeHit(first, node, { health: 2, fallX: 1, fallZ: 0 }, 10);
    expect(readNodeMotion(first, node)).toEqual({
        hitAtSeconds: 10,
        felledAtSeconds: -1,
        heldAtSeconds: -1,
        leanFromX: 0,
        leanFromZ: 0,
        fallX: 1,
        fallZ: 0,
        isLanded: false,
    });
    //  A standing tree has no landing to play.
    expect(takeLanding(first, node)).toBe(false);
    noteNodeHit(first, node, { health: 0, fallX: 0, fallZ: -1 }, 11.4);
    expect(readNodeMotion(first, node)).toEqual({
        hitAtSeconds: 11.4,
        felledAtSeconds: 11.4,
        heldAtSeconds: -1,
        leanFromX: 0,
        leanFromZ: 0,
        fallX: 0,
        fallZ: -1,
        isLanded: false,
    });
    //  A felling lands once, however often its view mounts again.
    expect(takeLanding(first, node)).toBe(true);
    expect(takeLanding(first, node)).toBe(false);
    expect(readNodeMotion(second, node)).toBeUndefined();
    expect(readNodeMotion(first, 42 as Entity)).toBeUndefined();
});

it("answers the room's hit for the swing it answered early once, by the game seconds the swing started at", () => {
    const world = {} as World;
    const node = 7 as Entity;
    const other = 8 as Entity;
    //  The page answered its own swing at its drawn strike mark.
    noteEarlyHit(world, { node, swingStartAtSeconds: 116 / 30 });
    //  A hit on another tree, or for another swing at this node, is not it.
    expect(
        takeEarlyHit(world, { node: other, swingStartAtSeconds: 116 / 30 }),
    ).toBe(false);
    expect(takeEarlyHit(world, { node, swingStartAtSeconds: 115 / 30 })).toBe(
        false,
    );
    //  The room's hit for that swing takes it, once.
    expect(takeEarlyHit(world, { node, swingStartAtSeconds: 116 / 30 })).toBe(
        true,
    );
    expect(takeEarlyHit(world, { node, swingStartAtSeconds: 116 / 30 })).toBe(
        false,
    );
    //  Hits that reach the page late, after his next swing's answer, each
    //  find their own swing's answer.
    noteEarlyHit(world, { node, swingStartAtSeconds: 152 / 30 });
    noteEarlyHit(world, { node, swingStartAtSeconds: 188 / 30 });
    expect(takeEarlyHit(world, { node, swingStartAtSeconds: 152 / 30 })).toBe(
        true,
    );
    expect(takeEarlyHit(world, { node, swingStartAtSeconds: 188 / 30 })).toBe(
        true,
    );
    //  A swing refused at its strike is never confirmed, and lapses as a
    //  later hit of his arrives.
    noteEarlyHit(world, { node, swingStartAtSeconds: 224 / 30 });
    expect(takeEarlyHit(world, { node, swingStartAtSeconds: 260 / 30 })).toBe(
        false,
    );
    expect(takeEarlyHit(world, { node, swingStartAtSeconds: 224 / 30 })).toBe(
        false,
    );
    expect(
        takeEarlyHit({} as World, { node, swingStartAtSeconds: 224 / 30 }),
    ).toBe(false);
});

/** The tree's lean on each 60 fps frame from `from` to `to` seconds. */
function readLeans(
    world: World,
    node: Entity,
    from: number,
    to: number,
): number[] {
    const leans: number[] = [];
    for (let now = from; now <= to + 1e-9; now += 1 / 60)
        leans.push(readLean(readNodeMotion(world, node), now));
    return leans;
}

/** The most a frame's lean may move from the one before: over a blow's
 *  own first frame, 20 mrad as a struck trunk starts at its full speed,
 *  and well under the held lean's 40 on top of a shake, which a jump
 *  would show whole. */
const frameStepRadians = 0.025;

/** The largest change of lean between two frames in `leans`. */
function readLargestStep(leans: number[]) {
    let largest = 0;
    for (let i = 1; i < leans.length; i++)
        largest = Math.max(largest, Math.abs(leans[i] - leans[i - 1]));
    return largest;
}

it("leans a tree away from the player's own felling blow and holds it there until the room's felling comes", () => {
    const world = {} as World;
    const node = 3 as Entity;
    noteFellingStrike(world, node, { fallX: 1, fallZ: 0 }, 20);
    const held = readLeans(world, node, 20.3, 20.9);
    //  Leaned away past the shake's ring, and still, within the shake's
    //  last trace of it.
    for (const lean of held) expect(lean).toBeCloseTo(fellingLean.radians, 2);
    expect(readNodeMotion(world, node)?.felledAtSeconds).toBe(-1);
});

it("starts the room's felling from the lean the tree holds, with no jump between frames, and lands it flat", () => {
    const world = {} as World;
    const node = 4 as Entity;
    noteFellingStrike(world, node, { fallX: 1, fallZ: 0 }, 20);
    //  The room's felling arrives 0.25 s after the drawn blow.
    const before = readLean(readNodeMotion(world, node), 20.25);
    noteNodeHit(world, node, { health: 0, fallX: 1, fallZ: 0 }, 20.25);
    expect(readLean(readNodeMotion(world, node), 20.25)).toBeCloseTo(before, 6);
    const fall = readLeans(world, node, 20.25, 20.25 + treeFallSeconds);
    expect(readLargestStep(fall.slice(0, 6))).toBeLessThan(frameStepRadians);
    expect(fall.at(-1)).toBeCloseTo(Math.PI / 2 - 0.06, 3);
});

it("lets a held lean ring back to standing where no felling comes, with no jump between frames", () => {
    const world = {} as World;
    const node = 5 as Entity;
    noteFellingStrike(world, node, { fallX: 1, fallZ: 0 }, 20);
    const leans = readLeans(world, node, 20, 23);
    expect(readLargestStep(leans)).toBeLessThan(frameStepRadians);
    expect(Math.abs(leans.at(-1)!)).toBeLessThan(1e-3);
});

it("takes a standing hit over a held lean from where the tree stands, with no jump between frames", () => {
    const world = {} as World;
    const node = 6 as Entity;
    noteFellingStrike(world, node, { fallX: 1, fallZ: 0 }, 20);
    //  The room says the blow left it standing, as a tier the page misread.
    const leans = readLeans(world, node, 20, 20.4);
    noteNodeHit(world, node, { health: 2, fallX: 1, fallZ: 0 }, 20.4);
    leans.push(...readLeans(world, node, 20.4 + 1 / 60, 22));
    expect(readLargestStep(leans)).toBeLessThan(frameStepRadians);
    expect(Math.abs(leans.at(-1)!)).toBeLessThan(1e-3);
});

it("shakes a standing tree away from the blow at once, peaks within 60 ms near 30 mrad, and rings out by 0.45 s", () => {
    const world = {} as World;
    const node = 7 as Entity;
    noteNodeHit(world, node, { health: 2, fallX: 1, fallZ: 0 }, 20);
    const leans = readLeans(world, node, 20, 21);
    //  Already moving away on the frame after the blow.
    expect(leans[1]).toBeGreaterThan(0.01);
    const peak = Math.max(...leans);
    expect(leans.indexOf(peak)).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(0.026);
    expect(peak).toBeLessThan(0.034);
    for (const lean of leans.slice(Math.ceil(0.45 * 60)))
        expect(Math.abs(lean)).toBeLessThan(1e-3);
    expect(readLargestStep(leans)).toBeLessThan(frameStepRadians);
});

/** The tree's tilt on each 60 fps frame from `from` to `to` seconds, as
 *  the way its top leans times the radians. */
function readTilts(world: World, node: Entity, from: number, to: number) {
    const tilts: { x: number; z: number }[] = [];
    for (let now = from; now <= to + 1e-9; now += 1 / 60)
        tilts.push({ ...readTilt(readNodeMotion(world, node), now) });
    return tilts;
}

/** The largest move of the tilt between two frames in `tilts`. */
function readLargestTiltStep(tilts: { x: number; z: number }[]) {
    let largest = 0;
    for (let i = 1; i < tilts.length; i++)
        largest = Math.max(
            largest,
            Math.hypot(
                tilts[i].x - tilts[i - 1].x,
                tilts[i].z - tilts[i - 1].z,
            ),
        );
    return largest;
}

it("turns a held lean into another player's felling from the other side with no jump, and lands it flat that way", () => {
    const world = {} as World;
    const node = 8 as Entity;
    noteFellingStrike(world, node, { fallX: 1, fallZ: 0 }, 20);
    const tilts = readTilts(world, node, 20, 20.25);
    //  Another player's blow fells it 250 ms on, the other way.
    noteNodeHit(world, node, { health: 0, fallX: -1, fallZ: 0 }, 20.25);
    tilts.push(...readTilts(world, node, 20.25, 20.25 + treeFallSeconds));
    expect(readLargestTiltStep(tilts)).toBeLessThan(frameStepRadians);
    const lying = tilts.at(-1)!;
    expect(lying.x).toBeCloseTo(-(Math.PI / 2 - 0.06), 3);
    expect(lying.z).toBeCloseTo(0, 6);
});

it("takes standing hits that overlap from either side from where the tree stands, with no jump", () => {
    const world = {} as World;
    const node = 9 as Entity;
    noteNodeHit(world, node, { health: 6, fallX: 1, fallZ: 0 }, 20);
    const tilts = readTilts(world, node, 20, 20.05);
    noteNodeHit(world, node, { health: 4, fallX: 0, fallZ: -1 }, 20.05);
    tilts.push(...readTilts(world, node, 20.05, 20.1));
    noteNodeHit(world, node, { health: 2, fallX: -1, fallZ: 0 }, 20.1);
    tilts.push(...readTilts(world, node, 20.1, 21));
    expect(readLargestTiltStep(tilts)).toBeLessThan(frameStepRadians);
    const rest = tilts.at(-1)!;
    expect(Math.hypot(rest.x, rest.z)).toBeLessThan(1e-3);
});

it("starts the first hit on a tree the dawn renewed from upright, not from the fall it lay in", () => {
    const world = {} as World;
    const node = 10 as Entity;
    noteNodeHit(world, node, { health: 0, fallX: 1, fallZ: 0 }, 20);
    //  Lying flat by now, then the dawn makes it whole again, and a new chop
    //  shakes it from standing.
    noteNodeHit(world, node, { health: 6, fallX: 0, fallZ: 1 }, 400);
    const tilts = readTilts(world, node, 400, 401);
    expect(Math.hypot(tilts[0].x, tilts[0].z)).toBeLessThan(1e-6);
    expect(readLargestTiltStep(tilts)).toBeLessThan(frameStepRadians);
});
