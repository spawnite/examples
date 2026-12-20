import {
    readFlight,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { createCourtCache } from "../arena/courts";
import { Vector3, type Vector3Like } from "three";
import { findBall, launchBall, RallyPhase, RallyTrait } from "../ball/ball";

//  The ball after a point: it stays a physical ball, dead, and the sand
//  takes most of its speed, so it hops a few times smaller and stops
//  where it lies, never held in the air. Nothing can score with it or
//  touch it until the next serve holds it.

/** How the sand damps a dead ball: the share of its run along the sand
 *  and of its fall it keeps on each hop, the least rise a hop takes, so a
 *  flat landing skims rather than hopping a tick at a time, and the run
 *  below which a hop no taller than that stops the ball. Metres a second. */
export const deadHop = {
    along: 0.4,
    up: 0.3,
    leastUp: 0.8,
    restSpeed: 1.5,
};

/** The velocity a dead ball leaves the sand at after landing at
 *  `incoming`, or null where it stays where it lies. */
export function readDeadHop(
    incoming: Vector3Like,
    hop = deadHop,
): Vector3Like | null {
    const x = incoming.x * hop.along;
    const z = incoming.z * hop.along;
    const up = Math.abs(incoming.y) * hop.up;
    if (up < hop.leastUp && Math.hypot(x, z) < hop.restSpeed) return null;
    return { x, y: Math.max(up, hop.leastUp), z };
}

/** The velocity `ball` came down at, landing at `landedAtSeconds`: its
 *  flight a tick before, since a landed flight keeps none, written into
 *  `into`, since a step allocates nothing. */
export function readIncoming(
    world: World,
    ball: Entity,
    {
        landedAtSeconds,
        tickSeconds,
        into,
    }: { landedAtSeconds: number; tickSeconds: number; into: Vector3 },
): Vector3 {
    const flown = readFlight(world, ball, {
        atSeconds: landedAtSeconds - tickSeconds,
    });
    return flown ? into.copy(flown.velocity) : into.set(0, 0, 0);
}

const incoming = new Vector3();
const restingAt = new Vector3();
/** The landing each world's dead ball last came to rest on, so a ball at
 *  rest is read once rather than every tick until the serve. */
const restedLandings = createCourtCache<number>();

/** Hops a dead ball that has landed off the sand again, on the room, until
 *  it rests. */
export function bounceDeadBall(step: AuthoritativeStep) {
    const ball = findBall(step.world);
    if (ball?.get(RallyTrait)?.phase !== RallyPhase.Dead) return;
    const flown = readFlight(step, ball);
    const landedAt = flown?.landedAtSeconds ?? null;
    if (!flown || flown.isHeld || landedAt === null) return;
    if (restedLandings.get(step.world) === landedAt) return;
    //  Copied before the incoming read, which reads the flight again.
    restingAt.copy(flown.position);
    const hop = readDeadHop(
        readIncoming(step.world, ball, {
            landedAtSeconds: landedAt,
            tickSeconds: step.deltaSeconds,
            into: incoming,
        }),
    );
    if (hop) launchBall(step, { position: restingAt, velocity: hop });
    else restedLandings.set(step.world, landedAt);
}
