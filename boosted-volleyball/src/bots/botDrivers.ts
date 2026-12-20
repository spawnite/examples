import { isOutOfPrivateContest } from "../lobby/matchRoomRecord";
import {
    addBotPlayer,
    addOrSetTrait,
    addTrait,
    createQuery,
    defineCommand,
    definePlugin,
    findController,
    findEntity,
    defineSystem,
    kick,
    Phase,
    PlayerTrait,
    random,
    readCommands,
    readControlled,
    readPendingControlled,
    readTrait,
    readEach,
    readGameSeconds,
    Role,
    setTrait,
    TransformTrait,
    writeInput,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { readArena, type AppliedArena } from "../arena/arena";
import {
    moveBotToActiveCourt,
    readPlayerCourt,
    type CourtKind,
    readActiveCourt,
    isInActiveCourt,
    readCourtCommands,
    readEntityCourt,
    runCourtSystem,
    sharedCourt,
} from "../arena/courts";
import { CarTrait, facingBlueYaw, resetCar, type CarState } from "../car/car";
import { readCourtSurface } from "../car/court";
import { readCourseGround } from "../practice/courses";
import { readFlatFrame } from "../car/drive";
import { FlipMode } from "../car/flipAssist";
import { driving, restingControls, type CarControls } from "../car/inputs";
import type { CarCourt } from "../car/sprung";
import { room } from "../room";
import { readPracticeGate } from "../lobby/lobbyRecord";
import { PracticeActivity, readPracticeActivity } from "../practice/activity";
import { MatchPhase, readMatch } from "../rules/match";
import {
    findSideAt,
    practiceSide,
    readOtherSide,
    TeamColorTrait,
} from "../rules/sides";
import {
    tuningEntries,
    tuningKeys,
    type Tuning,
    type TuningEntry,
} from "../tuning/defaults";
import { isProductionMatch, readAppliedTuning } from "../tuning/tuning";
import {
    claimBall,
    findBotCar,
    findCourtCar,
    readCarSign,
    readCourt,
    type CourtCar,
    type CourtRead,
} from "./court";
import { decideBot } from "./decide";
import {
    createMind,
    dropStale,
    pilotBot,
    startLaunch,
    type BotMind,
} from "./pilot";
import { readWinnerControls } from "./celebrate";
import { keepMoves } from "./moves";
import { hasRoom } from "./plan";
import { spendSteps, startPlanTick } from "./share";
import { BotRole, BotTrait, readHalfSign } from "./roles";
import { isSideSetSpent, readSetterSide } from "../ball/set";
import { readBotSkill } from "./skill";
import {
    keepSetStand,
    pressBotSet,
    readSetStand,
    standSearchSteps,
    type SetAim,
    type SetStand,
} from "./setter";

//  The bots: bot players that drive their own cars through `writeInput`,
//  with the same inputs a page sends, on the room alone. The setting
//  partner plays beside a person, and the returning pair across the net.
//  Their hits come from the room's own contact test.

export { BotRole, BotTrait };

const bots = createQuery(BotTrait, PlayerTrait);
const everyPlayer = createQuery(PlayerTrait);
const carsOnCourt = createQuery(CarTrait);
/** The court's seats, people and bots together. */
const seats = room.maxPlayers ?? 4;
/** Each world's tuning as a plain copy, with the record it was read
 *  from. */
const tunings = new WeakMap<
    World,
    { from: Readonly<Tuning>; tuning: Readonly<Tuning> }
>();
/** The numbers a bot plays by, all but those a page alone draws with. */
const playKeys = tuningKeys.filter(
    (key) => !(tuningEntries[key] as TuningEntry).isView,
);

/** The tuning as the court and the cars stand, a plain record that stays the
 *  same one until a number a bot plays by changes: a bot drops what it
 *  planned on another. A development world hands each read of a trait's
 *  record through a checking wrapper, which the planner's thousand car steps
 *  a tick would read hundreds of thousands of times. */
function readBotTuning(world: World): Readonly<Tuning> {
    const from = readAppliedTuning(world);
    const kept = tunings.get(world);
    if (kept?.from === from) return kept.tuning;
    const isSame =
        kept && playKeys.every((key) => kept.tuning[key] === from[key]);
    const tuning = isSame ? kept.tuning : { ...from };
    // oxlint-disable-next-line replay/module-state -- a copy of the world's own record, read again whenever it is written
    tunings.set(world, { from, tuning });
    return tuning;
}

/** Each world's bots' minds, by bot player. */
const worldMinds = new WeakMap<World, Map<Entity, BotMind>>();

/** Bots' names, bare: each place that shows a name marks a bot itself. */
const botNames = ["Kai", "Ari", "Noa", "Juno"] as const;

/** The name a new bot takes: the first of `botNames` no player on its
 *  court holds, so no two bots in one match share one whatever the fill,
 *  then the first name with the lowest free number after it. */
export function readBotName(taken: ReadonlySet<string>): string {
    const free = botNames.find((name) => !taken.has(name));
    if (free) return free;
    let count = 2;
    while (taken.has(`${botNames[0]} ${count}`)) count++;
    return `${botNames[0]} ${count}`;
}

/** The names of the players on the court being stepped. */
function readCourtNames(world: World): Set<string> {
    const taken = new Set<string>();
    readEach(world, everyPlayer, ([record], player) => {
        if (isInActiveCourt(world, player)) taken.add(record.name);
    });
    return taken;
}

/** Where a role starts, on its half: the partner 4 m behind the net
 *  wall, the pair front and back. */
export function readBotHome(role: BotRole, sign: -1 | 1) {
    if (role === BotRole.Partner) return { x: sign * 4, z: 6 };
    if (role === BotRole.Front) return { x: sign * 7, z: 3 };
    return { x: sign * 20, z: -3 };
}

/** What a bot holds on a script of its caller's, and until when. */
interface BotScript {
    controls: CarControls;
    untilSeconds: number;
}

/** Each world's bots on a script, by bot player. */
const worldScripts = new WeakMap<World, Map<Entity, BotScript>>();
/** Seconds a script holds past the tick it was written on: a few ticks, so
 *  a caller that stops hands the bot back to its own play. */
const scriptSeconds = 0.1;

/** Drives `bot` with `held`, every other verb at rest, in place of its own
 *  play: a lesson's demonstration, on the inputs a page sends. The caller
 *  writes it every tick it holds. */
export function scriptBot(
    world: World,
    bot: Entity,
    held: Partial<CarControls>,
    nowSeconds: number,
) {
    let scripts = worldScripts.get(world);
    if (!scripts) worldScripts.set(world, (scripts = new Map()));
    const script = scripts.get(bot) ?? {
        controls: { ...restingControls },
        untilSeconds: 0,
    };
    Object.assign(script.controls, restingControls, held);
    script.untilSeconds = nowSeconds + scriptSeconds;
    scripts.set(bot, script);
}

/** What `bot` has in mind: its plan for the ball, for a test or a panel
 *  to read. Undefined before its first tick. */
export function readBotMind(
    world: World,
    bot: Entity,
): Readonly<BotMind> | undefined {
    return worldMinds.get(world)?.get(bot);
}

/** Seats a bot of `role` on `sign`'s half, at `skill` from 0 to 1, or
 *  at its role's tuning slider where left out: a bot player in the next
 *  free seat. In free practice the bots' system sets its car down at its
 *  home on its first tick; a match keeps the place the match gave it.
 *  Answers the bot player, or null where the court's seats are full, a
 *  seat whose player leaves as this step ends included, or its join was
 *  refused. */
export function addBot(
    step: AuthoritativeStep,
    { role, sign, skill = -1 }: { role: BotRole; sign: -1 | 1; skill?: number },
): Entity | null {
    let players = 0;
    let kind: CourtKind | undefined;
    readEach(step.world, everyPlayer, ([record], player) => {
        if (
            isInActiveCourt(step.world, player) &&
            !isOutOfPrivateContest(step.world, player)
        ) {
            players++;
            if (record.role !== Role.Bot) kind = readPlayerCourt(player).kind;
        }
    });
    if (players >= seats) return null;
    const isPersonal = readActiveCourt(step.world) !== sharedCourt;
    if (isPersonal && !kind) return null;
    const bot = addBotPlayer(step, {
        name: readBotName(readCourtNames(step.world)),
    });
    if (!bot) return null;
    addTrait(step, bot, BotTrait, { role, sign, skill });
    if (isPersonal && kind) {
        // The join staged control of the car for the end of this tick.
        const car = readPendingControlled(step, bot).find((each) =>
            each.has(CarTrait),
        );
        moveBotToActiveCourt(step, { player: bot, car, kind });
    }
    return bot;
}

/** Takes `bot` off its seat: it leaves as the step ends, and its seat is
 *  free from the next step, for a person who arrives. */
export function removeBot(step: AuthoritativeStep, bot: Entity) {
    if (bot.has(BotTrait)) sendHome(step, bot);
}

/** Every bot on the court with its role and its half, its seat's side in
 *  a match, for a match that picks which bot gives its seat to a person.
 *  A bot sent home this step is left out, so a second arrival in the same
 *  step picks another. */
export function readBots(
    world: World,
): { bot: Entity; role: BotRole; sign: -1 | 1 }[] {
    const found: { bot: Entity; role: BotRole; sign: -1 | 1 }[] = [];
    readEach(world, bots, ([record], bot) => {
        if (isLeaving(world, bot) || !isInActiveCourt(world, bot)) return;
        const car = findBotCar(world, bot);
        const sign = car
            ? readCarSign(car, record.sign)
            : readHalfSign(record.sign);
        found.push({ bot, role: record.role, sign });
    });
    return found;
}

/** The bots sent home in a world's step, which leave as it ends, keyed
 *  by the step's game seconds. */
const leaving = new WeakMap<World, { seconds: number; bots: Set<Entity> }>();

/** Sends `bot` home as the step ends, noting it as leaving. */
function sendHome(step: AuthoritativeStep, bot: Entity) {
    const seconds = readGameSeconds(step.world);
    let record = leaving.get(step.world);
    if (!record || record.seconds !== seconds) {
        record = { seconds, bots: new Set() };
        leaving.set(step.world, record);
    }
    record.bots.add(bot);
    kick(step, bot, { message: "The bots left." });
}

/** Whether `bot` was sent home in the step `world` runs. */
function isLeaving(world: World, bot: Entity) {
    const record = leaving.get(world);
    return record?.seconds === readGameSeconds(world) && record.bots.has(bot);
}

/** Sends every bot home. */
export function clearBots(step: AuthoritativeStep) {
    const found: Entity[] = [];
    readEach(step.world, bots, (_traits, bot) => {
        if (isInActiveCourt(step.world, bot)) found.push(bot);
    });
    for (const bot of found) sendHome(step, bot);
}

/** Sends bots on the active court home while it holds more cars than
 *  seats, as a person's return to the shared court needs: a bot gives its
 *  seat to a person. The bot on the highest seat goes first, the newest
 *  but where an earlier seat freed since it joined, since a bot joins on
 *  the lowest free seat. Answers the cars of every bot leaving this step,
 *  which a placement leaves out, since they go as it ends. */
export function releaseBotsOverSeats(step: AuthoritativeStep): Entity[] {
    let carCount = 0;
    readEach(step.world, carsOnCourt, (_traits, car) => {
        if (!isInActiveCourt(step.world, car)) return;
        const driver = findController(step.world, car);
        if (driver && driver.has(BotTrait) && isLeaving(step.world, driver))
            return;
        carCount++;
    });
    const staying: Entity[] = [];
    readEach(step.world, bots, (_traits, bot) => {
        if (isInActiveCourt(step.world, bot) && !isLeaving(step.world, bot))
            staying.push(bot);
    });
    staying.sort(
        (left, right) =>
            (readTrait(left, PlayerTrait)?.seat ?? 0) -
            (readTrait(right, PlayerTrait)?.seat ?? 0),
    );
    while (carCount > seats) {
        const bot = staying.pop();
        if (!bot) break;
        carCount -= readControlled(step.world, bot, CarTrait).length;
        sendHome(step, bot);
    }
    const away: Entity[] = [];
    readEach(step.world, bots, (_traits, bot) => {
        if (isInActiveCourt(step.world, bot) && isLeaving(step.world, bot))
            away.push(...readControlled(step.world, bot, CarTrait));
    });
    return away;
}

/** Why a 2v2 against bots was refused. */
export enum BotRefusal {
    /** Another person is on the court: the bots fill a court of one. */
    NotAlone = "not-alone",
    /** A match room's roster is the match's own, and so is a match's on
     *  the practice court. */
    InMatch = "in-match",
    /** The court has too few free seats for the missing bots, a seat
     *  whose bot leaves as this step ends included. */
    NoSeat = "no-seat",
    /** The person drives no car on the court. */
    NoCar = "no-car",
    NotLeader = "not-leader",
    NotPractice = "not-practice",
    /** A lesson or a course runs, or the sender is on a private court. */
    NotOpen = "not-open",
}

const roster = [BotRole.Partner, BotRole.Front, BotRole.Back] as const;

/** `missing` in the order `addBot` seats them, each on the lowest free
 *  seat, so the match, which seats players orange then blue in turn by
 *  seat, puts the partner on the person's side and the pair across. */
function orderBySeat(
    missing: readonly BotRole[],
    taken: ReadonlySet<number>,
    personSeat: number,
) {
    const free: number[] = [];
    for (let seat = 0; free.length < missing.length; seat++)
        if (!taken.has(seat)) free.push(seat);
    const order: BotRole[] = missing.filter((role) => role !== BotRole.Partner);
    if (order.length === missing.length) return order;
    //  A seat's side in the match: its place among the seats taken once
    //  the bots sit, even for orange and odd for blue.
    const turn = (seat: number) =>
        [...taken, ...free].filter((each) => each < seat).length % 2;
    const partner = free.findIndex((seat) => turn(seat) === turn(personSeat));
    order.splice(Math.max(partner, 0), 0, BotRole.Partner);
    return order;
}

/** A person's 2v2 against bots: a partner on the person's half and the
 *  returning pair across the net. A bot already on the court keeps its
 *  seat and takes its role's side, so a repeat changes nothing. A start
 *  that cannot seat all three changes nothing and seats none. Answers why
 *  it was refused, or null. */
export function playWithBots(
    step: AuthoritativeStep,
    person: Entity,
): BotRefusal | null {
    const car = findBotCar(step.world, person);
    const pose = car?.get(TransformTrait);
    if (!pose) return BotRefusal.NoCar;
    const sign: -1 | 1 = pose.position.x < 0 ? -1 : 1;
    let players = 0;
    let isAlone = true;
    let personSeat = 0;
    const taken = new Set<number>();
    const kept = new Map<BotRole, Entity>();
    const extra: Entity[] = [];
    readEach(step.world, everyPlayer, ([player], entity) => {
        if (!isInActiveCourt(step.world, entity)) return;
        players++;
        taken.add(player.seat);
        if (entity === person) personSeat = player.seat;
        const bot = entity.get(BotTrait);
        if (bot && isLeaving(step.world, entity)) return;
        if (bot && !kept.has(bot.role)) kept.set(bot.role, entity);
        else if (bot) extra.push(entity);
        else if (entity !== person && player.role !== Role.Bot) isAlone = false;
    });
    if (!isAlone) return BotRefusal.NotAlone;
    const missing = roster.filter((role) => !kept.has(role));
    //  A player sent home leaves at the step's end, so its seat is still
    //  taken now.
    if (players + missing.length > seats) return BotRefusal.NoSeat;
    const added: Entity[] = [];
    for (const role of orderBySeat(missing, taken, personSeat)) {
        const side = role === BotRole.Partner ? sign : readHalfSign(-sign);
        const bot = addBot(step, { role, sign: side });
        if (bot) {
            added.push(bot);
            continue;
        }
        for (const each of added) sendHome(step, each);
        return BotRefusal.NoSeat;
    }
    //  Every seat filled: only now the bots already seated change.
    for (const bot of extra) sendHome(step, bot);
    for (const [role, bot] of kept) {
        const side = role === BotRole.Partner ? sign : readHalfSign(-sign);
        if (bot.get(BotTrait)?.sign === side) continue;
        setTrait(step, bot, BotTrait, { sign: side });
        //  A new mind sets its car down at home on the new side.
        worldMinds.get(step.world)?.delete(bot);
    }
    return null;
}

/** The least metres off the net plane a set's stand keeps. */
const netKeep = 1.5;

//  Scratch, written before every read.
const controls: CarControls = { ...restingControls };
const court = {} as CarCourt;
const position = new Vector3();
const forward = new Vector3();
const right = new Vector3();

/** Drives every bot's car for the next tick. */
export function driveBots(step: AuthoritativeStep) {
    const minds = worldMinds.get(step.world);
    //  A bot that left takes its mind with it.
    if (minds)
        for (const bot of minds.keys())
            if (!bot.has(BotTrait)) minds.delete(bot);
    const scripts = worldScripts.get(step.world);
    if (scripts)
        for (const bot of scripts.keys())
            if (!bot.has(BotTrait)) scripts.delete(bot);
    if (!findEntity(step.world, bots)) return;
    const arena = readArena(step.world);
    if (!arena) return;
    const read = readCourt(step, readGameSeconds(step));
    startPlanTick();
    readPasses(step.world, read);
    readEach(step.world, bots, ([record], bot) => {
        if (!isInActiveCourt(step.world, bot)) return;
        driveBot(
            step,
            bot,
            record.role,
            readHalfSign(record.sign),
            record.skill,
            read,
            arena,
        );
    });
    //  What the tick's share has left keeps the moves of this tuning, so
    //  they are ready before the first ball comes.
    keepMoves(readBotTuning(step.world), hasRoom);
}

/** Writes into `read` where each bot's planned pass comes down, where that
 *  is on its own half. */
function readPasses(world: World, read: CourtRead) {
    for (const car of read.cars) {
        const plan = car.bot && worldMinds.get(world)?.get(car.bot)?.plan;
        if (!plan || read.path?.isHeld) continue;
        const { landX, landZ, landSign } = plan.outcome;
        if (landSign === car.sign) car.pass = { x: landX, z: landZ };
    }
}

function driveBot(
    step: AuthoritativeStep,
    bot: Entity,
    role: BotRole,
    sign: -1 | 1,
    ownSkill: number,
    read: CourtRead,
    arena: AppliedArena,
) {
    const me = findCourtCar(read, bot);
    const car = me?.car;
    const state = car?.get(CarTrait);
    const pose = car?.get(TransformTrait);
    if (!me || !car || !state || !pose) return;
    let minds = worldMinds.get(step.world);
    if (!minds) {
        minds = new Map();
        worldMinds.set(step.world, minds);
    }
    const mind = minds.get(bot);
    if (!mind) {
        minds.set(bot, createMind());
        //  The person and the partner in one colour, the pair in the other,
        //  whichever half the person took.
        addOrSetTrait(step, car, TeamColorTrait, {
            side:
                role === BotRole.Partner
                    ? practiceSide
                    : readOtherSide(practiceSide),
        });
        //  A match places its cars at its own formation, in a match room
        //  or on the lobby's own court; free practice sets a new bot down
        //  at its home.
        if (isInMatch(step.world)) return;
        resetCar(step, car, {
            ...readBotHome(role, sign),
            yaw: sign < 0 ? facingBlueYaw : -facingBlueYaw,
        });
        return;
    }
    const script = worldScripts.get(step.world)?.get(bot);
    if (script && read.nowSeconds <= script.untilSeconds) {
        writeControls(step, bot, script.controls);
        return;
    }
    const tuning = readBotTuning(step.world);
    //  A winner celebrates on its mark until the way home.
    if (readWinnerControls(controls, step.world, car, tuning)) {
        writeControls(step, bot, controls);
        return;
    }
    const skill = readBotSkill(
        ownSkill >= 0
            ? ownSkill
            : role === BotRole.Partner
              ? tuning.botPartnerSkill
              : tuning.botSkill,
    );
    //  A new ball to play starts the bot's reaction and draws again: a
    //  launch, a hold, a held ball placed elsewhere.
    const key = read.path ? read.path.version : -1;
    if (mind.launchKey !== key)
        startLaunch(mind, key, read.nowSeconds, skill, {
            draw: () => random(step),
            isSetDrawn: role !== BotRole.Partner,
        });
    const decision = decideBot(read, me, skill, mind.draws);
    dropStale(mind, decision, read, tuning);
    if (decision.kind === "touch" && read.nowSeconds >= mind.readySeconds)
        claimBall(step.world, read, me.sign);
    position.copy(pose.position);
    //  A set for the teammate: under the ball, pressed as it comes into
    //  reach.
    const ball = read.ball;
    const stand =
        decision.kind === "touch" && decision.isSet && ball
            ? readMindSet(
                  mind,
                  read,
                  me,
                  state as CarState,
                  tuning,
                  decision.setAim,
                  () =>
                      pressBotSet(
                          step,
                          bot,
                          car,
                          ball,
                          tuning,
                          decision.setAim,
                      ),
              )
            : null;
    court.surface = readCourtSurface(
        step.world,
        arena,
        tuning,
        readCourseGround(step.world),
    );
    court.side = findSideAt(position.x);
    //  Read alone: a bot presses keys and never writes its car.
    const view = state as CarState;
    pilotBot(
        mind,
        stand
            ? {
                  kind: "wait",
                  x: stand.x,
                  z: stand.z,
                  slack: stand.slack,
                  faceX: -sign,
                  faceZ: 0,
                  keepClear: false,
              }
            : decision,
        read,
        me,
        view,
        position,
        tuning,
        arena,
        court,
        controls,
    );
    writeControls(step, bot, controls);
}

/** Seconds between a bot's reads of a set stand that found none. */
const setRereadSeconds = 0.25;

/** The stand `mind` sets this launch from, read once the bot has reacted,
 *  and again every `setRereadSeconds` until one is found: under the ball
 *  where its set is ready and its side's unspent, coming down where
 *  `aim` asks, off by the bot's stand error, or null where it
 *  sets with a touch. Kept, pressed by `tryPress` or let go as
 *  `keepSetStand` says. */
function readMindSet(
    mind: BotMind,
    read: CourtRead,
    me: CourtCar,
    car: CarState,
    tuning: Readonly<Tuning>,
    aim: SetAim,
    tryPress: () => boolean,
): SetStand | null {
    if (!read.path?.isWhole || !read.ball) return mind.setStand;
    readFlatFrame(car.rotation, forward, right);
    const from = {
        x: me.x,
        z: me.z,
        faceX: forward.x,
        faceZ: forward.z,
        sign: me.sign,
        nowIndex: read.nowIndex,
        nowSeconds: read.nowSeconds,
        setReadyAtSeconds: car.setReadyAtSeconds,
    };
    if (read.nowSeconds >= mind.setReadAtSeconds) {
        if (read.nowSeconds < mind.readySeconds) return null;
        if (isSideSetSpent(read.ball, readSetterSide(me.car))) {
            mind.setReadAtSeconds = Infinity;
            return null;
        }
        //  The search counts against the tick's share, and waits a tick
        //  for room.
        if (!hasRoom(standSearchSteps)) return null;
        spendSteps(standSearchSteps);
        mind.setReadAtSeconds = Infinity;
        const found = readSetStand(
            read.path,
            from,
            tuning,
            tuning.netThickness,
            aim,
        );
        if (!found) {
            //  The car closes on the ball meanwhile, so a stand out of its
            //  run now may come within it.
            mind.setReadAtSeconds = read.nowSeconds + setRereadSeconds;
            return null;
        }
        mind.setStand = {
            ...found,
            x:
                me.sign *
                Math.max(me.sign * (found.x + mind.errorAlong), netKeep),
            z: found.z + mind.errorAcross,
        };
    }
    return keepSetStand(mind, from, tuning, tryPress);
}

function writeControls(
    step: AuthoritativeStep,
    bot: Entity,
    held: CarControls,
) {
    writeInput(step, bot, {
        handle: driving.inputs.throttle,
        value: held.throttle,
    });
    //  A bot drives as the keys do, its pitch held with the throttle.
    writeInput(step, bot, {
        handle: driving.inputs.pitch,
        value: held.throttle,
    });
    writeInput(step, bot, {
        handle: driving.inputs.stickPitch,
        value: held.stickPitch,
    });
    writeInput(step, bot, { handle: driving.inputs.steer, value: held.steer });
    writeInput(step, bot, {
        handle: driving.inputs.stickSteer,
        value: held.stickSteer,
    });
    writeInput(step, bot, { handle: driving.inputs.boost, value: held.boost });
    writeInput(step, bot, { handle: driving.inputs.jump, value: held.jump });
    writeInput(step, bot, { handle: driving.inputs.lift, value: held.lift });
    writeInput(step, bot, { handle: driving.inputs.slide, value: held.slide });
    writeInput(step, bot, {
        handle: driving.inputs.airRoll,
        value: held.airRoll,
    });
    //  A bot's own play flips as Classic does, the mode its plans step.
    writeInput(step, bot, {
        handle: driving.inputs.flipAssist,
        value: held.flipMode === FlipMode.Assisted,
    });
}

/** The bots: the setting partner and the returning pair, on the room. */
export const botDrivers = definePlugin(() => ({
    name: "bot-drivers",
    description:
        "Bot players that drive their own cars: a person's setting partner and the returning pair.",
    commands: {
        /** A 2v2 against bots from free practice: a partner on the
         *  sender's half and the pair across the net. Refused in a match
         *  room, with another person on the court, or short of seats. */
        playWithBots: defineCommand(
            {},
            { entity: false, refusals: Object.values(BotRefusal) },
        ),
        /** Sends every bot home. Refused in a match room. */
        clearBots: defineCommand(
            {},
            { entity: false, refusals: Object.values(BotRefusal) },
        ),
    },
    systems: [
        defineSystem({
            name: "bots",
            phase: Phase.Rules,
            description: "Decides each bot's inputs for the next tick.",
            answers: ["playWithBots", "clearBots"],
            run: (step: AuthoritativeStep) =>
                runCourtSystem(step, () => {
                    answerCommands(step);
                    driveBots(step);
                }),
        }),
    ],
}));

/** Whether a match owns the court's roster: a match room, or a match
 *  started on the practice court. */
function isInMatch(world: World) {
    if (isProductionMatch(world)) return true;
    const phase = readMatch(world)?.phase;
    return phase !== undefined && phase !== MatchPhase.Off;
}

function readBotGate(
    step: AuthoritativeStep,
    player: Entity,
): BotRefusal | null {
    if (isInMatch(step.world)) return BotRefusal.InMatch;
    const gate = readPracticeGate(step.world, player);
    if (gate === "not-leader") return BotRefusal.NotLeader;
    if (gate === "not-practice") return BotRefusal.NotPractice;
    //  A private court holds one person's drill, lesson or course, and
    //  Rally with bots opens behind its own switch.
    if (readEntityCourt(player) !== sharedCourt) return BotRefusal.NotOpen;
    if (readPracticeActivity(step.world).activity !== PracticeActivity.Open)
        return BotRefusal.NotOpen;
    return null;
}

function answerCommands(step: AuthoritativeStep) {
    for (const command of readCourtCommands(
        step.world,
        readCommands(step, botDrivers.commands.playWithBots),
    )) {
        const refusal =
            readBotGate(step, command.player) ??
            playWithBots(step, command.player);
        if (refusal) command.refuse(refusal);
        else command.accept();
    }
    for (const command of readCourtCommands(
        step.world,
        readCommands(step, botDrivers.commands.clearBots),
    )) {
        const refusal = readBotGate(step, command.player);
        if (refusal) {
            command.refuse(refusal);
            continue;
        }
        clearBots(step);
        command.accept();
    }
}
