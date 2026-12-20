// @vitest-environment node
import { Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";
import {
    createGroundSurface,
    mountHeadlessScene,
    readMap,
    loadMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import {
    castRay,
    createGameWorld,
    findPath,
    readTrait,
    GroundTrait,
    NavMeshTrait,
    readGameSeconds,
    readSecondsSince,
    readTickRate,
    requireAuthority,
    setTrait,
    stepWorld,
    TransformTrait,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { settleHeadlessScene } from "@spawnite/engine/testing";
import { boatRows, BoatState, BoatTrait, findBoat } from "../src/dock/boat";
import { findJuicery } from "../src/juice/stations";
import { JuiceryTrait } from "../src/juice/upgrades";
import { listBoardwalkLegs } from "../src/trail/boardwalk";
import {
    boardwalkHalfWidth,
    counterReach,
    counterPickSpot,
    counterSpot,
    deckhandSpot,
    dockFootSpot,
    gangplankDockSpot,
    holdSpot,
    customerPlaces,
    beachHutZone,
    fenceSpan,
    isInZone,
    listFenceCorners,
    listFenceWalls,
    listGateApproaches,
    listTreeSpots,
    pageSlotSpot,
    plateau,
    PlotCrop,
    plots,
    presses,
    readGateShares,
    readOpenSide,
    sandbar,
    spawn,
    type Spot,
    trailheadZone,
    counterStand,
} from "../src/land/layout";
import { IslandScene } from "../src/scenes/IslandScene";
import {
    CustomerTrait,
    findStand,
    RushTrait,
    walkInSeconds,
} from "../src/juice/stand";
import { listLandColliders } from "../src/scenes/LandBoulders";
import { readDressingPlants } from "../src/views/IslandDressing";
import "../src/models";
import { settleAtLevel, calmGame, holdActFlagOff, join } from "./island";
import { fullIslandLevel } from "../src/land/shores";
import { measureToSegment } from "./segments";
import { mountIslandGround } from "./views/ground";

//  The island's map loads when its Landscape mounts; these cases read it
//  without one.
await loadMap("island");

//  The fences are walls: a route from the spawn to a tree in each plot
//  crosses its fence only through the gate. The mangrove trail's rails
//  are walls too: a route out to the sandbar stays between them. The
//  expansion land's boulders are solid, and a customer still walks in
//  past them from the shore.

/** The height a character steps up onto, the engine's default
 *  controller's. */
const characterStep = 0.6;
/** Metres either side of a boulder that a route across it starts and
 *  ends. */
const crossing = 3.5;
/** The beach hut's wall and a customer's half width, inside its zone. */
const hutWall = 0.3;

/** Points every 0.1 m along a route's legs, x then z. */
function sampleRoute(corners: readonly Vector3[]) {
    const points: [x: number, z: number][] = [];
    for (let leg = 1; leg < corners.length; leg++) {
        const from = corners[leg - 1];
        const to = corners[leg];
        const steps = Math.max(1, Math.ceil(from.distanceTo(to) / 0.1));
        for (let step = 0; step <= steps; step++) {
            const share = step / steps;
            points.push([
                from.x + (to.x - from.x) * share,
                from.z + (to.z - from.z) * share,
            ]);
        }
    }
    return points;
}

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

type Point = [x: number, z: number];

interface CrossingOptions {
    /** The route's leg, from its start to its end. */
    leg: [start: Point, end: Point];
    /** The fence side, from its corner to the next. */
    side: [from: Point, to: Point];
}

/** Where a route's leg crosses a fence side, as a share of the side, or
 *  null where it does not. */
function findCrossingShare({ leg, side }: CrossingOptions) {
    const [[startX, startZ], [endX, endZ]] = leg;
    const [[fromX, fromZ], [toX, toZ]] = side;
    const [legDeltaX, legDeltaZ] = [endX - startX, endZ - startZ];
    const [sideDeltaX, sideDeltaZ] = [toX - fromX, toZ - fromZ];
    const denominator = legDeltaX * sideDeltaZ - legDeltaZ * sideDeltaX;
    if (Math.abs(denominator) < 1e-9) return null;
    const along =
        ((fromX - startX) * sideDeltaZ - (fromZ - startZ) * sideDeltaX) /
        denominator;
    const share =
        ((fromX - startX) * legDeltaZ - (fromZ - startZ) * legDeltaX) /
        denominator;
    return along >= 0 && along <= 1 && share >= 0 && share <= 1 ? share : null;
}

/** The island's scene with its navigation baked, colliders included,
 *  and with the east side's plots and the mango terrace bought after the
 *  bake when `eastBought`, so their fences' walls join a navmesh already
 *  baked. */
interface MountOptions {
    eastBought?: boolean;
    /** The second boat sailed, so the stand's cart and hut stand. */
    standOpen?: boolean;
    /** The boat lies at the dock, so its gangplank and deck are floors. */
    boatMoored?: boolean;
}

async function mountIsland({
    eastBought = false,
    standOpen = false,
    boatMoored = false,
}: MountOptions = {}) {
    const world = createGameWorld(calmGame);
    cleanups.push(() => world.destroy());
    const scene = await mountHeadlessScene(IslandScene, world);
    holdActFlagOff();
    cleanups.push(scene.unmount);
    //  On the full island, whose dock, presses, east side and trail these
    //  walks cross.
    settleAtLevel(world, fullIslandLevel);
    const ground = () => world.queryFirst(GroundTrait);
    await vi.waitFor(
        () => expect(ground()?.get(NavMeshTrait)?.handle).toBeTruthy(),
        { timeout: 60_000 },
    );
    if (eastBought) {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            orangeOrchard: true,
            northEastLimes: true,
            eastOranges: true,
            southEastPlot: true,
            mangoOrchard: true,
        });
        await settleHeadlessScene(scene, () => stepWorld(world));
    }
    if (standOpen) {
        setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
            sailed: 2,
            arrivesAtSeconds: 1e12,
        });
        await settleHeadlessScene(scene, () => stepWorld(world));
    }
    if (boatMoored) {
        setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
            state: BoatState.Moored,
            //  An order still to load, which keeps the boat moored.
            asks: boatRows.map(() => 12),
            loaded: boatRows.map(() => 0),
            waitLeftSeconds: 60000,
        });
        await settleHeadlessScene(scene, () => stepWorld(world));
    }
    //  Steps until the baked colliders' tiles are rebaked.
    for (let step = 0; step < readTickRate(world) * 3; step++) stepWorld(world);
    return { world, scene, handle: ground()!.get(NavMeshTrait)!.handle! };
}

/** The island's navigation, baked as `mountIsland` bakes it. */
async function bakeIsland(isEastBought = false) {
    return (await mountIsland({ eastBought: isEastBought })).handle;
}

it("routes into every walled plot through its gate, the east side's once bought", async () => {
    const handle = await bakeIsland(true);
    const from = new Vector3(spawn[0], plateau, spawn[1]);
    for (const plot of plots.filter(({ crop }) => crop !== PlotCrop.Bare)) {
        const corners = listFenceCorners(plot);
        const openSide = readOpenSide(plot);
        //  The tree farthest from the gate, so the straight line crosses
        //  the fence's far side.
        const [x, z] = listTreeSpots(plot).reduce((far, spot) =>
            Math.abs(spot[0]) > Math.abs(far[0]) ? spot : far,
        );
        const route = findPath(handle, {
            from,
            to: new Vector3(x, plateau, z),
        });
        expect(
            route.refusal,
            `plot at ${plot.centre.join(", ")}`,
        ).toBeUndefined();
        //  The bake's padding leaves the gate open.
        expect(route.partial, `plot at ${plot.centre.join(", ")}`).toBe(false);
        const points = route.corners!.map(({ x, z }): [number, number] => [
            x,
            z,
        ]);
        for (let leg = 1; leg < points.length; leg++)
            corners.forEach((corner, side) => {
                const next = corners[(side + 1) % corners.length];
                const share = findCrossingShare({
                    leg: [points[leg - 1], points[leg]],
                    side: [corner, next],
                });
                if (share === null) return;
                const spans = Math.round(
                    Math.hypot(next[0] - corner[0], next[1] - corner[1]) /
                        fenceSpan,
                );
                const [gateFrom, gateTo] = readGateShares(spans);
                expect(
                    side === openSide && share > gateFrom && share < gateTo,
                    `the route to ${[x, z].join(", ")} crosses side ${side} of the plot at ${plot.centre.join(", ")} at ${share.toFixed(2)}`,
                ).toBe(true);
            });
    }
});

it("walls each boulder on the expansion land", async () => {
    const handle = await bakeIsland();
    const ground = createGroundSurface(
        requireHeightfieldMap(readMap("island"), "island"),
    );
    for (const { x, z, radius, height } of listLandColliders(ground)) {
        //  A rock under a character's step is climbed, as a ledge is.
        if (height <= characterStep) continue;
        //  A route straight across the rock, inland to the shore side,
        //  goes round it.
        const route = findPath(handle, {
            from: new Vector3(x - Math.sign(x) * crossing, plateau, z),
            to: new Vector3(x + Math.sign(x) * crossing, plateau, z),
        });
        expect(route.refusal, `the boulder at ${x}, ${z}`).toBeUndefined();
        expect(route.partial, `the boulder at ${x}, ${z}`).toBe(false);
        const points = route.corners!.map(({ x, y, z }): Spot => [x, y, z]);
        expect(points.length).toBeGreaterThan(1);
        for (let leg = 1; leg < points.length; leg++)
            expect(
                measureToSegment({
                    point: [x, plateau, z],
                    from: points[leg - 1],
                    to: points[leg],
                }),
                `the route across the boulder at ${x}, ${z}`,
            ).toBeGreaterThan(radius * 0.8);
    }
});

it("routes each customer out of the beach hut's door to its place, and a walk past the hut round it", async () => {
    const { handle } = await mountIsland({
        eastBought: true,
        standOpen: true,
    });
    const [hutX, hutZ] = beachHutZone.centre;
    const door = hutZ + beachHutZone.size[1] / 2;
    for (const [x, z] of customerPlaces) {
        const route = findPath(handle, {
            from: new Vector3(hutX, plateau, hutZ),
            to: new Vector3(x, plateau, z),
        });
        expect(route.refusal, `the place at ${x}, ${z}`).toBeUndefined();
        expect(route.partial, `the place at ${x}, ${z}`).toBe(false);
        //  Out through the door in the south wall, never a side or back.
        const outside = sampleRoute(route.corners!).find(
            ([pointX, pointZ]) => !isInZone(beachHutZone, pointX, pointZ),
        )!;
        expect(outside[1], `the way out to ${x}, ${z}`).toBeGreaterThan(door);
    }
    //  A walk from west of the hut to east of it goes round its walls.
    const past = findPath(handle, {
        from: new Vector3(hutX - 2.5, plateau, hutZ),
        to: new Vector3(hutX + 2.5, plateau, hutZ),
    });
    expect(past.partial).toBe(false);
    for (const [x, z] of sampleRoute(past.corners!))
        expect(isInZone(beachHutZone, x, z), `${x}, ${z}`).toBe(false);
});

it("keeps a player's character out of the beach hut's door, and lets a customer through it", async () => {
    const { world } = await mountIsland({ standOpen: true });
    const [hutX, hutZ] = beachHutZone.centre;
    const door = hutZ + beachHutZone.size[1] / 2;
    //  North from a metre in front of the door, short of the back wall.
    const through = {
        from: { x: hutX, y: plateau + 1, z: door + 1 },
        direction: { x: 0, y: 0, z: -1 },
        maxDistance: 1.3,
    };
    expect(
        castRay(world, {
            ...through,
            collisionLayer: characters.collisionLayers.players,
        }),
    ).not.toBeNull();
    expect(
        castRay(world, {
            ...through,
            collisionLayer: characters.collisionLayers.npcs,
        }),
    ).toBeNull();
});

it("steps a player's character standing where the hut rises out in front of its door", async () => {
    const { world, scene } = await mountIsland();
    const [hutX, hutZ] = beachHutZone.centre;
    const { character } = join(world, { at: [hutX, plateau, hutZ] });
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
        arrivesAtSeconds: 1e12,
    });
    await settleHeadlessScene(scene, () => stepWorld(world));
    for (let step = 0; step < readTickRate(world); step++) stepWorld(world);
    const { position } = character.get(TransformTrait)!;
    expect(isInZone(beachHutZone, position.x, position.z)).toBe(false);
    expect(position.z).toBeGreaterThan(hutZ + beachHutZone.size[1] / 2);
});

it("walks each customer out of the beach hut to its place within the rush's walk-in time", async () => {
    const { world, scene } = await mountIsland({
        eastBought: true,
        standOpen: true,
    });
    //  A player on the island, so the rush runs on.
    join(world, { at: [spawn[0], plateau, spawn[1]] });
    //  Customers set off far in the future, so none tires of waiting.
    const never = 1e12;
    setTrait(requireAuthority(world), findStand(world)!, RushTrait, {
        rush: 1,
        setOff: customerPlaces.length,
        customers: customerPlaces.map((_, place) => ({
            id: place,
            place,
            ask: 0,
            setOffAtSeconds: never,
            leftAtSeconds: null,
            isServed: false,
            tip: 0,
        })),
        nextSetOffAtSeconds: never,
    });
    const tickRate = readTickRate(world);
    const setOffAtSeconds = new Map<number, number>();
    const arrivedSeconds = new Map<number, number>();
    const hasLeftHut = new Set<number>();
    for (
        let tick = 0;
        tick < tickRate * walkInSeconds * 2 &&
        arrivedSeconds.size < customerPlaces.length;
        tick++
    ) {
        await settleHeadlessScene(scene, () => stepWorld(world));
        for (const entity of world.query(CustomerTrait, TransformTrait)) {
            const { id } = entity.get(CustomerTrait)!;
            const { position } = entity.get(TransformTrait)!;
            if (!setOffAtSeconds.has(id)) {
                setOffAtSeconds.set(id, readGameSeconds(world));
                //  It first stands inside the hut's walls, which hide it
                //  from every camera until it steps out of the door.
                expect(
                    isInZone(beachHutZone, position.x, position.z, -hutWall),
                    `customer ${id} sets off inside the hut`,
                ).toBe(true);
            }
            const [placeX, placeZ] = customerPlaces[id];
            if (
                !hasLeftHut.has(id) &&
                !isInZone(beachHutZone, position.x, position.z)
            ) {
                hasLeftHut.add(id);
                expect(
                    position.z,
                    `customer ${id} leaves by the door`,
                ).toBeGreaterThan(
                    beachHutZone.centre[1] + beachHutZone.size[1] / 2,
                );
            }
            if (
                !arrivedSeconds.has(id) &&
                Math.hypot(position.x - placeX, position.z - placeZ) < 0.3
            )
                arrivedSeconds.set(
                    id,
                    readSecondsSince(world, setOffAtSeconds.get(id)!),
                );
        }
    }
    customerPlaces.forEach((_, place) =>
        expect(
            arrivedSeconds.get(place),
            `the customer for place ${place}`,
        ).toBeLessThanOrEqual(walkInSeconds),
    );
});

it("walks the deckhand from the moored boat's deck to the counter's pile and back to the hatch", async () => {
    const { world, handle } = await mountIsland({ boatMoored: true });
    expect(readTrait(findBoat(world)!, BoatTrait)?.state).toBe(
        BoatState.Moored,
    );
    const legs = [
        { name: "off the deck", from: deckhandSpot, to: gangplankDockSpot },
        { name: "down the dock", from: gangplankDockSpot, to: dockFootSpot },
        { name: "to the pile", from: dockFootSpot, to: counterPickSpot },
        { name: "from the pile", from: counterPickSpot, to: dockFootSpot },
        { name: "up the dock", from: dockFootSpot, to: gangplankDockSpot },
        { name: "to the hatch", from: gangplankDockSpot, to: holdSpot },
    ];
    for (const { name, from, to } of legs) {
        const route = findPath(handle, {
            from: new Vector3(...from),
            to: new Vector3(...to),
        });
        expect(route.refusal, name).toBeUndefined();
        expect(route.partial, name).toBe(false);
        const { x, z } = route.corners!.at(-1)!;
        expect(Math.hypot(x - to[0], z - to[2]), name).toBeLessThan(0.5);
    }
});

it("walks a bottler from the front of each press to the counter at the main path's foot", async () => {
    const handle = await bakeIsland(true);
    const [standX, , standZ] = counterStand;
    for (const [press] of presses.entries()) {
        const [x, , z] = pageSlotSpot(press);
        const route = findPath(handle, {
            from: new Vector3(x, plateau, z),
            to: new Vector3(standX, counterSpot[1], standZ),
        });
        expect(route.refusal, `press ${press}`).toBeUndefined();
        expect(route.partial, `press ${press}`).toBe(false);
        const { x: endX, z: endZ } = route.corners!.at(-1)!;
        expect(
            Math.hypot(endX - counterSpot[0], endZ - counterSpot[2]),
            `press ${press}`,
        ).toBeLessThan(counterReach);
    }
});

it("routes from the trailhead out to the sandbar between the boardwalk's rails", async () => {
    const handle = await bakeIsland();
    const ground = createGroundSurface(
        requireHeightfieldMap(readMap("island"), "island"),
    );
    const heightAt = (x: number, z: number) => ground.readHeightAt({ x, z });
    const [fromX, fromZ] = trailheadZone.centre;
    const [toX, toZ] = sandbar.centre;
    const route = findPath(handle, {
        from: new Vector3(fromX, heightAt(fromX, fromZ), fromZ),
        to: new Vector3(toX, heightAt(toX, toZ), toZ),
    });
    expect(route.refusal).toBeUndefined();
    expect(route.partial).toBe(false);
    //  Each stretch's two rails, its edges a half width either side.
    const rails = listBoardwalkLegs(heightAt).flatMap((leg) =>
        leg.slice(1).flatMap(([toEndX, , toEndZ], index) => {
            const [fromEndX, , fromEndZ] = leg[index];
            const length = Math.hypot(toEndX - fromEndX, toEndZ - fromEndZ);
            const acrossX = ((toEndZ - fromEndZ) / length) * boardwalkHalfWidth;
            const acrossZ =
                (-(toEndX - fromEndX) / length) * boardwalkHalfWidth;
            return [-1, 1].map((side): [Point, Point] => [
                [fromEndX + acrossX * side, fromEndZ + acrossZ * side],
                [toEndX + acrossX * side, toEndZ + acrossZ * side],
            ]);
        }),
    );
    const points = route.corners!.map(({ x, z }): Point => [x, z]);
    for (let leg = 1; leg < points.length; leg++)
        for (const side of rails)
            expect(
                findCrossingShare({
                    leg: [points[leg - 1], points[leg]],
                    side,
                }),
                `the route's leg to ${points[leg].join(", ")} crosses the rail from ${side[0].join(", ")}`,
            ).toBeNull();
});

it("keeps every plant a walker's width off each gate's approach", async () => {
    const ground = await mountIslandGround();
    cleanups.push(ground.remove);
    const approaches = listGateApproaches();
    for (const [model, placements] of readDressingPlants(ground.world))
        for (const {
            position: [x, , z],
        } of placements)
            expect(
                approaches.some((zone) => isInZone(zone, x, z, 1)),
                `the ${model} at ${[x, z].join(", ")}`,
            ).toBe(false);
});

it("walls a bare plot at its posts alone, so a body walks between them", () => {
    const walls = plots.flatMap(listFenceWalls);
    for (const plot of plots.filter(({ crop }) => crop === PlotCrop.Bare)) {
        const corners = listFenceCorners(plot);
        corners.forEach(([fromX, fromZ], side) => {
            const [toX, toZ] = corners[(side + 1) % corners.length];
            const spans = Math.round(
                Math.hypot(toX - fromX, toZ - fromZ) / fenceSpan,
            );
            for (let span = 0; span < spans; span++) {
                const at = (share: number): Point => [
                    fromX + (toX - fromX) * share,
                    fromZ + (toZ - fromZ) * share,
                ];
                const [postX, postZ] = at(span / spans);
                const [gapX, gapZ] = at((span + 0.5) / spans);
                expect(walls.some((zone) => isInZone(zone, postX, postZ))).toBe(
                    true,
                );
                expect(
                    walls.some((zone) => isInZone(zone, gapX, gapZ)),
                    `the gap at ${gapX}, ${gapZ}`,
                ).toBe(false);
            }
        });
    }
});
