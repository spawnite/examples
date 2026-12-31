// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import {
    ClipMarkEvent,
    emitEvent,
    readControlled,
    readGameSeconds,
    readLocalCharacter,
    readTickRate,
    sendCommand,
    teleport,
    UpperBodyClipTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    inventory,
    InventoryTrait,
} from "@spawnite/engine/inventory";
import { drainEvents } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { readSiteId } from "../../src/gathering/bands";
import { GatherTrait } from "../../src/gathering/gather";
import { gathering } from "../../src/gathering/gathering.plugin";
import { GatheringNodes } from "../../src/gathering/GatheringNodes";
import { NodeResponses } from "../../src/gathering/NodeResponses";
import { NodeKind, nodeGathers, Tool } from "../../src/gathering/resources";
import type { HandPlacedSite } from "../../src/gathering/scatter";
import { TakeResponses } from "../../src/gathering/TakeResponses";
import { Floor } from "../floor";

//  The gain line on a player's own page over a real room's link, at 0
//  and 100 ms there and back: one line on each accepted strike, which the
//  room's take confirms with no second line while the bag gets the room's
//  pay, and for a strike the room refuses, a line withdrawn in 0.1 s with
//  none after it. test/gathering/ownStrike.test.tsx answers the strike on
//  a world played alone, and ownGain.room.test.tsx reads the prediction
//  over the link.
//  Mocked: the floating text, which records each line and what its
//  handle was asked, and the chips and the sound, which a node run lacks.

const page = vi.hoisted(() => ({
    lines: [] as {
        text: string;
        updates: unknown[];
        dismissed: unknown[];
        /** Her page's game seconds the line showed at, and each dismissal
         *  was asked at. */
        shownAt: number;
        dismissedAt: number[];
    }[],
    /** Her page's game seconds. */
    clock: (): number => 0,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useParticles: () => ({ spawn: () => undefined }),
    useFloatingText: () => ({
        show: ({
            text,
            seconds = 0.75,
        }: {
            text: string;
            seconds?: number;
        }) => {
            const line = {
                text,
                updates: [] as unknown[],
                dismissed: [] as unknown[],
                shownAt: page.clock(),
                dismissedAt: [] as number[],
            };
            page.lines.push(line);
            //  Shows for its seconds on her page's clock, or to the end of
            //  the shortest fade asked, and takes no change once a
            //  dismissal began.
            let endsAt = line.shownAt + seconds;
            const isShowing = () => page.clock() < endsAt;
            return {
                update: (change: unknown) =>
                    line.dismissed.length === 0 &&
                    isShowing() &&
                    line.updates.push(change) > 0,
                dismiss: (options: { fadeSeconds: number }) => {
                    line.dismissed.push(options);
                    line.dismissedAt.push(page.clock());
                    endsAt = Math.min(
                        endsAt,
                        page.clock() + options.fadeSeconds,
                    );
                },
                isShowing,
            };
        },
    }),
    playSound: () => ({ stop: () => undefined, isPlaying: () => false }),
}));

/** A marked tree by the spawn, sized. */
const tree: HandPlacedSite = {
    id: readSiteId(NodeKind.MarkedTree, 12, 0),
    kind: NodeKind.MarkedTree,
    x: 12,
    z: 0,
    tree: { height: 18, age: 1, pick: 0 },
};
const sites = [tree];

function Stand() {
    return (
        <>
            <Floor />
            <GatheringNodes sites={sites} />
        </>
    );
}

let room: TestRoom | undefined;
const undo: (() => unknown)[] = [];
afterEach(async () => {
    for (const each of undo.splice(0).reverse()) await each();
    await room?.close();
    room = undefined;
    page.lines.length = 0;
    page.clock = () => 0;
});

interface Opened {
    room: TestRoom;
    ada: TestPage;
    own: Entity;
    keeper: Entity;
    /** Plays the room and Ada's page `seconds`, a frame of her page's
     *  views at a time. */
    play: (seconds: number) => Promise<void>;
}

/** A room and Ada's page over a link of `latencyMilliseconds`, her keeper
 *  beside the tree with the hatchet in hand, and her page's answers to
 *  hits and takes mounted. */
async function openRoom(latencyMilliseconds: number): Promise<Opened> {
    room = await startTestRoom({ game, scene: Stand });
    const opened = room;
    const [ada] = await opened.joinPages([
        { name: "Ada", link: { latencyMilliseconds } },
    ]);
    if (!ada) throw new Error("Ada did not join.");
    await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
        maxSeconds: 5,
    });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no keeper on the room.");
    await opened.runAuthoritativeSystem((step) => {
        teleport(step, keeper, {
            position: { x: tree.x - 1, y: 1, z: tree.z },
        });
        addItem(step, keeper, { item: Tool.Axe, count: 1 });
    });
    await opened.play(1);
    const own = readLocalCharacter(ada.world);
    if (!own) throw new Error("Ada's page has no own keeper.");
    const hotbarSlot =
        keeper
            .get(InventoryTrait)
            ?.stacks.findIndex((stack) => stack?.item === Tool.Axe) ?? -1;
    void sendCommand(
        ada.world,
        inventory.commands.select,
        { hotbarSlot },
        { entity: own },
    );
    await opened.play(1);
    page.clock = () => readGameSeconds(ada.world);
    await readyRendererForTest();
    const view = await create(
        <WorldProvider world={ada.world}>
            <NodeResponses />
            <TakeResponses />
        </WorldProvider>,
    );
    undo.push(() => act(() => view.unmount()));
    //  A frame a step, the shortest time the room plays.
    const frameSeconds = 1 / readTickRate(opened.world);
    const play = async (seconds: number) => {
        for (let left = seconds; left > 1e-9; left -= frameSeconds) {
            await opened.play(frameSeconds);
            //  The events her page's step held, as a page's game hands
            //  them to its views each frame.
            await act(async () => {
                drainEvents(ada.world);
            });
            await act(() => view.advanceFrames(1, frameSeconds));
        }
    };
    return { room: opened, ada, own, keeper, play };
}

/** Swings at the tree from Ada's page and plays to her page's strike,
 *  then raises the strike mark on her drawn body there, as the view
 *  draws it. Throws where her page never reaches a strike still to land,
 *  and where a line showed before the mark. */
async function swingToStrike({ ada, own, play }: Opened) {
    const shownBefore = page.lines.length;
    void sendCommand(
        ada.world,
        gathering.commands.swing,
        {
            kind: tree.kind,
            x: Math.round(tree.x * 10),
            z: Math.round(tree.z * 10),
        },
        { entity: own },
    );
    let isAtStrike = false;
    for (let frame = 0; frame < 40 && !isAtStrike; frame++) {
        await play(1 / readTickRate(ada.world));
        const strikeAt = own.get(GatherTrait)?.strikeAtSeconds;
        isAtStrike =
            strikeAt !== null &&
            strikeAt !== undefined &&
            readGameSeconds(ada.world) >= strikeAt;
    }
    if (!isAtStrike)
        throw new Error("Ada's page never reached a strike still to land.");
    expect(page.lines).toHaveLength(shownBefore);
    const upper = own.get(UpperBodyClipTrait);
    if (!upper) throw new Error("Ada's keeper plays no stroke.");
    emitEvent(
        ada.world,
        ClipMarkEvent,
        {
            clip: upper.name,
            mark: "strike",
            seconds: nodeGathers[tree.kind].strikeSeconds,
            play: upper.plays,
        },
        { entity: own },
    );
    await act(async () => {
        drainEvents(ada.world);
    });
    expect(page.lines).toHaveLength(shownBefore + 1);
}

/** Plays out the swing's recovery, so the next may start. */
async function recover({ play }: Opened) {
    const gather = nodeGathers[tree.kind];
    await play(gather.swingSeconds + gather.recoverySeconds);
}

for (const latencyMilliseconds of [0, 100])
    it(
        `shows one line on each accepted strike, confirmed by the room's take with none after it, at ${latencyMilliseconds} ms`,
        { timeout: 180_000 },
        async () => {
            const opened = await openRoom(latencyMilliseconds);
            const { item } = nodeGathers[tree.kind];
            for (let stroke = 0; stroke < 2; stroke++) {
                const before = countItem(opened.keeper, item);
                await swingToStrike(opened);
                //  On the strike, before the room's take: one line.
                expect(page.lines).toHaveLength(stroke + 1);
                await recover(opened);
                const paid = countItem(opened.keeper, item) - before;
                expect(paid).toBeGreaterThan(0);
                const line = page.lines[stroke];
                expect(line?.text).toMatch(/^\+\d+ /);
                const shownCount = Number(
                    /^\+(\d+)/.exec(line?.text ?? "")?.[1],
                );
                //  The room's take stood for it: no second line, its count
                //  the room's, and it was never withdrawn.
                expect(page.lines).toHaveLength(stroke + 1);
                expect(line?.dismissed).toEqual([]);
                if (shownCount !== paid)
                    expect(line?.updates.at(-1)).toMatchObject({
                        text: expect.stringContaining(`+${paid} `),
                    });
            }
        },
    );

it(
    "withdraws the line of a strike the room refuses in 0.1 s, with no second line, at 100 ms",
    { timeout: 180_000 },
    async () => {
        const opened = await openRoom(100);
        const { item } = nodeGathers[tree.kind];
        const before = countItem(opened.keeper, item);
        await swingToStrike(opened);
        expect(page.lines).toHaveLength(1);
        //  Her keeper stands 3 m off the tree on the room before its
        //  strike lands there, which Ada's page hears only after its own
        //  strike.
        await opened.room.runAuthoritativeSystem((step) => {
            teleport(step, opened.keeper, {
                position: { x: tree.x - 4, y: 1, z: tree.z },
            });
        });
        await recover(opened);
        expect(countItem(opened.keeper, item)).toBe(before);
        expect(page.lines).toHaveLength(1);
        const [line] = page.lines;
        expect(line?.dismissed).toEqual([{ fadeSeconds: 0.1 }]);
        //  Withdrawn on the frame after the room's word, within the lead
        //  and a round trip of the drawn strike: 0.25 s measured here, at
        //  a frame a step.
        expect((line?.dismissedAt[0] ?? 0) - (line?.shownAt ?? 0)).toBeLessThan(
            0.3,
        );
    },
);
