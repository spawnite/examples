// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    readUnixSeconds,
    requireAuthority,
    setTrait,
    WorldProvider,
} from "@spawnite/engine";
import { addPlayer } from "@spawnite/engine/testing";
import { IslandToasts } from "../../src/hud/IslandToasts";
import {
    findIslandRecord,
    IslandAction,
    IslandLogTrait,
    writeIslandLog,
} from "../../src/records/islandRecord";
import { mountIsland, unmountIslands } from "./islandWorld";

//  A line for each purchase or move another player makes, three seconds
//  each, at most three at once.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});

afterEach(async () => {
    vi.useRealTimers();
    await unmountIslands();
    document.body.replaceChildren();
});

/** Ada's island with Ben on it, Ben's palm placed before she came, and the
 *  toasts drawn. */
async function drawToasts() {
    const { world, ada } = await mountIsland();
    const ben = addPlayer(world, { name: "Ben" });
    writeIslandLog(requireAuthority(world), world, {
        player: ben,
        action: IslandAction.Placed,
        thing: "palm",
    });
    render(
        <WorldProvider world={world}>
            <IslandToasts />
        </WorldProvider>,
    );
    const write = (
        player: typeof ada | null,
        action: IslandAction,
        thing: string,
    ) =>
        //  A write between steps takes its authority, which tells the
        //  page to read again once the task's microtasks run.
        act(async () => {
            writeIslandLog(requireAuthority(world), world, {
                player,
                action,
                thing,
            });
            await Promise.resolve();
        });
    return { world, ada, ben, write };
}

function readToasts() {
    return screen.queryAllByRole("status").map((toast) => toast.textContent);
}

it("shows nothing for what the log held before Ada came", async () => {
    await drawToasts();

    expect(readToasts()).toEqual([]);
});

it("shows another player's purchase, and none of Ada's own", async () => {
    const { ada, ben, write } = await drawToasts();

    await write(ada, IslandAction.Planted, "lime");
    await write(ben, IslandAction.Moved, "palm");

    expect(readToasts()).toEqual(["Ben moved a palm"]);
});

it("shows a first sale, Ada's own and the crew's too", async () => {
    const { ada, write } = await drawToasts();

    await write(ada, IslandAction.FirstSold, "citrus-twist");
    await write(null, IslandAction.FirstSold, "lime-juice");

    expect(readToasts()).toEqual([
        "Ada sold the first Citrus Twist",
        "The crew sold the first Lime Juice",
    ]);
});

it("shows the island's first golden fruit, Ada's own too", async () => {
    const { ada, write } = await drawToasts();

    await write(ada, IslandAction.PickedGolden, "lime");

    expect(readToasts()).toEqual(["Ada picked the first golden lime"]);
});

it("shows Ada's own finds on the mangrove trail", async () => {
    const { ada, write } = await drawToasts();

    await write(ada, IslandAction.Found, "map");
    await write(ada, IslandAction.BroughtHome, "map");
    await write(ada, IslandAction.Learned, "page");

    expect(readToasts()).toHaveLength(3);
});

it("leaves a fair's opening and its marks to the fair's banner", async () => {
    const { ada, write } = await drawToasts();

    await write(null, IslandAction.FairOpened, "lime-fair");
    await write(ada, IslandAction.FairMark, "label");

    expect(readToasts()).toEqual([]);
});

it("stacks at most three, the newest last", async () => {
    const { ben, write } = await drawToasts();

    await write(ben, IslandAction.Planted, "lime");
    await write(ben, IslandAction.Planted, "orange");
    await write(ben, IslandAction.Bought, "faster-handle");
    await write(ben, IslandAction.Placed, "palm");

    expect(readToasts()).toEqual([
        "Ben planted an orange tree",
        "Ben bought the faster handle",
        "Ben placed a palm",
    ]);
});

/** Advances the page's clock by this many milliseconds. */
async function wait(milliseconds: number) {
    await act(async () => {
        vi.advanceTimersByTime(milliseconds);
    });
}

it("shows nothing for a log that arrives after Ada came", async () => {
    const { world, ben, write } = await drawToasts();
    const before = readUnixSeconds(world) - 600;

    //  The room's saved log lands on Ada's page after its first frame.
    await act(async () => {
        setTrait(
            requireAuthority(world),
            findIslandRecord(world)!,
            IslandLogTrait,
            {
                entries: [0, 1, 2, 3].map((id) => ({
                    id,
                    action: IslandAction.Placed,
                    thing: "palm",
                    playerId: "cleo",
                    name: "Cleo",
                    atSeconds: before,
                })),
            },
        );
        await Promise.resolve();
    });
    expect(readToasts()).toEqual([]);
    await write(ben, IslandAction.Moved, "palm");

    expect(readToasts()).toEqual(["Ben moved a palm"]);
});

it("takes each line away three seconds after it came", async () => {
    const { ben, write } = await drawToasts();

    await write(ben, IslandAction.Planted, "lime");
    await wait(2000);
    await write(ben, IslandAction.Moved, "palm");
    await wait(999);
    expect(readToasts()).toHaveLength(2);
    await wait(1);
    expect(readToasts()).toEqual(["Ben moved a palm"]);
    await wait(2000);

    expect(readToasts()).toEqual([]);
});
