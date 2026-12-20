// @vitest-environment node
import { create, type ReactThreeTest } from "@react-three/test-renderer";
import { useThree } from "@react-three/fiber";
import { act } from "react";
import type { Camera } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { DeepAir } from "../../src/deep/DeepAir";
import { bandAirSteps, readBandAirStep } from "../../src/deep/deepFog";
import { Band, bandStarts, readDepthPastLine } from "../../src/gathering/bands";
import { lineRadius, pine } from "../../src/night/dark";

//  The Deep's grade as its view hands it to the engine: each band's look
//  volume weighted by the live camera's depth past the line, from the
//  first render on, following the camera as it walks or jumps. The rule
//  itself is DeepAir.test.ts's.

const weights = vi.hoisted(() => new Map<number, number | undefined>());

vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    LookVolume: ({
        priority,
        weight,
    }: {
        priority: number;
        weight?: number;
    }) => {
        weights.set(priority, weight);
        return null;
    },
}));

let camera: Camera | undefined;
function HoldCamera() {
    camera = useThree((state) => state.camera);
    return null;
}

/** A point on the bearing (0.6, 0.8) from the Pine, `depth` metres past
 *  the line. */
const at = (depth: number) =>
    [
        pine.x + 0.6 * (lineRadius + depth),
        5,
        pine.z + 0.8 * (lineRadius + depth),
    ] as const;

function expectWeightsAt(depth: number) {
    const [x, , z] = at(depth);
    const measured = readDepthPastLine(x, z);
    for (const band of [
        Band.First,
        Band.Second,
        Band.Third,
        Band.Fourth,
    ] as const)
        expect(weights.get(band)).toBe(
            readBandAirStep(band, measured) / bandAirSteps,
        );
}

let renderer: ReactThreeTest.Renderer | undefined;
afterEach(async () => {
    await act(async () => renderer?.unmount());
    renderer = undefined;
    weights.clear();
});

async function moveTo(depth: number) {
    camera?.position.set(...at(depth));
    camera?.updateMatrixWorld();
    await act(async () => renderer?.advanceFrames(1, 1 / 60));
}

it("weighs each band by the live camera's depth from its first render", async () => {
    renderer = await create(
        <>
            <HoldCamera />
            <DeepAir />
        </>,
        { camera: { position: [...at(30)] } },
    );
    expectWeightsAt(30);
    expect(weights.get(Band.First)).toBe(1);
});

it("follows a walk in through every band, a jump out and back, and a turn at mid-ramp", async () => {
    renderer = await create(
        <>
            <HoldCamera />
            <DeepAir />
        </>,
        { camera: { position: [...at(-40)] } },
    );
    expectWeightsAt(-40);
    expect(weights.get(Band.First)).toBe(0);
    const walk = ([Band.Second, Band.Third, Band.Fourth] as const).flatMap(
        (band) => [
            bandStarts[band] - 6,
            bandStarts[band],
            bandStarts[band] + 6,
        ],
    );
    for (const depth of [2, 5, 8, 11, 15, ...walk, -40, 300, 8, 4]) {
        await moveTo(depth);
        expectWeightsAt(depth);
    }
    const midRamp = weights.get(Band.First) ?? 0;
    expect(midRamp).toBeGreaterThan(0);
    expect(midRamp).toBeLessThan(1);
});
