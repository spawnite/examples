// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it } from "vitest";
import { emitEvent, requireAuthority, WorldProvider } from "@spawnite/engine";
import { drainEvents } from "@spawnite/engine/testing";
import { TreePlantedEvent, TreeShakenEvent } from "../../src/juice/stations";
import {
    TreeMoment,
    TreeStage,
    useTreeMoment,
} from "../../src/views/treeMoments";
import { mountIsland, unmountIslands } from "../hud/islandWorld";

//  A tree's two moments on a page: its planting, once per planting, and
//  its first fruit, once as the young tree first bears. A page that comes
//  to a tree already standing or bearing sees neither.

afterEach(unmountIslands);

interface Stage {
    stage: TreeStage | null;
}

interface WatchOptions {
    plantedBefore?: number;
    /** Whether the page is still in its opening second. */
    isOpening?: boolean;
}

async function watchSocket(
    socket: number,
    stage: TreeStage | null,
    { plantedBefore, isOpening = false }: WatchOptions = {},
) {
    const { world } = await mountIsland();
    if (plantedBefore !== undefined) {
        emitEvent(requireAuthority(world), TreePlantedEvent, {
            socket: plantedBefore,
        });
        drainEvents(world);
    }
    const wrapper = ({ children }: PropsWithChildren) => (
        <WorldProvider world={world}>{children}</WorldProvider>
    );
    const view = renderHook(
        ({ stage }: Stage) =>
            useTreeMoment(socket, stage, { current: !isOpening }),
        { wrapper, initialProps: { stage } },
    );
    const plant = (planted: number) =>
        act(() => {
            emitEvent(requireAuthority(world), TreePlantedEvent, {
                socket: planted,
            });
            drainEvents(world);
        });
    const shake = (shaken: number) =>
        act(() => {
            emitEvent(requireAuthority(world), TreeShakenEvent, {
                socket: shaken,
                picker: null,
                count: 0,
                kept: 0,
            });
            drainEvents(world);
        });
    return { view, plant, shake };
}

it("plays the planting once for a tree planted in its socket", async () => {
    const { view, plant } = await watchSocket(3, TreeStage.Young);

    plant(3);
    const first = view.result.current.moment;
    view.rerender({ stage: TreeStage.Young });

    expect(first?.kind).toBe(TreeMoment.Planted);
    expect(view.result.current.moment).toBe(first);
    act(() => view.result.current.endMoment());
    expect(view.result.current.moment).toBeNull();
});

it("plays no planting for another socket's tree", async () => {
    const { view, plant } = await watchSocket(3, TreeStage.Young);

    plant(4);

    expect(view.result.current.moment).toBeNull();
});

it("plays nothing for a tree that stood before the page came", async () => {
    const { view } = await watchSocket(3, TreeStage.Bearing, {
        plantedBefore: 3,
    });

    expect(view.result.current.moment).toBeNull();
});

it("marks the first fruit once, as the young tree first bears", async () => {
    const { view } = await watchSocket(3, TreeStage.Young);

    view.rerender({ stage: TreeStage.Bearing });
    const first = view.result.current.moment;
    act(() => view.result.current.endMoment());
    view.rerender({ stage: TreeStage.Bare });
    view.rerender({ stage: TreeStage.Bearing });

    expect(first?.kind).toBe(TreeMoment.FirstFruit);
    expect(view.result.current.moment).toBeNull();
});

it("ends the first fruit's bounce when a pick shakes the tree, never to replay it", async () => {
    const { view, shake } = await watchSocket(3, TreeStage.Young);

    view.rerender({ stage: TreeStage.Bearing });
    shake(3);

    expect(view.result.current.moment).toBeNull();
});

it("marks no first fruit for a bearing tree whose record arrives after the page mounts", async () => {
    const { view } = await watchSocket(3, null);

    view.rerender({ stage: TreeStage.Bearing });

    expect(view.result.current.moment).toBeNull();
});

it("plays no planting in the burst of events a join streams", async () => {
    const { view, plant } = await watchSocket(3, TreeStage.Young, {
        isOpening: true,
    });

    plant(3);

    expect(view.result.current.moment).toBeNull();
});

it("keeps the first fruit's bounce away when a pick lands on the frame the tree bears", async () => {
    const { view, shake } = await watchSocket(3, TreeStage.Young);

    act(() => {
        shake(3);
        view.rerender({ stage: TreeStage.Bearing });
    });

    expect(view.result.current.moment).toBeNull();
});
