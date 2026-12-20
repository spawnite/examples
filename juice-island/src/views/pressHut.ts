import type { Juicery } from "../juice/upgrades";
import { presses } from "../land/layout";
import type { ThatchSkirt } from "./woodwork";

//  A press hut's measures, which the page draws and a tap's hit box
//  reads, so the roof a player sees is the roof a tap takes.

/** A hut's roof, three skirts of straw over one another from the ridge
 *  down, each overlapping the one below, as the frame's thick thatch
 *  steps, and its eave out over the hoppers either side. */
export const thatchSkirts: ThatchSkirt[] = [
    { top: [0.77, 0.01, 3.93], bottom: [1.37, 0.81, 3.37] },
    { top: [1.23, 0.7, 3.48], bottom: [1.82, 1.26, 2.95] },
    { top: [1.68, 1.12, 3.06], bottom: [2.14, 1.61, 2.6] },
];

/** Where the hut stands from its press's centre, toward the north. */
const hutOffset: [x: number, z: number] = [0, -0.4];
/** How far the thatch stands above its first fit, so the tycoon camera
 *  sees the vat under the eave, as the frame does. */
export const hutRise = 0.35;
/** The ridge's height over the plateau, where the tiers and a press's
 *  pennant pole stand, sunk a little into the straw. */
export const hutRidge = hutRise + thatchSkirts[0].top[2] - 0.15;

/** The hut's centre on the plateau over press `press`. */
export function readHutCentre(press: number): [x: number, z: number] {
    const { centre } = presses[press];
    return [centre[0] + hutOffset[0], centre[1] + hutOffset[1]];
}

/** How many of the press's speed upgrades the island owns: the faster
 *  handle, then better gearing, which needs it. */
export function readPressSpeedTier(juicery: Juicery | undefined) {
    if (!juicery) return 0;
    return (juicery.fasterHandle ? 1 : 0) + (juicery.betterGearing ? 1 : 0);
}

/** Each cupola's scale against the hut's roof, and how far its eave
 *  stands over the roof below's ridge: small and low on the hut's own
 *  thatch. */
const cupolaScales = [0.5, 0.34];
const cupolaLift = 0.2;

/** A roof's skirts scaled by `scale`, their lowest eave at height 0. */
function scaleSkirts(skirts: readonly ThatchSkirt[], scale: number) {
    const eave = Math.min(...skirts.map(({ bottom }) => bottom[2]));
    const scaled = ([x, z, y]: ThatchSkirt["top"]): ThatchSkirt["top"] => [
        x * scale,
        z * scale,
        (y - eave) * scale,
    ];
    return skirts.map(({ top, bottom }) => ({
        top: scaled(top),
        bottom: scaled(bottom),
    }));
}

/** A roof's ridge over its lowest eave. */
function readRidge(skirts: readonly ThatchSkirt[]) {
    return Math.max(...skirts.map(({ top }) => top[2]));
}

/** Each cupola's skirts, eave and ridge over the hut's ridge, from the
 *  lowest. */
export const cupolas = (() => {
    let ridge = 0;
    return cupolaScales.map((scale) => {
        const scaled = scaleSkirts(thatchSkirts, scale);
        const below = ridge;
        const eave = below + cupolaLift;
        ridge = eave + readRidge(scaled);
        return { scaled, below, eave, ridge };
    });
})();

/** Metres over the hut's ridge its tiers reach, where its pennant pole
 *  stands. */
export function readPressTierTop(juicery: Juicery | undefined) {
    const tier = readPressSpeedTier(juicery);
    if (tier === 0) return 0;
    return cupolas[tier - 1].ridge - 0.15;
}

/** Metres over the plateau the hut stands to its thatch's ridge. */
export const hutHeight = hutRise + thatchSkirts[0].top[2];

/** A cupola's bounds about its hut's centre: its eave's half width
 *  and half depth, and its foot and ridge over the plateau. */
export interface TierBounds {
    halfX: number;
    halfZ: number;
    bottom: number;
    top: number;
}

/** The bounds of each tier the island's speed upgrades raise, from the
 *  lowest. */
export function listPressTierBounds(juicery: Juicery | undefined) {
    return cupolas
        .slice(0, readPressSpeedTier(juicery))
        .map(({ scaled, below, ridge }): TierBounds => {
            const [halfX, halfZ] = scaled[scaled.length - 1].bottom;
            return {
                halfX,
                halfZ,
                bottom: hutRidge + below,
                top: hutRidge + ridge,
            };
        });
}
