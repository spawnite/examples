// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    addTrait,
    DownedTrait,
    HealthTrait,
    readLocalPlayer,
    readPlayerId,
    requireAuthority,
    RespawningTrait,
    setTrait,
    teleport,
    TransformTrait,
    type Entity,
    readGameSecondsAfter,
} from "@spawnite/engine/core";
import { PartyMemberState } from "@spawnite/engine";
import { findPlayerGroup, GroupTrait } from "../../src/group/group";
import { GroupViewTrait } from "../../src/group/view";
import { readGroupVitals, readRowState } from "../../src/hud/GroupVitals";
import {
    dropPlayer,
    editTraitForTest,
    WorldRole,
} from "@spawnite/engine/testing";
import { spawnTestGroup } from "../group/fixtures";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";

//  The group's rows on a member's page: the other members, each one here
//  with their health, one knocked down said so, and one not in the room
//  said away.

it(
    "reads each other member's health, a downed one, and one not in the room",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: 300, lanterns: [[80, 80]] });
        const ada = joinKeeper(night.world, { name: "ada" });
        const bo = joinKeeper(night.world, { name: "bo" });
        night.step(1 / 60);
        const self = readLocalPlayer(night.world);
        if (!self) throw new Error("No local player.");
        const selfId = readPlayerId(self);
        const other = self === ada.player ? bo : ada;
        const otherId = readPlayerId(other.player);
        const authority = requireAuthority(night.world);
        if (!self.has(GroupViewTrait))
            addTrait(authority, self, GroupViewTrait);
        const view = self.get(GroupViewTrait);
        if (!view) throw new Error("No group view.");
        setTrait(authority, self, GroupViewTrait, {
            ...view,
            requests: [],
            invitations: [],
            heldJoins: [],
            offers: [],
            log: [],
            members: [
                { player: selfId, name: "self", isCounted: true },
                { player: otherId, name: "other", isCounted: true },
                { player: "cy", name: "Cy", isCounted: true },
            ],
        });
        const health = other.character.get(HealthTrait);
        if (!health) throw new Error("No health.");
        setTrait(authority, other.character, HealthTrait, {
            ...health,
            current: health.maximum / 2,
        });
        night.step(1 / 60);

        expect(readGroupVitals(night.world)).toEqual([
            {
                key: otherId,
                name: "other",
                healthFraction: 0.5,
                state: PartyMemberState.Up,
                isInReach: false,
            },
            {
                key: "cy",
                name: "Cy",
                healthFraction: null,
                state: PartyMemberState.Disconnected,
                isInReach: false,
            },
        ]);

        addTrait(authority, other.character, DownedTrait);
        night.step(1 / 60);
        expect(readGroupVitals(night.world)[0].state).toBe(
            PartyMemberState.Downed,
        );

        //  A dropped connection the room holds reads away, downed or not.
        dropPlayer(night.world, other.player);
        night.step(1 / 60);
        expect(readGroupVitals(night.world)[0]).toMatchObject({
            healthFraction: null,
            state: PartyMemberState.Disconnected,
        });
    },
);

it(
    "reads a member's health on another member's page, from what the room streams",
    { timeout: 60_000 },
    async () => {
        const night = await openNight({
            second: 300,
            lanterns: [[80, 80]],
            role: WorldRole.Room,
        });
        const ada = joinKeeper(night.world, { name: "ada" });
        const bo = joinKeeper(night.world, { name: "bo" });
        night.step(1 / 60);
        const page = await night.joinPage({ player: ada.player });
        const adaId = readPlayerId(ada.player);
        const boId = readPlayerId(bo.player);
        spawnTestGroup(night.world, { leader: adaId, members: [adaId, boId] });
        night.step(0.5);
        page.receive();

        const rows = readGroupVitals(page.world);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            key: boId,
            healthFraction: 1,
            state: PartyMemberState.Up,
        });
    },
);

/** Stands `character` at `x`, `z` on the room, by its authority. */
function place(
    world: Parameters<typeof requireAuthority>[0],
    character: Entity,
    x: number,
    z: number,
) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("place: the character has no transform.");
    teleport(requireAuthority(world), character, {
        position: new Vector3(x, feet.y, z),
        rotation: new Quaternion(),
        keepVelocity: false,
    });
}

/** Lays `character` down on the room with `secondsLeft` of the knockout's
 *  180 s to wait, as the engine's respawn does. */
function knockOut(
    world: Parameters<typeof requireAuthority>[0],
    character: Entity,
    secondsLeft: number,
) {
    const authority = requireAuthority(world);
    addTrait(authority, character, DownedTrait);
    addTrait(authority, character, RespawningTrait, {
        seconds: 180,
        respawnAtSeconds: readGameSecondsAfter(world, secondsLeft),
    });
}

/** A room with Ada's page joined and Ada and Bo in one group, Bo's
 *  character at `boX` metres along x from Ada's. */
async function openGroup(boX: number) {
    const night = await openNight({
        second: 300,
        lanterns: [[80, 80]],
        role: WorldRole.Room,
    });
    const ada = joinKeeper(night.world, { name: "ada" });
    const bo = joinKeeper(night.world, { name: "bo" });
    night.step(1 / 60);
    const page = await night.joinPage({ player: ada.player });
    const adaId = readPlayerId(ada.player);
    const boId = readPlayerId(bo.player);
    spawnTestGroup(night.world, { leader: adaId, members: [adaId, boId] });
    const feet = ada.character.get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's character has no place.");
    place(night.world, bo.character, feet.x + boX, feet.z);
    night.step(0.5);
    page.receive();
    return { night, page, ada, bo, feet };
}

it(
    "says a knocked-out member is in reach of the player's touch, and not from further",
    { timeout: 60_000 },
    async () => {
        const { night, page, bo, feet } = await openGroup(1.5);
        knockOut(night.world, bo.character, 120);
        night.step(0.5);
        page.receive();
        //  In reach, the revive key says where they are, not a distance.
        const [near] = readGroupVitals(page.world);
        expect(near.isInReach).toBe(true);
        expect(near.distance).toBeUndefined();

        place(night.world, bo.character, feet.x + 6, feet.z);
        night.step(0.5);
        page.receive();
        expect(readGroupVitals(page.world)[0]).toMatchObject({
            isInReach: false,
            distance: 6,
        });
    },
);

it(
    "gives one knockout one id, from the step it lands on the page on",
    { timeout: 60_000 },
    async () => {
        const { night, page, bo } = await openGroup(10);
        knockOut(night.world, bo.character, 120);
        //  Tick by tick through the room's next writes of the record.
        const ids = new Set<string | number>();
        let wasDown = false;
        for (let tick = 0; tick < 60; tick++) {
            night.step(1 / 60);
            page.receive();
            const [row] = readGroupVitals(page.world);
            wasDown ||= row.state === PartyMemberState.Downed;
            if (row.downedTimer) ids.add(row.downedTimer.id);
        }
        expect(wasDown).toBe(true);
        expect(ids.size).toBe(1);
    },
);

it(
    "measures a knocked-out member's distance from the group's record, past the page's reach too",
    { timeout: 60_000 },
    async () => {
        const { night, page, bo, feet } = await openGroup(40);
        expect(readGroupVitals(page.world)[0].distance).toBeUndefined();

        knockOut(night.world, bo.character, 120);
        night.step(0.5);
        page.receive();
        expect(readGroupVitals(page.world)[0]).toMatchObject({
            state: PartyMemberState.Downed,
            distance: 40,
        });

        //  Past the page's 60 m reach, where only the record places them;
        //  the scene's ground ends at 50 m.
        place(night.world, bo.character, feet.x + 45, feet.z + 45);
        night.step(0.5);
        page.receive();
        expect(readGroupVitals(page.world)[0]).toMatchObject({
            state: PartyMemberState.Downed,
            distance: 64,
        });
    },
);

it(
    "gives no distance to a knocked-out player the group's record no longer holds, while the page's view and the places lag",
    { timeout: 60_000 },
    async () => {
        const { night, page, ada, bo } = await openGroup(40);
        knockOut(night.world, bo.character, 120);
        night.step(0.5);
        page.receive();
        expect(readGroupVitals(page.world)[0].distance).toBe(40);

        //  Bo leaves: the group's record changes at once, while the view
        //  and the group's places reach the page at their next write.
        const boId = readPlayerId(bo.player);
        const group = findPlayerGroup(page.world, readPlayerId(ada.player));
        if (!group) throw new Error("Ada's page holds no group.");
        const record = editTraitForTest(group, GroupTrait);
        if (!record) throw new Error("The group has no record.");
        record.members = record.members.filter((id) => id !== boId);
        expect(readGroupVitals(page.world)[0]).toMatchObject({ key: boId });
        expect(readGroupVitals(page.world)[0].distance).toBeUndefined();
    },
);

it(
    "offers no revive on the row of a player the group's record no longer holds, beside them",
    { timeout: 60_000 },
    async () => {
        const { night, page, ada, bo } = await openGroup(1.5);
        knockOut(night.world, bo.character, 120);
        night.step(0.5);
        page.receive();
        expect(readGroupVitals(page.world)[0].isInReach).toBe(true);

        const boId = readPlayerId(bo.player);
        const group = findPlayerGroup(page.world, readPlayerId(ada.player));
        if (!group) throw new Error("Ada's page holds no group.");
        const record = editTraitForTest(group, GroupTrait);
        if (!record) throw new Error("The group has no record.");
        record.members = record.members.filter((id) => id !== boId);
        expect(readGroupVitals(page.world)[0]).toMatchObject({
            key: boId,
            isInReach: false,
        });
    },
);

describe("a member's row", () => {
    const member = {
        key: "bo",
        name: "Bo",
        healthFraction: 0.8,
        state: PartyMemberState.Up,
        isInReach: false,
    };

    it("is filled by the member's health, red when low, and empty past the page's reach", () => {
        expect(readRowState(member)).toEqual({
            fill: 0.8,
            isDanger: false,
            words: "",
        });
        expect(readRowState({ ...member, healthFraction: 0.29 }).isDanger).toBe(
            true,
        );
        expect(readRowState({ ...member, healthFraction: null })).toEqual({
            fill: 0,
            isDanger: false,
            words: "",
        });
    });

    it("says a knocked-out member's wait and distance in words, the wait filling it", () => {
        expect(
            readRowState({
                ...member,
                state: PartyMemberState.Downed,
                downedTimer: { id: 1, seconds: 180, remainingSeconds: 134 },
                distance: 40,
            }),
        ).toEqual({
            fill: 134 / 180,
            isDanger: true,
            words: "Knocked out · 2:14 · 40 m",
        });
        expect(
            readRowState({ ...member, state: PartyMemberState.Downed }).words,
        ).toBe("Knocked out");
    });

    it("says a member who left is away", () => {
        expect(
            readRowState({ ...member, state: PartyMemberState.Disconnected }),
        ).toEqual({ fill: 0, isDanger: false, words: "Away" });
    });
});
