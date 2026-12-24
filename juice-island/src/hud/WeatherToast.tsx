import {
    Panel,
    Slot,
    Text,
    useWorld,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import { useEffect, useRef, useState } from "react";
import {
    findWindowOn,
    nameFruit,
    Weather,
    weathers,
    type WeatherWindow,
} from "../weather/weather";
import type { Fruit } from "../land/layout";
import { toastSeconds } from "./useFreshLogLines";
import { IslandPicture } from "./IslandPicture";

//  A toast as a weather window opens, naming what it does, beside the
//  log's toasts: the weather is no one's act, so the log keeps no line
//  of it.

/** The window on now as an id a read compares, or "" for none. */
function readWindowId(world: World) {
    const window = findWindowOn(world);
    return window ? `${window.weather}:${window.startsAtSeconds}` : "";
}

/** The window the toast names, with its hot fruit. */
type ShownWindow = WeatherWindow & { hotFruit: Fruit | null };

function describeWindow({ weather, hotFruit }: ShownWindow) {
    return weather === Weather.Rain
        ? `Rain! Trees grow at ${weathers.rain.multiplier}× speed`
        : hotFruit
          ? `Heat! ${nameFruit(hotFruit)} juice pays ${weathers.heat.multiplier}×`
          : "Hot afternoon!";
}

export function WeatherToast() {
    const world = useWorld();
    const windowId = useWorldRead(readWindowId);
    //  The window the player found, so one already on shows nothing.
    const seenRef = useRef<string | null>(null);
    const [shown, setShown] = useState<ShownWindow | null>(null);
    useEffect(() => {
        const seen = seenRef.current;
        seenRef.current = windowId;
        if (seen === null || !windowId || windowId === seen) return;
        setShown(findWindowOn(world));
        const timer = setTimeout(() => setShown(null), toastSeconds * 1000);
        return () => clearTimeout(timer);
    }, [windowId, world]);
    if (!shown) return null;
    return (
        <Panel
            slot={Slot.Top}
            order={6}
            className="island-hud pointer-events-none items-center"
        >
            <Text
                as="output"
                className="island-parchment island-ink flex items-center text-balance max-w-[90vw] gap-1.5 px-2 py-0.5 text-[0.95em]"
            >
                <IslandPicture
                    picture={
                        shown.weather === Weather.Rain
                            ? "weather-rain"
                            : "weather-heat"
                    }
                    label=""
                    className="size-[1.8em] shrink-0"
                />
                {describeWindow(shown)}
            </Text>
        </Panel>
    );
}
