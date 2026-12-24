import { Icon, Text, usePlayer, useWorldRead } from "@spawnite/engine";
import {
    WorkerPhase,
    readWorkerOrder,
    readWorkerProgress,
} from "../workers/orderState";
import { IdleTap } from "./IdleTap";
import { PressLine } from "./PressLine";
import { listTargetIslanders, TapKind, type TapTarget } from "../controls/tap";
import { readIslanderName, readIslanderTag, readSenderColour } from "./crew";
import { JobBadge, readJobRing, readSecondsWords } from "./JobBadge";
import { jobPictures } from "./QueuedBadge";
import { SpokenAs } from "./SpokenAs";

interface WorkerLineProps {
    target: TapTarget;
}

/** What a screen reader hears of each phase, after the islander's name. */
const phaseWords: Record<WorkerPhase, string> = {
    [WorkerPhase.Walking]: "on the way",
    [WorkerPhase.Working]: "at work",
    [WorkerPhase.Leaving]: "taking it away",
};

/** The line in words, for a screen reader: the walk's seconds, or a held
 *  press's to its next bottle. */
function readWorkerWords(
    name: string,
    phase: WorkerPhase,
    seconds: number,
    bottleSeconds: number | undefined,
) {
    const words = `${name}, ${phaseWords[phase]}`;
    if (phase === WorkerPhase.Walking)
        return `${words}, ${readSecondsWords(seconds)}`;
    if (phase === WorkerPhase.Working && bottleSeconds !== undefined)
        return `${words}, next bottle in ${readSecondsWords(bottleSeconds)}`;
    return words;
}

/** The bubble's line for the islander that works `target`, a worker or a
 *  player's own: its job mark as the island draws it, which the open
 *  bubble hides, with who it is at its corner and its seconds over its
 *  picture while it walks, then an arrow as it takes the goods away. The
 *  ring is the value while it works. An idle station shows its own state. */
export function WorkerLine({ target }: WorkerLineProps) {
    const self = usePlayer();
    const line = useWorldRead((world) => {
        const [islander] = listTargetIslanders(world, target);
        const work = islander && readWorkerProgress(islander);
        const order = islander && readWorkerOrder(islander);
        if (!islander || !work || !order) return null;
        const name = readIslanderName(world, islander, self);
        const ring =
            work.phase === WorkerPhase.Working
                ? readJobRing(world, islander, order)
                : null;
        return {
            words: readWorkerWords(
                name,
                work.phase,
                Math.ceil(work.seconds),
                ring?.seconds,
            ),
            tag: readIslanderTag(world, islander, self),
            phase: work.phase,
            seconds: Math.ceil(work.seconds),
            picture: jobPictures[order.kind],
            colour: readSenderColour(world, islander),
            share: ring?.share ?? null,
            ringSeconds: ring?.seconds,
        };
    });
    const mark = line && (
        <Text
            as="output"
            aria-label={line.words}
            className="island-worker-line island-parchment island-ink flex w-fit items-center gap-1.5 self-center px-2 py-0.5"
        >
            <SpokenAs words={line.words}>
                <Text as="div" className="island-queued-mark">
                    <JobBadge
                        picture={line.picture}
                        colour={line.colour}
                        share={line.share}
                        seconds={
                            line.phase === WorkerPhase.Walking
                                ? line.seconds
                                : line.ringSeconds
                        }
                    />
                    <Text as="span" className="island-queue-place">
                        {line.tag}
                    </Text>
                </Text>
                {line.phase === WorkerPhase.Leaving && (
                    <Icon name="arrow-big-right" className="size-[1.6em]" />
                )}
            </SpokenAs>
        </Text>
    );
    if (target.kind !== TapKind.Press)
        return mark ?? <IdleTap target={target} />;
    return (
        <PressLine
            press={target.index}
            isHolding={line?.ringSeconds !== undefined}
        >
            {mark}
        </PressLine>
    );
}
