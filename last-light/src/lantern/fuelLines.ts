import { formatTankHours } from "./feedBeat";
import { FuelWarning, readTankSeconds, type LanternLight } from "./lantern";

//  What the lantern's window and the group's window say of a lantern's
//  fuel: its end, each warning with the hours left (N14-03), the dark,
//  and the line a member reads before leaving (R3-3). Words alone, so both windows and a test read the same.

/** What a crowded valley may do to an away home's land. One string in
 *  one place: the rule behind it may still change its words. */
export const crowdedValleyLine =
    "A crowded valley may take the land sooner, and everything travels with the lantern.";

/** The fuel a line reads. */
type FuelLight = Pick<
    LanternLight,
    "level" | "isLit" | "warning" | "fuelSeconds"
>;

/** The moment `emptyAtSeconds` as a player reads it, in the player's own
 *  time: the day and the hour. */
export function formatLightEnd(emptyAtSeconds: number) {
    return new Date(emptyAtSeconds * 1000).toLocaleString(undefined, {
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
    });
}

/** `seconds` of fuel as a warning reads them: minutes under an hour, and
 *  hours to a tenth above, each rounded up. */
export function formatFuelLeft(seconds: number) {
    if (seconds < 3_600) return `${Math.max(Math.ceil(seconds / 60), 1)} min`;
    return `${Math.ceil(seconds / 360) / 10} h`;
}

/** What the feed line reads of a tank: the embers that fill it, those a
 *  press may feed, whether its night is called, and whether the window is
 *  a helper's, who feeds none. */
export interface FeedState {
    fill: number;
    canFeed: number;
    isNightCalled: boolean;
    isHelper: boolean;
}

/** Why no empty cell of the window's strip takes a press now, or null
 *  where one does or none is empty. */
export function readFeedLine({
    fill,
    canFeed,
    isNightCalled,
    isHelper,
}: FeedState): string | null {
    if (fill <= 0) return null;
    if (isHelper) return "Only the home feeds it";
    if (isNightCalled) return "Feed it once the night ends";
    if (canFeed <= 0) return "No embers to feed it";
    return null;
}

/** The fuel row of `light`, whose tank runs dry at `emptyAtSeconds`. */
export function readFuelLine(light: FuelLight, emptyAtSeconds: number) {
    if (!light.isLit)
        return "Dark: no ward, no bell and no healing until it is fed embers, or packed to plant again.";
    const until = `Fuel until ${formatLightEnd(emptyAtSeconds)}`;
    if (light.warning === FuelWarning.None)
        return `${until}, ${formatTankHours(light.fuelSeconds, readTankSeconds(light.level))}.`;
    return `${until}, ${formatFuelLeft(light.fuelSeconds)} left: low, feed it embers.`;
}

/** The line a member reads before leaving the world: the hour the light
 *  lasts to, and what a crowded valley may do. */
export function readLeavingLine(emptyAtSeconds: number) {
    return `Away, the light lasts until ${formatLightEnd(emptyAtSeconds)}. ${crowdedValleyLine}`;
}
