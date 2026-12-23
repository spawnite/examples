import { vi } from "vitest";
import * as calendar from "../src/christmas/calendar";

//  The tests' setup holds the page's season off before each test, so
//  no map, walk or route changes with the machine's date. A test asks for
//  the season by name, or reads it by the calendar as a player's page does.

/** Holds the season a map played alone wears for this test: on or off. */
export function holdSeason(isOn: boolean) {
    vi.spyOn(calendar, "readPageSeason").mockReturnValue(isOn);
}

/** Lets this test's page read its season by its address and its date, as
 *  a player's page does. */
export function readSeasonByCalendar() {
    vi.mocked(calendar.readPageSeason).mockRestore();
}

/** A world clock out of the season, 1 July 2026 by the UTC calendar, in
 *  Unix seconds: the town's season follows its world's clock, which a
 *  test world and a test room start on 1 January 2000, in the season. */
export const outOfSeasonSeconds = Date.UTC(2026, 6, 1) / 1000;
