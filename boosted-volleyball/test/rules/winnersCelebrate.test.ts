// @vitest-environment node
import {
    isInputIgnored,
    readControlled,
    readGameSeconds,
    readLocalPlayer,
    readTrait,
    setTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestPage, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { addBot, BotRole, readBots } from "../../src/bots/botDrivers";
import { CarTrait } from "../../src/car/car";
import type { CarControls } from "../../src/car/inputs";
import { game } from "../../src/game";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
} from "../../src/rules/match";
import { endMatch, startMatch } from "../../src/rules/rally";
import { Side } from "../../src/rules/sides";
import { readTuning } from "../../src/tuning/tuning";
import { timeout } from "../ball/hitRoom";
import { holdControls } from "../car/driving";
import { startPracticeRoom } from "../practice/practiceRoom";

//  Every winning car celebrates on its mark by itself, a person's as a
//  bot's, and no key a player holds moves a car or cuts a jump short.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
}, timeout);

/** Every move at once, as a winner mashing through the last rally. */
const everyMove: Partial<CarControls> = {
    throttle: 1,
    steer: 1,
    stickPitch: 1,
    stickSteer: 1,
    boost: true,
    jump: true,
    lift: true,
    slide: true,
    airRoll: true,
};

const readCar = (world: World, player: Entity | undefined) => {
    const car = player && readControlled(world, player, CarTrait)[0];
    const state = car && readTrait(car, CarTrait);
    if (!state) throw new Error("No car.");
    return state;
};

/** Follows one car: its rises off the sand, how high and how far it goes
 *  from where the line-up set it, and the boosters it fires. */
function watchCar(
    read: () => ReturnType<typeof readCar>,
    from = read().centre.clone(),
) {
    const seen = { jumps: 0, far: 0, high: 0, boosts: false };
    let isUp = false;
    return {
        seen,
        from,
        look() {
            const { centre, isBoosting } = read();
            const rise = centre.y - from.y;
            seen.high = Math.max(seen.high, rise);
            seen.far = Math.max(
                seen.far,
                Math.hypot(centre.x - from.x, centre.z - from.z),
            );
            seen.boosts ||= isBoosting;
            if (rise > 0.3 && !isUp) seen.jumps++;
            if (rise > 0.3) isUp = true;
            else if (rise < 0.1) isUp = false;
        },
        readRise: () => read().centre.y - from.y,
    };
}

async function openMatch({ names = ["Ada"], bots = 0, latency = 100 }) {
    const opened = await startPracticeRoom({ game, seed: 1 });
    room = opened;
    const pages: TestPage[] = [];
    for (const [index, name] of names.entries())
        pages.push(
            await opened.joinPage({
                name,
                seed: index + 1,
                link: {
                    latencyMilliseconds: latency,
                    jitterMilliseconds: latency / 10,
                },
            }),
        );
    await opened.play(1);
    if (bots)
        await opened.runAuthoritativeSystem((step) => {
            for (const [role, sign] of [
                [BotRole.Partner, -1],
                [BotRole.Front, 1],
                [BotRole.Back, 1],
            ] as const)
                addBot(step, { role, sign });
        });
    await opened.play(0.3);
    return { opened, pages };
}

/** The winning point, then the end of its pause. */
async function win(opened: TestRoom, winner: Side) {
    await opened.runAuthoritativeSystem((step) => {
        const match = findMatchEntity(step.world);
        if (!match) throw new Error("No match.");
        setTrait(step, match, MatchTrait, {
            phase: MatchPhase.Point,
            winner,
            phaseAtSeconds: readGameSeconds(step),
        });
    });
    await opened.playUntil(
        () => readMatch(opened.world)?.lineUpAtSeconds != null,
    );
}

const cases = [
    {
        what: "a person and a bot win 2v2",
        names: ["Ada"],
        bots: 3,
        latency: 100,
    },
    {
        what: "a person wins 1v1",
        names: ["Ada", "Bo"],
        bots: 0,
        latency: 100,
    },
    {
        what: "two people win 2v2 on slow links",
        names: ["Ada", "Bo", "Cy", "Di"],
        bots: 0,
        latency: 300,
    },
];

it.each(cases)(
    "$what: the winners jump by themselves, the losers stand, and a held key moves nobody",
    async ({ names, bots, latency }) => {
        const { opened, pages } = await openMatch({ names, bots, latency });
        const { world } = opened;
        const people = pages.map(({ player }) => player);
        const seated = [
            ...people,
            ...readBots(world)
                .sort((a, b) => a.sign - b.sign)
                .map(({ bot }) => bot),
        ];
        const half = seated.length / 2;
        expect(
            await opened.runAuthoritativeSystem((step) =>
                startMatch(step, {
                    first: Side.Orange,
                    fillsEmptySeats: false,
                    roster: seated.map((player, index) => ({
                        player,
                        side: index < half ? Side.Orange : Side.Blue,
                        seat: index % half,
                    })),
                }),
            ),
        ).toBe(true);
        await opened.playUntil(
            () => readMatch(world)?.phase === MatchPhase.Playing,
            { maxSeconds: 15 },
        );
        //  Every person holds every move from before the last point on.
        const releases = pages.map((page) =>
            page.onStep(() => holdControls(page, everyMove)),
        );
        await win(opened, Side.Orange);
        const watched = seated.map((player, index) => ({
            isWinner: index < half,
            watch: watchCar(() => readCar(world, player)),
        }));
        //  Each person's own page, once it holds the line-up. The jump can
        //  have begun by then, so its rise is measured from the room's mark.
        await opened.play(latency / 1000 + 0.05);
        const own = pages.map((page, index) => ({
            isWinner: index < half,
            watch: watchCar(
                () =>
                    readCar(
                        page.world,
                        readLocalPlayer(page.world) ?? undefined,
                    ),
                watched[index]?.watch.from,
            ),
            page,
        }));
        const { celebrationSeconds } = readTuning(world);
        const end =
            (readMatch(world)?.phaseAtSeconds ?? 0) + celebrationSeconds;
        while (readGameSeconds(world) < end) {
            await opened.play(1 / 60);
            for (const { watch } of [...watched, ...own]) watch.look();
        }
        for (const [index, { isWinner, watch }] of watched.entries()) {
            const label = `seat ${index}`;
            expect(watch.seen.jumps, label).toBe(isWinner ? 1 : 0);
            expect(watch.seen.far, label).toBeLessThan(isWinner ? 1.5 : 0.1);
            expect(watch.seen.boosts, label).toBe(false);
            //  Back on the sand as the board opens.
            expect(Math.abs(watch.readRise()), label).toBeLessThan(0.1);
        }
        //  The driver's own page draws the same celebration.
        for (const { isWinner, watch, page } of own) {
            if (isWinner) {
                expect(watch.seen.jumps).toBe(1);
                expect(watch.seen.high).toBeGreaterThan(0.5);
            } else expect(watch.seen.high).toBeLessThan(0.1);
            const drawn = readCar(
                page.world,
                readLocalPlayer(page.world) ?? undefined,
            ).centre;
            expect(
                drawn.distanceTo(readCar(world, page.player).centre),
            ).toBeLessThan(0.1);
        }
        for (const person of people)
            expect(isInputIgnored(person), "held").toBe(true);

        //  The board: nobody moves, whatever is still held.
        const board = seated.map((player) =>
            watchCar(() => readCar(world, player)),
        );
        for (let tick = 0; tick < 90; tick++) {
            await opened.play(1 / 60);
            for (const watch of board) watch.look();
        }
        for (const { seen } of board) {
            expect(seen.high).toBeLessThan(0.1);
            expect(seen.far).toBeLessThan(0.1);
            expect(seen.boosts).toBe(false);
        }

        //  Let go, then the match closes: no jump or boost is left over,
        //  and the next key pressed drives.
        for (const release of releases) release();
        for (const page of pages) holdControls(page, {});
        await opened.play(latency / 1000 + 0.1);
        expect(
            await opened.runAuthoritativeSystem((step) => endMatch(step)),
        ).toBe(true);
        await opened.play(0.5);
        const after = people.map((player) =>
            watchCar(() => readCar(world, player)),
        );
        for (let tick = 0; tick < 45; tick++) {
            await opened.play(1 / 60);
            for (const watch of after) watch.look();
        }
        for (const { seen } of after) {
            expect(seen.high).toBeLessThan(0.1);
            expect(seen.boosts).toBe(false);
        }
        for (const person of people)
            expect(isInputIgnored(person), "free").toBe(false);
        const [ada] = pages;
        const [first] = after;
        if (!ada || !first) throw new Error("No page.");
        ada.onStep(() => holdControls(ada, { throttle: 1, boost: true }));
        for (let tick = 0; tick < 45; tick++) {
            await opened.play(1 / 60);
            first.look();
        }
        expect(first.seen.far).toBeGreaterThan(1);
    },
    240_000,
);
