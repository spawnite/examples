// @vitest-environment node
import { Color, Object3D, Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import type {
    ParticleBurst,
    ParticleFollowOptions,
    ParticleHandle,
} from "@spawnite/engine";
import { WeaponId } from "../../src/weapons/arms";
import {
    dayGunSmoke,
    gunSmoke,
    nightGunSmoke,
    puffGunSmoke,
    readGunSmokeColor,
    readSmokeTakenAtMount,
    revolverSmoke,
    smokeRideSeconds,
    type GunSmokeOptions,
} from "../../src/weapons/gunSmoke";

//  A gun's shot puffs the library's smoke from the muzzle along the barrel,
//  once a shot, grey by day and dark at night.

/** A gun held level at `(1, 2, 3)`, its barrel down -z. */
function createGun(
    gun: WeaponId,
): Pick<GunSmokeOptions, "gun" | "pose" | "muzzle" | "mount"> {
    return {
        gun,
        pose: {
            position: new Vector3(1, 2, 3),
            quaternion: new Quaternion(),
        },
        muzzle: [0, 0, -0.5],
        mount: null,
    };
}

/** Expects `color` to be `expected`, channel by channel. */
function expectColor(color: Color, expected: Color) {
    expect(color.toArray()).toEqual(
        expected.toArray().map((channel) => expect.closeTo(channel, 6)),
    );
}

/** A spawner that keeps each burst it was asked to play, and each effect
 *  it was asked to ride an object. */
function createSpawner() {
    const bursts: { effect: object; burst: ParticleBurst }[] = [];
    const spawn = vi.fn((effect: object, burst: ParticleBurst) => {
        const { at, direction, color, count } = burst as {
            at: Vector3;
            direction: Vector3;
            color: Color;
            count?: number;
        };
        bursts.push({
            effect,
            burst: {
                at: at.clone(),
                direction: direction.clone(),
                color: color.clone(),
                count,
            },
        });
    });
    const rides: {
        effect: object;
        parent: Object3D;
        options?: ParticleFollowOptions;
        handle: ParticleHandle;
    }[] = [];
    const follow = vi.fn(
        (effect: object, parent: Object3D, options?: ParticleFollowOptions) => {
            const handle: ParticleHandle = {
                stop: vi.fn(),
                setRateMultiplier: vi.fn(),
                setRateOverDistanceMultiplier: vi.fn(),
                setColor: vi.fn(),
                setScale: vi.fn(),
            };
            rides.push({ effect, parent, options, handle });
            return handle;
        },
    );
    return { spawn, follow, particles: { spawn, follow }, bursts, rides };
}

describe("the guns' smoke", () => {
    it("puffs once a shot, over every frame the shot is new", () => {
        const { particles, bursts } = createSpawner();
        const held = createGun(WeaponId.Revolver);
        const shot = { gun: WeaponId.Revolver, at: 10 };
        let takenAt = -Infinity;
        for (let frame = 0; frame < 4; frame++)
            takenAt = puffGunSmoke(particles, {
                ...held,
                shot,
                nightShare: 0,
                takenAt,
            }).takenAt;
        expect(takenAt).toBe(10);
        expect(bursts).toHaveLength(1);
        expect(bursts[0].effect).toBe(revolverSmoke);
        //  The second shot, a frame after it left.
        puffGunSmoke(particles, {
            ...held,
            shot: { gun: WeaponId.Revolver, at: 10.4 },
            nightShare: 0,
            takenAt,
        });
        expect(bursts).toHaveLength(2);
    });

    it("puffs for a shot however late its gun is first posed after it", () => {
        //  Another player's shot, marked as the room's word arrives, and
        //  its gun posed only after a long stall.
        const { particles, bursts } = createSpawner();
        puffGunSmoke(particles, {
            ...createGun(WeaponId.Revolver),
            shot: { gun: WeaponId.Revolver, at: 10 },
            nightShare: 0,
            takenAt: -Infinity,
        });
        expect(bursts).toHaveLength(1);
    });

    it("puffs for the rifle too", () => {
        const { particles, bursts } = createSpawner();
        puffGunSmoke(particles, {
            ...createGun(WeaponId.Rifle),
            shot: { gun: WeaponId.Rifle, at: 3 },
            nightShare: 0,
            takenAt: -Infinity,
        });
        expect(bursts).toHaveLength(1);
    });

    it("plays a revolver's own two puffs and the rifle's whole cloud, so the revolver's flip reads through its smoke", () => {
        const { particles, bursts } = createSpawner();
        for (const gun of [WeaponId.Revolver, WeaponId.Rifle])
            puffGunSmoke(particles, {
                ...createGun(gun),
                shot: { gun, at: 3 },
                nightShare: 0,
                takenAt: -Infinity,
            });
        expect(bursts.map(({ effect }) => effect)).toEqual([
            revolverSmoke,
            gunSmoke,
        ]);
        const emitted = revolverSmoke.object.ps.emissionBursts;
        expect(emitted.reduce((sum, { count }) => sum + count.value, 0)).toBe(
            2,
        );
    });

    it("rides a revolver's drawn muzzle with its puffs, which leave as the gun flips and within its ride", () => {
        const { particles, spawn, rides } = createSpawner();
        const mount = new Object3D();
        const result = puffGunSmoke(particles, {
            ...createGun(WeaponId.Revolver),
            mount,
            shot: { gun: WeaponId.Revolver, at: 3 },
            nightShare: 1,
            takenAt: -Infinity,
        });
        expect(spawn).not.toHaveBeenCalled();
        expect(rides).toHaveLength(1);
        expect(rides[0].effect).toBe(revolverSmoke);
        expect(rides[0].parent).toBe(mount);
        expectColor(rides[0].options?.color as Color, nightGunSmoke);
        expect(result).toEqual({ takenAt: 3, ride: rides[0].handle });
        //  The reference flip starts at 33 ms and crests at 150 ms.
        const times = revolverSmoke.object.ps.emissionBursts.map(
            ({ time }) => time,
        );
        expect(Math.min(...times)).toBeGreaterThan(0.033);
        expect(Math.max(...times)).toBeLessThan(smokeRideSeconds);
    });

    it("rides nothing for the rifle, whose cloud stays where it fired", () => {
        const { particles, rides, bursts } = createSpawner();
        puffGunSmoke(particles, {
            ...createGun(WeaponId.Rifle),
            mount: new Object3D(),
            shot: { gun: WeaponId.Rifle, at: 3 },
            nightShare: 0,
            takenAt: -Infinity,
        });
        expect(rides).toHaveLength(0);
        expect(bursts).toHaveLength(1);
    });

    it("takes a shot of another gun with no smoke, so a switch back puffs none", () => {
        const { particles, spawn } = createSpawner();
        const revolverShot = { gun: WeaponId.Revolver, at: 3 };
        const { takenAt } = puffGunSmoke(particles, {
            ...createGun(WeaponId.Rifle),
            shot: revolverShot,
            nightShare: 0,
            takenAt: -Infinity,
        });
        expect(takenAt).toBe(3);
        puffGunSmoke(particles, {
            ...createGun(WeaponId.Revolver),
            shot: revolverShot,
            nightShare: 0,
            takenAt,
        });
        expect(spawn).not.toHaveBeenCalled();
    });

    it("puffs none for a shot from before its view mounted", () => {
        //  A character comes into view after its last shot.
        const { particles, spawn } = createSpawner();
        const shot = { gun: WeaponId.Rifle, at: 3 };
        puffGunSmoke(particles, {
            ...createGun(WeaponId.Rifle),
            shot,
            nightShare: 0,
            takenAt: readSmokeTakenAtMount(shot),
        });
        expect(spawn).not.toHaveBeenCalled();
    });

    it("puffs for a shot marked after its view mounted, before its first pose", () => {
        //  Mounted with no shot, a shot arrives while the model loads, and
        //  the gun is first posed after it.
        for (const gun of [WeaponId.Revolver, WeaponId.Rifle]) {
            const { particles, bursts } = createSpawner();
            puffGunSmoke(particles, {
                ...createGun(gun),
                shot: { gun, at: 5 },
                nightShare: 0,
                takenAt: readSmokeTakenAtMount(undefined),
            });
            expect(bursts).toHaveLength(1);
        }
    });

    it("puffs from the muzzle, along the barrel", () => {
        const { particles, bursts } = createSpawner();
        const held = createGun(WeaponId.Revolver);
        //  Turned a quarter about y: the barrel's -z points down -x.
        held.pose.quaternion.setFromAxisAngle(
            new Vector3(0, 1, 0),
            Math.PI / 2,
        );
        puffGunSmoke(particles, {
            ...held,
            shot: { gun: WeaponId.Revolver, at: 1 },
            nightShare: 0,
            takenAt: -Infinity,
        });
        const { at, direction } = bursts[0].burst as {
            at: Vector3;
            direction: Vector3;
        };
        expect(at.x).toBeCloseTo(0.5);
        expect(at.y).toBeCloseTo(2);
        expect(at.z).toBeCloseTo(3);
        expect(direction.x).toBeCloseTo(-1);
        expect(direction.z).toBeCloseTo(0);
    });

    it("is grey by day and dark at night", () => {
        const { particles, bursts } = createSpawner();
        const held = createGun(WeaponId.Revolver);
        puffGunSmoke(particles, {
            ...held,
            shot: { gun: WeaponId.Revolver, at: 1 },
            nightShare: 0,
            takenAt: -Infinity,
        });
        puffGunSmoke(particles, {
            ...held,
            shot: { gun: WeaponId.Revolver, at: 2 },
            nightShare: 1,
            takenAt: -Infinity,
        });
        const [day, night] = bursts.map(({ burst }) => burst.color as Color);
        expectColor(day, dayGunSmoke);
        expectColor(night, nightGunSmoke);
        expect(night.getHSL({ h: 0, s: 0, l: 0 }).l).toBeLessThan(
            day.getHSL({ h: 0, s: 0, l: 0 }).l / 4,
        );
    });

    it("blends through the dusk by the night's share", () => {
        const half = readGunSmokeColor(new Color(), 0.5);
        expect(half.r).toBeCloseTo((dayGunSmoke.r + nightGunSmoke.r) / 2);
        expectColor(readGunSmokeColor(new Color(), 2), nightGunSmoke);
    });
});
