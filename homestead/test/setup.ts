import { lendSystemRecords } from "@spawnite/engine/testing";
import { beforeEach, vi } from "vitest";
import { holdSeason } from "./seasonHold";

//  Every world a test makes lends its systems' records, as `spawnite play`'s
//  room does, so a rule that uses a record after removing its trait throws
//  here rather than finishing on the old value, as a published room does.
lendSystemRecords();

//  The Christmas season stands solid pines and presents and bends routes,
//  so a test that read the machine's date would change its world each
//  December. Every test plays out of the season unless it asks, as
//  `seasonHold.ts` says.
vi.mock("../src/christmas/calendar", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../src/christmas/calendar")>()),
    readPageSeason: vi.fn(),
}));
beforeEach(() => {
    holdSeason(false);
});
