import type { Texture } from "three";
import {
    abs,
    cameraPosition,
    cameraViewMatrix,
    dFdx,
    dFdy,
    float,
    Fn,
    fwidth,
    If,
    length,
    mix,
    mx_noise_float,
    normalize,
    positionWorld,
    select,
    sin,
    smoothstep,
    texture,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";

/** The wind ripples' wavelength, metres, and how far their crests lean
 *  off the court's width. */
const rippleWavelength = 0.85;
const rippleSlant = 0.25;

/** 1 while a pixel spans under a seventh of a ripple, 0 past a half,
 *  so the bands fade before they alias. */
function fadeOutSpan(span: Node<"float">) {
    return float(1).sub(smoothstep(0.15, 0.5, span));
}

/** The photographed sand's two maps: its brightness and its normal. */
export interface SandMaps {
    shade: Texture;
    normal: Texture;
}

/** The sand's surface: how bright it is at each point against its tone,
 *  and the slope of its surface along x and z, so the floodlights find
 *  its rake and tyre marks and its grain. */
export interface SandSurface {
    /** The scan's brightness over its mean, 1 on average. */
    grain: Node<"float">;
    /** The broad drifts' shading, about 1, for the grain's product. */
    drifts: Node<"float">;
    /** Wind ripples across the court, -1 to 1, gone where a pixel spans
     *  more than a few of them. */
    ripple: Node<"float">;
    /** Broad patches some 14 m across, -1 to 1, for the floods' uneven
     *  spill. */
    dapple: Node<"float">;
    slope: Node<"vec2">;
}

/** Metres from the eye the finer grain reaches. */
const fineReach = 12;

/** How much of the sand's decoration a quality level draws. */
export interface SandSurfaceOptions {
    /** Whether the level draws the ground's detail, as the engine's
     *  `groundDetail` says: the finer grain. Without it the sand keeps its
     *  hue, its pools and its ripples, for less of the GPU's frame at
     *  Low. */
    detail: boolean;
}

/** The photographed sand: Poly Haven's Aerial Sand (CC0), a 15 m scan
 *  laid at 6.5 m a tile, so its ripples and tyre marks keep their size
 *  against the car's 0.28 m wheels, about 0.45 of a road car's. Sampled
 *  twice at two turns and scales and blended by a broad noise so its
 *  tiles never line up. Its brightness map is the set's colour as
 *  grey, so the tone slider still sets the hue. The maps load with their
 *  rows flipped, so a map's u runs along the world's x and its v along z. */
export function createSandSurface(
    maps: SandMaps,
    { detail }: SandSurfaceOptions,
): SandSurface {
    const xz = vec2(positionWorld.x, positionWorld.z);
    const tile = 6.5;
    const turned = vec2(
        xz.x.mul(0.8).sub(xz.y.mul(0.6)),
        xz.x.mul(0.6).add(xz.y.mul(0.8)),
    );
    const first = xz.div(tile);
    const second = turned.div(tile * 1.7).add(vec2(0.37, 0.61));
    const broad = mx_noise_float(xz.mul(0.07));
    const blend = smoothstep(-0.3, 0.3, broad);
    const luma = (at: Node<"vec2">) => texture(maps.shade, at).r;
    //  The map's tangent-space normal, OpenGL style: x along u, y along v.
    const bend = (at: Node<"vec2">) =>
        texture(maps.normal, at).rgb.mul(2).sub(1).xy;
    //  The second sample's u and v are turned against the world's axes,
    //  so its bend turns back by the same angle.
    const bendSecond = bend(second);
    const unturned = vec2(
        bendSecond.x.mul(0.8).add(bendSecond.y.mul(0.6)),
        bendSecond.y.mul(0.8).sub(bendSecond.x.mul(0.6)),
    );
    //  A third, finer sample near the eye, so the sand there keeps a dry
    //  grain where the two broad samples are mipped smooth. Read only
    //  within its reach, so the far sand pays for no third read. Its
    //  derivatives are held in variables ahead of the branch, so the shader
    //  takes them where every pixel of a quad runs.
    const fineAt = xz.div(tile / 4.5).add(vec2(0.13, 0.71));
    const eye = length(positionWorld.sub(cameraPosition));
    const nearEye = float(1).sub(smoothstep(4, fineReach, eye));
    const finer = Fn(() => {
        const fineAcrossX = dFdx(fineAt).toVar();
        const fineAcrossY = dFdy(fineAt).toVar();
        //  The map's mean, which leaves the sand as it is.
        const value = float(0.56).toVar();
        If(eye.lessThan(fineReach), () => {
            value.assign(
                texture(maps.shade, fineAt).grad(fineAcrossX, fineAcrossY).r,
            );
        });
        return value;
    })();
    const broadGrain = mix(luma(first), luma(second), blend);
    const brightness = detail
        ? broadGrain.mul(mix(float(1), finer.div(0.56), nearEye.mul(0.9)))
        : broadGrain;
    const tilt = mix(bend(first), unturned, blend);
    //  Broad drifts some 20 m across, so the far half keeps form where
    //  the scan's detail is mipped away. Read as a height too, so the key
    //  finds their faces from the chase camera: the slope comes from the
    //  pixel's own derivatives, solved for the world's x and z, which
    //  costs no more noise. Profiled on Low, three more noise samples for
    //  the slope cost the scene pass about 7%.
    const drift = mx_noise_float(xz.mul(0.05));
    const acrossX = dFdx(xz);
    const acrossY = dFdy(xz);
    const turn = acrossX.x.mul(acrossY.y).sub(acrossX.y.mul(acrossY.x));
    //  Edge-on, where the pixel spans almost no ground one way, the
    //  solve is held flat.
    const safeTurn = select(abs(turn).lessThan(1e-8), float(1e8), turn);
    const riseX = dFdx(drift);
    const riseY = dFdy(drift);
    const duneSlope = vec2(
        riseX.mul(acrossY.y).sub(riseY.mul(acrossX.y)),
        acrossX.x.mul(riseY).sub(acrossY.x.mul(riseX)),
    )
        .div(safeTurn)
        .mul(1.1);
    //  Wind ripples whose crests run across the court, so the chase camera
    //  at either end sees them as bands. The two broad noises above bend
    //  them, so they cost no noise of their own.
    const phase = xz.x
        .add(xz.y.mul(rippleSlant))
        .div(rippleWavelength)
        .add(drift.mul(8))
        .add(broad.mul(5));
    //  The main set's height rises and falls along its crests every few
    //  metres, so a crest ends rather than running across the court.
    const breakPhase = xz.y.sub(xz.x.mul(0.3)).div(3.2).add(drift.mul(4));
    const crestBreak = sin(breakPhase.mul(Math.PI * 2))
        .mul(fadeOutSpan(fwidth(breakPhase)))
        .mul(0.4)
        .add(0.6);
    const mainRipple = sin(phase.mul(Math.PI * 2))
        .mul(fadeOutSpan(fwidth(phase)))
        .mul(crestBreak);
    //  One set only: a second set at another angle beat against it into
    //  even curved bands from the air.
    const ripple = mainRipple.mul(0.8);
    return {
        ripple,
        dapple: broad.mul(2).clamp(-1, 1),
        //  The map's mean is 0.56.
        grain: brightness.div(0.56),
        drifts: float(1).add(drift.mul(0.07)),
        //  A normal leaning toward +x is a surface falling along x. The
        //  scan's ripples keep their relief near the eye and fade past
        //  20 m, so the far sand is a smooth matte wash under the dunes.
        slope: tilt
            .negate()
            .mul(
                mix(
                    float(0.28),
                    float(0.06),
                    smoothstep(
                        20,
                        30,
                        length(positionWorld.sub(cameraPosition)),
                    ),
                ),
            )
            .add(duneSlope),
    };
}

/** The view-space normal of a floor whose surface rises by `slope`. */
export function readSandNormal(slope: Node<"vec2">) {
    const world = normalize(vec3(slope.x.negate(), 1, slope.y.negate()));
    return normalize(cameraViewMatrix.mul(vec4(world, 0)).xyz);
}
