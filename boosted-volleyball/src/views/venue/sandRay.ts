import {
    cameraPosition,
    clamp,
    float,
    length,
    max,
    mix,
    positionView,
    positionWorld,
    smoothstep,
    vec2,
    vec3,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { homeStage, practiceStep } from "../lobby/lobbyStage";
import { beachView } from "../light/seasideLight";

//  The beach's fine grain lies on rays from a fixed eye, so each mark is
//  round on the screen and stays on its own sand as the camera drifts. A
//  ray from any eye but the camera's own smears the marks into streaks.

/** What the rays read of one pixel of sand. */
export interface SandRayInput {
    /** The sand, in the world. */
    at: Node<"vec3">;
    /** The camera, in the world. */
    camera: Node<"vec3">;
    /** The sand as the camera sees it, its depth along -z. */
    seen: Node<"vec3">;
}

/** Meters ahead of the eye where perspective stops and the rays ease into
 *  a tangent, so no row behind the eye stretches into a stripe. Tall
 *  windows see the sand from about here on. */
const knee = 0.5;

/** Meters along x the camera moves at either page's mark before the rays'
 *  eye follows. The drift sways it by 2 mm. */
const slack = 0.05;

/** The ray from `eye`, which looks along +x, to the sand at `at`. */
function castRay(at: Node<"vec3">, eye: Node<"vec3">): Node<"vec2"> {
    const ahead = at.x.sub(eye.x);
    const close = max(float(knee).sub(ahead), 0);
    const span = ahead.add(close.mul(close).div(knee * 2));
    return vec2(
        at.z.sub(eye.z).div(span),
        at.y
            .sub(eye.y)
            .div(max(ahead, knee))
            .sub(close.mul(eye.y).div(knee * knee)),
    );
}

/** The grain projection and the strip by the sea, measured from Home. */
export function readSandRay({
    at = positionWorld,
    camera = cameraPosition,
    seen = positionView,
}: Partial<SandRayInput> = {}) {
    const home = vec3(...homeStage.eye.toArray());
    // Practice backs up past Home's mark. Take the rays' eye along in step
    // with the camera. It rests on each page's own mark within `slack`, so
    // the idle drift never moves a grain.
    const retreat = clamp(
        home.x
            .sub(camera.x)
            .sub(slack)
            .div(-practiceStep.x - 2 * slack),
        0,
        1,
    );
    const eye = home.add(vec3(...practiceStep.toArray()).mul(retreat));
    // The showroom looks across the beach from another angle, tens of
    // meters off, so it uses its own view rays. They run right to left, the
    // other way from the pinned rays, and a blend of the two smears.
    const away = length(camera.xz.sub(eye.xz));
    const viewRay = vec2(seen.x.negate(), seen.y).div(
        max(seen.z.negate(), 0.01),
    );
    const isFar = smoothstep(6, 9, away).mul(beachView);
    // The upward tilt on Practice enlarges grains at the near edge.
    // Compensate along the move, leaving Home and the showroom alone.
    const nearRay = castRay(at, eye).mul(
        retreat.mul(beachView).mul(0.03).add(1),
    );
    const ray = mix(nearRay, viewRay, isFar);
    // The parked views see the slope almost edge on. Keep a grain about
    // 1.4 pixels wide at 1080p without resizing the showroom's grain.
    const parked = beachView.sub(isFar);
    return {
        ray,
        parked,
        shoreUv: ray.mul(mix(float(0.68), float(1.28), parked)),
        shore: mix(castRay(at, home).x, viewRay.x, isFar),
    };
}
