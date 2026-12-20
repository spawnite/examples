import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Color } from "three";
import {
    Emitter,
    ModelView,
    setExposureWeight,
    TransformTrait,
    useTrait,
    type EntityViewProps,
} from "@spawnite/engine";
import { hashNumbers } from "@spawnite/engine/core";
import { coalGlow } from "../forest/propMaterials";
import { nightScreenExposure } from "../scenes/forestLooks";
import { useFrameSieges } from "../night/frameSieges";
import { useGroundTilt } from "../forest/useGroundTilt";
import { coalSparks } from "../effects/coalSparks";
import { createGroundGlow, groundGlowSquare } from "../effects/groundGlow";
import { EmberCoalPendingTrait, EmberCoalTrait } from "./traits";

//  An ember coal as a page draws it: the coal model laid along the slope
//  it fell on, its core glowing through the char and breathing slowly, a
//  soft heat glow on the ground round it, and a few sparks lifting off it,
//  bigger the more ember it holds, so a player finds it in the dark and
//  reads a breaker's coal from a shade's. It glows in the picture and
//  lights nothing: the design keeps it out of the rules' light, and a
//  light on each coal would cost a shading slot. A cue, so it draws the same at
//  every quality level. It draws nothing while its shade's body unravels,
//  and shows on the room tick it stands, as every page reads it.

/** The core's colour at rest, which the breath scales. */
const glowAtRest = coalGlow.color.clone();
const breath = new Color();

/** Seconds of one breath, and how far it swells and dims either side:
 *  estimates, slow enough to read as heat and not as a blink. */
const breathSeconds = 2.6;
const breathShare = 0.3;

/** The heat on the ground round a coal at rest, which breathes with the
 *  core; each coal lays its own, since the night's share is its own. Pure,
 *  with no blue, so the Deep's night grade spares it. */
const groundGlowAtRest = new Color("#ff6a00").multiplyScalar(0.5);
/** The frame's clock the shared core was last set at, so the first coal's
 *  view sets it and every other view's frame skips it. */
let breathedAt = -1;
/** The breath's swell at that clock, which each coal's ground glow takes. */
let swell = 1;

/** The glow's strengths for the lamp share where the coal lies, `night`,
 *  from 0 by day to 1. Both glows are held through the frame's exposure,
 *  so they draw as at an exposure of 1, and were tuned under the night's:
 *  `glow` keeps the checks at that look at every hour, and `ground`, the
 *  light the coal throws on the ground, follows the share as every lamp's
 *  pool does, none by day. */
export function measureCoalGlow(night: number) {
    const glow = nightScreenExposure;
    return { glow, ground: glow * night };
}

/** A coal's own ground glow, held through the frame's exposure as its
 *  core is, its night share set each frame by its view. */
export function createCoalGroundGlow() {
    const made = createGroundGlow("coal-ground-glow", groundGlowAtRest);
    setExposureWeight(made, 0);
    return made;
}

/** Metres across the ground glow, at the coal's own scale: an estimate,
 *  about three times the coal, read at night from 8 m. */
const groundGlowSize = 0.9;
/** Metres either side of the coal the slope is read over. */
const slopeReach = 0.3;

/** How much larger than the model a coal of `count` ember lies: a shade's
 *  one about 0.5 m across and 0.13 m tall, so it stands over the Deep's
 *  grass, a breaker's five a tenth more, and the wedge's thirteen a sixth
 *  more. Estimates, read at night from the game's camera at 8 m: a coal
 *  the model's own 0.3 m hid in the grass there. */
function measureCoalScale(count: number) {
    return 1.5 + 0.1 * Math.sqrt(Math.max(count, 1));
}

/** One ember coal. */
export function EmberCoalView({ entity }: EntityViewProps) {
    const sieges = useFrameSieges();
    const coal = useTrait(entity, EmberCoalTrait);
    const isPending = useTrait(entity, EmberCoalPendingTrait) !== undefined;
    const at = useTrait(entity, TransformTrait)?.position;
    const x = at?.x ?? 0;
    const z = at?.z ?? 0;
    //  Bedded along the slope it fell on, its glow lying on the ground.
    const tilt = useGroundTilt({ x, z }, slopeReach);
    const groundGlow = useMemo(() => createCoalGroundGlow(), []);
    useEffect(() => () => groundGlow.dispose(), [groundGlow]);
    //  Every coal shares the core's material, so one view sets its colour a
    //  frame; each sets its own ground glow by the night where it lies.
    useFrame(({ clock }) => {
        const strengths = measureCoalGlow(sieges.readLampShareAt(x, z));
        if (clock.elapsedTime !== breathedAt) {
            breathedAt = clock.elapsedTime;
            swell =
                1 +
                breathShare *
                    Math.sin((clock.elapsedTime * Math.PI * 2) / breathSeconds);
            coalGlow.color.copy(
                breath.copy(glowAtRest).multiplyScalar(swell * strengths.glow),
            );
        }
        groundGlow.color.copy(
            breath
                .copy(groundGlowAtRest)
                .multiplyScalar(swell * strengths.ground),
        );
    });
    if (!coal || isPending) return null;
    const spin =
        hashNumbers(Math.round(x * 10), Math.round(z * 10)) * Math.PI * 2;
    return (
        <group quaternion={tilt}>
            <group rotation-y={spin} scale={measureCoalScale(coal.count)}>
                <ModelView name="ember-coal" />
                <mesh
                    geometry={groundGlowSquare}
                    material={groundGlow}
                    position={[0, 0.015, 0]}
                    rotation-x={-Math.PI / 2}
                    scale={groundGlowSize}
                    renderOrder={1}
                />
                <group position={[0, 0.05, 0]}>
                    <Emitter effect={coalSparks} />
                </group>
            </group>
        </group>
    );
}
