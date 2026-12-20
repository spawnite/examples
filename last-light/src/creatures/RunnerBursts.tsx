import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { useEvent, useParticles, useWorld } from "@spawnite/engine";
import {
    measureLength,
    readRoomSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import type { Vector3Like } from "three";
import { playRunnerBurst } from "../effects/shadeBursts";
import { ShadeKind, shadeCapsules } from "../night/shades";
import {
    findOverlappingRunnerPlace,
    runnerBurstClearSeconds,
    RunnerBurstEvent,
} from "../night/siege";
import { burstSeenReach } from "../room";

//  The runner's bursts on a page, from the room's event: played where the
//  room says each burst, apart from the runner's herd, which waits on the
//  runner's model, so a page whose herd is still loading plays them too.
//  The room's removal alone takes the runner's body, as any creature's.

interface DrawnRunnerRing {
    x: number;
    z: number;
    radius: number;
    secondsLeft: number;
}

const runnerRadius = shadeCapsules[ShadeKind.Shade].radius;

/** Plays each runner's burst the room names on this page within
 *  `burstSeenReach` of its camera, its ring reaching past the post of the
 *  siege it burst at. */
export function RunnerBursts() {
    const particles = useParticles();
    const world = useWorld();
    const camera = useThree((state) => state.camera);
    // ponytail: The timer starts at receipt on a loaded page. A one-shot
    // deadline at sprite attachment and a replay effect reset would let
    // this follow the particle's actual lifetime across timeline changes.
    const rings = useRef<DrawnRunnerRing[]>([]);
    useFrame((_, deltaSeconds) => {
        // Particles simulate at most a tenth of a second even after a hitch.
        const elapsed = Math.min(deltaSeconds, 0.1);
        const active = rings.current;
        let kept = 0;
        for (const ring of active) {
            ring.secondsLeft -= elapsed;
            if (ring.secondsLeft > 0) active[kept++] = ring;
        }
        active.length = kept;
    });
    useEvent(RunnerBurstEvent, ({ record, entity }) => {
        if (readRoomSeconds(world) >= record.clearAtSeconds) return;
        if (camera.position.distanceTo(record) > burstSeenReach) return;
        const ring = {
            x: record.x,
            z: record.z,
            radius: runnerRadius,
            secondsLeft: runnerBurstClearSeconds,
        };
        if (findOverlappingRunnerPlace(ring, rings.current)) return;
        rings.current.push(ring);
        playRunnerBurst(particles, record, readToPost(entity, record));
    });
    return null;
}

/** Metres on the ground from `at` to the post of `siege`, the event's
 *  entity, which stands at its lantern; 0 where the page holds none, as
 *  every page holds every siege. */
function readToPost(siege: Entity | null, at: Vector3Like) {
    const post = siege?.get(TransformTrait)?.position;
    return post ? measureLength(post.x - at.x, post.z - at.z) : 0;
}
