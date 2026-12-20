// @vitest-environment node
import { afterAll, expect, vi } from "vitest";
import { requireAuthority, spawn } from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { gameValley } from "../../src/lantern/valley";
import { pineFortSides } from "../../src/pine/fortLayout";
import {
    readNearestOpenRoad,
    readPineRise,
    readPineRiseFor,
} from "../../src/pine/locations";
import { pineRoadOrder } from "../../src/pine/rules";

vi.hoisted(() => vi.stubEnv("SCENE_GAME_MAP", "valley"));
afterAll(() => vi.unstubAllEnvs());

/** Radians between two bearings, the short way round. */
const between = (a: number, b: number) =>
    Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** A defender felled 30 m down each road, for 1 to 4 open roads: the road
 *  they should rise on, the nearest open one by bearing. */
const cases = [1, 2, 3, 4].flatMap((lanes) => {
    const open: number[] = pineRoadOrder.slice(0, lanes);
    return gameValley.roadBearings.map((bearing, fell) => ({
        lanes,
        fell,
        bearing,
        open,
        rises: open.reduce((best, road) =>
            between(gameValley.roadBearings[road], bearing) <
            between(gameValley.roadBearings[best], bearing)
                ? road
                : best,
        ),
    }));
});

it.for(cases)(
    "raises a defender felled on road $fell with $lanes open on road $rises, facing out down it",
    ({ lanes, bearing, open, rises }, { createTestWorld }) => {
        const { world } = createTestWorld();
        const { pine } = gameValley;
        const x = pine.x + Math.cos(bearing) * 30;
        const z = pine.z + Math.sin(bearing) * 30;
        expect(readNearestOpenRoad(x, z, lanes)).toBe(rises);
        expect(open).toContain(rises);
        const { position, facing } = readPineRise(world, x, z, lanes);
        const gateway = pineFortSides[rises].gateway;
        expect(position.x).toBeCloseTo(gateway.x);
        expect(position.z).toBeCloseTo(gateway.z);
        //  As far from the trunk as the first gateway.
        expect(
            Math.hypot(position.x - pine.x, position.z - pine.z),
        ).toBeCloseTo(
            Math.hypot(
                pineFortSides[0].gateway.x - pine.x,
                pineFortSides[0].gateway.z - pine.z,
            ),
        );
        //  The engine's forward, -z, turned by the yaw, runs out down the
        //  road.
        const road = gameValley.roadBearings[rises];
        expect(-Math.sin(facing)).toBeCloseTo(Math.cos(road));
        expect(-Math.cos(facing)).toBeCloseTo(Math.sin(road));
    },
);

it("raises a defender on the first road with one open, wherever they fell", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const { pine } = gameValley;
    for (const bearing of gameValley.roadBearings) {
        const rise = readPineRise(
            world,
            pine.x + Math.cos(bearing) * 40,
            pine.z + Math.sin(bearing) * 40,
            1,
        );
        expect(rise.position.x).toBeCloseTo(pineFortSides[0].gateway.x);
        expect(rise.position.z).toBeCloseTo(pineFortSides[0].gateway.z);
    }
});

it("raises a fall that outlives the event at the nearest of all four roads", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const { pine } = gameValley;
    gameValley.roadBearings.forEach((bearing, road) => {
        const fallen = spawn(requireAuthority(world), {
            position: [
                pine.x + Math.cos(bearing) * 30,
                0,
                pine.z + Math.sin(bearing) * 30,
            ],
        });
        const { position } = readPineRiseFor(world, fallen);
        expect(position.x).toBeCloseTo(pineFortSides[road].gateway.x);
        expect(position.z).toBeCloseTo(pineFortSides[road].gateway.z);
    });
});
