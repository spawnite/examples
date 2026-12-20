/** The hour a scene with painted hours opens at, as `readSceneTime` reads it. */
export enum SceneTime {
    Day = "day",
    Dusk = "dusk",
    Night = "night",
}

/** A setting a scene opens with, as `readSceneSetting` finds it. */
export interface SceneSetting {
    value: string;
    /** As it was written, `?time=night` or `SCENE_TIME=night`, for a
     *  refusal to name. */
    name: string;
    /** Whether the page's address named it, not the environment. */
    isAddress: boolean;
}

/** A setting a scene opens with: the page's address parameter `query`, or,
 *  with no address, as in a room or a simulate, the environment's `env`,
 *  which `spawnite play start --room-env` sets for a room. Undefined where
 *  neither names it. */
export function readSceneSetting(
    query: string,
    env: string,
): SceneSetting | undefined {
    //  A room's test can stand a window with no address, as for its audio.
    if (typeof window === "undefined" || window.location === undefined) {
        const value =
            typeof process === "undefined" ? undefined : process.env[env];
        return value === undefined
            ? undefined
            : { value, name: `${env}=${value}`, isAddress: false };
    }
    const value = new URLSearchParams(window.location.search).get(query);
    return value === null
        ? undefined
        : { value, name: `?${query}=${value}`, isAddress: true };
}

/** The hour a scene opens at, day where none is named: the page's
 *  `?time=`, or a room's `SCENE_TIME`. A page in a room reads no hour of
 *  its own: it mounts the night the room streams. An hour the scene does
 *  not draw is refused with the ones it does, so a mistyped shot never
 *  draws the day in its place. */
export function readSceneTime(scene: string): SceneTime {
    const asked = readSceneSetting("time", "SCENE_TIME");
    if (asked === undefined) return SceneTime.Day;
    const hours = Object.values(SceneTime) as string[];
    if (!hours.includes(asked.value))
        throw new Error(
            `${scene}: ${asked.name} is no hour the scene draws; use ${hours.join(", ")}.`,
        );
    return asked.value as SceneTime;
}

/** Refuses a room page's `?time=` or `?dark=`: the address reaches the page
 *  alone, and the room opens the hour, so an hour asked and not drawn would
 *  read as a fault of the look. On a dev page, and on a built one opened
 *  with `?profile`, so a profile never measures the wrong hour; a player's
 *  built page keeps the room's. The page throws, never the room process. */
export function requireRoomHourUnasked() {
    const asked =
        readSceneSetting("time", "SCENE_TIME") ??
        readSceneSetting("dark", "SCENE_DARK");
    if (!asked) return;
    const isProfile =
        typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).has("profile");
    if (import.meta.env.DEV || isProfile)
        throw new Error(
            `forest-edge: ${asked.name} reaches the page alone, and the room opens the scene's hour: start the room on SCENE_TIME or SCENE_DARK, such as spawnite play start --room-env SCENE_TIME=night --room-env SCENE_DARK=deep.`,
        );
}
