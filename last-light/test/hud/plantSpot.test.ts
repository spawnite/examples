// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    box,
    definePrefab,
    destroy,
    requireAuthority,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import {
    it as worldIt,
    spawnBareCharacter,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { choosePlantSpot, readPlantSpot } from "../../src/hud/plantSpot";
import {
    arrivalKeepOut,
    findGroundRefusal,
    pinePosition,
    plantReach,
} from "../../src/lantern/claims";
import { readGameValley } from "../../src/lantern/valley";
import type { MapPoint } from "../../src/map/mapMarks";

//  The planting step's spot: the nearest open ground, held while it stays
//  open and no much nearer one comes up.

/** Ground open past `x` metres east of the middle. */
const isOpenPast = (x: number) => (point: MapPoint) => point.x >= x;
const middle = { x: 0, z: 0 };

describe("the planting step's spot", () => {
    it("is the nearest open ground to the player", () => {
        const spot = choosePlantSpot({
            from: middle,
            held: null,
            isOpen: isOpenPast(30),
        });
        if (!spot) throw new Error("No spot was chosen.");
        expect(spot.x).toBeGreaterThanOrEqual(30);
        expect(Math.hypot(spot.x, spot.z)).toBeLessThan(36);
    });

    it("holds its spot as the player walks, and lets go where it closes", () => {
        const held = { x: 32, z: 0 };
        const isOpen = vi.fn(isOpenPast(30));
        expect(choosePlantSpot({ from: { x: 5, z: 3 }, held, isOpen })).toBe(
            held,
        );
        //  The feet and the held ground alone are read while it is near.
        expect(isOpen).toHaveBeenCalledTimes(2);
        const moved = choosePlantSpot({
            from: { x: 5, z: 3 },
            held,
            isOpen: isOpenPast(40),
        });
        expect(moved?.x).toBeGreaterThanOrEqual(40);
    });

    it("chooses again once the player walked to open ground far from it", () => {
        const held = { x: 32, z: 0 };
        const spot = choosePlantSpot({
            from: { x: 120, z: 0 },
            held,
            isOpen: isOpenPast(30),
        });
        expect(spot).toEqual({ x: 120, z: 0 });
    });

    it("lets go of a spot past its search, and looks no further than it", () => {
        const held = { x: 350, z: 0 };
        expect(
            choosePlantSpot({
                from: middle,
                held,
                isOpen: isOpenPast(250),
            }),
        ).toBeNull();
    });

    it("is none while the ground within the plant reach is unread, and the ground at the feet once it is read", () => {
        //  A page before its ground's body is built: every point within
        //  the reach unread, every point past it open, as the search
        //  reads ground it cannot reach yet.
        const isOpen = (point: MapPoint) =>
            Math.hypot(point.x, point.z) <= plantReach ? undefined : true;
        const unreadReach = plantReach;
        expect(
            choosePlantSpot({ from: middle, held: null, isOpen, unreadReach }),
        ).toBe(null);
        expect(
            choosePlantSpot({
                from: middle,
                held: { x: 16, z: 0 },
                isOpen,
                unreadReach,
            }),
        ).toBe(null);
        //  The feet read and closed, the ground 8 m out unread: a spot
        //  held past it is let go of too.
        const isPartlyRead = (point: MapPoint) => {
            const metres = Math.hypot(point.x, point.z);
            return metres < 1 ? false : metres <= plantReach ? undefined : true;
        };
        expect(
            choosePlantSpot({
                from: middle,
                held: { x: 16, z: 0 },
                isOpen: isPartlyRead,
                unreadReach,
            }),
        ).toBe(null);
        expect(
            choosePlantSpot({
                from: middle,
                held: null,
                isOpen: isPartlyRead,
                unreadReach,
            }),
        ).toBe(null);
        expect(
            choosePlantSpot({ from: middle, held: null, isOpen: () => true }),
        ).toEqual(middle);
    });

    it("is none where no ground near is open", () => {
        expect(
            choosePlantSpot({ from: middle, held: null, isOpen: () => false }),
        ).toBeNull();
    });
});

//  Past the search, the mark points at the nearest of the valley's free
//  surveyed spots, so a player in a nearly full valley is never left with
//  no mark while free ground stands somewhere.
describe("the planting step's spot past its search", () => {
    /** Every point at least `metres` from the middle open, and the spot
     *  at `closed` not. */
    const isOpenFrom =
        (metres: number, closed?: MapPoint) => (point: MapPoint) =>
            Math.hypot(point.x, point.z) >= metres &&
            (closed === undefined ||
                point.x !== closed.x ||
                point.z !== closed.z);
    it.each([
        {
            label: "an open spot within the search wins over a far free one",
            held: null,
            isOpen: isOpenFrom(30),
            far: [{ x: 210, z: 0 }],
            isNear: true,
        },
        {
            label: "past the search, the nearest free surveyed spot",
            held: null,
            isOpen: isOpenFrom(250),
            far: [
                { x: 400, z: 0 },
                { x: 0, z: -300 },
                { x: 260, z: 0 },
            ],
            spot: { x: 260, z: 0 },
        },
        {
            label: "a free spot the plant rules close is passed over",
            held: null,
            isOpen: isOpenFrom(250, { x: 260, z: 0 }),
            far: [
                { x: 260, z: 0 },
                { x: 0, z: -300 },
            ],
            spot: { x: 0, z: -300 },
        },
        {
            label: "a held far spot is kept while none is much nearer",
            held: { x: 400, z: 0 },
            isOpen: isOpenFrom(250),
            far: [
                { x: 380, z: 0 },
                { x: 400, z: 0 },
            ],
            spot: { x: 400, z: 0 },
        },
        {
            label: "a held far spot gives way to a much nearer free one",
            held: { x: 400, z: 0 },
            isOpen: isOpenFrom(250),
            far: [
                { x: 260, z: 0 },
                { x: 400, z: 0 },
            ],
            spot: { x: 260, z: 0 },
        },
        {
            label: "a held far spot that is no longer free is let go",
            held: { x: 400, z: 0 },
            isOpen: isOpenFrom(250),
            far: [{ x: 450, z: 0 }],
            spot: { x: 450, z: 0 },
        },
        {
            label: "a held near spot is kept as before",
            held: { x: 32, z: 0 },
            isOpen: isOpenFrom(30),
            far: [{ x: 210, z: 0 }],
            spot: { x: 32, z: 0 },
        },
        {
            label: "none where the valley has no free spot",
            held: null,
            isOpen: isOpenFrom(250),
            far: [],
            spot: null,
        },
        {
            label: "none where every free spot is closed to the player",
            held: null,
            isOpen: isOpenFrom(250, { x: 260, z: 0 }),
            far: [{ x: 260, z: 0 }],
            spot: null,
        },
    ])("$label", ({ held, isOpen, far, spot, isNear }) => {
        const chosen = choosePlantSpot({
            from: middle,
            held,
            isOpen,
            readFarSpots: () => far,
        });
        if (isNear) {
            expect(chosen && Math.hypot(chosen.x, chosen.z)).toBeLessThan(36);
            return;
        }
        expect(chosen).toEqual(spot);
    });

    it("reads the far spots only where the search finds none", () => {
        const readFarSpots = vi.fn(() => [{ x: 260, z: 0 }]);
        choosePlantSpot({
            from: middle,
            held: null,
            isOpen: isOpenFrom(30),
            readFarSpots,
        });
        //  A held far spot gives way to much nearer open ground before
        //  the survey is read.
        const spot = choosePlantSpot({
            from: middle,
            held: { x: 260, z: 0 },
            isOpen: isOpenFrom(30),
            readFarSpots,
        });
        expect(spot && Math.hypot(spot.x, spot.z)).toBeLessThan(36);
        expect(readFarSpots).not.toHaveBeenCalled();
    });

    it("reads each point and the free spots once where a held far spot is taken", () => {
        const seen = new Set<string>();
        let again = 0;
        //  The feet are read by the unread check and the search alike.
        const isOpen = (point: MapPoint) => {
            const key = `${point.x},${point.z}`;
            if (seen.has(key) && (point.x !== 0 || point.z !== 0)) again++;
            seen.add(key);
            return Math.hypot(point.x, point.z) >= 250;
        };
        const readFarSpots = vi.fn(() => [{ x: 300, z: 0 }]);
        expect(
            choosePlantSpot({
                from: middle,
                held: { x: 260, z: 0 },
                isOpen,
                readFarSpots,
            }),
        ).toEqual({ x: 300, z: 0 });
        expect(again).toBe(0);
        expect(readFarSpots).toHaveBeenCalledTimes(1);
    });
});

const floor = definePrefab("plantSpotTestFloor", {
    collider: { shape: box({ size: [400, 1, 400] }) },
});
/** Ground 40 m wide, laid against a square map's edge, so it stops there. */
const edgeFloor = definePrefab("plantSpotTestEdgeFloor", {
    collider: { shape: box({ size: [40, 1, 400] }) },
});
const slab = definePrefab("plantSpotTestSlab", {
    collider: { shape: box({ size: [30, 1, 30] }) },
});

/** Ground a home may stand on, by the valley's own rule. */
function findOpenGround(): MapPoint {
    for (let turn = 0; turn < Math.PI * 2; turn += 0.01) {
        const point = {
            x: pinePosition.x + 200 * Math.cos(turn),
            z: pinePosition.z + 200 * Math.sin(turn),
        };
        if (findGroundRefusal(point.x, point.z) === null) return point;
    }
    throw new Error("No open ground.");
}

/** Where a prefab is laid under the player, and its turn. */
interface LayOptions {
    y: number;
    turn?: number;
    x?: number;
}

/** A player on open ground of a bare world, or at `on`, and the spot
 *  read there. */
function stand(
    { world, step }: CreateTestWorldResult,
    on: MapPoint = findOpenGround(),
) {
    const at = { ...on, y: 0 };
    const character = spawnBareCharacter(world, {
        position: at,
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const authority = requireAuthority(world);
    return {
        at,
        lay: (prefab: typeof slab, { y, turn = 0, x = at.x }: LayOptions) => {
            const laid = spawn(authority, prefab, {
                position: [x, y, at.z],
                rotation: [0, 0, turn],
            });
            step();
            return laid;
        },
        clear: (laid: Entity) => {
            destroy(authority, laid);
            step();
        },
        read: (held: MapPoint | null = null) =>
            readPlantSpot(world, "ada", at, held, character),
        metres: (spot: MapPoint | null) =>
            spot ? Math.hypot(spot.x - at.x, spot.z - at.z) : null,
    };
}

describe("the planting step's spot on a page", () => {
    worldIt(
        "is off the sloping side of a boulder and off a ledge past reach, and the ground again once each is gone",
        ({ createTestWorld }) => {
            const scene = stand(createTestWorld({ plugins: game.plugins }));
            const { at } = scene;
            scene.lay(floor, { y: -0.5 });
            expect(scene.read()).toEqual({ x: at.x, z: at.z });
            const boulder = scene.lay(slab, { y: 2, turn: Math.PI / 4 });
            const spot = scene.read();
            //  The first ring, where the slab runs under the floor.
            expect(scene.metres(spot)).toBeCloseTo(8);
            //  A held spot on the slope is let go of.
            expect(scene.read({ x: at.x, z: at.z })).toEqual(spot);
            scene.clear(boulder);
            const ledge = scene.lay(slab, { y: 14 });
            expect(scene.metres(scene.read())).toBeGreaterThan(8);
            scene.clear(ledge);
            expect(scene.read()).toEqual({ x: at.x, z: at.z });
        },
    );

    worldIt(
        "is none where no ground within the plant tool's reach is read yet, and at the feet once it is",
        ({ createTestWorld }) => {
            const scene = stand(createTestWorld({ plugins: game.plugins }));
            expect(scene.read()).toBe(null);
            //  Not even a spot held from before.
            expect(scene.read({ x: scene.at.x + 16, z: scene.at.z })).toBe(
                null,
            );
            scene.lay(floor, { y: -0.5 });
            expect(scene.read()).toEqual({ x: scene.at.x, z: scene.at.z });
        },
    );

    worldIt(
        "marks ground beside a square map's edge, held or fresh, though the samples past the edge never meet a surface",
        ({ createTestWorld }) => {
            const { valley } = readGameValley();
            expect(valley.radius).toBeUndefined();
            //  5 m in from the edge, on a floor that ends at it.
            const scene = stand(createTestWorld({ plugins: game.plugins }), {
                x: valley.halfSize - 5,
                z: valley.pine.z,
            });
            scene.lay(edgeFloor, { y: -0.5, x: valley.halfSize - 20 });
            const spot = scene.read();
            expect(spot).not.toBe(null);
            expect(scene.read(spot)).toEqual(spot);
        },
    );

    worldIt(
        "is none at the spawn before its ground is read, though the keep-out refuses all of it, and past the keep-out once it is",
        ({ createTestWorld }) => {
            const scene = stand(
                createTestWorld({ plugins: game.plugins }),
                readGameValley().valley.spawn,
            );
            expect(scene.read()).toBe(null);
            expect(scene.read({ x: scene.at.x + 16, z: scene.at.z })).toBe(
                null,
            );
            scene.lay(floor, { y: -0.5 });
            expect(scene.metres(scene.read())).toBeGreaterThanOrEqual(
                arrivalKeepOut,
            );
        },
    );
});
