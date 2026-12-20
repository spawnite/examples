import { useImageTexture } from "@spawnite/engine";
import { useMemo } from "react";
import { NoColorSpace, RepeatWrapping, type DataTexture } from "three";
import {
    dFdx,
    dFdy,
    float,
    Fn,
    fwidth,
    sin,
    If,
    mix,
    smoothstep,
    texture,
    vec2,
    vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import type { SandMaps } from "../court/sandLook";

//  The court's photographed sand carried onto the beach round the home's
//  cars, so the sand under them has the court's grain and relief near the
//  eye and fades into the land's own tile further off.

/** The court's two files, read without options, so the beach shares the
 *  textures the court already holds and loads nothing of its own. */
export const sandMapPaths = [
    "assets/court/sand-aerial-shade.webp",
    "assets/court/sand-aerial-normal.webp",
] as const;

/** The photographed sand's maps, tiling, as the court sets them. A map
 *  already set so is left alone, since marking it changed sends its 2,048 px
 *  image to the GPU again, as a remount at another quality would. */
export function useBeachSandMaps(): SandMaps {
    const [shade, normal] = useImageTexture(sandMapPaths);
    return useMemo(() => {
        for (const map of [shade, normal]) {
            if (
                map.wrapS === RepeatWrapping &&
                map.wrapT === RepeatWrapping &&
                map.anisotropy === 8 &&
                map.colorSpace === NoColorSpace
            )
                continue;
            map.wrapS = RepeatWrapping;
            map.wrapT = RepeatWrapping;
            map.anisotropy = 8;
            map.colorSpace = NoColorSpace;
            map.needsUpdate = true;
        }
        return { shade, normal };
    }, [shade, normal]);
}

/** Metres from the eye over which the photographed sand fades into the
 *  land's tile: whole within the first, gone past the second. */
export const beachSandReach = { whole: 43, gone: 64 };

// Let the scan supply the mottling without stretching the photograph's
// fine marks into streaks at the low home camera.
const tile = 2.2;
const grainShare = 0.68;

/** The photographed sand at `xz` on the ground, `eye` metres from the eye:
 *  its brightness over the scan's mean, faded toward 1, and the slope of its
 *  surface along x and z, faded toward none, both by `beachSandReach`. Two
 *  samples, one in meters, the other on `ray` from the fixed stage eye,
 *  fade across one another with distance.
 *  The derivatives are held ahead of the branch, so the shader takes them
 *  where every pixel of a quad runs. Read only where `where` is above 0, so
 *  a screen that keeps the land's own tile, and the paving, pay for none.
 *  Returns grain, slope x, slope z and the share of bare sand. */
export function readBeachSand(
    maps: SandMaps,
    tileNoise: DataTexture,
    xz: Node<"vec2">,
    eye: Node<"float">,
    ray: Node<"vec2">,
    where: Node<"float">,
): Node<"vec4"> {
    // At ten meters a pixel covers 24 times as much sand along the
    // beach as across it. The first scan sits on the ground in meters.
    // For the second, lay the scuffs out along fixed rays from the home
    // mark, so even a distant hollow keeps a lit lip and a shaded floor.
    // A small turn staggers the two scales of wind-driven ridges.
    const first = xz.div(tile);
    const across = ray.x.add(ray.y.mul(0.14));
    const ahead = ray.y.sub(ray.x.mul(0.09));
    // Both axes have the same angular scale. Stretching one to draw
    // windrows also stretched the grain in the showroom's long lens.
    // Keep the wind in the turn between layers instead.
    const wind = vec2(ahead, across).mul(6.5);
    const second = vec2(ahead, across).mul(1.35);
    const small = vec2(across, ahead.negate()).mul(12);
    const blend = smoothstep(2.2, 4.9, eye).mul(0.69).add(0.24);
    const near = float(1).sub(
        smoothstep(beachSandReach.whole, beachSandReach.gone, eye),
    );
    return Fn(() => {
        // The mesh carries the hollows and tracks for the first 8 m.
        // Beyond it, fade the windrows in, then lose them again before
        // a grazing pixel spans a quarter of a ridge.
        const phase = xz.x
            .mul(8.2)
            .add(xz.y.mul(4.1))
            .add(sin(xz.y.mul(2.7)).mul(1.6));
        const resolved = smoothstep(0.45, 1.57, fwidth(phase))
            .oneMinus()
            .mul(smoothstep(8, 14, eye))
            .toVar();
        const windX = dFdx(wind).toVar();
        const windY = dFdy(wind).toVar();
        const smallX = dFdx(small).toVar();
        const smallY = dFdy(small).toVar();
        const firstX = dFdx(first).toVar();
        const firstY = dFdy(first).toVar();
        const secondX = dFdx(second).toVar();
        const secondY = dFdy(second).toVar();
        const value = vec4(1, 0, 0, 0).toVar();
        If(eye.lessThan(beachSandReach.gone).and(where.greaterThan(0)), () => {
            const drift = texture(tileNoise, wind.mul(0.17))
                .grad(windX.mul(0.17), windY.mul(0.17))
                .rg.sub(0.5);
            const ripples = second.add(drift.mul(0.018));
            const luma = mix(
                texture(maps.shade, first).grad(firstX, firstY).r,
                texture(maps.shade, ripples).grad(secondX, secondY).r,
                blend,
            );
            //  The map's tangent-space normal, x along u and y along v. The
            //  second sample's turn is undone on its bend.
            const bendFirst = texture(maps.normal, first)
                .grad(firstX, firstY)
                .rgb.mul(2)
                .sub(1).xy;
            const bendTurned = texture(maps.normal, ripples)
                .grad(secondX, secondY)
                .rgb.mul(2)
                .sub(1).xy;
            const bendSecond = vec2(
                bendTurned.x.add(bendTurned.y.mul(0.14)),
                bendTurned.y.sub(bendTurned.x.mul(0.09)),
            );
            const banks = texture(tileNoise, wind.add(drift.mul(0.06))).grad(
                windX,
                windY,
            );
            const share = near.mul(where);
            // Past the tracks, break the larger slopes into smaller
            // crumbled lips. The normal follows the same fixed rays as
            // the foreground grain, so the light stays put in a drift.
            const middle = smoothstep(4, 6.4, eye);
            // Nearly square marks in the fixed eye replace the long
            // parallel marks from the ground tile on the middle slope.
            // Let the windrows carry the light beyond the tracks.
            // Keep the fine grains while easing the larger bumps.
            const relief = float(1).sub(smoothstep(6, 13, eye).mul(0.33));
            const crumbs = texture(tileNoise, small)
                .grad(smallX, smallY)
                .ba.sub(0.5);
            const ridge = sin(phase.add(drift.r.mul(3.4)))
                .mul(resolved)
                .mul(smoothstep(0.18, 0.68, banks.r));
            const slope = mix(bendFirst.mul(0.1), bendSecond.mul(0.18), blend)
                .negate()
                .add(
                    banks.ba
                        .sub(0.5)
                        .mul(vec2(0.16, 0.1))
                        .mul(float(1).sub(middle.mul(0.72))),
                )
                .add(crumbs.mul(middle.mul(0.15)))
                .add(vec2(0.11, 0.055).mul(ridge))
                .mul(share)
                .mul(relief);
            const grain = mix(
                float(1),
                luma.div(0.56),
                share.mul(grainShare).mul(relief),
            ).mul(
                banks.g
                    .sub(0.5)
                    .mul(share)
                    .mul(relief)
                    .mul(mix(float(0.28), float(0.15), middle))
                    .add(1),
            );
            value.assign(vec4(grain, slope.x, slope.y, share));
        });
        return value;
    })();
}
