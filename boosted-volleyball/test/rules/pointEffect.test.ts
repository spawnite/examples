// @vitest-environment node
import {
    CommandStatus,
    LeaveReason,
    equipProduct,
    ProductOwnership,
    readPlayerId,
    definePlugin,
    defineSystem,
    Phase,
    readEvents,
    sendCommand,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import {
    addPlayer,
    dropPlayer,
    removePlayer,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import {
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import { balls } from "../../src/ball/balls";
import { game } from "../../src/game";
import { products } from "../../src/products";
import { Side } from "../../src/rules/sides";
import { room } from "../../src/room";
import {
    MatchMode,
    MatchRoomPhase,
    MatchRoomTrait,
    newMatchRoom,
    PrivateMatchTrait,
} from "../../src/lobby/matchRoomRecord";
import {
    findMatchEntity,
    PointScoredEvent,
    readMatch,
    readCountdownSeconds,
} from "../../src/rules/match";
import {
    PointEffectTrialTrait,
    pointEffectTrialNone,
    readScoredPointEffectKey,
    stockPointEffect,
} from "../../src/rules/pointEffect";
import { rallies } from "../../src/rules/rallies";
import { PointEffectName } from "../../src/views/effects/pointEffectDefinitions";
import { startMatch } from "../../src/rules/rally";
import { tuning } from "../../src/tuning/tuning";
import { tuningDefaults, tuningEntries } from "../../src/tuning/defaults";

it("keeps trials out of a production contest and falls back to stock for a missing slot", () => {
    for (const equipped of [null, "pearlBloom"]) {
        const trial = equipped === null ? "pearlBloom" : stockPointEffect;
        expect(
            readScoredPointEffectKey({ trial, equipped, isProduction: false }),
        ).toBe(trial);
        expect(
            readScoredPointEffectKey({ trial, equipped, isProduction: true }),
        ).toBe(equipped ?? stockPointEffect);
        expect(
            readScoredPointEffectKey({
                trial: null,
                equipped,
                isProduction: false,
            }),
        ).toBe(equipped ?? stockPointEffect);
    }
});

/** Each point event the world emitted. */
const heardKeys: string[] = [];
const pointLog = definePlugin(() => ({
    name: "point-log",
    systems: [
        defineSystem({
            name: "logPoints",
            phase: Phase.Rules,
            run: (step: AuthoritativeStep) => {
                for (const { record } of readEvents(step, PointScoredEvent))
                    heardKeys.push(record.effectKey);
            },
        }),
    ],
}));

function openAsCreator(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({
        plugins: [...game.plugins, pointLog()],
        room,
    });
    const player = addPlayer(made.world, { name: "Ada" });
    setCreatorClaim(made.world, player, true);
    made.step(3);
    return made;
}

/** Sends `sent`'s command and steps a quarter second, so the next one
 *  clears the sender's rate. */
async function settle<Result>(
    { step }: CreateTestWorldResult,
    sent: Promise<Result>,
) {
    step(15);
    return sent;
}

function readTrial(made: CreateTestWorldResult) {
    return findMatchEntity(made.world)?.get(PointEffectTrialTrait)?.productKey;
}

/** Sets the serve clock to its shortest, so the room's own lob opens the
 *  rally a second after the countdown. A held serve opens only by the
 *  server's hit or that lob, and every tick before it drives four cars. */
async function shortenServeClock(made: CreateTestWorldResult) {
    expect(
        await settle(
            made,
            sendCommand(made.world, tuning.commands.setTuning, {
                key: "serveClockSeconds",
                value: tuningEntries.serveClockSeconds.min,
            }),
        ),
    ).toMatchObject({ status: CommandStatus.Accepted });
}

/** The first serve's count and the shortest serve clock, and a second. */
const firstRallySeconds =
    readCountdownSeconds({ orange: 0, blue: 0 }, tuningDefaults) +
    tuningEntries.serveClockSeconds.min +
    1;

/** A case that steps the first serve's count a tick at a time, four cars
 *  driving, which a loaded machine runs past the default 5 s. */
const firstCountTimeout = 20_000;

/** Steps one tick at a time until the serve has opened the rally, at most
 *  `maxSeconds`, and fails the case where it never opened. */
function stepUntilRally(made: CreateTestWorldResult, maxSeconds: number) {
    const isRally = () =>
        findBall(made.world)?.get(RallyTrait)?.phase === RallyPhase.Rally;
    for (let tick = 0; tick < maxSeconds * 60 && !isRally(); tick += 1)
        made.step(1);
    expect(isRally()).toBe(true);
}

/** Steps one tick at a time until a point is heard, at most `maxSeconds`. */
function stepUntilPoint(made: CreateTestWorldResult, maxSeconds: number) {
    for (
        let tick = 0;
        tick < maxSeconds * 60 && heardKeys.length === 0;
        tick += 1
    )
        made.step(1);
    expect(heardKeys).toHaveLength(1);
}

for (const state of ["present", "held", "departed", "bot"] as const) {
    it(
        "credits the point and its event with the right effect for a driver who is " +
            state,
        async ({ createTestWorld }) => {
            heardKeys.length = 0;
            const made = createTestWorld({
                plugins: [...game.plugins, pointLog()],
                products,
                room,
            });
            const player = addPlayer(made.world, {
                name: "Ada",
                owned: { pearlBloom: ProductOwnership.Bought },
            });
            const playerId = readPlayerId(player);
            if (state === "departed") addPlayer(made.world, { name: "Bryn" });
            setCreatorClaim(made.world, player, true);
            made.step(3);
            await shortenServeClock(made);
            runAuthoritativeSystemForTest(made, (step) => {
                expect(
                    startMatch(step, {
                        first: state === "bot" ? Side.Blue : Side.Orange,
                    }),
                ).toBe(true);
            });
            stepUntilRally(made, firstRallySeconds);
            // The lob credited the server. Read the slot at the point, even if it
            // changed after that last touch.
            runAuthoritativeSystemForTest(made, (step) => {
                expect(equipProduct(step, player, "pearlBloom")).toBeNull();
                launchBall(step, {
                    position: { x: state === "bot" ? -8 : 8, y: 1.2, z: 2 },
                    velocity: { x: 0, y: -8, z: 0 },
                });
            });
            if (state === "held") dropPlayer(made.world, player);
            if (state === "departed")
                removePlayer(made.world, player, { reason: LeaveReason.Left });
            stepUntilPoint(made, 3);
            expect(readMatch(made.world)?.pointScorerPlayerId).toBe(
                state === "bot" ? "" : playerId,
            );
            const expected =
                state === "present" || state === "held"
                    ? "pearlBloom"
                    : stockPointEffect;
            expect(heardKeys).toEqual([expected]);
            expect(readMatch(made.world)?.pointEffectKey).toBe(expected);
        },
        firstCountTimeout,
    );
}

describe("the creator's point effect trial", () => {
    it("tries an effect by its own name, the stock one included, and refuses a name no effect has", async ({
        createTestWorld,
    }) => {
        const made = openAsCreator(createTestWorld);
        const accepted = { status: CommandStatus.Accepted };
        expect(
            await settle(
                made,
                sendCommand(made.world, rallies.commands.tryPointEffect, {
                    effect: PointEffectName.SandFan,
                }),
            ),
        ).toMatchObject(accepted);
        //  The stock effect's key, whatever the scorer wears.
        expect(readTrial(made)).toBe(stockPointEffect);
        //  A product's key is not an effect's name, and an unknown name
        //  leaves the trial as it was.
        for (const effect of ["pearlBloom", "confetti"])
            expect(
                await settle(
                    made,
                    sendCommand(made.world, rallies.commands.tryPointEffect, {
                        effect,
                    }),
                ),
            ).toMatchObject({
                status: CommandStatus.Refused,
                reason: "malformed",
            });
        expect(readTrial(made)).toBe(stockPointEffect);
    });

    it(
        "keeps the product the creator tries, clears it on none, and the next point carries it",
        async ({ createTestWorld }) => {
            heardKeys.length = 0;
            const made = openAsCreator(createTestWorld);
            const accepted = { status: CommandStatus.Accepted };
            expect(
                await settle(
                    made,
                    sendCommand(made.world, rallies.commands.tryPointEffect, {
                        effect: PointEffectName.PearlBloom,
                    }),
                ),
            ).toMatchObject(accepted);
            expect(readTrial(made)).toBe("pearlBloom");
            expect(
                await settle(
                    made,
                    sendCommand(made.world, rallies.commands.tryPointEffect, {
                        effect: pointEffectTrialNone,
                    }),
                ),
            ).toMatchObject(accepted);
            expect(readTrial(made) ?? null).toBeNull();
            await settle(
                made,
                sendCommand(made.world, rallies.commands.tryPointEffect, {
                    effect: PointEffectName.PearlBloom,
                }),
            );
            await shortenServeClock(made);
            expect(
                await settle(
                    made,
                    sendCommand(made.world, rallies.commands.startMatch, {}),
                ),
            ).toMatchObject(accepted);
            //  Serve, then drop the ball onto the sand on orange's side.
            stepUntilRally(made, firstRallySeconds);
            expect(heardKeys).toEqual([]);
            const placed = await settle(
                made,
                sendCommand(made.world, balls.commands.placeBall, {
                    x: -8,
                    y: tuningDefaults.ballRadius + 0.05,
                    z: 2,
                    vx: 0,
                    vy: -8,
                    vz: 0,
                    atHold: false,
                }),
            );
            expect(placed).toMatchObject(accepted);
            stepUntilPoint(made, 3);
            expect(heardKeys[0]).toBe("pearlBloom");
        },
        firstCountTimeout,
    );

    it("refuses a trial in a production contest and keeps the scorer's effect", async ({
        createTestWorld,
    }) => {
        const made = openAsCreator(createTestWorld);
        expect(
            runAuthoritativeSystemForTest(made, (step) => startMatch(step)),
        ).toBe(true);
        made.world.spawn(
            MatchRoomTrait({
                ...newMatchRoom(),
                mode: MatchMode.Private,
                isInPlace: true,
                phase: MatchRoomPhase.Playing,
            }),
            PrivateMatchTrait,
        );
        expect(
            await settle(
                made,
                sendCommand(made.world, rallies.commands.tryPointEffect, {
                    effect: PointEffectName.PearlBloom,
                }),
            ),
        ).toMatchObject({ status: CommandStatus.Refused, reason: "in-match" });
        expect(readTrial(made) ?? null).toBeNull();
    });

    it(
        "keeps a trial from practice out of a private contest's points",
        async ({ createTestWorld }) => {
            heardKeys.length = 0;
            const made = openAsCreator(createTestWorld);
            await settle(
                made,
                sendCommand(made.world, rallies.commands.tryPointEffect, {
                    effect: PointEffectName.PearlBloom,
                }),
            );
            expect(readTrial(made)).toBe("pearlBloom");
            await shortenServeClock(made);
            expect(
                runAuthoritativeSystemForTest(made, (step) => startMatch(step)),
            ).toBe(true);
            made.world.spawn(
                MatchRoomTrait({
                    ...newMatchRoom(),
                    mode: MatchMode.Private,
                    isInPlace: true,
                    phase: MatchRoomPhase.Playing,
                }),
                PrivateMatchTrait,
            );
            stepUntilRally(made, firstRallySeconds);
            expect(heardKeys).toEqual([]);
            //  The court still holds the trial, so the stock effect below comes
            //  from the production rule and not from a trial already gone.
            expect(readTrial(made)).toBe("pearlBloom");
            runAuthoritativeSystemForTest(made, (step) =>
                launchBall(step, {
                    position: { x: -8, y: 1.2, z: 2 },
                    velocity: { x: 0, y: -8, z: 0 },
                }),
            );
            stepUntilPoint(made, 3);
            expect(heardKeys[0]).toBe(stockPointEffect);
        },
        firstCountTimeout,
    );
});
