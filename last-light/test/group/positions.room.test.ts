// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    addTrait,
    DownedTrait,
    readControlled,
    readPlayerId,
    readUnixSeconds,
    RespawningTrait,
    teleport,
    TransformTrait,
    type Entity,
    readGameSecondsAfter,
} from "@spawnite/engine/core";
import { readWritableWorld } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { GroupTrait } from "../../src/group/group";
import {
    findGroupPositions,
    GroupPositionsTrait,
} from "../../src/group/positions";
import { interestRadius } from "../../src/room";
import { readMapPicture } from "../../src/map/mapPicture";
import { spawnTestGroup } from "./fixtures";

//  The group's positions through a real room under Last Light's interest
//  culling: two members 300 m apart, each past the other's interest, see
//  each other on the map at their place and facing within a second, and a
//  third player's page outside the group receives none of it.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** The character `page`'s player controls on the room. */
function readCharacter(room: TestRoom, page: TestPage): Entity {
    const [character] = readControlled(room.world, page.player);
    if (!character) throw new Error(`${page.name} has no character.`);
    return character;
}

/** The members `page`'s map shows, as its reader reads them. */
function readMembers(page: TestPage) {
    return readMapPicture(page.world, readPlayerId(page.player)).members.map(
        ({ id, x, z, yawRadians }) => ({ id, x, z, yawRadians }),
    );
}

it(
    "shows a member 300 m away on the other's map, at their place, facing and knockout, and nothing to a stranger's page",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: () => null });
        const ada = await room.joinPage({ name: "Ada" });
        const cy = await room.joinPage({ name: "Cy" });
        const bo = await room.joinPage({ name: "Bo" });
        const adaId = readPlayerId(ada.player);
        const cyId = readPlayerId(cy.player);
        const adaCharacter = readCharacter(room, ada);
        const cyCharacter = readCharacter(room, cy);
        const feet = adaCharacter.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada's character has no place.");
        const far = { x: Math.round(feet.x) + 300, z: Math.round(feet.z) };
        const group = await room.runAuthoritativeSystem((step) => {
            teleport(step, cyCharacter, {
                position: new Vector3(far.x, feet.y, far.z),
                rotation: new Quaternion().setFromAxisAngle(
                    new Vector3(0, 1, 0),
                    1,
                ),
                keepVelocity: false,
            });
            return spawnTestGroup(readWritableWorld(room!.world), {
                leader: adaId,
                members: [adaId, cyId],
            });
        });

        //  Within a second, each member's map shows the other.
        const isShown = () =>
            readMembers(ada).some(
                ({ id, x }) => id === cyId && Math.abs(x - far.x) <= 1,
            ) && readMembers(cy).some(({ id }) => id === adaId);
        await room.playUntil(isShown, { maxSeconds: 1 });
        await room.play(0.5);
        const [seen] = readMembers(ada);
        expect(seen).toMatchObject({ id: cyId, yawRadians: 1 });
        expect(Math.abs(seen.x - far.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(seen.z - far.z)).toBeLessThanOrEqual(1);
        expect(readMembers(cy).map(({ id }) => id)).toEqual([adaId]);
        //  Past the interest radius, neither page holds the other's
        //  character: the map reads the group's record alone.
        expect(far.x - feet.x).toBeGreaterThan(interestRadius * 1.4);
        expect(ada.findPageEntity(cyCharacter)).toBeNull();
        expect(cy.findPageEntity(adaCharacter)).toBeNull();

        //  Cy goes down out of Ada's reach: Ada's page reads when the
        //  knockout ends from the record.
        await room.runAuthoritativeSystem((step) => {
            addTrait(step, cyCharacter, DownedTrait);
            addTrait(step, cyCharacter, RespawningTrait, {
                seconds: 180,
                respawnAtSeconds: readGameSecondsAfter(step, 120),
            });
        });
        const readUntil = () => {
            const groupId = group.get(GroupTrait)?.id ?? "";
            const shown = findGroupPositions(ada.world, groupId)?.get(
                GroupPositionsTrait,
            );
            return shown?.knockedOutUntilSeconds[shown.players.indexOf(cyId)];
        };
        await room.playUntil(() => (readUntil() ?? -1) > 0, { maxSeconds: 1 });
        expect(readUntil()).toBeCloseTo(readUnixSeconds(room.world) + 120, -1);

        //  Bo, in no group, never holds the record nor receives a value of
        //  it, nor a member's id from it, the knockout's end included.
        const record = findGroupPositions(
            room.world,
            group.get(GroupTrait)?.id ?? "",
        );
        if (!record) throw new Error("The room keeps no record.");
        expect(bo.findPageEntity(record)).toBeNull();
        expect(bo.isTraitEverReceived(record, GroupPositionsTrait)).toBe(false);
        expect(bo.values.some(({ name }) => name === "groupPositions")).toBe(
            false,
        );
        expect(ada.isTraitEverReceived(record, GroupPositionsTrait)).toBe(true);
    },
);
