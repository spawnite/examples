import { hash32, type Position } from "@spawnite/engine";

//  A villager's day, as Stardew Valley's schedules and Kynseed's time
//  blocks give one: a list of a place from an hour. The places and the
//  schedules are module-scope data, never entities, so a stop resolves
//  while the map that holds its place is not mounted.

/** A house's door: the point on the ground before it, and the way it
 *  faces out. */
export interface Door<Name extends string = string> {
    readonly name: Name;
    readonly step: Position;
    readonly facingRadians: number;
    //  An exit leads to another scene, so a house or a place behind a
    //  door that took one would read a road as its doorway.
    readonly to?: never;
}

/** What a door and an exit share, the point a crossing stands on and
 *  the way it faces out, which the kit's crossing reads of either. */
export type Doorway = Pick<Door, "name" | "step" | "facingRadians">;

/** What `defineDoors` takes for each door. */
export interface DoorOptions {
    /** The point on the ground before the door. */
    step: Position;
    /** The way the door faces out. */
    facingRadians: number;
}

/** What `definePlaces` takes for a place in the open. */
export interface PlaceOptions {
    at: Position;
    /** The way a villager faces at a post there; left out, the way it
     *  faced as it arrived. */
    facingRadians?: number;
    /** Metres a villager strolls within there; 0 or left out keeps a post. */
    wander?: number;
    /** The scene the place stands on; left out, whichever scene its
     *  villager stands on. */
    scene?: string;
}

/** What `definePlaces` takes for a place behind a door. */
export interface DoorPlaceOptions {
    door: Door;
    /** The scene the door's house stands on; left out, whichever scene
     *  its villager stands on. */
    scene?: string;
}

/** A point on a map a schedule sends a villager to. A place behind a
 *  `door` stands at the door's step, facing the door. */
export interface Place<Name extends string = string> {
    readonly name: Name;
    readonly at: Position;
    readonly facingRadians: number | undefined;
    readonly wander: number;
    readonly door: Door | undefined;
    /** The scene it stands on, or undefined for whichever scene its
     *  villager stands on. A stop on another scene reads, on this one, as
     *  behind this scene's exit to it. */
    readonly scene: string | undefined;
}

/** The places `definePlaces` returns, each a handle by its key. */
export type Places<Names extends string = string> = {
    readonly [Key in Names]: Place<Key>;
};

/** One stop of a schedule: a place of its places, from an hour. */
export interface ScheduleEntry<Of extends Places = Places> {
    /** The hour the stop starts, from 0 up to but not 24. */
    fromHour: number;
    //  `& Place` lets a stop over any places read as one over `Places`,
    //  which TypeScript cannot read off a mapped type's indexed access.
    place: Of[keyof Of] & Place;
}

/** A villager's day: its stops in the order of their hours, which wrap at
 *  midnight, so before the first stop's hour the last one holds. */
export interface Schedule<Of extends Places = Places> {
    readonly name: string;
    readonly places: Of;
    //  The base shape, so a schedule over any places reads as one over
    //  `Places`; `defineSchedule` keeps each stop to `Of`.
    readonly stops: readonly [ScheduleEntry, ...ScheduleEntry[]];
}

/** A villager's stop at an hour, as `readScheduledStop` gives it. */
export interface ScheduledStop {
    /** The stop's place in the schedule's list. */
    index: number;
    place: Place;
    /** The hour this villager's stop began, its lateness included. */
    startHour: number;
    /** The hour this villager's next stop begins, its lateness included;
     *  the stop's own `startHour` for a schedule of one stop. */
    nextHour: number;
}

/** What `readScheduledStop` takes. */
export interface ScheduledStopOptions {
    /** The villager's key, which seeds its lateness at each boundary. */
    villager: string;
}

/** The latest a boundary lands after its hour, 10 game minutes: at a
 *  1,200 s day about 8 real seconds. A cast that shares an hour sets off
 *  over that time rather than on one tick. */
export const maxLateHours = 10 / 60;

/** The prefix of every exit's name, which no house door's key takes, so
 *  a door and an exit never share a crossing. */
export const exitPrefix = "exit:";

//  Every door key `defineDoors` declared, which a house's map entry names
//  as a string, so the kit can refuse one no call declares.
const declaredDoors = new Set<string>();

/** Whether a `defineDoors` call declared a door by the key `name`. */
export const isDeclaredDoor = (name: string) => declaredDoors.has(name);

/** Each door a typed handle, so a misspelt door is a type error:
 *  `defineDoors({ wrenHouse: { step: [4.2, 0, 7.6], facingRadians: Math.PI } })`. */
export function defineDoors<const Spec extends Record<string, DoorOptions>>(
    spec: Spec,
): { readonly [Key in keyof Spec & string]: Door<Key> } {
    for (const name of Object.keys(spec))
        if (name.startsWith(exitPrefix))
            throw new Error(
                `defineDoors: the door "${name}" starts with "${exitPrefix}", which names an exit to another scene: give the house's door a key of its own.`,
            );
    for (const name of Object.keys(spec)) declaredDoors.add(name);
    return Object.fromEntries(
        Object.entries(spec).map(([name, { step, facingRadians }]) => [
            name,
            { name, step, facingRadians },
        ]),
    ) as { readonly [Key in keyof Spec & string]: Door<Key> };
    //  `Object.fromEntries` types its keys as strings; each entry above is
    //  built from its own key, so the record holds a handle per key.
}

/** Each place a typed handle, so a misspelt place is a type error:
 *  `definePlaces({ bakery: { at: [6, 0, 2] }, well: { at: [0, 0, -1], wander: 1.5 }, home: { door: doors.wrenHouse } })`. */
export function definePlaces<
    const Spec extends Record<string, PlaceOptions | DoorPlaceOptions>,
>(spec: Spec): Places<keyof Spec & string> {
    return Object.fromEntries(
        Object.entries(spec).map(([name, options]) => [
            name,
            toPlace(name, options),
        ]),
    ) as Places<keyof Spec & string>;
    //  As `defineDoors`: each entry is built from its own key.
}

function toPlace(name: string, options: PlaceOptions | DoorPlaceOptions) {
    if ("door" in options) {
        const { door } = options;
        return {
            name,
            at: door.step,
            //  Facing the door, the way it faces out turned half round.
            facingRadians: wrapTurn(door.facingRadians + Math.PI),
            wander: 0,
            door,
            scene: options.scene,
        } satisfies Place;
    }
    return {
        name,
        at: options.at,
        facingRadians: options.facingRadians,
        wander: Math.max(0, options.wander ?? 0),
        door: undefined,
        scene: options.scene,
    } satisfies Place;
}

//  The count of values a 32-bit hash takes, so a hash over it falls in
//  0 up to but not 1.
const hashRange = 0x1_0000_0000;

/** `radians` taken the short way round, from -pi to pi. */
export const wrapTurn = (radians: number) =>
    radians - 2 * Math.PI * Math.round(radians / (2 * Math.PI));

//  Every schedule by name, so a villager's trait names its schedule and
//  the kit's systems find it. A second definition under a name, as a hot
//  reload makes, takes the name over, as `routines()` does.
const schedules = new Map<string, Schedule>();

/** `name`'s day over `places`: `defineSchedule("wren", square, [{ fromHour: 6.5, place: square.bakery }, { fromHour: 19, place: square.home }])`.
 *  Throws, naming the stop, on an hour that is not finite or lies outside
 *  0 up to but not 24, on a list out of order or with two stops at one
 *  hour, and on a place `places` does not hold. */
export function defineSchedule<Of extends Places>(
    name: string,
    places: Of,
    stops: readonly [ScheduleEntry<Of>, ...ScheduleEntry<Of>[]],
): Schedule<Of> {
    const named = stops.find((stop) => stop.place.scene)?.place;
    stops.forEach(({ fromHour, place }, index) => {
        //  A stop with no scene would stand on whichever scene its
        //  villager is on, so a day over two scenes would send it to the
        //  place's point on the wrong map.
        if (named && !place.scene)
            throw new Error(
                `defineSchedule("${name}") stop ${index} names the place "${place.name}", which names no scene, where the place "${named.name}" stands on the scene "${named.scene}": give every place of a schedule over scenes its scene.`,
            );
        if (!Number.isFinite(fromHour) || fromHour < 0 || fromHour >= 24)
            throw new Error(
                `defineSchedule("${name}") stop ${index} starts at ${fromHour}: give an hour from 0 up to but not 24, such as 6.5 for half past six.`,
            );
        const previous = stops[index - 1];
        if (previous && fromHour <= previous.fromHour)
            throw new Error(
                `defineSchedule("${name}") stop ${index} starts at ${fromHour}, not after stop ${index - 1} at ${previous.fromHour}: list the stops in the order of their hours, one stop an hour.`,
            );
        //  The type keeps a place to its places; checked here too for a
        //  place from another record that shares a key's name.
        if (places[place.name as keyof Of] !== place)
            throw new Error(
                `defineSchedule("${name}") stop ${index} names the place "${place.name}", which its places do not hold: pass a place of the record handed to defineSchedule.`,
            );
    });
    const schedule: Schedule<Of> = {
        name,
        places,
        //  Field by field: TypeScript measures `ScheduleEntry` as invariant
        //  in its places, so the list is not read as the base one whole.
        stops: [toEntry(stops[0]), ...stops.slice(1).map(toEntry)],
    };
    schedules.set(name, schedule);
    return schedule;
}

function toEntry<Of extends Places>({
    fromHour,
    place,
}: ScheduleEntry<Of>): ScheduleEntry {
    return { fromHour, place };
}

/** The schedule defined under `name`, or undefined. */
export const findSchedule = (name: string) => schedules.get(name);

/** The hour, unwrapped past 24 where its lateness carries it past
 *  midnight, that `villager`'s stop `index` of `schedule` begins. The
 *  lateness is a hash of the schedule, the villager and the stop, so it
 *  holds each day and on every load, and stays under half the stop's span
 *  to the next round the ring, so the stops keep their order. */
function readStopStartHour(
    schedule: Schedule,
    index: number,
    villager: string,
) {
    const { stops } = schedule;
    const from = stops[index]?.fromHour ?? 0;
    const isLast = index + 1 >= stops.length;
    const next = stops[isLast ? 0 : index + 1]?.fromHour ?? from;
    //  Measured directly, the day added only round from the last stop to
    //  the first: adding it to a gap of a few ulps would round the gap
    //  away and let the lateness reverse the two stops.
    const span = isLast ? next - from + 24 : next - from;
    const seed =
        (hash32(`${schedule.name}:${villager}:${index}`) >>> 0) / hashRange;
    return from + seed * Math.min(maxLateHours, span / 2);
}

/** `hour` in the day, from 0 up to but not 24, left as it is when it
 *  already lies there, since a wrap would round. */
const toDayHour = (hour: number) =>
    hour >= 0 && hour < 24 ? hour : ((hour % 24) + 24) % 24;

/** The hour in the day stop `index` begins: its unwrapped start less a
 *  day where its lateness carried it past midnight, which subtracts
 *  exactly. */
function readDayStartHour(schedule: Schedule, index: number, villager: string) {
    const start = readStopStartHour(schedule, index, villager);
    return start >= 24 ? start - 24 : start;
}

/** The index of `villager`'s stop of `schedule` at `day`, an hour in the
 *  day, every comparison made in the day's own hours so a boundary reads
 *  the same from either side. */
function findStopIndex(schedule: Schedule, day: number, villager: string) {
    const count = schedule.stops.length;
    if (count === 1) return 0;
    const first = readDayStartHour(schedule, 0, villager);
    const last = readStopStartHour(schedule, count - 1, villager);
    //  The last stop's lateness may carry it past midnight, ahead of the
    //  first stop's start on the clock.
    const lastDay = last >= 24 ? last - 24 : last;
    if (last >= 24) {
        if (day >= lastDay && day < first) return count - 1;
        if (day < lastDay) return count - 2;
    } else if (day < first) return count - 1;
    //  The stops from the first that start before midnight, in order.
    let low = 0;
    let high = last >= 24 ? count - 2 : count - 1;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (readStopStartHour(schedule, middle, villager) <= day) low = middle;
        else high = middle - 1;
    }
    return low;
}

/** The hours `villager`'s stop `index` of `schedule` lasts, its lateness
 *  and its next stop's included: a whole day for a schedule of one stop. */
function measureStopHours(schedule: Schedule, index: number, villager: string) {
    const count = schedule.stops.length;
    if (count === 1) return 24;
    const start = readStopStartHour(schedule, index, villager);
    const next = readStopStartHour(schedule, (index + 1) % count, villager);
    return index + 1 < count ? next - start : next + 24 - start;
}

/** `villager`'s stop of `schedule` at `hour`, by a binary search of its
 *  stops: the one resolver the live step, a map's mount and a run through
 *  skipped time share, so the three never disagree on a boundary. */
export function readScheduledStop(
    schedule: Schedule,
    hour: number,
    { villager }: ScheduledStopOptions,
): ScheduledStop {
    const index = findStopIndex(schedule, toDayHour(hour), villager);
    const next = (index + 1) % schedule.stops.length;
    return {
        index,
        place: requireStop(schedule, index).place,
        startHour: readDayStartHour(schedule, index, villager),
        nextHour: readDayStartHour(schedule, next, villager),
    };
}

function requireStop(schedule: Schedule, index: number) {
    const stop = schedule.stops[index];
    if (!stop)
        throw new Error(
            `The schedule "${schedule.name}" has no stop ${index}: it holds ${schedule.stops.length}.`,
        );
    return stop;
}

//  The engine clock's shortest day, below which an hour's seconds round
//  to nothing and the walk round the stops would never advance.
const shortestDaySeconds = 0.0001;

/** A span of time a villager keeps one place, in seconds from the hour
 *  `readShifts` starts at. */
export interface Shift {
    startSeconds: number;
    endSeconds: number;
}

/** What `readShifts` takes. */
export interface ReadShiftsOptions {
    /** The villager's key, which seeds its lateness. */
    villager: string;
    /** The hour the span starts. */
    fromHour: number;
    /** The span's length in game seconds. */
    seconds: number;
    /** The real seconds a whole day takes the clock. */
    dayLengthSeconds: number;
}

/** The spans, in seconds from `fromHour`, that `schedule` keeps its
 *  villager at `place` over `seconds`, its boundaries' lateness included,
 *  at the day's length: a job's run through time away works only inside
 *  them. Split shifts and a shift across midnight each come from the one
 *  resolver. */
export function readShifts<Of extends Places>(
    schedule: Schedule<Of>,
    place: Place,
    { villager, fromHour, seconds, dayLengthSeconds }: ReadShiftsOptions,
): Shift[] {
    //  A number type admits NaN, the infinities and a day of no length,
    //  any of which would never advance the walk round the stops.
    if (
        !Number.isFinite(fromHour) ||
        !Number.isFinite(seconds) ||
        !Number.isFinite(dayLengthSeconds) ||
        dayLengthSeconds < shortestDaySeconds
    )
        throw new Error(
            `readShifts("${schedule.name}") was handed the hour ${fromHour}, ${seconds} s and a day of ${dayLengthSeconds} s: give finite numbers and a day of at least ${shortestDaySeconds} s.`,
        );
    const shifts: Shift[] = [];
    const secondsAnHour = dayLengthSeconds / 24;
    const count = schedule.stops.length;
    const day = toDayHour(fromHour);
    const stop = readScheduledStop(schedule, day, { villager });
    let { index } = stop;
    //  The first span in the day's own hours, so the moment before a
    //  boundary keeps its sliver; each later span is the difference of two
    //  starts, so the walk is linear in the stops passed.
    let spanHours =
        stop.nextHour > day ? stop.nextHour - day : 24 - day + stop.nextHour;
    let elapsedSeconds = 0;
    while (elapsedSeconds < seconds) {
        const end = Math.min(
            seconds,
            elapsedSeconds + spanHours * secondsAnHour,
        );
        if (requireStop(schedule, index).place === place) {
            const last = shifts[shifts.length - 1];
            if (last && last.endSeconds === elapsedSeconds)
                last.endSeconds = end;
            else shifts.push({ startSeconds: elapsedSeconds, endSeconds: end });
        }
        elapsedSeconds = end;
        index = (index + 1) % count;
        spanHours = measureStopHours(schedule, index, villager);
    }
    return shifts;
}

/** What `describeSchedule` takes. */
export interface DescribeScheduleOptions {
    /** The place the villager's `Work` names, marked `(work)`. */
    work?: Place;
}

/** `schedule` as a line, each stop by its hour and what the villager
 *  does there: `wren: 6:30 bakery (work), 12:00 well (wander 1.5 m), 19:00 home (indoors)`. */
export function describeSchedule(
    schedule: Schedule,
    { work }: DescribeScheduleOptions = {},
) {
    const stops = schedule.stops.map(({ fromHour, place }) => {
        const minutes = Math.round(fromHour * 60);
        const clock = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
        return `${clock} ${place.name}${describePlace(place, work)}`;
    });
    return `${schedule.name}: ${stops.join(", ")}`;
}

function describePlace(place: Place, work: Place | undefined) {
    if (place.door) return " (indoors)";
    if (place === work) return " (work)";
    if (place.wander > 0) return ` (wander ${place.wander} m)`;
    return "";
}
