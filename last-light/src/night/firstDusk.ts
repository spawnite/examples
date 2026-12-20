import {
    createQuery,
    measureLength,
    readEach,
    TransformTrait,
    type Entity,
    type TickSource,
    type World,
} from "@spawnite/engine/core";
import { readLanternLight, readLightRadius } from "../lantern/lantern";
import {
    cycleSeconds,
    dawnSeconds,
    NightPhase,
    nightSeconds,
    readCycleClock,
    readDarkerClock,
    readFirstDuskClock,
    readLampShare,
    readLightNightShare,
    readNightClock,
    twilightSeconds,
    type NightClock,
} from "./clock";
import {
    columnLeaveSeconds,
    isFirstDusk,
    isSiegeEndStage,
    readOwnDuskSeconds,
    SiegeTrait,
    type SiegeRecord,
} from "./siege";
import { PineEventTrait } from "../pine/eventTrait";
import { readArrival, readSunDiscShare } from "./arrival";
import { pineDarkRadius } from "../pine/rules";
import { HomeFadeTrait } from "../home/traits";
import { readStepClockSeconds, type ClockSeconds } from "./clockSeconds";

//  The first bell's dusk as the land and every page meet it: a column of
//  dark round its lantern, on the siege's own clock, which lies on the
//  ground through its night except inside each light and draws back to
//  its lantern's light over its dawn, or within a few seconds of its night
//  ending, held or lost, whichever comes first. The rules read it as dark, every
//  page draws it, and a view reads the clock where it stands from here.

/** Metres the first bell's dark extends past its lantern's light,
 *  leaving room for the siege to spawn creatures beyond the lit rim. */
export const firstDuskReach = 20;

export { columnLeaveSeconds };

/** A first bell's column of dark as it stands now. */
export interface FirstDusk {
    /** The siege that brought it, and its lantern. */
    siege: Entity;
    lantern: Entity | null;
    /** Its lantern's foot. */
    x: number;
    y: number;
    z: number;
    /** Metres round its lantern the dark reaches now. */
    radius: number;
    /** Its own clock, from the bell. */
    clock: NightClock;
    /** Seconds since its bell fell. */
    seconds: number;
    /** The seconds since its bell its arrival stands at: `seconds`,
     *  stopped at its night's end, so a night that ends mid-arrival
     *  departs from where each beat stood. Read at the same moment as
     *  `seconds`, so a page's drawn read keeps one clock. */
    arrivalSeconds: number;
    /** The share of it left as its night ends, 1 while the night runs,
     *  falling to 0 over `columnLeaveSeconds` once it has ended. */
    presence: number;
}

const sieges = createQuery(SiegeTrait, TransformTrait);
//  The columns `readNightClockAt` reads, written in place for each read.
const columns: FirstDusk[] = [];
//  The clocks a read at a step's tick stands on, written for each read.
const stepClock: ClockSeconds = { game: 0, unix: 0 };

/** Every first bell's column standing at the clock of `source`, on the
 *  room or a page, written into `into` in place: none once its own dawn
 *  is over. A first bell rings at level 1, so its column reaches past the
 *  first level's light. A view passes `now`, the clocks where its page
 *  draws, so a column moves every frame. */
export function readFirstDusks(
    source: TickSource,
    into: FirstDusk[] = [],
    now: ClockSeconds = readStepClockSeconds(source, stepClock),
): FirstDusk[] {
    const world = "tick" in source ? source.world : source;
    let count = 0;
    readEach(world, sieges, ([record, { position }], siege) => {
        const pine = siege.get(PineEventTrait);
        if (!pine && !isFirstDusk(record)) return;
        const seconds = pine
            ? readPineDark(now.game, pine)
            : now.unix - record.duskAtSeconds;
        if (seconds < 0) return;
        const clock = readFirstDuskClock(
            pine ? pineDark.clockSeconds : readOwnDuskSeconds(record, now.unix),
        );
        if (clock.phase === NightPhase.Day) return;
        //  The Pine's dark draws back on its own end, `readPineDark`.
        const presence = pine ? 1 : readPresence(now.unix, record);
        if (presence <= 0) return;
        const rim = readNightRim(source, siege, record.lantern);
        const full = pine ? pineDarkRadius : rim + firstDuskReach;
        const dawnShare = pine
            ? pineDark.reach
            : clock.phase === NightPhase.Dawn
              ? 1 - clock.phaseSeconds / dawnSeconds
              : 1;
        const column = (into[count] ??= {
            siege,
            lantern: null,
            x: 0,
            y: 0,
            z: 0,
            radius: 0,
            clock,
            seconds,
            arrivalSeconds: seconds,
            presence,
        });
        column.siege = siege;
        column.lantern = record.lantern;
        column.x = position.x;
        column.y = position.y;
        column.z = position.z;
        column.radius = pine
            ? full * dawnShare
            : rim + firstDuskReach * Math.min(dawnShare, presence);
        column.clock = clock;
        column.seconds = seconds;
        column.arrivalSeconds = readArrivalAt(
            record,
            !!pine,
            seconds,
            now.unix,
        );
        column.presence = presence;
        count++;
    });
    into.length = count;
    return into;
}

/** The seconds since its bell a column of `record`, `seconds` old at
 *  `unixSeconds`, has arrived: stopped at its night's end, the Pine's
 *  running on, as `FirstDusk.arrivalSeconds` holds it. */
function readArrivalAt(
    record: Pick<SiegeRecord, "stage" | "endedAtSeconds">,
    isPine: boolean,
    seconds: number,
    unixSeconds: number,
) {
    if (isPine || !isSiegeEndStage(record.stage)) return seconds;
    return Math.min(seconds, seconds - (unixSeconds - record.endedAtSeconds));
}

/** Metres of `lantern`'s light a home's column stands past, as its
 *  night's arena reads it: a first bell's level-1 light where the page
 *  holds no group for it yet. */
export function readColumnRim(source: TickSource, lantern: Entity | null) {
    return (
        (lantern && readLanternLight(source, lantern)?.radius) ??
        readLightRadius(1)
    );
}

const fades = createQuery(HomeFadeTrait);

/** The rim `siege`'s column stands past: the one its home's sweep stamped
 *  at its bell, so neither the level its end raises nor anything else
 *  moves its wall before its night is gone, and its lantern's light where
 *  no sweep stands, as on its bell's own tick. */
export function readNightRim(
    source: TickSource,
    siege: Entity,
    lantern: Entity | null,
) {
    const world = "tick" in source ? source.world : source;
    let stamped: number | undefined;
    readEach(world, fades, ([fade]) => {
        if (fade.siege === siege) stamped = fade.radius - firstDuskReach;
    });
    return stamped ?? readColumnRim(source, lantern);
}

/** A home night's column on the world's own night, as a page draws it:
 *  `firstDuskReach` past its lantern's light from the bell, drawing back
 *  over `columnLeaveSeconds` from its end, so the arena's wall shows on
 *  every home night. The rules read no dark from it, since the world's
 *  night already lies there. Undefined for a first bell's own dusk, which
 *  `readFirstDusks` gives, and for the Pine's. A view passes `now`, the
 *  clocks where its page draws. */
export function readHomeColumn(
    source: TickSource,
    siege: Entity,
    into?: FirstDusk,
    now: ClockSeconds = readStepClockSeconds(source, stepClock),
): FirstDusk | undefined {
    const record = siege.get(SiegeTrait);
    const position = siege.get(TransformTrait)?.position;
    if (!record?.lantern || !position || isFirstDusk(record)) return undefined;
    if (siege.has(PineEventTrait)) return undefined;
    const world = "tick" in source ? source.world : source;
    const clock = readNightClock(world);
    const presence = readPresence(now.unix, record);
    if (!clock || presence <= 0) return undefined;
    const column = into ?? {
        siege,
        lantern: null,
        x: 0,
        y: 0,
        z: 0,
        radius: 0,
        clock,
        seconds: 0,
        arrivalSeconds: 0,
        presence,
    };
    column.siege = siege;
    column.lantern = record.lantern;
    column.x = position.x;
    column.y = position.y;
    column.z = position.z;
    column.radius =
        readNightRim(source, siege, record.lantern) + firstDuskReach * presence;
    column.clock = clock;
    column.seconds = now.unix - record.rungAtSeconds;
    column.arrivalSeconds = readArrivalAt(
        record,
        false,
        column.seconds,
        now.unix,
    );
    column.presence = presence;
    return column;
}

/** The share of `record`'s column left at `unixSeconds`: whole while its
 *  night runs, then falling to nothing over `columnLeaveSeconds` from its
 *  end, held, lost or retreated from, so the home returns at once. */
function readPresence(
    unixSeconds: number,
    record: Pick<SiegeRecord, "stage" | "endedAtSeconds">,
) {
    if (!isSiegeEndStage(record.stage)) return 1;
    const since = unixSeconds - record.endedAtSeconds;
    return 1 - Math.min(Math.max(since / columnLeaveSeconds, 0), 1);
}

/** Seconds into a first bell's night the Pine's dark holds at while its
 *  event runs: the night's middle, past the twilight's end and short of
 *  the dawn's pale sky, so the plaza reads as a home's whole night from
 *  its first wave rather than its sunset. */
const pineHeldNightSeconds = nightSeconds / 2;

/** The Pine's dark as `readPineDark` last read it: its clock's seconds
 *  into a first bell's night, and the share of its reach left. */
const pineDark = { clockSeconds: 0, reach: 1 };

/** Seconds since the Pine's event's first wave, -1 before it, with its
 *  dark's clock and reach written into `pineDark`: held at the night's
 *  middle while the event runs, then from its end run on to the dawn's
 *  end over the 180 s dawn as its reach draws back to nothing. */
function readPineDark(
    now: number,
    pine: { firstWaveAtSeconds: number; end: string; endedAtSeconds: number },
) {
    if (pine.firstWaveAtSeconds < 0) return -1;
    const drawn =
        pine.end === ""
            ? 0
            : Math.min(Math.max(now - pine.endedAtSeconds, 0) / dawnSeconds, 1);
    pineDark.clockSeconds =
        pineHeldNightSeconds +
        drawn * (nightSeconds + dawnSeconds - pineHeldNightSeconds);
    pineDark.reach = 1 - drawn;
    return now - pine.firstWaveAtSeconds;
}

/** The clock at `x`, `z` in `world`: of the world's and each first bell's
 *  column standing over it, the darker, as `readDarkerClock` judges, so a
 *  column drawing back at its dawn leaves the world's night or another
 *  column's in place, whatever order they are read in; undefined where the
 *  world keeps no clock. What a view reads its hour from where it stands:
 *  the sky at the camera, a lantern's glow at its foot. */
export function readNightClockAt(
    world: World,
    x: number,
    z: number,
): NightClock | undefined {
    let clock = readNightClock(world);
    for (const column of readFirstDusks(world, columns))
        if (measureLength(x - column.x, z - column.z) <= column.radius)
            clock = clock ? readDarkerClock(clock, column.clock) : column.clock;
    return clock;
}

/** The clocks a view mixes where it stands: the world's, and the column
 *  whose own night lies over it, mixed in by `weight`. */
export interface ViewClocks {
    world: NightClock;
    /** The column's clock, or undefined where no column reaches. */
    column: NightClock | undefined;
    /** How much of the column's state a view draws over the world's, from
     *  0 to 1. */
    weight: number;
    /** How much of the sky's sun disc and halo stands under that weight,
     *  from 1, whole, to 0, out. */
    sunDiscShare: number;
}

/** Metres either side of a column's edge its light mixes in over, so a
 *  camera crossing the edge sees no frame change at once. The rules keep
 *  the column's hard edge. */
const columnEdgeMetres = 2;

/** How far a column's night light must stand past the world's to draw
 *  whole: a quarter, so a column whose night only matches the world's
 *  mixes in nothing, and one drawing back at its dawn gives the world's
 *  light back smoothly, where `readDarkerClock` turns from one to the
 *  other. */
const columnDarkerShare = 0.25;

const viewClocks: ViewClocks = {
    world: readCycleClock(dawnSeconds),
    column: undefined,
    weight: 0,
    sunDiscShare: 1,
};

/** The column a moving view shows, kept between reads so the view does
 *  not turn back and forth between two overlapping columns. */
export interface ViewColumnHold {
    siege: Entity | null;
}

const cameraColumnHolds = new WeakMap<World, ViewColumnHold>();

/** The column `world`'s camera views show: the sky's, the dark's and the
 *  bark's readers all stand at the camera, so they share one, kept per
 *  world, since a world made after another reuses its entities' ids. */
export function readCameraColumnHold(world: World): ViewColumnHold {
    let hold = cameraColumnHolds.get(world);
    if (!hold) {
        hold = { siege: null };
        cameraColumnHolds.set(world, hold);
    }
    return hold;
}

/** How much more weight another column needs than the one a view shows
 *  before the view turns to it: half the edge's ease, so the turn lands at
 *  least 2 m on into the shown column's edge, and a player standing or
 *  strafing where the two weights cross never sees it turn back. */
const columnSwitchMargin = 0.5;

/** The second of the cycle the night starts at, and the clock at its
 *  twilight's end, where the engine's night is whole. */
const nightStart = cycleSeconds - nightSeconds;
const nightWhole = readCycleClock(nightStart + twilightSeconds);

/** The clock a view draws a column's night at: past its twilight, so the
 *  day drains to a whole night from the bell while its wall rises with
 *  the sky still in view. The rules keep the column's own clock. */
function readColumnViewClock(clock: NightClock): NightClock {
    const second = clock.cycleSecond;
    return second >= nightStart && second < nightWhole.cycleSecond
        ? nightWhole
        : clock;
}

/** The clocks a view at `x`, `z` mixes: the world's, and the first bells'
 *  column that mixes in most near it. Each column's weight eases in over a
 *  few metres at its edge and a few seconds as its bell falls, and stands
 *  by how far its night's light stands past the world's, so a view
 *  crossing one column's edge sees no frame change at once. Where two
 *  columns overlap, the view draws one column's own state: the one of
 *  larger weight, the darker on a tie, and with `hold`, the one it showed
 *  until another outweighs it by `columnSwitchMargin`.
 *  ponytail: a page mixes one hour over the clock's (`setLightingHour`'s
 *  `mix`), so where two overlapping columns hand over, the view turns from
 *  one's state to the other's, at most the light of a just-rung column's
 *  night against a settled one, the two bells 11 minutes apart at most;
 *  Mixing several hours of light would remove the jump. One record, written in place each
 *  read; undefined where the world keeps no clock. `dusks`, where given,
 *  are the columns `readFirstDusks` read this frame, so many views share
 *  one walk of the sieges. */
export function readViewClocksAt(
    world: World,
    x: number,
    z: number,
    hold?: ViewColumnHold,
    dusks?: readonly FirstDusk[],
): ViewClocks | undefined {
    const worldClock = readNightClock(world);
    if (!worldClock) return undefined;
    viewClocks.world = worldClock;
    viewClocks.column = undefined;
    viewClocks.weight = 0;
    const worldNight = readLightNightShare(worldClock);
    let bestSiege: Entity | null = null;
    let held: { clock: NightClock; weight: number } | undefined;
    for (const column of dusks ?? readFirstDusks(world, columns)) {
        const edge =
            1 -
            smoothstep(
                measureLength(x - column.x, z - column.z),
                column.radius - columnEdgeMetres,
                column.radius + columnEdgeMetres,
            );
        //  The day drains over the arrival's beat: it holds a moment after
        //  the bell, then goes over about 5 s, the shortest fades the day
        //  cycle's survey found being Don't Starve's 4 to 8 s.
        const arrive = readArrival(column.arrivalSeconds).drain;
        const clock = readColumnViewClock(column.clock);
        const darker = smoothstep(
            readLightNightShare(clock) - worldNight,
            0,
            columnDarkerShare,
        );
        const weight = edge * arrive * darker * column.presence;
        if (weight <= 0) continue;
        //  A column on its way out holds no view, so the view hands over
        //  to a neighbour as their weights cross rather than at its end.
        if (hold && column.siege === hold.siege && column.presence === 1)
            held = { clock, weight };
        if (weight < viewClocks.weight) continue;
        if (
            weight === viewClocks.weight &&
            viewClocks.column &&
            readDarkerClock(viewClocks.column, clock) === viewClocks.column
        )
            continue;
        viewClocks.column = clock;
        viewClocks.weight = weight;
        bestSiege = column.siege;
    }
    if (held && held.weight >= viewClocks.weight - columnSwitchMargin) {
        viewClocks.column = held.clock;
        viewClocks.weight = held.weight;
    } else if (hold) hold.siege = bestSiege;
    viewClocks.sunDiscShare = readSunDiscShare(viewClocks.weight);
    return viewClocks;
}

/** `read` of the clocks a view mixes, the column's mixed over the
 *  world's by its weight. */
export function mixViewClocks(
    clocks: ViewClocks,
    read: (clock: NightClock) => number,
) {
    const own = read(clocks.world);
    if (!clocks.column || clocks.weight === 0) return own;
    return own + (read(clocks.column) - own) * clocks.weight;
}

/** A lamp's share of its night light where it stands at `x`, `z`, a
 *  column's mixed over the world's; whole where the world keeps no clock,
 *  as a scene that runs none draws its lamps. `dusks` as
 *  `readViewClocksAt` takes them. */
export function readLampShareAt(
    world: World,
    x: number,
    z: number,
    dusks?: readonly FirstDusk[],
) {
    const clocks = readViewClocksAt(world, x, z, undefined, dusks);
    return clocks ? mixViewClocks(clocks, readLampShare) : 1;
}

/** 0 at `from` or under, 1 at `to` or over, eased between. */
function smoothstep(value: number, from: number, to: number) {
    const along = Math.min(Math.max((value - from) / (to - from), 0), 1);
    return along * along * (3 - 2 * along);
}
