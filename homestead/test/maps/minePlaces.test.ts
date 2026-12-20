// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    bridgeFields,
    bridgeProportions,
    houseFields,
    measureBridge,
    treeFields,
    houseProportions,
    measureHouse,
} from "../../src/kits/diorama-village";
import {
    mineGroundHeight,
    minePlaces,
    mineQuarry,
    mineSeams,
} from "../../src/maps/minePlaces";
import mine from "../../src/maps/mine.json";

//  The mine's layout against the lines the maintainer drew on Brook
//  Crossing: no building
//  stands over a lane, no roof hides a lane or a door from the play
//  camera, and the road in from the arrival is cobbled. The harbour's
//  guard reads the same lines for its own map.

/** The block under the ground point x metres east and z south of the
 *  mine's middle, and its height in steps. */
function readCell(x: number, z: number) {
    const row = Math.floor(z + mine.cells.length / 2);
    const column = Math.floor(x + (mine.cells[row]?.length ?? 0) / 2);
    const character = mine.cells[row]?.[column];
    const legend: Record<string, string | { block: string }> = mine.legend;
    const entry = character === undefined ? "off the map" : legend[character];
    return {
        block: typeof entry === "object" ? entry.block : entry,
        height: Number.parseInt(mine.heights[row]?.[column] ?? "", 36),
    };
}

/** Each place a miner works, its name and its ground point: the ore
 *  seams and quarry boulders minePlaces.ts stands, and the ore's crates
 *  the map draws. */
function readWorkSpots(): [string, number, number][] {
    const spots: [string, number, number][] = [...mineSeams, ...mineQuarry].map(
        ({ position: [x, , z], seed }) => [`spot ${seed}`, x, z],
    );
    for (const [name, prop] of Object.entries(mine.props))
        if (name.startsWith("ore-crates"))
            spots.push([name, prop.position[0] ?? 0, prop.position[1] ?? 0]);
    return spots;
}

/** The blocks a lane is laid in, its stairs among them. */
const laneBlocks = new Set(["cobblestone", "dirt", "stairs"]);

/** Metres of ground north of a building's back that its one storey's
 *  roof hides from the play camera at its 32 degree pitch, as the
 *  maintainer's line measures it. */
const hiddenMetres = 7;

/** The blocks beside a stream no one walks from: its own bed, its bank's
 *  wall, the rock's wall and the map's edge. */
const walledBlocks = new Set(["riverbed", "bank", "stone", "off the map"]);

/** A cell's four sides, as steps east and south. */
const sides = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
] as const;

/** A prop of the map's file. */
type MineProp = (typeof mine.props)[keyof typeof mine.props];

/** A bridge's run: its start, its direction along and its length. */
function readBridgeLine(prop: MineProp) {
    if (prop.kind !== "bridge" || !("end" in prop)) return null;
    const [startX = 0, startZ = 0] = prop.position;
    const [endX = 0, endZ = 0] = prop.end;
    const length = Math.hypot(endX - startX, endZ - startZ);
    const alongX = (endX - startX) / length;
    const alongZ = (endZ - startZ) / length;
    const fields = bridgeFields.parse("fields" in prop ? prop.fields : {});
    return { startX, startZ, alongX, alongZ, length, fields };
}

/** Whether the ground point x, z lies under `prop`'s deck: within its
 *  width of the line between its two ends. */
function isUnderDeck(prop: MineProp, x: number, z: number) {
    const line = readBridgeLine(prop);
    if (!line) return false;
    const { startX, startZ, alongX, alongZ, length, fields } = line;
    const along = (x - startX) * alongX + (z - startZ) * alongZ;
    const across = Math.abs((x - startX) * alongZ - (z - startZ) * alongX);
    return along >= 0 && along <= length && across <= fields.width / 2;
}

/** Whether the ground point x, z lies under the deck of a bridge the map
 *  stands. */
function isUnderBridge(x: number, z: number) {
    return Object.values(mine.props).some((prop) => isUnderDeck(prop, x, z));
}

/** Metres of rise a character steps up without a stair, as the kit's page
 *  gives it. */
const characterStepMetres = 0.6;

/** Whether a character steps from the ground onto `prop`'s deck at both
 *  its ends: the deck the kit measures within a step of the ground half a
 *  metre past each end, read from the start's ground.
 *  ponytail: reads the stream as dry, so a deck high water lifts reads
 *  lower; read the map's water when a map's stream rises near its banks. */
function isBoardable(prop: MineProp) {
    const line = readBridgeLine(prop);
    if (!line) return false;
    const { startX, startZ, alongX, alongZ, length, fields } = line;
    const groundAt = (along: number, across: number) =>
        readCell(
            startX + along * alongX + across * alongZ,
            startZ + along * alongZ - across * alongX,
        ).height * stepMetres;
    const startGround = groundAt(0, 0);
    const readGroundHeight = (along: number, across: number) =>
        groundAt(along, across) - startGround;
    const { deck } = measureBridge({
        fields,
        placement: { length, rise: readGroundHeight(length, 0) },
        readGroundHeight,
        findWaterHeight: () => null,
    });
    const { bankReach } = bridgeProportions;
    return (
        Math.abs(deck(0) - readGroundHeight(-bankReach, 0)) <=
            characterStepMetres &&
        Math.abs(deck(length) - readGroundHeight(length + bankReach, 0)) <=
            characterStepMetres
    );
}

/** Metres a step of the map's ground rises. */
const stepMetres = 0.5;

/** The play camera's pitch, from the map's own camera. */
const pitchRadians = (mine.diorama.camera.pitch * Math.PI) / 180;

//  The reference's crowns, read as numbers: none is wider than 0.44 of
//  its tree's height, and a pine's lowest tier stands at 0.19 of it.
/** A crown's half width and its foot, as shares of its tree's height. */
const crownShares = { halfWidth: 0.25, foot: 0.15 };

/** Each tree mine.json stands: its trunk's point, and its crown's half
 *  width, foot and top in metres, at its tallest by its seed. */
function readTrees() {
    return Object.entries(mine.props)
        .filter(([, prop]) => prop.kind === "tree")
        .map(([name, prop]) => {
            const fields = treeFields.parse(
                "fields" in prop ? prop.fields : {},
            );
            const [x = 0, z = 0] = prop.position;
            const ground = readCell(x, z).height * stepMetres;
            const height = fields.height * 1.06;
            return {
                name,
                x,
                z,
                halfWidth: height * crownShares.halfWidth,
                foot: ground + height * crownShares.foot,
                top: ground + height,
            };
        });
}

/** Whether the ray from the ground at x, z, standing `y` metres up, to
 *  the play camera passes through `tree`'s crown: the camera looks north,
 *  so the ray climbs south at its pitch. */
function isUnderCrown(
    tree: ReturnType<typeof readTrees>[number],
    x: number,
    z: number,
    y: number,
) {
    if (Math.abs(x - tree.x) >= tree.halfWidth) return false;
    const near = tree.z - tree.halfWidth - z;
    const far = tree.z + tree.halfWidth - z;
    if (far <= 0) return false;
    const rise = Math.tan(pitchRadians);
    return (
        y + Math.max(0, near) * rise < tree.top && y + far * rise > tree.foot
    );
}

/** Each house mine.json stands, facing south at its own size: its walls'
 *  and roof's rectangles on the ground, which the kit's jetty and
 *  overhang reach past the walls each way. */
function readHouses() {
    return Object.entries(mine.props)
        .filter(([, prop]) => prop.kind === "house")
        .map(([name, prop]) => {
            const fields = houseFields.parse(
                "fields" in prop ? prop.fields : {},
            );
            if ("yaw" in prop)
                throw new Error(
                    `${name} is turned: the guard reads a house facing south alone.`,
                );
            const reach =
                measureHouse(fields, Number(prop.seed)).outset +
                houseProportions.overhang;
            const [x = 0, z = 0] = prop.position;
            return {
                name,
                stories: fields.stories,
                west: x - fields.width / 2,
                east: x + fields.width / 2,
                north: z - fields.depth / 2,
                south: z + fields.depth / 2,
                roof: {
                    west: x - fields.width / 2 - reach,
                    east: x + fields.width / 2 + reach,
                    north: z - fields.depth / 2 - reach,
                },
            };
        });
}

/** Each mouth's foot, a step before its frame, and each house's door
 *  step: a door the player walks to. */
function readDoors(): [string, number, number][] {
    const doors: [string, number, number][] = [];
    for (const [name, prop] of Object.entries(mine.props))
        if (prop.kind === "mine-entrance")
            doors.push([
                name,
                prop.position[0] ?? 0,
                (prop.position[1] ?? 0) + 1,
            ]);
    for (const house of readHouses())
        doors.push([
            `${house.name}'s door`,
            (house.west + house.east) / 2,
            house.south + 0.5,
        ]);
    return doors;
}

/** The cell under the ground point x, z, as one key. */
function cellKey(x: number, z: number) {
    return `${Math.floor(x)},${Math.floor(z)}`;
}

/** The cells a character walks to from a point: a step onto a cell of the
 *  same height, or one step up or down a stair, and over a bridge's deck
 *  above the stream's bed. Rock, banks, water and trees stop it. */
function readReach([startX, , startZ]: readonly number[]) {
    const decks = Object.values(mine.props).filter(isBoardable);
    const isOnDeck = (x: number, z: number) =>
        decks.some((prop) => isUnderDeck(prop, x, z));
    //  A deck opens the stream's bed under it alone: a bank's, a rock's
    //  or a tree's wall stands up through its planks.
    const isWalked = (x: number, z: number) => {
        const { block } = readCell(x, z);
        if (block === "riverbed") return isOnDeck(x, z);
        return !walledBlocks.has(block) && block !== "tree";
    };
    const reached = new Set([cellKey(startX ?? 0, startZ ?? 0)]);
    const queue = [
        [Math.floor(startX ?? 0) + 0.5, Math.floor(startZ ?? 0) + 0.5],
    ];
    for (let next = queue.pop(); next; next = queue.pop()) {
        const [x = 0, z = 0] = next;
        const here = readCell(x, z);
        for (const [stepX, stepZ] of sides) {
            const toX = x + stepX;
            const toZ = z + stepZ;
            if (reached.has(cellKey(toX, toZ)) || !isWalked(toX, toZ)) continue;
            const there = readCell(toX, toZ);
            const onStair = here.block === "stairs" || there.block === "stairs";
            const onBridge = isOnDeck(x, z) || isOnDeck(toX, toZ);
            const rise = Math.abs(there.height - here.height);
            if (!onBridge && rise > (onStair ? 1 : 0)) continue;
            reached.add(cellKey(toX, toZ));
            queue.push([toX, toZ]);
        }
    }
    return reached;
}

describe("the mine's layout", () => {
    const houses = readHouses();

    it("stands the road's ends on cobbles at the meadow's height", () => {
        for (const [x, y, z] of [minePlaces.road, minePlaces.roadArrival]) {
            expect(readCell(x, z).block).toBe("cobblestone");
            expect(Math.floor(y)).toBe(mineGroundHeight);
        }
    });

    it("cobbles the road from the south edge up to the yard, its stairs and its bridge between", () => {
        const blocks = new Set<string>();
        for (let z = 24.5; z > 9; z -= 1)
            if (!isUnderBridge(minePlaces.road[0], z))
                blocks.add(readCell(minePlaces.road[0], z).block);
        for (let z = 8.5; z > 0; z -= 1) blocks.add(readCell(2.5, z).block);
        expect(blocks).toEqual(new Set(["cobblestone", "stairs"]));
    });

    it("stands a mouth on the yard's ground at a face's foot, its back to rock", () => {
        for (const [name, prop] of Object.entries(mine.props)) {
            if (prop.kind !== "mine-entrance") continue;
            const [x = 0, z = 0] = prop.position;
            const before = readCell(x, z + 0.5);
            const behind = readCell(x, z - 0.5);
            expect(behind.block, name).toBe("stone");
            //  A mouth 2.4 m tall needs about five steps of face over it.
            expect(behind.height - before.height, name).toBeGreaterThan(4);
        }
    });

    it("lets a character reach the stream only under its bridge", () => {
        const open: string[] = [];
        mine.cells.forEach((line, row) => {
            for (let column = 0; column < line.length; column += 1) {
                const x = column - line.length / 2 + 0.5;
                const z = row - mine.cells.length / 2 + 0.5;
                if (readCell(x, z).block !== "riverbed") continue;
                for (const [stepX, stepZ] of sides) {
                    const { block } = readCell(x + stepX, z + stepZ);
                    if (walledBlocks.has(block)) continue;
                    if (!isUnderBridge(x + stepX, z + stepZ))
                        open.push(`${block} at [${x + stepX}, ${z + stepZ}]`);
                }
            }
        });
        expect(open).toEqual([]);
    });

    it("hides no lane and no door behind a treetop from the play camera", () => {
        const hidden: string[] = [];
        const trees = readTrees();
        mine.cells.forEach((line, row) => {
            for (let column = 0; column < line.length; column += 1) {
                const x = column - line.length / 2 + 0.5;
                const z = row - mine.cells.length / 2 + 0.5;
                const { block, height } = readCell(x, z);
                if (!laneBlocks.has(block)) continue;
                for (const tree of trees)
                    if (isUnderCrown(tree, x, z, height * stepMetres))
                        hidden.push(`a lane at [${x}, ${z}] by ${tree.name}`);
            }
        });
        for (const [door, x, z] of readDoors())
            for (const tree of trees)
                if (
                    isUnderCrown(tree, x, z, readCell(x, z).height * stepMetres)
                )
                    hidden.push(`${door} by ${tree.name}`);
        expect(hidden).toEqual([]);
    });

    it("stands each work spot where a miner reaches it on worked ground", () => {
        const spots = readWorkSpots();
        expect(spots.length).toBeGreaterThanOrEqual(6);
        const unreached: string[] = [];
        for (const [name, x, z] of spots) {
            const stand = readCell(x, z + 1);
            if (stand.block !== "dirt")
                unreached.push(`${name}: ${stand.block}`);
        }
        expect(unreached).toEqual([]);
    });

    //  A prop placed by two coordinates stands on its cell's height, so a
    //  quarry stone on the rim would float over the floor a miner works.
    it("stands each seam and quarry boulder on its cell's floor, at its height", () => {
        const off = [...mineSeams, ...mineQuarry]
            .map(({ position: [x, y, z], seed }) => ({
                seed,
                y,
                cell: readCell(x, z),
            }))
            .filter(
                ({ y, cell }) =>
                    cell.block !== "dirt" || cell.height * stepMetres !== y,
            )
            .map(({ seed, cell }) => `${seed}: ${cell.block}`);
        expect(off).toEqual([]);
    });

    it("walks from the arrival to every mouth, door and work spot", () => {
        const reached = readReach(minePlaces.roadArrival);
        const targets: [string, number, number][] = readDoors();
        for (const [name, x, z] of readWorkSpots())
            targets.push([name, x, z + 1]);
        const unreached = targets
            .filter(([, x, z]) => !reached.has(cellKey(x, z)))
            .map(([name]) => name);
        expect(unreached).toEqual([]);
    });

    //  The walked ground stays sized to what stands on it, about half a
    //  first layout's 795 cells.
    it("walks no more ground than the cut in half leaves", () => {
        expect(readReach(minePlaces.roadArrival).size).toBeLessThanOrEqual(560);
    });

    it("stands no building over a lane", () => {
        const over: string[] = [];
        for (const house of houses)
            for (let x = house.west + 0.5; x < house.east; x += 1)
                for (let z = house.north + 0.5; z < house.south; z += 1)
                    if (laneBlocks.has(readCell(x, z).block))
                        over.push(`${house.name} at [${x}, ${z}]`);
        expect(over).toEqual([]);
    });

    it("hides no lane and no door behind a roof from the play camera", () => {
        const hidden: string[] = [];
        for (const house of houses) {
            const { roof } = house;
            const reach = hiddenMetres * house.stories;
            const isHidden = (x: number, z: number) =>
                x > roof.west &&
                x < roof.east &&
                z < roof.north &&
                z > roof.north - reach;
            for (
                let x = Math.ceil(roof.west - 0.5) + 0.5;
                x < roof.east;
                x += 1
            )
                for (let z = roof.north - 0.5; z > roof.north - reach; z -= 1)
                    if (laneBlocks.has(readCell(x, z).block))
                        hidden.push(`a lane at [${x}, ${z}] by ${house.name}`);
            for (const [door, x, z] of readDoors())
                if (isHidden(x, z)) hidden.push(`${door} by ${house.name}`);
        }
        expect(hidden).toEqual([]);
    });
});
