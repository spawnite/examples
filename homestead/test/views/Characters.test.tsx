// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useFrame } from "@react-three/fiber";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import {
    addOrSetTrait,
    holdInput,
    ProductOwnership,
    readRefusalNotice,
    requireAuthority,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { setOwnedProductsForTest } from "@spawnite/engine/testing";
import { beforeAll, expect, onTestFinished, vi } from "vitest";
import { farmerSpeeds } from "../../src/farm/farmer";
import {
    horseArrivalSeconds,
    horses,
    isMounted,
    MountTrait,
} from "../../src/farm/horse.plugin";
import {
    defaultChoice,
    outfits,
    requireRiddenOutfitSheet,
} from "../../src/farm/outfits";
import { AppearanceTrait } from "../../src/kits/diorama-village";
import { CharacterPreset } from "../../src/kits/diorama-village/characters";
import { CharacterView, saddleFailedLine } from "../../src/views/Characters";
import { it, openFarm, readPosition } from "../farm/farmyard";
import { untilCommitted } from "../runInAct";

//  The first mount on a cold page: the saddle's sheet still loading as the
//  canter ends, the farmer on foot and the horse beside him stay drawn.

/** How many frames each part of the character's view drew. */
const drawnFrames = vi.hoisted(() => ({ farmer: 0, horse: 0, rider: 0 }));

/** The sheet the ridden sprite last drew. */
const riderSheet = vi.hoisted(() => ({ current: undefined as unknown }));

/** The images whose file the test lands itself. */
const heldBackImages = vi.hoisted(() => new Set<unknown>());

/** The load a read of a held-back image waits on, and what lands it. */
const heldBackLoad = vi.hoisted(() => {
    const load = {
        isLanded: false,
        landing: Promise.resolve(),
        land: () => undefined as void,
    };
    load.landing = new Promise<void>((resolve) => {
        load.land = () => {
            load.isLanded = true;
            resolve();
        };
    });
    return load;
});

/** The held-back file's loads, as the engine's cache keeps them: whether
 *  the next load fails as a 503 does, how many loads ran, and whether the
 *  last failed, which every render reads until a preload loads it again. */
const fileLoads = vi.hoisted(() => ({
    isFailing: false,
    count: 0,
    last: undefined as "failed" | "loaded" | undefined,
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const loadFile = () => {
        fileLoads.count += 1;
        fileLoads.last = fileLoads.isFailing ? "failed" : "loaded";
    };
    const read = (...args: Parameters<typeof engine.useSpriteTexture>) => {
        if (!heldBackImages.has(args[0]))
            return engine.useSpriteTexture(...args);
        if (!heldBackLoad.isLanded) throw heldBackLoad.landing;
        if (!fileLoads.last) loadFile();
        if (fileLoads.last === "failed")
            throw new Error("the saddle's sheet answered 503");
        //  The ridden sprite is a stand-in that reads nothing of it.
        return {} as ReturnType<typeof engine.useSpriteTexture>;
    };
    return {
        ...engine,
        useSpriteTexture: Object.assign(read, {
            preload: (
                ...args: Parameters<typeof engine.useSpriteTexture.preload>
            ) => {
                if (!heldBackImages.has(args[0])) return;
                if (fileLoads.last !== "loaded") loadFile();
            },
        }),
    };
});

/** Counts the frames `part` draws, in place of its sprite. */
function countFrames(part: keyof typeof drawnFrames) {
    return function FrameCount() {
        useFrame(() => {
            drawnFrames[part] += 1;
        });
        return null;
    };
}

vi.mock("../../src/kits/diorama-village", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/kits/diorama-village")
    >()),
    PaintedCharacter: countFrames("farmer"),
}));

vi.mock("../../src/farm/CalledHorse", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/farm/CalledHorse")>()),
    CalledHorse: countFrames("horse"),
}));

//  The hooves stood in, so the ride's view is seen to wire them: loaded at
//  the call, heard on the ridden horse.
const hooves = vi.hoisted(() => ({ preloads: 0, ridden: new Set<unknown>() }));
vi.mock("../../src/farm/hoofbeats", () => ({
    preloadHoofbeats: () => {
        hooves.preloads += 1;
    },
    useHoofbeats: (character: unknown) => {
        hooves.ridden.add(character);
    },
}));

//  The ridden sprite counts its frames, as the farmer's and the horse's
//  do, and keeps the sheet it draws.
vi.mock("@spawnite/engine/2d", async (importOriginal) => {
    const RiderFrames = countFrames("rider");
    return {
        ...(await importOriginal<typeof import("@spawnite/engine/2d")>()),
        CharacterSprite: ({ sheet }: { sheet: unknown }) => {
            riderSheet.current = sheet;
            return <RiderFrames />;
        },
    };
});

beforeAll(async () => {
    await readyRendererForTest();
});

//  The farm mounted headless takes several seconds on a cold worker.
const timeout = 30_000;

/** Frames the check draws after the canter ends. */
const framesAfterCanter = 10;

it(
    "draws the farmer on foot and the horse beside him every frame while the saddle's sheet loads past the canter, then the rider once it lands",
    { timeout },
    async ({ scene }) => {
        const { farm, character, player } = await openFarm(scene);
        setOwnedProductsForTest(farm.world, player, {
            horse: ProductOwnership.Bought,
        });
        heldBackImages.add(requireRiddenOutfitSheet(defaultChoice).image);
        onTestFinished(() => heldBackImages.clear());
        Object.assign(hooves, { preloads: 0, ridden: new Set() });
        await untilCommitted(farm);
        const renderer = await create(
            <WorldProvider world={farm.world}>
                <CharacterView entity={character} />
            </WorldProvider>,
        );
        onTestFinished(() => renderer.unmount());
        await act(async () => {
            await renderer.advanceFrames(2, 1 / 60);
        });
        const onFoot = hooves.preloads;

        await act(async () => {
            holdInput(farm, horses.inputs.ride, true);
            stepSeconds(farm, 0.05);
            holdInput(farm, horses.inputs.ride, false);
            await renderer.advanceFrames(2, 1 / 60);
        });
        const atCall = hooves.preloads;
        await act(async () => {
            stepSeconds(farm, horseArrivalSeconds + 0.05);
            await renderer.advanceFrames(2, 1 / 60);
        });
        Object.assign(drawnFrames, { farmer: 0, horse: 0, rider: 0 });
        await act(async () => {
            await renderer.advanceFrames(framesAfterCanter, 1 / 60);
        });
        const whileLoading = { ...drawnFrames };
        await act(async () => {
            heldBackLoad.land();
            await heldBackLoad.landing;
        });
        Object.assign(drawnFrames, { farmer: 0, horse: 0, rider: 0 });
        await act(async () => {
            await renderer.advanceFrames(framesAfterCanter, 1 / 60);
        });

        expect(whileLoading).toEqual({
            farmer: framesAfterCanter,
            horse: framesAfterCanter,
            rider: 0,
        });
        expect(drawnFrames).toEqual({
            farmer: 0,
            horse: 0,
            rider: framesAfterCanter,
        });
        await act(async () => renderer.unmount());
        expect({ onFoot, called: atCall > 0 }).toEqual({
            onFoot: 0,
            called: true,
        });
        expect([...hooves.ridden]).toEqual([character]);
    },
);

it(
    "ends the ride and says why each time the saddle's sheet fails, walks the farmer, and loads the sheet again and rides at the next press, a late end of the old ride leaving it",
    { timeout },
    async ({ scene }) => {
        const { farm, character, player } = await openFarm(scene);
        setOwnedProductsForTest(farm.world, player, {
            horse: ProductOwnership.Bought,
        });
        heldBackImages.add(requireRiddenOutfitSheet(defaultChoice).image);
        Object.assign(fileLoads, {
            isFailing: true,
            count: 0,
            last: undefined,
        });
        onTestFinished(() => {
            heldBackImages.clear();
            fileLoads.isFailing = false;
        });
        heldBackLoad.land();
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const renderer = await create(
            <WorldProvider world={farm.world}>
                <CharacterView entity={character} />
            </WorldProvider>,
        );
        onTestFinished(() => renderer.unmount());
        /** Presses the ride button, draws the call, then waits out the
         *  canter, as a page draws each frame between. */
        const pressRide = async () => {
            await act(async () => {
                holdInput(farm, horses.inputs.ride, true);
                stepSeconds(farm, 0.05);
                holdInput(farm, horses.inputs.ride, false);
                await renderer.advanceFrames(1, 1 / 60);
            });
            await act(async () => {
                stepSeconds(farm, horseArrivalSeconds + 0.05);
                await renderer.advanceFrames(2, 1 / 60);
            });
        };
        const countFramesNow = async () => {
            Object.assign(drawnFrames, { farmer: 0, horse: 0, rider: 0 });
            await act(async () => {
                await renderer.advanceFrames(framesAfterCanter, 1 / 60);
            });
            return { ...drawnFrames };
        };

        //  The page's clock held, as a notice shows for 2.5 s on it and a slow
        //  machine can take longer to reach each read.
        const now = vi
            .spyOn(performance, "now")
            .mockReturnValue(performance.now());
        onTestFinished(() => now.mockRestore());

        const from = { ...readPosition(character) };
        await pressRide();
        await act(async () => {
            stepSeconds(farm, 0.1);
            await renderer.advanceFrames(2, 1 / 60);
        });
        const failed = character.get(MountTrait);
        const firstNotice = readRefusalNotice(farm.world);
        const notice = firstNotice?.text;
        //  The farmer walks at his own pace, not the canter.
        await act(async () => {
            holdInput(farm, characters.inputs.move, { x: 1, y: 0 });
            stepSeconds(farm, 1);
            holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
        });
        const to = readPosition(character);
        const walked = Math.hypot(to.x - from.x, to.z - from.z);
        const whileFailed = await countFramesNow();
        //  The next press loads the file again, and it fails once more.
        await pressRide();
        await act(async () => {
            stepSeconds(farm, 0.1);
            await renderer.advanceFrames(2, 1 / 60);
        });
        const failedTwice = {
            loads: fileLoads.count,
            isMounted: isMounted(character),
            notice: readRefusalNotice(farm.world),
        };
        fileLoads.isFailing = false;
        await pressRide();
        const nextCall = await countFramesNow();
        const loads = fileLoads.count;
        //  An end of the ride before, late, leaves this one mounted.
        writeCommand(requireAuthority(farm.world), player, {
            command: horses.commands.endRide,
            payload: { arrivesAtSeconds: failed!.arrivesAtSeconds },
            entity: character,
        });
        stepSeconds(farm, 0.1);

        expect(failed?.isMounted).toBe(false);
        expect(notice).toBe(saddleFailedLine);
        expect(walked).toBeGreaterThan(0);
        expect(walked).toBeLessThanOrEqual(farmerSpeeds.run);
        expect(whileFailed).toMatchObject({
            farmer: framesAfterCanter,
            rider: 0,
        });
        expect(failedTwice).toMatchObject({
            loads: 2,
            isMounted: false,
            notice: { text: saddleFailedLine },
        });
        expect(failedTwice.notice?.id).not.toBe(firstNotice?.id);
        expect(loads).toBe(3);
        expect(nextCall).toEqual({
            farmer: 0,
            horse: 0,
            rider: framesAfterCanter,
        });
        expect(isMounted(character)).toBe(true);
    },
);

it(
    "loads the sheet again and rides at a press after a failure whose first render lands after the horse arrived",
    { timeout },
    async ({ scene }) => {
        const { farm, character, player } = await openFarm(scene);
        setOwnedProductsForTest(farm.world, player, {
            horse: ProductOwnership.Bought,
        });
        heldBackImages.add(requireRiddenOutfitSheet(defaultChoice).image);
        Object.assign(fileLoads, {
            isFailing: true,
            count: 0,
            last: undefined,
        });
        onTestFinished(() => {
            heldBackImages.clear();
            fileLoads.isFailing = false;
        });
        heldBackLoad.land();
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const renderer = await create(
            <WorldProvider world={farm.world}>
                <CharacterView entity={character} />
            </WorldProvider>,
        );
        onTestFinished(() => renderer.unmount());
        /** Presses the ride button and waits out the canter before the
         *  page draws, as a page in a background tab does. */
        const pressRide = () =>
            act(async () => {
                holdInput(farm, horses.inputs.ride, true);
                stepSeconds(farm, 0.05);
                holdInput(farm, horses.inputs.ride, false);
                stepSeconds(farm, horseArrivalSeconds + 0.05);
                await renderer.advanceFrames(2, 1 / 60);
            });

        await pressRide();
        await act(async () => {
            stepSeconds(farm, 0.1);
            await renderer.advanceFrames(2, 1 / 60);
        });
        const failed = isMounted(character);
        fileLoads.isFailing = false;
        await pressRide();
        Object.assign(drawnFrames, { farmer: 0, horse: 0, rider: 0 });
        await act(async () => {
            stepSeconds(farm, 0.1);
            await renderer.advanceFrames(framesAfterCanter, 1 / 60);
        });

        expect(failed).toBe(false);
        expect(fileLoads.count).toBe(2);
        expect(isMounted(character)).toBe(true);
        expect(drawnFrames.rider).toBeGreaterThan(0);
    },
);

it(
    "seats the look a Dress as step put on the farmer, over the worn outfit",
    { timeout },
    async ({ scene }) => {
        const { farm, character, player } = await openFarm(scene);
        setOwnedProductsForTest(farm.world, player, {
            horse: ProductOwnership.Bought,
        });
        //  "Dress as the scarecrow" puts on its slate patchwork.
        addOrSetTrait(
            requireAuthority(farm.world),
            character,
            AppearanceTrait,
            { kind: CharacterPreset.Scarecrow, seed: 1, hat: "" },
        );
        const scarecrow = outfits.find(
            (outfit) => outfit.preset === CharacterPreset.Scarecrow,
        );
        if (!scarecrow) throw new Error("No Scarecrow outfit.");
        const seated = requireRiddenOutfitSheet({
            outfit: scarecrow,
            colour: scarecrow.colours[0],
        });
        for (const sheet of [seated, requireRiddenOutfitSheet(defaultChoice)])
            heldBackImages.add(sheet.image);
        Object.assign(fileLoads, {
            isFailing: false,
            count: 0,
            last: undefined,
        });
        onTestFinished(() => heldBackImages.clear());
        heldBackLoad.land();
        const renderer = await create(
            <WorldProvider world={farm.world}>
                <CharacterView entity={character} />
            </WorldProvider>,
        );
        onTestFinished(() => renderer.unmount());

        await act(async () => {
            holdInput(farm, horses.inputs.ride, true);
            stepSeconds(farm, 0.05);
            holdInput(farm, horses.inputs.ride, false);
            await renderer.advanceFrames(1, 1 / 60);
        });
        await act(async () => {
            stepSeconds(farm, horseArrivalSeconds + 0.05);
            await renderer.advanceFrames(2, 1 / 60);
        });

        expect(riderSheet.current).toBe(seated);
    },
);
