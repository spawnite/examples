import {
    AmbienceZone,
    Sound,
    useWorldRead,
    type AmbienceZoneSettings,
    type SoundProps,
} from "@spawnite/engine";
import { findTimeOfDay } from "@spawnite/engine/core";
import { useWeatherName } from "@spawnite/engine/weather";

//  Stardew Valley plays its day music from the morning, gives the evening
//  to crickets and wind, and lays rain over both; Animal Crossing changes
//  its track each hour and keeps a rain variant of each. No engine names
//  this clock-driven mix: Unity's mixer snapshots and Unreal's sound
//  classes set levels a script moves, Unreal's MetaSounds build a graph,
//  and Godot's AudioStreamPlayer, Roblox's SoundGroup and PlayCanvas's
//  sound slots play and mix what a script picks. So the kit names it for
//  what it plays, and takes each track's and bed's options as the engine's
//  Sound and AmbienceZone take them.

/** The two halves of a day the music and the beds follow. */
export enum DayHalf {
    Day = "day",
    Night = "night",
}

/** The hours of the day clock the night starts and ends at. */
export interface NightHours {
    duskHour: number;
    dawnHour: number;
}

const readClockHours = (hours: number) => ((hours % 24) + 24) % 24;

/** The hours since dusk at `hour`, and the night's length, on a clock
 *  that wraps at 24 whether or not the night crosses midnight. */
const readNight = (hour: number, { duskHour, dawnHour }: NightHours) => ({
    sinceDusk: readClockHours(hour - duskHour),
    nightHours: readClockHours(dawnHour - duskHour),
});

/** The half of the day `hour` stands in: the night from dusk up to dawn. */
export function readDayHalf(hour: number, hours: NightHours) {
    const { sinceDusk, nightHours } = readNight(hour, hours);
    return sinceDusk < nightHours ? DayHalf.Night : DayHalf.Day;
}

/** How far the night's track has crossed in at `hour`, 0 to 1: rising
 *  over the `crossingHours` from dusk, and falling over those from dawn,
 *  or cutting at each with none. A crossing runs inside its half, so it
 *  is at most the shorter half's hours. */
export function readNightShare(
    hour: number,
    hours: NightHours,
    crossingHours: number,
) {
    const { sinceDusk, nightHours } = readNight(hour, hours);
    const longest = Math.min(nightHours, 24 - nightHours);
    //  Checked here: the range hangs on the dusk and dawn the game passes,
    //  which no number type can hold.
    if (!(crossingHours >= 0 && crossingHours <= longest)) {
        throw new RangeError(
            `DaySounds: crossingHours ${crossingHours} is outside 0 to ${longest}, the shorter half's hours between dusk ${hours.duskHour} and dawn ${hours.dawnHour}.`,
        );
    }
    const isNight = sinceDusk < nightHours;
    if (crossingHours === 0) return isNight ? 1 : 0;
    if (isNight) return Math.min(1, sinceDusk / crossingHours);
    return Math.max(0, 1 - (sinceDusk - nightHours) / crossingHours);
}

/** A half's track: a looping file on the music bus and its level. */
export type DayTrackOptions = Pick<SoundProps, "url" | "volume">;

/** A bed: a looping file heard everywhere, with the options an
 *  `AmbienceZone` takes, its level and its fades among them. */
export type DayBedOptions = Omit<AmbienceZoneSettings, "priority">;

/** What `DaySounds` takes. */
export interface DaySoundsProps extends NightHours {
    /** The hour the sounds stand at in place of the clock's, such as the
     *  hour a map draws with `setLightingHour`, so the sounds follow the
     *  light shown. Left out, the world's clock.
     *  @defaultValue the clock's hour */
    hour?: number;
    /** Hours of the day clock each crossing takes, from dusk and from
     *  dawn: the incoming track rises as the outgoing falls, at equal
     *  power, wherever the clock stands, a load or a jump included.
     *  @defaultValue `1` */
    crossingHours?: number;
    /** Each half's track. */
    music: Readonly<Record<DayHalf, DayTrackOptions>>;
    /** Each half's bed, on the effects bus unless it names another. */
    beds: Readonly<Record<DayHalf, DayBedOptions>>;
    /** Beds that take over from the half's while the weather of their
     *  preset's name holds, such as `{ rain: { url: rainLoop } }`. */
    weatherBeds?: Readonly<Partial<Record<string, DayBedOptions>>>;
    /** The music's level under the player's music volume, such as a dip
     *  under a moment's sting.
     *  @defaultValue `1` */
    musicVolume?: number;
    /** Seconds a change of the music's level takes: a dip, and each step
     *  of a crossing.
     *  @defaultValue `0.5` */
    musicVolumeSeconds?: number;
    /** Seconds a track takes to rise as it starts, such as on a load or a
     *  wake, and to fall as `isMusicSilent` silences it.
     *  @defaultValue `2` */
    musicFadeSeconds?: number;
    /** Whether the music falls silent, such as through a sleep's dark. The
     *  bed plays on, and the tracks start again from their tops.
     *  @defaultValue `false` */
    isMusicSilent?: boolean;
    /** Seconds a bed takes to rise as it takes over, and to fall as it
     *  gives way, unless the bed names its own.
     *  @defaultValue `4` */
    bedFadeSeconds?: number;
}

/** The share of the crossing a page reads, in hundredths, so it draws
 *  again about a hundred times a crossing. */
const shareSteps = 100;

/** A day's music and ambience on the world's day clock, or the hour it
 *  is handed, and weather: the day's track and bed by day, the night's by
 *  night, the tracks crossing over dusk and dawn, and a weather's bed over
 *  the half's while it holds. Silent where it has no hour. */
export function DaySounds({
    hour: shownHour,
    duskHour,
    dawnHour,
    crossingHours = 1,
    music,
    beds,
    weatherBeds,
    musicVolume = 1,
    musicVolumeSeconds = 0.5,
    musicFadeSeconds = 2,
    isMusicSilent = false,
    bedFadeSeconds = 4,
}: DaySoundsProps) {
    const hours = { duskHour, dawnHour };
    const mix = useWorldRead((world) => {
        const hour = shownHour ?? findTimeOfDay(world);
        if (hour === undefined) return null;
        return {
            share:
                Math.round(
                    readNightShare(hour, hours, crossingHours) * shareSteps,
                ) / shareSteps,
            half: readDayHalf(hour, hours),
        };
    });
    const weather = useWeatherName();
    if (mix === null) return null;
    const { share, half } = mix;
    const bed = (weather !== null && weatherBeds?.[weather]) || beds[half];
    //  A track sounds while its share of the crossing is above none.
    const gains = {
        [DayHalf.Day]: share < 1 ? Math.cos((share * Math.PI) / 2) : 0,
        [DayHalf.Night]: share > 0 ? Math.sin((share * Math.PI) / 2) : 0,
    };
    return (
        <>
            {!isMusicSilent &&
                Object.values(DayHalf).map(
                    (each) =>
                        gains[each] > 0 && (
                            <Sound
                                key={each}
                                url={music[each].url}
                                loop
                                bus="music"
                                volume={
                                    gains[each] *
                                    (music[each].volume ?? 1) *
                                    musicVolume
                                }
                                volumeSeconds={musicVolumeSeconds}
                                fadeInSeconds={musicFadeSeconds}
                                fadeOutSeconds={musicFadeSeconds}
                            />
                        ),
                )}
            {/*  One bed at a time: the one giving way falls as it
                 unmounts while the next rises. */}
            <AmbienceZone
                key={bed.url}
                global
                fadeInSeconds={bedFadeSeconds}
                fadeOutSeconds={bedFadeSeconds}
                {...bed}
            />
        </>
    );
}
