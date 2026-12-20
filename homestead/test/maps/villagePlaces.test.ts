// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readSpotRules } from "../../src/farm/gathering";
import {
    GatherableKind,
    TreeSpecies,
    treeProportions,
} from "../../src/kits/diorama-village";
import { houseRules, VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import { FarmMap } from "../../src/farm/maps";
import { farmCameraPitch } from "../../src/farm/prompt";
import { placeGate } from "../../src/farm/RoadGate";
import { villagePlaces, villageStand } from "../../src/maps/villagePlaces";
import { measureToSegment } from "../farm/groundSegment";
import village from "../../src/maps/village.json";

//  The village's coded places against the ground village.json lays, so a
//  layout change that leaves a piece in the brook or off its ground fails
//  here rather than in play.

/** The block under the ground point x metres east and z south of the
 *  village's middle. */
function readBlock(x: number, z: number) {
    const rows = village.cells;
    const row = rows[Math.floor(z + rows.length / 2)];
    const character = row?.[Math.floor(x + (row?.length ?? 0) / 2)];
    const legend: Record<string, string> = village.legend;
    return character === undefined ? "off the map" : legend[character];
}

/** Every block under a rectangle `width` by `depth` metres round
 *  (x, z), sampled at each cell it covers. */
function readBlocksUnder(
    [x, , z]: readonly number[],
    { width, depth }: { width: number; depth: number },
) {
    const blocks = new Set<string | undefined>();
    for (let east = -width / 2; east <= width / 2; east += 0.5)
        for (let south = -depth / 2; south <= depth / 2; south += 0.5)
            blocks.add(readBlock((x ?? 0) + east, (z ?? 0) + south));
    return blocks;
}

describe("the village's coded places", () => {
    it("lays each open plot on dirt", () => {
        for (const { position } of villagePlaces.plots)
            expect(readBlocksUnder(position, { width: 7, depth: 5 })).toEqual(
                new Set(["dirt"]),
            );
    });

    it("lays the locked plots on their own ground", () => {
        expect(
            readBlocksUnder(villagePlaces.stony, { width: 7, depth: 5 }),
        ).toEqual(new Set(["stony"]));
        expect(
            readBlocksUnder(villagePlaces.woods, { width: 7, depth: 5 }),
        ).toEqual(new Set(["forestFloor"]));
        expect(
            readBlocksUnder(villagePlaces.woodlot, { width: 7, depth: 5 }),
        ).toEqual(new Set(["grove"]));
    });

    it("stands every house and crate, and the road's ends, on ground a character walks", () => {
        //  Not the brook, not its blocked bank, and nothing off the map or
        //  of no block the legend names.
        const walkable = new Set([
            "grass",
            "meadow",
            "dirt",
            "cobblestone",
            "grove",
            "forestFloor",
            "stony",
        ]);
        const places = [
            ...Object.values(houseRules).map((rules) => ({
                position: rules.position,
                size: rules,
            })),
            ...[
                ...Object.values(villagePlaces.crates),
                villagePlaces.road,
                villagePlaces.roadArrival,
                villagePlaces.harbourRoad,
                villagePlaces.harbourRoadArrival,
                villagePlaces.harbourMerchant,
                villagePlaces.harbourOrder,
            ].map((position) => ({
                position,
                size: { width: 1, depth: 1 },
            })),
        ];
        for (const { position, size } of places)
            for (const block of readBlocksUnder(position, size))
                expect(walkable.has(block ?? "")).toBe(true);
    });

    it("cobbles the cart road from the north edge over the cart bridge to the square", () => {
        //  The road's two columns either side of x = 0, but the brook under
        //  the cart bridge. Every other lane stays dirt.
        const [, bridgeNorth = 0] = village.props["cart-bridge"].position;
        const [, bridgeSouth = 0] = village.props["cart-bridge"].end;
        const blocks = new Set<string | undefined>();
        for (let z = -27.5; z < 0; z += 1)
            for (const x of [-0.5, 0.5])
                if (z < bridgeNorth || z > bridgeSouth)
                    blocks.add(readBlock(x, z));
        expect(blocks).toEqual(new Set(["cobblestone"]));
    });

    it("stands no tree on the camera's line to the bakery's front, or to Merrow and the gate south of him", () => {
        //  A tree h metres tall hides the ground up to h / tan(pitch)
        //  behind it across its crown, so none stands that near south of
        //  the bakery's front, Merrow or the road's gate.
        const crownHalfWidth = 2.5;
        const slope = Math.tan((farmCameraPitch * Math.PI) / 180);
        const front = [
            villagePlaces.bakery,
            villagePlaces.larder,
            villagePlaces.crates.bakery,
            villagePlaces.harbourMerchant,
            placeGate(FarmMap.Village, FarmMap.Harbour).middle,
        ];
        const hiding: string[] = [];
        for (const [name, prop] of Object.entries(village.props)) {
            if (prop.kind !== "tree") continue;
            const fields: Record<string, unknown> =
                "fields" in prop ? prop.fields : {};
            const height = Number(fields.height ?? 6);
            const [treeX = 0, treeZ = 0] = prop.position;
            for (const [x, , z] of front) {
                const behind = treeZ - z;
                if (
                    Math.abs(treeX - x) < crownHalfWidth &&
                    behind > 0 &&
                    behind < height / slope
                )
                    hiding.push(`${name} before [${x}, ${z}]`);
            }
        }
        expect(hiding).toEqual([]);
    });

    it("stands the village's oaks and boulders on open ground, a walk clear of every plot and house", () => {
        //  A boulder stands 1.7 m across, so a source's middle keeps its
        //  own half and a walk of 1.5 m past it clear of a plot's or a
        //  house's edge.
        const clearance = 0.85 + 1.5;
        const open = new Set(["grass", "meadow", "forestFloor"]);
        //  The fields' hedges run along the plots' lanes, and a source
        //  behind one stands out of the lane's reach.
        const fences = Object.values(village.props).flatMap((prop) =>
            prop.kind === "fence" && "end" in prop
                ? [{ from: prop.position, to: prop.end }]
                : [],
        );
        const blocks = [
            ...[
                ...villagePlaces.plots.map(({ position }) => position),
                villagePlaces.stony,
                villagePlaces.woods,
            ].map((position) => ({ position, width: 7, depth: 5 })),
            ...Object.values(houseRules),
        ];
        for (const { position } of villageStand) {
            for (const block of readBlocksUnder(position, {
                width: 1,
                depth: 1,
            }))
                expect(open.has(block ?? "")).toBe(true);
            for (const { position: at, width, depth } of blocks) {
                const east = Math.abs(position[0] - at[0]) - width / 2;
                const south = Math.abs(position[2] - at[2]) - depth / 2;
                expect(Math.max(east, south)).toBeGreaterThan(clearance);
            }
            for (const { from, to } of fences)
                expect(
                    measureToSegment(
                        { x: position[0], z: position[2] },
                        { x: from[0] ?? 0, z: from[1] ?? 0 },
                        { x: to[0] ?? 0, z: to[1] ?? 0 },
                    ),
                ).toBeGreaterThan(clearance);
        }
    });

    it("stands no oak of the village's stand where its crown hides a plot or the road's arrival", () => {
        //  An oak about 6 m tall hides the ground up to 6 / tan(pitch)
        //  north of it, across its crown, as the bakery's check reads.
        const crownHalfWidth = 2.5;
        const reach = 6 / Math.tan((farmCameraPitch * Math.PI) / 180);
        const seen = [
            ...villagePlaces.plots.map(({ position }) => ({
                position,
                width: 7,
                depth: 5,
            })),
            { position: villagePlaces.roadArrival, width: 1, depth: 1 },
        ];
        for (const {
            kind,
            position: [x, , z],
        } of villageStand) {
            if (kind !== GatherableKind.Tree) continue;
            for (const {
                position: [seenX, , seenZ],
                width,
                depth,
            } of seen) {
                const isAcross =
                    Math.abs(seenX - x) < crownHalfWidth + width / 2;
                const isBehind =
                    seenZ - depth / 2 < z && seenZ + depth / 2 > z - reach;
                expect(isAcross && isBehind).toBe(false);
            }
        }
    });

    it("stands no tree where its crown hides a source of the village's stand", () => {
        //  A crown hides the ground up to height / tan(pitch) north of it,
        //  so a source's foot, a boulder whole and the player striking it
        //  read from the camera. Its half-width is the kit's: an oak's crown 0.22 of its
        //  height and a birch's 0.12, each with half a 2.5 m card past it,
        //  and a pine's lowest tier 0.17 of its height.
        const slope = Math.tan((farmCameraPitch * Math.PI) / 180);
        const sourceHalfWidth = 0.85;
        const hiding: string[] = [];
        for (const [name, prop] of Object.entries(village.props)) {
            if (prop.kind !== "tree") continue;
            const fields: Record<string, unknown> =
                "fields" in prop ? prop.fields : {};
            //  The kit's default height and its six in a hundred by seed.
            const height = Number(fields.height ?? 4.5) * 1.06;
            const species = fields.species ?? TreeSpecies.Oak;
            const halfWidth =
                species === TreeSpecies.Pine
                    ? 0.17 * height
                    : (species === TreeSpecies.Birch ? 0.12 : 0.22) * height +
                      treeProportions.cardSize / 2;
            const [treeX = 0, treeZ = 0] = prop.position;
            for (const {
                position: [x, , z],
            } of villageStand) {
                const behind = treeZ - z;
                if (
                    Math.abs(treeX - x) < halfWidth + sourceHalfWidth &&
                    behind > 0 &&
                    behind < height / slope
                )
                    hiding.push(`${name} before [${x}, ${z}]`);
            }
        }
        expect(hiding).toEqual([]);
    });

    it("stands no haystack where it hides a source of the village's stand", () => {
        //  A group of stacks about 3 m tall and 3.6 m across hides the
        //  ground up to 3 / tan(pitch) north of it, so a source just behind
        //  one is struck out of sight.
        const haystackHalfWidth = 1.8;
        const reach = 3 / Math.tan((farmCameraPitch * Math.PI) / 180);
        const hiding: string[] = [];
        for (const [name, prop] of Object.entries(village.props)) {
            if (prop.kind !== "haystack") continue;
            const [hayX = 0, hayZ = 0] = prop.position;
            for (const {
                position: [x, , z],
            } of villageStand) {
                const behind = hayZ - z;
                if (
                    Math.abs(hayX - x) < haystackHalfWidth + 0.85 &&
                    behind > 0 &&
                    behind < reach + haystackHalfWidth
                )
                    hiding.push(`${name} before [${x}, ${z}]`);
            }
        }
        expect(hiding).toEqual([]);
    });
});

describe("the village's own wood and stone", () => {
    it("meets the farmhand house's wood and stone in one round of the village's stand, at its least", () => {
        const least: Record<string, number> = {};
        for (const spot of villageStand) {
            const rules = readSpotRules(spot);
            if (rules.rolled) continue;
            const { item, min } = rules.gives;
            least[item] = (least[item] ?? 0) + min;
        }
        const { items } = houseRules[VillageHouse.Farmhand].cost;
        expect(least[FarmItem.Wood]).toBeGreaterThanOrEqual(
            items[FarmItem.Wood] ?? 0,
        );
        expect(least[FarmItem.Stone]).toBeGreaterThanOrEqual(
            items[FarmItem.Stone] ?? 0,
        );
    });
});
