// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import {
    emitEvent,
    HealthTrait,
    readGameSecondsAfter,
    requireAuthority,
    setTrait,
    spawn,
} from "@spawnite/engine/core";
import {
    bruteHurt,
    bruteRoar,
    bruteSlam,
    nightfallToll,
    nightWarning,
} from "@spawnite/assets/sounds";
import { SpellLandedEvent } from "@spawnite/engine/abilities";
import {
    addPlayer,
    drainEvents,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { guardianSlamBlow, pineBossSlam } from "../../src/night/claw";
import { dawnSeconds } from "../../src/night/clock";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { PineBossTrait, PineEventTrait } from "../../src/pine/eventTrait";
import { PineEnd } from "../../src/pine/rules";
import { PineBossSounds } from "../../src/sound/PineBossSounds";
import { openNight } from "../night/scene";

//  The Pine's boss heard on a world that holds it: the toll as the event
//  calls it, its roar as it comes into sight, a kneel's cry, and the Pine
//  held after it, each once.

const caught = vi.hoisted(() => ({
    plays: [] as { url: string; options: Record<string, unknown> }[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    playSound: (url: string, options: Record<string, unknown>) =>
        caught.plays.push({ url, options }),
}));

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
    caught.plays.length = 0;
});

const playsOf = (url: string) =>
    caught.plays.filter((play) => play.url === url).length;

it("plays the call's toll, the boss's roar, a kneel and the Pine held after it, each once", async () => {
    const night = await openNight({ second: dawnSeconds + 60 });
    const authority = requireAuthority(night.world);
    const siege = spawn(authority, {
        position: [50, 0, 50],
        traits: [
            SiegeTrait({ stage: SiegeStage.Wave, wave: 3, waves: 3 }),
            PineEventTrait({ wavesDone: 2 }),
        ],
    });
    //  The page's player in the fight.
    addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(night.world, {
            position: new Vector3(50, 0, 56),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
    const renderer = await create(
        <WorldProvider world={night.world}>
            <PineBossSounds />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const frames = () => act(() => renderer.advanceFrames(2, 1 / 60));
    await frames();
    expect(caught.plays).toEqual([]);

    //  The third wave falls: the event calls its boss, still out of sight.
    const third = siege.get(PineEventTrait);
    if (!third) throw new Error("No event.");
    setTrait(authority, siege, PineEventTrait, { ...third, wavesDone: 3 });
    await frames();
    expect(playsOf(nightfallToll)).toBe(1);
    expect(playsOf(bruteRoar)).toBe(0);

    const boss = spawn(authority, {
        position: [60, 0, 50],
        traits: [
            PineBossTrait({ kneels: 0 }),
            HealthTrait({ current: 500, maximum: 500 }),
        ],
    });
    await frames();
    await frames();
    expect(playsOf(bruteRoar)).toBe(1);
    expect(playsOf(nightfallToll)).toBe(1);

    setTrait(authority, boss, PineBossTrait, {
        kneels: 1,
        kneelEndsAtSeconds: readGameSecondsAfter(night.world, 15),
    });
    await frames();
    expect(playsOf(bruteHurt)).toBe(1);

    setTrait(authority, boss, HealthTrait, { current: 0 });
    const pine = siege.get(PineEventTrait);
    if (!pine) throw new Error("No event.");
    setTrait(authority, siege, PineEventTrait, {
        ...pine,
        end: PineEnd.Held,
    });
    await frames();
    await frames();
    //  The held sting is struck twice, a moment apart.
    expect(playsOf(nightWarning)).toBeGreaterThanOrEqual(1);
    expect(playsOf(bruteRoar)).toBe(1);
});

it("plays the ground hit once from the Pine slam's release, even if it struck nobody", async () => {
    const { world } = await openNight({ second: dawnSeconds + 60 });
    const authority = requireAuthority(world);
    const boss = spawn(authority, { position: [50, 0, 50] });
    const renderer = await create(
        <WorldProvider world={world}>
            <PineBossSounds />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const at = new Vector3(51, 2, 50);
    const land = (ability: string) =>
        act(() => {
            emitEvent(
                authority,
                SpellLandedEvent,
                { ability, at, hit: null, isHit: false },
                { entity: boss },
            );
            drainEvents(world);
        });

    land(guardianSlamBlow.name);
    expect(caught.plays).toEqual([]);
    land(pineBossSlam.name);
    expect(caught.plays).toEqual([
        {
            url: bruteSlam,
            options: expect.objectContaining({ position: [51, 2, 50] }),
        },
    ]);
});
