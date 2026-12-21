// @vitest-environment node
import { advance } from "@react-three/fiber";
import { create } from "@react-three/test-renderer";
import {
    WorldProvider,
    type SoundHandle,
    type SoundProps,
} from "@spawnite/engine";
import {
    controls,
    holdInput,
    InputTrait,
    type StepInput,
} from "@spawnite/engine/core";
import { test as it } from "@spawnite/engine/testing";
import { useImperativeHandle } from "react";
import { Vector3 } from "three";
import { expect, vi } from "vitest";
import { CarTrait } from "../../../src/car/car";
import { driving } from "../../../src/car/inputs";
import { engineFiles, engineStart } from "../../../src/sound/courtSounds";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { CarEngine } from "../../../src/views/car/CarEngine";

const ownVolumes: number[] = [];
const otherVolumes: number[] = [];

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Sound: ({ url, minDistance, ref }: SoundProps) => {
        const volumes = minDistance === undefined ? ownVolumes : otherVolumes;
        useImperativeHandle(ref, (): SoundHandle => ({
            setPitch: vi.fn(),
            setVolume(volume) {
                if (url === engineFiles.on1) volumes.push(volume);
            },
        }));
        return null;
    },
}));

it("stops updating engine loops when a restart replaces the cars before unmount", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({
        plugins: [controls({ keys: { cameraLock: [] } }), driving()],
    });
    const input: StepInput = {};
    holdInput({ world, input }, driving.inputs.throttle, 1);
    const own = world.spawn(CarTrait, InputTrait(input));
    //  The page infers the other car's pedal from its speed at the throttle cap.
    const velocity = new Vector3(0, 0, tuningDefaults.throttleTopSpeed);
    const other = world.spawn(CarTrait({ velocity }));
    vi.useFakeTimers();
    try {
        engineStart.arm();
        vi.runAllTimers();
    } finally {
        vi.useRealTimers();
    }
    const renderer = await create(
        <WorldProvider world={world}>
            <CarEngine car={own} isOwn />
            <CarEngine car={other} isOwn={false} />
        </WorldProvider>,
    );
    try {
        advance(1 / 60);
        expect(ownVolumes[0]).toBeGreaterThan(0);
        expect(otherVolumes[0]).toBeGreaterThan(0);

        own.destroy();
        other.destroy();
        world.spawn(CarTrait);
        world.spawn(CarTrait);
        advance(2 / 60);
        expect(ownVolumes).toHaveLength(1);
        expect(otherVolumes).toHaveLength(1);
    } finally {
        await renderer.unmount();
    }
});
