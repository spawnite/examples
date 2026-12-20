// @vitest-environment node
import type { ParticleHandle, ParticleSpawner } from "@spawnite/engine";
import { type Object3D, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    RunnerTrails,
    type RunnerTrailRead,
    runnerEffects,
} from "../../src/creatures/runnerTrail";
import { runnerTrail } from "../../src/effects/effectFiles";

//  A runner's trail stepped alone, frame by frame, with the particles
//  caught: what each frame's read of the herd makes of it.

/** A spawner that keeps every effect it follows an object with, until its
 *  handle stops it. */
function catchParticles() {
    const followed: { effect: object; rider: Object3D; isStopped: boolean }[] =
        [];
    const spawner: ParticleSpawner = {
        spawn: () => undefined,
        follow: (effect, rider) => {
            const follow = { effect, rider, isStopped: false };
            followed.push(follow);
            const handle: ParticleHandle = {
                stop: () => {
                    follow.isStopped = true;
                },
                setColor: () => undefined,
                setRateMultiplier: () => undefined,
                setRateOverDistanceMultiplier: () => undefined,
                setScale: () => undefined,
            };
            return handle;
        },
    };
    return { followed, spawner };
}

/** The trails among `followed`: every follow but the first, which the
 *  first trail makes and stops to tell a live handle from one that plays
 *  nothing. */
const readTrails = (followed: ReturnType<typeof catchParticles>["followed"]) =>
    followed.slice(1);

const running = (): RunnerTrailRead => ({
    back: new Vector3(1, 1.4, 2),
    isDying: false,
    isPlanted: false,
    isStill: false,
});

/** One frame of `trails` reading `key`'s runner as `read`. */
function frame(trails: RunnerTrails, key: object, read: RunnerTrailRead) {
    trails.begin();
    trails.step(key, read);
    trails.end();
}

/** A spawner whose scene's particles load after `framesLoading` follows:
 *  until then each follow returns one shared handle that plays nothing, as
 *  the engine's does before its spawner registers. */
function loadingParticles(framesLoading: number) {
    const caught = catchParticles();
    const dead: ParticleHandle = {
        stop: () => undefined,
        setColor: () => undefined,
        setRateMultiplier: () => undefined,
        setRateOverDistanceMultiplier: () => undefined,
        setScale: () => undefined,
    };
    let calls = 0;
    const spawner: ParticleSpawner = {
        spawn: () => undefined,
        follow: (effect, rider, options) =>
            ++calls <= framesLoading
                ? dead
                : caught.spawner.follow(effect, rider, options),
    };
    return { followed: caught.followed, spawner };
}

describe("a runner's trail", () => {
    //  A page whose herd steps before the scene's particles load keeps no
    //  handle that plays nothing: its trail starts once they load.
    it("starts once the scene's particles load, after frames that follow nothing", () => {
        const { followed, spawner } = loadingParticles(4);
        const trails = new RunnerTrails(spawner);
        const key = {};
        for (let at = 0; at < 6; at++) frame(trails, key, running());
        const live = followed.filter(({ isStopped }) => !isStopped);
        expect(live).toHaveLength(1);
        expect(live[0].effect).toBe(runnerTrail);
    });

    it("keeps the one trail it follows once the particles have loaded", () => {
        const { followed, spawner } = catchParticles();
        const trails = new RunnerTrails(spawner);
        const key = {};
        for (let at = 0; at < 6; at++) frame(trails, key, running());
        expect(followed.filter(({ isStopped }) => !isStopped)).toHaveLength(1);
    });

    it("is among the effects the scene's particles hold", () => {
        expect(runnerEffects).toContain(runnerTrail);
    });

    it("streams off its back while it runs, riding its back", () => {
        const { followed, spawner } = catchParticles();
        const trails = new RunnerTrails(spawner);
        const key = {};
        frame(trails, key, running());
        const back = new Vector3(3, 1.5, -2);
        frame(trails, key, { ...running(), back });
        const [trail, ...more] = readTrails(followed);
        expect(more).toHaveLength(0);
        expect(trail.effect).toBe(runnerTrail);
        expect(trail.isStopped).toBe(false);
        expect(trail.rider.position.toArray()).toEqual(back.toArray());
    });

    it.each([
        ["planted at the lantern for its swell", { isPlanted: true }],
        ["dying", { isDying: true }],
        ["still, before it runs", { isStill: true }],
    ])("stops while it stands %s", (_, change) => {
        const { followed, spawner } = catchParticles();
        const trails = new RunnerTrails(spawner);
        const key = {};
        frame(trails, key, running());
        frame(trails, key, { ...running(), ...change });
        const [trail, ...more] = readTrails(followed);
        expect(more).toHaveLength(0);
        expect(trail.isStopped).toBe(true);
    });

    it("stops the trail of a runner no frame reads any more", () => {
        const { followed, spawner } = catchParticles();
        const trails = new RunnerTrails(spawner);
        frame(trails, {}, running());
        frame(trails, {}, running());
        const caught = readTrails(followed);
        expect(caught.map(({ isStopped }) => isStopped)).toEqual([true, false]);
        trails.dispose();
        expect(caught[1].isStopped).toBe(true);
    });
});
