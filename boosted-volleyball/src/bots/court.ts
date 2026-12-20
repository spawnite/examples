import {
    readControlled,
    readEach,
    readInput,
    FlightTrait,
    createQuery,
    findController,
    PlayerTrait,
    readTrait,
    Role,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { Vector3, type Vector3Like } from "three";
import { BallTrait, findBall, RallyPhase, RallyTrait } from "../ball/ball";
import { createCourtCache, isInActiveCourt } from "../arena/courts";
import { readTouchPlace } from "../ball/accepted";
import { readLiveHits } from "../ball/liveHits";
import { readPracticeActivity } from "../practice/activity";
import { measureCarGap, readCarBox } from "../ball/contact";
import { CarTrait, type CarState } from "../car/car";
import { driving } from "../car/inputs";
import { readSideSign, Side, SideTrait } from "../rules/sides";
import { readAppliedKey } from "../tuning/tuning";
import { meetReach } from "./meet";
import { BotTrait, readHalfSign, type BotRole } from "./roles";
import {
    readBallPath,
    readPathIndex,
    readPathPoint,
    type BallPath,
} from "./path";

//  What every bot reads of the court on one tick, read once and shared:
//  the ball's path and where it comes down within a car's reach, whose
//  touches the side that has it has used, and every car with its side.

/** Whether the driver of a car plays the ball in the air, as a bot
 *  teammate sees it. */
export enum Presence {
    /** A bot, or a person who has pressed something since the launch. */
    Here = "here",
    /** A person who has not yet, and may still go. */
    Waiting = "waiting",
    /** A person who let the ball go by. */
    LetGo = "let-go",
    /** A person who has pressed nothing for a while. */
    Away = "away",
}

/** A car on the court, as the bots see it. */
export interface CourtCar {
    car: Entity;
    /** The bot player driving it, or null for a person's car. */
    bot: Entity | null;
    role: BotRole | null;
    /** Its half: -1 for -x, 1 for +x. */
    sign: -1 | 1;
    x: number;
    z: number;
    presence: Presence;
    /** A person can be waiting for the return after playing this rally. */
    hasDrivenThisRally: boolean;
    /** Where the pass its bot has planned comes down, which the bots on its
     *  side go by as a call between teammates, or null for none. */
    pass: { x: number; z: number } | null;
}

/** The court on one tick. */
export interface CourtRead {
    nowSeconds: number;
    ball: Entity | null;
    path: BallPath | null;
    /** The path's sample for now. */
    nowIndex: number;
    phase: RallyPhase;
    server: Entity | null;
    /** Where the ball comes down within a car's reach: the last sample at
     *  least `dropRise` off the floor before it lands, or the held point. */
    drop: Vector3;
    dropIndex: number;
    /** The half `drop` lies over, 0 with no ball. */
    dropSign: -1 | 0 | 1;
    /** The touches the side that has the ball has used, the half that
     *  side plays on, 0 for none, and the car that touched last. */
    touches: number;
    touchSign: -1 | 0 | 1;
    lastToucher: Entity | null;
    /** Game seconds the ball has been held since, or null in flight. */
    heldSinceSeconds: number | null;
    /** Net crossings this rally, which the hit's rally heat multiplies
     *  by. */
    crossings: number;
    /** The car a scripted feed gives the ball to on its side, past the
     *  bots' own choice of taker, or null for none. */
    reserved: Entity | null;
    /** The serve's spawn spots as the arena stands, from the orange half
     *  and unsigned: the server's partner and the receivers. */
    serveSpots: ServeSpots;
    /** How long a half is as the arena stands, metres. */
    halfLength: number;
    cars: CourtCar[];
}

/** The serve's spots a car that does not serve waits at, metres from the
 *  net wall and from the court's long axis. */
export interface ServeSpots {
    partnerX: number;
    partnerZ: number;
    receiverX: number;
    receiverZ: number;
}

/** The touches the bots count themselves while no rules run: ponytail,
 *  the rules piece's `RallyTrait.touches` replaces it once a match runs,
 *  and a block's uncounted touch is counted here. */
interface Tally {
    touches: number;
    sign: -1 | 0 | 1;
    lastToucher: Entity | null;
    /** The ball's launch count the tally last read: two launches on one
     *  tick share their moment, never their count. */
    launch: number;
    /** The court's activity the tally counts for: one kept by court number
     *  outlives the activity, and the people, it counted. */
    activityId: number;
    ballSign: -1 | 0 | 1;
    heldSinceSeconds: number | null;
    /** The path version the tally last read, and game seconds it was first
     *  read at: the ball's last launch. */
    pathVersion: number;
    launchSeconds: number;
    /** What each person's car was last seen to press. */
    people: Map<Entity, PersonTally>;
    /** The car `reserveBall` last gave the ball to, and the game seconds
     *  that lapses at. */
    reserved: Entity | null;
    reservedUntilSeconds: number;
}

/** What tells whether a person plays. */
export interface PersonTally {
    /** Game seconds their car was first seen at. */
    seenAtSeconds: number;
    /** Game seconds they last pressed anything at, or null for never. */
    pressedAtSeconds: number | null;
    /** How they stood to the ball in the air as a bot on their side went
     *  for it in their place, or null where none did. */
    gaveUp: Presence.LetGo | Presence.Away | null;
}

/** The seconds a person has to start for a ball before it is the bot's: a
 *  serve stays up about 4 s, which leaves the bot time to cover it. */
const goSeconds = 1;
/** The seconds without a press after which a person is away. */
const awaySeconds = 6;
/** The seconds a reserved ball stays reserved past its last note: the feed
 *  notes it every tick it runs, so one that ends lets it lapse at once. */
const reserveSeconds = 0.25;

const tallies = createCourtCache<Tally>();
//  Scratch, written before every read.
const pointScratch = new Vector3();
const carsWithPose = createQuery(CarTrait, TransformTrait);
/** How far over a ball on the floor the last of it in reach is, metres. */
const dropRise = 0.6;

const reads = createCourtCache<CourtRead>();

/** Reads the court for this tick's bots, into one record a world keeps:
 *  a read lasts its tick. */
export function readCourt(
    step: AuthoritativeStep,
    nowSeconds: number,
): CourtRead {
    const world = step.world;
    const ball = findBall(world) ?? null;
    const rally = ball?.get(RallyTrait);
    const path =
        ball && ball.has(BallTrait)
            ? readBallPath(world, ball, nowSeconds, step.deltaSeconds)
            : null;
    const tally = readTally(step, ball, path, nowSeconds);
    let read = reads.get(world);
    if (!read) {
        read = createCourtRead();
        reads.set(world, read);
    }
    read.nowSeconds = nowSeconds;
    read.ball = ball;
    read.path = path;
    //  Ticks since the path's first sample, a held one's too: a serve's
    //  plan counts its moves in them.
    read.nowIndex = path
        ? Math.max(
              0,
              Math.round((nowSeconds - path.startSeconds) / path.tickSeconds),
          )
        : 0;
    read.phase = rally?.phase ?? RallyPhase.Free;
    read.server = rally?.server ?? null;
    read.drop.set(0, 0, 0);
    read.dropIndex = -1;
    read.dropSign = 0;
    read.touches = tally.touches;
    read.touchSign = tally.sign;
    read.lastToucher = tally.lastToucher;
    read.heldSinceSeconds = tally.heldSinceSeconds;
    read.crossings = rally?.crossings ?? 0;
    readServeSpots(world, read.serveSpots);
    read.halfLength = readAppliedKey(world, "arenaLength") / 2;
    //  A match's referee counts the touches once it runs.
    if (rally && read.phase !== RallyPhase.Free) {
        read.touches = rally.touches;
        read.lastToucher = rally.lastToucher;
        read.touchSign = rally.touchSide ? readSignOf(rally.touchSide) : 0;
    }
    if (path)
        findDrop(path, read, readAppliedKey(world, "ballRadius") + dropRise);
    readCars(world, read, tally, rally?.phaseAtSeconds ?? 0);
    const reserved = tally.reserved;
    read.reserved =
        reserved &&
        nowSeconds <= tally.reservedUntilSeconds &&
        read.cars.some(({ car }) => car === reserved)
            ? reserved
            : null;
    return read;
}

function createCourtRead(): CourtRead {
    return {
        nowSeconds: 0,
        ball: null,
        path: null,
        nowIndex: 0,
        phase: RallyPhase.Free,
        server: null,
        drop: new Vector3(),
        dropIndex: -1,
        dropSign: 0,
        touches: 0,
        touchSign: 0,
        lastToucher: null,
        heldSinceSeconds: null,
        crossings: 0,
        reserved: null,
        serveSpots: { partnerX: 0, partnerZ: 0, receiverX: 0, receiverZ: 0 },
        halfLength: 0,
        cars: [],
    };
}

/** The serve's spots from the arena's keys as applied, into `into`. */
function readServeSpots(world: World, into: ServeSpots) {
    into.partnerX = Math.abs(readAppliedKey(world, "partnerX"));
    into.partnerZ = Math.abs(readAppliedKey(world, "partnerZ"));
    into.receiverX = Math.abs(readAppliedKey(world, "receiverX"));
    into.receiverZ = Math.abs(readAppliedKey(world, "receiverZ"));
}

/** Where a car of `sign`'s side that does not serve waits for a held
 *  ball, at the serve's spawn spots: both deep when the other side serves,
 *  the server's partner behind the server when its own side does. `slot` picks
 *  the side of the court's long axis, -1 or 1. */
export function readServeSpot(read: CourtRead, sign: -1 | 1, slot: -1 | 1) {
    const spots = read.serveSpots;
    const isReceiving = read.drop.x * sign < 0;
    return isReceiving
        ? { x: sign * spots.receiverX, z: slot * spots.receiverZ }
        : { x: sign * spots.partnerX, z: slot * spots.partnerZ };
}

function readSignOf(side: Side): -1 | 1 {
    return side === Side.Orange ? -1 : 1;
}

/** Where the ball comes down within reach, into `read`. */
function findDrop(path: BallPath, read: CourtRead, dropHeight: number) {
    if (path.isHeld) {
        readPathPoint(path, 0, read.drop);
        read.dropIndex = 0;
    } else {
        const last = path.landIndex >= 0 ? path.landIndex : path.count - 1;
        let index = last;
        while (index > read.nowIndex) {
            readPathPoint(path, index, read.drop);
            if (read.drop.y >= dropHeight) break;
            index--;
        }
        if (index < read.nowIndex) index = read.nowIndex;
        readPathPoint(path, index, read.drop);
        read.dropIndex = index;
    }
    read.dropSign = read.drop.x < 0 ? -1 : 1;
}

/** Counts the touches since the ball last crossed the net: a hit on the
 *  side that has it adds one, a hit from the other side starts at one, a
 *  crossing or a launch nobody hit starts at none. */
function readTally(
    step: AuthoritativeStep,
    ball: Entity | null,
    path: BallPath | null,
    nowSeconds: number,
): Tally {
    const { activityId } = readPracticeActivity(step.world);
    let tally = tallies.get(step.world);
    if (!tally || tally.activityId !== activityId) {
        tally = {
            touches: 0,
            sign: 0,
            lastToucher: null,
            launch: -1,
            activityId,
            ballSign: 0,
            heldSinceSeconds: null,
            pathVersion: -1,
            launchSeconds: nowSeconds,
            people: new Map(),
            reserved: null,
            reservedUntilSeconds: -Infinity,
        };
        tallies.set(step.world, tally);
    }
    if (!ball || !path) return tally;
    const launch = readTrait(ball, FlightTrait)?.launches ?? 0;
    let isHit = false;
    //  The hits that made the flight in the air, each on the side the ball
    //  recorded at the touch: the car that made one may have moved court,
    //  or gone, by the time the bots read it on the same tick.
    for (const record of readLiveHits(step, ball)) {
        const car = record.car;
        const x = readTouchPlace(ball, record.launch);
        if (x === null) continue;
        const sign: -1 | 1 = x < 0 ? -1 : 1;
        if (sign === tally.sign && tally.touches > 0) tally.touches++;
        else {
            tally.sign = sign;
            tally.touches = 1;
        }
        tally.lastToucher = car;
        isHit = true;
    }
    if (!isHit && launch !== tally.launch && !path.isHeld) {
        //  A launch with no hit: a serve's lob, a drill, the machine.
        tally.touches = 0;
        tally.sign = 0;
        tally.lastToucher = null;
    }
    tally.launch = launch;
    const point = readPathPoint(
        path,
        readPathIndex(path, nowSeconds),
        pointScratch,
    );
    const ballSign: -1 | 1 = point.x < 0 ? -1 : 1;
    if (tally.ballSign !== 0 && ballSign !== tally.ballSign && !isHit) {
        tally.touches = 0;
        tally.sign = 0;
        tally.lastToucher = null;
    }
    tally.ballSign = ballSign;
    //  A ball held anew, placed elsewhere too, starts the serve's wait.
    const isNewPath = path.version !== tally.pathVersion;
    tally.pathVersion = path.version;
    if (isNewPath) {
        tally.launchSeconds = nowSeconds;
        for (const person of tally.people.values()) person.gaveUp = null;
    }
    if (path.isHeld) {
        if (isNewPath || tally.heldSinceSeconds === null)
            tally.heldSinceSeconds = nowSeconds;
        tally.touches = 0;
        tally.sign = 0;
        tally.lastToucher = null;
    } else tally.heldSinceSeconds = null;
    return tally;
}

/** Whether the ball comes down on a car that stays where it is: the end of
 *  `path`, from sample `nowIndex` on, against the box the room hits with. */
export function isUnderPath(
    path: BallPath,
    nowIndex: number,
    { position, car }: { position: Vector3Like; car: CarState },
    ballRadius: number,
) {
    const box = readCarBox(car);
    const top = position.y + ballRadius + meetReach;
    const last = path.landIndex >= 0 ? path.landIndex : path.count - 1;
    for (let index = last; index >= Math.min(nowIndex, last); index--) {
        readPathPoint(path, index, pointScratch);
        if (pointScratch.y > top) return false;
        if (
            measureCarGap(
                position,
                car.rotation,
                pointScratch,
                ballRadius,
                box,
            ) <= 0
        )
            return true;
    }
    return false;
}

/** How `person` stands to the ball launched at `launchSeconds`, which comes
 *  down on their car where it stands or does not, `isUnder`.
 *  A ball a bot went for in their place stays the bot's, whatever they press
 *  before the next launch, so the two never turn for it late. */
export function readPresence(
    person: PersonTally,
    {
        nowSeconds,
        launchSeconds,
        isUnder,
    }: { nowSeconds: number; launchSeconds: number; isUnder: boolean },
): Presence {
    const { pressedAtSeconds: pressedAt, gaveUp } = person;
    if (
        gaveUp === Presence.Away ||
        nowSeconds - (pressedAt ?? person.seenAtSeconds) >= awaySeconds
    )
        return Presence.Away;
    if (gaveUp) return gaveUp;
    if (pressedAt !== null && pressedAt >= launchSeconds) return Presence.Here;
    return !isUnder && nowSeconds - launchSeconds >= goSeconds
        ? Presence.LetGo
        : Presence.Waiting;
}

/** Notes that a bot went for the ball in the air on `sign`'s half, so each
 *  person there who had given it up leaves it to the bot. */
export function claimBall(world: World, read: CourtRead, sign: -1 | 1) {
    //  A bot plans on a path once it is whole.
    if (!read.path?.isWhole || read.path.isHeld) return;
    const people = tallies.get(world)?.people;
    for (const { car, sign: side, presence } of read.cars) {
        const person = side === sign ? people?.get(car) : undefined;
        if (
            person &&
            (presence === Presence.Away || presence === Presence.LetGo)
        )
            person.gaveUp = presence;
    }
}

/** Whether the person driving `car` presses anything that moves it: a stick
 *  at rest reads 0, its dead zone taken off. */
function isDriven(car: Entity) {
    const { inputs } = driving;
    return (
        [
            inputs.throttle,
            inputs.steer,
            inputs.stickSteer,
            inputs.stickPitch,
        ].some((axis) => readInput(car, axis) !== 0) ||
        [
            inputs.boost,
            inputs.jump,
            inputs.lift,
            inputs.slide,
            inputs.airRoll,
        ].some((button) => readInput(car, button))
    );
}

/** Every car on the court with its driver, its half and whether a person in
 *  it plays, into `read`, whose records are reused. Under a match the
 *  seated cars alone: the hit rule refuses a car with no seat, such as a
 *  late arrival's before the next countdown seats it. */
function readCars(
    world: World,
    read: CourtRead,
    tally: Tally,
    phaseAtSeconds: number,
) {
    const { cars: into, nowSeconds, path } = read;
    const ballRadius = readAppliedKey(world, "ballRadius");
    const isSeatedOnly = read.phase !== RallyPhase.Free;
    for (const car of tally.people.keys())
        if (!car.has(CarTrait)) tally.people.delete(car);
    let count = 0;
    readEach(world, carsWithPose, ([state, pose], car) => {
        if (!isInActiveCourt(world, car)) return;
        if (isSeatedOnly && !car.has(SideTrait)) return;
        const player = findController(world, car) ?? null;
        const isBot = player
            ? readTrait(player, PlayerTrait)?.role === Role.Bot
            : false;
        const bot = isBot ? player : null;
        const record = bot?.get(BotTrait);
        const x = pose.position.x;
        const each = (into[count] ??= {
            car,
            bot: null,
            role: null,
            sign: 1,
            x: 0,
            z: 0,
            presence: Presence.Here,
            hasDrivenThisRally: false,
            pass: null,
        });
        count++;
        each.car = car;
        each.bot = bot;
        each.role = record?.role ?? null;
        each.sign = readCarSign(car, record?.sign ?? x);
        each.x = x;
        each.z = pose.position.z;
        each.pass = null;
        each.presence = Presence.Here;
        each.hasDrivenThisRally = false;
        if (bot) return;
        let person = tally.people.get(car);
        if (!person) {
            person = {
                seenAtSeconds: nowSeconds,
                pressedAtSeconds: null,
                gaveUp: null,
            };
            tally.people.set(car, person);
        }
        if (isDriven(car)) person.pressedAtSeconds = nowSeconds;
        each.hasDrivenThisRally =
            person.pressedAtSeconds !== null &&
            person.pressedAtSeconds >= phaseAtSeconds;
        each.presence = readPresence(person, {
            nowSeconds,
            launchSeconds: tally.launchSeconds,
            isUnder:
                path !== null &&
                isUnderPath(
                    path,
                    read.nowIndex,
                    { position: pose.position, car: state as CarState },
                    ballRadius,
                ),
        });
    });
    into.length = count;
}

/** The half `car` plays on: its seat's side in a match, which the match
 *  picks whatever half its bot was added for, and otherwise `fallback`'s
 *  sign. */
export function readCarSign(car: Entity, fallback: number): -1 | 1 {
    const seat = car.get(SideTrait);
    return seat ? readSideSign(seat.side) : readHalfSign(fallback);
}

/** The car `bot` drives, as the court read has it, if any. */
export function findCourtCar(read: CourtRead, bot: Entity) {
    for (const car of read.cars) if (car.bot === bot) return car;
    return undefined;
}

/** Counts the person who drives `car` as pressing at `nowSeconds`, as a
 *  lesson does for the player it feeds, so a bot beside them plays to
 *  them however long they wait. */
export function notePersonHere(world: World, car: Entity, nowSeconds: number) {
    const person = tallies.get(world)?.people.get(car);
    if (person) person.pressedAtSeconds = nowSeconds;
}

/** Gives the ball to `car` on its side until the caller stops noting it,
 *  past the bots' own choice of taker: a scripted feed, such as a lesson's,
 *  that a bot must neither take from nor leave. The caller notes it every
 *  tick it holds. */
export function reserveBall(world: World, car: Entity, nowSeconds: number) {
    const tally = tallies.get(world);
    if (!tally) return;
    tally.reserved = car;
    tally.reservedUntilSeconds = nowSeconds + reserveSeconds;
}

/** The car that plays beside `me`, or undefined where it is alone on its
 *  half or the person there is away. */
export function findMate(read: CourtRead, me: CourtCar) {
    return read.cars.find(
        (car) =>
            car.sign === me.sign &&
            car.car !== me.car &&
            car.presence !== Presence.Away,
    );
}

/** The car `player` drives, if any. */
export function findBotCar(world: World, player: Entity): Entity | undefined {
    return readControlled(world, player, CarTrait)[0];
}
