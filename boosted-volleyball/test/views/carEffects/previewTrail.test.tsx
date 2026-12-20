// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { createRef } from "react";
import { Object3D, Texture } from "three";
import { expect, it, vi } from "vitest";
import {
    Plumes,
    setPlumes,
    type PlumeMeshes,
} from "../../../src/views/carEffects/Plumes";

const followed = vi.fn();
const setRateMultiplier = vi.fn();
const setRateOverDistanceMultiplier = vi.fn();
vi.mock("@spawnite/engine", async (load) => ({
    ...(await load<typeof import("@spawnite/engine")>()),
    Emitter: () => null,
    useActiveQualityLevel: () => "high",
    useParticles: () => ({
        follow: (effect: unknown) => {
            followed(effect);
            return {
                setRateMultiplier,
                setRateOverDistanceMultiplier,
                stop: vi.fn(),
            };
        },
    }),
}));
vi.mock("../../../src/views/effects/effectSprites", () => ({
    readGlow: () => new Texture(),
}));
vi.mock("../../../src/views/effects/courtEffects", async (load) => ({
    ...(await load<typeof import("../../../src/views/effects/courtEffects")>()),
    readBoostBeads: (_camera: unknown, faded = false) =>
        faded ? "faded" : "full",
    readBoostFlame: vi.fn(),
    readLiftFlame: vi.fn(),
}));

it.each([
    [undefined, "full"],
    [true, "faded"],
] as const)(
    "keeps the same jet and bead rate with trail fade %s",
    async (isTrailFaded, effect) => {
        const ref = createRef<PlumeMeshes>();
        const parts = {
            booster: new Object3D(),
            thruster: new Object3D(),
            wheels: {
                frontLeft: new Object3D(),
                frontRight: new Object3D(),
                rearLeft: new Object3D(),
                rearRight: new Object3D(),
            },
            wheelRadii: { front: 0.13, rear: 0.13 },
            throats: { booster: [], thruster: [] },
            tailLamps: [],
            tailLampGlow: 0,
        };
        const view = await create(
            <Plumes
                parts={parts}
                color="#ff8811"
                ref={ref}
                isTrailFaded={isTrailFaded}
            />,
        );
        try {
            const jet = ref.current;
            if (!jet) throw new Error("Missing plume");
            setPlumes(jet, { boost: 1, lift: 0 });
            await act(async () => view.advanceFrames(2, 1 / 60));
            expect(followed).toHaveBeenLastCalledWith(effect);
            expect(setRateMultiplier).toHaveBeenLastCalledWith(1);
            expect(setRateOverDistanceMultiplier).toHaveBeenLastCalledWith(1);
            expect(jet.boost.scale.y).toBe(0.55);
            jet.boost.geometry.computeBoundingBox();
            expect(jet.boost.geometry.boundingBox?.max.x).toBeGreaterThan(
                0.095,
            );
        } finally {
            await view.unmount();
        }
    },
);
