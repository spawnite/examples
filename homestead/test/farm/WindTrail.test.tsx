// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import type { RefObject } from "react";
import { type BufferAttribute, InstancedMesh, Mesh, Vector3 } from "three";
import { expect, it } from "vitest";
import type { GoalWay } from "../../src/farm/goalWay";
import { WindTrail } from "../../src/farm/WindTrail";

/** A straight way north from the feet, `length` metres to the goal. */
function straightWay(length: number): GoalWay {
    return {
        length,
        readAt: (ahead, out) => {
            out.set(0, 0, ahead);
            return 0;
        },
        readGround: () => 0,
        seconds: 0,
        deltaSeconds: 1 / 60,
        feet: new Vector3(),
        isNewGoal: false,
        goalShift: 0,
    };
}

/** The most leaves and the strongest streak any frame of three gusts
 *  drew. */
async function watchGusts(length: number, strength: number) {
    const way: RefObject<GoalWay | undefined> = {
        current: straightWay(length),
    };
    const renderer = await create(
        <WindTrail way={way} strength={{ current: strength }} near={5} />,
    );
    const objects = renderer.scene.children.map((child) => child.instance);
    const leaves = objects.find((each) => each instanceof InstancedMesh);
    const strokes = objects.find(
        (each) => each instanceof Mesh && !(each instanceof InstancedMesh),
    ) as Mesh;
    let mostLeaves = 0;
    let strongestStreak = 0;
    for (let frame = 0; frame < 6 * 60; frame += 1) {
        way.current!.seconds = frame / 60;
        await act(async () => renderer.advanceFrames(1, 1 / 60));
        if (leaves?.visible) mostLeaves = Math.max(mostLeaves, leaves.count);
        if (!strokes.visible) continue;
        const colours = strokes.geometry.attributes.color as BufferAttribute;
        for (let vertex = 0; vertex < colours.count; vertex += 1)
            strongestStreak = Math.max(strongestStreak, colours.getW(vertex));
    }
    await renderer.unmount();
    return { mostLeaves, strongestStreak };
}

it("blows a few small leaves and a faint streak along the way", async () => {
    const { mostLeaves, strongestStreak } = await watchGusts(30, 1);
    expect(mostLeaves).toBeGreaterThan(0);
    expect(mostLeaves).toBeLessThanOrEqual(7);
    expect(strongestStreak).toBeGreaterThan(0);
    expect(strongestStreak).toBeLessThanOrEqual(0.3);
});

it("blows nothing while faded out or at the goal", async () => {
    expect(await watchGusts(30, 0)).toEqual({
        mostLeaves: 0,
        strongestStreak: 0,
    });
    expect(await watchGusts(4, 1)).toEqual({
        mostLeaves: 0,
        strongestStreak: 0,
    });
});
