import {
    AnimationClip,
    PropertyBinding,
    Quaternion,
    type KeyframeTrack,
    type Object3D,
} from "three";
import { quietRun } from "../controls/gait";

const fingers = /Thumb|Index|Middle|Ring|Pinky/;
const arms = /Arm|Wrist|Shoulder/;
const tolerance = 1e-4;

/** Whether a track only holds its bone where the file already has it. */
function isAtRest({ name, values }: KeyframeTrack, rig: Object3D) {
    const { nodeName, propertyName } = PropertyBinding.parseTrackName(name);
    const node = rig.getObjectByName(nodeName);
    const property = node?.[propertyName as "position" | "quaternion"];
    if (!property) return false;
    const rest = property.toArray();
    return values.every(
        (value, index) =>
            Math.abs(value - rest[index % rest.length]) < tolerance,
    );
}

function findClip(clips: readonly AnimationClip[], name: string) {
    const found = clips.find((clip) => clip.name === name);
    if (!found) throw new Error(`Market islander needs the ${name} clip`);
    return found;
}

/** Fingers part of the way from the file's flat hand to the run's fist, a
 *  shape that suits both a walk and a wait. */
function curlFingers(run: AnimationClip, rig: Object3D) {
    return run.tracks.flatMap(({ name, values }) => {
        const { nodeName, propertyName } = PropertyBinding.parseTrackName(name);
        const finger = rig.getObjectByName(nodeName);
        if (!finger || propertyName !== "quaternion" || !fingers.test(name))
            return [];
        const fist = new Quaternion().fromArray(values);
        return {
            name: nodeName,
            turn: finger.quaternion.clone().slerp(fist, 0.6),
        };
    });
}

function createClips(clips: AnimationClip[], rig: Object3D) {
    const trim = (
        clip: AnimationClip,
        keeps: (track: KeyframeTrack) => boolean,
    ) => new AnimationClip(clip.name, clip.duration, clip.tracks.filter(keeps));
    const moves = (track: KeyframeTrack) => !isAtRest(track, rig);
    const turns = (track: KeyframeTrack) => track.name.endsWith(".quaternion");
    // An empty hand keeps one shape, set once on the body as `curl`.
    const isBody = (track: KeyframeTrack) =>
        !fingers.test(track.name) && moves(track);
    return {
        idle: trim(findClip(clips, "idle"), isBody),
        run: trim(quietRun(findClip(clips, "run")), isBody),
        // Keep the running legs under the crate pose. The file's carry clip
        // also keys the feet at rest, so playing it whole would slide them.
        // An arm it holds at rest stays in, or the run would swing it, and so
        // does a finger, or it would show the curl.
        hold: trim(
            findClip(clips, "carry-crate"),
            (track) =>
                arms.test(track.name) ||
                (fingers.test(track.name) && turns(track)),
        ),
        pack: trim(
            findClip(clips, "press"),
            (track) =>
                moves(track) || (fingers.test(track.name) && turns(track)),
        ),
        curl: curlFingers(findClip(clips, "run"), rig),
    };
}

const made = new WeakMap<AnimationClip[], ReturnType<typeof createClips>>();
/** A file's clips for the crowd, with only the tracks that move something.
 *  Two thirds of the bones are fingers, and each track costs every frame. */
export function readCrowdClips(clips: AnimationClip[], rig: Object3D) {
    const known = made.get(clips);
    if (known) return known;
    const trimmed = createClips(clips, rig);
    made.set(clips, trimmed);
    return trimmed;
}
