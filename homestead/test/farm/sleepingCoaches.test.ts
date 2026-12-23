// @vitest-environment node
import { ShapeType } from "@spawnite/engine";
import { Box3, Euler, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { coachSeat, shapeCoach } from "../../src/kits/diorama-village";
import {
    FarmMap,
    readRoadInward,
    roads,
    walkedReaches,
} from "../../src/farm/maps";
import { gateLength } from "../../src/farm/RoadGate";
import { roadRadius } from "../../src/farm/Road";
import { farmAreas } from "../../src/farm/areas";
import { swings } from "../../src/combat/swordplay";
import { mountSpeed } from "../../src/farm/farmer";
import { coachTossFrames } from "../../src/farm/horseSheets";
import harbour from "../../src/maps/harbour.json";
import glade from "../../src/maps/glade.json";
import mine from "../../src/maps/mine.json";
import village from "../../src/maps/village.json";
import { gladeWoods } from "../../src/maps/gladeWoods";
import homestead from "../../src/maps/homestead.json";
import horseFile from "@spawnite/assets/sprites/mounts/mount-horse.json";
import driverFile from "@spawnite/assets/sprites/characters/character-coach-driver.json";
import {
    buildCoachCollider,
    characterReach,
    CoachStance,
    coachStanceTurns,
    driverTiming,
    DriverMood,
    isCoachGroundClear,
    listCoaches,
    measureWakeDistance,
    startDriver,
    stepDriver,
    type DriverState,
    type PlacedCoach,
} from "../../src/farm/SleepingCoaches";

/** A sheet's frames by name and its tags, as the files hold them. */
interface SheetData {
    frames: Record<string, { duration: number }>;
    meta: { frameTags: { name: string; from: number; to: number }[] };
}

/** The frames of `data`'s tag `name`, in order. */
function readTagFrames(data: SheetData, name: string): string[] {
    const tag = data.meta.frameTags.find((each) => each.name === name);
    if (!tag) throw new Error(`no tag ${name}`);
    return Object.keys(data.frames).slice(tag.from, tag.to + 1);
}

/** The seconds `names`'s frames of `data` hold for, one after another. */
const sumSeconds = (data: SheetData, names: readonly string[]) =>
    names.reduce((sum, name) => sum + data.frames[name].duration, 0) / 1000;

const horseData: SheetData = horseFile;
const driverData: SheetData = driverFile;

/** A map file's ground: its cells' letters, what each letter is, the
 *  heights of its cells and its props. */
interface MapFile {
    cells: string[];
    legend: Record<string, unknown>;
    heights: string[];
    props: Record<string, { kind?: string; position: number[] }>;
}

/** The map files of the maps a coach stands on. */
const mapFiles: Partial<Record<FarmMap, MapFile>> = {
    [FarmMap.Farm]: homestead,
    [FarmMap.Harbour]: harbour,
    [FarmMap.Glade]: glade,
    [FarmMap.Village]: village,
    [FarmMap.Mine]: mine,
};

/** The ground `coach` covers on the map, x and z. */
function measureFootprint({ footprint: { center, size } }: PlacedCoach) {
    const [x, z] = center;
    return {
        west: x - size[0] / 2,
        east: x + size[0] / 2,
        north: z - size[1] / 2,
        south: z + size[1] / 2,
    };
}

//  The farm's road south, the harbour's road west and the glade's road
//  north, where a coach stands side on beside the way out, and the
//  village's and the mine's south roads, where one stands nose down.
/** Whether a coach waits at `road`. */
const isCoached = ({ from, to }: (typeof roads)[number]) =>
    (from === FarmMap.Farm && to === FarmMap.Village) ||
    (from === FarmMap.Harbour && to === FarmMap.Village) ||
    (from === FarmMap.Glade && to === FarmMap.Farm) ||
    (from === FarmMap.Village && to === FarmMap.Harbour) ||
    (from === FarmMap.Mine && to === FarmMap.Harbour);

/** The trunks of `file`'s trees, x and z. */
const listTrunks = ({ props }: MapFile) =>
    Object.values(props).flatMap(({ kind, position }) =>
        kind === "tree"
            ? [{ x: position[0], z: position[position.length - 1] }]
            : [],
    );

/** The heights of the cells under `coach` on `file`, half a metre a
 *  step, each once: one, the coach's own, when its wheels and the horse's
 *  hooves all stand on the ground. A cell off the map reads as none. */
function listGroundSteps(coach: PlacedCoach, { heights }: MapFile) {
    const { west, east, north, south } = measureFootprint(coach);
    const rows = heights.length;
    const columns = heights[0].length;
    const steps = new Set<number>();
    for (let z = Math.floor(north); z < south; z += 1)
        for (let x = Math.floor(west); x < east; x += 1)
            steps.add(Number(heights[z + rows / 2]?.[x + columns / 2]));
    return [...steps];
}

/** The trunks within half a metre of `coach`'s ground, a trunk and a
 *  little of its crown's foot. */
function listTrunksUnder(
    coach: PlacedCoach,
    trunks: readonly { x: number; z: number }[],
) {
    const { west, east, north, south } = measureFootprint(coach);
    return trunks.filter(
        ({ x, z }) =>
            x > west - 0.5 &&
            x < east + 0.5 &&
            z > north - 0.5 &&
            z < south + 0.5,
    );
}

describe("the sleeping coaches", () => {
    it("stand at the farm's, the village's and the mine's roads south, the harbour's road west and the glade's road north, and at no other", () => {
        for (const road of roads) {
            const coaches = listCoaches(road.from).filter(
                ({ to }) => to === road.to,
            );
            expect(coaches, `${road.from} to ${road.to}`).toHaveLength(
                isCoached(road) ? 1 : 0,
            );
        }
    });

    it("park beside the path, never on the road", () => {
        for (const road of roads.filter(isCoached)) {
            const [coach] = listCoaches(road.from).filter(
                ({ to }) => to === road.to,
            );
            const { west, east, north, south } = measureFootprint(coach);
            const [roadX, , roadZ] = road.position;
            const [inX, inZ] = readRoadInward(road);
            const length = 1;
            //  Each corner's metres in from the road's end and across its
            //  line.
            const corners = [
                [west, north],
                [west, south],
                [east, north],
                [east, south],
            ].map(([x, z]) => ({
                along: ((x - roadX) * inX + (z - roadZ) * inZ) / length,
                across: ((x - roadX) * -inZ + (z - roadZ) * inX) / length,
            }));
            const name = `${road.from} to ${road.to}`;
            //  Wholly to one side, clear of the gate's and the path's width.
            const sides = new Set(
                corners.map(({ across }) => Math.sign(across)),
            );
            expect(sides.size, name).toBe(1);
            for (const { across } of corners)
                expect(Math.abs(across), name).toBeGreaterThanOrEqual(
                    gateLength / 2 + 0.4,
                );
        }
    });

    it("draw each rig and its collider on the ground the placement tests read", () => {
        //  A few centimetres for the wheels' and the shafts' rounding.
        const slack = 0.05;
        for (const road of roads.filter(isCoached)) {
            const [coach] = listCoaches(road.from).filter(
                ({ to }) => to === road.to,
            );
            const name = `${road.from} to ${road.to}`;
            const { rotation, scale } = coachStanceTurns[coach.stance];
            //  The model as its group stands it on the map, the turn and
            //  the mirror in three.js's own order.
            const placed = new Matrix4().compose(
                new Vector3(...coach.position),
                new Quaternion().setFromEuler(new Euler(...rotation)),
                new Vector3(...scale),
            );
            const drawn = new Box3();
            for (const { geometry } of shapeCoach(coach.look)) {
                geometry.computeBoundingBox();
                const bounds = geometry.boundingBox;
                if (bounds) drawn.union(bounds.clone().applyMatrix4(placed));
            }
            const { west, east, north, south } = measureFootprint(coach);
            expect(drawn.min.x, name).toBeGreaterThanOrEqual(west - slack);
            expect(drawn.max.x, name).toBeLessThanOrEqual(east + slack);
            expect(drawn.min.z, name).toBeGreaterThanOrEqual(north - slack);
            expect(drawn.max.z, name).toBeLessThanOrEqual(south + slack);
            const [collider] = buildCoachCollider(coach);
            const { shape } = collider;
            if (shape?.type !== ShapeType.Box)
                throw new Error(`${name}: the collider is no box`);
            const [offsetX, , offsetZ] = collider.offset ?? [0, 0, 0];
            const [sizeX, , sizeZ] = shape.size;
            expect(coach.position[0] + offsetX - sizeX / 2, name).toBeCloseTo(
                west,
            );
            expect(coach.position[0] + offsetX + sizeX / 2, name).toBeCloseTo(
                east,
            );
            expect(coach.position[2] + offsetZ - sizeZ / 2, name).toBeCloseTo(
                north,
            );
            expect(coach.position[2] + offsetZ + sizeZ / 2, name).toBeCloseTo(
                south,
            );
        }
    });

    it("stand on no path, and leave a character room down the middle of each", () => {
        for (const road of roads.filter(isCoached)) {
            const [coach] = listCoaches(road.from).filter(
                ({ to }) => to === road.to,
            );
            const file = mapFiles[road.from];
            if (!file) throw new Error(`no map file for ${road.from}`);
            const { cells, legend } = file;
            const rows = cells.length;
            const columns = cells[0].length;
            const { west, east, north, south } = measureFootprint(coach);
            const paths: string[] = [];
            cells.forEach((line, row) =>
                line.split("").forEach((letter, column) => {
                    const ground = legend[letter];
                    if (ground !== "dirt" && ground !== "cobblestone") return;
                    //  A cell is a metre square, the map centred on 0, 0.
                    const x = column - columns / 2;
                    const z = row - rows / 2;
                    //  The coach on any of the cell, or a walker down its
                    //  middle touching the coach.
                    const isOnCell =
                        x + 1 > west && x < east && z + 1 > north && z < south;
                    const isAtMiddle =
                        x + 0.5 > west - characterReach &&
                        x + 0.5 < east + characterReach &&
                        z + 0.5 > north - characterReach &&
                        z + 0.5 < south + characterReach;
                    if (isOnCell || isAtMiddle)
                        paths.push(`${ground} at ${x}, ${z}`);
                }),
            );
            expect(paths, `${road.from} to ${road.to}`).toEqual([]);
        }
    });

    it("wait outside the farm's south fence, wholly past its rails", () => {
        const [coach] = listCoaches(FarmMap.Farm);
        const fences = Object.entries(homestead.props).flatMap(
            ([name, prop]) =>
                name.startsWith("south-fence") && "end" in prop
                    ? [prop.position[1], prop.end[1]]
                    : [],
        );
        expect(fences.length).toBeGreaterThan(0);
        const { north } = measureFootprint(coach);
        //  The rails' thickness and a post's.
        expect(north).toBeGreaterThan(Math.max(...fences) + 0.3);
    });

    it("wait on the glade past its walked ground, clear of every trunk", () => {
        const [coach] = listCoaches(FarmMap.Glade);
        const { south } = measureFootprint(coach);
        const reach = walkedReaches[FarmMap.Glade];
        if (!reach) throw new Error("the glade has no walked reach");
        //  Wholly north of the ring a character stops at, capsule and all,
        //  so it blocks no place a player walks or a save loads.
        expect(south).toBeLessThan(-reach.z - characterReach);
        expect(listGroundSteps(coach, glade)).toEqual([
            coach.position[1] / 0.5,
        ]);
        const trunks = [
            ...listTrunks(glade),
            //  A wood's tree is [x, z] or [x, y, z].
            ...gladeWoods.map(({ position }) => ({
                x: position[0],
                z: position[position.length - 1],
            })),
        ];
        expect(listTrunksUnder(coach, trunks)).toEqual([]);
    });

    it("stand nose down at the village's and the mine's roads south, on level ground clear of every trunk", () => {
        for (const map of [FarmMap.Village, FarmMap.Mine]) {
            const [coach] = listCoaches(map);
            expect(coach.stance, map).not.toBe(CoachStance.SideOn);
            const file = mapFiles[map];
            if (!file) throw new Error(`no map file for ${map}`);
            expect(listTrunksUnder(coach, listTrunks(file)), map).toEqual([]);
            expect(listGroundSteps(coach, file), map).toEqual([
                coach.position[1] / 0.5,
            ]);
        }
    });

    it("stand on the harbour's ground only once nobody stands on it", () => {
        const [coach] = listCoaches(FarmMap.Harbour);
        const { west, east, north, south } = measureFootprint(coach);
        const middle = { x: (west + east) / 2, z: (north + south) / 2 };
        expect(isCoachGroundClear(coach, [])).toBe(true);
        expect(isCoachGroundClear(coach, [middle])).toBe(false);
        //  The capsule's edge over the footprint's, its middle outside.
        expect(
            isCoachGroundClear(coach, [
                { x: middle.x, z: south + characterReach - 0.05 },
            ]),
        ).toBe(false);
        expect(
            isCoachGroundClear(coach, [
                { x: east + characterReach + 0.05, z: middle.z },
            ]),
        ).toBe(true);
    });

    it("stand on the farm where no monster fights within a sword's reach of them", () => {
        //  The farmer's longest cut, from the farmer's middle.
        const reach = Math.max(...swings.map((swing) => swing.reach));
        for (const coach of listCoaches(FarmMap.Farm)) {
            const { west, east, north, south } = measureFootprint(coach);
            for (const [area, { enemies }] of Object.entries(farmAreas))
                for (const { id, position } of enemies) {
                    const [x, , z] = position;
                    const isNear =
                        x > west - reach &&
                        x < east + reach &&
                        z > north - reach &&
                        z < south + reach;
                    expect(isNear, `${area} ${id}`).toBe(false);
                }
        }
    });

    describe("the driver", () => {
        const asleep: DriverState = startDriver({
            isArrivedByRoad: false,
            seconds: 0,
        });
        const far = driverTiming.wakeDistance + 5;
        const near = driverTiming.wakeDistance - 0.5;

        it("sleeps on while the player is far", () => {
            expect(asleep.mood).toBe(DriverMood.Asleep);
            expect(
                stepDriver(asleep, {
                    distance: far,
                    isRoadOpen: true,
                    seconds: 3,
                }).mood,
            ).toBe(DriverMood.Asleep);
        });

        it("wakes for a player at the bench, far from the road's end", () => {
            const [coach] = listCoaches(FarmMap.Harbour);
            const [seatX] = coachSeat;
            const { south } = measureFootprint(coach);
            //  Beside the bench, the capsule against the coach's side.
            const bench = {
                x: coach.position[0] + seatX,
                z: south + characterReach,
            };
            const [roadX, , roadZ] = coach.road.position;
            expect(
                Math.hypot(bench.x - roadX, bench.z - roadZ),
            ).toBeGreaterThan(driverTiming.wakeDistance);
            expect(
                stepDriver(asleep, {
                    distance: measureWakeDistance(coach, bench),
                    isRoadOpen: true,
                    seconds: 3,
                }).mood,
            ).toBe(DriverMood.Waking);
        });

        it("tosses the horse's head and lands the hat before a rider reaches the road's trigger", () => {
            //  A rider straight down the road, the fastest a player comes.
            const secondsToTrigger =
                (driverTiming.wakeDistance - roadRadius) / mountSpeed;
            const hatLanded = sumSeconds(
                driverData,
                readTagFrames(driverData, "jolt-left"),
            );
            expect(secondsToTrigger).toBeGreaterThan(hatLanded);
            expect(driverTiming.joltSeconds).toBeGreaterThanOrEqual(hatLanded);
            for (const frames of Object.values(coachTossFrames)) {
                //  The toss's peak is its longest-held frame.
                const durations = frames.map(
                    (name) => horseData.frames[name].duration,
                );
                const peak = durations.indexOf(Math.max(...durations));
                const tossPeak = sumSeconds(horseData, frames.slice(0, peak));
                expect(secondsToTrigger).toBeGreaterThan(tossPeak);
                //  Neither clip is cut off where the player stops to watch.
                expect(driverTiming.joltSeconds).toBeGreaterThanOrEqual(
                    sumSeconds(horseData, frames),
                );
            }
        });

        it("sleeps on while the road is shut, however near the player", () => {
            expect(
                stepDriver(asleep, {
                    distance: 0,
                    isRoadOpen: false,
                    seconds: 3,
                }).mood,
            ).toBe(DriverMood.Asleep);
        });

        it("jolts awake as the player nears an open road, before its trigger takes them", () => {
            const waking = stepDriver(asleep, {
                distance: near,
                isRoadOpen: true,
                seconds: 3,
            });
            expect(waking).toEqual({
                mood: DriverMood.Waking,
                sinceSeconds: 3,
            });
            expect(
                stepDriver(waking, {
                    distance: near,
                    isRoadOpen: true,
                    seconds: 3 + driverTiming.joltSeconds - 0.01,
                }).mood,
            ).toBe(DriverMood.Waking);
            expect(
                stepDriver(waking, {
                    distance: near,
                    isRoadOpen: true,
                    seconds: 3 + driverTiming.joltSeconds + 0.01,
                }).mood,
            ).toBe(DriverMood.Awake);
        });

        it("nods off again a while after the player walks away", () => {
            let state: DriverState = {
                mood: DriverMood.Awake,
                sinceSeconds: 10,
            };
            state = stepDriver(state, {
                distance: far,
                isRoadOpen: true,
                seconds: 11,
            });
            expect(state.mood).toBe(DriverMood.Awake);
            state = stepDriver(state, {
                distance: far,
                isRoadOpen: true,
                seconds: 11 + driverTiming.dozeSeconds,
            });
            expect(state.mood).toBe(DriverMood.Asleep);
        });

        it("stays awake while the player lingers near", () => {
            let state: DriverState = {
                mood: DriverMood.Awake,
                sinceSeconds: 0,
            };
            for (let seconds = 1; seconds < 60; seconds += 1)
                state = stepDriver(state, {
                    distance: near,
                    isRoadOpen: true,
                    seconds,
                });
            expect(state.mood).toBe(DriverMood.Awake);
        });

        it("is already awake for a player who arrives by its road", () => {
            expect(startDriver({ isArrivedByRoad: true, seconds: 4 })).toEqual({
                mood: DriverMood.Awake,
                sinceSeconds: 4,
            });
        });
    });
});
