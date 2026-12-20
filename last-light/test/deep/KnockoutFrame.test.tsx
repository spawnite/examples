// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    useLookGrading,
    WorldProvider,
    type LiveGrading,
} from "@spawnite/engine";
import {
    dealDamage,
    DownedTrait,
    readPlayerId,
    requireAuthority,
} from "@spawnite/engine/core";
import { drainEvents } from "@spawnite/engine/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { knockoutSaturation, muffledHertz } from "../../src/deep/knockoutRead";
import { KnockoutFrame } from "../../src/deep/KnockoutFrame";
import { DeepSound } from "../../src/deep/sounds";
import { isOnHomeStrip } from "./edge";
import { openDeep, type DeepScene } from "./scene";

//  The knockout on the player's own page: going down greys the frame and
//  muffles the effects bus, and a revive, a respawn and an unmount give
//  both back. Each plays its sound slot. Stepping into a claim's light
//  changes neither the frame nor the sound: the claim's warm bed fades in
//  on its own.

const played = vi.hoisted(() => [] as string[]);
vi.mock("../../src/deep/sounds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/deep/sounds")>()),
    playDeepSound: (sound: string) => played.push(sound),
}));

/** The page's mixer as the frame reaches it: the effects bus's effects. */
const effects = vi.hoisted(() => new Set<{ frequency: { value: number } }>());
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const context = {
        currentTime: 0,
        createBiquadFilter: () => {
            const frequency = {
                value: 0,
                setTargetAtTime: (value: number) => {
                    frequency.value = value;
                },
            };
            return { type: "", frequency };
        },
    };
    const mixer = {
        context,
        buses: {
            effects: {
                addEffect: (effect: { frequency: { value: number } }) => {
                    effects.add(effect);
                    return () => effects.delete(effect);
                },
            },
        },
    };
    return { ...engine, findAudioMixer: () => mixer };
});

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
    played.length = 0;
    effects.clear();
});

const timeout = 60_000;

/** The frame mounted on `deepScene`'s page, with a read of its live grade
 *  and its effects bus after `frames` more frames. */
async function mountFrame(deepScene: DeepScene) {
    const grade: { current: LiveGrading | null } = { current: null };
    function GradeProbe() {
        grade.current = useLookGrading();
        return null;
    }
    const renderer = await create(
        <WorldProvider world={deepScene.world}>
            <KnockoutFrame />
            <GradeProbe />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const read = async (frames: number, deltaSeconds = 1 / 60) => {
        await act(async () => {
            drainEvents(deepScene.world);
            await renderer.advanceFrames(frames, deltaSeconds);
        });
        const filter = [...effects][0];
        return {
            saturation: grade.current?.saturation ?? Number.NaN,
            tint: grade.current?.tint.getHexString(),
            cutoff: filter ? filter.frequency.value : null,
        };
    };
    return { read, renderer };
}

describe("the knockout's frame", () => {
    it(
        "greys and muffles as the player goes down, and gives both back on a revive",
        async () => {
            const deepScene = await openDeep();
            const { character } = deepScene.join("ada", 0, 0);
            const bo = deepScene.join("bo", 1, 0);
            const frame = await mountFrame(deepScene);
            const standing = await frame.read(2);
            expect(standing.cutoff).toBeNull();

            deepScene.knockOut(character);
            expect(character.has(DownedTrait)).toBe(true);
            const down = await frame.read(60);
            expect(down.saturation).toBeCloseTo(knockoutSaturation, 2);
            expect(down.cutoff).toBeCloseTo(muffledHertz, 0);
            expect(played).toContain(DeepSound.KnockedOut);

            deepScene.ask(bo.player, "revive");
            expect(character.has(DownedTrait)).toBe(false);
            const up = await frame.read(40);
            expect(up.saturation).toBe(standing.saturation);
            expect(up.cutoff).toBeNull();
            expect(played).toContain(DeepSound.Stood);
        },
        timeout,
    );

    it(
        "gives both back as the player stands at home after the knockout",
        async () => {
            const deepScene = await openDeep();
            const { player, character } = deepScene.join("ada", 0, 0);
            //  Her home, away from the fall.
            deepScene.plant(10, 10, readPlayerId(player));
            const frame = await mountFrame(deepScene);
            const standing = await frame.read(2);
            deepScene.knockOut(character);
            const down = await frame.read(60);
            expect(down.saturation).toBeCloseTo(knockoutSaturation, 2);
            expect(down.cutoff).toBeCloseTo(muffledHertz, 0);
            //  The wait's end brought near: the case reads the frame as she
            //  stands, not the three minutes, which test/deep/knockout.test.ts
            //  steps.
            deepScene.bringRespawn(character, 1);
            deepScene.step(2);
            expect(character.has(DownedTrait)).toBe(false);
            expect(isOnHomeStrip(deepScene.world, character, 10, 10)).toBe(
                true,
            );
            const home = await frame.read(40);
            expect(home.saturation).toBe(standing.saturation);
            expect(home.cutoff).toBeNull();
        },
        timeout,
    );

    it(
        "gives both back when it unmounts while the player is down",
        async () => {
            const deepScene = await openDeep();
            const { character } = deepScene.join("ada", 0, 0);
            const frame = await mountFrame(deepScene);
            const standing = await frame.read(2);
            deepScene.knockOut(character);
            await frame.read(60);
            const grade = { current: null as LiveGrading | null };
            function GradeProbe() {
                grade.current = useLookGrading();
                return null;
            }
            await act(async () =>
                frame.renderer.update(
                    <WorldProvider world={deepScene.world}>
                        <GradeProbe />
                    </WorldProvider>,
                ),
            );
            expect(grade.current?.saturation).toBe(standing.saturation);
            expect(effects.size).toBe(0);
        },
        timeout,
    );

    it(
        "leaves the frame and plays nothing as the player steps into a claim's light",
        async () => {
            const deepScene = await openDeep();
            const { character } = deepScene.join("ada", 40, 0);
            deepScene.plant(0, 0, "bo");
            const frame = await mountFrame(deepScene);
            const outside = await frame.read(2);
            deepScene.moveTo(character, 2, 0);
            const inside = await frame.read(20);
            expect(inside.tint).toBe(outside.tint);
            expect(inside.saturation).toBe(outside.saturation);
            expect(played).toEqual([]);
        },
        timeout,
    );

    it(
        "plays the hurt slot as a blow lands on the player",
        async () => {
            const deepScene = await openDeep();
            const { character } = deepScene.join("ada", 0, 0);
            const frame = await mountFrame(deepScene);
            await frame.read(2);
            dealDamage(requireAuthority(deepScene.world), character, {
                amount: 10,
            });
            deepScene.step(0.1);
            await frame.read(2);
            expect(played).toContain(DeepSound.Hurt);
        },
        timeout,
    );

    it(
        "plays no stand for a standing character that takes a downed one's place",
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", 0, 0);
            const frame = await mountFrame(deepScene);
            await frame.read(2);
            deepScene.knockOut(ada.character);
            await frame.read(60);
            expect(played).toContain(DeepSound.KnockedOut);
            deepScene.leave(ada.player);
            await frame.read(2);
            deepScene.join("bo", 20, 0);
            await frame.read(2);
            expect(played).not.toContain(DeepSound.Stood);
        },
        timeout,
    );
});
