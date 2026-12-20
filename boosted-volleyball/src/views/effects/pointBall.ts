import {
    FlightTrait,
    readDrawnFlight,
    readGameSeconds,
    readTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
} from "../../rules/match";

//  A point's effect may take the ball: the effect that plays for a point
//  says from when, and the ball's views hide it from then until the next
//  serve holds it. Kept on the page, by the point's game seconds, since
//  two scorers' effects can differ. With no word the ball stays shown,
//  except through the winners' shot and results.
//  The match's record says when the point is over, so a page that drew
//  no frame of the hold still shows the next rally's ball.

/** A point effect holds the ball only for the phase that scored it. */
export interface PointRecord {
    phase: MatchPhase;
    phaseAtSeconds: number;
}

/** Which point a hide plays for, which says how long it lasts. */
enum HideKind {
    /** The match's point, while its record shows it. */
    Point = "point",
    /** Practice's, while its ball lies where it came down. */
    Practice = "practice",
    /** A match ball the page drew down before the room's word on it,
     *  while it lies there or the room's point after it shows. */
    Landing = "landing",
}

interface PointHide {
    afterSeconds: number;
    kind: HideKind;
    /** Whether the hide outlasts the next launch until the page draws it. */
    waitsForDraw: boolean;
}

/** Each point's hide, by the point's game seconds. */
export type PointHides = Map<number, PointHide>;

/** A record with no hide yet. */
export function createPointHides(): PointHides {
    return new Map();
}

/** Notes that the effect of the point scored at `pointAtSeconds` takes the
 *  ball `afterSeconds` after it, while `record` still shows that point. */
export function notePointHide(
    hides: PointHides,
    record: PointRecord,
    {
        pointAtSeconds,
        afterSeconds,
    }: { pointAtSeconds: number; afterSeconds: number },
) {
    if (!isPointShown(record, pointAtSeconds)) return;
    hides.set(pointAtSeconds, {
        afterSeconds,
        kind: HideKind.Point,
        waitsForDraw: false,
    });
}

/** Notes that an effect takes a match ball the page drew down at
 *  `landedAtSeconds`, not yet due, before the room's point for it. */
export function noteLandingHide(hides: PointHides, landedAtSeconds: number) {
    hides.set(landedAtSeconds, {
        afterSeconds: Infinity,
        kind: HideKind.Landing,
        waitsForDraw: false,
    });
}

/** Hands the hide noted for the landing at `landedAtSeconds` to the point
 *  the room scored for it at `pointAtSeconds`, cued at the same moment,
 *  while `record` shows that point. */
export function confirmLandingHide(
    hides: PointHides,
    record: PointRecord,
    {
        landedAtSeconds,
        pointAtSeconds,
    }: { landedAtSeconds: number; pointAtSeconds: number },
) {
    const landing = hides.get(landedAtSeconds);
    if (landing?.kind !== HideKind.Landing) return;
    hides.delete(landedAtSeconds);
    notePointHide(hides, record, {
        pointAtSeconds,
        afterSeconds: landedAtSeconds + landing.afterSeconds - pointAtSeconds,
    });
}

/** Notes that an effect takes the ball of practice's point that landed at
 *  `pointAtSeconds`, not yet due, until the ball is held or sent again,
 *  or with `waitsForDraw` until the page draws it so. */
export function notePracticeHide(
    hides: PointHides,
    pointAtSeconds: number,
    { waitsForDraw = false }: PracticeHideOptions = {},
) {
    hides.set(pointAtSeconds, {
        afterSeconds: Infinity,
        kind: HideKind.Practice,
        waitsForDraw,
    });
}

/** How practice's hide ends. */
export type PracticeHideOptions = Partial<Pick<PointHide, "waitsForDraw">>;

/** Makes the hide noted for the point scored at `pointAtSeconds` take the
 *  ball from `afterSeconds` after it: an effect notes its point's hide as
 *  the page hears it, not yet due, and cues it as it draws. A hide that has
 *  ended, or one never noted, takes no cue. */
export function cuePointHide(
    hides: PointHides,
    {
        pointAtSeconds,
        afterSeconds,
    }: { pointAtSeconds: number; afterSeconds: number },
) {
    const hide = hides.get(pointAtSeconds);
    if (hide) hide.afterSeconds = afterSeconds;
}

/** Whether `hide`, for the point at `pointAt`, still stands. */
function isHideLive(
    hide: PointHide,
    pointAt: number,
    {
        record,
        launchedAtSeconds,
    }: { record: PointRecord | undefined; launchedAtSeconds: number },
) {
    switch (hide.kind) {
        case HideKind.Practice:
            return launchedAtSeconds <= pointAt;
        case HideKind.Landing:
            //  The room's point hops the dead ball on a launch of its own.
            return (
                launchedAtSeconds <= pointAt ||
                (record?.phase === MatchPhase.Point &&
                    record.phaseAtSeconds >= pointAt)
            );
        case HideKind.Point:
            return !!record && isPointShown(record, pointAt);
    }
}

/** Whether `record` shows the point scored at `pointAtSeconds`. */
function isPointShown(record: PointRecord, pointAtSeconds: number) {
    return (
        record.phase === MatchPhase.Point &&
        record.phaseAtSeconds === pointAtSeconds
    );
}

/** Whether a point's effect hides the ball at `nowSeconds`: from its
 *  moment while `record` still shows the point and the ball, held at
 *  `heldAtSeconds` or null while it flies or lies, was not held since.
 *  Practice's point has no record, so its hide lasts while the ball,
 *  last launched at `launchedAtSeconds`, still lies there, or while the
 *  page has yet to draw that launch where the hide waits for it. A match
 *  ball the page drew down before the room's word lasts the same way, or
 *  while the room's point after it shows. A hide that ended is dropped. */
export function isBallHiddenByPoint(
    hides: PointHides,
    {
        nowSeconds,
        record,
        heldAtSeconds,
        launchedAtSeconds = Infinity,
        isLaunchDrawn = true,
    }: {
        nowSeconds: number;
        record: PointRecord | undefined;
        heldAtSeconds: number | null;
        launchedAtSeconds?: number;
        isLaunchDrawn?: boolean;
    },
): boolean {
    let isHidden = false;
    for (const [pointAt, hide] of hides) {
        const isHeldSince = heldAtSeconds !== null && heldAtSeconds >= pointAt;
        const isLive = isHideLive(hide, pointAt, {
            record,
            launchedAtSeconds,
        });
        const isWaiting = hide.waitsForDraw && !isLaunchDrawn;
        if (!isWaiting && (isHeldSince || !isLive)) {
            hides.delete(pointAt);
            continue;
        }
        if (nowSeconds >= pointAt + hide.afterSeconds) isHidden = true;
    }
    return isHidden;
}

const pageHides = new WeakMap<World, PointHides>();

/** The match's record as a point's hide reads it, if a match runs. */
function readPointRecord(world: World): PointRecord | undefined {
    const match = findMatchEntity(world);
    const record = match && readTrait(match, MatchTrait);
    return record ?? undefined;
}

/** The game seconds of the point the match shows, or null outside one:
 *  the key a point's effect hides the ball by. */
export function readPointAtSeconds(world: World): number | null {
    const record = readPointRecord(world);
    return record?.phase === MatchPhase.Point ? record.phaseAtSeconds : null;
}

/** Hides the ball from `afterSeconds` after the point scored at
 *  `pointAtSeconds` until the next serve's hold: the seam a point's effect
 *  that takes the ball calls on the page. A word for a point the match no
 *  longer shows is dropped. */
export function hideBallAfterPoint(
    world: World,
    pointAtSeconds: number,
    afterSeconds: number,
) {
    const record = readPointRecord(world);
    if (!record) return;
    notePointHide(readPageHides(world), record, {
        pointAtSeconds,
        afterSeconds,
    });
}

/** Notes that practice's point that landed at `pointAtSeconds` plays an
 *  effect that takes the ball, as `notePracticeHide` does. */
export function hideBallAfterPractice(
    world: World,
    pointAtSeconds: number,
    options?: PracticeHideOptions,
) {
    notePracticeHide(readPageHides(world), pointAtSeconds, options);
}

/** Notes that a match ball the page drew down at `landedAtSeconds` plays
 *  an effect that takes the ball, before the room's point, as
 *  `noteLandingHide` does. */
export function hideBallAfterLanding(world: World, landedAtSeconds: number) {
    noteLandingHide(readPageHides(world), landedAtSeconds);
}

/** Hands the hide of the landing at `landedAtSeconds` to the room's point
 *  for it at `pointAtSeconds`, as `confirmLandingHide` does. */
export function confirmBallHide(
    world: World,
    times: { landedAtSeconds: number; pointAtSeconds: number },
) {
    const hides = pageHides.get(world);
    const record = readPointRecord(world);
    if (hides && record) confirmLandingHide(hides, record, times);
}

/** Shows the ball again before its hide for the point at `pointAtSeconds`
 *  ends by itself, as the effect that took it is stopped. */
export function dropBallHide(world: World, pointAtSeconds: number) {
    pageHides.get(world)?.delete(pointAtSeconds);
}

function readPageHides(world: World): PointHides {
    let hides = pageHides.get(world);
    if (!hides) pageHides.set(world, (hides = createPointHides()));
    return hides;
}

/** Cues the hide `hideBallAfterPoint` noted for the point scored at
 *  `pointAtSeconds`, from `afterSeconds` after it, as `cuePointHide` does. */
export function cueBallHide(
    world: World,
    pointAtSeconds: number,
    afterSeconds: number,
) {
    const hides = pageHides.get(world);
    if (hides) cuePointHide(hides, { pointAtSeconds, afterSeconds });
}

/** The room parks the ball for the next serve before the winners show. */
export function isEndBallHidden(record: Pick<PointRecord, "phase"> | null) {
    return record?.phase === MatchPhase.Over;
}

/** Fade the mark with the impact, before the light on the sand dies away. */
export function readPointRingShare(record: PointRecord | null, now: number) {
    if (isEndBallHidden(record)) return 0;
    if (record?.phase !== MatchPhase.Point) return 1;
    return 1 - Math.min(1, Math.max(0, (now - record.phaseAtSeconds) / 0.2));
}

/** The game seconds the page draws `ball` at: behind its own clock over a
 *  link where another player's car is the nearer. */
export function readDrawnBallSeconds(world: World, ball: Entity) {
    return readDrawnFlight(world, ball)?.atSeconds ?? readGameSeconds(world);
}

export function isPageBallHidden(world: World, ball: Entity): boolean {
    if (isEndBallHidden(readMatch(world))) return true;
    const hides = pageHides.get(world);
    if (!hides || hides.size === 0) return false;
    const flight = readTrait(ball, FlightTrait);
    return isBallHiddenByPoint(hides, {
        nowSeconds: readGameSeconds(world),
        record: readPointRecord(world),
        heldAtSeconds: flight?.held ? flight.atSeconds : null,
        launchedAtSeconds: flight?.atSeconds,
        isLaunchDrawn:
            !flight || flight.atSeconds <= readDrawnBallSeconds(world, ball),
    });
}

/** A part of a hit's contact: a light touch's puff and a set's column ride
 *  on the ball, and a burst stays where the blow was struck. */
export enum ContactPart {
    Puff = "puff",
    Burst = "burst",
    Column = "column",
}

const ridesOnBall: Record<ContactPart, boolean> = {
    [ContactPart.Puff]: true,
    [ContactPart.Burst]: false,
    [ContactPart.Column]: true,
};

/** Whether a contact's `part` shows: a hidden ball takes what rides on it
 *  with it. */
export function isContactPartShown(part: ContactPart, isBallHidden: boolean) {
    return !(isBallHidden && ridesOnBall[part]);
}
