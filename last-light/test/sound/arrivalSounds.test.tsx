// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider, WelcomesTrait } from "@spawnite/engine";
import {
    HealthTrait,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { deepEntry, dreadDrone } from "@spawnite/assets/sounds";
import { Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { arrival } from "../../src/night/arrival";
import { dawnSeconds } from "../../src/night/clock";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import {
    ArrivalCue,
    ArrivalSounds,
    readArrivalCues,
    readSwellVolume,
    swell,
} from "../../src/sound/arrivalSounds";
import { bellLeadSeconds } from "../../src/night/table";
import { openNight, type NightScene } from "../night/scene";
import { writeStart } from "../night/startNight";

//  The night's arrival heard on a page in the room: the wall's fall only
//  for a wall that rose, the swell only for a night within earshot, and
//  nothing cued across a welcome that replaced the stream.

const caught = vi.hoisted(() => ({
    plays: [] as { url: string; options: Record<string, unknown> }[],
    /** The Sounds mounted now, by file. */
    mounted: new Map<string, number>(),
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const { useEffect } = await import("react");
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        playSound: (url: string, options: Record<string, unknown>) =>
            caught.plays.push({ url, options }),
        Sound: (props: Record<string, unknown>) => {
            const url = String(props.url);
            useEffect(() => {
                caught.mounted.set(url, (caught.mounted.get(url) ?? 0) + 1);
                return () => {
                    caught.mounted.set(url, (caught.mounted.get(url) ?? 1) - 1);
                };
            }, [url]);
            return null;
        },
    };
});

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
    caught.plays.length = 0;
    caught.mounted.clear();
});

const noon = dawnSeconds + 300;

/** A keeper of the lantern at `x`, standing beside it. */
function addKeeper(night: NightScene, x = 0) {
    return addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(night.world, {
            position: new Vector3(x + 2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
}

/** Rings the lantern's bell for `player`, and steps the room a tick. */
function ring(night: NightScene, player: Entity) {
    writeStart(night.world, player);
    night.step(1 / 60);
}

/** The arrival's sounds on `page`'s world, its camera at `camera`, and a
 *  frame of them after each receive. */
async function hear(
    page: Awaited<ReturnType<NightScene["joinPage"]>>,
    camera = new Vector3(0, 2, 5),
) {
    const renderer = await create(
        <WorldProvider world={page.world}>
            <ArrivalSounds />
        </WorldProvider>,
        { camera: { position: camera.toArray() } },
    );
    unmount = () => renderer.unmount();
    return async () => {
        page.receive();
        page.step();
        await act(() => renderer.advanceFrames(2, 1 / 60));
    };
}

/** Steps the room and the page `seconds` on. */
function pass(
    night: NightScene,
    page: Awaited<ReturnType<NightScene["joinPage"]>>,
    seconds: number,
) {
    night.step(seconds);
    for (let index = 0; index < seconds * readTickRate(page.world); index++)
        page.step();
}

/** Ends the room's one night as lost, now. */
function lose(night: NightScene) {
    const [siege] = night.world.query(SiegeTrait);
    const record = siege?.get(SiegeTrait);
    if (!siege || !record) throw new Error("The room holds no siege.");
    setTrait(requireAuthority(night.world), siege, SiegeTrait, {
        ...record,
        stage: SiegeStage.Lost,
        endedAtSeconds: readUnixSeconds(night.world),
    });
    night.step(1 / 60);
}

/** Every play of the Deep's entry swell, the rise's file and the fall's,
 *  at any pitch. */
const deepEntries = () => caught.plays.filter(({ url }) => url === deepEntry);

const falls = () =>
    caught.plays.filter(
        ({ url, options }) => url === deepEntry && options.pitch === 0.6,
    );

describe("the night's arrival on a page", () => {
    it.each([
        ["before its wall rises sounds no fall", arrival.wall.from - 2, 0, 0],
        ["once its wall has risen sounds its fall", arrival.wall.to + 1, 0, 1],
        [
            "just after its wall set out sounds its fall, though the page last heard it before",
            arrival.wall.from - 0.6,
            0.9,
            1,
        ],
    ])(
        "a night lost %s",
        async (_, after, roomAhead, count) => {
            const night = await openNight({
                second: noon,
                role: WorldRole.Room,
            });
            const ada = addKeeper(night);
            night.step(1 / 60);
            const page = await night.joinPage({ player: ada });
            const frame = await hear(page);
            await frame();
            ring(night, ada);
            await frame();
            pass(night, page, after);
            await frame();
            //  The room runs on past what the page last heard.
            if (roomAhead > 0) night.step(roomAhead);
            lose(night);
            await frame();
            await frame();
            expect(falls()).toHaveLength(count);
        },
        60_000,
    );

    it("swells only for a night within earshot of the camera", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[400, 0]],
        });
        const ada = addKeeper(night, 400);
        night.step(1 / 60);
        const page = await night.joinPage({ player: ada });
        const frame = await hear(page);
        await frame();
        ring(night, ada);
        await frame();
        pass(night, page, 2);
        await frame();
        expect(caught.mounted.get(dreadDrone) ?? 0).toBe(0);
    }, 60_000);

    it("swells for a night near the camera", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
        });
        const ada = addKeeper(night);
        night.step(1 / 60);
        const page = await night.joinPage({ player: ada });
        const frame = await hear(page);
        await frame();
        ring(night, ada);
        await frame();
        pass(night, page, 2);
        await frame();
        expect(caught.mounted.get(dreadDrone)).toBe(1);
    }, 60_000);

    it("cues no rise it missed across a welcome that replaced the stream", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
        });
        const ada = addKeeper(night);
        night.step(1 / 60);
        const page = await night.joinPage({ player: ada });
        const frame = await hear(page);
        await frame();
        ring(night, ada);
        await frame();
        pass(night, page, arrival.wall.from - 0.5);
        await frame();
        expect(deepEntries()).toHaveLength(0);
        //  A resync lands as the wall sets out.
        page.world.set(WelcomesTrait, {
            count: (page.world.get(WelcomesTrait)?.count ?? 0) + 1,
        });
        pass(night, page, 0.7);
        await frame();
        expect(deepEntries()).toHaveLength(0);
    }, 60_000);

    it("sounds the wall's rise once as it sets out, on the swell's chord", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
        });
        const ada = addKeeper(night);
        night.step(1 / 60);
        const page = await night.joinPage({ player: ada });
        const frame = await hear(page);
        await frame();
        ring(night, ada);
        await frame();
        pass(night, page, arrival.wall.from - 0.5);
        await frame();
        expect(deepEntries()).toHaveLength(0);
        pass(night, page, 0.7);
        await frame();
        pass(night, page, 2);
        await frame();
        const [rise, ...more] = deepEntries();
        expect(more).toHaveLength(0);
        //  Each file's lowest tone, from its recipe in the asset library's
        //  `sounds/SOURCES.md`: the rise's cluster at 55 Hz over the
        //  swell's 41.25 Hz drone. A semitone is about 6%, and within 1%
        //  the two read as one chord.
        const riseRoot = 55 * Number(rise?.options.pitch);
        expect(Math.abs(riseRoot / 41.25 - 1)).toBeLessThan(0.01);
    }, 60_000);
});

it("swells under the day's drain, sinks to a bed through the quiet, and is gone as the first wave opens", () => {
    expect(readSwellVolume(0)).toBe(0);
    expect(readSwellVolume(arrival.drain.to)).toBeCloseTo(swell.peak, 5);
    const quiet = readSwellVolume(swell.sinkTo);
    expect(quiet).toBeCloseTo(swell.bed, 5);
    expect(quiet).toBeLessThan(swell.peak / 2);
    expect(readSwellVolume(bellLeadSeconds)).toBe(0);
    expect(readSwellVolume(-3)).toBe(0);
});

it("sounds the rise as the wall sets out, once, and nothing a late page missed", () => {
    //  The boom under the bell rides the bell's own cue.
    expect(readArrivalCues(-1 / 60, 1 / 60)).toEqual([]);
    expect(
        readArrivalCues(arrival.wall.from - 0.01, arrival.wall.from + 0.01),
    ).toEqual([ArrivalCue.Rise]);
    //  A page that first reads the night 20 s in hears none of them.
    expect(readArrivalCues(Number.NaN, 20)).toEqual([]);
    //  A frame that stalls over both beats sounds only the fresh one.
    expect(readArrivalCues(0.5, arrival.wall.from + 0.2)).toEqual([
        ArrivalCue.Rise,
    ]);
    expect(readArrivalCues(0.5, arrival.wall.from + 2)).toEqual([]);
});
