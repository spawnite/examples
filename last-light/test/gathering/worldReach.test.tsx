// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { expectNeverReceived } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../../src/game";
import { GatheringNodes } from "../../src/gathering/GatheringNodes";
import { GatheringDayTrait } from "../../src/gathering/nodes";
import { NodeKind } from "../../src/gathering/resources";
import {
    GatherSitesTrait,
    type HandPlacedSite,
} from "../../src/gathering/scatter";

//  The gathering's two records on the world stay on the room: no page
//  reads them, and each page builds its scatter from the scene's props. A
//  real room and a player's page, whose traffic carries neither.

const sites: HandPlacedSite[] = [
    {
        id: "test-reach-tree",
        kind: NodeKind.MarkedTree,
        x: 12,
        z: 0,
        tree: { height: 18, age: 1, pick: 0 },
    },
];

function Sites() {
    return <GatheringNodes sites={sites} />;
}

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it(
    "keeps the gathering's day and its hand-placed sites on the room, so no page is sent them",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: Sites });
        await room.joinPage({ name: "Ada" });
        await room.play(1);
        expect(room.world.get(GatherSitesTrait)?.sites).toEqual(sites);
        expect(room.world.has(GatheringDayTrait)).toBe(true);
        expectNeverReceived(
            room,
            ({ name }) => name === "gatheringDay" || name === "gatherSites",
        );
    },
);
