import {
    GamepadButton,
    core,
    defineCommand,
    definePlugin,
    defineSystem,
    boolean,
    number,
    pageAction,
    Phase,
    RunContext,
    target,
} from "@spawnite/engine/core";
import { runCourtSystem } from "../arena/courts";
import { commandTargetRange } from "../tuning/defaults";
import { keepBall, placeBalls, returnBall } from "./ball";
import { readHits, sendHits } from "./hits";
import {
    FeedBallRefusal,
    HitRefusal,
    PlaceBallRefusal,
    SetRefusal,
} from "./refusals";
import { feedBalls, keepSetSpends } from "./set";

/** The ball and the hit: the ball's flight from the arena, the `hit`
 *  command and its handler, the room's own contact test, and free
 *  practice's return of a landed ball, and the set's press. */
export const balls = definePlugin(() => ({
    name: "balls",
    commands: {
        /** One contact, sent the tick before the car meets the ball. It
         *  carries the ball and the ball's launch count at the launch it
         *  met: the room tests its own copy of the car against the same
         *  flight, and matches a late command to a hit it already made by
         *  that launch and the car. */
        hit: defineCommand(
            {
                ball: target({ range: commandTargetRange }),
                from: number(0, 1e9),
            },
            {
                predicted: true,
                entity: true,
                refusals: Object.values(HitRefusal),
            },
        ),
        /** A press of the set, on the ball the page saw: every ready press
         *  reaches the room, which charges the whiff where it finds no
         *  ball to set. Resolved with the hits, at the end of the tick's
         *  interval. */
        set: defineCommand(
            { ball: target({ range: Infinity }) },
            {
                predicted: true,
                entity: true,
                refusals: Object.values(SetRefusal),
            },
        ),
        /** A creator's tool: holds the ball at a point, or launches it from
         *  there where the velocity is not zero. With `atHold`, it holds the
         *  ball on the free-play hold as the arena stands, whatever the point.
         *  The playtest actions send it. */
        placeBall: defineCommand(
            {
                x: number(-100, 100),
                y: number(0, 100),
                z: number(-100, 100),
                vx: number(-100, 100),
                vy: number(-100, 100),
                vz: number(-100, 100),
                atHold: boolean(),
            },
            { creator: true, refusals: Object.values(PlaceBallRefusal) },
        ),
        /** A creator's tool: a slow ball that drops onto the sender's car
         *  from a few metres away, to try the set alone. */
        feedSlowBall: defineCommand(
            {},
            { creator: true, refusals: Object.values(FeedBallRefusal) },
        ),
    },
    actions: {
        /** F or the left shoulder: the set. Its handler sends `set` with
         *  the court's ball. */
        set: pageAction({
            keys: ["KeyF"],
            gamepad: [GamepadButton.LeftShoulder],
            displayName: "Set",
            description:
                "Lifts a slow ball near the car straight up, or nearly, on your side.",
        }),
    },
    systems: [
        defineSystem({
            name: "hits",
            phase: Phase.Input,
            predicted: true,
            answers: ["hit", "set"],
            run: (step) => runCourtSystem(step, readHits),
        }),
        //  After the tick's move, so the page tests its car where the
        //  room's next tick has it.
        defineSystem({
            name: "sendHits",
            phase: Phase.Physics,
            runsOn: RunContext.Client,
            after: [core.systems.physics],
            run: sendHits,
        }),
        defineSystem({
            name: "keepBall",
            phase: Phase.Rules,
            run: (step) => runCourtSystem(step, keepBall),
        }),
        defineSystem({
            name: "placeBalls",
            phase: Phase.Rules,
            answers: ["placeBall"],
            run: (step) => runCourtSystem(step, placeBalls),
        }),
        defineSystem({
            name: "keepSetSpends",
            phase: Phase.Rules,
            run: (step) => runCourtSystem(step, keepSetSpends),
        }),
        defineSystem({
            name: "feedBalls",
            phase: Phase.Rules,
            answers: ["feedSlowBall"],
            run: (step) => runCourtSystem(step, feedBalls),
        }),
        defineSystem({
            name: "returnBall",
            phase: Phase.Rules,
            run: (step) => runCourtSystem(step, returnBall),
        }),
    ],
}));
