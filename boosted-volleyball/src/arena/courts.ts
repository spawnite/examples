//  Practice courts: a player may practice on a court of their own while
//  the party, its voice and its search stay in one room. Every court sits
//  at the same place, and each court's entities reach only the pages of
//  the players on it.
//
//  One place works for this game alone: its cars collide with nothing, and
//  the ball's flight and every hit are its own math, so two courts at one
//  place never touch. A game whose bodies meet must not copy this. It
//  places its spaces apart.
import {
    addAudienceMember,
    addOrSetTrait,
    createQuery,
    defineTrait,
    DevWorldTrait,
    findEntity,
    isPlayer,
    PlayerTrait,
    Reach,
    readAudienceMembers,
    readEach,
    readLocalPlayer,
    readVisibility,
    Role,
    setTrait,
    spawn,
    type AudienceEntity,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type Query,
    type SpawnOptions,
    type JoinStep,
    type Prefab,
    type SpawnedEntity,
    type World,
} from "@spawnite/engine/core";

//  The room steps each court's rules once for each court in use, inside
//  `runInCourt`, and the court's finders, such as `findBall`, read the
//  court that pass is for. A page reads its own player's court.
//
//  Within one tick, the courts' events meet in this order, the rules phase
//  in the game's plugin order, and the same-tick tests read each pair:
//  1. A car's hit on its court's ball, in the input phase. The ball keeps
//     where the touch was, and every later reader takes that over the
//     car's place, since the car may move or go later in the tick.
//  2. The flight course's referee, before every command of the tick.
//  3. The creator's tools and the ball's keeper: tuning, an arena rebuild,
//     the car's look, and a ball placed, fed or returned. Each that ends
//     the attempt or moves its ball judges it first. A new drag or bounce
//     waits a tick when the ball was hit, since its relaunch would hide
//     the hit from the referees below.
//  4. Each court's match: a start, which judges the attempt first, the
//     refill of an empty seat before the serve, then its referee.
//  5. The lobby: a found match, a setup, a match played in place and Back
//     to Menu each end the attempts they close.
//  6. Each court's drills: the open rep's and the lesson's referees, then
//     a found match's close for its named roster, then the commands,
//     entries, leaves and returns among them. A return in a match takes a
//     filler's seat or the seat of the bot it sends home in the same step,
//     so no refill makes a car for it.
//  7. Each court's bots, whose touch tally reads the live flight's hits.
//  8. The keeper, which gives every court's entities to its own pages.
//  Every attempt ends in `advanceRepEpoch`, which judges it once a tick
//  before the next begins, so no order above loses a verdict.

/** The court every player starts on, where the party meets. */
export const sharedCourt = 0;

/** How many courts a room holds beside the shared one. */
export const privateCourtCount = 4;

/** What a player does on their court. */
export enum CourtKind {
    /** On the shared court with the party. */
    Shared = "shared",
    Drill = "drill",
    Lesson = "lesson",
    FlightCourse = "flight-course",
}

/** The court an entity belongs to: its ball, its cars, its records. The
 *  court's audience keeps it off every other court's pages. */
export const PracticeCourtTrait = defineTrait(
    "courtPracticeCourt",
    { court: sharedCourt },
    { reach: Reach.Everyone },
);

/** The court the player is on and what they do there. Every page reads
 *  it, so a friend's plate can say where the player practices. Read it
 *  through `readPlayerCourt`. */
export const PlayerCourtTrait = defineTrait(
    "courtPlayerCourt",
    { court: sharedCourt, kind: CourtKind.Shared },
    { reach: Reach.Everyone },
);

/** Marks the room's audience for one court. */
export const CourtAudienceTrait = defineTrait(
    "courtAudience",
    { court: sharedCourt },
    { reach: Reach.Authority },
);

/** The room's activity counter and the switches for tests that start on the shared court. */
export const PracticeRoomTrait = defineTrait(
    "courtPracticeRoom",
    {
        lastActivityId: 0,
        isDrillOn: false,
        isFlightCourseOn: false,
        isLessonOn: false,
        isRallyOn: false,
    },
    { reach: Reach.Authority },
);

const sharedPlayerCourt = Object.freeze({
    court: sharedCourt,
    kind: CourtKind.Shared,
});

/** The court `player` is on and what they do there: the one read of
 *  `PlayerCourtTrait`. */
export function readPlayerCourt(player: Entity) {
    return player.get(PlayerCourtTrait) ?? sharedPlayerCourt;
}

const courtsRecords = createQuery(PracticeRoomTrait);

/** The room's courts record, stood on its first use. */
function standCourtsRecord(step: AuthoritativeStep): Entity {
    return (
        findEntity(step.world, courtsRecords) ??
        spawn(step, { traits: [PracticeRoomTrait] })
    );
}

/** The room's next activity id. One counter serves every court, so an id
 *  is never given twice, even to a court stood again. */
export function advanceActivityCounter(step: AuthoritativeStep): number {
    const courts = standCourtsRecord(step);
    const activityId = (courts.get(PracticeRoomTrait)?.lastActivityId ?? 0) + 1;
    setTrait(step, courts, PracticeRoomTrait, {
        lastActivityId: activityId,
    });
    return activityId;
}

/** Activities a shared practice fixture can open on personal courts. */
export enum CourtSwitch {
    Drill = "drill",
    FlightCourse = "flight-course",
    Lesson = "lesson",
    Rally = "rally",
}

const switchFields = {
    [CourtSwitch.Drill]: "isDrillOn",
    [CourtSwitch.FlightCourse]: "isFlightCourseOn",
    [CourtSwitch.Lesson]: "isLessonOn",
    [CourtSwitch.Rally]: "isRallyOn",
} as const;

/** Whether the shared practice fixture opens a private court for this activity. */
export function isCourtSwitchOn(world: World, which: CourtSwitch): boolean {
    const record = findEntity(world, courtsRecords)?.get(PracticeRoomTrait);
    return record?.[switchFields[which]] ?? false;
}

/** Turns the switch for `which` on or off. */
export function setCourtSwitch(
    step: AuthoritativeStep,
    { which, isOn }: { which: CourtSwitch; isOn: boolean },
) {
    const courts = standCourtsRecord(step);
    setTrait(step, courts, PracticeRoomTrait, {
        [switchFields[which]]: isOn,
    });
}

/** The court `entity` belongs to: a player's, the court the player is on;
 *  a ball's, a car's or a record's, the court it stands on. */
export function readEntityCourt(entity: Entity): number {
    return isPlayer(entity)
        ? readPlayerCourt(entity).court
        : (entity.get(PracticeCourtTrait)?.court ?? sharedCourt);
}

interface CourtSpawnOptions extends SpawnOptions {
    /** The court it stands on: the court being stepped by default. */
    court?: number;
}

/** Spawns an entity of one court, such as its ball, a car or a record,
 *  tagged with its court, so the court's audience alone receives it. It
 *  takes `spawn`'s arguments, a prefab first or not. */
export function spawnInCourt(
    step: AuthoritativeStep | JoinStep,
    options: CourtSpawnOptions,
): Entity;
export function spawnInCourt<
    const Made extends Prefab,
    const Options extends CourtSpawnOptions,
>(
    step: AuthoritativeStep | JoinStep,
    prefab: Made,
    options: Options,
): SpawnedEntity<Made, Options>;
export function spawnInCourt(
    step: AuthoritativeStep | JoinStep,
    first: Prefab | CourtSpawnOptions,
    second?: CourtSpawnOptions,
): Entity {
    //  With a second argument the first is the prefab, as `spawn` reads it.
    const given = second ?? (first as CourtSpawnOptions);
    const { court = readActiveCourt(step.world), ...options } = given;
    const tagged = {
        ...options,
        traits: [PracticeCourtTrait({ court }), ...(options.traits ?? [])],
    };
    return second ? spawn(step, first as Prefab, tagged) : spawn(step, tagged);
}

/** The court each world's room is stepping, while it steps one. */
const scopes = new WeakMap<World, number>();

/** Runs `run` with `court` as the world's active court: the court's
 *  finders read that court until it returns. */
export function runInCourt<Result>(
    world: World,
    court: number,
    run: () => Result,
): Result {
    const outer = scopes.get(world);
    scopes.set(world, court);
    try {
        return run();
    } finally {
        if (outer === undefined) scopes.delete(world);
        else scopes.set(world, outer);
    }
}

/** A room system of the shared court's alone, such as the lobby's: it
 *  reads the shared court's ball and match whatever private court is open. */
export function runOnSharedCourt<Step extends { world: World }>(
    run: (step: Step) => void,
): (step: Step) => void {
    return (step) => runInCourt(step.world, sharedCourt, () => run(step));
}

/** The court the world's finders read: the court the room is stepping,
 *  else the local player's on a page, else the shared court. */
export function readActiveCourt(world: World): number {
    const scoped = scopes.get(world);
    if (scoped !== undefined) return scoped;
    const local = readLocalPlayer(world);
    if (local) return readEntityCourt(local);
    if (world.has(DevWorldTrait)) requireOneCourt(world);
    return sharedCourt;
}

/** Whether the world's active court is a private one: on a page, whether
 *  the local player stands on a court of their own. */
export function isOnPrivateCourt(world: World): boolean {
    return readActiveCourt(world) !== sharedCourt;
}

/** Throws, in development, on a court's read on the room outside any
 *  court's pass while a private court is open: the read would answer the
 *  shared court for every court. A deployed room reads the shared court
 *  rather than stop. */
function requireOneCourt(world: World) {
    if (readCourtsInUse(world).length > 1)
        throw new Error(
            "A court's finder read the room outside runInCourt while a private court is open, so it read the shared court for every court. Step the system with runCourtSystem, or name the court with findInCourt.",
        );
}

/** The first entity `query` holds on `court`. */
export function findInCourt(
    world: World,
    query: Query,
    court: number,
): Entity | undefined {
    let found: Entity | undefined;
    readEach(world, query, (_traits, entity) => {
        if (!found && readEntityCourt(entity) === court) found = entity;
    });
    return found;
}

/** The first entity `query` holds on the world's active court: a
 *  court's own ball or record where each court has one. */
export function findInActiveCourt(
    world: World,
    query: Query,
): Entity | undefined {
    return findInCourt(world, query, readActiveCourt(world));
}

/** The commands of `commands` whose sender is on the world's active
 *  court: a court's pass answers its own players alone. */
export function* readCourtCommands<Command extends { player: Entity }>(
    world: World,
    commands: Iterable<Command>,
): Generator<Command> {
    const court = readActiveCourt(world);
    for (const command of commands)
        if (readEntityCourt(command.player) === court) yield command;
}

/** A value kept for each court of each world, such as a cache a court's
 *  pass reads, by the same `get` and `set` a `WeakMap` keyed by world
 *  takes: each court's pass reads and writes its own. */
export function createCourtCache<Value>() {
    const worlds = new WeakMap<World, Map<number, Value>>();
    return {
        get(world: World): Value | undefined {
            return worlds.get(world)?.get(readActiveCourt(world));
        },
        set(world: World, value: Value) {
            let byCourt = worlds.get(world);
            if (!byCourt) worlds.set(world, (byCourt = new Map()));
            byCourt.set(readActiveCourt(world), value);
        },
    };
}

/** Whether `entity` stands on the world's active court. */
export function isInActiveCourt(world: World, entity: Entity): boolean {
    return readEntityCourt(entity) === readActiveCourt(world);
}

const people = createQuery(PlayerTrait);

//  The answer while every player is on the shared court, which every
//  court system asks each tick: a room with no private court allocates
//  nothing for it.
const onlyShared: readonly number[] = Object.freeze([sharedCourt]);

/** Each court a player is on, the shared court always first. */
export function readCourtsInUse(world: World): readonly number[] {
    let courts: number[] | null = null;
    readEach(world, people, (_traits, player) => {
        const court = readEntityCourt(player);
        if (court === sharedCourt || courts?.includes(court)) return;
        (courts ??= [sharedCourt]).push(court);
    });
    return courts ?? onlyShared;
}

/** Runs `run` once for each court in use, inside that court. */
export function runEachCourt(world: World, run: (court: number) => void) {
    for (const court of readCourtsInUse(world))
        runInCourt(world, court, () => run(court));
}

/** Runs a court's system: once for each court in use on the world that
 *  decides, each pass inside its court, and once on a page, which holds
 *  its own court alone. */
export function runCourtSystem<
    Step extends { world: World; authoritative: boolean },
>(step: Step, run: (step: Step) => void) {
    if (step.authoritative) runEachCourt(step.world, () => run(step));
    else run(step);
}

/** The people (no bots) on the world's active court. */
export function readCourtPeople(world: World): PlayerEntity[] {
    const found: PlayerEntity[] = [];
    readEach(world, people, ([player], entity) => {
        if (
            player.role !== Role.Bot &&
            isPlayer(entity) &&
            isInActiveCourt(world, entity)
        )
            found.push(entity);
    });
    return found;
}

/** The lowest private court no player is on. A room holds at most as many
 *  players as private courts, so one is always free. */
function findFreeCourt(world: World): number {
    const used = readCourtsInUse(world);
    let court = sharedCourt + 1;
    while (used.includes(court) && court < privateCourtCount) court++;
    return court;
}

interface CourtMove {
    player: PlayerEntity;
    car?: Entity;
}

/** Moves `player`, and `car` when given, to a private court of the
 *  player's own, on the room, and answers the court. The court's record
 *  and ball follow on the court's own pass. */
export function takePracticeCourt(
    step: AuthoritativeStep,
    { player, car, kind }: CourtMove & { kind: CourtKind },
): number {
    const court = findFreeCourt(step.world);
    moveToCourt(step, { player, car, court, kind });
    return court;
}

/** Moves `player`, and `car` when given, back to the shared court, on the
 *  room. The private court's own entities go at the end of the tick. */
export function moveToSharedCourt(
    step: AuthoritativeStep,
    { player, car }: CourtMove,
) {
    moveToCourt(step, {
        player,
        car,
        court: sharedCourt,
        kind: CourtKind.Shared,
    });
}

/** Names `kind` as what the people on the active private court do there,
 *  so a page reads it from the player's court. */
export function setCourtKind(step: AuthoritativeStep, kind: CourtKind) {
    const court = readActiveCourt(step.world);
    if (court === sharedCourt) return;
    for (const player of readCourtPeople(step.world))
        if (readPlayerCourt(player).kind !== kind)
            addOrSetTrait(step, player, PlayerCourtTrait, { court, kind });
}

/** The worlds whose courts changed since the keeper's last pass. */
const movedWorlds = new WeakSet<World>();

/** Asks the keeper for a pass, such as for a player who joined. */
export function markCourtsMoved(world: World) {
    movedWorlds.add(world);
}

/** Whether a player or a car changed court since the last call, for the
 *  keeper, which then makes its pass. */
export function takeCourtsMoved(world: World): boolean {
    const isMoved = movedWorlds.has(world);
    movedWorlds.delete(world);
    return isMoved;
}

/** A bot joins with its car on the shared court. Move both to its
 *  player's court before the keeper assigns car visibility. */
export function moveBotToActiveCourt(
    step: AuthoritativeStep,
    { player, car, kind }: CourtMove & { kind: CourtKind },
) {
    const court = readActiveCourt(step.world);
    if (court === sharedCourt) return;
    moveToCourt(step, { player, car, court, kind });
}

function moveToCourt(
    step: AuthoritativeStep,
    {
        player,
        car,
        court,
        kind,
    }: CourtMove & { court: number; kind: CourtKind },
) {
    addOrSetTrait(step, player, PlayerCourtTrait, { court, kind });
    if (car) addOrSetTrait(step, car, PracticeCourtTrait, { court });
    markCourtsMoved(step.world);
}

const courtAudiences = createQuery(CourtAudienceTrait);

/** Each world's court audiences, by court, once read or stood. */
const audiencesByWorld = new WeakMap<World, AudienceEntity[]>();

/** Whether every audience of `audiences` still stands. A restore takes
 *  back the audiences a world stood after its checkpoint. */
function isStanding(audiences: readonly AudienceEntity[]): boolean {
    for (const audience of audiences)
        if (!audience.isAlive() || !audience.has(CourtAudienceTrait))
            return false;
    return true;
}

/** Each court's audience on `world`, by court, or null before the keeper
 *  stands them. A world restored from a checkpoint holds the audiences it
 *  was saved with, so they are read back rather than stood again. */
export function readCourtAudiences(world: World): AudienceEntity[] | null {
    const kept = audiencesByWorld.get(world);
    if (kept && isStanding(kept)) return kept;
    audiencesByWorld.delete(world);
    const found: AudienceEntity[] = [];
    readEach(world, courtAudiences, ([{ court }], audience) => {
        //  Only the keeper gives an entity this trait, and only one that
        //  spawnAudience made.
        found[court] = audience as AudienceEntity;
    });
    if (found.length !== privateCourtCount + 1) return null;
    audiencesByWorld.set(world, found);
    return found;
}

/** Keeps `audiences` as `world`'s court audiences, by court. */
export function keepCourtAudiences(world: World, audiences: AudienceEntity[]) {
    audiencesByWorld.set(world, audiences);
}

/** Adds `player` to the audience of `car`'s court before the player takes
 *  its wheel: the engine refuses control of a car whose visibility does
 *  not reach its driver. A car with no court's visibility yet needs no
 *  member, so a join's own car passes through. */
export function admitDriver(
    step: AuthoritativeStep | JoinStep,
    player: Entity,
    car: Entity,
) {
    const audience = readCourtAudiences(step.world)?.[readEntityCourt(car)];
    if (!audience || !isPlayer(player)) return;
    if (readVisibility(step.world, car) !== audience) return;
    if (!readAudienceMembers(step.world, audience).includes(player))
        addAudienceMember(step, audience, player);
}
