// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import type { Entity } from "@spawnite/engine/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SetPressGuess } from "../../src/ball/setPresses";
import { SetPressSound } from "../../src/sound/courtSounds";
import { SetPressSounds } from "../../src/sound/SetPressSounds";

//  The set press's sound as the court mounts it, its engine hooks standing
//  in for a room: the page's own press sounds from its guess at once, the
//  room's word of that press sounds nothing more, and another car's press
//  sounds from that car.

const own = 3 as Entity;
const other = 7 as Entity;

/** The room's event as the view hears it. */
interface HeardEvent {
    record: { isSet: boolean };
    entity: Entity | null;
    cause: number | null;
    tick: number;
}

/** The page the hooks read, and what the view played. */
const page = vi.hoisted(() => ({
    world: {},
    gameSeconds: 10,
    guesses: [] as SetPressGuess[],
    hear: undefined as ((event: HeardEvent) => void) | undefined,
    played: [] as { press: string; car: unknown; isOwn: boolean }[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => page.world,
    useEvent: (_event: unknown, heard: (event: HeardEvent) => void) => {
        page.hear = heard;
    },
}));
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    //  The page's seconds, or a tick's at 60 Hz.
    readGameSeconds: (source: { tick?: number }) =>
        source.tick === undefined ? page.gameSeconds : source.tick / 60,
}));
vi.mock("../../src/ball/setPresses", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/ball/setPresses")>()),
    readSetPressGuesses: () => page.guesses,
}));
vi.mock("../../src/car/car", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/car/car")>()),
    readLocalCar: () => own,
}));
vi.mock("../../src/sound/courtSounds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/sound/courtSounds")>()),
    playSetPress: (press: string, car: unknown, isOwn: boolean) => {
        page.played.push({ press, car, isOwn });
        return true;
    },
}));

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    Object.assign(page, {
        world: {},
        gameSeconds: 10,
        guesses: [],
        hear: undefined,
        played: [],
    });
});

async function mount() {
    await act(async () => {
        renderer = await create(<SetPressSounds />);
    });
}

async function frames(count: number) {
    await act(async () => renderer?.advanceFrames(count, 1 / 60));
}

/** The room's event, emitted on the tick of 9.9 s. */
function hear(car: Entity, isSet: boolean, cause: number | null) {
    act(() =>
        page.hear?.({ record: { isSet }, entity: car, cause, tick: 594 }),
    );
}

describe("SetPressSounds", () => {
    it("sounds the page's own press from its guess once, and the room's word of it never", async () => {
        await mount();
        page.guesses = [
            { car: own, isSet: true, requestId: 1, atSeconds: 9.95 },
        ];
        await frames(3);
        expect(page.played).toEqual([
            { press: SetPressSound.Took, car: own, isOwn: true },
        ]);
        //  The room's word, the same or overruled: no second sound.
        hear(own, true, 1);
        hear(own, false, 1);
        await renderer?.update(<SetPressSounds />);
        await frames(2);
        expect(page.played).toHaveLength(1);
    });

    it.each([
        [true, SetPressSound.Took],
        [false, SetPressSound.Empty],
    ])(
        "sounds another car's press that found a set where %s, from that car",
        async (isSet, press) => {
            await mount();
            hear(other, isSet, null);
            await frames(2);
            expect(page.played).toEqual([{ press, car: other, isOwn: false }]);
        },
    );

    it("sounds the page's own press the room tells of where the page guessed none, as its own", async () => {
        await mount();
        hear(own, false, 4);
        expect(page.played).toEqual([
            { press: SetPressSound.Empty, car: own, isOwn: true },
        ]);
    });
});
