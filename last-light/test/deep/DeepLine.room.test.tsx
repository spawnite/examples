// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import {
    dealDamage,
    readControlled,
    readPlayerId,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { readWritableWorld } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { deepEntry } from "@spawnite/assets/sounds";
import { DeepLine, deepLines, DeepSide } from "../../src/deep/DeepLine";
import { giveUp } from "../../src/deep/knockout";
import { game } from "../../src/game";
import { spawnTestLantern } from "../group/fixtures";

//  The Deep's line on a player's page over a real room: a crossing the
//  page watches is named. A rejoin with the character moved past the line,
//  and a knockout that stands it a few metres past the line, watched or
//  on a hidden page, name none and play no swell. test/deep/DeepLine.test.tsx holds the
//  crossings themselves.

const played = vi.hoisted(() => [] as string[]);
//  Each text the line draws, as the HUD's layer would draw it.
const drawn = vi.hoisted(() => [] as string[]);
vi.mock("@spawnite/engine", async (importOriginal) => {
    const Through = ({ children }: { children?: ReactNode }) => <>{children}</>;
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        playSound: (url: string) => {
            played.push(url);
        },
        Hud: Through,
        Panel: Through,
        Stack: Through,
        Text: ({ children }: { children?: string }) => {
            drawn.push(children ?? "");
            return null;
        },
    };
});

//  The west of the map stands in as the Deep; test/gathering/bands.test.ts
//  reads the real bands.
vi.mock("../../src/gathering/bands", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/gathering/bands")>()),
    readBand: (x: number) => (x < 0 ? 1 : 0),
}));

let room: TestRoom | undefined;
afterEach(async () => {
    played.length = 0;
    drawn.length = 0;
    await room?.close();
    room = undefined;
});

/** Metres either side of the line a case stands at, a short move apart,
 *  as a walk or the PvP mark's hold moves a character. */
const inDeep = -1;
const inBowl = 1;

/** A room with Ada's page standing in the bowl and the line drawn over
 *  it, and a move of her woodsman to `x` on the room. */
async function openLine() {
    room = await startTestRoom({ game });
    const testRoom = room;
    const ada = await testRoom.joinPage({ name: "Ada" });
    const [character] = readControlled(testRoom.world, ada.player);
    if (!character) throw new Error("Ada's page has no woodsman.");
    const moveTo = (x: number) =>
        testRoom.runAuthoritativeSystem((step) =>
            teleport(step, character, {
                position: { x, y: 0.5, z: 0 },
                keepVelocity: false,
            }),
        );
    await moveTo(inBowl);
    await testRoom.play(0.5);
    await readyRendererForTest();
    const view = await create(
        <WorldProvider world={ada.world}>
            <DeepLine />
        </WorldProvider>,
    );
    const draw = () => act(() => view.advanceFrames(2, 1 / 60));
    await draw();
    return { testRoom, ada, character, moveTo, view, draw };
}

it("names the Deep and plays its swell as the page watches its character cross", async () => {
    const { testRoom, moveTo, view, draw } = await openLine();
    try {
        await moveTo(inDeep);
        await testRoom.play(0.5);
        await draw();
        expect(drawn).toContain(deepLines[DeepSide.Deep].title);
        expect(played).toEqual([deepEntry]);
    } finally {
        await view.unmount();
    }
}, 60_000);

it("names nothing on a page that rejoins with its character moved past the line", async () => {
    const { testRoom, ada, moveTo, view, draw } = await openLine();
    try {
        await ada.drop();
        await moveTo(inDeep);
        await testRoom.play(1);
        drawn.length = 0;
        await ada.rejoin();
        await testRoom.play(1);
        await draw();
        expect(drawn).not.toContain(deepLines[DeepSide.Deep].title);
        expect(played).toEqual([]);
    } finally {
        await view.unmount();
    }
}, 60_000);

/** Knocks Ada's woodsman out on the room and has her give up, so the
 *  knockout stands it at the edge of her home's light at `homeX`, every
 *  spot of which lies past the line. */
async function standAtHome(
    testRoom: TestRoom,
    ada: TestPage,
    character: Entity,
    homeX: number,
) {
    spawnTestLantern(readWritableWorld(testRoom.world), {
        position: [homeX, 0, 0],
        planter: readPlayerId(ada.player),
    });
    await testRoom.runAuthoritativeSystem((step) =>
        dealDamage(step, character, { amount: 1000 }),
    );
    await testRoom.play(0.5);
    await testRoom.runAuthoritativeSystem((step) => giveUp(step, ada.player));
    await testRoom.play(1);
    expect(character.get(TransformTrait)?.position.x).toBeLessThan(0);
}

it("names nothing on a page that watches a knockout stand its character a few metres past the line", async () => {
    const { testRoom, ada, character, view, draw } = await openLine();
    try {
        drawn.length = 0;
        await standAtHome(testRoom, ada, character, -20);
        await draw();
        expect(drawn).not.toContain(deepLines[DeepSide.Deep].title);
        expect(played).toEqual([]);
    } finally {
        await view.unmount();
    }
}, 60_000);

it("names nothing on a page shown again after a knockout stood its character a few metres past the line", async () => {
    const { testRoom, ada, character, view, draw } = await openLine();
    try {
        //  Hidden through the whole knockout, so the page's first frame
        //  after the show folds the downing and the stand into one.
        await ada.hide();
        await standAtHome(testRoom, ada, character, -20);
        drawn.length = 0;
        await ada.show();
        await testRoom.play(0.5);
        await draw();
        expect(drawn).not.toContain(deepLines[DeepSide.Deep].title);
        expect(played).toEqual([]);
    } finally {
        await view.unmount();
    }
}, 60_000);
