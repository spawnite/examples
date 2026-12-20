// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { use, useEffect, useRef } from "react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { test, type CreateTestWorld } from "@spawnite/engine/testing";
import {
    CoverWarmBound,
    coverKinds,
    coverMountLimitSeconds,
    coverWarmLimitSeconds,
    listSiteKindsNear,
    readCoverWarmCuts,
    ShadeHerds,
} from "../../src/night/Night";
import { ShadeKind } from "../../src/night/shades";
import { isGuardianSite, landmarkSites } from "../../src/landmarks/sites";
import { creatureFiles, type BakedKind } from "../../src/creatures/kinds";
import { cycleSeconds, readCycleClock } from "../../src/night/clock";

//  The herds a new player meets in the first minutes warm under the
//  loading screen, which waits on them; every other kind warms once the
//  bell's window has stood open a while, never in the first frames after
//  the lift, where each kind's bake and programs cost 50 to 160 ms frames.

/** The kinds whose herds mounted, in order. */
const mounted = vi.hoisted(() => [] as string[]);
/** Whether a herd's warm-up waits for the test, and each waiting kind's
 *  call that finishes it. */
const herdWarm = vi.hoisted(() => ({
    isHeld: false,
    /** Whether each herd tells its first drawn frame, as under the first
     *  loading screen, in place of its warm-up. */
    isByFirstDrawn: false,
    waiting: new Map<string, () => void>(),
    /** Kinds whose herd never draws: one whose model never resolves, so it
     *  suspends for good, or one that renders nothing and never reports. */
    never: new Map<string, "suspends" | "silent">(),
    /** The model a suspended herd waits on, and the call that resolves
     *  it, made anew by each case. */
    stuck: new Promise<void>(() => undefined),
    resolve: (): void => undefined,
}));
/** Each inspect read the night's views register, by its name. */
const inspected = vi.hoisted(() => new Map<string, () => unknown>());
/** The kinds whose herds unmounted, in order. */
const unmounted = vi.hoisted(() => [] as string[]);
/** Each load hold's last state, by its name. */
const holds = vi.hoisted(() => new Map<string, boolean>());
/** The page's load, as the engine's store holds it. */
const load = vi.hoisted(() => ({
    ready: false,
    listeners: new Set<() => void>(),
}));
/** The clock the bell reads, as the night's plugin reads it. */
const bell = vi.hoisted(() => ({ second: 0 }));
/** Where the page's own character stands, or none. */
const own = vi.hoisted(() => ({
    at: null as { x: number; y: number; z: number } | null,
}));

vi.mock("../../src/creatures/herds", () => ({
    ShadeHerd: ({
        kind,
        onMounted,
        onFirstDrawn,
        onWarmed,
    }: {
        kind: string;
        onMounted?: () => void;
        onFirstDrawn?: () => void;
        onWarmed?: () => void;
    }) => {
        const never = herdWarm.never.get(kind);
        if (never === "suspends") use(herdWarm.stuck);
        const warmed = useRef(onWarmed);
        warmed.current = herdWarm.isByFirstDrawn ? onFirstDrawn : onWarmed;
        const mountedNow = useRef(onMounted);
        mountedNow.current = onMounted;
        useEffect(() => {
            if (never === "silent") return;
            mounted.push(kind);
            mountedNow.current?.();
            const warm = () => warmed.current?.();
            //  Held for the test to finish the warm-up, or at once.
            if (herdWarm.isHeld) herdWarm.waiting.set(kind, warm);
            else warm();
            return () => {
                unmounted.push(kind);
            };
        }, [kind, never]);
        return null;
    },
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const { useSyncExternalStore } = await import("react");
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        useLoadingHold: (name: string, isHolding: boolean) => {
            holds.set(name, isHolding);
        },
        useInspect: (name: string, read: () => unknown) => {
            inspected.set(name, read);
        },
        useLoading: (select: (state: { ready: boolean }) => unknown) =>
            useSyncExternalStore(
                (listener) => {
                    load.listeners.add(listener);
                    return () => load.listeners.delete(listener);
                },
                () => select({ ready: load.ready }),
            ),
        useModel: () => ({ scene: null, animations: [] }),
        readLocalCharacter: () =>
            own.at && { get: () => ({ position: own.at }) },
    };
});
vi.mock("../../src/night/night.plugin", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/night/night.plugin")>()),
    readBellClock: () => readCycleClock(bell.second),
}));

const it = test;

const bakedKinds = Object.keys(creatureFiles) as BakedKind[];
const laterKinds = bakedKinds.filter((kind) => !coverKinds.includes(kind));

function setReady(ready: boolean) {
    load.ready = ready;
    for (const listener of load.listeners) listener();
}

it("warms the first minutes' kinds under the loading screen and holds it until they have", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    mounted.length = 0;
    holds.clear();
    herdWarm.isHeld = true;
    setReady(false);
    bell.second = 0;
    const page = await create(
        <WorldProvider world={world}>
            <ShadeHerds />
        </WorldProvider>,
    );
    await act(async () => page.advanceFrames(2, 0.1));

    expect([...mounted].sort()).toEqual([...coverKinds].sort());
    //  Held while they warm, until each has.
    expect([...holds.values()]).toEqual([true]);
    const [first, second] = [...herdWarm.waiting.values()];
    await act(async () => first());
    expect([...holds.values()]).toEqual([true]);
    await act(async () => second());
    expect([...holds.values()]).toEqual([false]);
    herdWarm.isHeld = false;
    herdWarm.waiting.clear();
    await act(async () => page.unmount());
});

it("lets the loading screen go once each first kind's herd has drawn its first frame under it", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    mounted.length = 0;
    holds.clear();
    herdWarm.isHeld = true;
    herdWarm.isByFirstDrawn = true;
    onTestFinished(() => {
        herdWarm.isHeld = false;
        herdWarm.isByFirstDrawn = false;
        herdWarm.waiting.clear();
    });
    setReady(false);
    bell.second = 0;
    const page = await create(
        <WorldProvider world={world}>
            <ShadeHerds />
        </WorldProvider>,
    );
    await act(async () => page.advanceFrames(2, 0.1));
    expect([...holds.values()]).toEqual([true]);
    const [first, second] = [...herdWarm.waiting.values()];
    await act(async () => first());
    expect([...holds.values()]).toEqual([true]);
    await act(async () => second());
    expect([...holds.values()]).toEqual([false]);
    await act(async () => page.unmount());
});

/** Mounts the herds under the loading screen with every first kind's
 *  warm-up held, `stuck` never drawing as `never` says, its model resolving
 *  `resolveSeconds` in where it suspends, and returns the page with its
 *  hold's state just before and at `limitSeconds`. */
async function holdPastTheBound(
    createTestWorld: CreateTestWorld,
    stuck: BakedKind,
    never: "held" | "suspends" | "silent",
    limitSeconds: number,
    resolveSeconds?: number,
) {
    const { world } = createTestWorld();
    mounted.length = 0;
    unmounted.length = 0;
    holds.clear();
    herdWarm.isHeld = true;
    herdWarm.waiting.clear();
    herdWarm.never.clear();
    if (never !== "held") herdWarm.never.set(stuck, never);
    herdWarm.stuck = new Promise<void>((resolve) => {
        herdWarm.resolve = resolve;
    });
    //  The next test starts with every herd warming at once.
    onTestFinished(() => {
        herdWarm.isHeld = false;
        herdWarm.waiting.clear();
        herdWarm.never.clear();
        herdWarm.resolve();
    });
    setReady(false);
    bell.second = 0;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const cutsBefore = readCoverWarmCuts().length;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
        const page = await create(
            <WorldProvider world={world}>
                <ShadeHerds />
            </WorldProvider>,
        );
        await act(async () => page.advanceFrames(2, 0.1));
        //  Every other first kind warms; the stuck one never does.
        const warmOthers = async () => {
            for (const [kind, finish] of herdWarm.waiting)
                if (kind !== stuck) await act(async () => finish());
        };
        await warmOthers();
        let passed = 0;
        const pass = async (seconds: number) => {
            passed += seconds;
            await act(async () => {
                vi.advanceTimersByTime(seconds * 1000);
            });
        };
        if (resolveSeconds !== undefined) {
            await pass(resolveSeconds);
            herdWarm.never.clear();
            await act(async () => {
                herdWarm.resolve();
                await herdWarm.stuck;
            });
            await act(async () => page.advanceFrames(2, 0.1));
            await warmOthers();
        }
        await pass(limitSeconds - passed - 0.1);
        const before = [...holds.values()];
        await pass(0.1);
        const at = [...holds.values()];
        return {
            page,
            before,
            at,
            cuts: readCoverWarmCuts().slice(cutsBefore),
            warnings: warn.mock.calls.map((call) => String(call[0])),
        };
    } finally {
        vi.useRealTimers();
        warn.mockRestore();
    }
}

/** The first kinds still cold, as the warm-up's inspect read gives them. */
function readCold() {
    const read = inspected.get("the first creatures' warm-up");
    if (!read) throw new Error("The warm-up registered no inspect read.");
    return (read() as { cold: string[] }).cold;
}

it("lets the loading screen go 10 s after every first herd mounted, naming the kind whose warm-up never drew, and keeps that herd to warm after the lift", async ({
    createTestWorld,
}) => {
    const [stuck] = coverKinds;
    const { page, before, at, cuts, warnings } = await holdPastTheBound(
        createTestWorld,
        stuck,
        "held",
        coverWarmLimitSeconds,
    );
    //  The warm-up lifts 0.76 s later on the mean; 10 s is five times
    //  its 2 s of herd warm-up under the screen.
    expect(coverWarmLimitSeconds).toBe(10);
    expect(before).toEqual([true]);
    expect(at).toEqual([false]);
    expect(cuts).toEqual([{ bound: CoverWarmBound.WarmUp, kinds: [stuck] }]);
    expect(
        warnings.filter(
            (line) =>
                line.includes(CoverWarmBound.WarmUp) && line.includes(stuck),
        ),
    ).toHaveLength(1);
    expect(readCold()).toEqual([stuck]);
    //  Its herd stays through the lift, and its warm-up finishes after.
    setReady(true);
    await act(async () => page.advanceFrames(2, 0.1));
    expect(unmounted).not.toContain(stuck);
    const finish = herdWarm.waiting.get(stuck);
    expect(finish).toBeDefined();
    await act(async () => finish?.());
    expect(readCold()).toEqual([]);
    expect([...holds.values()]).toEqual([false]);
    await act(async () => page.unmount());
});

it("counts the warm-up's 10 s from the mount, so a model that resolves late still holds the screen through its warm-up", async ({
    createTestWorld,
}) => {
    const [, stuck] = coverKinds;
    //  Its model resolves 30 s in, then its warm-up never draws: the bound
    //  trips 10 s after the mount, not 10 s after the hold.
    const { page, before, at, cuts } = await holdPastTheBound(
        createTestWorld,
        stuck,
        "suspends",
        30 + coverWarmLimitSeconds,
        30,
    );
    expect(before).toEqual([true]);
    expect(at).toEqual([false]);
    expect(cuts).toEqual([{ bound: CoverWarmBound.WarmUp, kinds: [stuck] }]);
    await act(async () => page.unmount());
});

it("drops the mount bound once every herd has mounted, so one that mounts at 59 s still warms for 10 s", async ({
    createTestWorld,
}) => {
    const [, stuck] = coverKinds;
    const { page, before, at, cuts } = await holdPastTheBound(
        createTestWorld,
        stuck,
        "suspends",
        59 + coverWarmLimitSeconds,
        59,
    );
    expect(before).toEqual([true]);
    expect(at).toEqual([false]);
    expect(cuts).toEqual([{ bound: CoverWarmBound.WarmUp, kinds: [stuck] }]);
    await act(async () => page.unmount());
});

it("lets the loading screen go 60 s after it held when a first kind's model never resolves, and warms it once it does", async ({
    createTestWorld,
}) => {
    const [, stuck] = coverKinds;
    const { page, before, at, cuts, warnings } = await holdPastTheBound(
        createTestWorld,
        stuck,
        "suspends",
        coverMountLimitSeconds,
    );
    expect(coverMountLimitSeconds).toBe(60);
    expect(before).toEqual([true]);
    expect(at).toEqual([false]);
    expect(cuts).toEqual([{ bound: CoverWarmBound.Mount, kinds: [stuck] }]);
    expect(
        warnings.filter(
            (line) =>
                line.includes(CoverWarmBound.Mount) &&
                line.includes(`${stuck}'s model had not loaded`),
        ),
    ).toHaveLength(1);
    expect(mounted).not.toContain(stuck);
    //  Its model resolves after the lift: the herd mounts and warms.
    setReady(true);
    herdWarm.never.clear();
    await act(async () => {
        herdWarm.resolve();
        await herdWarm.stuck;
    });
    await act(async () => page.advanceFrames(2, 0.1));
    expect(mounted).toContain(stuck);
    await act(async () => herdWarm.waiting.get(stuck)?.());
    expect(readCold()).toEqual([]);
    await act(async () => page.unmount());
});

it("lets the loading screen go 60 s after it held when a first kind never mounts", async ({
    createTestWorld,
}) => {
    const [stuck] = coverKinds;
    const { page, before, at, cuts } = await holdPastTheBound(
        createTestWorld,
        stuck,
        "silent",
        coverMountLimitSeconds,
    );
    expect(before).toEqual([true]);
    expect(at).toEqual([false]);
    expect(cuts).toEqual([{ bound: CoverWarmBound.Mount, kinds: [stuck] }]);
    await act(async () => page.unmount());
});

it("warms no other kind in play until the bell's window has stood open", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    mounted.length = 0;
    setReady(true);
    //  Noon: the bell's window shut.
    bell.second = 0;
    const page = await create(
        <WorldProvider world={world}>
            <ShadeHerds />
        </WorldProvider>,
    );
    await act(async () => page.advanceFrames(20, 0.1));
    expect(
        mounted.filter((kind) => laterKinds.includes(kind as BakedKind)),
    ).toEqual([]);

    //  The bell's window open, through its first quiet seconds.
    const opens = findBellOpen();
    bell.second = opens;
    for (
        let frame = 0;
        frame < 80 && mounted.length < bakedKinds.length;
        frame++
    )
        await act(async () => {
            bell.second += 1;
            await page.advanceFrames(10, 0.1);
            await new Promise((done) => setTimeout(done, 0));
        });
    expect(
        mounted.filter((kind) => laterKinds.includes(kind as BakedKind)).length,
    ).toBeGreaterThan(0);
    await act(async () => page.unmount());
});

/** A second of the cycle at which the bell's window is open. */
function findBellOpen() {
    for (let second = 0; second < 7200; second += 5)
        if (readCycleClock(second).isBellOpen) return second;
    throw new Error("The cycle opens no bell window.");
}

it("names a fort's guardian and guards once the player nears it, and none far off", () => {
    const fort = landmarkSites.find(isGuardianSite);
    if (!fort) throw new Error("The map holds no fort.");
    const near = listSiteKindsNear(landmarkSites, fort.middle, 0);
    expect(near).toContain(ShadeKind.Guardian);
    expect(listSiteKindsNear(landmarkSites, { x: 1e6, z: 1e6 }, 100)).toEqual(
        [],
    );
});

it("warms a site's kinds by day as the player walks to it, before any bell", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    mounted.length = 0;
    setReady(true);
    bell.second = 0;
    const fort = landmarkSites.find(isGuardianSite);
    if (!fort) throw new Error("The map holds no fort.");
    own.at = { x: fort.middle.x, y: 0, z: fort.middle.z };
    const page = await create(
        <WorldProvider world={world}>
            <ShadeHerds />
        </WorldProvider>,
    );
    for (
        let frame = 0;
        frame < 40 && !mounted.includes(ShadeKind.Guardian);
        frame++
    )
        await act(async () => {
            await page.advanceFrames(10, 0.1);
            await new Promise((done) => setTimeout(done, 0));
        });
    own.at = null;
    expect(mounted).toContain(ShadeKind.Guardian);
    await act(async () => page.unmount());
});

it("warms the later kinds once the bell's window has stood open its seconds on its clock, however slow the frames", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    mounted.length = 0;
    setReady(true);
    own.at = null;
    bell.second = findBellOpen();
    const page = await create(
        <WorldProvider world={world}>
            <ShadeHerds />
        </WorldProvider>,
    );
    const later = () =>
        mounted.filter((kind) => laterKinds.includes(kind as BakedKind));
    //  Two frames a second: 20 s on the window's clock, under the 30 s.
    for (let frame = 0; frame < 40; frame++)
        await act(async () => {
            bell.second += 0.5;
            await page.advanceFrames(1, 0.5);
        });
    expect(later()).toEqual([]);
    //  Past 30 s, still two frames a second.
    for (let frame = 0; frame < 60 && later().length === 0; frame++)
        await act(async () => {
            bell.second += 0.5;
            await page.advanceFrames(1, 0.5);
            await new Promise((done) => setTimeout(done, 0));
        });
    expect(later().length).toBeGreaterThan(0);
    await act(async () => page.unmount());
});

it("counts no time of a frame that spans the bell window's opening", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    mounted.length = 0;
    setReady(true);
    own.at = null;
    bell.second = 0;
    const page = await create(
        <WorldProvider world={world}>
            <ShadeHerds />
        </WorldProvider>,
    );
    const later = () =>
        mounted.filter((kind) => laterKinds.includes(kind as BakedKind));
    await act(async () => page.advanceFrames(1, 0.1));
    //  One long frame, 31 s, ends inside the open window.
    bell.second = findBellOpen();
    await act(async () => {
        await page.advanceFrames(1, 31);
        await new Promise((done) => setTimeout(done, 0));
    });
    await act(async () => page.advanceFrames(2, 0.1));
    expect(later()).toEqual([]);
    await act(async () => page.unmount());
});

it("counts no time across a closed bell window between two frames", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    mounted.length = 0;
    setReady(true);
    own.at = null;
    //  A second before a window closes.
    let last = findBellOpen();
    while (readCycleClock(last + 1).isBellOpen) last += 1;
    bell.second = last;
    const page = await create(
        <WorldProvider world={world}>
            <ShadeHerds />
        </WorldProvider>,
    );
    const later = () =>
        mounted.filter((kind) => laterKinds.includes(kind as BakedKind));
    await act(async () => page.advanceFrames(1, 0.1));
    //  One long frame: the window closes, a cycle passes, and the next
    //  window is a second old.
    bell.second = findBellOpen() + cycleSeconds + 1;
    await act(async () => {
        await page.advanceFrames(1, 1562);
        await new Promise((done) => setTimeout(done, 0));
    });
    await act(async () => page.advanceFrames(2, 0.1));
    expect(later()).toEqual([]);
    await act(async () => page.unmount());
});
