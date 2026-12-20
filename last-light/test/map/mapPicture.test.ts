// @vitest-environment node
import { expect, vi } from "vitest";
import {
    addPlayer,
    it,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { readTickRate, requireAuthority, spawn } from "@spawnite/engine/core";
import { game } from "../../src/game";
import { lineRadius } from "../../src/lantern/claims";
import { GroupTrait } from "../../src/group/group";
import { GroupPositionsTrait } from "../../src/group/positions";
import { LanternTrait, readLightRadius } from "../../src/lantern/lantern";
import { LandKind } from "../../src/lantern/mapLands";
import {
    isNightNear,
    readCompassPicture,
    readKnockedOutMembers,
    readMapPicture,
} from "../../src/map/mapPicture";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { arenaPastRim } from "../../src/night/table";
import { spawnTestLantern } from "../group/fixtures";

const { plugins } = game;
const start = 1_800_000_000;

it("lists the lanterns, a fought siege with its lanes, and the reader's group's members", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    //  Ada's group's home, low on fuel, with Cy in the group; Bo's home.
    const homePosition = { x: 100, z: 200 };
    const homeLevel = 4;
    const home = spawnTestLantern(world, {
        position: [homePosition.x, 0, homePosition.z],
        level: homeLevel,
        emptyAtSeconds: start + 3_600,
        planter: "ada",
        members: ["ada", "cy"],
    });
    spawnTestLantern(world, {
        position: [-150, 0, 40],
        planter: "bo",
        members: ["bo"],
    });
    spawn(requireAuthority(world), {
        traits: [
            SiegeTrait({
                lantern: home,
                stage: SiegeStage.Wave,
                lanes: 2,
                laneAngle: 0.5,
            }),
        ],
    });
    //  A finished siege shows no glow.
    spawn(requireAuthority(world), {
        traits: [SiegeTrait({ lantern: home, stage: SiegeStage.Held })],
    });
    const cyStart = { x: 110.3, y: 0, z: 205 };
    const cyCharacter = spawnBareCharacter(world, {
        position: cyStart,
        facing: 1.5,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(world, { name: "Cy", account: "cy", controlled: cyCharacter });
    const boCharacter = spawnBareCharacter(world, {
        position: { x: -140, y: 0, z: 40 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(world, { name: "Bo", account: "bo", controlled: boCharacter });

    //  A second of the room, so the group's positions are written.
    for (let tick = 0; tick < readTickRate(world); tick++) step();
    const picture = readMapPicture(world, "ada");

    expect(picture.lineRadius).toBe(lineRadius);
    expect(
        picture.lanterns.map(({ x, z, kind, isLow, isReaders, ownerName }) => ({
            x,
            z,
            kind,
            isLow,
            isReaders,
            ownerName,
        })),
    ).toEqual([
        {
            x: 100,
            z: 200,
            kind: LandKind.Own,
            isLow: true,
            isReaders: true,
            //  Ada leads the home and is not in the room: no name.
            ownerName: null,
        },
        {
            x: -150,
            z: 40,
            kind: LandKind.Stranger,
            isLow: false,
            isReaders: false,
            ownerName: "Bo",
        },
    ]);
    expect(picture.sieges).toHaveLength(1);
    const [siege] = picture.sieges;
    expect(siege).toMatchObject({
        x: 100,
        z: 200,
        stage: SiegeStage.Wave,
        isReaders: true,
    });
    expect(siege.laneBearings).toHaveLength(2);
    expect(siege.laneBearings[0]).toBeCloseTo(0.5);
    expect(siege.laneBearings[1]).toBeCloseTo(0.5 + Math.PI);
    //  Cy is off the roster, so the arena holds him at its wall.
    const arenaRadius = readLightRadius(homeLevel) + arenaPastRim;
    const bearing = Math.atan2(
        cyStart.z - homePosition.z,
        cyStart.x - homePosition.x,
    );
    expect(picture.members).toEqual([
        {
            id: "cy",
            x: Math.round(homePosition.x + arenaRadius * Math.cos(bearing)),
            z: Math.round(homePosition.z + arenaRadius * Math.sin(bearing)),
            yawRadians: 1.5,
            name: "Cy",
            look: expect.objectContaining({ number: 2 }),
            isKnockedOut: false,
        },
    ]);
    expect(picture.readerLook?.number).toBe(1);
});

it("lists no members for a reader with no group, and every band past the line", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    const picture = readMapPicture(world, "ada");
    expect(picture.members).toEqual([]);
    expect(picture.lanterns).toEqual([]);
    const [second, third, fourth] = picture.bandRadii;
    expect(second).toBeGreaterThan(lineRadius);
    expect(third).toBeGreaterThan(second);
    expect(fourth).toBeGreaterThan(third);
});

it("marks the lanes the night marks from the bell", ({ createTestWorld }) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    const home = spawnTestLantern(world, {
        position: [40, 0, 90],
        emptyAtSeconds: start + 3_600,
        planter: "ada",
    });
    spawn(requireAuthority(world), {
        traits: [
            SiegeTrait({
                lantern: home,
                stage: SiegeStage.Ready,
                lanes: 2,
                laneAngle: 1.25,
            }),
        ],
    });
    const [siege] = readMapPicture(world, "ada").sieges;
    expect(siege.laneBearings).toHaveLength(2);
    expect(siege.laneBearings[0]).toBeCloseTo(1.25);
    expect(siege.laneBearings[1]).toBeCloseTo(1.25 + Math.PI);
});

it.for<[string, { x: number[]; z: number[]; yawRadians: number[] }]>([
    [
        "whose lists disagree in length",
        { x: [40], z: [50], yawRadians: [0.25] },
    ],
    [
        "with a slot that holds no number",
        {
            x: [40, null as unknown as number],
            z: [50, 60],
            yawRadians: [0.25, 0.5],
        },
    ],
])(
    "refuses a group's record %s, saying so, rather than guess or drop a member",
    ([, lists], { createTestWorld }) => {
        const { world } = createTestWorld({ plugins });
        setUnixSeconds(world, start);
        const home = spawnTestLantern(world, {
            planter: "ada",
            members: ["ada", "cy", "di"],
        });
        const group = home.get(LanternTrait)?.group?.get(GroupTrait)?.id ?? "";
        spawn(requireAuthority(world), {
            traits: [
                GroupPositionsTrait({
                    group,
                    players: ["cy", "di"],
                    knockedOutUntilSeconds: [-1, -1],
                    ...lists,
                }),
            ],
        });
        const said = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        try {
            expect(readMapPicture(world, "ada").members).toEqual([]);
            expect(said).toHaveBeenCalledWith(
                expect.stringContaining("groupPositions"),
            );
        } finally {
            said.mockRestore();
        }
    },
);

it("gives the compass the reader's home and the group's members, and nothing of a stranger's", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    spawnTestLantern(world, {
        position: [100, 0, 200],
        //  Half an hour left puts the lantern in its fuel warning.
        emptyAtSeconds: start + 30 * 60,
        planter: "ada",
        members: ["ada", "cy"],
    });
    spawnTestLantern(world, {
        position: [-150, 0, 40],
        emptyAtSeconds: start + 7 * 86_400,
        planter: "bo",
        members: ["bo"],
    });
    const cyCharacter = spawnBareCharacter(world, {
        position: { x: 110.3, y: 0, z: 205 },
        facing: 1.5,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(world, { name: "Cy", account: "cy", controlled: cyCharacter });
    for (let tick = 0; tick < readTickRate(world); tick++) step();

    const picture = readCompassPicture(world, "ada");
    //  Low on fuel, and burning.
    expect(picture.home).toEqual({ x: 100, z: 200, isLit: true, isLow: true });
    expect(picture.members).toEqual([
        expect.objectContaining({
            id: "cy",
            x: 110,
            z: 205,
            isKnockedOut: false,
        }),
    ]);
    expect(readCompassPicture(world, "bo").members).toEqual([]);
    expect(readCompassPicture(world, "zed")).toEqual({
        home: null,
        members: [],
    });
});

it("marks a knocked-out member at the record's place, which the compass's cross bears to", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    const home = spawnTestLantern(world, {
        planter: "ada",
        members: ["ada", "cy", "di"],
    });
    const group = home.get(LanternTrait)?.group?.get(GroupTrait)?.id ?? "";
    //  Cy lies knocked out far past the page's reach; Di stands.
    spawn(requireAuthority(world), {
        traits: [
            GroupPositionsTrait({
                group,
                players: ["cy", "di"],
                x: [340, 20],
                z: [-97, 30],
                yawRadians: [0, 0],
                knockedOutUntilSeconds: [start + 120, -1],
            }),
        ],
    });

    expect(readCompassPicture(world, "ada").members).toEqual([
        expect.objectContaining({
            id: "cy",
            x: 340,
            z: -97,
            isKnockedOut: true,
        }),
        expect.objectContaining({ id: "di", isKnockedOut: false }),
    ]);
    //  The world's marks stand over Cy alone.
    expect(readKnockedOutMembers(world, "ada")).toEqual([
        expect.objectContaining({ id: "cy", x: 340, z: -97 }),
    ]);
});

it("places no player outside the reader's group: a slot the record still holds for one who left shows nowhere", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    const home = spawnTestLantern(world, {
        planter: "ada",
        members: ["ada", "cy"],
    });
    const group = home.get(LanternTrait)?.group?.get(GroupTrait)?.id ?? "";
    //  Ex left the group, knocked out, before the record's next write.
    spawn(requireAuthority(world), {
        traits: [
            GroupPositionsTrait({
                group,
                players: ["cy", "ex"],
                x: [20, 340],
                z: [30, -97],
                yawRadians: [0, 0],
                knockedOutUntilSeconds: [-1, start + 120],
            }),
        ],
    });

    const ids = (members: readonly { id: string }[]) =>
        members.map((member) => member.id);
    expect(ids(readMapPicture(world, "ada").members)).toEqual(["cy"]);
    expect(ids(readCompassPicture(world, "ada").members)).toEqual(["cy"]);
    expect(readKnockedOutMembers(world, "ada")).toEqual([]);
});

it("finds a night near the reader: their group's own fought anywhere, another's close by, and none far off or ended", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    const own = spawnTestLantern(world, {
        position: [400, 0, 0],
        emptyAtSeconds: start + 3_600,
        planter: "ada",
        members: ["ada"],
    });
    const other = spawnTestLantern(world, {
        position: [-400, 0, 0],
        emptyAtSeconds: start + 3_600,
        planter: "bo",
        members: ["bo"],
    });
    const fight = (lantern: typeof own, stage: SiegeStage) =>
        spawn(requireAuthority(world), {
            traits: [SiegeTrait({ lantern, stage })],
        });
    const near = (x: number) => isNightNear(world, "ada", { x, z: 0 });
    //  A siege record with no lantern, such as a fixture's, is no night here.
    spawn(requireAuthority(world), {
        traits: [SiegeTrait({ lantern: null, stage: SiegeStage.Ready })],
    });
    //  Bo's night, ended, then fought: near only within reach of it.
    fight(other, SiegeStage.Held);
    expect(near(-350)).toBe(false);
    fight(other, SiegeStage.Gap);
    expect(near(-300)).toBe(true);
    expect(near(-200)).toBe(false);
    //  Ada's own night, gathering, holds wherever she stands.
    fight(own, SiegeStage.Ready);
    expect(near(-200)).toBe(true);
    expect(isNightNear(world, "ada", null)).toBe(true);
});
