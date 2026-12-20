// @vitest-environment node
import { MathUtils } from "three";
import { expect } from "vitest";
import {
    it,
    setUnixSeconds,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { strangerGap } from "../../src/lantern/claims";
import {
    readLanternLights,
    reservationRadius,
} from "../../src/lantern/lantern";
import {
    LandKind,
    readMapLands,
    readMapPvpZone,
} from "../../src/lantern/mapLands";
import { designMapValley, forestEdgeValley } from "../../src/lantern/valley";
import { spawnTestLantern } from "../group/fixtures";

const { plugins } = game;
const start = 1_800_000_000;

//  Ada planted the home of her group with Cy; Bo's home is a stranger's.
function standHomes(createTestWorld: CreateTestWorld, isHomeLit: boolean) {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    const home = spawnTestLantern(world, {
        position: [100, 0, 200],
        level: 3,
        emptyAtSeconds: isHomeLit ? start + 3_600 : start - 1,
        planter: "ada",
        members: ["ada", "cy"],
    });
    spawnTestLantern(world, {
        position: [300, 0, 200],
        level: 3,
        emptyAtSeconds: start + 3_600,
        planter: "bo",
        members: ["bo"],
    });
    return { lights: readLanternLights(world), home };
}

const strangerKeepOut = 2 * reservationRadius + strangerGap;

it("shows each land as the reader's, a friend's or a stranger's, and no ground a lantern may not take while the reader's group keeps its home, lit or dark", ({
    createTestWorld,
}) => {
    for (const isHomeLit of [true, false]) {
        const { lights } = standHomes(createTestWorld, isHomeLit);
        const read = (playerId: string) =>
            readMapLands(lights, playerId).map(
                ({ x, kind, isLit, keepOutRadius }) => ({
                    x,
                    kind,
                    isLit,
                    keepOutRadius,
                }),
            );
        expect(read("ada")).toEqual([
            { x: 100, kind: LandKind.Own, isLit: isHomeLit, keepOutRadius: 0 },
            { x: 300, kind: LandKind.Stranger, isLit: true, keepOutRadius: 0 },
        ]);
        //  The member who did not plant reads the same: the group plants
        //  no second lantern, so the map marks nowhere one may not stand.
        expect(read("cy")).toEqual([
            {
                x: 100,
                kind: LandKind.Friend,
                isLit: isHomeLit,
                keepOutRadius: 0,
            },
            { x: 300, kind: LandKind.Stranger, isLit: true, keepOutRadius: 0 },
        ]);
        for (const land of readMapLands(lights, "ada"))
            expect(land.landRadius).toBe(reservationRadius);
    }
});

it("marks the ground round each land a new home may not take once the reader's group keeps none, as after its home packs", ({
    createTestWorld,
}) => {
    const { lights, home } = standHomes(createTestWorld, false);
    //  The packed home leaves the lights; its group stays.
    const afterPack = lights.filter((light) => light.entity !== home);
    for (const playerId of ["ada", "cy", "dee"])
        expect(
            readMapLands(afterPack, playerId).map(({ x, keepOutRadius }) => ({
                x,
                keepOutRadius,
            })),
        ).toEqual([{ x: 300, keepOutRadius: strangerKeepOut }]);
});

it("hatches the PvP zone, named, in every world", () => {
    expect(readMapPvpZone()).toEqual({
        bearings: forestEdgeValley.wedgeBearings,
        name: "PvP zone",
    });
    //  The fixture keeps its own bearings. The valley centres due west.
    const degrees = (bearings: readonly number[]) =>
        bearings.map((bearing) => Math.round(MathUtils.radToDeg(bearing)));
    expect(degrees(readMapPvpZone().bearings)).toEqual([75, 195]);
    expect(degrees(designMapValley.wedgeBearings)).toEqual([120, 240]);
});
