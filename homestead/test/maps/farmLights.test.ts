// @vitest-environment node
import { describe, expect, it } from "vitest";
import { farmAreas } from "../../src/farm/areas";
import { gatherableSpots } from "../../src/farm/gathering";
import { FarmMap, requireRoad } from "../../src/farm/maps";
import { listTravelArches } from "../../src/farm/TravelArches";
import farm from "../../src/maps/homestead.json";

//  The farm's lampposts as homestead.json stands them, so each fight has a
//  pool of lamplight near it at night and the glade road's arrival is lit,
//  with no lamp on a fight's floor, a road or a plot.

/** A place on the ground, x then z. */
type GroundPoint = readonly [number, number];

/** Metres a lamp stands at least from an enemy's spot, off its fight. */
const enemyClearance = 4;
/** Metres an enemy stands at most from its nearest lamp. */
const enemyReach = 8;
/** Metres the glade road's arrival stands at most from a lamp. */
const arrivalReach = 4;
/** Metres a lamp's post stands at least from a road or plot cell. */
const groundClearance = 0.4;
/** Metres a lamp stands at least from another prop or a gatherable. */
const propClearance = 1.5;
/** The blocks a road or a plot lays, which no lamp stands on. */
const keptBlocks = new Set(["dirt", "cobblestone", "fallow"]);
/** The stall's and the plot's lamps stand on the edge of the ground they
 *  light: the stall's path's end beside its counter, and the meadow
 *  patch's corner by the path. */
const edgeLamps = new Set(["stall-lamp", "plot-lamp"]);

const readGround = (position: readonly number[]): GroundPoint => [
    position[0] ?? 0,
    position.at(-1) ?? 0,
];

const props = Object.entries(farm.props).map(([name, prop]) => ({
    name,
    kind: prop.kind,
    at: readGround(prop.position),
    end: "end" in prop ? readGround(prop.end) : undefined,
}));
const lamps = props.filter(({ kind }) => kind === "lamppost");
const enemies = Object.values(farmAreas).flatMap(({ enemies }) =>
    enemies.map(({ id, position }) => ({ id, at: readGround(position) })),
);

const measure = ([ax, az]: GroundPoint, [bx, bz]: GroundPoint) =>
    Math.hypot(ax - bx, az - bz);

/** Metres from `point` to the segment from `start` to `end`. */
function measureToSegment(
    point: GroundPoint,
    start: GroundPoint,
    end: GroundPoint,
) {
    const across = end[0] - start[0];
    const along = end[1] - start[1];
    const length = across * across + along * along;
    const share =
        length === 0
            ? 0
            : Math.min(
                  1,
                  Math.max(
                      0,
                      ((point[0] - start[0]) * across +
                          (point[1] - start[1]) * along) /
                          length,
                  ),
              );
    return measure(point, [
        start[0] + across * share,
        start[1] + along * share,
    ]);
}

/** Metres from `point` to the nearest road or plot cell's square. */
function measureToKeptGround([x, z]: GroundPoint) {
    const depth = farm.cells.length;
    const width = farm.cells[0]?.length ?? 0;
    const legend: Record<string, string> = farm.legend;
    let nearest = Infinity;
    farm.cells.forEach((row, rowIndex) => {
        for (let column = 0; column < row.length; column++) {
            if (!keptBlocks.has(legend[row[column] ?? ""] ?? "")) continue;
            const west = column - width / 2;
            const north = rowIndex - depth / 2;
            const dx = Math.max(west - x, 0, x - (west + 1));
            const dz = Math.max(north - z, 0, z - (north + 1));
            nearest = Math.min(nearest, Math.hypot(dx, dz));
        }
    });
    return nearest;
}

/** Where each lamp lights from: the lampposts, and each arch over a road
 *  out, whose two lanterns hang either side of its middle. */
const lights = [
    ...lamps.map(({ at }) => at),
    ...listTravelArches(FarmMap.Farm).map(({ placement }) =>
        readGround(placement.middle),
    ),
];

const measureToNearestLamp = (point: GroundPoint) =>
    Math.min(...lights.map((at) => measure(point, at)));

describe("the farm's lampposts", () => {
    it("stand a lamp within reach of every enemy", () => {
        for (const { id, at } of enemies)
            expect(measureToNearestLamp(at), id).toBeLessThanOrEqual(
                enemyReach,
            );
    });

    it("light the glade road's arrival", () => {
        const { position } = requireRoad(FarmMap.Farm, FarmMap.Glade).end;
        expect(measureToNearestLamp(readGround(position))).toBeLessThanOrEqual(
            arrivalReach,
        );
    });

    it("stand no lamp on a fight's floor", () => {
        for (const lamp of lamps)
            for (const { id, at } of enemies)
                expect(
                    measure(lamp.at, at),
                    `${lamp.name} by ${id}`,
                ).toBeGreaterThanOrEqual(enemyClearance);
    });

    it("stand no lamp on a road or a plot", () => {
        for (const { name, at } of lamps)
            if (!edgeLamps.has(name))
                expect(measureToKeptGround(at), name).toBeGreaterThanOrEqual(
                    groundClearance,
                );
    });

    it("stand each lamp clear of the farm's other pieces", () => {
        const others = [
            ...props.filter(({ kind }) => kind !== "particle-area"),
            ...gatherableSpots.map(({ kind, position }) => ({
                name: kind,
                at: readGround(position),
                end: undefined,
            })),
        ];
        for (const lamp of lamps)
            for (const other of others) {
                if (other.name === lamp.name) continue;
                const distance = other.end
                    ? measureToSegment(lamp.at, other.at, other.end)
                    : measure(lamp.at, other.at);
                expect(
                    distance,
                    `${lamp.name} by ${other.name}`,
                ).toBeGreaterThanOrEqual(propClearance);
            }
    });
});
