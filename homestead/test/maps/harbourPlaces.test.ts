// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    bridgeFields,
    buildForge,
    buildingSiteFields,
    forgeProportions,
    houseFields,
    houseProportions,
    measureHouse,
} from "../../src/kits/diorama-village";
import {
    craftLots,
    craftShopSize,
    forgeAnvilReach,
    forgeAnvilStand,
    forgeSiteSize,
    forgeTurnRadians,
    harbourPlaces,
    requireTradeStall,
} from "../../src/maps/harbourPlaces";
import harbour from "../../src/maps/harbour.json";
import { farmerCapsule } from "../../src/farm/farmer";

//  The harbour's layout against the lines the maintainer drew on Brook
//  Crossing: no building
//  stands over a lane, no roof hides a lane or a door from the play
//  camera, and the road in from the arrival is cobbled.

/** The block under the ground point x metres east and z south of the
 *  harbour's middle. */
function readBlock(x: number, z: number) {
    const rows = harbour.cells;
    const row = rows[Math.floor(z + rows.length / 2)];
    const character = row?.[Math.floor(x + (row?.length ?? 0) / 2)];
    const legend: Record<string, string> = harbour.legend;
    return character === undefined ? "off the map" : legend[character];
}

/** The blocks a lane is laid in. */
const laneBlocks = new Set(["cobblestone", "dirt"]);

/** The craft street's work ground as harbour.json lays it, read from the
 *  map's coordinates and never from the lots the guard checks: each
 *  shop's dirt apron from its front to the kerb, and the forge's packed
 *  ground. Dirt laid so nothing stands in tall grass, rather than a lane;
 *  the guard reads the shops' doors and the smith's stand there instead. */
const craftGround: readonly Rectangle[] = [
    { west: 14.5, east: 18, north: -21, south: -16 },
    { west: 14.5, east: 18, north: -27.5, south: -22.5 },
    { west: 11, east: 14.5, north: -28.5, south: -23.5 },
    { west: 16.8, east: 21.05, north: -15.95, south: -9.25 },
];

/** Whether the ground point is craft work ground. */
const isCraftGround = (x: number, z: number) =>
    craftGround.some(
        ({ west, east, north, south }) =>
            x >= west && x <= east && z >= north && z <= south,
    );

/** Whether the ground point lies on a lane. */
const isLane = (x: number, z: number) => {
    const block = readBlock(x, z) ?? "";
    return (
        block === "cobblestone" ||
        (laneBlocks.has(block) && !isCraftGround(x, z))
    );
};

/** Metres of ground north of a building's back that its roof hides from
 *  the play camera at its 32 degree pitch: about 7 for one storey and 10
 *  for two, as the maintainer's line measures them. */
const hiddenMetres = { 1: 7, 2: 10 } as const;

/** A rectangle on the ground, its edges in metres east and south. */
interface Rectangle {
    west: number;
    east: number;
    north: number;
    south: number;
}

/** A building as the map draws it: its name, its walls' rectangle on the
 *  ground, its roof's, which reaches past the walls, and its door's foot. */
interface Building extends Rectangle {
    name: string;
    roof: Rectangle;
    door: readonly [number, number];
    hides: number;
}

/** The way a building's front faces at each quarter turn the map gives
 *  it: south at 0, east at 90, north at 180 and west at 270. */
const fronts: Record<number, readonly [number, number]> = {
    0: [0, 1],
    90: [1, 0],
    180: [0, -1],
    270: [-1, 0],
};

/** Every house and building site harbour.json stands, by its rectangle
 *  turned as its yaw turns it, its sizes and its door's offset read
 *  through the kit's own fields, so a default size counts too. A house's
 *  roof reaches its jetty and the kit's overhang past its walls each way,
 *  as the kit's own bounds do; a site has no roof. */
/** The quarter turn, in the map's degrees, of a scene's turn in radians
 *  from a front to the south. */
const readYaw = (turnRadians: number) =>
    ((Math.round((turnRadians * 180) / Math.PI) % 360) + 360) % 360;

/** The craft street's shops, which the scene stands on their lots rather
 *  than the map, as houses: the wider of a site and a whole shop. */
function readCraftShops() {
    return [
        ...Object.entries(craftLots).map(([shop, lot]) => ({
            name: `the ${shop}'s`,
            kind: "house" as const,
            fields: { ...craftShopSize },
            position: [lot.middle[0], lot.middle[2]],
            yaw: readYaw(lot.turnRadians),
        })),
        //  The forge's site, as the street's stages raise it before the
        //  forge stands. Its frame hides nothing the guard reads: the
        //  shops' doors open only once the forge stands whole, and the
        //  finished forge's roof is read on its own.
        {
            hides: 0,
            name: "the forge's site",
            kind: "building-site" as const,
            fields: { ...forgeSiteSize },
            position: [harbourPlaces.forge[0], harbourPlaces.forge[2]],
            yaw: readYaw(forgeTurnRadians),
        },
    ];
}

/** The forge, open on its front to the lane: its posts and hearth on the
 *  ground, and its roof from its back to its front edge, turned as the
 *  scene turns it. Its door is where the smith stands at the anvil. */
function readForge(): Building {
    const { halfWidth, back, roof } = forgeProportions;
    const [x, , z] = harbourPlaces.forge;
    //  The scene turns it a quarter clockwise, its front to the west:
    //  its own +z runs to -x, and its own x to +z.
    if (readYaw(forgeTurnRadians) !== 270)
        throw new Error("the guard reads the forge turned to the west alone");
    const front = roof.front.z + 0.2;
    const overhang = 0.15;
    return {
        name: "the forge",
        west: x - front,
        east: x - back,
        north: z - halfWidth,
        south: z + halfWidth,
        roof: {
            west: x - front,
            east: x - back + overhang,
            north: z - halfWidth - overhang,
            south: z + halfWidth + overhang,
        },
        door: [forgeAnvilStand[0], forgeAnvilStand[2]],
        hides: hiddenMetres[1],
    };
}

function readBuildings(): Building[] {
    const buildings: Building[] = [readForge()];
    for (const [name, prop] of [
        ...Object.entries(harbour.props),
        ...readCraftShops().map((shop) => [shop.name, shop] as const),
    ]) {
        if (prop.kind !== "house" && prop.kind !== "building-site") continue;
        const given = "fields" in prop ? prop.fields : {};
        const seed = "seed" in prop ? Number(prop.seed) : 0;
        const house = prop.kind === "house" ? houseFields.parse(given) : null;
        const fields = house ?? {
            ...buildingSiteFields.parse(given),
            stories: 1,
        };
        const reach = house
            ? measureHouse(house, seed).outset + houseProportions.overhang
            : 0;
        const [x = 0, z = 0] = prop.position;
        const yaw = "yaw" in prop ? Number(prop.yaw) : 0;
        const front = fronts[yaw];
        if (!front)
            throw new Error(
                `${name} turns ${yaw} degrees: the guard reads quarter turns alone.`,
            );
        //  A quarter turn swaps the width onto the north-south axis, and
        //  the door's offset runs along the house's own x axis, which the
        //  turn takes to (front z, -front x).
        const isTurned = yaw % 180 !== 0;
        const halfX = (isTurned ? fields.depth : fields.width) / 2;
        const halfZ = (isTurned ? fields.width : fields.depth) / 2;
        const [frontX, frontZ] = front;
        buildings.push({
            name,
            west: x - halfX,
            east: x + halfX,
            north: z - halfZ,
            south: z + halfZ,
            roof: {
                west: x - halfX - reach,
                east: x + halfX + reach,
                north: z - halfZ - reach,
                south: z + halfZ + reach,
            },
            door: [
                x + frontX * (halfX + 0.5) + frontZ * fields.doorOffset,
                z + frontZ * (halfZ + 0.5) - frontX * fields.doorOffset,
            ],
            hides:
                "hides" in prop
                    ? prop.hides
                    : hiddenMetres[fields.stories === 2 ? 2 : 1],
        });
    }
    return buildings;
}

/** Points a metre apart along each bridge's deck, from end to end, down
 *  its middle and along each edge of its width as the kit reads it. */
function readDecks(): [string, number, number][] {
    const points: [string, number, number][] = [];
    for (const [name, prop] of Object.entries(harbour.props)) {
        if (prop.kind !== "bridge" || !("end" in prop)) continue;
        const { width } = bridgeFields.parse(
            "fields" in prop ? prop.fields : {},
        );
        const [x0 = 0, z0 = 0] = prop.position;
        const [x1 = 0, z1 = 0] = prop.end;
        const length = Math.hypot(x1 - x0, z1 - z0);
        const steps = Math.ceil(length);
        //  Across the deck: the way along it turned a quarter.
        const acrossX = -(z1 - z0) / length;
        const acrossZ = (x1 - x0) / length;
        for (let step = 0; step <= steps; step += 1)
            for (const side of [-0.5, 0, 0.5])
                points.push([
                    `${name}'s deck`,
                    x0 + ((x1 - x0) * step) / steps + acrossX * side * width,
                    z0 + ((z1 - z0) * step) / steps + acrossZ * side * width,
                ]);
    }
    return points;
}

/** Whether `building`'s roof hides the ground point (x, z): within its
 *  width, north of its back and within its reach. */
const isHiddenBy = ({ roof, hides }: Building, x: number, z: number) =>
    x > roof.west && x < roof.east && z < roof.north && z > roof.north - hides;

/** Whether a tree `height` metres tall at (treeX, treeZ) stands on the
 *  play camera's line to the ground point (x, z): south of it across its
 *  crown, within the ground its crown hides at the camera's pitch. */
function isOnCameraLine(
    [treeX, treeZ]: readonly number[],
    height: number,
    [x, z]: readonly number[],
) {
    const crownHalfWidth = 2.5;
    const behind = (treeZ ?? 0) - (z ?? 0);
    return (
        Math.abs((treeX ?? 0) - (x ?? 0)) < crownHalfWidth &&
        behind > 0 &&
        behind < height / Math.tan((32 * Math.PI) / 180)
    );
}

describe("the harbour's layout", () => {
    const buildings = readBuildings();

    it("stands the road's ends on cobbles a character walks", () => {
        for (const [x, , z] of [harbourPlaces.road, harbourPlaces.roadArrival])
            expect(readBlock(x, z)).toBe("cobblestone");
    });

    it("cobbles the road from the west edge to the square", () => {
        const blocks = new Set<string | undefined>();
        for (let x = -39.5; x < -10; x += 1)
            blocks.add(readBlock(x, harbourPlaces.road[2]));
        expect(blocks).toEqual(new Set(["cobblestone"]));
    });

    it("stands no building over a lane", () => {
        const over: string[] = [];
        for (const building of buildings)
            for (let x = building.west + 0.5; x < building.east; x += 1)
                for (let z = building.north + 0.5; z < building.south; z += 1)
                    if (isLane(x, z))
                        over.push(`${building.name} at [${x}, ${z}]`);
        expect(over).toEqual([]);
    });

    it("hides no lane, no door and no bridge deck behind a roof from the play camera", () => {
        const hidden: string[] = [];
        for (const building of buildings) {
            const { roof } = building;
            for (
                let x = Math.ceil(roof.west - 0.5) + 0.5;
                x < roof.east;
                x += 1
            )
                for (
                    let z = Math.floor(roof.north + 0.5) - 0.5;
                    z > roof.north - building.hides;
                    z -= 1
                )
                    if (isLane(x, z))
                        hidden.push(
                            `a lane at [${x}, ${z}] by ${building.name}`,
                        );
            for (const other of buildings)
                if (isHiddenBy(building, ...other.door))
                    hidden.push(`${other.name}'s door by ${building.name}`);
            for (const [deck, x, z] of readDecks())
                if (isHiddenBy(building, x, z))
                    hidden.push(`${deck} at [${x}, ${z}] by ${building.name}`);
        }
        expect(hidden).toEqual([]);
    });

    it("stands no tree on the camera's line to the road, a lane, a door or a bridge deck", () => {
        const spots: [string, number, number][] = [];
        for (const [row, cells] of harbour.cells.entries())
            for (let column = 0; column < cells.length; column += 1)
                if (isLane(column - 40 + 0.5, row - 32 + 0.5))
                    spots.push(["a lane", column - 40 + 0.5, row - 32 + 0.5]);
        for (const building of buildings)
            spots.push([`${building.name}'s door`, ...building.door]);
        spots.push(...readDecks());
        const hiding: string[] = [];
        for (const [name, prop] of Object.entries(harbour.props)) {
            if (prop.kind !== "tree") continue;
            const fields: Record<string, unknown> =
                "fields" in prop ? prop.fields : {};
            const height = Number(fields.height ?? 6);
            for (const [what, x, z] of spots)
                if (isOnCameraLine(prop.position, height, [x, z]))
                    hiding.push(`${name} before ${what} at [${x}, ${z}]`);
        }
        expect(hiding).toEqual([]);
    });
});

describe("the trade stall the counter stands by", () => {
    const stall = { kind: "market-stall", fields: { width: 3 } };

    it("reads the stall's ground point from either position form, a whole turn as none", () => {
        for (const placed of [
            { position: [-2, -3.5] },
            { position: [-2, 1, -3.5] },
            { position: [-2, -3.5], yaw: 360 },
            { position: [-2, -3.5], scale: [1, 1, 1] },
        ])
            expect(
                requireTradeStall({ "stall-bread": { ...stall, ...placed } }),
            ).toEqual({ x: -2, z: -3.5, width: 3 });
    });

    it("stands the counter before the map's stall, on the square's ground", () => {
        const { x, z } = requireTradeStall(harbour.props);
        expect(harbourPlaces.counter).toEqual([x, 1, z + 0.85]);
    });

    it("refuses a missing, a misnamed, a turned, a raised or a scaled stall, naming the map file", () => {
        expect(() => requireTradeStall({})).toThrow(/harbour\.json/);
        expect(() =>
            requireTradeStall({
                "stall-bread": { kind: "crate", position: [-2, -3.5] },
            }),
        ).toThrow(/no market stall/);
        for (const placed of [
            { position: [-2, -3.5], yaw: 90 },
            { position: [-2, 5, -3.5] },
            { position: [-2, -3.5], scale: 2 },
            { position: [-2, -3.5], scale: [1, 1, 2] },
        ])
            expect(
                () =>
                    requireTradeStall({
                        "stall-bread": { ...stall, ...placed },
                    }),
                JSON.stringify(placed),
            ).toThrow(/places the market stall/);
    });
});

/** The farmer's body's half width, which keeps it off a solid. */
const farmerGirth = farmerCapsule.radius;

/** Whether the farmer's capsule, standing on the ground at `x`, `z`,
 *  touches the anvil's reach, a sphere round its press point on the same
 *  ground, as the engine's overlap meets it: the capsule's lowest axis
 *  point stands its radius above the feet. */
function isInAnvilReach(x: number, z: number) {
    const [anvilX, , anvilZ] = harbourPlaces.forgeAnvil;
    return (
        Math.hypot(x - anvilX, z - anvilZ, farmerGirth) <=
        forgeAnvilReach + farmerGirth
    );
}

/** Metres from the smith's stand that a farmer across the anvil from
 *  him stands: the anvil's breadth and the farmer's half between them,
 *  short a few centimetres of the sampling's step. */
const acrossTheAnvil = 1.15;

/** The forge's solids on the harbour's ground, each a box by its west,
 *  north, east and south edges: the forge's own x runs south, and its
 *  own z west, as the scene turns it. */
function readForgeSolids() {
    const [forgeX, , forgeZ] = harbourPlaces.forge;
    if (readYaw(forgeTurnRadians) !== 270)
        throw new Error("the guard reads the forge turned to the west alone");
    return buildForge().collider.map(({ shape, offset }) => {
        const [width, , depth] = shape.size;
        const [x, , z] = offset;
        return {
            west: forgeX - z - depth / 2,
            east: forgeX - z + depth / 2,
            north: forgeZ + x - width / 2,
            south: forgeZ + x + width / 2,
        };
    });
}

describe("the forge's anvil", () => {
    it("opens its tools only to a farmer whose body touches its reach across the anvil from the smith, never beside him", () => {
        const solids = readForgeSolids();
        const [anvilX, , anvilZ] = harbourPlaces.forgeAnvil;
        const [smithX, , smithZ] = forgeAnvilStand;
        const step = 0.02;
        const span = forgeAnvilReach + farmerGirth;
        let nearest = Infinity;
        for (let x = anvilX - span; x <= anvilX + span; x += step)
            for (let z = anvilZ - span; z <= anvilZ + span; z += step) {
                if (!isInAnvilReach(x, z)) continue;
                const fits = solids.every(
                    ({ west, east, north, south }) =>
                        Math.hypot(
                            Math.max(west - x, 0, x - east),
                            Math.max(north - z, 0, z - south),
                        ) >= farmerGirth,
                );
                if (fits)
                    nearest = Math.min(
                        nearest,
                        Math.hypot(x - smithX, z - smithZ),
                    );
            }
        expect(nearest).toBeGreaterThanOrEqual(acrossTheAnvil);
    });
});
