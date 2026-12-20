import type { AuthoritativeStep, Entity } from "@spawnite/engine/core";
import { readActiveCourt } from "../arena/courts";
import { spawnCar } from "../car/car";
import { readTuning } from "../tuning/tuning";
import type { SeatSpot } from "./match";
import type { Side } from "./sides";

//  What fills a seat no player holds. The match calls `spawnFiller` alone,
//  so the bots piece replaces this one function with a driven bot.

/** The seat a filler takes. */
export interface FillerSeat {
    side: Side;
    seat: number;
    spot: SeatSpot;
}

/** Spawns the car that fills `seat`, standing on its spot, and answers it.
 *  The match marks it a filler, and takes it away when the match ends or
 *  a joining player takes its wheel. For now an idle car. */
export function spawnFiller(
    step: AuthoritativeStep,
    { spot }: FillerSeat,
): Entity {
    return spawnCar(
        step,
        { ...spot, court: readActiveCourt(step.world) },
        readTuning(step.world),
    );
}
