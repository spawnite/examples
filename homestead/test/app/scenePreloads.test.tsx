// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { arrowLoose1, hit1, pickup } from "@spawnite/assets/sounds";
import {
    characterVillagerBraid,
    characterVillagerBraidSanta,
    critterCow,
    monsterScarecrowBoss,
    monsterScarecrowRail,
    monsterSnapPea,
    monsterTrainingDummy,
    mountHorse,
    mountHorseCaptain,
    mountHorseFarmer,
    mountHorseScarecrow,
    mountHorseScarecrowMillpond,
} from "@spawnite/assets/sprites";
import { loadRapier } from "@spawnite/engine";
import { resetPageSave, resetPersistedStores } from "@spawnite/engine/testing";
import { app } from "../../src/app/app";
import { fightSounds } from "../../src/farm/fightSounds";
import { FarmMap } from "../../src/farm/maps";
import { defaultChoice, readOutfitLook } from "../../src/farm/outfits";
import { game } from "../../src/game";
import { harbourOpeningLooks } from "../../src/scenes/Harbour";
import { villageOpeningLooks } from "../../src/scenes/Village";
import { findLandOwner, findSavedLand } from "../farm/farmyard";

//  The app's first scene, which the engine chooses from the address, the
//  save or the start, starts its own map file and opening sheets and no
//  other map's. Each request is recorded where the game asks for it, at
//  import as well as at render, so a preload at a module's scope fails.

/** The map files and the sheet images the page asked to start. */
const requests = vi.hoisted(() => ({
    maps: [] as string[],
    sheets: [] as string[],
    looks: [] as { kind: string; seed: number }[],
    sounds: [] as { files: string[]; isAfterScreen: boolean }[],
    alone: true,
    /** What waits for the loading screen to go, which the test runs. */
    afterLift: [] as (() => void)[],
}));

vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        preloadMap: (name: string) => void requests.maps.push(name),
        preloadSound: (
            url: string | readonly string[],
            options?: { afterLoadingScreen?: boolean },
        ) =>
            void requests.sounds.push({
                files: [url].flat(),
                isAfterScreen: options?.afterLoadingScreen ?? false,
            }),
        runAfterLoadingScreen: (run: () => void) => {
            requests.afterLift.push(run);
            return () => undefined;
        },
        //  A room's page, as a town visitor's, plays with others.
        isPlayingAlone: () => requests.alone,
        //  Each view reads the engine's own; only the preload is recorded.
        useSpriteTexture: Object.assign(
            (...args: Parameters<typeof engine.useSpriteTexture>) =>
                engine.useSpriteTexture(...args),
            { preload: (image: string) => void requests.sheets.push(image) },
        ),
    };
});
vi.mock("@spawnite/engine/2d", async (importOriginal) =>
    (await import("../sheetStarts")).recordSheetStarts(
        await importOriginal(),
        requests.sheets,
    ),
);

vi.mock("../../src/kits/diorama-village", async (importOriginal) => {
    const kit =
        await importOriginal<typeof import("../../src/kits/diorama-village")>();
    return {
        ...kit,
        preloadAppearanceSheet: ((look) => {
            requests.looks.push(look);
            kit.preloadAppearanceSheet(look);
        }) as typeof kit.preloadAppearanceSheet,
    };
});

/** A stand-in for a map's scene, so no landscape asks for its own files. */
const stand = vi.hoisted(
    () => (name: string) =>
        function StandIn() {
            return name;
        },
);
vi.mock("../../src/scenes/Farm", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/scenes/Farm")>()),
    Farm: stand("farm"),
}));
vi.mock("../../src/scenes/Town", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/scenes/Town")>()),
    Town: stand("town"),
}));
vi.mock("../../src/scenes/Village", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/scenes/Village")>()),
    Village: stand("village"),
}));
vi.mock("../../src/scenes/Harbour", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/scenes/Harbour")>()),
    Harbour: stand("harbour"),
}));
vi.mock("../../src/scenes/Glade", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/scenes/Glade")>()),
    Glade: stand("glade"),
}));
vi.mock("../../src/scenes/Mine", () => ({ Mine: stand("mine") }));
vi.mock("../../src/scenes/MineInside", () => ({
    MineInside: stand("mine inside"),
}));

/** What the modules asked for as they loaded, before any render. */
const atImport = {
    maps: [...requests.maps],
    sheets: [...requests.sheets],
    looks: [...requests.looks],
    sounds: requests.sounds.flatMap(({ files }) => files),
};

/** Whether an image asked for is one of `files`. */
const oneOf =
    (...files: string[]) =>
    (image: string) =>
        files.includes(image);
const cowFile = oneOf(critterCow);
const horseFile = oneOf(
    mountHorse,
    mountHorseCaptain,
    mountHorseFarmer,
    mountHorseScarecrow,
    mountHorseScarecrowMillpond,
);
const marigoldFile = oneOf(characterVillagerBraid, characterVillagerBraidSanta);
/** Whether a look asked for is Marigold's, or a cow's. */
const marigold = (look: { kind: string; seed: number }) =>
    look.kind === "villager" && look.seed === 23;
const cow = (look: { kind: string }) => look.kind === "cow";
const farmer = (look: { kind: string }) => look.kind === "farmer";
const farmerLook = readOutfitLook(defaultChoice);
const dummyFile = oneOf(monsterTrainingDummy);
const snapPeaFile = oneOf(monsterSnapPea);
const bossFile = oneOf(monsterScarecrowBoss);
const longRailFile = oneOf(monsterScarecrowRail);

beforeAll(loadRapier);
beforeEach(() => {
    requests.maps.length = 0;
    requests.sheets.length = 0;
    requests.looks.length = 0;
    requests.sounds.length = 0;
    requests.afterLift.length = 0;
    requests.alone = true;
});
afterEach(async () => {
    cleanup();
    await resetPageSave();
    resetPersistedStores();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
});

/** Renders the app and lets its first scene's choice land. */
async function openApp() {
    const view = render(app);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
    return view;
}

it("starts no map and none of the farm's, the village's or the horse's sheets as the modules load", () => {
    expect(atImport.maps).toEqual([]);
    expect(atImport.looks.filter(farmer)).toEqual([]);
    expect(atImport.looks.filter(marigold)).toEqual([]);
    expect(atImport.looks.filter(cow)).toEqual([]);
    expect(atImport.sheets.filter(marigoldFile)).toEqual([]);
    expect(atImport.sheets.filter(cowFile)).toEqual([]);
    expect(atImport.sheets.filter(horseFile)).toEqual([]);
    expect(atImport.sheets.filter(dummyFile)).toEqual([]);
    expect(atImport.sheets.filter(snapPeaFile)).toEqual([]);
    expect(atImport.sheets.filter(bossFile)).toEqual([]);
    expect(atImport.sheets.filter(longRailFile)).toEqual([]);
    expect(atImport.sounds).toContain(pickup);
    expect(atImport.sounds).not.toContain(hit1);
    expect(atImport.sounds).not.toContain(arrowLoose1);
});

it("starts the glade's map and dummy and none of the farm's looks or enemies on a blank save", async () => {
    await openApp();
    expect(requests.maps).toEqual(["glade"]);
    expect(requests.sheets.some(dummyFile)).toBe(true);
    expect(requests.sheets.some(snapPeaFile)).toBe(false);
    expect(requests.sheets.some(bossFile)).toBe(false);
    expect(requests.looks.some(farmer)).toBe(false);
    expect(requests.looks.some(marigold)).toBe(false);
    expect(requests.looks.some(cow)).toBe(false);
});

it("starts the farm's map, its looks and its enemies in the glade, once its loading screen has gone", async () => {
    await openApp();
    expect(requests.sheets.some(longRailFile)).toBe(false);
    for (const run of requests.afterLift) run();
    //  The road north opens onto the farm, whose files now start ahead:
    //  the farm waits on them only when the player crosses before they land.
    expect(requests.maps).toEqual(["glade", "homestead"]);
    expect(requests.looks.some(marigold)).toBe(true);
    expect(requests.sheets.some(snapPeaFile)).toBe(true);
    expect(requests.sheets.some(bossFile)).toBe(true);
    expect(requests.sheets.some(longRailFile)).toBe(true);
    expect(requests.looks.some(farmer)).toBe(true);
});

it("starts the village's map and its opening looks at a ?scene=village address", async () => {
    //  A test's build reads the address as a profiled page does.
    window.history.replaceState({}, "", "/?scene=village&profile");
    await openApp();
    expect(requests.maps).toEqual(["village"]);
    expect(requests.looks).toEqual([farmerLook, ...villageOpeningLooks]);
});

it("starts the harbour's map and its greeter's and Perrin's looks at a ?scene=harbour address", async () => {
    window.history.replaceState({}, "", "/?scene=harbour&profile");
    await openApp();
    expect(requests.maps).toEqual(["harbour"]);
    expect(requests.looks).toEqual([farmerLook, ...harbourOpeningLooks]);
});

/** The preloads of the fight's sounds the page asked for. */
const readFightStarts = () =>
    requests.sounds.filter(({ files }) => files.includes(hit1));

/** Opens the page on a blank save, then again on that save standing on
 *  `map`, the glade and `map` stood on, as a returning player's page, and
 *  with the sword made where `hasSword`. */
async function resumeOn(map: FarmMap, { hasSword = false } = {}) {
    const first = await openApp();
    first.unmount();
    await resetPageSave();
    const key = `${game.name}-record`;
    const record: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    const owner = findLandOwner(record);
    if (!owner) throw new Error("the page's record keeps no land");
    const land = findSavedLand(owner.state);
    const [anyMap] = Object.values(land?.maps ?? {});
    const gladeLand = {
        ...anyMap,
        glade: { isAxePulled: true, felledOaks: 3, swordCrafts: 1 },
    };
    owner.state = {
        ...land,
        map,
        visited: [FarmMap.Glade, map],
        ...(hasSword && { maps: { [FarmMap.Glade]: gladeLand } }),
    };
    localStorage.setItem(key, JSON.stringify(record));
    requests.maps.length = 0;
    requests.sheets.length = 0;
    requests.looks.length = 0;
    requests.sounds.length = 0;

    await openApp();
}

it("starts only the village's map and its opening looks on a saved village resume", async () => {
    await resumeOn(FarmMap.Village);

    expect(requests.maps).toEqual(["village"]);
    expect(requests.looks).toEqual([farmerLook, ...villageOpeningLooks]);
}, 60_000);

it("starts the farm's map, Marigold's sheet and its enemies' on a saved farm resume", async () => {
    await resumeOn(FarmMap.Farm);

    expect(requests.maps).toEqual(["homestead"]);
    expect(requests.looks.some(marigold)).toBe(true);
    expect(requests.looks.some(cow)).toBe(false);
    //  The outfits tile shows the farmer's face from the first frame.
    expect(requests.looks.some(farmer)).toBe(true);
    expect(requests.sheets.some(snapPeaFile)).toBe(true);
    //  The scarecrow plays the glade's dummy's sheet.
    expect(requests.sheets.some(dummyFile)).toBe(true);
    expect(requests.sheets.some(bossFile)).toBe(true);
    expect(requests.sheets.some(longRailFile)).toBe(true);
}, 60_000);

it("starts the town's map and the farmer its players wear, not the farm's, on a town room's page", async () => {
    requests.alone = false;
    await openApp();
    expect(requests.maps).toEqual(["town"]);
    expect(requests.looks.some(farmer)).toBe(true);
    expect(requests.looks.some(marigold)).toBe(false);
});

it("starts the fight's sounds in a new farm's glade once its loading screen has gone, while the player gathers", async () => {
    await openApp();
    expect(readFightStarts()).toEqual([
        { files: [...fightSounds], isAfterScreen: true },
    ]);
});

it("holds a saved glade's loading screen for the fight's sounds, whose player may hold the wood already", async () => {
    await resumeOn(FarmMap.Glade);
    expect(requests.maps).toEqual(["glade"]);
    expect(readFightStarts()).toEqual([
        { files: [...fightSounds], isAfterScreen: false },
    ]);
}, 60_000);

it("holds a saved farm's loading screen for the fight's sounds once the sword is made", async () => {
    await resumeOn(FarmMap.Farm, { hasSword: true });
    expect(readFightStarts()).toEqual([
        { files: [...fightSounds], isAfterScreen: false },
    ]);
}, 60_000);
