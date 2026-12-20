// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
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
    type AuthoritativeStep,
    type Entity,
    readGameSecondsAfter,
    readSecondsUntil,
} from "@spawnite/engine/core";
import { PartyMemberState } from "@spawnite/engine";
import { readWritableWorld } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { readGroupVitals } from "../../src/hud/GroupVitals";
import { spawnTestGroup } from "../group/fixtures";

//  A knocked-out member's row through a real room under Last Light's
//  interest culling: past the page's reach the row counts the knockout
//  down from the group's record, on the room's clock, and it keeps one
//  count and one state as the member crosses the reach.

let room: TestRoom | undefined;
afterEach(async () => {
    vi.useRealTimers();
    await room?.close();
    room = undefined;
});

/** The character `page`'s player controls on the room. */
function readCharacter(room: TestRoom, page: TestPage): Entity {
    const [character] = readControlled(room.world, page.player);
    if (!character) throw new Error(`${page.name} has no character.`);
    return character;
}

/** Stands `character` at `x`, `z`, by the room's step. */
function place(
    step: AuthoritativeStep,
    character: Entity,
    x: number,
    z: number,
) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("place: the character has no transform.");
    teleport(step, character, {
        position: new Vector3(x, feet.y, z),
        rotation: new Quaternion(),
        keepVelocity: false,
    });
}

/** A room with Ada and Cy in one group, Cy `cyX` metres along x from Ada
 *  and knocked out with `secondsLeft` of the 180 s wait. */
async function openKnockout(cyX: number, secondsLeft: number) {
    room = await startTestRoom({ game, scene: () => null });
    const ada = await room.joinPage({ name: "Ada" });
    const cy = await room.joinPage({ name: "Cy" });
    const adaId = readPlayerId(ada.player);
    const cyId = readPlayerId(cy.player);
    const cyCharacter = readCharacter(room, cy);
    const feet = readCharacter(room, ada).get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's character has no place.");
    const at = { x: feet.x, z: feet.z };
    await room.runAuthoritativeSystem((step) => {
        place(step, cyCharacter, at.x + cyX, at.z);
        spawnTestGroup(readWritableWorld(room!.world), {
            leader: adaId,
            members: [adaId, cyId],
        });
        addTrait(step, cyCharacter, DownedTrait);
        addTrait(step, cyCharacter, RespawningTrait, {
            seconds: 180,
            respawnAtSeconds: readGameSecondsAfter(step, secondsLeft),
        });
    });
    //  Every id the row gives the knockout from the knock on.
    const ids = new Set<string | number>();
    const isRowCounting = () => {
        const timer = readGroupVitals(ada.world)[0]?.downedTimer;
        if (timer) ids.add(timer.id);
        return ids.size > 0;
    };
    await room.playUntil(isRowCounting, { maxSeconds: 2 });
    return { room, ada, cyCharacter, at, ids };
}

it(
    "counts a knockout past the page's reach down from the group's record, on the room's clock",
    { timeout: 180_000 },
    async () => {
        const { room, ada, cyCharacter } = await openKnockout(300, 161);
        //  The device's own clock five minutes slow: the count never reads it.
        vi.setSystemTime(Date.now() - 5 * 60_000);
        await room.play(1);

        expect(ada.findPageEntity(cyCharacter)).toBeNull();
        const [row] = readGroupVitals(ada.world);
        expect(row).toMatchObject({
            state: PartyMemberState.Downed,
            healthFraction: null,
            isInReach: false,
        });
        expect(row.downedTimer?.seconds).toBe(180);
        //  The room's own count of the wait, to the second.
        const left = cyCharacter.get(RespawningTrait)!.respawnAtSeconds;
        const roomLeft = readSecondsUntil(room.world, left);
        expect(
            Math.abs((row.downedTimer?.remainingSeconds ?? 0) - roomLeft),
        ).toBeLessThanOrEqual(1);
        expect(
            Math.abs(readUnixSeconds(ada.world) - readUnixSeconds(room.world)),
        ).toBeLessThan(1);
    },
);

it(
    "keeps one count and one state as a knocked-out member crosses the page's reach, both ways",
    { timeout: 180_000 },
    async () => {
        const { room, ada, cyCharacter, at, ids } = await openKnockout(10, 100);
        await room.play(0.5);
        expect(ada.findPageEntity(cyCharacter)).not.toBeNull();

        const seen: { state: string; left: number }[] = [];
        const watch = async (seconds: number) => {
            for (let sample = 0; sample < seconds * 10; sample++) {
                await room.play(0.1);
                const [row] = readGroupVitals(ada.world);
                seen.push({
                    state: row.state,
                    left: row.downedTimer?.remainingSeconds ?? Number.NaN,
                });
                if (row.downedTimer) ids.add(row.downedTimer.id);
            }
        };
        await room.runAuthoritativeSystem((step) =>
            place(step, cyCharacter, at.x + 300, at.z),
        );
        await watch(2);
        expect(ada.findPageEntity(cyCharacter)).toBeNull();
        await room.runAuthoritativeSystem((step) =>
            place(step, cyCharacter, at.x + 10, at.z),
        );
        await watch(2);
        expect(ada.findPageEntity(cyCharacter)).not.toBeNull();

        //  One knockout, one id, from the knock through both crossings.
        expect(ids.size).toBe(1);
        expect(new Set(seen.map(({ state }) => state))).toEqual(
            new Set([PartyMemberState.Downed]),
        );
        seen.slice(1).forEach(({ left }, at) => {
            //  Never up, and never down more than a second a sample.
            expect(left).toBeLessThanOrEqual(seen[at].left);
            expect(seen[at].left - left).toBeLessThanOrEqual(1);
        });
    },
);
