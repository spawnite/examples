import { useFrame } from "@react-three/fiber";
import { Color } from "three";
import {
    GlowSprite,
    ModelView,
    TransformTrait,
    useTrait,
    useWorld,
    type EntityViewProps,
} from "@spawnite/engine";
import { hashNumbers } from "@spawnite/engine/core";
//  The sack's model, registered with its painted materials.
import "../models";
import { sackGlow } from "../forest/propMaterials";
import { useGroundTilt } from "../forest/useGroundTilt";
import { createGroundGlow, groundGlowSquare } from "../effects/groundGlow";
import { readLampShare, readNightClock } from "../night/clock";
import { emberAt, emberSize } from "./cargoSack";

//  A cargo bag as a page draws it: the cargo sack, a tied burlap sack
//  about 0.65 m across and 0.55 m tall, laid along the slope it fell on and
//  turned its own way, its knot binding an ember that glows, and the
//  ember's warmth on the ground round it at night, so a player finds it
//  in the dark from any side. It glows in the picture and lights nothing. A cue, so it
//  draws the same at every quality level.

/** Metres either side of the bag the slope is read over: about half its
 *  width. */
const slopeReach = 0.3;

/** The ember's warmth on the ground round the sack at night: a softer
 *  amber than a coal's heat, which read as a red disc at a coal's
 *  strength, and steady, where a coal's breathes. */
const poolAtNight = new Color("#ff7a30").multiplyScalar(0.3);
const groundGlow = createGroundGlow("sack-ground-glow", poolAtNight);
/** The share the pool's colour was last written at, so the first bag's
 *  view of a frame writes it and every other's skips it. */
let writtenShare = -1;
/** Metres across the warmth: an estimate, past the sack's 0.65 m on every
 *  side, so it shows round the sack from any side at night. */
const groundGlowSize = 1.3;

/** One cargo bag. */
export function CargoBagView({ entity }: EntityViewProps) {
    const world = useWorld();
    const at = useTrait(entity, TransformTrait)?.position;
    const x = at?.x ?? 0;
    const z = at?.z ?? 0;
    const tilt = useGroundTilt({ x, z }, slopeReach);
    //  The pool follows the lamps' share, none by day: one material lays
    //  every sack's, so it takes the world's share.
    useFrame(() => {
        const share = readLampShare(readNightClock(world));
        if (share === writtenShare) return;
        writtenShare = share;
        groundGlow.color.copy(poolAtNight).multiplyScalar(share);
    });
    const spin =
        hashNumbers(Math.round(x * 10), Math.round(z * 10)) * Math.PI * 2;
    return (
        <group quaternion={tilt}>
            <group rotation-y={spin}>
                <ModelView name="cargo-sack" />
                <GlowSprite
                    position={emberAt}
                    color={sackGlow.color}
                    intensity={1}
                    size={emberSize}
                />
                <mesh
                    geometry={groundGlowSquare}
                    material={groundGlow}
                    position={[0, 0.015, 0]}
                    rotation-x={-Math.PI / 2}
                    scale={groundGlowSize}
                    renderOrder={1}
                />
            </group>
        </group>
    );
}
