import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { Object3D, PerspectiveCamera } from "three";
import { expect, it } from "vitest";
import { BoatTrait, findBoat } from "../../src/dock/boat";
import {
    DockBoardTrait,
    dockTasks,
    findDockBoard,
} from "../../src/dock/dockBoard";
import {
    findArrivalMarkers,
    holdOnScreen,
} from "../../src/hud/ArrivalPointers";
import {
    boatLoadSpot,
    counterSpot,
    eastHopperSpot,
    westHopperSpot,
} from "../../src/land/layout";
import { openIsland, step, type World } from "../island";

//  Where a visitor's marker stands on the screen: over its place, held
//  inside the edge while the place is off to a side or behind the camera.

const size = { width: 800, height: 600, top: 0, left: 0 };

/** A camera at the origin looking north, down -z. */
function makeCamera() {
    const camera = new PerspectiveCamera(60, size.width / size.height);
    camera.updateMatrixWorld();
    return camera;
}

function placeAt(x: number, y: number, z: number) {
    const marker = new Object3D();
    marker.position.set(x, y, z);
    marker.updateMatrixWorld();
    return marker;
}

it("stands over a place in view", () => {
    const [x, y] = holdOnScreen(placeAt(0, 0, -10), makeCamera(), size);

    expect(x).toBeCloseTo(400);
    expect(y).toBeCloseTo(300);
});

it("holds a place off to the right at the right edge", () => {
    const [x] = holdOnScreen(placeAt(100, 0, -10), makeCamera(), size);

    expect(x).toBe(size.width - 56);
});

it("points the way to a place behind the camera, on its own side", () => {
    const camera = makeCamera();

    const right = holdOnScreen(placeAt(3, 0, 10), camera, size);
    const left = holdOnScreen(placeAt(-3, 0, 10), camera, size);
    const behind = holdOnScreen(placeAt(0, 0, 10), camera, size);

    expect(right[0]).toBeGreaterThan(size.width / 2);
    expect(left[0]).toBeLessThan(size.width / 2);
    expect([right[1], left[1], behind[1]]).toEqual([544, 544, 544]);
    expect(behind[0]).toBeCloseTo(400);
});

//  Which places a visitor is shown: the dock's chosen task's station once
//  the board opens, and before it the nearest ripe tree and the boat.

const start = 1_000_000;
const from = { x: 0, z: 0 };

/** The island with the board's one place holding `id`, chosen. */
async function openWithTask(id: string | null) {
    const { world } = await openIsland(null, start);
    const writer = requireAuthority(world);
    if (id !== null)
        setTrait(writer, findBoat(world)!, BoatTrait, {
            sailed: 2,
            arrivesAtSeconds: start * 2,
        });
    step(world);
    if (id === null) return world;
    const row = dockTasks.find((each) => each.id === id)!;
    setTrait(writer, findDockBoard(world)!, DockBoardTrait, {
        places: [{ task: id, target: row.target, count: 0, draw: 0 }],
        chosen: 0,
    });
    return world;
}

const labelsOf = (world: World) =>
    findArrivalMarkers(world, from).map((marker) => marker.label);

it("shows the nearest ripe tree and the boat before the board opens", async () => {
    const world = await openWithTask(null);

    expect(labelsOf(world)).toEqual(["Pick", "Load"]);
});

it("shows only the chosen task's station: the nearest hopper, the counter or the boat", async () => {
    const press = await openWithTask("fill-hoppers");
    const sell = await openWithTask("sell-bottles");
    const load = await openWithTask("load-boats");

    expect(
        findArrivalMarkers(press, from).map((marker) => marker.spot),
    ).toEqual([eastHopperSpot(0)]);
    expect(findArrivalMarkers(sell, from).map((marker) => marker.spot)).toEqual(
        [counterSpot],
    );
    expect(findArrivalMarkers(load, from).map((marker) => marker.spot)).toEqual(
        [boatLoadSpot],
    );
});

it("shows a ripe tree of the fruit a Pick task counts", async () => {
    const world = await openWithTask("pick-oranges");

    expect(
        findArrivalMarkers(world, from).map((marker) => marker.picture),
    ).toEqual(["orange-tree"]);
});

it("never points a Press task at the third press's site before it is bought", async () => {
    const world = await openWithTask("fill-hoppers");

    expect(
        findArrivalMarkers(world, { x: 4, z: 19 }).map((marker) => marker.spot),
    ).toEqual([westHopperSpot(1)]);
});
