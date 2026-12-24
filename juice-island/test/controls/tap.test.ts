// @vitest-environment node
import { expect, it } from "vitest";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { topLevel } from "../../src/land/levels";
import { PerspectiveCamera, Ray, Vector3 } from "three";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { isSocketOpen } from "../../src/juice/chain";
import {
    findIslandCrate,
    IslandCrateTrait,
    findJuicery,
    findSocket,
    readJuicery,
    SocketTrait,
} from "../../src/juice/stations";
import { IslandUpgrade } from "../../src/juice/recipes";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { calculateGrowthSeconds } from "../../src/weather/weather";
import { saleSites } from "../../src/land/forSale";
import { findTrailIndex } from "../../src/workers/trailStops";
import {
    boatLoadSpot,
    calculateDockPoint,
    counterLampFoot,
    crateSpot,
    fruitStandSpot,
    plateau,
    sockets,
} from "../../src/land/layout";
import {
    findGroundTarget,
    findTapOrder,
    findTapTarget,
    listHiddenSockets,
    readTapSpot,
    socketRingLift,
    socketRingRadius,
    socketRingWidth,
    TapKind,
} from "../../src/controls/tap";
import { OrderKind } from "../../src/workers/helpers";
import { WildTree } from "../../src/trail/trail";
import { aimIslandLens, readLevelCamera } from "../../src/views/IslandCamera";
import { cupolas, hutRidge, readHutCentre } from "../../src/views/pressHut";
import { openBareIsland, openBareIslandAt } from "../island";

//  What a tap selects, from its ray: a tree by its crown though the ray
//  meets the ground a row behind, and the nearest of the trail's close
//  places.

/** The core frame's eye, which the island's camera opens on. */
const eye = new Vector3(1, 51, 68);

/** The ray from the core frame's eye through `point`. */
function rayThrough(point: Vector3) {
    return new Ray(eye.clone(), point.clone().sub(eye).normalize());
}

it("takes taps on the moored boat's bow and sail as well as the dock", async () => {
    const { world } = await openBareIslandAt(3);
    const boat = findBoat(world)!;
    const writer = requireAuthority(world);
    setTrait(writer, boat, BoatTrait, { state: BoatState.Moored });
    const bow = calculateDockPoint({ along: 18, across: 4.4, height: 0.55 });
    const sail = calculateDockPoint({ along: 14, across: 4.4, height: 6 });
    for (const spot of [boatLoadSpot, bow, sail]) {
        expect(findTapTarget(world, rayThrough(new Vector3(...spot)))).toEqual({
            kind: TapKind.Boat,
            index: 0,
        });
    }
    setTrait(writer, boat, BoatTrait, { state: BoatState.Away });
    expect(findTapTarget(world, rayThrough(new Vector3(...bow)))).toBeNull();
});

it("offers recovery only for the count a page receives from the room", async () => {
    const { world } = await openBareIsland();
    const ray = new Ray(
        new Vector3(...crateSpot).setY(50),
        new Vector3(0, -1, 0),
    );
    const target = { kind: TapKind.Crate, index: 0 };
    expect(findTapTarget(world, ray)).toBeNull();
    expect(findTapOrder(world, target)).toBeNull();
    const crate = findIslandCrate(world)!;
    setTrait(requireAuthority(world), crate, IslandCrateTrait, { count: 2 });
    expect(findTapTarget(world, ray)).toEqual(target);
    expect(findTapOrder(world, target)).toEqual({
        kind: OrderKind.Crate,
        index: 0,
    });
    setTrait(requireAuthority(world), crate, IslandCrateTrait, { count: 0 });
    expect(findTapTarget(world, ray)).toBeNull();
});

it("leaves a tap at the base of the lamp to the ground", async () => {
    const { world } = await openBareIsland();
    const [x, z] = counterLampFoot;
    expect(findGroundTarget(world, { x, z })).toBeNull();
});

it("takes a tap on the stand roof above the recovery crate", async () => {
    const { world } = await openBareIsland();
    const [x, y, z] = fruitStandSpot;
    const roof = rayThrough(new Vector3(x, y + 2.2, z - 0.45));
    expect(findTapTarget(world, roof)).toEqual({
        kind: TapKind.FruitStand,
        index: 0,
    });
});

it("takes a planted tree tapped on its crown, not the socket a row behind where the ray meets the ground", async () => {
    const { world } = await openBareIsland();
    const south = sockets.findIndex(({ spot: [x, z] }) => x === -10 && z === 2);
    const north = sockets.findIndex(
        ({ spot: [x, z] }) => x === -10 && z === -2,
    );
    for (const socket of [south, north])
        setTrait(
            requireAuthority(world),
            findSocket(world, socket)!,
            SocketTrait,
            {
                planted: true,
            },
        );

    const crown = rayThrough(new Vector3(-10, plateau + 3, 2));

    expect(findTapTarget(world, crown)).toEqual({
        kind: TapKind.Socket,
        index: south,
    });
});

it("takes an empty socket tapped on its ring beside the crown of a grown tree in front of it, from a phone's opening view", async () => {
    //  The west lime plot at level 1, its front row grown and its back
    //  row empty, from the view a phone held upright opens on.
    const { world } = await openBareIslandAt(1);
    const front = sockets.findIndex(({ spot: [x, z] }) => x === -18 && z === 2);
    const behind = sockets.findIndex(
        ({ spot: [x, z] }) => x === -18 && z === -2,
    );
    setTrait(requireAuthority(world), findSocket(world, front)!, SocketTrait, {
        planted: true,
        grown: 1,
    });
    const aspect = 390 / 844;
    const lens = new PerspectiveCamera();
    aimIslandLens(lens, { start: readLevelCamera(1, aspect).start, aspect });
    const tapAt = (point: Vector3, isRingShown = true) =>
        findTapTarget(
            world,
            new Ray(
                lens.position.clone(),
                point.clone().sub(lens.position).normalize(),
            ),
            { isRingShown },
        );
    //  The ring's east edge, which the crown in front leaves in view.
    const ring = new Vector3(-18 + socketRingRadius, plateau, -2);

    expect(tapAt(ring)).toEqual({ kind: TapKind.Socket, index: behind });
    //  A visitor the treasury does not serve sees no ring, so the tree
    //  keeps the tap.
    expect(tapAt(ring, false)).toEqual({ kind: TapKind.Socket, index: front });
    //  The crown itself still takes its tree.
    expect(tapAt(new Vector3(-18, plateau + 2.7, 2))).toEqual({
        kind: TapKind.Socket,
        index: front,
    });
});

it("takes an empty socket tapped on the outer edge of its raised ring, past the tree in front, from a desktop's opening view", async () => {
    const { world } = await openBareIslandAt(1);
    const front = sockets.findIndex(({ spot: [x, z] }) => x === -22 && z === 2);
    const behind = sockets.findIndex(
        ({ spot: [x, z] }) => x === -22 && z === -2,
    );
    setTrait(requireAuthority(world), findSocket(world, front)!, SocketTrait, {
        planted: true,
        grown: 1,
    });
    const aspect = 16 / 9;
    const lens = new PerspectiveCamera();
    aimIslandLens(lens, { start: readLevelCamera(1, aspect).start, aspect });
    //  On the drawn ring, over the ground, where the ray meets the ground
    //  past the ring's reach.
    const edge = new Vector3(-21.77317, plateau + socketRingLift, -3.43215);
    const ray = new Ray(
        lens.position.clone(),
        edge.sub(lens.position).normalize(),
    );

    expect(findTapTarget(world, ray, { isRingShown: true })).toEqual({
        kind: TapKind.Socket,
        index: behind,
    });
});

it("takes an empty socket tapped on its rings' shared outer edge past the tree in front, and leaves the tree a tap just past it, from a desktop's opening view", async () => {
    const { world } = await openBareIslandAt(1);
    const writer = requireAuthority(world);
    const open = sockets.flatMap((_socket, index) =>
        isSocketOpen(readJuicery(world), index) ? [index] : [],
    );
    const behind = sockets.findIndex(
        ({ spot: [x, z] }) => x === -14 && z === -2,
    );
    const front = sockets.findIndex(({ spot: [x, z] }) => x === -14 && z === 2);
    for (const socket of open)
        if (socket !== behind)
            setTrait(writer, findSocket(world, socket)!, SocketTrait, {
                planted: true,
                grown: 1,
            });
    const aspect = 16 / 9;
    const lens = new PerspectiveCamera();
    aimIslandLens(lens, { start: readLevelCamera(1, aspect).start, aspect });
    lens.updateMatrixWorld(true);
    const tapAt = (point: Vector3) =>
        findTapTarget(
            world,
            new Ray(
                lens.position.clone(),
                point.sub(lens.position).normalize(),
            ),
            { isRingShown: true },
        );
    //  Just inside the outer edge every ring round the socket shares,
    //  east of it, where the crown in front leaves it in view.
    const edge = socketRingRadius + socketRingWidth / 2 - 0.01;
    const bearing = new Vector3(1.51965, 0, -0.2231).normalize();

    expect(
        tapAt(
            new Vector3(-14, plateau + socketRingLift, -2).addScaledVector(
                bearing,
                edge,
            ),
        ),
    ).toEqual({ kind: TapKind.Socket, index: behind });
    //  Pixel (599.5, 302.5) of a 1280 by 720 page: the front lime, which
    //  meets the rings' plane outside every ring.
    const pixel = new Vector3(
        (599.5 / 1280) * 2 - 1,
        1 - (302.5 / 720) * 2,
        0.5,
    ).unproject(lens);
    expect(tapAt(pixel)).toEqual({ kind: TapKind.Socket, index: front });
});

it("takes the front tree of two grown trees in a column, where no ring lies under the tap", async () => {
    const { world } = await openBareIslandAt(1);
    const front = sockets.findIndex(({ spot: [x, z] }) => x === -22 && z === 2);
    const behind = sockets.findIndex(
        ({ spot: [x, z] }) => x === -22 && z === -2,
    );
    for (const socket of [front, behind])
        setTrait(
            requireAuthority(world),
            findSocket(world, socket)!,
            SocketTrait,
            { planted: true, grown: 1 },
        );
    const aspect = 16 / 9;
    const lens = new PerspectiveCamera();
    aimIslandLens(lens, { start: readLevelCamera(1, aspect).start, aspect });
    lens.updateMatrixWorld(true);
    //  Pixel (440.5, 282.5) of a 1280 by 720 page, on the front tree.
    const through = new Vector3(
        (440.5 / 1280) * 2 - 1,
        1 - (282.5 / 720) * 2,
        0.5,
    ).unproject(lens);
    const ray = new Ray(
        lens.position.clone(),
        through.sub(lens.position).normalize(),
    );

    expect(findTapTarget(world, ray, { isRingShown: true })).toEqual({
        kind: TapKind.Socket,
        index: front,
    });
});

it("lists an empty back-row socket behind a grown tree for its planting mark, and none behind a sapling or for a player who sees no ring", async () => {
    const { world } = await openBareIslandAt(1);
    const writer = requireAuthority(world);
    const front = sockets.findIndex(({ spot: [x, z] }) => x === -14 && z === 2);
    const behind = sockets.findIndex(
        ({ spot: [x, z] }) => x === -14 && z === -2,
    );

    expect(listHiddenSockets(world, { isRingShown: true })).toEqual([]);
    //  A sapling just planted stands too small to hide the ring.
    setTrait(writer, findSocket(world, front)!, SocketTrait, {
        planted: true,
        grown: 0,
        growStartedAtSeconds: 1e12,
    });
    expect(listHiddenSockets(world, { isRingShown: true })).toEqual([]);
    setTrait(writer, findSocket(world, front)!, SocketTrait, {
        planted: true,
        grown: 1,
    });
    expect(listHiddenSockets(world, { isRingShown: true })).toEqual([behind]);
    expect(listHiddenSockets(world, { isRingShown: false })).toEqual([]);
    //  Once planted, the socket behind needs no mark.
    setTrait(writer, findSocket(world, behind)!, SocketTrait, {
        planted: true,
        grown: 1,
    });
    expect(listHiddenSockets(world, { isRingShown: true })).toEqual([]);
});

it("takes the nearest of the trail's places, where two lie within a tap's reach", async () => {
    //  At level 3, whose press and trail it taps.
    const { world } = await openBareIslandAt(topLevel);

    expect(findGroundTarget(world, { x: -28.6, z: 33.1 })).toEqual({
        kind: TapKind.Trail,
        index: findTrailIndex(WildTree.Orange),
    });
});

it("takes a press tapped on its hut's roof, though the ray meets the ground beyond it", async () => {
    //  At level 3, whose press and trail it taps.
    const { world } = await openBareIslandAt(topLevel);
    const roof = rayThrough(new Vector3(-5, plateau + 3.9, -1.4));

    expect(findTapTarget(world, roof)).toEqual({
        kind: TapKind.Press,
        index: 0,
    });
});

it("takes a press tapped on each speed upgrade's tier, and leaves the air beside the tiers to the ground, from the camera panned low", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const [x, z] = readHutCentre(0);
    //  From the south, 12 degrees above the centre of the 40 degree
    //  camera's screen, where a panned roof's top still shows.
    const pitch = (28 * Math.PI) / 180;
    const down = new Vector3(0, -Math.sin(pitch), -Math.cos(pitch));
    const rayDownThrough = (point: Vector3) =>
        new Ray(point.clone().addScaledVector(down, -40), down);
    const pressTap = { kind: TapKind.Press, index: 0 };
    //  Beside the tiers, over the hut's eave, the ray meets the ground
    //  far behind the hut.
    const beside = rayDownThrough(new Vector3(x + 2.35, plateau + 5.55, z));
    expect(findTapTarget(world, beside)).not.toEqual(pressTap);
    for (const [tier, upgrades] of [
        { fasterHandle: true },
        { fasterHandle: true, betterGearing: true },
    ].entries()) {
        setTrait(
            requireAuthority(world),
            findJuicery(world)!,
            JuiceryTrait,
            upgrades,
        );
        const ridge = new Vector3(
            x,
            plateau + hutRidge + cupolas[tier].ridge - 0.05,
            z,
        );

        expect(findTapTarget(world, rayDownThrough(ridge))).toEqual(pressTap);
        expect(findTapTarget(world, beside)).not.toEqual(pressTap);
    }
});

it("leaves empty ground behind a hut to a tap there, above the drawn roof", async () => {
    const { world } = await openBareIsland();

    expect(
        findTapTarget(world, rayThrough(new Vector3(-5, plateau, -12))),
    ).toBeNull();
});

it("brings a site for sale's sign into view, where its bubble stands", () => {
    saleSites.forEach(({ sign: [x, z] }, index) =>
        expect(readTapSpot({ kind: TapKind.Sale, index })).toEqual([
            x,
            plateau,
            z,
        ]),
    );
});

it("leaves a tap beside a sapling to the sale ring and the empty socket the page draws there, and takes the sapling on the bare sand within its grown tree's reach", async () => {
    //  At level 4, with the west orange plot on sale and a sapling at the
    //  west lime plot's corner socket.
    const { world } = await openBareIslandAt(4);
    const sapling = sockets.findIndex(
        ({ spot: [x, z] }) => x === -22 && z === -2,
    );
    setTrait(
        requireAuthority(world),
        findSocket(world, sapling)!,
        SocketTrait,
        {
            planted: true,
            growStartedAtSeconds: calculateGrowthSeconds(world),
        },
    );
    const westOrangeSale = saleSites.findIndex(
        ({ purchase }) => purchase === IslandUpgrade.OrangeOrchard,
    );
    const empty = sockets.findIndex(
        ({ spot: [x, z] }) => x === -18 && z === -2,
    );

    expect(
        findTapTarget(world, rayThrough(new Vector3(-23.91, plateau, -8.2))),
    ).toEqual({ kind: TapKind.Sale, index: westOrangeSale });
    expect(
        findTapTarget(world, rayThrough(new Vector3(-18, plateau, -2))),
    ).toEqual({ kind: TapKind.Socket, index: empty });
    expect(
        findTapTarget(world, rayThrough(new Vector3(-22, plateau + 1, -2))),
    ).toEqual({ kind: TapKind.Socket, index: sapling });
    //  The bare sand beside it, 1.36 m from its drawn line and outside its
    //  drawn reach, takes it as a touch target. Sand 2.44 m off walks.
    expect(
        findTapTarget(world, rayThrough(new Vector3(-20.6, plateau, -2))),
    ).toEqual({ kind: TapKind.Socket, index: sapling });
    expect(
        findTapTarget(world, rayThrough(new Vector3(-24.6, plateau, -2))),
    ).toBeNull();
});

it("leaves an empty socket a sapling's grown reach overlaps to the socket", async () => {
    //  The ray through the socket passes 1.25 m from the sapling's line,
    //  inside its grown tree's 2 m and outside its drawn 0.9 m.
    const { world } = await openBareIslandAt(4);
    const sapling = sockets.findIndex(
        ({ spot: [x, z] }) => x === -22 && z === 2,
    );
    setTrait(
        requireAuthority(world),
        findSocket(world, sapling)!,
        SocketTrait,
        {
            planted: true,
            growStartedAtSeconds: calculateGrowthSeconds(world),
        },
    );
    const empty = sockets.findIndex(
        ({ spot: [x, z] }) => x === -22 && z === -2,
    );

    expect(
        findTapTarget(world, rayThrough(new Vector3(-22, plateau, -2))),
    ).toEqual({ kind: TapKind.Socket, index: empty });
});

it("still takes a grown tree tapped on its crown", async () => {
    const { world } = await openBareIslandAt(4);
    const tree = sockets.findIndex(({ spot: [x, z] }) => x === -22 && z === -2);
    setTrait(requireAuthority(world), findSocket(world, tree)!, SocketTrait, {
        planted: true,
        grown: 1,
    });

    expect(
        findTapTarget(world, rayThrough(new Vector3(-22, plateau + 3, -2))),
    ).toEqual({ kind: TapKind.Socket, index: tree });
});
