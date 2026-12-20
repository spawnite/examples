import { vi } from "vitest";
import { readPageSeason } from "../src/christmas/calendar";

//  The tests' setup mocks the page's season to off before each test, so
//  no map, walk or route changes with the machine's date. A test asks for
//  the season by name, or reads it by the calendar as a player's page does.

/** Holds the season a map played alone wears for this test: on or off. */
export function holdSeason(isOn: boolean) {
    vi.mocked(readPageSeason).mockReturnValue(isOn);
}

/** Lets this test's page read its season by its address and its date, as
 *  a player's page does. */
export async function readSeasonByCalendar() {
    const calendar = await vi.importActual<
        typeof import("../src/christmas/calendar")
    >("../src/christmas/calendar");
    vi.mocked(readPageSeason).mockImplementation(calendar.readPageSeason);
}

/** A world clock out of the season, 1 July 2026 by the UTC calendar, in
 *  Unix seconds: the town's season follows its world's clock, which a
 *  test world and a test room start on 1 January 2000, in the season. */
export const outOfSeasonSeconds = Date.UTC(2026, 6, 1) / 1000;
