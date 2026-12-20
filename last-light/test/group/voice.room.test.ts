// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    dealDamage,
    DownedTrait,
    readControlled,
    readPlayerId,
    readVoiceRoutes,
    sendCommand,
    teleport,
    TransformTrait,
    type Entity,
    type VoiceTalkAction,
} from "@spawnite/engine/core";
import { readWritableWorld } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { groups } from "../../src/group/groups.plugin";
import { voiceChat } from "../../src/group/voice";
import { spawnTestGroup } from "./fixtures";

//  Who hears whom in a real room of the game: the engine's routing, the
//  function the room runs after its steps, read on the room's world with
//  the players joined, placed and grouped. Nearby speech on V fades from
//  full at 5 m to silence at 35 m, and B reaches the player's own group at
//  any distance and nobody else.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** The character `page`'s player controls on the room. */
function readCharacter(opened: TestRoom, page: TestPage): Entity {
    const [character] = readControlled(opened.world, page.player);
    if (!character) throw new Error(`${page.name} has no character.`);
    return character;
}

/** Stands each page's character `x` metres east of the first one's feet,
 *  on the room, in one step. */
async function standApart(
    opened: TestRoom,
    pages: readonly TestPage[],
    eastMetres: readonly number[],
) {
    const feet = readCharacter(opened, pages[0]).get(TransformTrait)?.position;
    if (!feet) throw new Error(`${pages[0].name}'s character has no place.`);
    const origin = feet.clone();
    await opened.runAuthoritativeSystem((step) =>
        pages.forEach((page, index) =>
            teleport(step, readCharacter(opened, page), {
                position: new Vector3(
                    origin.x + eastMetres[index],
                    origin.y,
                    origin.z,
                ),
                rotation: new Quaternion(),
                keepVelocity: false,
            }),
        ),
    );
}

/** The route `listener` hears `speaker` on with `talkAction`, as its
 *  volume and whether it is placed, or volume 0 for no route. */
function readRoute(
    opened: TestRoom,
    speaker: TestPage,
    listener: TestPage,
    talkAction: VoiceTalkAction,
) {
    const route = readVoiceRoutes(opened.world, voiceChat, {
        talkAction,
    }).find(
        (each) =>
            each.speaker === speaker.player &&
            each.listener === listener.player,
    );
    return { volume: route?.volume ?? 0, isPlaced: route?.isPlaced };
}

/** The volume `listener` hears `speaker` at on `talkAction`, 0 for no
 *  route. */
function readVolume(
    opened: TestRoom,
    speaker: TestPage,
    listener: TestPage,
    talkAction: VoiceTalkAction,
) {
    return readRoute(opened, speaker, listener, talkAction).volume;
}

it("runs the game's voice chat in its room, nearby on V and the party on B", () => {
    expect(game.room?.voice).toBe(voiceChat);
    expect(Object.keys(voiceChat.channels)).toEqual(["nearby", "party"]);
});

it(
    "plays a nearby voice in full to 5 m, softer past it, still just inside 35 m and not at 35 m, from the speaker's side, to anyone, group or not",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: () => null });
        const opened = room;
        const pages = await opened.joinPages(
            ["Ada", "Bo", "Cy", "Di", "Ed", "Flo", "Gus"].map((name) => ({
                name,
            })),
        );
        const [ada, ...listeners] = pages;
        const metres = [4, 5, 6, 20, 34, 35];
        await standApart(opened, pages, [0, ...metres]);

        const volumes = listeners.map((listener) =>
            readVolume(opened, ada, listener, "pushToTalk"),
        );
        //  4 m, 5 m: full. 6 m and 20 m: softer, falling. 34 m: still
        //  heard. 35 m: no route at all.
        expect(volumes.slice(0, 2)).toEqual([1, 1]);
        expect(volumes[2]).toBeLessThan(1);
        expect(volumes[3]).toBeLessThan(volumes[2]);
        expect(volumes[4]).toBeGreaterThan(0);
        expect(volumes[4]).toBeLessThan(volumes[3]);
        expect(volumes[5]).toBe(0);
        expect(
            readRoute(opened, ada, listeners[0], "pushToTalk").isPlaced,
        ).toBe(true);
        //  Nobody is in a group, so B reaches nobody, near or far.
        for (const listener of listeners)
            expect(readVolume(opened, ada, listener, "pushToTalkGroup")).toBe(
                0,
            );
    },
);

it(
    "carries B to a groupmate across the map, flat and in full, and to nobody of another group or none standing beside the speaker",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: () => null });
        const opened = room;
        const [ada, bo, cy, di, ed] = await opened.joinPages([
            { name: "Ada" },
            { name: "Bo" },
            { name: "Cy" },
            { name: "Di" },
            { name: "Ed" },
        ]);
        //  Bo is Ada's groupmate 600 m away. Cy and Di are a group of
        //  their own at her side, and Ed is in no group, beside her too.
        await standApart(opened, [ada, bo, cy, di, ed], [0, 600, 2, 3, 2]);
        const [adaId, boId, cyId, diId] = [ada, bo, cy, di].map((page) =>
            readPlayerId(page.player),
        );
        const world = readWritableWorld(opened.world);
        spawnTestGroup(world, { leader: adaId, members: [adaId, boId] });
        spawnTestGroup(world, { leader: cyId, members: [cyId, diId] });

        expect(readRoute(opened, ada, bo, "pushToTalkGroup")).toEqual({
            volume: 1,
            isPlaced: false,
        });
        expect(readVolume(opened, bo, ada, "pushToTalkGroup")).toBe(1);
        expect(readVolume(opened, cy, di, "pushToTalkGroup")).toBe(1);
        for (const [speaker, listener] of [
            [ada, cy],
            [cy, ada],
            [bo, di],
            [di, bo],
            [ada, ed],
            [ed, ada],
        ] as const)
            expect(
                readVolume(opened, speaker, listener, "pushToTalkGroup"),
            ).toBe(0);
        //  V still reaches everyone at her side, and not the far groupmate.
        for (const listener of [cy, di, ed])
            expect(readVolume(opened, ada, listener, "pushToTalk")).toBe(1);
        expect(readVolume(opened, ada, bo, "pushToTalk")).toBe(0);
    },
);

it(
    "stops B reaching a player the step they leave the group, mid-talk, and keeps the rest of the group",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: () => null });
        const opened = room;
        const [ada, bo, cy] = await opened.joinPages([
            { name: "Ada" },
            { name: "Bo" },
            { name: "Cy" },
        ]);
        await standApart(opened, [ada, bo, cy], [0, 300, 600]);
        const ids = [ada, bo, cy].map((page) => readPlayerId(page.player));
        spawnTestGroup(readWritableWorld(opened.world), {
            leader: ids[0],
            members: ids,
        });
        expect(readVolume(opened, ada, cy, "pushToTalkGroup")).toBe(1);

        const left = sendCommand(cy.world, groups.commands.leave, {});
        expect((await opened.playUntil(left)).status).toBe("accepted");

        expect(readVolume(opened, ada, cy, "pushToTalkGroup")).toBe(0);
        expect(readVolume(opened, cy, ada, "pushToTalkGroup")).toBe(0);
        expect(readVolume(opened, ada, bo, "pushToTalkGroup")).toBe(1);
    },
);

it(
    "lets a knocked-out player call on both keys from where they lie",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: () => null });
        const opened = room;
        const [ada, bo, cy] = await opened.joinPages([
            { name: "Ada" },
            { name: "Bo" },
            { name: "Cy" },
        ]);
        //  Bo is Ada's groupmate across the map, and Cy a stranger 3 m off.
        await standApart(opened, [ada, bo, cy], [0, 600, 3]);
        const ids = [ada, bo].map((page) => readPlayerId(page.player));
        spawnTestGroup(readWritableWorld(opened.world), {
            leader: ids[0],
            members: ids,
        });
        const fallen = readCharacter(opened, ada);
        await opened.runAuthoritativeSystem((step) =>
            dealDamage(step, fallen, { amount: 1_000 }),
        );
        await opened.play(0.5);
        expect(fallen.has(DownedTrait)).toBe(true);

        expect(readVolume(opened, ada, cy, "pushToTalk")).toBe(1);
        expect(readVolume(opened, ada, bo, "pushToTalkGroup")).toBe(1);
        expect(readVolume(opened, cy, ada, "pushToTalk")).toBe(1);
    },
);
