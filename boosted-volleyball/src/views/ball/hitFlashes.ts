import type { Entity } from "@spawnite/engine/core";

//  Which hit flash plays, as a pure record the view keeps: the room's
//  confirmed hits and the page's own guesses, each named by its ball, its
//  car and the ball's launch count at the launch it met. A ball's launch
//  count starts again when the ball is replaced, so every name carries the
//  ball.

/** A hit as the flash reads it. */
export interface FlashHit {
    car: Entity | null;
    /** The ball's launch count at the launch the hit met. */
    fromLaunch: number;
    /** The ball's launch count at the launch the hit made. */
    launch: number;
}

/** What a guess plays. */
export enum FlashKind {
    None = "none",
    /** The small, dim cue of a guess the room may give to another car. */
    Cue = "cue",
    Full = "full",
}

/** What the flash remembers, the newest `keptHits` of each. */
export interface FlashHistory {
    /** The hits whose full flash played. */
    played: Set<string>;
    /** The source launches the room resolved, for any car. */
    resolved: Set<string>;
    /** The car of each launch the room confirmed. */
    launchers: Map<string, Entity | null>;
    /** The guess already taken: its record, its name and what it
     *  played. */
    guess: TakenGuess | null;
}

/** A guess the flash took. */
interface TakenGuess {
    /** The page's record of the guess: the page draws the same record
     *  again each frame until it predicts a hit again. */
    hit: FlashHit;
    key: string;
    ball: Entity;
    fromLaunch: number;
    kind: FlashKind;
    /** The page's ball fell back to the launch the guess met: the room
     *  refused it, and a hit on that launch again is a new one. */
    isRefused: boolean;
}

/** The guess `hit` on `ball`, taken, having played nothing yet. */
function readTaken(ball: Entity, hit: FlashHit): TakenGuess {
    return {
        hit,
        key: readHitKey(ball, hit),
        ball,
        fromLaunch: hit.fromLaunch,
        kind: FlashKind.None,
        isRefused: false,
    };
}

const keptHits = 64;

function readHitKey(ball: Entity, hit: FlashHit) {
    return `${String(ball)}:${String(hit.car)}:${hit.fromLaunch}`;
}

function readLaunchKey(ball: Entity, launch: number) {
    return `${String(ball)}:${launch}`;
}

/** Adds `value` to `set`, keeping its newest `keptHits`. */
function remember(set: Set<string>, value: string) {
    set.add(value);
    if (set.size <= keptHits) return;
    const [oldest] = set;
    if (oldest !== undefined) set.delete(oldest);
}

/** A history that takes `guess`, the page's guess at mount, as already
 *  shown. */
export function createFlashHistory(
    guess: { ball: Entity; hit: FlashHit } | null,
): FlashHistory {
    return {
        played: new Set(),
        resolved: new Set(),
        launchers: new Map(),
        guess: guess ? readTaken(guess.ball, guess.hit) : null,
    };
}

/** Notes the room's `hit` on `ball`, and answers whether it plays the full
 *  flash: once for each hit, and only on the court's ball now. */
export function takeRoomHit(
    history: FlashHistory,
    ball: Entity,
    courtBall: Entity | null | undefined,
    hit: FlashHit,
) {
    remember(history.resolved, readLaunchKey(ball, hit.fromLaunch));
    history.launchers.set(readLaunchKey(ball, hit.launch), hit.car);
    if (history.launchers.size > keptHits) {
        const [oldest] = history.launchers.keys();
        if (oldest !== undefined) history.launchers.delete(oldest);
    }
    if (ball !== courtBall) return false;
    const key = readHitKey(ball, hit);
    if (history.played.has(key)) return false;
    remember(history.played, key);
    return true;
}

/** The car that made `ball`'s launch of count `launch`, as the room
 *  confirmed it, or undefined for a launch no confirmed hit made. */
export function readLauncher(
    history: FlashHistory,
    ball: Entity,
    launch: number,
) {
    return history.launchers.get(readLaunchKey(ball, launch));
}

/** Whether `hit` on `ball` is the guess already taken: the same record,
 *  drawn again, or the same car on the same source launch, re-predicted
 *  as a correction re-runs it, until the page's ball falls back to that
 *  launch. A hit on it after that is a new one, as the page drew the ball
 *  unhit between the two. */
function isTakenGuess(history: FlashHistory, ball: Entity, hit: FlashHit) {
    const taken = history.guess;
    return (
        taken !== null &&
        (taken.hit === hit ||
            (!taken.isRefused && taken.key === readHitKey(ball, hit)))
    );
}

/** What the guess already taken played, where `hit` is that guess
 *  re-predicted and not refused, and `FlashKind.None` otherwise. */
export function readTakenGuess(
    history: FlashHistory,
    ball: Entity,
    hit: FlashHit,
): FlashKind {
    const taken = history.guess;
    return taken && !taken.isRefused && isTakenGuess(history, ball, hit)
        ? taken.kind
        : FlashKind.None;
}

/** Takes the page's guess `hit` on `ball` once, and answers what it plays:
 *  nothing for the guess already taken, re-predicted or not, for a guess
 *  whose launch the ball, at flight count `launches` now, does not fly, on
 *  a ball since replaced, or on a source launch the room already resolved;
 *  the cue where `isContested` says another car could take the ball; and
 *  the full flash otherwise, which the room's word then leaves alone. */
export function takeGuess(
    history: FlashHistory,
    ball: Entity,
    courtBall: Entity | null | undefined,
    hit: FlashHit,
    isContested: () => boolean,
    launches: number | undefined,
): FlashKind {
    if (isTakenGuess(history, ball, hit)) {
        //  The re-prediction is the record the page draws again from now.
        if (history.guess) history.guess.hit = hit;
        return FlashKind.None;
    }
    //  A guess a correction undid before the page drew it.
    if (launches !== undefined && launches <= hit.fromLaunch)
        return FlashKind.None;
    const taken = readTaken(ball, hit);
    history.guess = taken;
    if (ball !== courtBall) return FlashKind.None;
    if (history.resolved.has(readLaunchKey(ball, hit.fromLaunch)))
        return FlashKind.None;
    taken.kind = isContested() ? FlashKind.Cue : FlashKind.Full;
    if (taken.kind === FlashKind.Full) remember(history.played, taken.key);
    return taken.kind;
}

/** Notes `ball`'s flight count now, `launches`: where it fell back to the
 *  launch the guess taken met, the room refused that guess, so neither its
 *  flash nor its rumble stands for a later hit by the same car on that
 *  launch, from the page's next guess or from the room's word alone.
 *  Answers the guess it found refused now, or null. */
export function noteGuessFlight(
    history: FlashHistory,
    rumbled: RumbleLog,
    ball: Entity,
    launches: number | undefined,
) {
    const taken = history.guess;
    if (
        !taken ||
        taken.isRefused ||
        taken.ball !== ball ||
        launches === undefined ||
        launches > taken.fromLaunch
    )
        return null;
    taken.isRefused = true;
    history.played.delete(taken.key);
    rumbled.delete(taken.key);
    return taken.hit;
}

/** The player's own hits the pad has rumbled for, the newest `keptHits`. */
export type RumbleLog = Set<string>;

/** A log that takes `guess`, the page's guess at mount, as already felt. */
export function createRumbleLog(
    guess: { ball: Entity; hit: FlashHit } | null,
): RumbleLog {
    return new Set(guess ? [readHitKey(guess.ball, guess.hit)] : []);
}

/** Answers whether `hit` on `ball` rumbles the pad now, and notes it: the
 *  hit is `ownCar`'s, and neither the page's guess nor the room's word for
 *  it rumbled yet, whichever comes first. */
export function takeRumble(
    log: RumbleLog,
    ball: Entity,
    hit: FlashHit,
    ownCar: Entity | null | undefined,
) {
    if (!ownCar || hit.car !== ownCar) return false;
    const key = readHitKey(ball, hit);
    if (log.has(key)) return false;
    remember(log, key);
    return true;
}

/** The seconds a flash has shown. */
export interface FlashClock {
    age: number;
    /** Started since the last frame drew. */
    isNew: boolean;
}

/** A clock with no flash running. */
export function createFlashClock(): FlashClock {
    return { age: Infinity, isNew: false };
}

/** Starts the flash, whenever between two frames its hit arrives. */
export function startFlash(clock: FlashClock) {
    clock.isNew = true;
}

/** Moves the clock on by a frame and reads the flash's age, 0 on the first
 *  frame that draws it: the time before its hit arrived is no part of it. */
export function tickFlash(clock: FlashClock, deltaSeconds: number) {
    clock.age = clock.isNew ? 0 : clock.age + deltaSeconds;
    clock.isNew = false;
    return clock.age;
}

/** A contact drawing: the ball it struck and the launch it made. */
export interface PlayingContact {
    ball: Entity;
    launch: number;
}

/** Whether a hit on `ball` that made launch `launch` draws its contact
 *  over `playing`, the contact still drawing, or none: always, but where
 *  it is an older launch's late word on the same ball, which leaves the
 *  newer contact alone. Its sound and rumble are decided apart. */
export function isOverContact(
    playing: Readonly<PlayingContact> | null,
    ball: Entity,
    launch: number,
) {
    return !playing || playing.ball !== ball || launch >= playing.launch;
}

/** The contact that still plays, of `contact`, the last one started, with
 *  how long it draws: one started since the last draw, or still inside its
 *  seconds, that `isOwned` finds still belongs to the ball's flight, and
 *  null otherwise. A refused guess's contact the ball no longer flies plays
 *  no more, whatever its timer says. */
export function readPlayingContact<Contact extends PlayingContact>(
    clock: Readonly<FlashClock>,
    contact: (Contact & { seconds: number }) | null,
    isOwned: (contact: Contact) => boolean,
): Contact | null {
    if (!contact) return null;
    const isRunning = clock.isNew || clock.age < contact.seconds;
    return isRunning && isOwned(contact) ? contact : null;
}
