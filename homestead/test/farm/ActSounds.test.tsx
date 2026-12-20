// @vitest-environment node
import { create } from "@react-three/test-renderer";
import {
    boltOpen,
    cardSlide,
    hammerKnock,
    pickup,
    purchase,
    upgrade,
} from "@spawnite/assets/sounds";
import { ClipMarkEvent, TransformTrait } from "@spawnite/engine";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WeaponTrait } from "../../src/combat/weapons";
import { ActSounds } from "../../src/farm/ActSounds";
import { WeaponCraftedEvent } from "../../src/farm/benchWeapons";
import { HomeBoughtEvent } from "../../src/farm/home";
import { closeBook, toggleBook } from "../../src/farm/bookStore";
import { LarderFilledEvent } from "../../src/farm/larder";
import {
    BuildStageAdvancedEvent,
    BuildStageTrait,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import {
    SwingAct,
    swingStrikeMark,
} from "../../src/kits/diorama-village/characters";

//  The view mounted with what it reads stood in, as risingLook.test.tsx
//  stands in the mill's: game time, the page's character, the events it
//  listens for, and the sounds it asks the mixer for, with where.
const page = vi.hoisted(() => ({
    atSeconds: 0,
    character: { traits: new Map<unknown, unknown>() },
    handlers: new Map<unknown, (payload: unknown) => void>(),
    plays: [] as unknown[],
    places: [] as unknown[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCharacter: () => page.character,
    useEvent: (event: unknown, handler: (payload: unknown) => void) =>
        page.handlers.set(event, handler),
    useWorld: () => page,
    useWorldRead: (read: () => unknown) => read(),
    readTrait: (entity: { traits?: Map<unknown, unknown> }, trait: unknown) =>
        entity?.traits?.get(trait),
    playSound: (url: unknown, options?: { position?: unknown }) => {
        page.plays.push(url);
        page.places.push(options?.position);
    },
}));
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    readGameSeconds: () => page.atSeconds,
    readSecondsSince: (_world: unknown, startedAtSeconds: number) =>
        Math.max(0, page.atSeconds - startedAtSeconds),
}));

const buildStages = 3;

/** A site raised in stages, a workshop's where `isWorkshop`, standing at
 *  (4, 0, -2). */
const readSite = (isWorkshop = false) => ({
    has: (trait: unknown) => isWorkshop && trait === WorkshopTrait,
    get: (trait: unknown) =>
        trait === BuildStageTrait
            ? { buildStages }
            : trait === TransformTrait
              ? { position: { x: 4, y: 0, z: -2 } }
              : undefined,
});

async function fire(event: unknown, payload: unknown) {
    await act(async () => page.handlers.get(event)?.(payload));
}

/** `by`'s swing of `swing` reaching its strike. */
const strike = (by: unknown, swing: SwingAct) =>
    fire(ClipMarkEvent, {
        entity: by,
        record: { mark: swingStrikeMark, clip: `${swing}-down` },
    });

/** Raises `site` to `stage` by `by`. */
const raise = (site: unknown, stage: number, by: unknown) =>
    fire(BuildStageAdvancedEvent, { entity: site, record: { by, stage } });

/** Raises `site` to `stage` by `by` and strikes the hammer. */
async function raiseAndStrike(site: unknown, stage: number, by: unknown) {
    await raise(site, stage, by);
    await strike(by, SwingAct.Build);
}

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    page.atSeconds = 0;
    page.handlers.clear();
    page.plays.length = 0;
    page.places.length = 0;
    page.character.traits.clear();
});
afterEach(() => vi.unstubAllGlobals());

it("knocks a hammer from the house at each strike of the page's own repair and chimes at the last", async () => {
    const renderer = await create(<ActSounds />);
    const house = readSite();
    await raise(house, 1, page.character);
    //  An axe's strike is no hammer's.
    await strike(page.character, SwingAct.Chop);
    expect(page.plays).toEqual([]);
    await strike(page.character, SwingAct.Build);
    expect(page.plays).toEqual([hammerKnock]);
    await raiseAndStrike(house, 2, page.character);
    await raiseAndStrike(house, 3, page.character);
    expect(page.plays).toEqual([hammerKnock, hammerKnock, upgrade]);
    expect(page.places).toEqual(Array(3).fill([4, 0, -2]));
    await act(async () => renderer.unmount());
});

it("knocks once the swing's time has passed where no strike draws", async () => {
    const renderer = await create(<ActSounds />);
    await raise(readSite(), 1, page.character);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(page.plays).toEqual([]);
    page.atSeconds = 5;
    await act(() => renderer.advanceFrames(3, 1 / 60));
    expect(page.plays).toEqual([hammerKnock]);
    await act(async () => renderer.unmount());
});

it("leaves a workshop's site and another player's repair to their own sounds", async () => {
    const renderer = await create(<ActSounds />);
    await raiseAndStrike(readSite(true), 1, page.character);
    await raiseAndStrike(readSite(), 1, {});
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(page.plays).toEqual([]);
    await act(async () => renderer.unmount());
});

it("sounds a deposit of two goods once, from the larder", async () => {
    const renderer = await create(<ActSounds />);
    const larder = readSite();
    //  Two ticks can reach the view in one frame, so the page's clock
    //  stays still and only the emitted tick tells the presses apart.
    const store = (item: string, tick: number) =>
        fire(LarderFilledEvent, {
            entity: larder,
            record: { by: page.character, item, count: 1 },
            tick,
        });
    await store("bread", 7);
    await store("flour", 7);
    await store("bread", 8);
    expect(page.plays).toEqual([pickup, pickup]);
    expect(page.places).toEqual(Array(2).fill([4, 0, -2]));
    await act(async () => renderer.unmount());
});

it("sounds the page's own house sale and craft, and no one else's", async () => {
    const renderer = await create(<ActSounds />);
    await fire(HomeBoughtEvent, { record: { by: {} } });
    await fire(WeaponCraftedEvent, { record: { by: {} } });
    await fire(HomeBoughtEvent, { record: { by: page.character } });
    await fire(WeaponCraftedEvent, { record: { by: page.character } });
    expect(page.plays).toEqual([purchase, upgrade]);
    await act(async () => renderer.unmount());
});

it("plays the page's own draw as the weapon comes out", async () => {
    const { traits } = page.character;
    const set = async (trait: unknown, record: unknown) => {
        traits.set(trait, record);
        await act(async () => renderer.update(<ActSounds />));
    };
    const renderer = await create(<ActSounds />);
    await set(WeaponTrait, { isDrawn: true });
    await set(WeaponTrait, { isDrawn: true });
    await set(WeaponTrait, { isDrawn: false });
    await set(WeaponTrait, { isDrawn: true });
    expect(page.plays).toEqual([boltOpen, boltOpen]);
    await act(async () => renderer.unmount());
});

it("plays the book's sound as it opens, not as it closes", async () => {
    const renderer = await create(<ActSounds />);
    await act(async () => toggleBook());
    await act(async () => closeBook());
    expect(page.plays).toEqual([cardSlide]);
    await act(async () => renderer.unmount());
});
