import { Html } from "@react-three/drei";
import { rainLoop } from "@spawnite/assets/sounds";
import { readTrait, Sound, useWorldRead, type World } from "@spawnite/engine";
import { SocketTrait } from "../juice/stations";
import { IslandPicture } from "../hud/IslandPicture";
import { isInZone, plateau, plots, sockets } from "../land/layout";
import { findWindowOn, Weather, weathers } from "../weather/weather";

//  The weather in the scene: a raindrop badge over each plot whose trees the rain speeds,
//  and the rain's loop. The engine's weather draws the rain itself.

/** Metres above a plot's ground its badge stands, over its trees. */
const badgeHeight = 5;

function readWeatherOn(world: World) {
    return findWindowOn(world)?.weather ?? Weather.Calm;
}

/** The plot each socket stands in, by its spot. */
const socketPlots = sockets.map(({ spot: [x, z] }) =>
    plots.findIndex((plot) => isInZone(plot, x, z)),
);

/** The plots that hold a planted tree. */
function readPlantedPlots(world: World) {
    const planted = new Set<number>();
    for (const entity of world.query(SocketTrait)) {
        const socket = readTrait(entity, SocketTrait);
        if (socket?.planted) planted.add(socketPlots[socket.socket]);
    }
    return [...planted].sort((a, b) => a - b);
}

export function IslandWeather() {
    const weather = useWorldRead(readWeatherOn);
    return (
        <>
            {weather === Weather.Rain && <PlotRainBadges />}
            <WeatherSound weather={weather} />
        </>
    );
}

/** A loop and its volume: what a sound plays under the chain's. */
interface Loop {
    url: string;
    volume: number;
}

/** Each window's loop: rain on the ground. A hot afternoon plays none:
 *  its cicadas read as a jungle. */
const weatherLoops: Record<Weather, Loop | null> = {
    [Weather.Calm]: null,
    [Weather.Rain]: { url: rainLoop, volume: 0.2 },
    [Weather.Heat]: null,
};

/** Seconds a window's loop takes to fade in or out. */
const loopFadeSeconds = 3;

interface WeatherSoundProps {
    weather: Weather;
}

/** The loop of the window on now, heard everywhere, fading in as the
 *  window opens and out as it closes. */
function WeatherSound({ weather }: WeatherSoundProps) {
    const loop = weatherLoops[weather];
    if (!loop) return null;
    return (
        <Sound
            url={loop.url}
            loop
            volume={loop.volume}
            fadeInSeconds={loopFadeSeconds}
            fadeOutSeconds={loopFadeSeconds}
        />
    );
}

function PlotRainBadges() {
    const planted = useWorldRead(readPlantedPlots);
    return planted.map((plot) => {
        const { centre } = plots[plot];
        return (
            <Html
                style={{ pointerEvents: "none" }}
                key={plot}
                position={[centre[0], plateau + badgeHeight, centre[1]]}
                center
                zIndexRange={[10, 0]}
            >
                <IslandPicture
                    picture="weather-rain"
                    label={`Rain: these trees grow ${weathers.rain.multiplier} times as fast`}
                    className="island-bob size-[2.75em] max-w-none"
                />
            </Html>
        );
    });
}
