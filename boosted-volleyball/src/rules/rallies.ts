import {
    addOrSetTrait,
    addTrait,
    removeTrait,
    defineCommand,
    definePlugin,
    defineSystem,
    oneOf,
    Phase,
    readCommands,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { readCourtCommands, runCourtSystem } from "../arena/courts";
import { isProductionMatch } from "../tuning/tuning";
import { PracticeActivity, readPracticeActivity } from "../practice/activity";
import { judgeActiveAttempt } from "../practice/activityRoom";
import { bounceDeadBall } from "./deadBall";
import { findMatchEntity } from "./matchState";
import {
    PointEffectTrialsTrait,
    PointEffectTrialTrait,
    readPointEffectTrials,
} from "./pointEffect";
import { endMatch, referee, standMatch, startMatch, stepMatch } from "./rally";

/** Why the room refuses a match command. */
export enum MatchRefusal {
    /** A match is already on. */
    MatchOn = "match-on",
    /** No match can be ended by the creator. */
    NoMatch = "no-match",
    InMatch = "in-match",
}

/** The rules: the match's record, its commands, the referee and the steps
 *  between rallies, all on the room. With no match the court is free
 *  practice and nothing judges the ball. */
export const rallies = definePlugin(() => ({
    name: "rallies",
    setup: (world, writer) => {
        addTrait(
            writer,
            world,
            PointEffectTrialsTrait,
            readPointEffectTrials(),
        );
        return () => removeTrait(writer, world, PointEffectTrialsTrait);
    },
    commands: {
        /** Starts a 2v2 match on the court with every player in it, idle
         *  cars filling the empty seats: the dev panel's Start match. The
         *  creator's alone, as the lobby calls `startMatch` on the room. */
        startMatch: defineCommand(
            {},
            {
                creator: true,
                refusals: [MatchRefusal.MatchOn, MatchRefusal.InMatch],
            },
        ),
        /** Ends the match at once and goes back to free practice. Only
         *  the creator can press it. A finished queue match keeps its results. */
        endMatch: defineCommand(
            {},
            {
                creator: true,
                refusals: [MatchRefusal.NoMatch, MatchRefusal.InMatch],
            },
        ),
        /** A creator's tool: every point plays the effect `effect` names,
         *  the stock one included, whoever scores, until `none` ends the
         *  trial, so a still or a test plays an effect no player wears yet.
         *  The playtest's point script sends it. */
        tryPointEffect: defineCommand(
            {
                effect: oneOf(PointEffectTrialsTrait),
            },
            {
                creator: true,
                refusals: [MatchRefusal.NoMatch, MatchRefusal.InMatch],
            },
        ),
    },
    systems: [
        defineSystem({
            name: "standMatch",
            phase: Phase.Rules,
            run: (step) => runCourtSystem(step, standMatch),
        }),
        defineSystem({
            name: "matchCommands",
            phase: Phase.Rules,
            answers: ["startMatch", "endMatch", "tryPointEffect"],
            run: (step) => runCourtSystem(step, readMatchCommands),
        }),
        //  The seats and the server before the referee, so a timeout lob
        //  on the tick a server's car left is the new server's.
        defineSystem({
            name: "rally",
            phase: Phase.Rules,
            run: (step) => runCourtSystem(step, stepMatch),
        }),
        defineSystem({
            name: "referee",
            phase: Phase.Rules,
            run: (step) => runCourtSystem(step, referee),
        }),
        //  After the referee, so a point's landed ball hops on the tick
        //  the point is called.
        defineSystem({
            name: "deadBall",
            phase: Phase.Rules,
            run: (step) => runCourtSystem(step, bounceDeadBall),
        }),
    ],
}));

/** Answers `startMatch`, `endMatch` and `tryPointEffect`. */
function readMatchCommands(step: AuthoritativeStep) {
    const isTrial =
        !isProductionMatch(step.world) &&
        readPracticeActivity(step.world).activity === PracticeActivity.Open;
    for (const command of readCourtCommands(
        step.world,
        readCommands(step, rallies.commands.startMatch),
    )) {
        if (!isTrial) {
            command.refuse(MatchRefusal.InMatch);
            continue;
        }
        judgeActiveAttempt(step);
        if (startMatch(step)) command.accept();
        else command.refuse(MatchRefusal.MatchOn);
    }
    for (const command of readCourtCommands(
        step.world,
        readCommands(step, rallies.commands.endMatch),
    )) {
        if (!isTrial) command.refuse(MatchRefusal.InMatch);
        else if (endMatch(step)) command.accept();
        else command.refuse(MatchRefusal.NoMatch);
    }
    for (const command of readCourtCommands(
        step.world,
        readCommands(step, rallies.commands.tryPointEffect),
    )) {
        const match = findMatchEntity(step.world);
        if (isProductionMatch(step.world)) command.refuse(MatchRefusal.InMatch);
        else if (!match) command.refuse(MatchRefusal.NoMatch);
        else {
            //  The field admits only a name the set holds.
            const trials = step.world.get(PointEffectTrialsTrait);
            addOrSetTrait(step, match, PointEffectTrialTrait, {
                productKey: trials?.get(command.payload.effect) ?? null,
            });
            command.accept();
        }
    }
}
