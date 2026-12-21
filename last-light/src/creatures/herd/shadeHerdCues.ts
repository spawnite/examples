import { castCoverRay, type World } from "@spawnite/engine";
import { Ray, Vector3 } from "three";
import { CastingTrait } from "@spawnite/engine/abilities";
import type { ShadeBake, SkinnedPoint } from "../shadeBake";
import { ThrowerClip } from "../kinds";
import { brandCharge, type CasterCueRead } from "../casterCues";
import type { RunnerTrailRead } from "../runnerTrail";
import type { Drawn } from "./shadeHerdDrawn";
import { carry } from "./shadeHerdCarry";

const cueRead: CasterCueRead = {
    palm: new Vector3(),
    eye: new Vector3(),
    clear: Infinity,
    hurlSeconds: -1,
    isDying: false,
    isFlinching: false,
    shrugSeconds: -1,
};

const trailRead: RunnerTrailRead = {
    back: new Vector3(),
    isDying: false,
    isPlanted: false,
    isStill: false,
};

/** Metres a second under which a runner stands still and trails no fire:
 *  the herd picks a moving clip above it (`readCommonPick`). */
const trailFromSpeed = 0.4;

/** What a runner's trail reads of `drawn` this frame, its clip's rows
 *  already read into `clipRows` and `fadingRows`: written into one record,
 *  which the trail copies from. */
export function readRunnerTrailFrame(
    drawn: Drawn,
    bake: ShadeBake,
    back: SkinnedPoint,
) {
    carry(bake, back, drawn, trailRead.back);
    trailRead.isDying = drawn.dying >= 0;
    //  Its swell as this frame reads it, from the room's moment.
    trailRead.isPlanted = drawn.swell >= 0;
    trailRead.isStill = drawn.speed <= trailFromSpeed;
    return trailRead;
}

/** What a caster's cues read of `drawn` this frame, its clip's rows
 *  already read into `clipRows` and `fadingRows`: written into one record,
 *  which the cues copy from. */
export function readCueRead(
    world: World,
    drawn: Drawn,
    bake: ShadeBake,
    palm: SkinnedPoint,
    eye: Vector3,
) {
    const read = cueRead;
    carry(bake, palm, drawn, read.palm);
    read.eye.copy(eye);
    read.clear = readClearToEye(world, drawn, read.palm, eye);
    read.isDying = drawn.dying >= 0;
    read.isFlinching = drawn.hit >= 0;
    //  A cast the hunt started in its place flares nothing.
    read.shrugSeconds =
        drawn.entity.get(CastingTrait)?.request === drawn.shrugRequest
            ? drawn.shrug
            : -1;
    read.hurlSeconds = drawn.clip === ThrowerClip.Throw ? drawn.lunge : -1;
    return read;
}

const clearRay = new Ray();

/** Metres the line from `palm` toward `eye` runs before it meets cover
 *  (the ground, a trunk, a wall), within the charge's stand-off: Infinity
 *  where it meets none, so a palm hidden behind cover keeps its glow
 *  hidden. */
function readClearToEye(
    world: World,
    drawn: Drawn,
    palm: Vector3,
    eye: Vector3,
) {
    clearRay.origin.copy(palm);
    clearRay.direction.subVectors(eye, palm);
    if (clearRay.direction.lengthSq() === 0) return Infinity;
    clearRay.direction.normalize();
    const hit = castCoverRay(world, {
        ray: clearRay,
        range: brandCharge.toEye,
        asEntity: drawn.entity,
    });
    return hit ? hit.distance : Infinity;
}
