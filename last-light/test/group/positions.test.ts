// @vitest-environment node
import { describe, expect } from "vitest";
import {
    addTrait,
    defineRoom,
    DownedTrait,
    readAudienceMembers,
    readTickRate,
    readVisibility,
    removeTrait,
    RespawningTrait,
    requireAuthority,
    setTrait,
    teleport,
    TransformTrait,
    writeCommand,
    type AudienceEntity,
    type Entity,
    type PlayerEntity,
    readGameSecondsAfter,
} from "@spawnite/engine/core";
import {
    addPlayer,
    dropPlayer,
    it,
    rejoinPlayer,
    removePlayer,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { Quaternion, Vector3 } from "three";
import { game } from "../../src/game";
import { GroupTrait } from "../../src/group/group";
import { groups } from "../../src/group/groups.plugin";
import { readRoster } from "../../src/group/membership";
import {
    findGroupPositions,
    GroupPositionsTrait,
    groupPositionsPerSecond,
} from "../../src/group/positions";
import { spawnTestGroup } from "./fixtures";

//  Where each group's members stand, as the room writes it a few times a
//  second for the map and the compass: one record per group, on an entity
//  only its connected members' pages hold, whatever the distance.

const start = 1_800_000_000;

/** A world of the game with each named player seated, their character at
 *  the x given and facing `facing` radians. */
function setUp(
    createTestWorld: CreateTestWorld,
    players: Record<string, number>,
    room?: ReturnType<typeof defineRoom>,
) {
    const made = createTestWorld({
        plugins: game.plugins,
        room,
        worlds: room ? true : undefined,
    });
    setUnixSeconds(made.world, start);
    const seated: Record<string, PlayerEntity> = {};
    const characters: Record<string, Entity> = {};
    for (const [name, x] of Object.entries(players)) {
        characters[name] = spawnBareCharacter(made.world, {
            position: { x, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        seated[name] = addPlayer(made.world, {
            name,
            account: name,
            controlled: characters[name],
        });
    }
    return { ...made, seated, characters };
}

/** Steps a second of the room, so every write in it lands. */
function stepSecond(made: CreateTestWorldResult) {
    for (let tick = 0; tick < readTickRate(made.world); tick++) made.step();
}

/** The record the room keeps for `group`, as plain arrays. */
function readShown(made: CreateTestWorldResult, group: Entity) {
    const id = group.get(GroupTrait)?.id ?? "";
    const record = findGroupPositions(made.world, id)?.get(GroupPositionsTrait);
    return record && { ...record };
}

/** Stands `character` at `x`, `z`, facing `yaw` radians. */
function place(
    made: CreateTestWorldResult,
    character: Entity,
    x: number,
    z: number,
    yaw: number,
) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("place: the character has no transform.");
    teleport(requireAuthority(made.world), character, {
        position: new Vector3(x, feet.y, z),
        rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw),
        keepVelocity: false,
    });
}

describe("the group's positions", () => {
    it("writes each connected member's place to the metre and yaw to a hundredth, in the group's order", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, cy: 0, bo: 0 });
        const group = spawnTestGroup(made.world, {
            leader: "ada",
            members: ["ada", "cy"],
        });
        place(made, made.characters.ada, 10.4, -20.6, 0.5);
        place(made, made.characters.cy, 300.2, 4.9, -1.234);
        stepSecond(made);
        expect(readShown(made, group)).toEqual({
            group: group.get(GroupTrait)?.id,
            players: ["ada", "cy"],
            x: [10, 300],
            z: [-21, 5],
            yawRadians: [0.5, -1.23],
            knockedOutUntilSeconds: [-1, -1],
        });
    });

    it("reaches the connected members' pages alone, on an entity with no pose", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, cy: 0, bo: 0 });
        const group = spawnTestGroup(made.world, {
            leader: "ada",
            members: ["ada", "cy"],
        });
        stepSecond(made);
        const shown = findGroupPositions(
            made.world,
            group.get(GroupTrait)?.id ?? "",
        );
        if (!shown) throw new Error("No record of the group's positions.");
        //  An entity with no pose is held at any distance by every page its
        //  visibility allows, and its visibility is its own members.
        expect(shown.has(TransformTrait)).toBe(false);
        expect(readVisibility(made.world, shown)).toBe(shown);
        expect(
            readAudienceMembers(made.world, shown as AudienceEntity).map(
                String,
            ),
        ).toEqual([made.seated.ada, made.seated.cy].map(String));
    });

    it("writes a few times a second, and not while nobody moves", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, cy: 0 });
        const group = spawnTestGroup(made.world, {
            leader: "ada",
            members: ["ada", "cy"],
        });
        stepSecond(made);
        const shown = findGroupPositions(
            made.world,
            group.get(GroupTrait)?.id ?? "",
        )!;
        let writes = 0;
        let last = JSON.stringify(shown.get(GroupPositionsTrait));
        for (let second = 0; second < 2; second++)
            for (let tick = 0; tick < readTickRate(made.world); tick++) {
                place(made, made.characters.cy, 1 + second * 100 + tick, 0, 0);
                made.step();
                const now = JSON.stringify(shown.get(GroupPositionsTrait));
                if (now !== last) writes++;
                last = now;
            }
        expect(writes).toBe(2 * groupPositionsPerSecond);
        //  Standing still writes nothing.
        stepSecond(made);
        const still = JSON.stringify(shown.get(GroupPositionsTrait));
        stepSecond(made);
        expect(JSON.stringify(shown.get(GroupPositionsTrait))).toBe(still);
    });

    it("drops a member who disconnects, from the record and its audience, and brings them back on a rejoin", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, cy: 50 });
        const group = spawnTestGroup(made.world, {
            leader: "ada",
            members: ["ada", "cy"],
        });
        stepSecond(made);
        dropPlayer(made.world, made.seated.cy);
        stepSecond(made);
        expect(readShown(made, group)?.players).toEqual(["ada"]);
        const shown = findGroupPositions(
            made.world,
            group.get(GroupTrait)?.id ?? "",
        )!;
        expect(
            readAudienceMembers(made.world, shown as AudienceEntity).map(
                String,
            ),
        ).toEqual([String(made.seated.ada)]);
        rejoinPlayer(made.world, made.seated.cy);
        stepSecond(made);
        expect(readShown(made, group)).toMatchObject({
            players: ["ada", "cy"],
            x: [0, 50],
        });
        expect(
            readAudienceMembers(made.world, shown as AudienceEntity),
        ).toHaveLength(2);
    });

    it("shows a member knocked out where they lie", ({ createTestWorld }) => {
        const made = setUp(createTestWorld, { ada: 0, cy: 120 });
        const group = spawnTestGroup(made.world, {
            leader: "ada",
            members: ["ada", "cy"],
        });
        addTrait(requireAuthority(made.world), made.characters.cy, DownedTrait);
        stepSecond(made);
        expect(readShown(made, group)).toMatchObject({
            players: ["ada", "cy"],
            x: [0, 120],
        });
    });

    it("writes when each member's knockout ends on the room's clock, -1 for one standing, and only as it changes", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, cy: 120 });
        const group = spawnTestGroup(made.world, {
            leader: "ada",
            members: ["ada", "cy"],
        });
        stepSecond(made);
        expect(readShown(made, group)?.knockedOutUntilSeconds).toEqual([
            -1, -1,
        ]);
        //  Cy goes down with 161 of the knockout's 180 s left, one second
        //  past the start's stamp.
        const authority = requireAuthority(made.world);
        addTrait(authority, made.characters.cy, DownedTrait);
        addTrait(authority, made.characters.cy, RespawningTrait, {
            seconds: 180,
            respawnAtSeconds: readGameSecondsAfter(made.world, 161),
        });
        stepSecond(made);
        const [, until] = readShown(made, group)?.knockedOutUntilSeconds ?? [];
        expect(until).toBeCloseTo(start + 1 + 161, 1);
        //  The end stays put while the wait runs, so nothing is resent.
        const shown = findGroupPositions(
            made.world,
            group.get(GroupTrait)?.id ?? "",
        )!;
        const before = JSON.stringify(shown.get(GroupPositionsTrait));
        stepSecond(made);
        expect(JSON.stringify(shown.get(GroupPositionsTrait))).toBe(before);
        //  Revived: standing again.
        removeTrait(authority, made.characters.cy, DownedTrait);
        removeTrait(authority, made.characters.cy, RespawningTrait);
        stepSecond(made);
        expect(readShown(made, group)?.knockedOutUntilSeconds).toEqual([
            -1, -1,
        ]);
    });

    it("follows the group's membership, and ends with the group's last connected member", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, cy: 7, di: 9 });
        const group = spawnTestGroup(made.world, {
            leader: "ada",
            members: ["ada", "cy"],
        });
        stepSecond(made);
        const members = (list: string[]) =>
            setTrait(requireAuthority(made.world), group, GroupTrait, {
                ...group.get(GroupTrait)!,
                members: list,
                sparks: [],
            });
        members(["ada", "cy", "di"]);
        stepSecond(made);
        expect(readShown(made, group)?.players).toEqual(["ada", "cy", "di"]);
        members(["ada", "di"]);
        stepSecond(made);
        expect(readShown(made, group)).toMatchObject({
            players: ["ada", "di"],
            x: [0, 9],
        });
        const id = group.get(GroupTrait)?.id ?? "";
        removePlayer(made.world, made.seated.ada);
        removePlayer(made.world, made.seated.di);
        stepSecond(made);
        expect(findGroupPositions(made.world, id)).toBeNull();
    });

    for (const reason of ["kick", "leave", "rejoin after removal"] as const) {
        it(`revokes a member's positions audience on the quarter-second tick after a ${reason}`, ({
            createTestWorld,
        }) => {
            const made = setUp(
                createTestWorld,
                { ada: 0, cy: 7 },
                defineRoom({ tickRate: 20 }),
            );
            const group = spawnTestGroup(made.world, {
                leader: "ada",
                members: ["ada", "cy"],
            });
            made.step(20);
            const audience = findGroupPositions(
                made.world,
                group.get(GroupTrait)?.id ?? "",
            );
            if (!audience) throw new Error("No group position audience.");
            const members = () =>
                readAudienceMembers(made.world, audience as AudienceEntity);
            expect(members()).toEqual([made.seated.ada, made.seated.cy]);
            const authority = requireAuthority(made.world);
            if (reason === "kick") {
                writeCommand(authority, made.seated.ada, {
                    command: groups.commands.remove,
                    payload: { at: 1, revision: readRoster(group).revision },
                });
            } else if (reason === "leave") {
                writeCommand(authority, made.seated.cy, {
                    command: groups.commands.leave,
                    payload: {},
                });
            } else {
                dropPlayer(made.world, made.seated.cy);
                setTrait(authority, group, GroupTrait, {
                    ...group.get(GroupTrait)!,
                    members: ["ada"],
                    sparks: [],
                });
                spawnTestGroup(made.world, { leader: "cy", members: ["cy"] });
                rejoinPlayer(made.world, made.seated.cy);
            }

            made.step();
            expect(group.get(GroupTrait)?.members).toEqual(["ada"]);
            expect(members()).toEqual([made.seated.ada]);
            expect(readShown(made, group)?.players).toEqual(["ada"]);
        });
    }

    it("keeps no record for a fixture's group, which has no members", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0 });
        spawnTestGroup(made.world, { leader: "" });
        stepSecond(made);
        expect(made.world.query(GroupPositionsTrait)).toHaveLength(0);
    });
});
