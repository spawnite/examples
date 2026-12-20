import {
    DayClockTrait,
    defineTrait,
    setTrait,
    readGameSeconds,
    WalletTrait,
    type Authority,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { barnRules } from "./barn";
import { findLandPlayer } from "./landPlayer";
import { isBedtime, wakeHour } from "./sleep";
import { createEmptyNightRun } from "./tally";
import { weatherRules } from "./weather";

//  Idle and town games pay for the hours the game stood closed when it
//  opens again, up to a cap: AFK Arena's chests fill for 12 hours, Cookie
//  Clicker's offline production stops at its own cap, and Hay Day's
//  machines stop at their queue. Here nothing runs while the game is
//  closed: the next load reads the closed seconds off the wall clock and
//  moves the farm's clock and calendar on by them, up to the cap, so every
//  map stood behind that much longer and runs it through the catch-up a
//  walk back runs, each job, sale and visit by its own hours.

/** The seconds of a farm day: the engine's day clock's own, which every
 *  map's clock keeps, read here since a load moves the clock before any
 *  scene mounts one. */
export const farmDaySeconds = DayClockTrait.schema.dayLengthSeconds;

/** The closed time a load moves the clock on by. */
export const closedRules = {
    /** A load sooner than this after its save, as a reload, counts no
     *  time closed. */
    leastSeconds: 60,
    //  Every outlet stops at one stock's worth: the harbour's full store
    //  sold 480 of its 492 coins in an hour away and nothing past three, so a longer span only moves the calendar.
    /** The most seconds a load moves the clock on by, three farm days,
     *  however long the game stood closed. */
    mostSeconds: 3 * farmDaySeconds,
} as const;

/** The seconds the game stood closed from the wall clock's
 *  `savedAtSeconds` to `nowSeconds`: none for a save that kept no time, a
 *  clock set back, or a load seconds after its save. */
export function readClosedSeconds(
    savedAtSeconds: number | null,
    nowSeconds: number,
) {
    if (savedAtSeconds === null) return 0;
    const seconds = nowSeconds - savedAtSeconds;
    return seconds >= closedRules.leastSeconds ? seconds : 0;
}

/** What `readClosedMove` takes: the seconds the game stood closed, and
 *  the hour and the day the save kept. */
export interface ClosedMoveOptions {
    seconds: number;
    hour: number | null;
    day: number;
}

/** Where a load moves the clock: the game seconds it moves on, the hour
 *  and the day it lands at, and whether the cap cut the closed time. */
export interface ClosedMove {
    seconds: number;
    hour: number | null;
    day: number;
    isCapped: boolean;
}

/** The dawns the calendar turns at through `hours` from `fromHour`. */
const countDawns = (fromHour: number, hours: number) =>
    Math.floor((fromHour + hours - barnRules.dawnHour) / 24) -
    Math.floor((fromHour - barnRules.dawnHour) / 24);

/** The hours from `fromHour` to the wake after the calendar's `dawns`-th
 *  dawn. */
function readHoursToWake(fromHour: number, dawns: number) {
    const firstDawn = (((barnRules.dawnHour - fromHour) % 24) + 24) % 24 || 24;
    return firstDawn + (dawns - 1) * 24 + (wakeHour - barnRules.dawnHour);
}

/** How a load moves the farm's clock on by `seconds` closed from the
 *  `hour` and the `day` its save kept: by the cap at most, and on to the
 *  wake where that lands in the night, as a sleep would at no cost, so a
 *  player never opens onto the dark. A farm before its first rain day
 *  stops at that day's wake, so its player meets the rain. Nothing moves
 *  for a save that kept no hour. */
export function readClosedMove({
    seconds,
    hour,
    day,
}: ClosedMoveOptions): ClosedMove {
    if (seconds <= 0 || hour === null)
        return { seconds: 0, hour, day, isCapped: false };
    const isCapped = seconds > closedRules.mostSeconds;
    let hours =
        (Math.min(seconds, closedRules.mostSeconds) * 24) / farmDaySeconds;
    const landing = (hour + hours) % 24;
    if (isBedtime(landing)) hours += (((wakeHour - landing) % 24) + 24) % 24;
    //  The first rain's spell may end before noon, so a span past that
    //  day's wake would skip it.
    const firstRainDawns = weatherRules.firstRainDay - day;
    if (firstRainDawns > 0)
        hours = Math.min(hours, readHoursToWake(hour, firstRainDawns));
    return {
        seconds: (hours * farmDaySeconds) / 24,
        hour: (hour + hours) % 24,
        day: day + countDawns(hour, hours),
        isCapped,
    };
}

const minuteSeconds = 60;
const hourSeconds = 60 * minuteSeconds;
const daySeconds = 24 * hourSeconds;

/** `seconds` as the card says a time away: whole days from a day on,
 *  else hours and minutes. */
export function formatAwayTime(seconds: number) {
    if (seconds >= daySeconds) {
        const days = Math.floor(seconds / daySeconds);
        return `${days} ${days === 1 ? "day" : "days"}`;
    }
    const minutes = Math.round(seconds / minuteSeconds);
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return `${rest} min`;
    return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** On the world: the load's closed time, and what the villagers of every
 *  map earned and made through the time the load paid, which the
 *  welcome-back card shows until the player closes it. */
export const WelcomeBackTrait = defineTrait("welcomeBack", {
    /** The seconds the game stood closed before the load. */
    closedSeconds: 0,
    /** The game seconds the load moved the clock on by. */
    movedSeconds: 0,
    /** Whether the cap cut the closed time. */
    isCapped: false,
    /** Whether the load turned the calendar past a dawn. */
    isDayTurned: false,
    /** The wall clock's seconds the load counted closed time up to, and
     *  the game second it loaded at: no later save is stamped before them
     *  and the game seconds played since. Null with no load. */
    creditedAtSeconds: null as number | null,
    creditedAtGameSeconds: 0,
    /** The coins the villagers' work paid the wallet. */
    coins: 0,
    run: createEmptyNightRun,
    //  A development build mounts each entity twice, and each mount
    //  restores and runs on its part again from the kept land.
    counted: (): string[] => [],
    isShown: false,
    /** The game second the load's own run paid in, whose sales the day's
     *  tally leaves to this card where the load turned the calendar, or
     *  null. */
    untalliedAtSeconds: null as number | null,
});

/** What `noteClosedMove` takes: the seconds the game stood closed, how
 *  the load moved the clock for them, the day the save kept, and the wall
 *  clock's seconds it was read at. */
export interface ClosedNoteOptions {
    closedSeconds: number;
    move: ClosedMove;
    fromDay: number;
    creditedAtSeconds: number | null;
}

/** Notes the load's closed time and how far it moved the clock, with
 *  nothing earned yet. */
export function noteClosedMove(
    writer: Authority,
    world: World,
    { closedSeconds, move, fromDay, creditedAtSeconds }: ClosedNoteOptions,
) {
    const creditedAtGameSeconds = readGameSeconds(world);
    setTrait(writer, world, WelcomeBackTrait, {
        closedSeconds,
        movedSeconds: move.seconds,
        isCapped: move.isCapped,
        creditedAtGameSeconds,
        isDayTurned: move.day !== fromDay,
        creditedAtSeconds,
        coins: 0,
        run: createEmptyNightRun(),
        counted: [],
        isShown: false,
        untalliedAtSeconds: null,
    });
}

/** Whether this step ran a load's own catch-up, whose sales the
 *  welcome-back card counts in the day's tally's place. */
export const isLoadUntallied = (step: AuthoritativeStep) =>
    step.world.get(WelcomeBackTrait)?.untalliedAtSeconds ===
    readGameSeconds(step);

/** The coins the land's player holds, which a villager's sale pays. */
export const readLandCoins = (world: World) =>
    findLandPlayer(world)?.get(WalletTrait)?.coins ?? 0;

/** Stands the welcome-back card down, at its player's close. */
export const endWelcomeBack = (writer: Authority, world: World) =>
    setTrait(writer, world, WelcomeBackTrait, { isShown: false });
