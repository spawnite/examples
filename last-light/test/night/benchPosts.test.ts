// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    box,
    createQuery,
    destroy,
    HealthTrait,
    measureLength,
    requireAuthority,
    spawn,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { Vector3 } from "three";
import {
    describeAwayBots,
    describePlacedBots,
    isEveryPostManned,
    isPostWaitOver,
    nightBench,
    placedReachMetres,
    postWaitBoundSeconds,
    readAwayBots,
    readPostManning,
    stepAwayWait,
    type AwayWait,
    type BenchRoles,
} from "../../src/night/bench";
import { readGroundHeight } from "../../src/night/ground";
import { readSealedAccounts, SiegeTrait } from "../../src/night/siege";
import {
    bellWindowSeconds,
    cycleSeconds,
    nightSeconds,
} from "../../src/night/clock";
import { postReach } from "../../src/night/siege";
import { spawnTestLantern } from "../group/fixtures";
import { joinBench, openNight } from "./scene";

//  The bench holds its bells until every bot it waits for stands at its
//  post. Each case reads the check as the bench reads it, once a tick.
describe("the bench's check that every post is manned", () => {
    async function open() {
        return (await openNight({ second: 600, lanterns: [] })).world;
    }

    type World = Awaited<ReturnType<typeof open>>;

    /** A lantern at `x`, `z`, planted by `planter`, none where left out. */
    function plant(world: World, [x, z]: [number, number], planter = "") {
        return spawnTestLantern(world, { position: [x, 0, z], planter });
    }

    /** Stands `entity` at `x`, `z`. */
    function moveTo(world: World, entity: Entity, [x, z]: [number, number]) {
        teleport(requireAuthority(world), entity, {
            position: { x, y: 0, z },
            keepVelocity: false,
        });
    }

    it("mans bot n's post at lantern n in place order, round the lanterns", async () => {
        const world = await open();
        plant(world, [10, 0]);
        plant(world, [-10, 0]);
        joinBench(world, 1, [-10, 0]);
        joinBench(world, 2, [10, 0]);
        expect(isEveryPostManned(world, 2)).toBe(true);
        //  The room holds fewer bots than the bench waits for.
        expect(isEveryPostManned(world, 3)).toBe(false);
        //  A third bot's post comes round to the first lantern.
        const third = joinBench(world, 3, [10, 0]);
        expect(isEveryPostManned(world, 3)).toBe(false);
        moveTo(world, third, [-10, 0]);
        expect(isEveryPostManned(world, 3)).toBe(true);
    }, 30_000);

    it("orders lanterns at one x by their z, and holds any bot away from its post", async () => {
        const world = await open();
        plant(world, [0, 5]);
        plant(world, [0, -5]);
        const first = joinBench(world, 1, [0, -5]);
        joinBench(world, 2, [0, 5]);
        expect(isEveryPostManned(world, 2)).toBe(true);
        moveTo(world, first, [0, -5 + postReach + 1]);
        expect(isEveryPostManned(world, 2)).toBe(false);
        //  One bot away holds the bells, however many stand at theirs.
        expect(isEveryPostManned(world, 1)).toBe(false);
    }, 30_000);

    it("gives a bot the lantern it planted before its place in the order", async () => {
        const world = await open();
        plant(world, [-10, 0]);
        plant(world, [20, 20], "bot-1");
        joinBench(world, 1, [20, 20]);
        expect(isEveryPostManned(world, 1)).toBe(true);
    }, 30_000);

    it("reads a moved or destroyed post at each check", async () => {
        const world = await open();
        const west = plant(world, [-10, 0]);
        const east = plant(world, [10, 0]);
        const first = joinBench(world, 1, [-10, 0]);
        joinBench(world, 2, [10, 0]);
        expect(isEveryPostManned(world, 2)).toBe(true);
        moveTo(world, east, [10, postReach + 5]);
        expect(isEveryPostManned(world, 2)).toBe(false);
        moveTo(world, east, [10, 0]);
        expect(isEveryPostManned(world, 2)).toBe(true);
        //  With one lantern left, both bots' posts are the east one.
        destroy(requireAuthority(world), west);
        expect(isEveryPostManned(world, 2)).toBe(false);
        moveTo(world, first, [10, 0]);
        expect(isEveryPostManned(world, 2)).toBe(true);
        destroy(requireAuthority(world), east);
        //  No lantern is no post: every bot is away.
        expect(isEveryPostManned(world, 2)).toBe(false);
    }, 30_000);

    it("leaves the Pine's and the Deep's bots out, and counts a room with no other bot as manned only for none", async () => {
        const world = await open();
        plant(world, [10, 0]);
        const homes: BenchRoles = { pine: 1, deep: 1, sieges: 1 };
        joinBench(world, 1, [80, 80]);
        joinBench(world, 2, [-80, 80]);
        expect(isEveryPostManned(world, 0, homes)).toBe(true);
        expect(isEveryPostManned(world, 1, homes)).toBe(false);
        //  Without the Pine's bench, both are bots of the posts, and away.
        expect(isEveryPostManned(world, 0)).toBe(false);
    }, 30_000);

    it("stands a home's bot at its leader's lantern, and holds it while the leader has none", async () => {
        const world = await open();
        const homes: BenchRoles = { pine: 0, deep: 0, sieges: 1 };
        plant(world, [-10, 0]);
        //  Bot 2's leader is bot 1, who has not joined.
        const second = joinBench(world, 2, [-10, 0]);
        expect(isEveryPostManned(world, 1, homes)).toBe(false);
        //  The leader joins, with no lantern of its own yet.
        joinBench(world, 1, [30, 0]);
        expect(isEveryPostManned(world, 2, homes)).toBe(false);
        plant(world, [30, 0], "bot-1");
        expect(isEveryPostManned(world, 2, homes)).toBe(false);
        moveTo(world, second, [30, 0]);
        expect(isEveryPostManned(world, 2, homes)).toBe(true);
        //  A second lantern of the leader's: each bot keeps the first.
        plant(world, [30, postReach + 10], "bot-1");
        expect(isEveryPostManned(world, 2, homes)).toBe(true);
    }, 30_000);

    it("counts the bots at their posts and away, and names each away bot, each with no post, and one seated with no character", async () => {
        const world = await open();
        const homes: BenchRoles = { pine: 0, deep: 0, sieges: 1 };
        const lantern = plant(world, [10, 0], "bot-1");
        joinBench(world, 1, [10, 0]);
        const second = joinBench(world, 2, [10, 0]);
        moveTo(world, second, [10, postReach + 6]);
        //  Bot 3's character is gone and its seat stays.
        destroy(requireAuthority(world), joinBench(world, 3, [10, 0]));

        expect({ ...readPostManning(world, homes) }).toEqual({
            manned: 1,
            away: 1,
        });
        expect(isEveryPostManned(world, 3, homes)).toBe(false);
        expect(readAwayBots(world, homes)).toEqual({
            manned: 1,
            away: [
                {
                    bot: 2,
                    x: expect.closeTo(10, 3),
                    z: expect.closeTo(postReach + 6, 3),
                    distance: expect.closeTo(postReach + 6, 3),
                },
            ],
            characterless: [3],
        });
        //  The Pine's bots are no post's, whatever they stand or lack.
        expect(readAwayBots(world, { ...homes, pine: 3 })).toEqual({
            manned: 0,
            away: [],
            characterless: [],
        });
        //  With the leader's lantern gone, neither bot has a post.
        destroy(requireAuthority(world), lantern);
        expect(
            readAwayBots(world, homes).away.map(({ bot, distance }) => ({
                bot,
                distance,
            })),
        ).toEqual([
            { bot: 1, distance: null },
            { bot: 2, distance: null },
        ]);
        expect({ ...readPostManning(world, homes) }).toEqual({
            manned: 0,
            away: 2,
        });
    }, 30_000);

    it.each([
        { case: "at the post's reach", offset: 0, isAway: false },
        { case: "a centimetre past it", offset: 0.01, isAway: true },
    ])(
        "holds the bells for a bot $case exactly when its line names it",
        async ({ offset, isAway }) => {
            const world = await open();
            plant(world, [0, 0], "bot-1");
            joinBench(world, 1, [postReach + offset, 0]);

            expect({
                held: !isEveryPostManned(world, 1),
                manning: { ...readPostManning(world) },
                named: readAwayBots(world).away.length,
            }).toEqual({
                held: isAway,
                manning: { manned: isAway ? 0 : 1, away: isAway ? 1 : 0 },
                named: isAway ? 1 : 0,
            });
        },
        30_000,
    );
});

describe("the bench's line naming the bots a held bell waits for", () => {
    it.each([
        {
            case: "two away, one with no post",
            bots: {
                manned: 21,
                posts: 23,
                away: [
                    { bot: 47, x: 12.34, z: -40.1, distance: 18.25 },
                    { bot: 68, x: 0, z: 5, distance: null },
                ],
                characterless: [],
            },
            line: "BENCH_AWAY: the bells waited 30 s on 23 posts, 21 manned: bot 47 at (12.3, -40.1), 18.3 m from its post; bot 68 at (0.0, 5.0), with no post.",
        },
        {
            case: "one the room does not hold yet",
            bots: { manned: 22, posts: 23, away: [], characterless: [] },
            line: "BENCH_AWAY: the bells waited 30 s on 23 posts, 22 manned: 1 not in the room.",
        },
        {
            case: "one seated with no character, apart from one not in the room",
            bots: { manned: 21, posts: 23, away: [], characterless: [9] },
            line: "BENCH_AWAY: the bells waited 30 s on 23 posts, 21 manned: bot 9 seated with no character; 1 not in the room.",
        },
        {
            case: "one away, and two not in the room",
            bots: {
                manned: 0,
                posts: 3,
                away: [{ bot: 5, x: 1, z: 2, distance: 9 }],
                characterless: [],
            },
            line: "BENCH_AWAY: the bells waited 30 s on 3 posts, 0 manned: bot 5 at (1.0, 2.0), 9.0 m from its post; 2 not in the room.",
        },
    ])("reads $case", ({ bots, line }) => {
        expect(describeAwayBots(bots, 30)).toBe(line);
    });
});

describe("a held bell's wait on its posts", () => {
    const held = { night: 2, isHeld: true, isHomePending: true };
    //  Each case steps one wait through checks at these room seconds.
    it.each([
        {
            case: "prints first at 30 s and again 30 s later",
            checks: [
                { ...held, nowSeconds: 100 },
                { ...held, nowSeconds: 129 },
                { ...held, nowSeconds: 130 },
                { ...held, nowSeconds: 150 },
                { ...held, nowSeconds: 160 },
            ],
            printed: [undefined, undefined, 30, undefined, 60],
        },
        {
            case: "keeps each line due 30 s from its start, so a late line delays no other",
            checks: [
                { ...held, nowSeconds: 0 },
                { ...held, nowSeconds: 31 },
                { ...held, nowSeconds: 60 },
                { ...held, nowSeconds: 89 },
                { ...held, nowSeconds: 120 },
            ],
            printed: [undefined, 31, 60, undefined, 120],
        },
        {
            case: "keeps its start across a stalled step",
            checks: [
                { ...held, nowSeconds: 0 },
                { ...held, nowSeconds: 24 },
                { ...held, nowSeconds: 31 },
            ],
            printed: [undefined, undefined, 31],
        },
        {
            case: "ends once every post is manned, and starts again after",
            checks: [
                { ...held, nowSeconds: 0 },
                { ...held, nowSeconds: 20, isHeld: false },
                { ...held, nowSeconds: 30 },
                { ...held, nowSeconds: 59 },
                { ...held, nowSeconds: 60 },
            ],
            printed: [undefined, undefined, undefined, undefined, 30],
        },
        {
            case: "prints nothing while the posts hold no home still to ring",
            checks: [
                { ...held, nowSeconds: 0, isHomePending: false },
                { ...held, nowSeconds: 40, isHomePending: false },
            ],
            printed: [undefined, undefined],
        },
        {
            case: "starts again on the next night",
            checks: [
                { ...held, nowSeconds: 0 },
                { ...held, nowSeconds: 25, night: 3 },
                { ...held, nowSeconds: 40, night: 3 },
                { ...held, nowSeconds: 55, night: 3 },
            ],
            printed: [undefined, undefined, undefined, 30],
        },
    ])("$case", ({ checks, printed }) => {
        let wait: AwayWait | undefined;
        const seen = checks.map((check) => {
            const stepped = stepAwayWait(wait, check);
            wait = stepped.wait;
            return stepped.waitedSeconds;
        });
        expect(seen).toEqual(printed);
    });
});

//  The bench names the bots a held bell waits for each 30 s of the room's
//  clock, and starts its count again at each bell window.
describe("the bench's line across a closed bell window", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("names the bots in the first hold, not as the next window opens a day later, and again 30 s into it", async () => {
        const nightStart = cycleSeconds - nightSeconds;
        const night = await openNight({
            second: nightStart,
            lanterns: [],
            plugins: [
                nightBench({ sieges: 1, fixtures: false, waitForPosts: 1 }),
            ],
        });
        spawnTestLantern(night.world, {
            position: [0, 0, 0],
            planter: "bot-1",
        });
        joinBench(night.world, 1, [20, 0]);
        const info = vi
            .spyOn(console, "info")
            .mockImplementation(() => undefined);
        const lines = () =>
            info.mock.calls
                .map(([line]) => String(line))
                .filter((line) => line.startsWith("BENCH_AWAY"));

        night.step(0.1);
        night.jumpUnix(31);
        const held = lines().length;
        //  The window closes with the bot still away, and a day passes.
        night.moveClock(nightStart + bellWindowSeconds + 1);
        night.jumpUnix(60);
        night.moveClock(nightStart);
        night.step(0.1);
        const reopened = lines().length;
        night.jumpUnix(31);

        expect([held, reopened, lines().length]).toEqual([1, 1, 2]);
        expect(lines().at(-1)).toMatch(/^BENCH_AWAY: the bells waited 31 s/);
    }, 30_000);
});

//  A held bell waits on its posts for a bounded time, then stands each bot
//  away at its post where it can, so one bot that wanders voids no row. The
//  hold then reads the posts as it reads them every tick.
describe("the bound on a held bell's wait", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const begun: AwayWait = {
        night: 2,
        startedSeconds: 100,
        lastInterval: 0,
        isPlaced: false,
    };
    it.each([
        { case: "no wait", wait: undefined, nowSeconds: 1_000, over: false },
        { case: "a second short", wait: begun, nowSeconds: 219, over: false },
        { case: "at the bound", wait: begun, nowSeconds: 220, over: true },
    ])("$case", ({ wait, nowSeconds, over }) => {
        expect(postWaitBoundSeconds).toBe(120);
        expect(isPostWaitOver(wait, nowSeconds)).toBe(over);
    });

    it("stands bots inside the post's reach", () => {
        expect(placedReachMetres).toBeLessThan(postReach);
    });

    it.each([
        {
            case: "each bot it stood at its post",
            line: {
                manned: 20,
                posts: 22,
                away: [
                    {
                        bot: 7,
                        x: 40.25,
                        z: -3,
                        distance: 42.12,
                        isPlaced: true,
                    },
                    { bot: 8, x: 0, z: 9, distance: 9, isPlaced: true },
                ],
                characterless: [],
            },
            text: "BENCH_PLACED: the bells waited 120 s on 22 posts, 20 manned; stood at their posts: bot 7 from (40.3, -3.0), 42.1 m away; bot 8 from (0.0, 9.0), 9.0 m away.",
        },
        {
            case: "each it left, which leave the row short",
            line: {
                manned: 1,
                posts: 6,
                away: [
                    {
                        bot: 7,
                        x: 40.25,
                        z: -3,
                        distance: 42.12,
                        isPlaced: true,
                    },
                    { bot: 9, x: 1, z: 2, distance: null, isPlaced: false },
                    { bot: 3, x: 5, z: 0, distance: 5, isPlaced: false },
                ],
                characterless: [4],
            },
            text: "BENCH_PLACED: the bells waited 120 s on 6 posts, 1 manned; stood at their posts: bot 7 from (40.3, -3.0), 42.1 m away; left: bot 9 at (1.0, 2.0) with no post; bot 3 at (5.0, 0.0), 5.0 m from a post with no clear ground within 2.75 m; bot 4 seated with no character; 1 not in the room, so the row is short.",
        },
    ])("names $case", ({ line, text }) => {
        expect(describePlacedBots(line, 120)).toBe(text);
    });

    const nightStart = cycleSeconds - nightSeconds;

    /** The night at its start on a bench of one home that waits on
     *  `waitForPosts` bots, its post at the middle, `homeDefenders` the
     *  home's roster where it assigns one. */
    async function openHeld(bench: {
        waitForPosts: number;
        homeDefenders?: number[];
    }) {
        const night = await openNight({
            second: nightStart,
            lanterns: [],
            plugins: [nightBench({ sieges: 1, fixtures: false, ...bench })],
        });
        spawnTestLantern(night.world, {
            position: [0, 0, 0],
            planter: "bot-1",
        });
        const info = vi
            .spyOn(console, "info")
            .mockImplementation(() => undefined);
        const lines = (...kinds: string[]) =>
            info.mock.calls
                .map(([line]) => String(line))
                .filter((line) => kinds.some((kind) => line.startsWith(kind)));
        return { night, lines };
    }

    type Held = Awaited<ReturnType<typeof openHeld>>;

    /** Holds the bells from the first tick until the bound's tick. */
    function waitTheBound({ night }: Held) {
        night.step(0.1);
        night.jumpUnix(postWaitBoundSeconds - 1);
        night.jumpUnix(1);
    }

    const readAt = (character: Entity) => {
        const at = character.get(TransformTrait)?.position;
        if (!at) throw new Error("The character stands nowhere.");
        return { x: at.x, z: at.z };
    };

    /** A solid box `size` metres across, standing on the ground at `x`,
     *  `z`. */
    function standBox(held: Held, [x, z]: [number, number], size: number) {
        const { world } = held.night;
        spawn(requireAuthority(world), {
            position: [x, readGroundHeight(world, x, z) + 1, z],
            collider: { shape: box({ size: [size, 2, size] }) },
        });
    }

    it("stands a bot that never reaches its post at it at the bound, after the wait's fourth away line, and names it once", async () => {
        const held = await openHeld({ waitForPosts: 1 });
        joinBench(held.night.world, 1, [20, 0]);

        held.night.step(0.1);
        for (let line = 1; line <= 3; line++) held.night.jumpUnix(30);
        held.night.jumpUnix(29);
        const short = held.lines("BENCH_PLACED").length;
        const mannedShort = isEveryPostManned(held.night.world, 1);
        held.night.jumpUnix(1);
        held.night.step(0.1);
        held.night.jumpUnix(postWaitBoundSeconds);

        expect([short, mannedShort]).toEqual([0, false]);
        expect(held.lines("BENCH_AWAY", "BENCH_PLACED")).toEqual([
            expect.stringMatching(/^BENCH_AWAY: the bells waited 30 s/),
            expect.stringMatching(/^BENCH_AWAY: the bells waited 60 s/),
            expect.stringMatching(/^BENCH_AWAY: the bells waited 90 s/),
            expect.stringMatching(/^BENCH_AWAY: the bells waited 120 s/),
            "BENCH_PLACED: the bells waited 120 s on 1 posts, 0 manned; stood at their posts: bot 1 from (20.0, 0.0), 20.0 m away.",
        ]);
        expect(isEveryPostManned(held.night.world, 1)).toBe(true);
    }, 30_000);

    it("moves and counts only a bench bot, never a person who stands away or at the post", async () => {
        const held = await openHeld({ waitForPosts: 1 });
        const { world } = held.night;
        const keeper = spawnBareCharacter(world, {
            position: new Vector3(-20, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        addPlayer(world, {
            name: "Keeper",
            account: "keeper",
            controlled: keeper,
        });
        const bot = joinBench(world, 1, [20, 0]);
        //  A person at the post fills no bot's place.
        const visitor = spawnBareCharacter(world, {
            position: new Vector3(0.5, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        addPlayer(world, {
            name: "Visitor 1",
            account: "visitor",
            controlled: visitor,
        });
        expect(isEveryPostManned(world, 1)).toBe(false);

        waitTheBound(held);

        expect(held.lines("BENCH_PLACED")).toEqual([
            "BENCH_PLACED: the bells waited 120 s on 1 posts, 0 manned; stood at their posts: bot 1 from (20.0, 0.0), 20.0 m away.",
        ]);
        expect(readAt(keeper)).toEqual({ x: -20, z: 0 });
        expect(measureLength(readAt(bot).x, readAt(bot).z)).toBeLessThanOrEqual(
            placedReachMetres,
        );
        expect(isEveryPostManned(world, 1)).toBe(true);
    }, 30_000);

    it("stands a bot clear of a solid on its nearest landing", async () => {
        const held = await openHeld({ waitForPosts: 1 });
        const bot = joinBench(held.night.world, 1, [20, 0]);
        //  Over the point 1 m from the post on the bot's line.
        standBox(held, [1, 0], 1.2);

        waitTheBound(held);

        const at = readAt(bot);
        expect(held.lines("BENCH_PLACED")).toEqual([
            expect.stringMatching(
                /stood at their posts: bot 1 from \(20\.0, 0\.0\), 20\.0 m away\.$/,
            ),
        ]);
        expect(measureLength(at.x, at.z)).toBeLessThanOrEqual(
            placedReachMetres,
        );
        expect(Math.abs(at.x - 1) > 0.6 || Math.abs(at.z) > 0.6).toBe(true);
        expect(isEveryPostManned(held.night.world, 1)).toBe(true);
    }, 30_000);

    it("leaves a bot where it stood where no ground at its post is clear, and the bells wait on", async () => {
        const held = await openHeld({ waitForPosts: 1 });
        const bot = joinBench(held.night.world, 1, [20, 0]);
        standBox(held, [0, 0], 6);

        waitTheBound(held);

        expect(held.lines("BENCH_PLACED")).toEqual([
            "BENCH_PLACED: the bells waited 120 s on 1 posts, 0 manned; stood at their posts: none; left: bot 1 at (20.0, 0.0), 20.0 m from a post with no clear ground within 2.75 m, so the row is short.",
        ]);
        expect(readAt(bot)).toEqual({ x: 20, z: 0 });
        expect(isEveryPostManned(held.night.world, 1)).toBe(false);
    }, 30_000);

    it("finds clear ground anywhere in the post's reach for each of two bots, round six defenders crowding the post", async () => {
        const held = await openHeld({ waitForPosts: 8 });
        const { world } = held.night;
        const crowd: [number, number][] = [
            [-0.25, -0.75],
            [0.75, 0.25],
            [-0.25, 1],
            [-1.25, -0.25],
            [0.75, -1.75],
            [1.75, -0.5],
        ];
        crowd.forEach((at, index) => joinBench(world, index + 1, at));
        const late = [
            joinBench(world, 7, [20, 0]),
            joinBench(world, 8, [20, 0.5]),
        ];

        waitTheBound(held);

        expect(held.lines("BENCH_PLACED")).toEqual([
            expect.stringMatching(
                /6 manned; stood at their posts: bot 7 from .*; bot 8 from [^;]*\.$/,
            ),
        ]);
        const [seventh, eighth] = late.map(readAt);
        expect(
            measureLength(seventh.x - eighth.x, seventh.z - eighth.z),
        ).toBeGreaterThanOrEqual(1);
        expect(isEveryPostManned(world, 8)).toBe(true);
    }, 30_000);

    const sieges = createQuery(SiegeTrait);

    it("rings an assigned home once the bench stands its away defender at its post, with that defender on its roster", async () => {
        const held = await openHeld({ waitForPosts: 2, homeDefenders: [2] });
        const { world } = held.night;
        joinBench(world, 1, [1, 0]);
        joinBench(world, 2, [20, 0]);

        waitTheBound(held);
        const before = world.query(sieges).length;
        held.night.step(1);

        expect(held.lines("BENCH_PLACED")).toEqual([
            "BENCH_PLACED: the bells waited 120 s on 2 posts, 1 manned; stood at their posts: bot 2 from (20.0, 0.0), 20.0 m away.",
        ]);
        const [siege] = world.query(sieges);
        expect(before).toBe(0);
        expect(siege && readSealedAccounts(siege)).toEqual(["bot-1", "bot-2"]);
    }, 30_000);

    it.each([
        {
            case: "a defender the room does not hold",
            left: "1 not in the room",
        },
        {
            case: "a defender seated with no character",
            left: "bot 2 seated with no character",
        },
    ])(
        "names $case at the bound, once a wait, and rings no short home",
        async ({ left }) => {
            const held = await openHeld({
                waitForPosts: 2,
                homeDefenders: [2],
            });
            const { world } = held.night;
            joinBench(world, 1, [1, 0]);
            if (left.startsWith("bot 2"))
                destroy(requireAuthority(world), joinBench(world, 2, [20, 0]));

            waitTheBound(held);
            held.night.step(1);
            held.night.jumpUnix(postWaitBoundSeconds);

            expect(held.lines("BENCH_PLACED")).toEqual([
                `BENCH_PLACED: the bells waited 120 s on 2 posts, 1 manned; stood at their posts: none; left: ${left}, so the row is short.`,
            ]);
            expect(held.lines("BENCH_AWAY").at(-1)).toMatch(
                /^BENCH_AWAY: the bells waited 24\d s/,
            );
            expect(world.query(sieges).length).toBe(0);
        },
        30_000,
    );
});
