import {
    addTrait,
    definePlugin,
    defineSystem,
    defineTrait,
    isPlayingAlone,
    measureLength,
    Phase,
    readEvents,
    readTrait,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { HayknotAct, HayknotTrait } from "../combat/hayknots";
import { SwordStruckEvent } from "../combat/swordplay";
import { runAlone } from "./alone";
import { DummyTrainingTrait } from "./dummyTraining";
import { findDummy, findPlayersCharacter, readFoot } from "./guide";
import { GuideMoment, isMomentWaiting } from "./moments";

//  The guide's dog shows the dodge before the player tries it: it goes
//  into the dummy's reach, the dummy swings its own swing at it, and the
//  dog hops out of the mark. The dummy's tell, timing and wedge are its
//  real ones, so what the player watches is what they then meet.

/** What the dog does at the dummy, in order. */
export enum ShowingAct {
    /** No showing: the dog is the guide's, or sits at its mark. */
    None = "none",
    /** Barks from its mark for the player to watch. */
    Call = "call",
    RunIn = "run-in",
    /** In the dummy's reach, before it and through the start of its tell. */
    Dare = "dare",
    HopBack = "hop-back",
    /** Back at its mark while the arm comes down and lies there. */
    Watch = "watch",
    /** Hands the turn over, the dummy up again and still turned to it. */
    HandOver = "hand-over",
    /** Back to its mark, cut short. */
    RunOut = "run-out",
}

/** The showing's numbers, for a maintainer to tune by feel. */
export const showingTuning = {
    /** Metres from the dummy at which the player is near enough to see
     *  the first showing. */
    startReach: 5.5,
    /** Metres off at which a player has left a showing before its hop. */
    leaveReach: 8,
    /** Seconds from the lesson's start to the first showing at least. The
     *  dog runs from its farthest seat by the last goal to its mark in
     *  about 2. */
    settleSeconds: 3,
    /** Swings at the player that end without the dodge landed before the
     *  dog shows it again. */
    swingsToRepeat: 3,
    callSeconds: 1,
    /** Seconds into the dummy's tell the dog starts its hop, and the
     *  hop's whole length: it crouches, flies and lands before the lash
     *  comes down. */
    hopAfterSeconds: 0.3,
    hopSeconds: 0.7,
    /** The part of the hop it is off the ground, as shares of it. */
    flight: { from: 0.3, to: 0.643 },
    /** The dummy swings at no one until it is over, so the player's own
     *  first warning never stands under the dog's line. */
    handOverSeconds: 1.2,
    runSpeed: 6,
    /** Metres from the dummy's middle it dares at, and lands and sits at.
     *  The dummy reaches 2.2. */
    dareAt: 1.45,
    sitAt: 3,
};

/** On the world: the dog's act at the dummy, the seconds in it, the
 *  metres west of the dummy it stands, whether it owes the player a
 *  showing, and the player's swings since the last one. */
export const DodgeShowingTrait = defineTrait("dodgeShowing", {
    act: ShowingAct.None,
    seconds: 0,
    metres: showingTuning.sitAt,
    /** From the lesson's start, and again after the swings that ask for a
     *  repeat, until the dog has landed its hop. */
    isOwed: true,
    /** Whether the player cut a showing short, which holds the next back
     *  until they walk off or let the swings for a repeat go by. */
    isTakenOver: false,
    failedSwings: 0,
    openSeconds: 0,
    /** The dummy's act a step ago, to see a swing end. */
    lastAct: HayknotAct.Idle,
});

/** The acts up to the hop's landing, which a player's strike cuts short. */
const actsToHop: readonly ShowingAct[] = [
    ShowingAct.Call,
    ShowingAct.RunIn,
    ShowingAct.Dare,
    ShowingAct.HopBack,
];
/** The acts the dummy turns to the dog in, and swings where it reaches. */
const luringActs: readonly ShowingAct[] = [
    ...actsToHop,
    ShowingAct.Watch,
    ShowingAct.HandOver,
];

/** The dog's place at the dummy: west of it, on the open path, in line
 *  with it so its hop reads from the side. */
export function readShowingPlace(world: World) {
    const at = readFoot(findDummy(world));
    const held = world.get(DodgeShowingTrait);
    return at && held ? { x: at[0] - held.metres, y: at[1], z: at[2] } : null;
}

/** Whether the dodge is the player's to learn now: the dummy awake and
 *  not beaten. */
function isLessonOpen(world: World) {
    const dummy = findDummy(world);
    return (
        !!dummy &&
        readTrait(dummy, HayknotTrait)?.isResting === false &&
        !world.get(DummyTrainingTrait)?.isDodgeLanded
    );
}

const readPlayerMetres = (world: World, at: readonly number[]) => {
    const feet = readFoot(findPlayersCharacter(world));
    return feet ? measureLength(feet[0] - at[0], feet[2] - at[2]) : Infinity;
};

const eased = (share: number) => share * share * (3 - 2 * share);

/** Steps the dog's showing, and points the dummy at the dog through it. */
function stepShowing(step: AuthoritativeStep) {
    const { world } = step;
    //  Read on every map, so a new farm's glade starts from its own blows.
    const blows = readEvents(step, SwordStruckEvent);
    const was = world.get(DodgeShowingTrait);
    const dummy = findDummy(world);
    const knot = dummy && readTrait(dummy, HayknotTrait);
    const at = readFoot(dummy);
    if (!was || !dummy || !knot || !at) return;
    const tuning = showingTuning;
    const held = { ...was, seconds: was.seconds + step.deltaSeconds };
    const begin = (act: ShowingAct) => {
        held.act = act;
        held.seconds = 0;
    };
    const hasSwingEnded =
        was.lastAct === HayknotAct.Recover && knot.act === HayknotAct.Idle;
    if (hasSwingEnded && !knot.isLureSwing) held.failedSwings += 1;
    held.lastAct = knot.act;
    const isOpen = isLessonOpen(world);
    const playerMetres = readPlayerMetres(world, at);
    const isNear = playerMetres <= tuning.startReach;
    if (isOpen) held.openSeconds += step.deltaSeconds;
    if (!isNear) held.isTakenOver = false;
    if (held.failedSwings >= tuning.swingsToRepeat) {
        held.isOwed = true;
        held.isTakenOver = false;
    }
    const isStruck = blows.some(({ entity }) => entity === dummy);
    //  A player who steps in and strikes takes the lesson over.
    const isLeft = playerMetres > tuning.leaveReach;
    if (actsToHop.includes(held.act) && (!isOpen || isStruck || isLeft)) {
        begin(ShowingAct.RunOut);
        held.isTakenOver = isStruck;
        held.failedSwings = 0;
    }
    switch (held.act) {
        case ShowingAct.None:
            if (!isOpen || knot.act !== HayknotAct.Idle) break;
            //  The dog never speaks over the player's own thought.
            if (isMomentWaiting(world, GuideMoment.ThoughtDodgeDummy)) break;
            if (!held.isOwed || held.isTakenOver || !isNear) break;
            if (held.openSeconds < tuning.settleSeconds) break;
            begin(ShowingAct.Call);
            break;
        case ShowingAct.Call:
            if (held.seconds >= tuning.callSeconds) begin(ShowingAct.RunIn);
            break;
        case ShowingAct.RunIn:
            held.metres = Math.max(
                held.metres - tuning.runSpeed * step.deltaSeconds,
                tuning.dareAt,
            );
            if (held.metres === tuning.dareAt) begin(ShowingAct.Dare);
            break;
        case ShowingAct.Dare:
            if (
                knot.act === HayknotAct.Tell &&
                knot.isLureSwing &&
                knot.seconds >= tuning.hopAfterSeconds
            )
                begin(ShowingAct.HopBack);
            break;
        case ShowingAct.HopBack: {
            const { from, to } = tuning.flight;
            const share = held.seconds / tuning.hopSeconds;
            const flown = Math.min(
                Math.max((share - from) / (to - from), 0),
                1,
            );
            held.metres =
                tuning.dareAt + (tuning.sitAt - tuning.dareAt) * eased(flown);
            if (share < 1) break;
            begin(ShowingAct.Watch);
            held.isOwed = false;
            held.failedSwings = 0;
            break;
        }
        case ShowingAct.Watch:
            if (knot.act === HayknotAct.Idle) begin(ShowingAct.HandOver);
            break;
        case ShowingAct.HandOver:
            if (isStruck || held.seconds >= tuning.handOverSeconds)
                begin(ShowingAct.None);
            break;
        case ShowingAct.RunOut:
            held.metres = Math.min(
                held.metres + tuning.runSpeed * step.deltaSeconds,
                tuning.sitAt,
            );
            if (held.metres === tuning.sitAt) begin(ShowingAct.None);
            break;
    }
    setTrait(step, world, DodgeShowingTrait, held);
    //  A swing owed to the dog comes first, so until then it only turns
    //  to it.
    const hasLure =
        luringActs.includes(held.act) ||
        (isOpen && held.isOwed && !held.isTakenOver);
    if (hasLure || knot.hasLure)
        setTrait(step, dummy, HayknotTrait, {
            hasLure,
            lureX: at[0] - held.metres,
            lureZ: at[2],
        });
}

/** The dog's showing of the dodge at the glade's dummy. Nothing of it is
 *  saved: a player who comes back mid-lesson is shown it again. */
export const dodgeShowing = definePlugin(() => ({
    name: "dodge-showing",
    setup(world, writer) {
        if (!isPlayingAlone(world)) return;
        addTrait(writer, world, DodgeShowingTrait);
    },
    systems: [
        defineSystem({
            name: "stepDodgeShowing",
            phase: Phase.Rules,
            description:
                "Runs the guide dog into the dummy's reach as the dodge's lesson opens, and again after three swings the player did not dodge, with the dummy's swing aimed at the dog.",
            run: runAlone(stepShowing),
        }),
    ],
}));
