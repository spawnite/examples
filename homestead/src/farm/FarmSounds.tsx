import { edgeWind, rainLoop } from "@spawnite/assets/sounds";
import { useEvent, useWorld, useWorldRead } from "@spawnite/engine";
import { readGameSeconds, readSecondsSince } from "@spawnite/engine/core";
import { rainWeather, snowWeather } from "@spawnite/engine/weather";
import { useState } from "react";
import dayBed from "../assets/farm-day-bed.mp3?url";
import dayMusic from "../assets/farm-day-music.mp3?url";
import nightBed from "../assets/farm-night-bed.mp3?url";
import nightMusic from "../assets/farm-night-music.mp3?url";
import {
    DayHalf,
    DaySounds,
    SleepPhase,
    SleepTrait,
    sleepBeats,
} from "../kits/diorama-village";
import { barnRules } from "./barn";
import { isCelebrating } from "./guide";
import { ItemsSoldEvent, tradeRules } from "./plot";
import { ShipLoadedEvent } from "./quay";

//  Stardew Valley plays a season's track through the morning and gives the
//  evening to crickets, and its rain takes over from the music; Animal
//  Crossing plays a track for each hour, a rain variant in the rain. The
//  farm keeps a day track and a night track, crossing over dusk and dawn,
//  and plays its music on under the rain and the snow, whose beds take over
//  the birds, as Stardew Valley's winter farm drops its birdsong.

/** The farm's tracks, each at a level that sits under the beds'. */
export const farmMusic = {
    [DayHalf.Day]: { url: dayMusic, volume: 0.35 },
    [DayHalf.Night]: { url: nightMusic, volume: 0.6 },
};

/** The farm's day is 20 minutes, so a clock hour is 50 s: each crossing
 *  takes a minute from dusk and from dawn. A track starts or falls with a
 *  sleep over the screen's fall and dark. */
export const farmMusicFades = {
    crossingHours: 1.2,
    musicFadeSeconds: sleepBeats.fallSeconds + sleepBeats.darkSeconds,
};

/** Birds and a light wind by day, crickets and the wind by night. */
export const farmBeds = {
    [DayHalf.Day]: { url: dayBed },
    [DayHalf.Night]: { url: nightBed },
};

/** Rain on the ground while it rains, and a wind with no birds while it
 *  snows. */
const weatherBeds = {
    [rainWeather.name]: { url: rainLoop },
    [snowWeather.name]: { url: edgeWind },
};

/** The music's level under a sale's coins and the finish's cheer, about
 *  9 dB down; the seconds a sale holds it, from the press until the last
 *  coin lands; and the seconds it glides down and back up. */
export const musicDuck = {
    level: 0.35,
    saleSeconds: tradeRules.coinSeconds + 1.5,
    glideSeconds: 0.4,
};

/** What `FarmSounds` takes. */
export interface FarmSoundsProps {
    /** The hour the scene's map shows, as `mapShownHours` gives it, or
     *  undefined for the farm's clock. */
    hour?: number;
}

/** The farm's music and beds on its clock, or the hour the scene's map
 *  shows, and its weather, its music dipped under a sale's coins and the
 *  finish's moment and falling with a sleep's screen: mounted once, in
 *  the scene. */
export function FarmSounds({ hour }: FarmSoundsProps) {
    const world = useWorld();
    // ponytail: any sale ducks, which suits a farm played alone; in a room
    // only the page's own character's coins shower.
    const [soldAt, setSoldAt] = useState<number | null>(null);
    useEvent(ItemsSoldEvent, () => setSoldAt(readGameSeconds(world)));
    useEvent(ShipLoadedEvent, () => setSoldAt(readGameSeconds(world)));
    const isDucked = useWorldRead(
        () =>
            isCelebrating(world) ||
            (soldAt !== null &&
                readSecondsSince(world, soldAt) < musicDuck.saleSeconds),
    );
    const isAsleep = useWorldRead(
        () => world.get(SleepTrait)?.phase === SleepPhase.FallingAsleep,
    );
    return (
        <DaySounds
            hour={hour}
            duskHour={barnRules.duskHour}
            dawnHour={barnRules.dawnHour}
            {...farmMusicFades}
            music={farmMusic}
            beds={farmBeds}
            weatherBeds={weatherBeds}
            musicVolume={isDucked ? musicDuck.level : 1}
            musicVolumeSeconds={musicDuck.glideSeconds}
            isMusicSilent={isAsleep}
        />
    );
}
