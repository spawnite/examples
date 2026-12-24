import { readFileSync } from "node:fs";
import { join as joinPath } from "node:path";
import { describe, expect, it } from "vitest";
import {
    readEachSaveRecords,
    writeEachSaveRecords,
} from "@spawnite/engine/testing";
import { game } from "../../src/tapGame";
import { checkpoint, openIsland } from "../island";

//  Each save whose lists were plain arrays at its last published version
//  steps to the next version, cutting each stored list to its most. The
//  steps are read from the game's own worldSaves, and a record longer
//  than its most loads through the game from the fixture saved before
//  the lists moved to list fields.

const saves = [
    { name: "log", version: 2, mosts: { entries: 50 } },
    { name: "contributions", version: 3, mosts: { crew: 256 } },
    { name: "boat", version: 4, mosts: { asks: 7, loaded: 7, loose: 7 } },
    { name: "bottleBook", version: 2, mosts: { filled: 9, awarded: 3 } },
    { name: "pavilion", version: 2, mosts: { delivered: 2 } },
    { name: "dockBoard", version: 2, mosts: { places: 3, earned: 5 } },
    {
        name: "trail",
        version: 2,
        mosts: { tides: 2, searched: 6, found: 5, journal: 6 },
    },
    { name: "festival", version: 2, mosts: { labels: 4, pennants: 4 } },
] as const;

const fixture = JSON.parse(
    readFileSync(
        joinPath(import.meta.dirname, "../fixtures/island-before-lists.json"),
        "utf8",
    ),
) as { world: { each: { versions: Record<string, number> } } };
const stored = readEachSaveRecords(fixture.world.each);

/** The fixture's record that holds `key`'s part, by its id, and a copy
 *  of the part. */
function findStored(key: string) {
    for (const [id, record] of Object.entries(stored)) {
        const part = record?.parts?.[key];
        if (record && part)
            return { id, record, part: structuredClone(part) } as const;
    }
    throw new Error(`The fixture holds no ${key} record.`);
}

/** `item` told apart by `at`: each number raised by it, and each string
 *  suffixed with it. */
function vary(item: unknown, at: number): unknown {
    if (typeof item === "number") return item + at;
    if (typeof item === "string") return `${item}-${at}`;
    return Object.fromEntries(
        Object.entries(item as object).map(([field, value]) => [
            field,
            typeof value === "number" ? value + at : value,
        ]),
    );
}

/** A list `most + 2` long: the stored items, then their last, each told
 *  apart, so a cut that keeps the wrong end or order fails. */
function lengthen(items: readonly unknown[], most: number) {
    return Array.from({ length: most + 2 }, (_, at) =>
        at < items.length ? items[at] : vary(items.at(-1), at),
    );
}

describe.each(saves)("the $name save", ({ name, version, mosts }) => {
    const key = `game.${name}`;
    const save = game.worldSaves[name];
    const step = save.migrations?.[version];

    it(`steps to version ${version}`, () => {
        //  A later step, such as the log's rename of a hire, may follow.
        expect(save.version).toBeGreaterThanOrEqual(version);
        expect(step).toBeTypeOf("function");
    });

    it("keeps a stored list within its most whole, and leaves the stored record as it was", () => {
        const { part } = findStored(key);
        const before = structuredClone(part);

        expect(step!(part)).toEqual(before);
        expect(part).toEqual(before);
    });

    it("leaves out a list a record stored before the field existed", () => {
        expect(step!({ other: 1 })).toEqual({ other: 1 });
    });

    it.each(Object.entries(mosts))(
        "cuts a stored %s longer than its most where the record lacks the save's other lists, and leaves the stored record as it was",
        (field, most) => {
            const items = Array.from({ length: most + 2 }, (_, at) => at);
            const saved = { [field]: items };
            const before = structuredClone(saved);

            expect(step!(saved)).toEqual({
                [field]:
                    name === "log" ? items.slice(-most) : items.slice(0, most),
            });
            expect(saved).toEqual(before);
        },
    );

    /** Loads the fixture's record of this save at its old version with
     *  `lists` in place of its lists, the others left out where `lists`
     *  gives them `undefined`, and returns the part the next checkpoint
     *  writes and that checkpoint's version of the save. */
    async function loadStored(lists: Record<string, unknown[] | undefined>) {
        const { id, record, part } = findStored(key);
        const each = writeEachSaveRecords(game, {
            saves: { [key]: { version: fixture.world.each.versions[key] } },
            records: {
                [id]: { ...record, parts: { [key]: { ...part, ...lists } } },
            },
        });
        const island = await openIsland({
            ...fixture,
            world: { ...fixture.world, each },
        });
        const saved = (checkpoint(island) as typeof fixture).world.each;
        return {
            part,
            kept: readEachSaveRecords(saved)[id]!.parts[key],
            version: saved.versions[key],
        };
    }

    /** `items` cut to `most` from the end this save keeps. */
    const cut = (items: readonly unknown[], most: number) =>
        name === "log" ? items.slice(-most) : items.slice(0, most);

    it("loads a stored record whose lists are longer than their most, cut to each most, and saves it at the new version", async () => {
        const { part: stored } = findStored(key);
        const longer = Object.fromEntries(
            Object.entries(mosts).map(([field, most]) => [
                field,
                lengthen(stored[field] as unknown[], most),
            ]),
        );

        const { part, kept, version: at } = await loadStored(longer);

        expect(at).toBe(save.version);
        for (const [field, most] of Object.entries(mosts))
            expect(kept[field]).toEqual(cut(longer[field], most));
        for (const [field, value] of Object.entries(part))
            if (!(field in mosts)) expect(kept[field]).toEqual(value);
    });

    it.each(Object.entries(mosts))(
        "loads a stored %s longer than its most from a record that lacks the save's other lists, cut to its most, the others as the spawn gives them",
        async (field, most) => {
            const { part: stored } = findStored(key);
            const longer = lengthen(stored[field] as unknown[], most);

            const { kept } = await loadStored({
                ...Object.fromEntries(
                    Object.keys(mosts).map((other) => [other, undefined]),
                ),
                [field]: longer,
            });

            expect(kept[field]).toEqual(cut(longer, most));
            for (const other of Object.keys(mosts))
                if (other !== field) expect(kept[other]).toEqual([]);
        },
    );
});
