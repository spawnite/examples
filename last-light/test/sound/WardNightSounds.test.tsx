// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import {
    createQuery,
    HealthTrait,
    readGameSeconds,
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
import {
    ashenRoar,
    lanternGutter,
    nightfallToll,
    nightWarning,
    thunder,
} from "@spawnite/assets/sounds";
import { Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cycleSeconds, dawnSeconds, nightSeconds } from "../../src/night/clock";
import { LanternTrait } from "../../src/lantern/lantern";
import { restSeconds } from "../../src/night/rest";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { bellLeadSeconds } from "../../src/night/table";
import { WardNightSounds } from "../../src/sound/WardNightSounds";
import { openNight, type NightScene } from "../night/scene";
import { setTestGroup } from "../group/fixtures";
import { writeStart } from "../night/startNight";
import { seeNightCard } from "../night/wardNight";

//  A ward night heard on a page in the room: the bell as the room accepts
//  the ring, and none for a refused ring or a flare, the wave from its
//  lane, the flame's low warning once, the loss on the defender's page,
//  and one drain loop at the lantern however many creatures channel. A
//  page that joins mid-night hears nothing of what came before.

const caught = vi.hoisted(() => ({
    plays: [] as { url: string; options: Record<string, unknown> }[],
    sounds: [] as Record<string, unknown>[],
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
            caught.sounds.push(props);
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
    caught.sounds.length = 0;
    caught.mounted.clear();
});

/** The night's first second, the bell's window open. */
const nightfall = cycleSeconds - nightSeconds + 1;
const noon = dawnSeconds + 300;

/** A keeper of the lantern at the origin, standing beside it, past the
 *  first night's card, so a ring takes the bell's own lead. */
function addKeeper(night: NightScene) {
    const keeper = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
    seeNightCard([keeper], night.world);
    return keeper;
}

/** Rings the lantern's bell for `player`, and steps the room a tick. */
function ring(night: NightScene, player: Entity) {
    writeStart(night.world, player);
    night.step(1 / 60);
}

/** The sounds on `page`'s world, and a frame of them after each receive. */
async function hear(page: Awaited<ReturnType<NightScene["joinPage"]>>) {
    const renderer = await create(
        <WorldProvider world={page.world}>
            <WardNightSounds />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    return async () => {
        page.receive();
        page.step();
        await act(() => renderer.advanceFrames(2, 1 / 60));
    };
}

const playsOf = (url: string) =>
    caught.plays.filter((play) => play.url === url);
/** The night's one siege on the room. */
const readSiege = (night: NightScene) => {
    const [siege] = night.world.query(SiegeTrait);
    if (!siege) throw new Error("The room holds no siege.");
    return siege;
};

describe("a ward night on a page", () => {
    it("strikes the bell as the room accepts the ring, not for the flare, then sounds the wave from its lane, the low flame once and the loss", async () => {
        const night = await openNight({
            second: nightfall,
            role: WorldRole.Room,
        });
        const ada = addKeeper(night);
        night.step(1 / 60);
        const page = await night.joinPage({ player: ada });
        const frame = await hear(page);
        await frame();
        expect(caught.plays).toEqual([]);
        ring(night, ada);
        await frame();
        const bells = playsOf(nightWarning);
        expect(bells).toHaveLength(1);
        const [x, , z] = bells[0].options.position as number[];
        expect([x, z]).toEqual([expect.closeTo(0, 1), expect.closeTo(0, 1)]);
        //  The arrival's low boom sounds under it, from the lantern.
        const booms = playsOf(thunder);
        expect(booms).toHaveLength(1);
        const [boomX, , boomZ] = booms[0].options.position as number[];
        expect([boomX, boomZ]).toEqual([
            expect.closeTo(0, 1),
            expect.closeTo(0, 1),
        ]);
        //  Rung again while its night stands, the bell throws a flare,
        //  which strikes nothing.
        ring(night, ada);
        await frame();
        await frame();
        expect(playsOf(nightWarning)).toHaveLength(1);
        //  No call before a wave: it sounds as the wave's first creatures
        //  come out, from where they show, on the page's own clock, which a
        //  page steps frame by frame.
        night.step(bellLeadSeconds - 3);
        for (
            let index = 0;
            index < (bellLeadSeconds - 3) * readTickRate(page.world);
            index++
        )
            page.step();
        await frame();
        const siege = readSiege(night);
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);
        expect(playsOf(ashenRoar)).toEqual([]);
        night.step(4);
        for (let index = 0; index < 4 * readTickRate(page.world); index++)
            page.step();
        await frame();
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        //  One call, from the wave's first creature's lane.
        const waves = playsOf(ashenRoar);
        expect(waves).toHaveLength(1);
        const [wx, , wz] = waves[0].options.position as number[];
        //  From the dark, well past the rim.
        expect(Math.hypot(wx, wz)).toBeGreaterThan(10);
        const write = (flame: number) => {
            const record = siege.get(SiegeTrait)!;
            setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                ...record,
                flame,
            });
        };
        const full = siege.get(SiegeTrait)!.fullFlame;
        write(full * 0.2);
        night.step(1 / 60);
        await frame();
        expect(playsOf(lanternGutter)).toHaveLength(1);
        write(full * 0.1);
        night.step(1 / 60);
        await frame();
        expect(playsOf(lanternGutter)).toHaveLength(1);
        write(0);
        night.step(1 / 60);
        await frame();
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Lost);
        const losses = playsOf(nightfallToll);
        expect(losses).toHaveLength(1);
        expect(losses[0].options.position).toBeUndefined();
    }, 60_000);

    it("plays nothing for a refused ring", async () => {
        const night = await openNight({
            second: noon,
            level: 2,
            role: WorldRole.Room,
        });
        const ada = addKeeper(night);
        //  The bell rests after a lost night to level 4, so it refuses.
        const lantern = night.world.queryFirst(createQuery(LanternTrait));
        if (!lantern) throw new Error("No lantern.");
        setTestGroup(night.world, lantern, {
            restEndsAtSeconds: readUnixSeconds(night.world) + restSeconds,
        });
        night.step(1 / 60);
        const page = await night.joinPage({ player: ada });
        const frame = await hear(page);
        ring(night, ada);
        await frame();
        await frame();
        expect(night.world.query(SiegeTrait)).toHaveLength(0);
        expect(caught.plays).toEqual([]);
    }, 60_000);

    it("hears nothing of the bell or the wave on a page that joins after them", async () => {
        const night = await openNight({
            second: nightfall,
            role: WorldRole.Room,
        });
        const ada = addKeeper(night);
        night.step(1 / 60);
        ring(night, ada);
        night.step(bellLeadSeconds + 1);
        expect(readSiege(night).get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        const page = await night.joinPage();
        const frame = await hear(page);
        await frame();
        await frame();
        expect(caught.plays).toEqual([]);
    }, 60_000);

    it("calls both sides opened on one room tick, each from its own mouth, and a page welcomed after them hears only the next", async () => {
        const night = await openNight({
            second: nightfall,
            role: WorldRole.Room,
        });
        const ada = addKeeper(night);
        night.step(1 / 60);
        const page = await night.joinPage({ player: ada });
        const frame = await hear(page);
        ring(night, ada);
        night.step(bellLeadSeconds + 1);
        await frame();
        const siege = readSiege(night);
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        //  Three hunters out, the fourth opening side 1, and the runner
        //  due at four out, from side 2: the room's next tick takes both.
        const open = (fields: Record<string, number>) => {
            setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                ...siege.get(SiegeTrait)!,
                aliveCap: 10,
                castersLeft: 0,
                breakersLeft: 0,
                releaseAtSeconds: readGameSeconds(night.world) - 100,
                isCapHeld: false,
                ...fields,
            });
            night.step(1 / readTickRate(night.world));
        };
        const before = playsOf(ashenRoar).length;
        open({
            huntersPlanned: 6,
            shadesLeft: 3,
            runnersLeft: 1,
            runnersPlanned: 1,
            threatsPlanned: 1,
        });
        await frame();
        const calls = playsOf(ashenRoar).slice(before);
        expect(calls).toHaveLength(2);
        const [a, b] = calls.map((call) => call.options.position as number[]);
        expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeGreaterThan(5);
        //  A page welcomed after them hears neither, and the next once.
        await unmount?.();
        caught.plays.length = 0;
        const late = await night.joinPage();
        const lateFrame = await hear(late);
        await lateFrame();
        await lateFrame();
        expect(playsOf(ashenRoar)).toEqual([]);
        open({ huntersPlanned: 20, shadesLeft: 12, runnersLeft: 0 });
        await lateFrame();
        expect(playsOf(ashenRoar)).toHaveLength(1);
    }, 60_000);

    it("strikes the bell on a spectator's page for a night rung after its welcome", async () => {
        const night = await openNight({
            second: nightfall,
            role: WorldRole.Room,
        });
        const ada = addKeeper(night);
        night.step(1 / 60);
        const page = await night.joinPage();
        const frame = await hear(page);
        await frame();
        ring(night, ada);
        await frame();
        expect(playsOf(nightWarning)).toHaveLength(1);
    }, 60_000);
});
