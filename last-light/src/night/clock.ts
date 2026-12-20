import {
    addTrait,
    arcCosine,
    createQuery,
    DayClockTrait,
    defineDayPhases,
    defineTrait,
    findEntity,
    findTimeOfDay,
    readField,
    readUnixSeconds,
    setDayLength,
    setTimeOfDay,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import {
    daylightSettings,
    type MoonPath,
    type SunPath,
} from "@spawnite/engine";
import { readSunDegrees } from "./sunHeight";

//  The night's clock: one 28-minute cycle of dawn, day, dusk and night,
//  read from the Landscape's day clock, so the room, every page and a
//  headless run read the same phase at the same tick and nothing is sent
//  while it runs. The clock opens where the wall clock stands in the
//  cycle, so a restart opens on the hour the world had reached. Every
//  system of the night reads it here, and so does the lantern's bell.

/** Where the cycle stands. */
export enum NightPhase {
    /** The dark withdraws to the line. */
    Dawn = "dawn",
    Day = "day",
    /** The warning, then the pour: the dark comes out of the Deep. */
    Dusk = "dusk",
    Night = "night",
}

/** Seconds a whole cycle takes: 20 minutes of day, which end in the dusk
 *  warning, and 8 of night, the design page's day and night. Valheim's day
 *  and night run about 30 minutes and Minecraft's 20; at 16 minutes the
 *  sun fell from the golden hour to the dark in about two minutes. */
export const cycleSeconds = 1680;
/** Seconds the dark takes to withdraw at the cycle's start: three
 *  minutes, long enough to read as a morning, taken from the day. A
 *  play-check value. */
export const dawnSeconds = 180;
/** Seconds of the dusk warning, in which the dark pours: two and a half
 *  minutes to get home, taken from the day. A play-check value. */
export const duskSeconds = 150;
export const nightSeconds = 480;
/** Seconds of plain day, between dawn and dusk. */
export const daySeconds =
    cycleSeconds - dawnSeconds - duskSeconds - nightSeconds;
/** Seconds from the night's start in which a bell may be rung. */
export const bellWindowSeconds = 120;

/** The second of the cycle each phase starts at, in the cycle's order. */
const phaseStarts: readonly (readonly [NightPhase, number, number])[] = [
    [NightPhase.Dawn, 0, dawnSeconds],
    [NightPhase.Day, dawnSeconds, daySeconds],
    [NightPhase.Dusk, dawnSeconds + daySeconds, duskSeconds],
    [NightPhase.Night, cycleSeconds - nightSeconds, nightSeconds],
];

/** The cycle at one moment. */
export interface NightClock {
    phase: NightPhase;
    /** Seconds since the cycle's start, from 0 up to `cycleSeconds`. */
    cycleSecond: number;
    /** Seconds since the phase started. */
    phaseSeconds: number;
    /** Seconds until the next phase. */
    phaseSecondsLeft: number;
    /** Whether a bell may be rung now: the night's first two minutes. */
    isBellOpen: boolean;
    /** Seconds the bell's window has left; 0 while it is shut. */
    bellSecondsLeft: number;
}

/** The cycle at `second` seconds from a cycle's start, wrapped into one
 *  cycle. */
export function readCycleClock(second: number): NightClock {
    const cycleSecond = ((second % cycleSeconds) + cycleSeconds) % cycleSeconds;
    let [phase, start, length] = phaseStarts[0];
    for (const entry of phaseStarts)
        if (cycleSecond >= entry[1]) [phase, start, length] = entry;
    const phaseSeconds = cycleSecond - start;
    const isBellOpen =
        phase === NightPhase.Night && phaseSeconds < bellWindowSeconds;
    return {
        phase,
        cycleSecond,
        phaseSeconds,
        phaseSecondsLeft: length - phaseSeconds,
        isBellOpen,
        bellSecondsLeft: isBellOpen ? bellWindowSeconds - phaseSeconds : 0,
    };
}

/** `clock` with a ward night's bell window (N2-19): open through the dusk
 *  and the night's first `bellWindowSeconds`, where the built bell opens
 *  with the night alone. */
export function readWardClock(clock: NightClock): NightClock {
    if (clock.phase !== NightPhase.Dusk) return clock;
    return {
        ...clock,
        isBellOpen: true,
        bellSecondsLeft: clock.phaseSecondsLeft + bellWindowSeconds,
    };
}

/** Seconds from `clock` until the bell's window next opens at dusk;
 *  0 while it is open. */
export function readSecondsToBell(clock: NightClock) {
    if (readWardClock(clock).isBellOpen) return 0;
    const opens = phaseStarts.find(([phase]) => phase === NightPhase.Dusk);
    const start = opens?.[1] ?? 0;
    return (start - clock.cycleSecond + cycleSeconds) % cycleSeconds;
}

/** The clock of a first bell's own dusk `seconds` after it fell: the
 *  cycle from the night's start, through its 8 minutes and its dawn, then
 *  held at the day's start for good, so it never falls a second time. */
export function readFirstDuskClock(seconds: number): NightClock {
    return readCycleClock(
        cycleSeconds -
            nightSeconds +
            Math.min(seconds, nightSeconds + dawnSeconds),
    );
}

/** The cycle's second at the engine day clock's `hour`: the clock's 24
 *  hours are one cycle, so a Landscape whose `dayLengthSeconds` is
 *  `cycleSeconds` runs the cycle at real time. */
export function readCycleSecond(hour: number): number {
    return (hour / 24) * cycleSeconds;
}

/** The engine day clock's hour at the cycle's `second`: what a scene's
 *  `startHour` or `setTimeOfDay` takes to open on a phase. */
export function readCycleHour(second: number): number {
    return (second / cycleSeconds) * 24;
}

/** The second of the cycle the dusk starts at, and the night. */
const duskStart = dawnSeconds + daySeconds;
const nightStart = cycleSeconds - nightSeconds;

/** The cycle's phases in the day clock's hours, each where its phase of
 *  the cycle starts: the forest's Landscapes take them as `dayPhases`, so
 *  the Time of day card shows Dawn, Day, Dusk and Night, and `spawnite
 *  play conditions --phase dusk` holds the clock where the dark starts to
 *  pour. */
export const nightPhases = defineDayPhases({
    [NightPhase.Dawn]: readPhaseHour(0),
    [NightPhase.Day]: readPhaseHour(dawnSeconds),
    [NightPhase.Dusk]: readPhaseHour(duskStart),
    [NightPhase.Night]: readPhaseHour(nightStart),
});

/** The day clock's hour at `second`, rounded up to the four decimals the
 *  clock keeps, so a phase held at its hour stands inside the phase. */
function readPhaseHour(second: number) {
    return Math.ceil(readCycleHour(second) * 1e4) / 1e4;
}
/** Seconds the light's twilight takes past sunset, as the night falls:
 *  the sun sinks to 12.8 degrees under, where the engine's night is whole. */
export const twilightSeconds = 120;

/** The sun's place on its arc at each of the cycle's moments, as
 *  `<Landscape sunPath>` takes it: a cycle second and the share of the
 *  arc's turn from sunrise, 0.25 at the peak and 0.5 at sunset. Its
 *  shadows fall from `lightDirectionKeys`. The engine joins them on a monotone
 *  cubic, so the sun never steps or turns a corner, and its 55 degree arc
 *  stands it at `55 * sin(2 pi arc)`.
 *
 *  The sun climbs and drops at about 0.14 degrees of height a second and
 *  lingers at noon: 290 s from sunrise to 40 degrees up, about 265 s
 *  within 15 degrees of its peak, and 160 s from 40 to the golden hour's
 *  17. Its direction turns at most 0.27 degrees a second, at noon, under
 *  the engine's bound of 0.3, past which a cached shadow steps behind it.
 *  Valheim's sun turns at about 0.14 degrees a second over a 21-minute
 *  daylight (a mod's reverse engineering, read 2026-10-26).
 *
 *  The dusk's light runs 425 s, from the golden hour 155 s before the
 *  pour to the twilight's end 120 s into the night. The dawn's runs about
 *  six minutes across the phase's edge: the sky starts to pale 120 s
 *  before the night ends and the sun stands 10 degrees up about 100 s
 *  past sunrise (the cycle keeps its lengths,
 *  and the light's turns are made continuous and wider). Under the
 *  ground the sun swings round fast, which no frame shows. */
const sunKeys: readonly (readonly [number, number])[] = [
    //  Sunrise as the dark is gone.
    [dawnSeconds, 0],
    //  40 degrees up, where the noon's plateau starts.
    [dawnSeconds + 290, 0.1295],
    //  40 degrees up again, 160 s before the golden hour.
    [dawnSeconds + daySeconds - 315, 0.3705],
    //  17 degrees up, where the golden hour's look starts.
    [dawnSeconds + daySeconds - 155, 0.45],
    //  5.6 degrees up a minute before the pour, just over the far ridges,
    //  with shadows ten times a thing's height.
    [dawnSeconds + daySeconds - 60, 0.48375],
    //  2.2 degrees up as the dark starts to pour.
    [dawnSeconds + daySeconds, 0.49375],
    //  Sunset as the night falls.
    [cycleSeconds - nightSeconds, 0.5],
    //  12.8 degrees under at the twilight's end.
    [cycleSeconds - nightSeconds + twilightSeconds, 0.5375],
    //  12.8 degrees under on the sunrise side, 120 s before the dawn: the
    //  sky starts to pale while the night's last waves run.
    [cycleSeconds - 120, 0.9625],
];

/** Last Light's sun through the cycle, on the day clock's hours. */
export const forestSunPath: SunPath = sunKeys.map(([second, arc]) => ({
    hour: readCycleHour(second),
    arc,
}));

/** The share of the arc's turn that stands the sun `elevationRadians` up
 *  while it sinks: a half turn less the engine's arc sine, as a quarter
 *  turn less its arc cosine, so the room and every page read one key. */
const readSettingArc = (elevationRadians: number) =>
    0.5 -
    (Math.PI / 2 -
        arcCosine(elevationRadians / daylightSettings.dayCycle.peakElevation)) /
        (2 * Math.PI);

/** How high the sun's light stands, held still from before sunrise to
 *  nightfall on the setting side of the sun's arc: 30 degrees, picked
 *  from a board of shots at 20, 30, 40 and 50. The engine's arc stands
 *  each height at one bearing, which at 30 degrees lies 33 degrees short
 *  of the sunset's, where the painted dusk's glow sits. */
export const heldSunElevationRadians = (30 * Math.PI) / 180;

/** The arc's share that stands the light at `heldSunElevationRadians`. */
const heldArc = readSettingArc(heldSunElevationRadians);

/** The share of a turn the held light drifts from the dawn twilight's
 *  start to the dusk twilight's end, so its path climbs under one turn. */
const heldDrift = 1e-4;

/** The direction the sun's light arrives from through the cycle, as
 *  `<Landscape sunLightDirectionPath>` takes it, while the sun climbs and
 *  sets on `sunKeys`: one direction, so no shadow moves and the engine's
 *  cached shadow map never redraws for the sun. A turning light redrew it
 *  each time a 20 m caster's shadow moved 2 texels, up to twice a second,
 *  and every shadow edge stepped about 10 cm as each new map faded in.
 *  The light's colour, strength and the sky still tell the hour,
 *  and the sky draws the sun's disc on this direction.
 *
 *  The engine's path makes one whole turn a day. It makes it in the full
 *  night, between the dusk twilight's end and the dawn twilight's start,
 *  where the moon holds the shadows and the disc's fade has reached the
 *  dark (`1 - nightShare` is 0), so no player sees the light or the disc
 *  move. A path climbs under one turn from its first key to its last, so
 *  the second key stands a ten-thousandth of a turn short of the next
 *  hold: the light drifts 0.036 degrees over the rest of the day, under
 *  the cached shadow map's redraw step.
 *  ponytail: the engine refuses a whole turn between two keys, so the
 *  hold drifts until the held frame uses the same clock. */
const lightDirectionKeys: readonly (readonly [number, number])[] = [
    [cycleSeconds - nightSeconds + twilightSeconds, heldArc],
    [cycleSeconds - 120, heldArc + 1 - heldDrift],
];

/** Last Light's sun's light's direction through the cycle, on the day
 *  clock's hours. */
export const forestSunLightDirectionPath: SunPath = lightDirectionKeys.map(
    ([second, arc]) => ({
        hour: readCycleHour(second),
        arc,
    }),
);

/** The second of the night's middle, from the twilight's end to the next
 *  sunrise, which the moon's path centres on. */
const moonMiddleSecond =
    (cycleSeconds -
        nightSeconds +
        twilightSeconds +
        cycleSeconds +
        dawnSeconds) /
    2;

/** Hours the moon stands up either side of the night's middle: most of
 *  the day clock, so it climbs and sinks so little over the night that its
 *  light holds one height. Under the ground for an hour at midday, where
 *  the sun's light hides it. */
const moonUpHours = 11.5;

/** The moon's bearing at its peak, over the lake in the spawn's view, as
 *  `MoonPath.bearingRadians` takes it under the looks' north offset: where
 *  the painted moon on the night's panorama stands, read from the clamped
 *  key light the night drew before the paths (2.83 radians at lighting
 *  hour 23.72, `packages/engine/test/gameplay/world/dayPaths.test.ts`). */
const moonBearingRadians = 2.8344;

/** The moon's path through the night: over the lake in the spawn's view
 *  all night, turning 11 degrees, so its light, its disc on the painted
 *  sky and its path on the lake agree from the twilight to the dawn.
 *  Valheim's and Firewatch's moons barely move through a session's night.
 *  `peakElevationRadians` sets how high its light stands. */
export function createForestMoonPath(peakElevationRadians: number): MoonPath {
    const middle = readCycleHour(moonMiddleSecond);
    return {
        riseHour: middle - moonUpHours,
        setHour: (middle + moonUpHours) % 24,
        bearingRadians: moonBearingRadians,
        peakElevationRadians,
        bearingSpanRadians: 0.2,
    };
}

/** The cycle's second at `unixSeconds` on the wall clock: the cycles
 *  counted from the Unix epoch, so two rooms that open at one moment open
 *  on one second, and a room that restarts opens where the cycle stood.
 *  Juice Island's day and Roblox's tycoons that run `Lighting.ClockTime`
 *  from `os.time()` work the same way. */
export function readWallCycleSecond(unixSeconds: number): number {
    return ((unixSeconds % cycleSeconds) + cycleSeconds) % cycleSeconds;
}

/** The Unix second of the first dawn on the wall clock after
 *  `unixSeconds`: the next cycle's start, since each cycle opens on its
 *  dawn. */
export function readNextDawnSeconds(unixSeconds: number): number {
    return (Math.floor(unixSeconds / cycleSeconds) + 1) * cycleSeconds;
}

/** The Unix second of the first nightfall on the wall clock after
 *  `unixSeconds`, where the cycle's night starts: a home's day of holds
 *  ends there, whenever in the day the hold came. */
export function readNextNightfallSeconds(unixSeconds: number): number {
    return (
        (Math.floor((unixSeconds - nightStart) / cycleSeconds) + 1) *
            cycleSeconds +
        nightStart
    );
}

/** The Landscape props that run its day clock as the night's cycle,
 *  opening `second` seconds into it, for a scene that opens on a fixed
 *  phase, such as a shot or a playtest of the night:
 *  `<Landscape {...createNightClockProps()}>`. A Landscape given none runs
 *  on the wall clock, as `keepNightClock` sets it. */
export function createNightClockProps(second = dawnSeconds) {
    return {
        dayLengthSeconds: cycleSeconds,
        startHour: readCycleHour(second),
    };
}

/** How far the night stands at the clock's phase, 0 to 1: none by day,
 *  rising through the dusk, whole at night and falling through the dawn. */
export function readNightShare(clock: NightClock) {
    return clock.phase === NightPhase.Dusk
        ? clock.phaseSeconds / duskSeconds
        : clock.phase === NightPhase.Night
          ? 1
          : clock.phase === NightPhase.Dawn
            ? 1 - clock.phaseSeconds / dawnSeconds
            : 0;
}

/** How a phase ranks where two clocks hold the same share of the night:
 *  a night over a dusk, which brings one, over a dawn, which ends one,
 *  over the day. */
const phaseDarkness: Readonly<Record<NightPhase, number>> = {
    [NightPhase.Night]: 3,
    [NightPhase.Dusk]: 2,
    [NightPhase.Dawn]: 1,
    [NightPhase.Day]: 0,
};

/** Of two clocks, the one whose night stands furthest, whichever is read
 *  first: the greater share of the night, then the darker phase, then of
 *  two nights the one further into it, so a deep night never gives way to
 *  one that has just fallen. Where a first bell's column and the world's
 *  night overlap, the one a view reads. */
export function readDarkerClock(first: NightClock, second: NightClock) {
    const share = readNightShare(second) - readNightShare(first);
    if (share !== 0) return share > 0 ? second : first;
    const phase = phaseDarkness[second.phase] - phaseDarkness[first.phase];
    if (phase !== 0) return phase > 0 ? second : first;
    return second.phase === NightPhase.Night &&
        second.phaseSeconds > first.phaseSeconds
        ? second
        : first;
}

/** How far the night's light stands at `clock`, 0 to 1, for a view to
 *  tell which of two clocks draws darker: rising from the pour's start to
 *  the twilight's end, whole until the dawn's twilight starts 120 s before
 *  the night ends, and falling to sunrise, each eased. Unlike the night's
 *  share, which the rules read and which is whole from the night's first
 *  second, it tells a twilight from a settled night. */
export function readLightNightShare(clock: NightClock) {
    const at = clock.cycleSecond;
    const ease = (from: number, to: number) => {
        const along = Math.min(Math.max((at - from) / (to - from), 0), 1);
        return along * along * (3 - 2 * along);
    };
    const duskStart = dawnSeconds + daySeconds;
    const twilightEnd = cycleSeconds - nightSeconds + twilightSeconds;
    const dawnTwilight = cycleSeconds - 120;
    if (at >= duskStart && at < twilightEnd)
        return ease(duskStart, twilightEnd);
    if (at >= twilightEnd && at < dawnTwilight) return 1;
    if (at >= dawnTwilight)
        return 1 - ease(dawnTwilight, cycleSeconds + dawnSeconds);
    if (at < dawnSeconds)
        return 1 - ease(dawnTwilight - cycleSeconds, dawnSeconds);
    return 0;
}

/** The sun's height in degrees over which a lamp's thrown light goes:
 *  whole with the sun `lampWholeDegrees` under the horizon, none with it
 *  `lampOutDegrees` up, eased between. On the cycle's sun that is out 40 s
 *  after sunrise and from 20 s before the dusk, 0.15 at the dusk's start,
 *  0.55 at its middle, 0.95 at sunset and whole 15 s into the night. The sun outshines a lamp
 *  hundreds of times over by day, so a lamp lights the ground only once
 *  the sun is low, as every lamp in a game with a day does (Valheim's,
 *  Rust's, Red Dead Redemption 2's, from memory). A look value for the
 *  play check. */
export const lampWholeDegrees = -0.5;
export const lampOutDegrees = 3;

/** A lamp's share of the light it throws at `clock`, 0 to 1, from the sun's
 *  height alone: the one day factor every lamp's pool, a claim's glow and
 *  a home's edge read. A lamp's glass burns at every hour: this is the
 *  light it throws. With no clock, as in a scene that runs none, it is
 *  whole. */
export function readLampShare(clock: NightClock | undefined) {
    if (!clock) return 1;
    return (
        1 -
        easeShare(
            (readSunDegrees(clock.cycleSecond) - lampWholeDegrees) /
                (lampOutDegrees - lampWholeDegrees),
        )
    );
}

/** 0 at `along` 0 or under, 1 at 1 or over, eased between. */
function easeShare(along: number) {
    const clamped = Math.min(Math.max(along, 0), 1);
    return clamped * clamped * (3 - 2 * clamped);
}

/** The cycle now in `world`, from its Landscape's day clock; undefined
 *  where the world keeps no clock, such as a menu. */
export function readNightClock(world: World): NightClock | undefined {
    const hour = findTimeOfDay(world);
    return hour === undefined
        ? undefined
        : readCycleClock(readCycleSecond(hour));
}

const clocks = createQuery(DayClockTrait);

/** On a day clock the night runs on the wall clock: the clock a Landscape
 *  opened with an hour of its own, which `keepNightClock` took over. */
export const WallClockTrait = defineTrait("nightWallClock", {});

/** Seconds the day clock may stand off the wall's second in the cycle
 *  before it is moved back to it: the room's own Unix clock moves to its
 *  wall past a second, after a suspend or a stall. */
const driftSeconds = 1;

/** Runs the world's day clock as the night's cycle, from the second the
 *  wall clock stands at: a Landscape opens on its own day length and hour,
 *  and the first step sets both, then keeps the clock on the wall where
 *  the Unix clock jumps. A clock that opens at the cycle's length, as
 *  `createNightClockProps` opens one, keeps its hour, and so does a paused
 *  one. A clock whose hour is held from its first step is taken over once
 *  the hold goes. */
export function keepNightClock(step: AuthoritativeStep) {
    const clock = findEntity(step.world, clocks);
    if (!clock) return;
    const wallSecond = readWallCycleSecond(readUnixSeconds(step));
    if (!clock.has(WallClockTrait)) {
        if (
            readField(clock, DayClockTrait, "dayLengthSeconds") === cycleSeconds
        )
            return;
        setDayLength(step, cycleSeconds);
        setTimeOfDay(step, readCycleHour(wallSecond));
        //  A hold on the hour from the first step, such as a tool's phase,
        //  leaves both unapplied: the clock is taken over once it goes.
        //  ponytail: until then a running hold runs at the engine's day
        //  length, not the cycle's; telling a wall clock by a signal other
        //  than its length lets the scene open at the cycle's.
        if (
            readField(clock, DayClockTrait, "dayLengthSeconds") === cycleSeconds
        )
            addTrait(step, clock, WallClockTrait);
        return;
    }
    const hour = findTimeOfDay(step.world);
    if (
        hour === undefined ||
        readField(clock, DayClockTrait, "pausedAtSeconds") !== null
    )
        return;
    const off = Math.abs(readCycleSecond(hour) - wallSecond);
    if (Math.min(off, cycleSeconds - off) > driftSeconds)
        setTimeOfDay(step, readCycleHour(wallSecond));
}
