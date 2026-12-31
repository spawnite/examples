// @vitest-environment node
import {
    flight,
    launchFlight,
    readTrait,
    requireAuthority,
    RigidBodyType,
    setGravity,
    spawn,
    sphere,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { it, runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { readCurveRadius } from "../../src/arena/surface";
import { MachineSetLimit, readMachineSet } from "../../src/bots/machine";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The ball machine's set at the net: straight up from its spot on the
//  drill's half, to the Set group's height, under the ball's own gravity
//  and drag.

/** The default court, as the room applies it. */
const court = readArenaNumbers(tuningDefaults);
const radius = tuningDefaults.ballRadius;

describe("the machine's set", () => {
    it("stands at its distance from the net wall on the drill's half, straight up", () => {
        const orange = readMachineSet(tuningDefaults, -1, court);
        expect(orange.position).toEqual({
            x: -tuningDefaults.drillSetFromNet,
            y: tuningDefaults.machineLaunchHeight,
            z: 0,
        });
        expect(orange.velocity.x).toBe(0);
        expect(orange.velocity.z).toBe(0);
        expect(orange.velocity.y).toBeGreaterThan(0);
        expect(readMachineSet(tuningDefaults, 1, court).position.x).toBe(
            tuningDefaults.drillSetFromNet,
        );
        expect(orange.limits).toEqual([]);
    });

    for (const [name, tuning] of [
        ["the defaults", tuningDefaults],
        [
            "a heavy, draggy ball set high",
            {
                ...tuningDefaults,
                ballGravity: 12,
                ballDrag: 0.01,
                setRise: 13.5,
            },
        ],
        ["no drag", { ...tuningDefaults, ballDrag: 0 }],
    ] as const)
        it(`tops out the set's rise over its launch in the engine's own flight, with ${name}`, ({
            createTestWorld,
        }) => {
            const made = createTestWorld();
            const { world, step } = made;
            setGravity(requireAuthority(world), {
                x: 0,
                y: -tuning.ballGravity,
                z: 0,
            });
            const set = readMachineSet(tuning, -1, readArenaNumbers(tuning));
            let ball: Entity | undefined;
            runAuthoritativeSystemForTest(made, (authority) => {
                ball = spawn(authority, {
                    position: [set.position.x, set.position.y, set.position.z],
                    body: {
                        bodyType: RigidBodyType.Kinematic,
                        motion: flight({ drag: tuning.ballDrag }),
                    },
                    collider: { shape: sphere({ radius: tuning.ballRadius }) },
                });
                launchFlight(authority, ball, set.velocity, {
                    position: set.position,
                });
            });
            if (!ball) throw new Error("No ball.");
            let top = -Infinity;
            for (let tick = 0; tick < 600; tick++) {
                step();
                const y = readTrait(ball, TransformTrait)?.position.y;
                if (y !== undefined) top = Math.max(top, y);
            }
            expect(top).toBeCloseTo(
                tuning.machineLaunchHeight + tuning.setRise,
                1,
            );
        });
});

describe("the set against the court", () => {
    it("tops out a ball's radius under the roof that stands lower than the set's apex", () => {
        const set = readMachineSet({ ...tuningDefaults, setRise: 15.5 }, -1, {
            ...court,
            roofHeight: 10,
        });
        expect(set.apex).toBeCloseTo(10 - 2 * radius, 6);
        expect(set.limits).toEqual([MachineSetLimit.Roof]);
    });

    it("stands inside the end wall of a short court", () => {
        const set = readMachineSet(
            { ...tuningDefaults, drillSetFromNet: 20 },
            -1,
            {
                ...court,
                length: 32,
            },
        );
        //  Off the end wall's foot curve where it is wider than the ball.
        const curve = readCurveRadius({ ...court, length: 32 });
        expect(set.position.x).toBeCloseTo(
            -(16 - Math.max(radius, curve) - 0.01),
            6,
        );
        expect(set.limits).toEqual([MachineSetLimit.EndWall]);
    });

    it("launches at least a radius under the apex when the roof stands over the launch height", () => {
        // A small ball clears this roof without lowering the launch.
        const ballRadius = 1.15;
        const set = readMachineSet(
            {
                ...tuningDefaults,
                ballRadius,
                machineLaunchHeight: 6,
                setRise: 3,
            },
            -1,
            { ...court, roofHeight: 8 },
        );
        const ceiling = 8 - 2 * ballRadius;
        expect(set.position.y).toBeCloseTo(ceiling - ballRadius, 6);
        expect(set.apex).toBeCloseTo(ceiling, 2);
        expect(set.velocity.y).toBeGreaterThan(1);
        expect(set.limits).toEqual([
            MachineSetLimit.Roof,
            MachineSetLimit.Launch,
        ]);
    });

    it("launches no faster than the ball's speed cap, and tops out lower", () => {
        const tuning = { ...tuningDefaults, setRise: 17.5, ballSpeedCap: 12 };
        const set = readMachineSet(tuning, -1, { ...court, roofHeight: 30 });
        expect(set.velocity.y).toBe(12);
        expect(set.apex).toBeLessThan(tuning.machineLaunchHeight + 17.5);
        expect(set.limits).toEqual([MachineSetLimit.SpeedCap]);
    });

    it("stands clear of the angled top edge, a ball's radius off its face at the apex", () => {
        const low = { ...court, length: 32, roofHeight: 10, topEdge: 6 };
        const set = readMachineSet(
            { ...tuningDefaults, drillSetFromNet: 20 },
            -1,
            low,
        );
        //  The face's plane: |x| + y = L/2 + roof - topEdge / √2.
        const reach = Math.abs(set.position.x);
        const clearance =
            (low.length / 2 -
                reach +
                (low.roofHeight - set.apex) -
                6 / Math.SQRT2) /
            Math.SQRT2;
        expect(clearance).toBeGreaterThanOrEqual(radius + 0.01 - 1e-6);
        expect(set.limits).toEqual([
            MachineSetLimit.EndWall,
            MachineSetLimit.Roof,
        ]);
    });

    it("names every bound it applied", () => {
        const set = readMachineSet(
            {
                ...tuningDefaults,
                setRise: 15.5,
                ballGravity: 15,
                ballSpeedCap: 10,
            },
            -1,
            { ...court, roofHeight: 10 },
        );
        expect(set.limits).toEqual([
            MachineSetLimit.Roof,
            MachineSetLimit.SpeedCap,
        ]);
    });
});
