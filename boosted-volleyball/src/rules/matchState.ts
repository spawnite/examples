import {
    createQuery,
    defineTrait,
    Reach,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { noStall, type PointReason } from "./referee";
import { Side } from "./sides";
import {
    findInActiveCourt,
    readCourtsInUse,
    runInCourt,
} from "../arena/courts";

/** Where the match stands. */
export enum MatchPhase {
    /** No match: free practice and the drills, with no referee. */
    Off = "off",
    /** Every car on its spot and the ball held, before the serve. */
    Countdown = "countdown",
    /** The serve and the rally. */
    Playing = "playing",
    /** A point was scored: its flash, before the next countdown. */
    Point = "point",
    /** The match is won: its result, before the court goes back to free
     *  practice. */
    Over = "over",
}

/** The match's record, which the room writes and every page reads. */
export const MatchTrait = defineTrait(
    "courtMatch",
    {
        phase: MatchPhase.Off,
        /** The game seconds the phase began at. */
        phaseAtSeconds: 0,
        /** Whether the first serve's count has yet to start, its countdown
         *  waiting on the pages of the match's players: false from the
         *  count's start on, and for every later serve. */
        isWaitingForPages: false,
        orange: 0,
        blue: 0,
        servingSide: Side.Orange,
        /** The seat, 0 or 1, of each side's next server. */
        orangeServer: 0,
        blueServer: 1,
        winner: null as Side | null,
        /** Whether an idle car takes each seat no player holds. False in
         *  Ranked, where a side a player left plays on short. */
        fillsEmptySeats: true,
        /** Whether the match ended because the losing side had no car
         *  left, with the score as it stood. */
        isForfeit: false,
        /** The game seconds the winners took their marks for the line-up
         *  at, or null before. The camera cuts and the burst opens when
         *  the page draws the winners there. */
        lineUpAtSeconds: null as number | null,
        /** The last point: who won it, why, and where the ball came down,
         *  for the flash and the partner's spot. */
        pointSide: null as Side | null,
        pointReason: null as PointReason | null,
        pointX: 0,
        pointZ: 0,
        /** The last point's height, the ball's centre where it came down
         *  or stood when called, and its speed then, m/s: for a landing,
         *  the speed it came down at. 0 before any point. */
        pointY: 0,
        pointSpeed: 0,
        /** The player the last point's stats credit, empty for a bot's or
         *  an idle car's, and the effect it plays, empty for the stock one,
         *  both as the room took them at scoring. */
        pointScorerPlayerId: "",
        /** The name of the driver the last point's stats credit, a bot's
         *  included, as the match shows it; empty for none. */
        pointScorerName: "",
        pointEffectKey: "",
    },
    { reach: Reach.Everyone },
);

/** The referee's record of the live rally, beside the match's: the counted
 *  touches, the serve, the side clock and the stall. Every page reads it
 *  for the touch pips and the marks. */
export const RefereeTrait = defineTrait(
    "courtReferee",
    {
        touches: 0,
        countSide: null as Side | null,
        /** The car whose touch counted last, null after a block. */
        toucher: null as Entity | null,
        /** The car whose touch or block opened the touch window, and
         *  when. */
        contactCar: null as Entity | null,
        contactAtSeconds: 0,
        isServe: false,
        lastTouchSide: Side.Orange,
        ballSide: Side.Orange,
        sideClockAtSeconds: 0,
        stallAtSeconds: noStall,
        crossings: 0,
        /** The ball's launch count at the last touch counted, so a launch
         *  is counted once, whatever events tell of it. */
        countedLaunch: -1,
    },
    { reach: Reach.Everyone, entities: ["toucher", "contactCar"] },
);

const matches = createQuery(MatchTrait, RefereeTrait);

/** The match's entity, or undefined before the room spawns it or the page
 *  holds it. */
export function findMatchEntity(world: World): Entity | undefined {
    return findInActiveCourt(world, matches);
}

/** The match's record, or null before the room spawns it. */
export function readMatch(world: World) {
    return findMatchEntity(world)?.get(MatchTrait) ?? null;
}

/** Whether the match record owns this court. */
export function isMatchActive(world: World) {
    return (readMatch(world)?.phase ?? MatchPhase.Off) !== MatchPhase.Off;
}

/** Whether a match owns any court in use: an edit that stands for the
 *  whole room, such as a ball radius or a rebuilt arena, waits for every
 *  court's match, a lesson's on a court of a player's own included. */
export function isAnyCourtInMatch(world: World) {
    return readCourtsInUse(world).some((court) =>
        runInCourt(world, court, () => isMatchActive(world)),
    );
}
