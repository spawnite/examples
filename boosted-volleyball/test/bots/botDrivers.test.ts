// @vitest-environment node
import {
    CommandStatus,
    createQuery,
    findController,
    PlayerTrait,
    readEach,
    readTrait,
    sendCommand,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import {
    BotRefusal,
    BotRole,
    BotTrait,
    addBot,
    botDrivers,
    clearBots,
    playWithBots,
    readBotName,
    readBots,
    removeBot,
} from "../../src/bots/botDrivers";
import { findBotCar } from "../../src/bots/court";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { startMatch } from "../../src/rules/rally";
import {
    readColorSide,
    readSideSign,
    Side,
    SideTrait,
    TeamColorTrait,
} from "../../src/rules/sides";
import { Court } from "../../src/scenes/Court";
import { startPracticeRoom } from "../practice/practiceRoom";

//  Starting a 2v2 against bots: three bots for a person alone, the same
//  three on a repeat, and none beside a second person.

const timeout = 60_000;

//  Each fill seats its people, then a bot in each seat left, in seat
//  order: casual and private matches, and practice with bots.
it.each([
    [
        "a person alone, three bots",
        ["Sam", null, null, null],
        ["Kai", "Ari", "Noa"],
    ],
    [
        "a person each side, a bot each",
        ["Sam", null, "Lee", null],
        ["Kai", "Ari"],
    ],
    ["three people, one bot", ["Sam", "Lee", "Max", null], ["Kai"]],
    [
        "two people on one side, two bots",
        ["Sam", "Lee", null, null],
        ["Kai", "Ari"],
    ],
    ["four bots", [null, null, null, null], ["Kai", "Ari", "Noa", "Juno"]],
    ["four people", ["Sam", "Lee", "Max", "Ada"], []],
    [
        "a person who took a bot's name",
        ["Kai", null, null, null],
        ["Ari", "Noa", "Juno"],
    ],
    [
        "people holding every name",
        ["Kai", "Ari", "Noa", "Juno", null],
        ["Kai 2"],
    ],
] as const)(
    "names each bot apart from every player on its court: %s",
    (_, seats, expected) => {
        const taken = new Set<string>(seats.filter((seat) => seat !== null));
        const named: string[] = [];
        for (const seat of seats) {
            if (seat !== null) continue;
            const name = readBotName(taken);
            taken.add(name);
            named.push(name);
        }
        expect(named).toEqual(expected);
    },
);

let room: TestRoom | undefined;
afterEach(() => room?.close(), timeout);

const players = createQuery(PlayerTrait);

function readRoster(started: TestRoom) {
    const bots = new Map<BotRole, Entity>();
    let count = 0;
    readEach(started.world, players, (_traits, player) => {
        count++;
        const bot = player.get(BotTrait);
        if (bot) bots.set(bot.role, player);
    });
    return { bots, players: count };
}

it(
    "seats a partner and the pair once, and a repeat keeps the same bots",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const page = await started.joinPage();
        await started.play(0.2);
        const person = page.player as unknown as Entity;
        const answers = await started.runAuthoritativeSystem((step) => [
            playWithBots(step, person),
        ]);
        await started.play(0.2);
        const first = readRoster(started);
        expect(answers).toEqual([null]);
        expect([...first.bots.keys()].sort()).toEqual(
            [BotRole.Back, BotRole.Front, BotRole.Partner].sort(),
        );
        expect(first.players).toBe(4);
        const repeat = await started.runAuthoritativeSystem((step) =>
            playWithBots(step, person),
        );
        await started.play(0.2);
        const second = readRoster(started);
        expect(repeat).toBeNull();
        expect(second.players).toBe(4);
        for (const [role, bot] of first.bots)
            expect(second.bots.get(role)).toBe(bot);
    },
    timeout,
);

it(
    "refuses beside a second person and seats no bot",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const page = await started.joinPage();
        await started.joinPage();
        await started.play(0.2);
        const person = page.player as unknown as Entity;
        const refusal = await started.runAuthoritativeSystem((step) =>
            playWithBots(step, person),
        );
        await started.play(0.2);
        expect(refusal).toBe(BotRefusal.NotAlone);
        expect(readRoster(started).bots.size).toBe(0);
    },
    timeout,
);

it(
    "refuses a start whose seats free only as the step ends, changing nothing",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const page = await started.joinPage();
        await started.play(0.2);
        const person = page.player as unknown as Entity;
        await started.runAuthoritativeSystem((step) => {
            playWithBots(step, person);
        });
        await started.play(0.2);
        const refusal = await started.runAuthoritativeSystem((step) => {
            clearBots(step);
            return playWithBots(step, person);
        });
        await started.play(0.2);
        expect(refusal).toBe(BotRefusal.NoSeat);
        expect(readRoster(started).bots.size).toBe(0);
        expect(readRoster(started).players).toBe(1);
    },
    timeout,
);

it(
    "seats a bot at its own skill and frees its seat for a person",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        await started.play(0.2);
        const bot = await started.runAuthoritativeSystem((step) =>
            addBot(step, { role: BotRole.Front, sign: 1, skill: 0.9 }),
        );
        await started.play(0.2);
        expect(bot?.get(BotTrait)?.skill).toBe(0.9);
        expect(readBots(started.world)).toEqual([
            { bot, role: BotRole.Front, sign: 1 },
        ]);
        await started.runAuthoritativeSystem((step) => removeBot(step, bot!));
        await started.play(0.2);
        expect(readBots(started.world)).toEqual([]);
    },
    timeout,
);

it(
    "hands two bots' seats to two people arriving in one step, and seats no bot on a full court",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        await started.play(0.2);
        const full = await started.runAuthoritativeSystem((step) => {
            for (const sign of [-1, 1] as const)
                for (const role of [BotRole.Front, BotRole.Back])
                    addBot(step, { role, sign });
            return addBot(step, { role: BotRole.Partner, sign: 1 });
        });
        await started.play(0.2);
        expect(full).toBeNull();
        expect(readBots(started.world)).toHaveLength(4);
        const given = await started.runAuthoritativeSystem((step) => {
            const picked: Entity[] = [];
            for (let arrival = 0; arrival < 2; arrival++) {
                const [first] = readBots(step.world);
                if (!first) break;
                picked.push(first.bot);
                removeBot(step, first.bot);
            }
            //  A seat whose bot leaves as this step ends is still taken.
            const extra = addBot(step, { role: BotRole.Front, sign: 1 });
            return { picked, extra, left: readBots(step.world).length };
        });
        expect(new Set(given.picked).size).toBe(2);
        expect(given.extra).toBeNull();
        expect(given.left).toBe(2);
        await started.play(0.2);
        expect(readBots(started.world)).toHaveLength(2);
        await started.joinPage();
        await started.joinPage();
        await started.play(0.2);
        expect(readRoster(started).players).toBe(4);
    },
    timeout,
);

it(
    "draws a person and the partner in one colour and the pair across in the other, and each car in its seat's in a match",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const page = await started.joinPage();
        await started.play(0.2);
        const person = page.player as unknown as Entity;
        //  The colours the page draws, by each car's driver.
        const readColors = () => {
            const colors = new Map<string, Side>();
            for (const car of page.world.query(CarTrait)) {
                const driver = findController(page.world, car);
                const name = driver && readTrait(driver, PlayerTrait)?.name;
                colors.set(
                    name ?? "idle",
                    readColorSide(
                        readTrait(car, SideTrait),
                        readTrait(car, TeamColorTrait),
                    ),
                );
            }
            return colors;
        };
        const own = readTrait(person, PlayerTrait)?.name ?? "";
        expect(readColors()).toEqual(new Map([[own, Side.Orange]]));
        await started.runAuthoritativeSystem((step) => {
            playWithBots(step, person);
        });
        await started.playUntil(() => readColors().size === 4);
        await started.play(0.5);
        const colors = readColors();
        expect(colors.get(own)).toBe(Side.Orange);
        const bots = readBots(started.world);
        expect(bots).toHaveLength(3);
        for (const { bot, role } of bots)
            expect(colors.get(readTrait(bot, PlayerTrait)?.name ?? "")).toBe(
                role === BotRole.Partner ? Side.Orange : Side.Blue,
            );

        await started.runAuthoritativeSystem((step) =>
            startMatch(step, { first: Side.Blue }),
        );
        await started.play(1);
        const seated = [...page.world.query(CarTrait, SideTrait)];
        expect(seated).toHaveLength(4);
        for (const car of seated)
            expect(
                readColorSide(
                    readTrait(car, SideTrait),
                    readTrait(car, TeamColorTrait),
                ),
            ).toBe(readTrait(car, SideTrait)?.side);
    },
    timeout,
);

it(
    "plays the side a match seats its car on, whatever half it was added for",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        await started.play(0.2);
        //  The match seats players orange then blue in turn, so the
        //  second bot added for orange plays blue, and the first for blue
        //  plays orange.
        const added = await started.runAuthoritativeSystem((step) => {
            const made: Entity[] = [];
            for (const sign of [-1, 1] as const)
                for (const role of [BotRole.Front, BotRole.Back]) {
                    const bot = addBot(step, { role, sign });
                    if (bot) made.push(bot);
                }
            return made;
        });
        //  Two bots of each role, each with a name of its own.
        expect(added.map((bot) => readTrait(bot, PlayerTrait)?.name)).toEqual([
            "Kai",
            "Ari",
            "Noa",
            "Juno",
        ]);
        await started.play(0.2);
        await started.runAuthoritativeSystem((step) =>
            startMatch(step, { first: Side.Blue }),
        );
        await started.play(1);
        const sides = added.map((bot) => {
            const car = findBotCar(started.world, bot);
            return car?.get(SideTrait)?.side;
        });
        expect(
            new Set(sides.map((side) => side && readSideSign(side))),
        ).toEqual(new Set([-1, 1]));
        expect(readBots(started.world).map(({ sign }) => sign)).toEqual(
            sides.map((side) => side && readSideSign(side)),
        );
        //  Through the countdown and the serve, each bot keeps to its
        //  seat's half rather than pressing on the net wall for the other.
        await started.play(4);
        for (const [index, bot] of added.entries()) {
            const side = sides[index];
            const x =
                findBotCar(started.world, bot)?.get(TransformTrait)?.position
                    .x ?? 0;
            expect(Math.sign(x)).toBe(side && readSideSign(side));
            expect(Math.abs(x)).toBeGreaterThan(2);
        }
    },
    timeout,
);

it(
    "keeps the partner on the person's side when a match starts with the bots",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const page = await started.joinPage();
        await started.play(0.2);
        const person = page.player as unknown as Entity;
        //  The repeat keeps the bots and their seats.
        for (let call = 0; call < 2; call++) {
            await started.runAuthoritativeSystem((step) => {
                playWithBots(step, person);
            });
            await started.play(0.2);
        }
        await started.runAuthoritativeSystem((step) =>
            startMatch(step, { first: Side.Blue }),
        );
        await started.play(1);
        const sideOf = (player: Entity) =>
            findBotCar(started.world, player)?.get(SideTrait)?.side;
        const { bots } = readRoster(started);
        const own = sideOf(person);
        expect(own).toBeDefined();
        expect(sideOf(bots.get(BotRole.Partner)!)).toBe(own);
        for (const role of [BotRole.Front, BotRole.Back]) {
            const side = sideOf(bots.get(role)!);
            expect(side).toBeDefined();
            expect(side).not.toBe(own);
        }
    },
    timeout,
);

it(
    "refuses the practice commands while a match plays the practice court",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const page = await started.joinPage();
        await started.play(0.2);
        const person = page.player as unknown as Entity;
        await started.runAuthoritativeSystem((step) => {
            playWithBots(step, person);
        });
        await started.play(0.2);
        await started.runAuthoritativeSystem((step) =>
            startMatch(step, { first: Side.Blue }),
        );
        await started.play(0.2);
        const cleared = sendCommand(
            page.world,
            botDrivers.commands.clearBots,
            {},
        );
        const played = sendCommand(
            page.world,
            botDrivers.commands.playWithBots,
            {},
        );
        await started.play(0.5);
        expect(await cleared).toMatchObject({
            status: CommandStatus.Refused,
            reason: BotRefusal.InMatch,
        });
        expect(await played).toMatchObject({
            status: CommandStatus.Refused,
            reason: BotRefusal.InMatch,
        });
        expect(readBots(started.world)).toHaveLength(3);
    },
    timeout,
);
