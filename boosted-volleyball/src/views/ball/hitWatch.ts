import { readTrait, TransformTrait, type Entity } from "@spawnite/engine/core";
import type { Vector3Like } from "three";
import { BallTrait } from "../../ball/ball";
import { measureCarGap } from "../../ball/contact";
import type { HitGrade } from "../../ball/hitRule";
import {
    HitTier,
    measureStrength,
    readHitHeat,
    readHitTier,
    type HitStrengthInput,
} from "../../ball/hitTier";
import { CarTrait } from "../../car/car";
import {
    findSideAt,
    readColorSide,
    SideTrait,
    TeamColorTrait,
    type Side,
} from "../../rules/sides";
import { tuningDefaults, type Tuning } from "../../tuning/defaults";
import {
    createLaunchLogs,
    noteLaunch,
    readLaunchLog,
    type LaunchLog,
} from "./hitAnchor";
import {
    createFlashHistory,
    createRumbleLog,
    FlashKind,
    noteGuessFlight,
    readTakenGuess,
    takeGuess,
    takeRoomHit,
    type FlashHistory,
    type RumbleLog,
} from "./hitFlashes";
import { readFlightGlow, readGlowShare } from "./hitLook";

//  What a page makes of the hits it hears, for the hit's flash and the
//  flight's flame: the page's own guess, the room's hit and the room's
//  launch each go through one call here, which answers what the flash plays
//  and notes the hit's look for the launch it made. Nothing here latches:
//  whether the flame burns is read afresh each frame from the ball's flight
//  record now, the look noted for its launch, and the drawn moment. The
//  record's simulated flight gives the window the flame burns in, from the
//  first tick at the trail's speed to its first tick under it or its
//  landing, so a correction is a new record with a window of its own, and a
//  guess the room refuses leaves the launch the ball flies again with its
//  own look.

/** A hit as the flash and the flame read it. */
export interface FlashedHit extends HitStrengthInput {
    car: Entity | null;
    grade: HitGrade;
    fromLaunch: number;
    launch: number;
    setTier: string;
}

/** The tuning a hit's look reads. */
export type HitLookTuning = Pick<
    Tuning,
    | "hitMediumStrength"
    | "hitHeavyStrength"
    | "hitFlameStrength"
    | "hitEffectLife"
>;

/** The tier and the flame's heat of `hit` under `tuning`: a set is a lift
 *  and not a blow, so it is light and burns no flame. */
export function readHitLook(
    hit: Pick<FlashedHit, "setTier"> & HitStrengthInput,
    tuning: Readonly<HitLookTuning>,
) {
    if (hit.setTier !== "") return { tier: HitTier.Light, heat: 0 };
    const strength = measureStrength(hit);
    return {
        tier: readHitTier(strength, tuning),
        heat: readHitHeat(strength, tuning),
    };
}

/** A hit's look, noted for the launch it made. */
export interface HitLook {
    car: Entity | null;
    /** From 0 at the medium cut to 1 where the flame is whole. */
    heat: number;
    /** The hit's tier, which sets the glow's strength beside its heat. */
    tier: HitTier;
    /** The glow's life as a share of its base, the tuning's
     *  `hitEffectLife` when the hit was noted. */
    life: number;
    /** The hitter's side, for the trial tint. */
    side: Side | null;
    /** Medium or harder, and not the dim cue of a contested guess. */
    isLit: boolean;
    /** The room's word wrote it, not the page's guess. */
    isRoom: boolean;
    /** The flight the page guessed the hit made, which the look lights
     *  before the room confirms a launch: none for a hit the page did not
     *  guess, or one the room gave to another car. */
    guessed: FlightIdentity | null;
    /** The ball's drawn second when this hit first burned, which the
     *  glow's life counts from: a hit the page hears of late, from the
     *  room, still glows for its whole life. Null until it burns. */
    sightedAtSeconds: number | null;
}

/** A flight record as the flame reads it. */
export type FlameRecord = Readonly<{
    atSeconds: number;
    position: Vector3Like;
    velocity: Vector3Like;
    gravity: Vector3Like;
    held: boolean;
    launches: number;
}>;

/** A flight record's values, copied: what makes one flight another. */
export interface FlightIdentity {
    launches: number;
    atSeconds: number;
    position: Vector3Like;
    velocity: Vector3Like;
    gravity: Vector3Like;
    held: boolean;
}

/** A copy of `record`'s values. */
export function copyFlight(record: FlameRecord): FlightIdentity {
    const copy = ({ x, y, z }: Vector3Like) => ({ x, y, z });
    return {
        launches: record.launches,
        atSeconds: record.atSeconds,
        position: copy(record.position),
        velocity: copy(record.velocity),
        gravity: copy(record.gravity),
        held: record.held,
    };
}

/** How far apart two records of one flight are the same flight: seconds,
 *  and metres or metres a second, over a record's rounding. */
const sameFlight = { seconds: 1e-3, vector: 0.01 };

/** Whether `a` and `b` are the same flight: its count, moment, launch,
 *  gravity and hold, within a record's rounding. */
export function isSameFlight(a: FlameRecord, b: FlameRecord) {
    const gap = (from: Vector3Like, to: Vector3Like) =>
        Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);
    return (
        a.launches === b.launches &&
        a.held === b.held &&
        Math.abs(a.atSeconds - b.atSeconds) <= sameFlight.seconds &&
        gap(a.position, b.position) <= sameFlight.vector &&
        gap(a.velocity, b.velocity) <= sameFlight.vector &&
        gap(a.gravity, b.gravity) <= sameFlight.vector
    );
}

/** Launches a ball's looks keep: a hit's word arrives within a few. */
const looksKept = 8;
/** Balls the looks keep: a court has one, and a reset may make another. */
const ballsKept = 4;

/** What a page keeps of the hits it heard. */
export interface HitWatch {
    history: FlashHistory;
    /** The player's own hits the pad has rumbled for. */
    rumbled: RumbleLog;
    /** The launches noted of each ball, so a hit's late word still finds
     *  the launch it made. */
    logs: Map<Entity, LaunchLog>;
    /** Each ball's hit looks, by the launch count each hit made. */
    looks: Map<Entity, Map<number, HitLook>>;
    /** Each ball's launches the room confirmed, by their count. */
    confirmed: Map<Entity, Map<number, FlightIdentity>>;
}

/** A watch that takes `guess`, the page's guess at mount, as already
 *  shown. */
export function createHitWatch(
    guess: { ball: Entity; hit: FlashedHit } | null,
): HitWatch {
    return {
        history: createFlashHistory(guess),
        rumbled: createRumbleLog(guess),
        logs: createLaunchLogs<Entity>(),
        looks: new Map(),
        confirmed: new Map(),
    };
}

/** `ball`'s map in `maps`, made on first use, keeping the newest balls. */
function readBallMap<Value>(
    maps: Map<Entity, Map<number, Value>>,
    ball: Entity,
) {
    let map = maps.get(ball);
    if (map) return map;
    maps.set(ball, (map = new Map()));
    for (const old of maps.keys()) {
        if (maps.size <= ballsKept) break;
        maps.delete(old);
    }
    return map;
}

/** Sets `value` for `launch` in `map` as its newest, keeping the newest
 *  launches. */
function setNewest<Value>(
    map: Map<number, Value>,
    launch: number,
    value: Value,
) {
    map.delete(launch);
    map.set(launch, value);
    for (const old of map.keys()) {
        if (map.size <= looksKept) break;
        map.delete(old);
    }
}

/** Notes `look` for `ball`'s launch of count `launch`: the room's word
 *  over a guess, keeping the guessed flight where the room gave the hit to
 *  the car the page guessed, and never a guess over the room's word. */
function noteLook(
    watch: HitWatch,
    ball: Entity,
    launch: number,
    look: HitLook,
) {
    const looks = readBallMap(watch.looks, ball);
    const held = looks.get(launch);
    if (!look.isRoom && held?.isRoom) return;
    if (look.isRoom && held && !held.isRoom && held.car === look.car)
        look.guessed = held.guessed;
    //  The same car's hit again, as the room's word on a guess or its
    //  correction, is the same hit, and keeps the moment it first burned.
    if (held && held.car === look.car)
        look.sightedAtSeconds = held.sightedAtSeconds;
    setNewest(looks, launch, look);
}

/** The look of `hit` as noted. */
function readNotedLook(
    hit: FlashedHit,
    {
        tuning,
        side,
        isDim,
        guessed,
    }: {
        tuning: Readonly<HitLookTuning>;
        side: Side | null;
        isDim: boolean;
        /** The page's guessed flight, for a guess; null for the room's. */
        guessed: FlameRecord | undefined | null;
    },
): HitLook {
    const { tier, heat } = readHitLook(hit, tuning);
    return {
        car: hit.car,
        heat,
        tier,
        life: tuning.hitEffectLife,
        side,
        isLit: !isDim && tier !== HitTier.Light,
        isRoom: guessed === null,
        guessed: guessed ? copyFlight(guessed) : null,
        sightedAtSeconds: null,
    };
}

/** What each of the watch's calls reads beside the hit. */
interface HitContext {
    /** The court's ball now. */
    courtBall: Entity | null | undefined;
    /** The ball's flight record now, noted as the page's guess of the
     *  launch the hit made: never over the room's record of it. */
    flight: FlameRecord | undefined;
    tuning: Readonly<HitLookTuning>;
    /** The hitter's side. */
    side: Side | null;
}

/** Takes the page's guess `hit` on `ball` once, and answers what its flash
 *  plays, as `takeGuess` decides. A guess that plays notes its look. */
export function watchGuess(
    watch: HitWatch,
    ball: Entity,
    hit: FlashedHit,
    context: HitContext & { isContested: () => boolean },
) {
    const refused = noteGuessFlight(
        watch.history,
        watch.rumbled,
        ball,
        context.flight?.launches,
    );
    //  A refused guess's hit is over: the same car's next hit on that
    //  launch is a new one, and burns its own glow.
    const refusedLook = refused && watch.looks.get(ball)?.get(refused.launch);
    if (refusedLook && refusedLook.car === refused.car)
        refusedLook.sightedAtSeconds = null;
    const kind = takeGuess(
        watch.history,
        ball,
        context.courtBall,
        hit,
        context.isContested,
        context.flight?.launches,
    );
    //  The flight the guess wrote, while the room has confirmed no record
    //  of its count: the guess is taken at the next draw, when the record
    //  may already be the room's.
    const guessed =
        context.flight?.launches === hit.launch &&
        !watch.confirmed.get(ball)?.has(hit.launch)
            ? context.flight
            : undefined;
    let noted = kind;
    if (kind === FlashKind.None) {
        //  The guess already taken, re-predicted onto a moved flight, notes
        //  its look on that flight, and plays nothing.
        const held = watch.looks.get(ball)?.get(hit.launch);
        const isMoved =
            !!guessed &&
            !!held &&
            !held.isRoom &&
            !(held.guessed && isSameFlight(held.guessed, guessed));
        if (!isMoved) return kind;
        noted = readTakenGuess(watch.history, ball, hit);
        if (noted === FlashKind.None) return kind;
    } else
        noteLaunch(readLaunchLog(watch.logs, ball), context.flight, {
            isConfirmed: false,
        });
    noteLook(
        watch,
        ball,
        hit.launch,
        readNotedLook(hit, {
            ...context,
            isDim: noted === FlashKind.Cue,
            guessed,
        }),
    );
    return kind;
}

/** Takes the room's `hit` on `ball`, notes its look over the page's guess
 *  of it, and answers whether its full flash plays, as `takeRoomHit`
 *  decides. */
export function watchRoomHit(
    watch: HitWatch,
    ball: Entity,
    hit: FlashedHit,
    context: HitContext,
) {
    const isNew = takeRoomHit(watch.history, ball, context.courtBall, hit);
    if (isNew)
        noteLaunch(readLaunchLog(watch.logs, ball), context.flight, {
            isConfirmed: false,
        });
    noteLook(
        watch,
        ball,
        hit.launch,
        readNotedLook(hit, { ...context, isDim: false, guessed: null }),
    );
    return isNew;
}

/** Notes the room's launch `record` of `ball`, so a hit's flash finds the
 *  launch it made, and answers whether it corrected the page's guess. */
export function watchRoomLaunch(
    watch: HitWatch,
    ball: Entity,
    record: FlameRecord,
) {
    setNewest(
        readBallMap(watch.confirmed, ball),
        record.launches,
        copyFlight(record),
    );
    return noteLaunch(readLaunchLog(watch.logs, ball), record, {
        isConfirmed: true,
    });
}

/** A flight's state at a moment, as the flame's window reads it. */
export type FlameState = Readonly<{
    velocity: Vector3Like;
    landedAtSeconds: number | null;
    isHeld: boolean;
}>;

/** The game seconds a flight's flame burns from and until: an empty
 *  window where `from` is not under `until`, and an open one while
 *  `until` is not found yet. */
export interface FlameWindow {
    from: number;
    until: number;
}

/** A flight's flame window as far as it was read, tick by tick: the
 *  record it reads, the next tick to read, and what it found. */
export interface FlameScan {
    key: string;
    nextTick: number;
    from: number;
    until: number;
    isDone: boolean;
}

/** A scan of no flight. */
export function createFlameScan(): FlameScan {
    return {
        key: "",
        nextTick: 0,
        from: Infinity,
        until: Infinity,
        isDone: true,
    };
}

/** Every tick falls on a sixtieth of a second, at any tick rate. */
const ticksFallOn = 60;

/** Reads the window a flame burns in on `record`'s flight through the
 *  moment `throughSeconds`, as `flyAt` gives the flight's state, and
 *  answers it: from its first tick at `trailSpeed` or faster to its first
 *  tick after under it, its landing on the sand, or its hold. It reads the
 *  engine's whole ticks, from the one the launch falls on, since a moment
 *  between two straddles a bounce, and goes on from where it stopped on
 *  the same record. */
export function scanFlameWindow(
    scan: FlameScan,
    record: FlameRecord,
    flyAt: (seconds: number) => FlameState | null,
    { trailSpeed, tickSeconds }: { trailSpeed: number; tickSeconds: number },
    throughSeconds: number,
): FlameWindow {
    const key = `${readFlameRecordKey(record)} ${trailSpeed} ${tickSeconds}`;
    if (scan.key !== key)
        Object.assign(scan, {
            key,
            nextTick: 0,
            from: Infinity,
            until: Infinity,
            isDone: false,
        });
    const first = Math.round(record.atSeconds * ticksFallOn);
    const step = tickSeconds * ticksFallOn;
    while (!scan.isDone) {
        const seconds = (first + scan.nextTick * step) / ticksFallOn;
        if (seconds > throughSeconds) break;
        scan.nextTick += 1;
        const state = flyAt(seconds);
        const isOver =
            !state ||
            state.isHeld ||
            (state.landedAtSeconds !== null &&
                state.landedAtSeconds <= seconds);
        const { x, y, z } = state?.velocity ?? { x: 0, y: 0, z: 0 };
        const isFast = Math.hypot(x, y, z) >= trailSpeed;
        if (scan.from === Infinity) {
            if (isOver) scan.isDone = true;
            else if (isFast) scan.from = seconds;
        } else if (isOver || !isFast) {
            scan.until = seconds;
            scan.isDone = true;
        }
    }
    return { from: scan.from, until: scan.until };
}

/** A record's values as one key: a record written again with the same
 *  values keeps its key, and a correction changes it. */
function readFlameRecordKey(record: FlameRecord) {
    const { atSeconds, position: p, velocity: v, gravity: g } = record;
    return [
        record.launches,
        record.held ? 1 : 0,
        atSeconds,
        p.x,
        p.y,
        p.z,
        v.x,
        v.y,
        v.z,
        g.x,
        g.y,
        g.z,
    ].join(" ");
}

/** The look of the hit that made `ball`'s flight `record`, or null: the
 *  look noted for its launch, where it applies to this record. The room's
 *  look applies to the launch the room confirmed, and to the page's own
 *  guessed flight of a hit the room gave the car the page guessed. A
 *  guessed look applies to its guessed flight alone, the room's same
 *  launch included, so a launch the room made otherwise waits for the
 *  room's word on its hit. */
function findLaunchLook(
    watch: HitWatch,
    ball: Entity,
    record: FlameRecord | undefined,
) {
    if (!record) return null;
    const look = watch.looks.get(ball)?.get(record.launches);
    if (!look) return null;
    const confirmed = watch.confirmed.get(ball)?.get(record.launches);
    const isConfirmed = !!confirmed && isSameFlight(confirmed, record);
    const isGuessed = !!look.guessed && isSameFlight(look.guessed, record);
    return (isConfirmed && look.isRoom) || isGuessed ? look : null;
}

/** The lit look that burns on `ball`'s flight `record`, or null: the
 *  launch's look, as `findLaunchLook` reads it, where it is lit and the
 *  ball is not held. */
function findBurningLook(
    watch: HitWatch,
    ball: Entity,
    record: FlameRecord | undefined,
) {
    if (!record || record.held) return null;
    const look = findLaunchLook(watch, ball, record);
    return look?.isLit ? look : null;
}

/** The side of the car whose touch made `ball`'s flight `record`, as the
 *  watch noted it, null for a launch with no car, or undefined where it
 *  noted none that applies. */
export function readLaunchSide(
    watch: HitWatch,
    ball: Entity,
    record: FlameRecord | undefined,
) {
    return findLaunchLook(watch, ball, record)?.side;
}

/** Whether the contact `car` struck on `ball`'s launch of count `launch`
 *  belongs to the flight the ball flies now, `record`, so its burst, core,
 *  ring and light play on: the launch's look, as `findLaunchLook` reads
 *  it, is that car's. A launch of another count, or one of the same count
 *  that replaced a refused guess, ends it, and the room's correction of
 *  the same car's hit keeps it once the room's word lands. */
export function isContactOwned(
    watch: HitWatch,
    ball: Entity,
    record: FlameRecord | undefined,
    { car, launch }: { car: Entity | null; launch: number },
) {
    if (!record || record.launches !== launch) return false;
    return findLaunchLook(watch, ball, record)?.car === car;
}

/** The flame of `look` on `record` at `drawnSeconds`, or null outside
 *  `window` or past its glow's life from the moment the hit first burned,
 *  on the ball's drawn clock, which runs behind the page's own. */
function burn(
    look: HitLook,
    record: FlameRecord,
    window: FlameWindow,
    drawnSeconds: number,
) {
    if (drawnSeconds < window.from || drawnSeconds >= window.until) return null;
    look.sightedAtSeconds ??= drawnSeconds;
    const glow = readGlowShare(
        drawnSeconds - look.sightedAtSeconds,
        readFlightGlow(look.heat, look.tier, look.life).lifeSeconds,
    );
    if (glow <= 0) return null;
    return {
        launch: record.launches,
        heat: look.heat,
        tier: look.tier,
        side: look.side,
        from: window.from,
        /** How whole the glow is now, 1 until it eases out. */
        glow,
        /** The flight it burns on: a changed one starts the ribbon
         *  again. */
        record,
    };
}

/** The flame burning on `ball` at the drawn moment `drawnSeconds`, or
 *  null: its record has a burning look, as `findBurningLook` reads it, and
 *  the moment falls in `window`. */
export function readFlame(
    watch: HitWatch,
    ball: Entity,
    record: FlameRecord | undefined,
    window: FlameWindow,
    drawnSeconds: number,
) {
    const look = findBurningLook(watch, ball, record);
    return look && record ? burn(look, record, window, drawnSeconds) : null;
}

/** What `readFlame` answers for a burning flame. */
export type BurningFlame = NonNullable<ReturnType<typeof readFlame>>;

/** The flame on `ball`'s flight `record` at `drawnSeconds`, as `readFlame`
 *  reads it, with its window scanned only for a flight with a burning
 *  look: a serve, a set, a light touch, a rolling ball or a refused
 *  guess's launch reads no state at all. */
export function readBallFlame(
    watch: HitWatch,
    ball: Entity,
    record: FlameRecord | undefined,
    scan: FlameScan,
    flyAt: (seconds: number) => FlameState | null,
    options: { trailSpeed: number; tickSeconds: number },
    drawnSeconds: number,
) {
    const look = findBurningLook(watch, ball, record);
    if (!look || !record) return null;
    return burn(
        look,
        record,
        scanFlameWindow(scan, record, flyAt, options, drawnSeconds),
        drawnSeconds,
    );
}

/** The side whose colour `car` takes, or null for a launch with no car. */
export function readHitterSide(car: Entity | null) {
    return car
        ? readColorSide(
              readTrait(car, SideTrait),
              readTrait(car, TeamColorTrait),
          )
        : null;
}

/** A guess is contested with another car's box this many metres from the
 *  ball, or the other side's launch of it this many seconds ago. */
const contestReach = 2;
const contestSeconds = 0.3;

/** Whether another car could take the ball the local guess hit: another
 *  car's box within the contest reach of it, or the source launch the
 *  guess met made by a car on the other side within the contest seconds
 *  before it, `source`, as the room confirmed it. The room may then give
 *  the ball to the other car, so the guess plays only the small cue. A
 *  creator's or a reset's launch has no car. */
export function isContested(
    ball: Entity,
    guess: Readonly<{
        car: Entity | null;
        launchSeconds: number;
        fromLaunchSeconds: number;
    }>,
    cars: Iterable<Entity>,
    source: Entity | null | undefined,
) {
    const ballAt = readTrait(ball, TransformTrait)?.position;
    const radius =
        readTrait(ball, BallTrait)?.radius || tuningDefaults.ballRadius;
    if (!ballAt) return false;
    for (const car of cars) {
        if (car === guess.car) continue;
        const pose = readTrait(car, TransformTrait);
        const state = readTrait(car, CarTrait);
        if (
            pose &&
            state &&
            measureCarGap(pose.position, state.rotation, ballAt, radius) <=
                contestReach
        )
            return true;
    }
    const sourceAt = source
        ? readTrait(source, TransformTrait)?.position
        : null;
    const home = guess.car
        ? readTrait(guess.car, TransformTrait)?.position
        : null;
    return (
        !!sourceAt &&
        !!home &&
        source !== guess.car &&
        findSideAt(sourceAt.x) !== findSideAt(home.x) &&
        guess.launchSeconds - guess.fromLaunchSeconds <= contestSeconds
    );
}
