// @vitest-environment node
import { expect } from "vitest";
import {
    box,
    addTrait,
    CommandStatus,
    definePrefab,
    destroy,
    readPlayerId,
    Refusal,
    requireAuthority,
    sendCommand,
    spawn,
    writeCommand,
    type AnyCommandHandle,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { gameValley } from "../../src/lantern/valley";
import {
    arrivalKeepOut,
    findGroundRefusal,
    findHomeRefusal,
    judgePlanting,
    LanternRefusal,
    listCrowdedLanterns,
    lineRadius,
    mapHalfSize,
    pinePosition,
    plazaRadius,
    readRoadDistance,
    roadBearings,
    roadClearance,
    roadHalfWidth,
    strangerGap,
} from "../../src/lantern/claims";
import { findPlayerGroup, GroupTrait } from "../../src/group/group";
import {
    LanternTrait,
    readLanternLights,
    readLightRadius,
    readTankSeconds,
    reservationRadius,
} from "../../src/lantern/lantern";
import { setTestGroup } from "../group/fixtures";
import { CombatMarkTrait } from "../../src/pvp/mark";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { groups } from "../../src/group/groups.plugin";
import { Spark } from "../../src/lantern/sparks";

const { plugins } = game;
const start = 1_800_000_000;

/** The bearing halfway between the roads at 330 and 70 degrees, the
 *  widest open ground east of the Pine. */
const openBearing = (20 * Math.PI) / 180;

/** A spot `radius` metres from the Pine on the open bearing, clear of
 *  every road. */
const between = (radius: number) => ({
    x: pinePosition.x + radius * Math.cos(openBearing),
    z: pinePosition.z + radius * Math.sin(openBearing),
});

/** A spot `along` metres out the road at `bearing` and `across` metres to
 *  its side, counterclockwise from +x toward +z. */
const besideRoad = (bearing: number, along: number, across: number) => ({
    x: pinePosition.x + along * Math.cos(bearing) - across * Math.sin(bearing),
    z: pinePosition.z + along * Math.sin(bearing) + across * Math.cos(bearing),
});

const refusalAt = (radius: number) =>
    findGroundRefusal(between(radius).x, between(radius).z);

it("lets land lie wholly inside the line and the map, clear of the plaza and the roads", () => {
    const edge = lineRadius - reservationRadius;
    const inner = plazaRadius + reservationRadius;
    const clear = roadHalfWidth + roadClearance + reservationRadius;
    expect(refusalAt(150)).toBeNull();
    expect(refusalAt(edge - 0.5)).toBeNull();
    expect(refusalAt(edge + 0.5)).toBe(LanternRefusal.OutsideLine);
    expect(refusalAt(inner + 0.5)).toBeNull();
    expect(refusalAt(inner - 0.5)).toBe(LanternRefusal.InPlaza);
    //  Beside each road, on either side, 150 m out, or 190 m on the forest
    //  edge's road that runs past its spawn, clear of the arrival's keep-out.
    for (const bearing of roadBearings)
        for (const side of [1, -1]) {
            const along = [150, 190].find((metres) => {
                const { x, z } = besideRoad(bearing, metres, 0);
                return (
                    Math.hypot(x - gameValley.spawn.x, z - gameValley.spawn.z) >
                    arrivalKeepOut + clear + 1
                );
            });
            if (along === undefined) throw new Error("No road point clear.");
            const near = besideRoad(bearing, along, side * (clear - 0.5));
            const far = besideRoad(bearing, along, side * (clear + 0.5));
            expect(findGroundRefusal(near.x, near.z)).toBe(
                LanternRefusal.NearRoad,
            );
            expect(findGroundRefusal(far.x, far.z)).toBeNull();
        }
    const off = besideRoad(roadBearings[0], 150, 31);
    expect(readRoadDistance(off.x, off.z)).toBeCloseTo(31);
    //  North of the Pine the line runs past the map's edge, and the edge
    //  holds the land in.
    const north = pinePosition.x;
    const inside = mapHalfSize - reservationRadius;
    expect(findGroundRefusal(north, inside - 0.5)).toBeNull();
    expect(findGroundRefusal(north, inside + 0.5)).toBe(LanternRefusal.MapEdge);
});

const floor = definePrefab("lanternTestFloor", {
    collider: { shape: box({ size: [400, 1, 400] }) },
});

/** A flat floor round `at`, its top at y 0, and each named player's
 *  character standing on it, `offsets` metres along x from `at`, a metre
 *  apart where left out. */
function standOn(
    createTestWorld: CreateTestWorld,
    names: readonly string[],
    at: { x: number; z: number },
    offsets: readonly number[] = names.map((_, index) => index),
) {
    const made = createTestWorld({ plugins });
    setUnixSeconds(made.world, start);
    spawn(requireAuthority(made.world), floor, {
        position: [at.x, -0.5, at.z],
    });
    const players = names.map((name, index) =>
        addPlayer(made.world, {
            name,
            controlled: spawnBareCharacter(made.world, {
                position: { x: at.x + offsets[index], y: 0, z: at.z },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        }),
    );
    //  The floor's body builds on the step.
    made.step();
    return { ...made, players };
}

/** Sends `player`'s plant for `x`, `z` as the room takes it from any
 *  page, and steps once. */
function plantAs(
    made: ReturnType<typeof standOn>,
    player: PlayerEntity,
    x: number,
    z: number,
) {
    writeCommand(requireAuthority(made.world), player, {
        command: lanterns.commands.plant,
        payload: { x, z },
    });
    made.step();
}

it("plants a home on the room's answer: level 1, full, on the ground, founding its planter's group of one", async ({
    createTestWorld,
}) => {
    const at = between(200);
    const { world, step, players } = standOn(createTestWorld, ["Ada"], at);
    const planted = sendCommand(world, lanterns.commands.plant, {
        x: at.x + 2,
        z: at.z,
    });
    step();
    const answer = await planted;
    expect(answer, JSON.stringify(answer)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    const [light] = readLanternLights(world);
    expect(light).toMatchObject({
        level: 1,
        radius: 16,
        isLit: true,
    });
    //  Full at the tick it was planted, a tick ago.
    expect(light.fuelSeconds).toBeCloseTo(readTankSeconds(1), 0);
    expect(light.position.y).toBeCloseTo(0, 3);
    const id = readPlayerId(players[0]);
    expect(light.entity.get(LanternTrait)).toMatchObject({
        planter: id,
        group: light.group,
    });
    expect(light.group.get(GroupTrait)).toMatchObject({
        level: 1,
        leader: id,
        members: [id],
        bellNight: -1,
        sparks: [],
    });

    //  A group never holds two lanterns: a second is refused as its home.
    const second = sendCommand(world, lanterns.commands.plant, {
        x: at.x - 5,
        z: at.z,
    });
    step();
    expect(await second).toMatchObject({
        status: CommandStatus.Refused,
        reason: LanternRefusal.HomeExists,
    });
    expect(readLanternLights(world)).toHaveLength(1);
});

it("refuses a second lantern of a group that keeps its home, at any level and anywhere, to its leader and a member alike", ({
    createTestWorld,
}) => {
    const at = between(150);
    const made = standOn(createTestWorld, ["Ada", "Cy"], at);
    const [ada, cy] = made.players as [PlayerEntity, PlayerEntity];
    plantAs(made, ada, at.x, at.z);
    const [home] = readLanternLights(made.world);
    setTestGroup(made.world, home.entity, {
        level: 10,
        members: [readPlayerId(ada), readPlayerId(cy)],
    });
    //  In the home's own land, and on open ground well past it.
    const spots = [
        { x: at.x + 8, z: at.z },
        between(150 + 3 * reservationRadius),
    ];
    for (const player of [ada, cy])
        for (const spot of spots)
            expect(
                judgePlanting(made.world, {
                    player,
                    ...spot,
                    feet: { ...spot, y: 0 },
                }),
            ).toEqual({ refusal: LanternRefusal.HomeExists });
    expect(readLanternLights(made.world)).toHaveLength(1);
});

it("refuses a planting out of reach, or reaching the plaza, and spawns nothing", async ({
    createTestWorld,
}) => {
    const at = between(70);
    const { world, step } = standOn(createTestWorld, ["Ada"], at);
    const plaza = sendCommand(world, lanterns.commands.plant, at);
    step();
    expect(await plaza).toMatchObject({ reason: LanternRefusal.InPlaza });
    const out = between(150);
    const reach = standOn(createTestWorld, ["Bo"], out);
    const tooFar = sendCommand(reach.world, lanterns.commands.plant, {
        x: out.x + 30,
        z: out.z,
    });
    reach.step();
    expect(await tooFar).toMatchObject({ reason: Refusal.OutOfRange });
    expect(readLanternLights(world)).toEqual([]);
    expect(readLanternLights(reach.world)).toEqual([]);
});

it("refuses where there is no ground, or the ground is too steep", async ({
    createTestWorld,
}) => {
    const at = between(200);
    const made = createTestWorld({ plugins });
    setUnixSeconds(made.world, start);
    addPlayer(made.world, {
        name: "Ada",
        controlled: spawnBareCharacter(made.world, {
            position: { x: at.x, y: 0, z: at.z },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    const bare = sendCommand(made.world, lanterns.commands.plant, {
        x: at.x + 3,
        z: at.z,
    });
    made.step();
    expect(await bare).toMatchObject({ reason: LanternRefusal.NoGround });
    //  A slope of 45 degrees.
    spawn(requireAuthority(made.world), floor, {
        position: [at.x, -0.5, at.z],
        rotation: [0, 0, Math.PI / 4],
    });
    made.step();
    const steep = sendCommand(made.world, lanterns.commands.plant, {
        x: at.x + 3,
        z: at.z,
    });
    made.step();
    expect(await steep).toMatchObject({ reason: LanternRefusal.Steep });
});

const ledge = definePrefab("lanternTestLedge", {
    collider: { shape: box({ size: [6, 1, 6] }) },
});

it("counts the height in a planting's reach, so a ledge overhead is out of reach", async ({
    createTestWorld,
}) => {
    const at = between(200);
    const { world, step } = standOn(createTestWorld, ["Ada"], at);
    spawn(requireAuthority(world), ledge, {
        position: [at.x + 3, 49.5, at.z],
    });
    step();
    const high = sendCommand(world, lanterns.commands.plant, {
        x: at.x + 3,
        z: at.z,
    });
    step();
    expect(await high).toMatchObject({ reason: Refusal.OutOfRange });
});

it("keeps two groups' lands a gap of woods apart, and refuses a second home to a member", ({
    createTestWorld,
}) => {
    const at = between(150);
    const strangerSpacing = 2 * reservationRadius + strangerGap;
    //  Ada at the spot, Bo a stranger past her land, Cy of Ada's group.
    const made = standOn(createTestWorld, ["Ada", "Bo", "Cy"], at, [
        0,
        strangerSpacing - 2,
        -(reservationRadius + 2),
    ]);
    const [ada, bo, cy] = made.players as [
        PlayerEntity,
        PlayerEntity,
        PlayerEntity,
    ];
    plantAs(made, ada, at.x, at.z);
    const [first] = readLanternLights(made.world);
    setTestGroup(made.world, first.entity, {
        members: [readPlayerId(ada), readPlayerId(cy)],
    });
    const count = () => readLanternLights(made.world).length;

    //  Bo's land would overlap the gap by a metre; then it keeps the gap,
    //  and founds Bo's own group.
    plantAs(made, bo, at.x + strangerSpacing - 1, at.z);
    expect(count()).toBe(1);
    plantAs(made, bo, at.x + strangerSpacing + 1, at.z);
    expect(count()).toBe(2);
    expect(findPlayerGroup(made.world, readPlayerId(bo))).not.toBe(first.group);

    //  Cy is a member of a group that keeps its home: a group plants one.
    expect(findHomeRefusal(made.world, readPlayerId(cy))).toBe(
        LanternRefusal.HomeExists,
    );
    plantAs(made, cy, at.x - (reservationRadius + 25), at.z);
    expect(count()).toBe(2);

    //  Two lands of the planter's own group stand apart with no woods
    //  between them.
    const lights = readLanternLights(made.world);
    const id = readPlayerId(ada);
    const apart = 2 * reservationRadius;
    expect(
        listCrowdedLanterns(lights, id, at.x - (apart - 1), at.z),
    ).toHaveLength(1);
    expect(
        listCrowdedLanterns(lights, id, at.x - (apart + 1), at.z),
    ).toHaveLength(0);
});

it("lets a leader whose home's land returned plant again at the group's level and sparks, and a player in no group found one", ({
    createTestWorld,
}) => {
    const at = between(150);
    const made = standOn(createTestWorld, ["Ada"], at);
    const [ada] = made.players as [PlayerEntity];
    plantAs(made, ada, at.x, at.z);
    const [home] = readLanternLights(made.world);
    const group = home.group;
    setTestGroup(made.world, home.entity, {
        level: 6,
        sparks: [Spark.BandTwo],
        heldNights: 5,
    });
    //  The land returned: the home is gone and the group's record stays.
    destroy(requireAuthority(made.world), home.entity);
    expect(findHomeRefusal(made.world, readPlayerId(ada))).toBeNull();
    plantAs(made, ada, at.x + 3, at.z);
    const [again] = readLanternLights(made.world);
    expect(again.group).toBe(group);
    expect(again).toMatchObject({ level: 6, radius: readLightRadius(6) });
    expect(again.fuelSeconds).toBeCloseTo(readTankSeconds(6), 0);
    expect(group.get(GroupTrait)).toMatchObject({
        level: 6,
        sparks: [Spark.BandTwo],
        heldNights: 5,
    });
});

it("refuses a planting by a marked player, so nobody makes a light round themselves", ({
    createTestWorld,
}) => {
    const at = between(150);
    const made = standOn(createTestWorld, ["Ada"], at);
    const [ada] = made.players as [PlayerEntity];
    addTrait(requireAuthority(made.world), ada, CombatMarkTrait, {
        untilSeconds: start + 60,
    });
    expect(
        judgePlanting(made.world, { player: ada, x: at.x, z: at.z }),
    ).toEqual({ refusal: LanternRefusal.Marked });
    plantAs(made, ada, at.x, at.z);
    expect(readLanternLights(made.world)).toHaveLength(0);
});

it("lets any member of a party with no home plant its home, the leader present, and the first planting makes it the party's", ({
    createTestWorld,
}) => {
    const at = between(150);
    const made = standOn(createTestWorld, ["Ada", "Bo"], at);
    const [ada, bo] = made.players as [PlayerEntity, PlayerEntity];
    const send = (
        player: PlayerEntity,
        command: AnyCommandHandle,
        payload: object,
    ) => {
        writeCommand(requireAuthority(made.world), player, {
            command,
            payload,
        } as Parameters<typeof writeCommand>[2]);
        made.step();
    };
    send(ada, groups.commands.invite, { player: bo });
    const party = findPlayerGroup(made.world, readPlayerId(ada))!;
    send(bo, groups.commands.accept, { group: party });
    expect(party.get(GroupTrait)?.members).toEqual([
        readPlayerId(ada),
        readPlayerId(bo),
    ]);
    //  Ada leads and stands active beside Bo, and Bo plants first.
    expect(findHomeRefusal(made.world, readPlayerId(bo))).toBeNull();
    plantAs(made, bo, at.x + 3, at.z);
    const [home] = readLanternLights(made.world);
    expect(home?.group).toBe(party);
    expect(findHomeRefusal(made.world, readPlayerId(ada))).toBe(
        LanternRefusal.HomeExists,
    );
});
