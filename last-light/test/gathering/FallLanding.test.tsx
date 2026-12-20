// @vitest-environment node
import { useFrame } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { WorldProvider, type Entity } from "@spawnite/engine";
import { requireAuthority, spawn } from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { expect, onTestFinished, vi } from "vitest";
import { FallLanding } from "../../src/gathering/FallLanding";
import {
    noteNodeHit,
    readNodeMotion,
    readTilt,
} from "../../src/gathering/motion";

const page = vi.hoisted(() => ({
    effects: [] as string[],
    seconds: 0,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useParticles: () => ({ spawn: () => page.effects.push("dust") }),
    playSound: (url: string) => {
        page.effects.push(url);
        return { stop: () => undefined, isPlaying: () => true };
    },
}));

function LandingView({ node }: { node: Entity }) {
    useFrame(({ clock }) => {
        clock.elapsedTime = page.seconds;
    }, -1);
    return <FallLanding node={node} />;
}

it("plays the impact on the frame the trunk comes to rest, once", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const tree = spawn(requireAuthority(world), { position: [0, 0, 0] });
    noteNodeHit(world, tree, { health: 0, fallX: 1, fallZ: 0 }, 20.25);
    const renderer = await create(
        <WorldProvider world={world}>
            <LandingView node={tree} />
        </WorldProvider>,
    );
    onTestFinished(() => renderer.unmount());
    const frameAt = async (seconds: number) => {
        page.seconds = seconds;
        await act(() => renderer.advanceFrames(1, 1 / 60));
    };

    const motion = readNodeMotion(world, tree);
    expect(readTilt(motion, 22.44).x).toBeLessThan(readTilt(motion, 22.45).x);
    expect(readTilt(motion, 22.45).x).toBeCloseTo(
        readTilt(motion, 22.46).x,
        12,
    );
    await frameAt(22.44);
    expect(page.effects).toEqual([]);
    await frameAt(22.45);
    const landing = [
        "dust",
        "dust",
        "dust",
        "/assets/sounds/tree-fall-impact.mp3",
    ];
    expect(page.effects).toEqual(landing);
    await frameAt(22.46);
    expect(page.effects).toEqual(landing);
});
