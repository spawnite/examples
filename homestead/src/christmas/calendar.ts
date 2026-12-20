//  Stardew Valley and Animal Crossing dress their towns by the calendar
//  with nothing for the player to switch on, and so does this: the
//  player's own date, read as the page opens and saved nowhere. This file
//  imports no engine, so the tests' setup can hold the page's season.

/** Whether `date`, by its local calendar, falls from the first of
 *  December to Twelfth Night, the sixth of January. */
export function isChristmasSeason(date: Date) {
    return isSeasonDay(date.getMonth(), date.getDate());
}

/** Whether `unixSeconds`, by the UTC calendar, falls in the season. */
export function isChristmasSeasonAt(unixSeconds: number) {
    const date = new Date(unixSeconds * 1000);
    return isSeasonDay(date.getUTCMonth(), date.getUTCDate());
}

/** Whether a month, counted from 0, and its day fall in the season. */
const isSeasonDay = (month: number, day: number) =>
    month === 11 || (month === 0 && day <= 6);

/** The season an address holds at any date, `christmas=on` or
 *  `christmas=off`, as a profile's two runs compare it, or null. Only a
 *  dev build or a `?profile` page reads it, as the engine reads its own
 *  tool terms, so a player's link never changes the season. */
export function readAddressSeason(search: string, isDevBuild: boolean) {
    const query = new URLSearchParams(search);
    if (!isDevBuild && !query.has("profile")) return null;
    const term = query.get("christmas");
    return term === "on" ? true : term === "off" ? false : null;
}

/** The season as the page's address says, else by its date now. */
export const readPageSeason = () =>
    readAddressSeason(globalThis.location?.search ?? "", import.meta.env.DEV) ??
    isChristmasSeason(new Date());
