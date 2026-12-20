import type { HeldItemRecoil } from "@spawnite/engine";

//  The keeper fixture's recoils, apart from its scene so the recipe in
//  `scripts/keeper-fixture` reads the numbers it judges a shot by. The
//  recipe loads this before it builds the engine, so the parts are
//  `HumanoidPart`'s values and the engine is imported for its types alone.

const degrees = Math.PI / 180;

/** Each gun's recoil, the engine's own tests' numbers from the gun-feel
 *  read's two plans: the revolver's 8 degree rise and 25 mm back at 50 ms,
 *  the rifle's 3 degrees, and the share of it each body part takes. */
export const keeperFixtureRecoil = {
    revolver: {
        item: {
            rotationRadians: { x: 8 * degrees, y: 0, z: 0 },
            shift: { x: 0, y: 0, z: 0.025 },
            riseSeconds: 0.05,
            fallSeconds: 0.1,
        },
        body: { spine: 0.12, "right-arm": 0.3 },
    },
    rifle: {
        item: {
            rotationRadians: { x: 3 * degrees, y: 0, z: 0 },
            shift: { x: 0, y: 0, z: 0.025 },
            riseSeconds: 0.05,
            fallSeconds: 0.08,
        },
        body: { spine: 0.25, "right-arm": 0.5, hips: 0.1 },
    },
} as const satisfies Record<string, HeldItemRecoil>;
