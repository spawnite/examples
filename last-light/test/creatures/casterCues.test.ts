// @vitest-environment node
import type { ParticleHandle, ParticleSpawner } from "@spawnite/engine";
import { Color, type Object3D, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    brandCharge,
    brandReleaseSeconds,
    CasterCues,
    type CasterCueRead,
    casterEffects,
} from "../../src/creatures/casterCues";
import { tellSeconds } from "../../src/night/claw";
import {
    brandSmoke,
    brandCore,
    brandHalo,
    brandWake,
} from "../../src/effects/effectFiles";

//  A thrower's cues stepped alone, frame by frame, with the particles
//  caught: what each frame's read of the herd makes of them.

/** A spawner that keeps every burst's effect and point, and every effect
 *  it follows an object with, until its handle stops it. */
function catchParticles() {
    const bursts: { effect: object; at: Vector3 }[] = [];
    const followed: {
        effect: object;
        rider: Object3D;
        isStopped: boolean;
        color: Color | null;
    }[] = [];
    const spawner: ParticleSpawner = {
        spawn: (effect, burst) =>
            bursts.push({
                effect,
                at: new Vector3().copy(burst.at as Vector3),
            }),
        follow: (effect, rider) => {
            const follow = {
                effect,
                rider,
                isStopped: false,
                color: null as Color | null,
            };
            followed.push(follow);
            const handle: ParticleHandle = {
                stop: () => {
                    follow.isStopped = true;
                },
                setColor: (color) => {
                    follow.color =
                        color === undefined ? null : new Color(color);
                },
                setRateMultiplier: () => undefined,
                setRateOverDistanceMultiplier: () => undefined,
                setScale: () => undefined,
            };
            return handle;
        },
    };
    return { bursts, followed, spawner };
}

/** A caster's read `hurlSeconds` into its hurl, with no cast standing, as
 *  a page reads one past the room's blow. */
const readAt = (
    hurlSeconds: number,
    isFlinching = false,
    shrugSeconds = -1,
): CasterCueRead => ({
    palm: new Vector3(0.9, 3, -1.8),
    eye: new Vector3(0.9, 3, 1.2),
    clear: Infinity,
    hurlSeconds,
    isDying: false,
    isFlinching,
    shrugSeconds,
});

/** Steps `cues` once for `key` at each of `moments`, each a frame. */
function stepThrough(cues: CasterCues, key: object, moments: number[]) {
    for (const seconds of moments) {
        cues.begin();
        cues.step(key, readAt(seconds), 1 / 60);
        cues.end();
    }
}

describe("a thrower's throw", () => {
    //  The engine's projectile leaves at the room's release, so the hand
    //  lets the brand go there.
    it("lets its brand go from the hand at the room's release", () => {
        expect(brandReleaseSeconds).toBe(tellSeconds);
    });
});

describe("a thrower's brand in the hand", () => {
    /** The charge's followers still standing. */
    const readStanding = (
        followed: ReturnType<typeof catchParticles>["followed"],
    ) =>
        followed.filter(
            ({ effect, isStopped }) =>
                !isStopped &&
                (effect === brandSmoke ||
                    effect === brandCore ||
                    effect === brandHalo),
        );

    it("charges in the hand through the wind-up and goes out there at the release, with no burst of its own", () => {
        const { bursts, followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const caster = {};
        stepThrough(cues, caster, [0.2, 0.3, 0.45]);
        expect(readStanding(followed)).toHaveLength(2);
        expect(
            readStanding(followed)[0]?.rider.position.distanceTo(
                new Vector3(0.9, 3, -1.8 + brandCharge.toEye),
            ),
        ).toBeLessThan(1e-9);
        stepThrough(cues, caster, [tellSeconds, 0.6]);
        expect(readStanding(followed)).toEqual([]);
        //  The projectile's own look draws the flight and the burst.
        expect(bursts).toEqual([]);
        expect(followed.some(({ effect }) => effect === brandWake)).toBe(false);
        cues.dispose();
    });

    //  The brand's smoke is its dark body, laid over the frame after the
    //  glows: in flight it trails the brand, but held in the hand it sat
    //  on the core and the halo and hid them, so the hand read empty.
    it("lays no smoke over its glow in the hand, at rest or charging", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const caster = {};
        stepThrough(cues, caster, [-1, -1]);
        expect(readStanding(followed).map(({ effect }) => effect)).toEqual([
            brandCore,
            brandHalo,
        ]);
        stepThrough(cues, caster, [0.2, 0.3]);
        expect(readStanding(followed).map(({ effect }) => effect)).toEqual([
            brandCore,
            brandHalo,
        ]);
        expect(followed.some(({ effect }) => effect === brandSmoke)).toBe(
            false,
        );
        cues.dispose();
    });

    //  The palm is a point on the hand's skin, and a glow there smaller
    //  than the hand sits inside it, hidden from every side.
    it("stands its glow off the palm toward the eye, at rest and charging, so the hand never hides it", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const caster = {};
        const palm = new Vector3(0.9, 3, -1.8);
        const eye = new Vector3(4.9, 6, -1.8);
        const toward = eye.clone().sub(palm).normalize();
        for (const seconds of [-1, 0.2, 0.45]) {
            cues.begin();
            cues.step(caster, { ...readAt(seconds), eye }, 1 / 60);
            cues.end();
            const at = readStanding(followed)[0]?.rider.position;
            expect(at?.distanceTo(palm)).toBeCloseTo(brandCharge.toEye, 9);
            expect(at?.clone().sub(palm).normalize().dot(toward)).toBeCloseTo(
                1,
                9,
            );
        }
        //  An eye nearer than twice the offset: half the way.
        cues.begin();
        cues.step(
            caster,
            { ...readAt(0.3), eye: new Vector3(0.9, 3.2, -1.8) },
            1 / 60,
        );
        cues.end();
        expect(
            readStanding(followed)[0]?.rider.position.distanceTo(
                new Vector3(0.9, 3.1, -1.8),
            ),
        ).toBeLessThan(1e-9);
        cues.dispose();
    });

    it("keeps its glow behind cover that stands between the palm and the eye", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const caster = {};
        const palm = new Vector3(0.9, 3, -1.8);
        //  A trunk's face 0.1 m off the palm on the eye's line, at rest and
        //  charging: the glow stands short of it, on the palm's side.
        for (const seconds of [-1, 0.2, 0.45]) {
            cues.begin();
            cues.step(caster, { ...readAt(seconds), clear: 0.1 }, 1 / 60);
            cues.end();
            const at = readStanding(followed)[0]?.rider.position;
            expect(at?.distanceTo(palm)).toBeLessThan(0.1);
        }
        //  Cover nearer than its gap: the glow stays on the palm.
        cues.begin();
        cues.step(caster, { ...readAt(0.3), clear: 0.01 }, 1 / 60);
        cues.end();
        expect(
            readStanding(followed)[0]?.rider.position.distanceTo(palm),
        ).toBeLessThan(1e-9);
        cues.dispose();
    });

    it("goes out in the hand with no burst when the room cancels the wind-up", () => {
        const { bursts, followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        stepThrough(cues, {}, [0.2, 0.3, -1]);
        expect(readStanding(followed)).toEqual([]);
        expect(bursts).toEqual([]);
        cues.dispose();
    });

    //  A player sees the throw charge as the brand in flight, growing from
    //  a quarter of its size at the wind-up's start to nine tenths at the
    //  release, at every quality level alike.
    it("grows from a quarter of the brand in flight to nine tenths at the release", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const caster = {};
        const sizes = [0, 0.125, 0.25, 0.375, 0.499].map((seconds) => {
            stepThrough(cues, caster, [seconds]);
            const core = followed.find(
                ({ effect, isStopped }) => effect === brandCore && !isStopped,
            );
            core?.rider.updateWorldMatrix(true, false);
            return core?.rider.getWorldScale(new Vector3()).x ?? 0;
        });
        for (const [index, size] of sizes.entries())
            if (index > 0) expect(size).toBeGreaterThan(sizes[index - 1]);
        expect(sizes[0]).toBeCloseTo(brandCharge.from, 3);
        expect(sizes[0]).toBeCloseTo(0.25, 2);
        expect(sizes.at(-1)).toBeCloseTo(0.9, 2);
        cues.dispose();
    });

    //  The thrower's read at a glance: a small brand held in its hand while
    //  it stands or moves, and an empty hand for a second after a throw or
    //  a flinch, as it takes another from its sack.
    it("holds a small brand at rest, and takes another a second after a throw goes out", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const thrower = {};
        const readCore = () =>
            followed.find(
                ({ effect, isStopped }) => effect === brandCore && !isStopped,
            );
        stepThrough(cues, thrower, [-1]);
        const held = readCore();
        if (!held) throw new Error("The thrower holds no brand at rest.");
        held.rider.updateWorldMatrix(true, false);
        expect(held.rider.getWorldScale(new Vector3()).x).toBeCloseTo(
            brandCharge.rest,
            3,
        );
        expect(brandCharge.rest).toBeLessThan(brandCharge.from);
        stepThrough(cues, thrower, [0.2, 0.3, -1]);
        expect(readCore()).toBeUndefined();
        stepThrough(cues, thrower, Array<number>(50).fill(-1));
        expect(readCore()).toBeUndefined();
        stepThrough(cues, thrower, Array<number>(15).fill(-1));
        expect(readCore()).toBeDefined();
        cues.dispose();
    });

    //  A flinch drops the brand it holds, as one through its wind-up does.
    it("drops its held brand on a flinch, and takes another a second after", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const thrower = {};
        const readCore = () =>
            followed.find(
                ({ effect, isStopped }) => effect === brandCore && !isStopped,
            );
        stepThrough(cues, thrower, [-1]);
        expect(readCore()).toBeDefined();
        cues.begin();
        cues.step(thrower, readAt(-1, true), 1 / 60);
        cues.end();
        expect(readCore()).toBeUndefined();
        stepThrough(cues, thrower, Array<number>(30).fill(-1));
        expect(readCore()).toBeUndefined();
        stepThrough(cues, thrower, Array<number>(35).fill(-1));
        expect(readCore()).toBeDefined();
        cues.dispose();
    });

    //  A hit the throw goes on through flares the charge, so the player
    //  sees the shot did not stop it; a hit that breaks the throw ends
    //  the wind-up, and the charge goes out as on any cancel.
    it("flares its charge on a hit its throw goes on through, back by the flare's end", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const thrower = {};
        const readSize = (shrugSeconds: number) => {
            cues.begin();
            cues.step(thrower, readAt(0.3, false, shrugSeconds), 1 / 60);
            cues.end();
            const core = followed.find(
                ({ effect, isStopped }) => effect === brandCore && !isStopped,
            );
            core?.rider.updateWorldMatrix(true, false);
            return {
                size: core?.rider.getWorldScale(new Vector3()).x ?? 0,
                light: core?.color?.r ?? 0,
            };
        };
        const calm = readSize(-1);
        const struck = readSize(0);
        expect(struck.size).toBeCloseTo(calm.size * brandCharge.shrugSize, 3);
        expect(struck.light).toBeCloseTo(
            calm.light * brandCharge.shrugLight,
            3,
        );
        const half = readSize(brandCharge.shrugSeconds / 2);
        expect(half.size).toBeGreaterThan(calm.size);
        expect(half.size).toBeLessThan(struck.size);
        expect(readSize(brandCharge.shrugSeconds)).toEqual(calm);
        cues.dispose();
    });

    //  The glow keeps swelling to the release: its halo outgrows its core.
    it("grows its halo past its core through the wind-up", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const thrower = {};
        const shares = [0, 0.49].map((seconds) => {
            stepThrough(cues, thrower, [seconds]);
            const read = (effect: object) => {
                const ride = followed.find(
                    (each) => each.effect === effect && !each.isStopped,
                );
                ride?.rider.updateWorldMatrix(true, false);
                return ride?.rider.getWorldScale(new Vector3()).x ?? 0;
            };
            return read(brandHalo) / read(brandCore);
        });
        expect(shares[1]).toBeGreaterThan(1.5 * shares[0]);
        cues.dispose();
    });

    //  The throw shows coming: the charge's light keeps rising to the
    //  release, and rises fastest in the wind-up's last stretch.
    it("brightens its core and halo to the release, fastest at the end", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        const thrower = {};
        const lights = [0, 0.125, 0.25, 0.375, 0.499].map((seconds) => {
            stepThrough(cues, thrower, [seconds]);
            const read = (effect: object) =>
                followed.find(
                    (each) => each.effect === effect && !each.isStopped,
                )?.color?.r ?? 0;
            return { core: read(brandCore), halo: read(brandHalo) };
        });
        for (const [index, light] of lights.entries())
            if (index > 0) {
                expect(light.core).toBeGreaterThan(lights[index - 1].core);
                expect(light.halo).toBeGreaterThan(lights[index - 1].halo);
            }
        const first = lights[1].core - lights[0].core;
        const last = lights[4].core - lights[3].core;
        expect(last).toBeGreaterThan(1.5 * first);
        expect(lights[4].core / lights[0].core).toBeCloseTo(
            brandCharge.swell.release / brandCharge.swell.start,
            1,
        );
        cues.dispose();
    });

    //  The ember glows' rule: a pure colour, the lowest channel at most
    //  0.0017 of the highest, never left to the bloom.
    it("draws its core and its halo in a pure ember orange", () => {
        const { followed, spawner } = catchParticles();
        const cues = new CasterCues(spawner);
        stepThrough(cues, {}, [0.3]);
        for (const effect of [brandCore, brandHalo]) {
            const color = followed.find(
                (each) => each.effect === effect,
            )?.color;
            if (!color) throw new Error("The charge draws no such glow.");
            expect(color.r).toBeGreaterThan(0);
            expect(Math.min(color.g, color.b)).toBeLessThanOrEqual(
                0.0017 * color.r,
            );
            //  An ember orange, its green a fifth to under half its red.
            expect(color.g / color.r).toBeGreaterThan(0.2);
            expect(color.g / color.r).toBeLessThan(0.45);
        }
        cues.dispose();
    });
});

//  The brand's and the wake's shadow-wisps sprite is one file, which a
//  page fetches once.
describe("the caster's effects' images", () => {
    it("hands every image a url, the wake's sprites the brand's own files", () => {
        for (const effect of casterEffects)
            for (const image of effect.images)
                expect(image.url.length).toBeGreaterThan(0);
        const urls = (effect: { images: { url: string }[] }) =>
            effect.images.map(({ url }) => url).sort();
        expect(urls(brandWake)).toEqual(urls(brandSmoke));
        expect(urls(brandSmoke).some((url) => url.startsWith("data:"))).toBe(
            false,
        );
    });
});
