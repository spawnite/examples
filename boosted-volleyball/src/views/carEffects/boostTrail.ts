import { arcCosine } from "@spawnite/engine/core";
import { MathUtils, Vector3, type Camera } from "three";
import type { Behavior, Particle } from "three.quarks";

/** A trail across the lens would cover the car. Fade over the last
 *  metre or so, using the squared distance already available. */
export function readTrailFade(distanceSquared: number) {
    return MathUtils.smoothstep(distanceSquared, 0.35 * 0.35, 1.6 * 1.6);
}

/** Stretch each world-space lick along its flight in the view. Keeping
 *  the ordinary billboard lets the trail, nozzle and lift share a draw.
 *  Runs after colour and size over life, which reset both each frame. */
export class BoostStreak implements Behavior {
    readonly type = "BoostStreak";
    private readonly camera: Camera;
    private readonly place = new Vector3();
    private readonly direction = new Vector3();

    constructor(camera: Camera) {
        this.camera = camera;
    }

    update(particle: Particle) {
        const view = this.camera.matrixWorldInverse;
        const { position, velocity, size, color } = particle;
        const at = this.place
            .set(position.x, position.y, position.z)
            .applyMatrix4(view);
        // The flame is premultiplied. Fade its light and cover together.
        color.multiplyScalar(0.48 * readTrailFade(at.lengthSq()));
        const flight = this.direction
            .set(velocity.x, velocity.y, velocity.z)
            .transformDirection(view);
        // Project the tangent at the particle, including the perspective
        // shift away from screen centre. A head-on lick stays round.
        const depth = Math.min(at.z, -0.01);
        const x = flight.x - (at.x * flight.z) / depth;
        const y = flight.y - (at.y * flight.z) / depth;
        const across = Math.sqrt(x * x + y * y);
        size.x *= 1 + 3 * Math.min(1, across);
        // End-on there is no projected direction to normalize.
        const turn =
            across > 0 ? arcCosine(MathUtils.clamp(x / across, -1, 1)) : 0;
        particle.rotation = y < 0 ? -turn : turn;
    }

    clone() {
        return new BoostStreak(this.camera);
    }

    toJSON() {
        return { type: this.type };
    }

    initialize() {
        // The emitter gives each lick its velocity.
    }

    frameUpdate() {
        // Each lick uses the current camera.
    }

    reset() {
        // No state survives a play.
    }
}
