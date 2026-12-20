import {
    Hud,
    Panel,
    PanelVariant,
    Slot,
    Text,
    useDevtools,
    useEvent,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    readFlight,
    readGameSeconds,
    type Entity,
} from "@spawnite/engine/core";
import { useEffect, useRef, useState } from "react";
import { HitGrade } from "../ball/hitRule";
import { SetTier } from "../ball/set";
import {
    BallHitEvent,
    readLocalHitGuess,
    readLocalHitGuessBall,
    type BallHitRecord,
} from "../ball/hits";
import { readFlightApex } from "../bots/machine";
import { readLocalCar } from "../car/car";
import type { Tuning } from "../tuning/defaults";
import { readAppliedTuning, readTuningRevision } from "../tuning/tuning";

//  The hit readout: after each of the player's own hits, for two seconds,
//  the grade and the speed out, the closing speed at the contact and the
//  part of it the car's spin gave, or under the timed rule the timing, the
//  centrality and the closing speed, so a tuning session reads every hit
//  at a glance while driving. The page draws its own guess at once, and
//  the room's accepted hit beside it when its word comes.

/** A hit as the readout reads it: `BallHitEvent`'s fields. */
export type ReadoutHit = Omit<BallHitRecord, "car"> & { car: Entity | null };

/** Which response made a hit, as the `hitResponse` key chose it. */
export enum HitResponse {
    /** The default: a collision at the contact. */
    Collision = "collision",
    /** The timed rule, for the first evening's comparison. */
    Timed = "timed",
}

/** The response the tuning record's `hitResponse` names. */
export function readHitResponse(tuning: Pick<Tuning, "hitResponse">) {
    return tuning.hitResponse === 1 ? HitResponse.Timed : HitResponse.Collision;
}

/** The response that made `hit`, read from `tuning` where the hit came at
 *  the page's tuning `revision`, and null where the tuning has changed
 *  since, since the hit's record does not name its response. */
export function readResponseAt(
    hit: Pick<ReadoutHit, "tuningRevision">,
    tuning: Pick<Tuning, "hitResponse">,
    revision: number,
) {
    return hit.tuningRevision === revision ? readHitResponse(tuning) : null;
}

/** The readout's words for one hit. */
export interface HitWords {
    grade: string;
    speed: string;
    /** What made the speed, in the response's own terms. */
    details: string[];
}

const gradeWords: Record<HitGrade, string> = {
    [HitGrade.Clean]: "Clean",
    [HitGrade.Good]: "Good",
    [HitGrade.Weak]: "Weak",
    [HitGrade.Touch]: "Touch",
    [HitGrade.Set]: "Set",
};

/** The timing's words: the room's timing score `T`, 1 inside the sweet
 *  window as it stood at the hit, and the roll's milliseconds off its
 *  peak. No roll for a touch. */
function describeTiming(hit: ReadoutHit) {
    if (hit.grade === HitGrade.Touch) return "No roll";
    const score = `T ${hit.timing.toFixed(2)}`;
    const milliseconds = Math.round(Math.abs(hit.offsetSeconds) * 1000);
    if (milliseconds === 0) return `${score}, on the peak`;
    return `${score}, ${milliseconds} ms ${hit.offsetSeconds < 0 ? "early" : "late"}`;
}

/** The readout's words for `hit` under `response`, from its own fields
 *  alone, so they read the same after a later tuning write. A set names
 *  its tier and gap. A null response, one the page cannot know, gives the
 *  closing speed alone. */
export function describeHit(
    hit: ReadoutHit,
    response: HitResponse | null = HitResponse.Collision,
): HitWords {
    if (hit.grade === HitGrade.Set)
        return {
            grade: gradeWords[hit.grade],
            speed: `${hit.speed.toFixed(1)} m/s`,
            details: [
                hit.setTier === SetTier.Loose ? "Loose" : "Clean",
                `gap ${Math.max(hit.gap, 0).toFixed(2)} m`,
            ],
        };
    const closing = `Closing ${hit.closingSpeed.toFixed(1)} m/s`;
    const details = {
        [HitResponse.Timed]: () => [
            describeTiming(hit),
            `${Math.round(hit.centrality * 100)}% central`,
            closing,
        ],
        [HitResponse.Collision]: () => [
            closing,
            `${hit.spinClosingSpeed.toFixed(1)} from the spin`,
        ],
    };
    return {
        grade: gradeWords[hit.grade],
        speed: `${hit.speed.toFixed(1)} m/s`,
        details: response ? details[response]() : [closing, "response unknown"],
    };
}

/** The readout's line that sets the page's guess beside the room's word:
 *  the room's speed once it has come, "waiting" before, and the other car
 *  where the room gave the guess's launch to another car. */
export function describeAgreement(
    guess: Pick<ReadoutHit, "speed"> | null,
    room: Pick<ReadoutHit, "speed"> | null,
    isTaken = false,
) {
    const page = `Page ${guess ? `${guess.speed.toFixed(1)} m/s` : "no guess"}`;
    if (isTaken) return `${page} · another car took it`;
    return `${page} · room ${room ? `${room.speed.toFixed(1)} m/s` : "waiting"}`;
}

/** The share of a launch's speed that points up past which a clear into
 *  the roof reads as a roll from under the ball, about 45°. */
const steepShare = 0.7;

/** The readout's one hint: a roll from under the ball that sends it
 *  steeply up into the roof, as a digger's roll does, where a touch would
 *  have dug it. Null for every other hit. The launch is the ball's flight
 *  just after the hit. */
export function readUnderBallHint(
    hit: Pick<ReadoutHit, "grade">,
    launch: {
        position: { y: number };
        velocity: { x: number; y: number; z: number };
    },
    tuning: Readonly<Tuning>,
    tickSeconds = 1 / 60,
) {
    if (hit.grade === HitGrade.Touch) return null;
    const { x, y, z } = launch.velocity;
    const speed = Math.hypot(x, y, z);
    if (y <= 0 || y < steepShare * speed) return null;
    const top = readFlightApex(
        launch.position.y,
        launch.velocity,
        tuning.ballGravity,
        tuning.ballDrag,
        tickSeconds,
    );
    return top >= tuning.roofHeight - tuning.ballRadius
        ? "under the ball: touch to dig"
        : null;
}

/** Seconds a hit's readout stays up. */
const shownSeconds = 2;

/** A hit the readout shows, its words and what it reads beside them
 *  fixed as it came. */
export interface ShownHit {
    hit: ReadoutHit;
    words: HitWords;
    /** The ball it was on, which the room's word for the guess names. */
    ball: Entity | null;
    /** The page's own guess of the hit, and the room's accepted hit once
     *  its word has come. */
    guess: ReadoutHit | null;
    room: ReadoutHit | null;
    /** Whether the room gave the guess's launch to another car. */
    isTaken: boolean;
    /** The game second it came at. */
    atSeconds: number;
    hint: string | null;
}

/** Seconds the room's word may trail the page's guess of the same hit, or
 *  lead it, and still settle it: as long as the readout shows it. */
const guessWaitSeconds = shownSeconds;

/** The room's word as the readout keeps it, with its words and the game
 *  second it came. */
export interface RoomWord {
    word: ReadoutHit;
    words: HitWords;
    atSeconds: number;
}

/** The key the room's words are kept by: the ball and the source launch
 *  the hit came off. */
export function readLaunchKey(ball: Entity | null, fromLaunch: number) {
    return `${String(ball)}:${fromLaunch}`;
}

/** What the readout shows once the room's word `word`, on `ball`, comes at
 *  `atSeconds`, after `last`. The own car's word stands, beside the page's
 *  waiting guess from the same launch of the same ball, whose hint it
 *  keeps. Another car's word for that launch settles the guess as taken,
 *  and any other word leaves the readout as it was. */
export function takeRoomWord(
    last: ShownHit | null,
    word: ReadoutHit,
    ball: Entity,
    ownCar: Entity,
    atSeconds: number,
    words: HitWords,
): ShownHit | null {
    const waiting =
        last?.guess &&
        !last.room &&
        !last.isTaken &&
        last.ball === ball &&
        last.guess.fromLaunch === word.fromLaunch &&
        atSeconds - last.atSeconds <= guessWaitSeconds
            ? last
            : null;
    if (word.car !== ownCar)
        return waiting ? { ...waiting, isTaken: true, atSeconds } : last;
    return {
        hit: word,
        words,
        ball,
        guess: waiting?.guess ?? null,
        room: word,
        isTaken: false,
        atSeconds,
        hint: waiting?.hint ?? null,
    };
}

/** What the readout shows once the page's own guess `shown` comes, where
 *  the room's word for its launch, `answer`, may have reached the page
 *  first: the own car's word, with the guess beside it, or the guess taken
 *  where another car's word named the launch. */
export function takeGuess(
    shown: ShownHit,
    answer: RoomWord | undefined,
    ownCar: Entity | undefined,
): ShownHit {
    if (!answer || shown.atSeconds - answer.atSeconds > guessWaitSeconds)
        return shown;
    //  The room's own record leads, as it does where the guess came first.
    return answer.word.car === ownCar
        ? { ...shown, hit: answer.word, words: answer.words, room: answer.word }
        : { ...shown, isTaken: true };
}

/** Room words kept for a guess that renders after them. */
const keptWords = 16;

/** The local player's latest hit with the game second it came at: the
 *  page's own guess at once, then the room's word for it. */
function useLatestOwnHit() {
    const world = useWorld();
    const [latest, setLatest] = useState<ShownHit | null>(null);
    //  The room's latest words, by ball and source launch, for a guess
    //  whose render comes after them.
    const wordsRef = useRef(new Map<string, RoomWord>());
    /** The words for `hit` in its own response, where the page can know it. */
    const describe = (hit: ReadoutHit) =>
        describeHit(
            hit,
            readResponseAt(
                hit,
                readAppliedTuning(world),
                readTuningRevision(world).revision,
            ),
        );
    /** The page's guess, with the hint from the ball's flight just after
     *  the hit, under the court as it stands. */
    const showGuess = (hit: ReadoutHit) => {
        const atSeconds = readGameSeconds(world);
        //  The ball the guess met, which a replacement since leaves alone.
        const ball = readLocalHitGuessBall(world);
        const launch = ball && readFlight(world, ball, { atSeconds });
        const shown: ShownHit = {
            hit,
            words: describe(hit),
            ball,
            guess: hit,
            room: null,
            isTaken: false,
            atSeconds,
            hint: launch
                ? readUnderBallHint(hit, launch, readAppliedTuning(world))
                : null,
        };
        const answer = wordsRef.current.get(
            readLaunchKey(ball, hit.fromLaunch),
        );
        setLatest(takeGuess(shown, answer, readLocalCar(world)));
    };
    //  The latest `showGuess`, so a new guess alone runs the effect.
    const showGuessRef = useRef(showGuess);
    showGuessRef.current = showGuess;
    //  A copy, so a new guess compares apart from the last.
    const guess = useWorldRead((read) => {
        const record = readLocalHitGuess(read);
        return record ? { ...record } : null;
    });
    useEffect(() => {
        if (guess) showGuessRef.current(guess);
    }, [guess]);
    useEvent(BallHitEvent, ({ record, entity }) => {
        const car = readLocalCar(world);
        if (!car || !entity) return;
        const word = { ...record };
        const atSeconds = readGameSeconds(world);
        const kept = wordsRef.current;
        const words = describe(word);
        kept.set(readLaunchKey(entity, word.fromLaunch), {
            word,
            words,
            atSeconds,
        });
        if (kept.size > keptWords) kept.delete(kept.keys().next().value ?? "");
        setLatest((last) =>
            takeRoomWord(last, word, entity, car, atSeconds, words),
        );
    });
    return latest;
}

/** The readout, under the boost meter on the player's own page. */
export function HitReadout() {
    //  A tuning tool: it shows with the devtools open, where the tuning
    //  and drill panels are, and never on a player's screen.
    const isTuning = useDevtools((state) => state.editing);
    return isTuning ? <ShownHitReadout /> : null;
}

/** The readout itself, while the tuning tools are open. */
function ShownHitReadout() {
    const latest = useLatestOwnHit();
    const now = useWorldRead((world) => Math.floor(readGameSeconds(world) * 4));
    if (!latest || now / 4 > latest.atSeconds + shownSeconds) return null;
    const { words, guess, room, isTaken, hit } = latest;
    return (
        //  In the HUD's own layer: the court mounts the readout among its
        //  views, inside the canvas.
        <Hud>
            <Panel slot={Slot.Bottom} variant={PanelVariant.Glass}>
                <Text as="div" size="lg" className="font-bold">
                    {words.grade} · {words.speed}
                </Text>
                <Text as="div" tabular>
                    {words.details.join(" · ")}
                </Text>
                <Text as="div" tabular>
                    {describeAgreement(guess, room, isTaken)} · rev{" "}
                    {hit.tuningRevision}
                </Text>
                {latest.hint && <Text as="div">{latest.hint}</Text>}
            </Panel>
        </Hud>
    );
}
