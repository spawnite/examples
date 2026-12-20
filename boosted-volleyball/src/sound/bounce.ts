import { MathUtils, Vector3, type Vector3Like } from "three";

//  What the page hears of the ball's own bounces. The flight sends no bounce
//  event, so the page flies each launch again, tick by tick as the drawn ball
//  reaches it, and steps the same tick by the pull alone: what the flight's
//  velocity has beside that is a surface. Every launch keeps its own path to
//  the next one, since a page can be handed a hit and the hold that ends its
//  rally in one frame, with the landing between them still to draw. Pure, so
//  a test needs no page.
//  ponytail: the flight knows each contact, its surface and its speed as it
//  steps, and gives none of them. An engine read of a flight's contacts
//  would replace this and the landing code's search for a wall.

/** What the ball bounced on, by how it sounds. */
export enum BounceSurface {
    Sand = "sand",
    /** A wall, a curve or the roof: boards low down and glass above. */
    Board = "board",
    Net = "net",
}

/** One bounce the page hears. */
export interface Bounce {
    surface: BounceSurface;
    /** The ball's speed into the surface, metres a second. */
    speed: number;
    /** Out of the surface, a unit long: which of two walls it was. */
    normal: Vector3;
}

/** The ball in the air. */
export interface BallMotion {
    position: Vector3Like;
    velocity: Vector3Like;
}

/** What flies the ball between its contacts, and the net it meets. */
export interface BallFlight {
    tickSeconds: number;
    gravity: Vector3Like;
    /** The ball's quadratic drag, a metre. */
    drag: number;
    radius: number;
    /** The net's wall, its middle on the court's. */
    net: { thickness: number; height: number };
}

/** The least change of velocity that is a contact, metres a second, over
 *  what rounding gives. */
const leastTurn = 0.02;
/** How near the ball's surface is to the net it met, metres. */
const netSlack = 0.05;

//  Scratch, written in place.
const flown = new Vector3();
const push = new Vector3();
const travel = new Vector3();
const up = new Vector3(0, 1, 0);

/** What the ball met in the tick from `before` to `after`, or null. A tick
 *  has one bounce, the sand's where it landed: two within a tick are heard
 *  as one. */
export function findBounce(
    before: Readonly<BallMotion>,
    after: Readonly<BallMotion & { isLanded: boolean }>,
    { tickSeconds, gravity, drag, radius, net }: BallFlight,
): Bounce | null {
    //  As the flight steps a tick: the pull, then the drag.
    flown.copy(before.velocity).addScaledVector(gravity, tickSeconds);
    flown.multiplyScalar(1 / (1 + drag * flown.length() * tickSeconds));
    if (after.isLanded)
        return {
            surface: BounceSurface.Sand,
            speed: Math.abs(flown.y),
            normal: up,
        };
    push.copy(after.velocity).sub(flown);
    const turn = push.length();
    if (turn < leastTurn) return null;
    push.divideScalar(turn);
    const into = flown.dot(push);
    if (into >= 0) return null;
    //  The share of the tick it flew before the contact, from how far it
    //  came along the push, and so where its centre was at the contact.
    travel.copy(after.position).sub(before.position);
    const share = MathUtils.clamp(
        (into + turn - travel.dot(push) / tickSeconds) / turn,
        0,
        1,
    );
    const x = before.position.x + flown.x * tickSeconds * share;
    const y = before.position.y + flown.y * tickSeconds * share;
    //  Out of the net's box to the ball's centre, where the box ends.
    const outX = Math.sign(x) * Math.max(0, Math.abs(x) - net.thickness / 2);
    const outY = Math.max(0, y - net.height);
    const gap = Math.hypot(outX, outY);
    const isNet =
        gap <= radius + netSlack &&
        (outX * push.x + outY * push.y) / Math.max(gap, 1e-6) > 0.7;
    return {
        surface: isNet ? BounceSurface.Net : BounceSurface.Board,
        speed: -into,
        normal: push.clone(),
    };
}

/** One launch of the ball, as its record or its event carries it. */
export interface BallLaunch extends BallMotion {
    launches: number;
    atSeconds: number;
    held: boolean;
}

/** A launch's path as far as the page has flown it. */
interface FlownLaunch {
    launch: BallLaunch;
    /** Whether the room's event brought it, and not the page's record, which
     *  can be a guess. */
    isConfirmed: boolean;
    ticks: number;
    position: Vector3;
    velocity: Vector3;
    hasLanded: boolean;
}

/** A bounce as it was heard. */
interface HeardMoment extends Bounce {
    atSeconds: number;
    /** Its launch's count, or null once the room refused that launch. */
    launches: number | null;
}

/** One ball's bounces as the page follows them. */
export interface BounceWatch {
    /** The launches still drawn or to draw, in order. */
    launches: FlownLaunch[];
    /** The moment heard to: the latest the page has drawn and flown, but for
     *  what a correction took back. Null before its first. */
    drawnTo: number | null;
    /** The moment of its first draw: nothing before it is heard. */
    from: number;
    /** The moment of its last draw. */
    lastDrawn: number;
    /** The bounces heard last. */
    heard: HeardMoment[];
}

export function createBounceWatch(): BounceWatch {
    return { launches: [], drawnTo: null, from: 0, lastDrawn: 0, heard: [] };
}

function isSameVector(a: Vector3Like, b: Vector3Like) {
    return a.x === b.x && a.y === b.y && a.z === b.z;
}

function isSameLaunch(a: BallLaunch, b: BallLaunch) {
    return (
        a.atSeconds === b.atSeconds &&
        a.held === b.held &&
        isSameVector(a.position, b.position) &&
        isSameVector(a.velocity, b.velocity)
    );
}

/** Takes back what was drawn past `atSeconds`, as a corrected path starts
 *  there: a bounce on the path the ball flew after all is still to hear. */
function rewind(watch: BounceWatch, atSeconds: number) {
    if (watch.drawnTo !== null)
        watch.drawnTo = Math.min(watch.drawnTo, atSeconds);
}

/** Notes `launch` in its place by its count, over an earlier word of the
 *  same one, such as the page's own guess, but a guess never over the room's
 *  word. */
export function noteLaunch(
    watch: BounceWatch,
    launch: BallLaunch,
    { isConfirmed }: { isConfirmed: boolean },
) {
    const { launches } = watch;
    const found = launches.findIndex(
        (flown) => flown.launch.launches >= launch.launches,
    );
    const at = found < 0 ? launches.length : found;
    const held = launches[at];
    const isReplaced = held?.launch.launches === launch.launches;
    //  The room's word of a launch stands over the page's own guess of it,
    //  which its record can hold for some frames after.
    if (isReplaced && held.isConfirmed && !isConfirmed) return;
    if (isReplaced && isSameLaunch(held.launch, launch)) {
        held.isConfirmed ||= isConfirmed;
        return;
    }
    if (isReplaced)
        rewind(watch, Math.min(held.launch.atSeconds, launch.atSeconds));
    const position = new Vector3().copy(launch.position);
    const velocity = new Vector3().copy(launch.velocity);
    launches.splice(at, isReplaced ? 1 : 0, {
        launch: {
            launches: launch.launches,
            atSeconds: launch.atSeconds,
            held: launch.held,
            position: position.clone(),
            velocity: velocity.clone(),
        },
        isConfirmed,
        ticks: 0,
        position,
        velocity,
        hasLanded: false,
    });
}

/** Notes the ball's record as it stands, and drops a launch after it that no
 *  event brought: a guess the room refused. */
export function noteRecord(watch: BounceWatch, record: BallLaunch) {
    for (;;) {
        const last = watch.launches.at(-1);
        if (!last || last.isConfirmed) break;
        if (last.launch.launches <= record.launches) break;
        watch.launches.pop();
        for (const bounce of watch.heard)
            if (bounce.launches === last.launch.launches)
                bounce.launches = null;
        rewind(watch, last.launch.atSeconds);
    }
    noteLaunch(watch, record, { isConfirmed: false });
}

/** A bounce the drawn ball has reached. */
export interface HeardBounce extends Bounce {
    atSeconds: number;
    at: Vector3;
}

/** The longest after its moment a bounce is still played, seconds: past it
 *  the page stalled, and its sound would be late. */
const latestSeconds = 0.2;
/** A draw this far back is another moment shown, as a replay's seek, and not
 *  the drawn ball stepping back a little. */
const seekSeconds = 1;
/** Within this of a bounce off one surface, another off it no harder is a
 *  ball that rattles, which would sound as a buzz, seconds. */
const rattleSeconds = 0.06;
/** Within this, about two ticks, it is the same bounce on a corrected path,
 *  however hard, seconds. */
const correctionSeconds = 0.03;
/** The launches and the bounces kept, over any number in a correction. */
const kept = 8;
/** The ticks flown in a frame, a second's: a flight a page joins late, or a
 *  seek into one, is caught up with over a few frames and not in one. */
const mostTicks = 60;
/** Over a game clock's rounding, seconds. */
const slack = 1e-6;

const none: readonly HeardBounce[] = [];

/** The bounces the drawn ball reached since the last call, each once, however
 *  its draw steps back and forth. `fly` steps the ball one tick, as
 *  `simulateFlight` does. */
export function takeBounces(
    watch: BounceWatch,
    drawnSeconds: number,
    {
        flight,
        fly,
    }: {
        flight: BallFlight;
        fly: (motion: BallMotion) => BallMotion & { isLanded: boolean };
    },
): readonly HeardBounce[] {
    const { launches } = watch;
    const { tickSeconds } = flight;
    const isSeek = drawnSeconds < watch.lastDrawn - seekSeconds;
    watch.lastDrawn = drawnSeconds;
    if (isSeek) {
        watch.drawnTo = null;
        launches.splice(0);
        watch.heard = [];
        return none;
    }
    watch.drawnTo ??= watch.from = drawnSeconds;
    if (drawnSeconds <= watch.drawnTo) return none;
    const from = Math.max(
        watch.drawnTo,
        watch.from,
        drawnSeconds - latestSeconds,
    );
    watch.drawnTo = drawnSeconds;
    let due: HeardBounce[] | null = null;
    let ticksLeft = mostTicks;
    for (const [index, path] of launches.entries()) {
        if (path.launch.held) continue;
        //  A hit flies the rest of its own tick, so this path ends before it.
        //  A hold takes the ball as its tick ends, the landing that scored
        //  with it.
        const next = launches[index + 1]?.launch;
        const end = Math.min(
            next
                ? next.atSeconds - (next.held ? 0 : tickSeconds / 2)
                : Infinity,
            drawnSeconds,
        );
        while (!path.hasLanded) {
            const atSeconds =
                path.launch.atSeconds + (path.ticks + 1) * tickSeconds;
            if (atSeconds > end + slack) break;
            if (ticksLeft === 0) {
                watch.drawnTo = Math.min(
                    watch.drawnTo,
                    atSeconds - tickSeconds,
                );
                break;
            }
            const after = fly(path);
            const bounce = findBounce(path, after, flight);
            path.position.copy(after.position);
            path.velocity.copy(after.velocity);
            path.hasLanded = after.isLanded;
            path.ticks++;
            ticksLeft--;
            if (
                bounce &&
                atSeconds > from + slack &&
                hear(watch, {
                    ...bounce,
                    atSeconds,
                    launches: path.launch.launches,
                })
            )
                (due ??= []).push({
                    ...bounce,
                    atSeconds,
                    at: path.position.clone(),
                });
        }
    }
    //  A launch whose whole path has been drawn says nothing more, once the
    //  room has told of the next: until then a correction can give it back.
    while (
        launches.length > kept ||
        (launches[1]?.isConfirmed &&
            launches[1].launch.atSeconds <= watch.drawnTo)
    )
        launches.shift();
    return due ?? none;
}

/** Whether `bounce` is heard, noting it where it is. */
function hear(watch: BounceWatch, bounce: HeardMoment) {
    const isRepeat = watch.heard.some((last) => {
        const apart = Math.abs(bounce.atSeconds - last.atSeconds);
        const isCorrected =
            last.launches === null || last.launches === bounce.launches;
        return (
            last.surface === bounce.surface &&
            last.normal.dot(bounce.normal) > 0.9 &&
            ((isCorrected && apart < correctionSeconds) ||
                (apart < rattleSeconds && bounce.speed <= last.speed))
        );
    });
    if (isRepeat) return false;
    watch.heard.push(bounce);
    if (watch.heard.length > kept) watch.heard.shift();
    return true;
}
