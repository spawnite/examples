// @vitest-environment node
import { expect } from "vitest";
import {
    box,
    definePrefab,
    destroy,
    readPlayerId,
    requireAuthority,
    spawn,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    removePlayer,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    judgePlanting,
    LanternRefusal,
    listCrowdedLanterns,
    pinePosition,
    strangerGap,
} from "../../src/lantern/claims";
import { findPlayerGroup } from "../../src/group/group";
import { buildRingIndex, ringSegments } from "../../src/lantern/GroundRing";
import {
    readLanternLights,
    readLanternTitle,
    reservationRadius,
} from "../../src/lantern/lantern";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { plantRefusalLines } from "../../src/lantern/lines";
import {
    findNearestBlocker,
    readBlockerBoundary,
    readRefusalLine,
    readSignBlocker,
} from "../../src/lantern/plantSign";

const { plugins } = game;

/** A spot 150 m from the Pine on the open ground between the roads at 330
 *  and 70 degrees, clear of every road, the plaza and the line. */
const bearing = (20 * Math.PI) / 180;
const at = {
    x: pinePosition.x + 150 * Math.cos(bearing),
    z: pinePosition.z + 150 * Math.sin(bearing),
};

const floor = definePrefab("plantSignTestFloor", {
    collider: { shape: box({ size: [400, 1, 400] }) },
});

/** Ada at `at` and Bo `apart` metres along x from her, on a flat floor. */
function standApart(createTestWorld: CreateTestWorld, apart: number) {
    const made = createTestWorld({ plugins });
    setUnixSeconds(made.world, 1_800_000_000);
    spawn(requireAuthority(made.world), floor, {
        position: [at.x, -0.5, at.z],
    });
    const [ada, bo] = (["Ada", "Bo"] as const).map((name, index) =>
        addPlayer(made.world, {
            name,
            controlled: spawnBareCharacter(made.world, {
                position: { x: at.x + index * apart, y: 0, z: at.z },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        }),
    ) as [PlayerEntity, PlayerEntity];
    made.step();
    return { ...made, ada, bo };
}

/** What the sign reads for `player` aiming at `x`, `z`: the verdict, the
 *  homes it would crowd, and the plate's line. */
function readSign(
    made: ReturnType<typeof standApart>,
    player: PlayerEntity,
    x: number,
    z: number,
) {
    const { refusal } = judgePlanting(made.world, { player, x, z });
    const id = readPlayerId(player);
    const crowded = listCrowdedLanterns(
        readLanternLights(made.world),
        id,
        x,
        z,
    );
    const nearest = findNearestBlocker(crowded, x, z);
    const blocker = readSignBlocker(
        made.world,
        crowded,
        x,
        z,
        findPlayerGroup(made.world, id),
    );
    return {
        refusal,
        crowded: crowded.map((light) => light.entity),
        line: refusal && readRefusalLine(refusal, blocker, plantRefusalLines),
        boundary: nearest && readBlockerBoundary(nearest, id),
    };
}

it("names the home a still aim would crowd once it is planted, by its leader while in the room, and clears when it goes", ({
    createTestWorld,
}) => {
    //  45 m apart: the two 20 m lands leave 5 m of woods, short of the 10
    //  the rule keeps, so the rings do not touch and the aim is refused.
    const apart = 45;
    const made = standApart(createTestWorld, apart);
    const aim = { x: at.x + apart, z: at.z };
    expect(readSign(made, made.bo, aim.x, aim.z)).toEqual({
        refusal: null,
        crowded: [],
        line: null,
        boundary: null,
    });

    writeCommand(requireAuthority(made.world), made.ada, {
        command: lanterns.commands.plant,
        payload: at,
    });
    made.step();
    const [home] = readLanternLights(made.world);
    const sign = readSign(made, made.bo, aim.x, aim.z);
    expect(sign).toEqual({
        refusal: LanternRefusal.OthersLand,
        crowded: [home.entity],
        line: "Too near Ada's home",
        //  The line the ghost's land must stay outside: her land and the
        //  woods kept past it, which the aim's own land crosses.
        boundary: reservationRadius + strangerGap,
    });
    expect(apart - reservationRadius).toBeLessThan(sign.boundary ?? 0);
    expect(apart).toBeGreaterThan(2 * reservationRadius);

    //  With her out of the room, the map's card names it "A home", and
    //  the same frame's read follows.
    removePlayer(made.world, made.ada);
    expect(readSign(made, made.bo, aim.x, aim.z).line).toBe("Too near a home");

    destroy(requireAuthority(made.world), home.entity);
    expect(readSign(made, made.bo, aim.x, aim.z)).toMatchObject({
        refusal: null,
        crowded: [],
    });
});

it("names a lantern one way on the map's card and in the sign's line", () => {
    const title = (isReaders: boolean, ownerName: string | null) => [
        readLanternTitle({ isReaders, ownerName }),
        readLanternTitle({ isReaders, ownerName }, true),
    ];
    expect(title(true, "Ada")).toEqual(["Your home", "your home"]);
    expect(title(false, "Ada")).toEqual(["Ada's home", "Ada's home"]);
    expect(title(false, null)).toEqual(["A home", "a home"]);
});

it("keeps each other refusal's own line, and the crowded line where no home is known", () => {
    expect(
        readRefusalLine(LanternRefusal.NearRoad, null, plantRefusalLines),
    ).toBe(plantRefusalLines[LanternRefusal.NearRoad]);
    expect(
        readRefusalLine(LanternRefusal.Steep, "Ada's home", plantRefusalLines),
    ).toBe(plantRefusalLines[LanternRefusal.Steep]);
    expect(
        readRefusalLine(LanternRefusal.OthersLand, null, plantRefusalLines),
    ).toBe(plantRefusalLines[LanternRefusal.OthersLand]);
    //  The arrival's keep-out names no home, whatever the page knows.
    expect(
        readRefusalLine(
            LanternRefusal.NearArrival,
            "Ada's home",
            plantRefusalLines,
        ),
    ).toBe("Too near where newcomers arrive");
});

it("draws a dashed ring as every other run of three segments, from the same points as the solid one", () => {
    const solid = buildRingIndex(false);
    const dashed = buildRingIndex(true);
    expect(solid).toHaveLength(ringSegments * 6);
    expect(dashed).toHaveLength(ringSegments * 3);
    //  Each dash is three whole segments of the solid ring, one gap apart.
    expect(dashed.slice(0, 18)).toEqual(solid.slice(0, 18));
    expect(dashed.slice(18, 36)).toEqual(solid.slice(36, 54));
});
