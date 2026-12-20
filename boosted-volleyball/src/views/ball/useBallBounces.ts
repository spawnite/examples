import {
    FlightLaunchedEvent,
    FlightTrait,
    readGameSeconds,
    readTickRate,
    readTrait,
    simulateFlight,
    useEvent,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { useRef } from "react";
import { readArena } from "../../arena/arena";
import { BallTrait } from "../../ball/ball";
import {
    createBounceWatch,
    noteLaunch,
    noteRecord,
    takeBounces,
    type BounceWatch,
    type HeardBounce,
} from "../../sound/bounce";

const none: readonly HeardBounce[] = [];

/** A reader of `ball`'s bounces the drawn ball reached since its last call,
 *  each once, at `drawnSeconds`, the drawn ball's moment: call it each
 *  frame. */
export function useBallBounces(ball: Entity) {
    const world = useWorld();
    const watchRef = useRef<BounceWatch | null>(null);
    const watch = (watchRef.current ??= createBounceWatch());
    //  Each launch the room makes, in order: the record holds the last alone.
    useEvent(FlightLaunchedEvent, ({ record, entity }) => {
        if (entity === ball) noteLaunch(watch, record, { isConfirmed: true });
    });
    return (drawnSeconds: number | undefined): readonly HeardBounce[] => {
        const record = readTrait(ball, FlightTrait);
        const built = readTrait(ball, BallTrait);
        const arena = readArena(world);
        if (!record || !built || !arena) return none;
        noteRecord(watch, record);
        const tickSeconds = 1 / readTickRate(world);
        return takeBounces(watch, drawnSeconds ?? readGameSeconds(world), {
            flight: {
                tickSeconds,
                gravity: record.gravity,
                drag: built.drag,
                radius: built.radius,
                net: { thickness: arena.netThickness, height: arena.netHeight },
            },
            fly: ({ position, velocity }) =>
                simulateFlight(world, ball, {
                    position,
                    velocity,
                    seconds: tickSeconds,
                }),
        });
    };
}
