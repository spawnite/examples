// @vitest-environment node
import { Group, PerspectiveCamera, Scene, Texture } from "three";
import {
    BatchedRenderer,
    ColorOverLife,
    Vector4,
    ConstantColor,
    ConstantValue,
    IntervalValue,
    ParticleSystem,
    SpriteParticle,
} from "three.quarks";
import { describe, expect, it, vi } from "vitest";
import {
    beadRates,
    jumpDust,
    readBoostBeads,
    readBoostFlame,
    readCourtEffects,
    readDustLift,
    readJumpDust,
    readLiftFlame,
    readLiftWashDust,
    readSandKick,
    readTyreDust,
    tyreDust,
} from "../../../src/views/effects/courtEffects";
import { readLandingDust } from "../../../src/views/carEffects/CarSand";
import { tellRigPlaced } from "../../../src/views/camera/rigPlaced";

//  The sprites are painted on a canvas, which node has none of.
vi.mock("../../../src/views/effects/effectSprites", () => {
    const sprite = new Texture();
    return {
        readGlow: () => sprite,
        readPuff: () => sprite,
        readSoftDot: () => sprite,
    };
});
vi.mock("../../../src/views/carEffects/carFireSprite", () => ({
    readGreyFireLick: () => new Texture(),
}));

const camera = new PerspectiveCamera();

describe("the boost's trail", () => {
    it("keeps the close-up's half cover out of the court's warm list", () => {
        const match = readBoostBeads(camera);
        const preview = readBoostBeads(camera, true);
        const court = readCourtEffects(camera);
        expect(court).toContain(match);
        expect(court.includes(preview)).toBe(false);
        expect(readBoostBeads(camera)).toBe(match);
        expect(readBoostBeads(camera, true)).toBe(preview);
        for (const [effect, cover] of [
            [match, 1],
            [preview, 0.5],
        ] as const) {
            const system = effect.system;
            if (!(system instanceof ParticleSystem))
                throw new Error("Missing bead system");
            const fade = system.behaviors.find(
                (part) => part instanceof ColorOverLife,
            );
            if (!fade) throw new Error("Missing bead fade");
            for (const [time, rgba] of [
                [0, [1, 1, 1, 1]],
                [0.55, [0.9, 0.72, 0.55, 0.9]],
                [1, [0, 0, 0, 0]],
            ] as const) {
                const out = new Vector4();
                fade.color.genColor([], out, time);
                expect([out.x, out.y, out.z, out.w]).toEqual(
                    rgba.map((value) => value * cover),
                );
            }
        }
    });

    it("draws in the batch the boost's flame already draws", () => {
        const beads = readBoostBeads(camera).system;
        const flame = readBoostFlame().system;
        if (
            !(beads instanceof ParticleSystem) ||
            !(flame instanceof ParticleSystem)
        )
            throw new Error("the boost's effects are not particle systems");
        expect(beads.material).toBe(flame.material);
        expect(beads.renderMode).toBe(flame.renderMode);
    });

    it("stretches the same flame cards along flight and fades the whole colour at the lens", () => {
        const eye = new PerspectiveCamera();
        const system = readBoostBeads(eye).system;
        if (
            !(system instanceof ParticleSystem) ||
            !(system.emissionOverDistance instanceof ConstantValue) ||
            !(system.startSize instanceof IntervalValue) ||
            !(system.startLife instanceof IntervalValue)
        )
            throw new Error(
                "the boost trail is missing its size, life or spacing",
            );
        expect(system.worldSpace).toBe(true);
        expect(system.startLife.b).toBeLessThanOrEqual(0.4);
        const particle = new SpriteParticle();
        particle.life = 0.35;
        particle.startSize.setScalar(system.startSize.a);
        particle.startColor.set(1, 1, 1, 1);
        const behaviors = system.behaviors.map((behavior) => behavior.clone());
        for (const behavior of behaviors) behavior.initialize(particle, system);
        const draw = (z: number) => {
            particle.position.set(0, 0, z);
            for (const behavior of behaviors) {
                behavior.frameUpdate(1 / 60);
                behavior.update(particle, 1 / 60);
            }
        };
        particle.velocity.set(0, 1, 0);
        draw(-4);
        const spacing = 1 / (system.emissionOverDistance.value * beadRates.low);
        expect(particle.size.x).toBeGreaterThan(3 * spacing);
        expect(particle.size.x).toBeGreaterThan(2 * particle.size.y);
        expect(particle.rotation).toBeCloseTo(Math.PI / 2);
        const bright = particle.color.w;
        expect(bright).toBeGreaterThan(0);
        draw(-1);
        expect(particle.color.w).toBeGreaterThan(0);
        expect(particle.color.w).toBeLessThan(bright);
        draw(-0.1);
        expect(particle.color.toArray()).toEqual([0, 0, 0, 0]);
        particle.velocity.set(0, 0, 1);
        draw(-4);
        expect(particle.color.w).toBeCloseTo(bright);
        expect(particle.size.x).toBeCloseTo(particle.size.y);
        expect(particle.rotation).toBe(0);
        particle.velocity.set(-1, -1, 0);
        draw(-4);
        expect(particle.rotation).toBeCloseTo((-3 * Math.PI) / 4);
        // A cut brings the same streak to the eye before the next render.
        eye.position.z = -3.9;
        tellRigPlaced(eye, [], null);
        draw(-4);
        expect(particle.color.w).toBe(0);
    });
});

describe("the boost's flame", () => {
    it("hides the attached boost and lift with a passing car but leaves its trail", () => {
        const scene = new Scene();
        const body = new Group();
        const mount = new Group();
        scene.add(body);
        body.add(mount);
        const renderer = new BatchedRenderer();
        for (const flame of [
            readBoostFlame(),
            readLiftFlame(),
            readBoostBeads(camera),
        ]) {
            if (!(flame.system instanceof ParticleSystem))
                throw new Error("Missing flame system");
            const system = flame.system.clone();
            mount.add(system.emitter);
            renderer.addSystem(system);
        }
        const step = () => {
            renderer.update(1 / 60);
            return renderer.batches
                .flatMap((batch) => batch.getVisibleSystems())
                .map((system) => system.worldSpace);
        };
        expect(step()).toHaveLength(3);
        body.visible = false;
        expect(step()).toEqual([true]);
        body.visible = true;
        expect(step()).toHaveLength(3);
    });

    it("rides the nozzle and goes out within the jet, where the beads take over", () => {
        const flame = readBoostFlame().system;
        if (
            !(flame instanceof ParticleSystem) ||
            !(flame.startLife instanceof IntervalValue) ||
            !(flame.startSpeed instanceof IntervalValue)
        )
            throw new Error("the boost's flame is not ranges");
        //  Carried with the car, so at speed its licks stay in the jet and
        //  do not trail across the chain the beads lay in the world.
        expect(flame.worldSpace).toBe(false);
        //  The jet's length, 0.55 m, from Plumes.tsx.
        expect(flame.startSpeed.b * flame.startLife.b).toBeLessThanOrEqual(
            0.55,
        );
    });
});

describe("the lift's jet", () => {
    it("breaks into licks along its length, in the boost flame's batch, that swell as they fall", () => {
        const lift = readLiftFlame().system;
        const flame = readBoostFlame().system;
        if (
            !(lift instanceof ParticleSystem) ||
            !(flame instanceof ParticleSystem) ||
            !(lift.startLife instanceof IntervalValue) ||
            !(lift.startSpeed instanceof IntervalValue) ||
            !(lift.startSize instanceof IntervalValue)
        )
            throw new Error("the lift's flame is not ranges");
        //  One batch with the boost's flame: no draw of its own.
        expect(lift.material).toBe(flame.material);
        expect(lift.renderMode).toBe(flame.renderMode);
        //  Carried with the car, a jet under it and not a trail.
        expect(lift.worldSpace).toBe(false);
        //  It carries the jet's length past the short solid shells, about
        //  a metre down.
        const reach = lift.startSpeed.b * lift.startLife.b;
        expect(reach).toBeGreaterThanOrEqual(0.7);
        expect(reach).toBeLessThanOrEqual(1.4);
        //  Uneven: the largest lick about twice the smallest.
        expect(lift.startSize.b).toBeGreaterThanOrEqual(1.6 * lift.startSize.a);
    });

    it("is among the effects the court's particles hold", () => {
        expect(readCourtEffects(camera)).toContain(readLiftFlame());
    });

    it("streams no sparks beside its licks, so a lift alone draws one batch of fire", () => {
        const names = readCourtEffects(camera).map(({ name }) => name);
        expect(names).not.toContain("boost-sparks");
    });
});

/** How far an effect's particles reach from where it is thrown, metres, at
 *  the most: its cone's radius, its fastest flight and half its largest
 *  size, its start size grown by `growth` over its life. */
function readThrow(effect: ReturnType<typeof readSandKick>, growth = 1) {
    const system = effect.system;
    if (
        !(system instanceof ParticleSystem) ||
        !(system.startLife instanceof IntervalValue) ||
        !(system.startSpeed instanceof IntervalValue) ||
        !(system.startSize instanceof IntervalValue)
    )
        throw new Error("the effect's ranges are not intervals");
    const shape = system.emitterShape as unknown as {
        radius: number;
        angle: number;
    };
    return {
        reach:
            shape.radius +
            system.startSpeed.b * system.startLife.b +
            (system.startSize.b * growth) / 2,
        angle: shape.angle,
        size: [system.startSize.a, system.startSize.b],
    };
}

describe("the sand a car's tyres throw", () => {
    it.each([
        { name: "a jump's", effect: readJumpDust, dust: jumpDust },
        { name: "a landing tyre's", effect: readTyreDust, dust: tyreDust },
    ])(
        "throws $name dust at its own size, low and flat",
        ({ effect, dust }) => {
            const thrown = readThrow(effect());
            expect(thrown.size).toEqual(dust.size);
            //  Out along the floor, not up into the car.
            expect(thrown.angle).toBeGreaterThanOrEqual(1.4);
            //  Half its largest puff over the floor, so the floor cuts none.
            expect(readDustLift(dust)).toBeCloseTo(
                (dust.size[1] * dust.growth) / 2,
                9,
            );
        },
    );

    it("throws a hard landing's dust 0.7 to 1.2 m out from its tyre, a soft one's nearer", () => {
        /** The reach at a touchdown of `speed`, the ring widened by the
         *  landing's scale and each puff grown to its largest. */
        const reachAt = (speed: number) => {
            const dust = readLandingDust(speed, 1);
            if (!dust) throw new Error("no sand at a landing");
            const thrown = readThrow(readTyreDust(), tyreDust.growth);
            const shape = readTyreDust().system as unknown as {
                emitterShape: { radius: number };
            };
            return thrown.reach - shape.emitterShape.radius * (1 - dust.scale);
        };
        expect(reachAt(10)).toBeGreaterThanOrEqual(0.7);
        expect(reachAt(10)).toBeLessThanOrEqual(1.2);
        expect(reachAt(1.6)).toBeLessThanOrEqual(0.75 * reachAt(10));
    });

    it("throws a landing's dust as a pale kick of sand, low under the fenders", () => {
        const tyre = readTyreDust().system;
        const jump = readJumpDust().system;
        if (
            !(tyre instanceof ParticleSystem) ||
            !(jump instanceof ParticleSystem) ||
            !(tyre.startColor instanceof ConstantColor) ||
            !(jump.startColor instanceof ConstantColor)
        )
            throw new Error("the dusts have no constant colour");
        //  Sand, a step paler than the jump's dust, so it stands off the
        //  floor in the car's own shadow: lighter in every channel, and
        //  whiter.
        const kick = tyre.startColor.color;
        const dust = jump.startColor.color;
        expect(kick.x).toBeGreaterThan(dust.x);
        expect(kick.y).toBeGreaterThan(dust.y);
        expect(kick.z).toBeGreaterThan(dust.z);
        expect(kick.z / kick.x).toBeGreaterThan(dust.z / dust.x);
        expect(kick.x).toBeGreaterThan(kick.y);
        expect(kick.y).toBeGreaterThan(kick.z);
        //  Thick enough to read as a kick, still never a whole puff.
        expect(kick.w).toBeGreaterThanOrEqual(0.5);
        expect(kick.w).toBeLessThanOrEqual(0.7);
        //  Its largest puff, grown and lifted half its height off the
        //  floor, stays under a rear tyre's top, 0.3 m.
        expect(2 * readDustLift(tyreDust)).toBeLessThanOrEqual(0.3);
    });

    it.each([
        { name: "a jump's", effect: readJumpDust },
        { name: "the lift's wash", effect: readLiftWashDust },
    ])(
        "draws $name dust as a thin haze of the sand's own colour",
        ({ effect }) => {
            const system = effect().system;
            const jump = readJumpDust().system;
            if (
                !(system instanceof ParticleSystem) ||
                !(jump instanceof ParticleSystem) ||
                !(system.startColor instanceof ConstantColor) ||
                !(jump.startColor instanceof ConstantColor)
            )
                throw new Error("the dust has no constant colour");
            const { x, y, z, w } = system.startColor.color;
            expect([x, y, z]).toEqual([
                jump.startColor.color.x,
                jump.startColor.color.y,
                jump.startColor.color.z,
            ]);
            //  Thin: what is behind it shows through, so it reads as a haze
            //  and never as a drawn puff.
            expect(w).toBeLessThanOrEqual(0.4);
        },
    );
});
