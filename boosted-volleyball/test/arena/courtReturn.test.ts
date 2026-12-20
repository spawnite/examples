// @vitest-environment node
import {
    PlayerTrait,
    readControlled,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import {
    CourtSwitch,
    readEntityCourt,
    runInCourt,
    setCourtSwitch,
    sharedCourt,
} from "../../src/arena/courts";
import { botDrivers, readBots } from "../../src/bots/botDrivers";
import { findBotCar } from "../../src/bots/court";
import { BotTrait } from "../../src/bots/roles";
import { CarTrait, facingBlueYaw } from "../../src/car/car";
import { game } from "../../src/game";
import { readPracticeActivity } from "../../src/practice/activity";
import { DrillKind, drills } from "../../src/practice/drills";
import { findMatchEntity, MatchPhase, MatchTrait } from "../../src/rules/match";
import { rallies } from "../../src/rules/rallies";
import { readSeatedCars, startMatch } from "../../src/rules/rally";
import { readSideSign, Side } from "../../src/rules/sides";
import { room } from "../../src/room";
import { practiceAtOnce } from "../practice/practiceRoom";
import { send, settle } from "./sameTickScenes";

//  A player's return to the shared court while the creator's trial match
//  plays there, the one match beside a court of a player's own that seats
//  bots or keeps its result: a private match and a match room's hold every
//  court's drills, and the shared serve lesson's match seats a return on
//  a filler, as it seats a joiner, and ends with its rep.

/** Ada, the local player and the creator, on the shared court, with bots
 *  when `withBots`, and Bo drilling on a court of Bo's own. */
function openReturn(
    createTestWorld: CreateTestWorld,
    { withBots }: { withBots: boolean },
) {
    const made = createTestWorld({
        plugins: [...game.plugins, practiceAtOnce()],
        room,
        kind: "lobby",
    });
    const ada = addPlayer(made.world, { name: "Ada" });
    setCreatorClaim(made.world, ada, true);
    made.step(3);
    const bo = addPlayer(made.world, { name: "Bo" });
    runAuthoritativeSystemForTest(made, (step) =>
        setCourtSwitch(step, { which: CourtSwitch.Drill, isOn: true }),
    );
    made.step(3);
    const entered = settle(
        made,
        bo,
        send(made, bo, drills.commands.startDrill, {
            drill: DrillKind.Smash,
            expectedActivityId: readPracticeActivity(made.world).activityId,
        }),
    );
    expect(entered).toMatchObject({ status: "accepted" });
    if (withBots)
        expect(
            settle(
                made,
                ada,
                send(made, ada, botDrivers.commands.playWithBots, {}),
            ),
        ).toMatchObject({ status: "accepted" });
    made.step(5);
    runAuthoritativeSystemForTest(made, (step) =>
        runInCourt(step.world, sharedCourt, () =>
            expect(startMatch(step, { first: Side.Orange })).toBe(true),
        ),
    );
    //  Past the countdown, into the first rally.
    made.step(400);
    const readShared = () =>
        runInCourt(made.world, sharedCourt, () => ({
            phase: findMatchEntity(made.world)?.get(MatchTrait)?.phase,
            seated: readSeatedCars(made.world),
            cars: made.world
                .query(CarTrait)
                .filter((car) => readEntityCourt(car) === sharedCourt).length,
        }));
    const returnBo = () =>
        settle(
            made,
            bo,
            send(made, bo, drills.commands.leavePrivateCourt, {
                expectedActivityId: runInCourt(
                    made.world,
                    readEntityCourt(bo),
                    () => readPracticeActivity(made.world).activityId,
                ),
            }),
        );
    const showResult = () =>
        runAuthoritativeSystemForTest(made, (step) =>
            runInCourt(step.world, sharedCourt, () => {
                const match = findMatchEntity(step.world);
                if (!match) throw new Error("The shared court holds a match.");
                setTrait(step, match, MatchTrait, {
                    phase: MatchPhase.Over,
                    winner: Side.Orange,
                });
            }),
        );
    const endTrial = async () => {
        const ended = sendCommand(made.world, rallies.commands.endMatch, {});
        made.step(2);
        expect(await ended).toMatchObject({ status: "accepted" });
        made.step(2);
    };
    return { made, bo, readShared, returnBo, showResult, endTrial };
}

/** The seat `player`'s car holds on the shared court, or undefined. */
function findSeat(
    seated: ReturnType<typeof readSeatedCars>,
    car: Entity | undefined,
) {
    return seated.find((each) => each.car === car);
}

it(
    "stands a player returning into a bot match in the highest bot's seat, where its car stood, facing the net",
    { timeout: 20_000 },
    ({ createTestWorld }) => {
        const { made, bo, readShared, returnBo } = openReturn(createTestWorld, {
            withBots: true,
        });
        expect(readShared()).toMatchObject({
            phase: MatchPhase.Playing,
            cars: 4,
        });
        //  The bot on the highest seat, its car's seat and where it stands
        //  a tick before the return lands.
        const leaving = runInCourt(made.world, sharedCourt, () => {
            const [highest] = readBots(made.world)
                .map(({ bot }) => bot)
                .sort(
                    (left, right) =>
                        (readTrait(right, PlayerTrait)?.seat ?? 0) -
                        (readTrait(left, PlayerTrait)?.seat ?? 0),
                );
            const car = highest && findBotCar(made.world, highest);
            const seat = findSeat(readShared().seated, car);
            const position = car?.get(TransformTrait)?.position.clone();
            if (!highest || !seat || !position)
                throw new Error("A seated bot.");
            return { bot: highest, seat, position };
        });
        expect(returnBo()).toMatchObject({ status: "accepted" });
        const [car] = readControlled(made.world, bo, CarTrait);
        const { seated, cars } = readShared();
        expect(cars).toBe(4);
        expect(leaving.bot.has(BotTrait)).toBe(false);
        expect(findSeat(seated, car)).toMatchObject({
            side: leaving.seat.side,
            seat: leaving.seat.seat,
            isFiller: false,
        });
        const transform = car?.get(TransformTrait);
        if (!transform) throw new Error("Bo's car.");
        const { position, rotation } = transform;
        expect(Math.sign(position.x)).toBe(readSideSign(leaving.seat.side));
        //  One tick of the bot's driving apart at most.
        expect(
            Math.hypot(
                position.x - leaving.position.x,
                position.z - leaving.position.z,
            ),
        ).toBeLessThan(1);
        const yaw = 2 * Math.atan2(rotation.y, rotation.w);
        const facing = position.x < 0 ? facingBlueYaw : -facingBlueYaw;
        expect(Math.cos(yaw - facing)).toBeGreaterThan(0.99);
    },
);

it(
    "sends a bot home on a return during a bot match's result, and leaves four cars once the match ends",
    { timeout: 20_000 },
    async ({ createTestWorld }) => {
        const { made, bo, readShared, returnBo, showResult, endTrial } =
            openReturn(createTestWorld, { withBots: true });
        showResult();
        made.step(1);
        expect(returnBo()).toMatchObject({ status: "accepted" });
        made.step(1);
        //  The result keeps its seats: the bot that gave Bo its place leaves
        //  it, and Bo waits unseated beside the three left.
        expect(readShared()).toMatchObject({ phase: MatchPhase.Over, cars: 4 });
        expect(readShared().seated).toHaveLength(3);
        expect(readEntityCourt(bo)).toBe(sharedCourt);
        await endTrial();
        expect(readShared()).toMatchObject({ phase: MatchPhase.Off, cars: 4 });
    },
);

it(
    "keeps a fifth car through a filler match's result, as a joiner's, until the match ends",
    { timeout: 20_000 },
    async ({ createTestWorld }) => {
        const { made, readShared, returnBo, showResult, endTrial } = openReturn(
            createTestWorld,
            { withBots: false },
        );
        expect(readShared()).toMatchObject({
            phase: MatchPhase.Playing,
            cars: 4,
        });
        showResult();
        made.step(1);
        expect(returnBo()).toMatchObject({ status: "accepted" });
        made.step(1);
        expect(readShared()).toMatchObject({ phase: MatchPhase.Over, cars: 5 });
        expect(readShared().seated).toHaveLength(4);
        //  The match's end sends its idle fillers home.
        await endTrial();
        expect(readShared()).toMatchObject({ phase: MatchPhase.Off, cars: 2 });
    },
);
