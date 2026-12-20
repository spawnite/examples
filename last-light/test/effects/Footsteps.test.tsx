// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { readyRendererForTest, type Entity } from "@spawnite/engine";
import {
    stepMossRun1,
    stepMossRun2,
    stepMossRun3,
    stepMossRun4,
    stepMossRun5,
    stepMossRun6,
    stepMossWalk1,
    stepMossWalk2,
    stepMossWalk3,
    stepMossWalk4,
    stepMossWalk5,
    stepMossWalk6,
} from "@spawnite/assets/sounds";
import { Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { Footsteps } from "../../src/effects/Footsteps";

//  Each of a woodsman's footsteps kicks up flecks and plays a step on the
//  forest floor from where the foot lands, on the heel: a walk's take or a
//  run's, louder at a run, a different file from the step before, and
//  nothing for a turn on the spot.

const caught = vi.hoisted(() => ({
    onStep: null as null | ((step: object) => void),
    plays: [] as { url: string; options: Record<string, unknown> }[],
    bursts: [] as object[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useFootsteps: (_entity: Entity, onStep: (step: object) => void) => {
        caught.onStep = onStep;
    },
    useParticles: () => ({
        spawn: (_effect: object, burst: object) => caught.bursts.push(burst),
    }),
    playSound: (url: string, options: Record<string, unknown>) =>
        caught.plays.push({ url, options }),
}));

afterEach(() => {
    caught.plays.length = 0;
    caught.bursts.length = 0;
});

async function mount() {
    await readyRendererForTest();
    await create(<Footsteps entity={{} as Entity} />);
    if (!caught.onStep) throw new Error("Footsteps reads no footsteps.");
    return caught.onStep;
}

const walkFiles = [
    stepMossWalk1,
    stepMossWalk2,
    stepMossWalk3,
    stepMossWalk4,
    stepMossWalk5,
    stepMossWalk6,
];
const runFiles = [
    stepMossRun1,
    stepMossRun2,
    stepMossRun3,
    stepMossRun4,
    stepMossRun5,
    stepMossRun6,
];

it("plays a walk's step where each foot lands, never the same file twice running", async () => {
    const onStep = await mount();
    for (let step = 0; step < 12; step++)
        onStep({
            foot: "leftFoot",
            position: new Vector3(step, 0, 2),
            speed: 2,
        });
    const files = walkFiles;
    expect(caught.plays).toHaveLength(12);
    for (const [index, { url, options }] of caught.plays.entries()) {
        expect(files).toContain(url);
        if (index > 0) expect(url).not.toBe(caught.plays[index - 1].url);
        expect(options.position).toEqual(new Vector3(index, 0, 2));
    }
    expect(caught.bursts).toHaveLength(12);
});

it("plays a run's step louder than a walk's, and nothing for a turn on the spot", async () => {
    const onStep = await mount();
    const at = { position: new Vector3() };
    onStep({ foot: "leftFoot", speed: 0.3, ...at });
    expect(caught.plays).toEqual([]);
    onStep({ foot: "leftFoot", speed: 1.5, ...at });
    onStep({ foot: "rightFoot", speed: 5, ...at });
    const [walk, run] = caught.plays.map(
        ({ options }) => (options.volume as number[])[1],
    );
    expect(run).toBeGreaterThan(walk);
    expect(walkFiles).toContain(caught.plays[0].url);
    expect(runFiles).toContain(caught.plays[1].url);
});
