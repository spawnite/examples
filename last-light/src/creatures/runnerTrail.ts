import { type ParticleHandle, type ParticleSpawner } from "@spawnite/engine";
import { Group, Object3D, type Vector3 } from "three";
import { runnerFlash, runnerRings, runnerTrail } from "../effects/effectFiles";

//  The runner's trail: green fire streaming off its back as it sprints at
//  the lantern, which no other kind draws, so a player picks it out of a
//  pack. It is a cue under the art rule's parity, so no quality level
//  draws it differently. Each runner's rides an object of its own under
//  the herd's group through the scene's `Particles`, which holds
//  `runnerEffects`.

/** The effects a runner plays, its trail and its burst's ring, for a
 *  scene's `<Particles effects>`. */
export const runnerEffects = [
    runnerTrail,
    ...runnerRings.map(({ effect }) => effect),
    runnerFlash,
];

/** What the herd reads of one runner this frame for its trail. */
export interface RunnerTrailRead {
    /** Its upper back, in the world, as the page draws it. */
    back: Vector3;
    isDying: boolean;
    /** Whether it stands planted at the lantern for its swell, where its
     *  fire gathers into its chest. */
    isPlanted: boolean;
    /** Whether it stands still, its fire held in until it runs. */
    isStill: boolean;
}

/** One runner's trail. */
interface Trail {
    rider: Object3D | null;
    handle: ParticleHandle | null;
    /** The frame it was last read on. */
    frame: number;
}

/** A herd's runners' trails, each riding an object in `group`, which
 *  stands at the scene's origin as the herd's draws do, so each object's
 *  place is the world's. */
export class RunnerTrails {
    readonly group = new Group();
    private readonly trails = new Map<object, Trail>();
    private frame = 0;
    /** The handle a follow returns while the scene's particles still
     *  load, once known: one shared handle that plays nothing, where a
     *  live follow returns a new one each call. */
    private dead: ParticleHandle | null = null;
    private isLive = false;

    constructor(private readonly particles: ParticleSpawner) {
        this.group.name = "runner trails";
    }

    /** Starts a frame: a runner no `step` reads before `end` loses its
     *  trail. */
    begin() {
        this.frame++;
    }

    /** Steps the trail of the runner `key` names. */
    step(key: object, read: RunnerTrailRead) {
        let trail = this.trails.get(key);
        if (!trail) {
            trail = { rider: null, handle: null, frame: this.frame };
            this.trails.set(key, trail);
        }
        trail.frame = this.frame;
        if (read.isDying || read.isPlanted || read.isStill) {
            this.stop(trail);
            return;
        }
        if (!trail.rider) {
            trail.rider = new Object3D();
            this.group.add(trail.rider);
        }
        trail.rider.position.copy(read.back);
        trail.handle ??= this.follow(trail.rider);
    }

    /** A live handle of the trail following `rider`, or null while the
     *  scene's particles still load, so the next frame follows again.
     *  ponytail: a follow before the particles load returns a handle that
     *  plays nothing and says nothing, so two follows tell it from a live
     *  one. A handle that attaches once they load lifts it. */
    private follow(rider: Object3D): ParticleHandle | null {
        const handle = this.particles.follow(runnerTrail, rider);
        if (this.isLive) return handle;
        if (this.dead) {
            if (handle === this.dead) return null;
            this.isLive = true;
            return handle;
        }
        const again = this.particles.follow(runnerTrail, rider);
        if (again === handle) {
            this.dead = handle;
            return null;
        }
        handle.stop();
        this.isLive = true;
        return again;
    }

    /** Ends a frame: the trails of every runner no `step` read go. */
    end() {
        for (const [key, trail] of this.trails) {
            if (trail.frame === this.frame) continue;
            this.stop(trail);
            this.trails.delete(key);
        }
    }

    /** Stops every trail. */
    dispose() {
        for (const trail of this.trails.values()) this.stop(trail);
        this.trails.clear();
    }

    /** Ends the trail's emission, its fire in the air burning out where
     *  it rose, and lets its rider go. */
    private stop(trail: Trail) {
        trail.handle?.stop();
        trail.handle = null;
        if (trail.rider) this.group.remove(trail.rider);
        trail.rider = null;
    }
}
