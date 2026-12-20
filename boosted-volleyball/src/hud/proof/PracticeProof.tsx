import { Hud, Text } from "@spawnite/engine";
import { DrillKind } from "../../practice/drills";
import { RepResult, type PracticeShown } from "../practice/packRun";
import { practiceWords } from "../practice/practiceWords";
import { readPackShots } from "../../practice/drillShots";
import { PracticeView, type PracticeViewProps } from "../practice/PracticeView";
import type { PracticeProofState } from "./proofState";

//  Practice's screens in each state, development only: fixtures over the
//  live court, with the live screen hidden under them.

/** The Dig's shots, the first `count` made. */
const madeFirst = (count: number) =>
    Array.from(
        { length: readPackShots(DrillKind.Dig).length },
        (_, index) => index < count,
    );

/** The Dig's shots, the last one missed once. */
const missedLast = Array.from(
    { length: readPackShots(DrillKind.Dig).length },
    (_, index) => index === readPackShots(DrillKind.Dig).length - 1,
);

/** The Dig's pack, its last shot under way, the shots before it made. */
const last = readPackShots(DrillKind.Dig).length - 1;
const pack = (change: Partial<PracticeShown & { kind: "pack" }> = {}) =>
    ({
        kind: "pack",
        drill: DrillKind.Dig,
        shot: last,
        made: madeFirst(last),
        missed: madeFirst(0),
        result: null,
        isRetry: false,
        end: null,
        ...change,
    }) satisfies PracticeShown;

/** `drill`'s pack at its end, every shot made on the first try. */
const endOf = (drill: DrillKind) => {
    const shots = readPackShots(drill).length;
    return {
        shown: pack({
            drill,
            shot: 0,
            made: Array.from({ length: shots }, () => true),
            missed: Array.from({ length: shots }, () => false),
            end: { firstTry: shots, length: shots },
        }),
    };
};

const fixtures: Record<PracticeProofState, Partial<PracticeViewProps>> = {
    "practice-free": { shown: { kind: "free" } },
    "practice-pack": { shown: pack(), isBallWaiting: true },
    //  The ball launched: the deck and the shot's step leave.
    "practice-pack-flight": { shown: pack(), isBallWaiting: false },
    "practice-made": {
        shown: pack({ made: madeFirst(last + 1), result: RepResult.Made }),
    },
    "practice-missed": {
        shown: pack({ missed: missedLast, result: RepResult.Missed }),
    },
    "practice-end": {
        shown: pack({
            shot: 0,
            made: madeFirst(last + 1),
            missed: missedLast,
            end: { firstTry: last, length: last + 1 },
        }),
    },
    "practice-end-refused": {
        shown: pack({
            shot: 0,
            made: madeFirst(last + 1),
            missed: missedLast,
            end: { firstTry: last, length: last + 1 },
        }),
        //  A pick the room did not take, with the leader's search running:
        //  the plate's tallest state.
        pickNotice: practiceWords.tryAgain,
        onCancelSearch: () => undefined,
    },
    //  The last pack's end, whose next press goes back to the first.
    "practice-end-last": endOf(DrillKind.Serve),
    "practice-end-smash": endOf(DrillKind.Smash),
    "practice-end-hang": endOf(DrillKind.Hang),
    "practice-end-wall-read": endOf(DrillKind.WallRead),
    //  The longest pack's name, on the plate's own width, its ball
    //  waiting for a hit, with no launch cue.
    "practice-pack-hang": {
        isBallWaiting: true,
        shown: pack({
            drill: DrillKind.Hang,
            shot: 1,
            made: readPackShots(DrillKind.Hang).map((_, index) => index < 1),
            missed: readPackShots(DrillKind.Hang).map(() => false),
        }),
    },
    //  A member's end plate: no presses, and the leader who picks.
    "practice-end-member": {
        shown: pack({
            shot: 0,
            made: madeFirst(last + 1),
            missed: missedLast,
            end: { firstTry: last, length: last + 1 },
        }),
        isLeader: false,
        onTraining: null,
        onLeave: null,
    },
    "practice-member": {
        shown: pack(),
        isBallWaiting: true,
        isLeader: false,
        resetByName: "Ada",
        onTraining: null,
        onLeave: null,
    },
};

const ignore = () => undefined;

export function PracticeProof({ state }: { state: PracticeProofState }) {
    return (
        <Hud>
            <Text as="div" className="ss-proof ss-proof-practice">
                <PracticeView
                    shown={pack()}
                    isLeader
                    leaderName="Ada"
                    resetByName={null}
                    notice={null}
                    hintsKey={state}
                    isHintFading={false}
                    onTraining={ignore}
                    onLeave={ignore}
                    onCancelSearch={null}
                    onAgain={ignore}
                    onNextPack={ignore}
                    {...fixtures[state]}
                />
            </Text>
        </Hud>
    );
}
