import {
    addController,
    control,
    readTickRate,
    Simulation,
    writeInput,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    runAuthoritativeSystemForTest,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { driving } from "../../src/car/inputs";
import { isKickoffHeld } from "../../src/practice/drills";

const shotDrivers = new WeakMap<World, Entity>();

/** Steps through the held shot's kickoff hold, then steers `car` one tick
 *  where it stands, the input that launches the shot on the next step. */
export function startShot(made: CreateTestWorldResult, car: Entity) {
    const limit = readTickRate(made.world) * 2;
    for (let tick = 0; tick < limit && isKickoffHeld(made.world); tick++)
        made.step();
    writeFirstInput(made, car);
}

/** Steers `car` one tick where it stands, the first input a held shot
 *  waits for. A room controller the test puts on the car writes it, since
 *  a player's input comes from the player's page, and a steer at rest
 *  leaves the car on its spawn. */
export function writeFirstInput(made: CreateTestWorldResult, car: Entity) {
    for (const value of [1, 0]) writeDriverInput(made, car, "steer", value);
}

/** Writes one of `car`'s driving inputs from the test's room controller,
 *  which holds until the next write. */
export function writeDriverInput(
    made: CreateTestWorldResult,
    car: Entity,
    input: "steer" | "throttle",
    value: number,
) {
    const steerer = takeShotDriver(made, car);
    runAuthoritativeSystemForTest(made, (step) =>
        writeInput(step, steerer, { handle: driving.inputs[input], value }),
    );
}

/** A tap that arrived after its held ticks had already run. */
export function writeLatePress(made: CreateTestWorldResult, car: Entity) {
    const driver = takeShotDriver(made, car);
    runAuthoritativeSystemForTest(made, (step) =>
        writeInput(step, driver, {
            handle: driving.inputs.jumpPress,
            value: true,
        }),
    );
}

function takeShotDriver(made: CreateTestWorldResult, car: Entity) {
    let driver = shotDrivers.get(made.world);
    if (!driver) {
        driver = runAuthoritativeSystemForTest(made, (step) => {
            const controller = addController(step, { name: "Shot driver" });
            control(step, controller, car, {
                simulation: Simulation.Server,
                context: driving.contexts.car,
            });
            return controller;
        });
        shotDrivers.set(made.world, driver);
    }
    return driver;
}
