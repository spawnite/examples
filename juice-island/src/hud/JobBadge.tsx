import {
    readField,
    readTrait,
    readUnixSeconds,
    Text,
    type Entity,
    type World,
} from "@spawnite/engine";
import { CarrierTrait, countCargo } from "@spawnite/engine/carrying";
import { PressTrait } from "../juice/stations";
import { findHopper } from "../juice/hoppers";
import { HopperSide, OrderKind } from "../workers/helpers";
import type { WorkerOrder } from "../workers/workplaces";
import { IslandPicture } from "./IslandPicture";

interface JobBadgeProps {
    picture: string;
    /** The sender's colour, round the disc or in the ring. */
    colour: string;
    /** How full the worker's basket or crate is while it works, or how
     *  far its job has run, a tenth at a time; null while it walks. */
    share: number | null;
    /** Whole seconds until the walk or the job ends, drawn over the dimmed
     *  picture; none for a job with no known end. */
    seconds?: number;
    /** What it is, for a screen reader; none where its caller speaks for it. */
    label?: string;
    className?: string;
}

/** The ring's radius and stroke, as the grow ring's. */
const ringRadius = 16;
const ringStroke = 5;
const ringLength = 2 * Math.PI * ringRadius;

/** A worker's job mark, as it stands over the thing and in the thing's
 *  bubble: the job's picture on a disc ringed in its sender's colour while
 *  the worker walks there, then a ring in that colour that fills as it
 *  works. */
export function JobBadge({
    picture,
    colour,
    share,
    seconds,
    label,
    className,
}: JobBadgeProps) {
    if (share === null)
        return (
            <Text
                as="div"
                className={`island-find ${className ?? ""}`}
                style={{ borderColor: colour }}
            >
                <SpokenLabel label={label} />
                <IslandPicture
                    picture={picture}
                    label=""
                    className={`size-[1.9em] ${seconds === undefined ? "" : "brightness-55"}`}
                />
                <BadgeSeconds seconds={seconds} />
            </Text>
        );
    return (
        <Text as="div" className={`island-grow ${className ?? ""}`}>
            <SpokenLabel label={label} />
            <svg viewBox="0 0 40 40" aria-hidden>
                <circle
                    className="island-grow-track"
                    cx="20"
                    cy="20"
                    r={ringRadius}
                    strokeWidth={ringStroke}
                />
                <circle
                    className="island-grow-fill"
                    style={{ stroke: colour }}
                    cx="20"
                    cy="20"
                    r={ringRadius}
                    strokeWidth={ringStroke}
                    strokeDasharray={ringLength}
                    strokeDashoffset={ringLength * (1 - share)}
                />
            </svg>
            {/*  Dimmed under its seconds so the digits read, while it still
                 shows what the job is. */}
            <IslandPicture
                picture={picture}
                label=""
                className={`relative size-[1.7em] ${seconds === undefined ? "" : "brightness-55"}`}
            />
            <BadgeSeconds seconds={seconds} />
        </Text>
    );
}

/** The seconds over the badge's dimmed picture, so the digits read while
 *  the picture still shows what the job is. */
function BadgeSeconds({ seconds }: Pick<JobBadgeProps, "seconds">) {
    if (seconds === undefined) return null;
    return (
        <Text
            as="div"
            tabular
            aria-hidden
            className="island-grow-seconds island-outlined"
        >
            {seconds}
        </Text>
    );
}

/** The badge's words for a screen reader, which a plain box cannot carry
 *  as its name. */
function SpokenLabel({ label }: Pick<JobBadgeProps, "label">) {
    if (!label) return null;
    return (
        <Text as="span" className="sr-only">
            {label}
        </Text>
    );
}

/** `seconds` in words, for a screen reader. */
export function readSecondsWords(seconds: number) {
    return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}

/** How far a job has run, a tenth at a time, and the whole seconds until
 *  it ends where its end is known. */
export interface JobRing {
    share: number;
    seconds?: number;
}

/** The ring of `worker` at work on `order`: a held press counts down to
 *  its next bottle, and any other job fills with the worker's basket or
 *  crate, whose end nobody knows. */
export function readJobRing(
    world: World,
    worker: Entity,
    order: Pick<WorkerOrder, "kind" | "index">,
): JobRing {
    const countdown =
        order.kind === OrderKind.Hold && readPressCountdown(world, order.index);
    return countdown || { share: readCargoShare(worker) };
}

/** `press`'s countdown to its next bottle, from the end the room keeps,
 *  so a page that opens mid-bottle counts from where it stands; null
 *  while the press waits. */
export function readPressCountdown(
    world: World,
    press: number,
): Required<JobRing> | null {
    const west = findHopper(world, { press, side: HopperSide.West });
    const stamp = west && readTrait(west, PressTrait);
    if (!stamp?.endsAtSeconds) return null;
    const { startedAtSeconds, endsAtSeconds } = stamp;
    const now = readUnixSeconds(world);
    const run = (now - startedAtSeconds) / (endsAtSeconds - startedAtSeconds);
    return {
        share: Math.round(Math.min(1, Math.max(0, run)) * 10) / 10,
        seconds: Math.max(0, Math.ceil(endsAtSeconds - now)),
    };
}

/** How full `worker`'s basket or crate is, a tenth at a time. */
export function readCargoShare(worker: Entity) {
    const capacity = readField(worker, CarrierTrait, "capacity") ?? 1;
    return Math.round((countCargo(worker) / capacity) * 10) / 10;
}
