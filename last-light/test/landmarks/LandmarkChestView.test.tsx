import { render } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TransformTrait, type Entity } from "@spawnite/engine/core";
import { coalPop } from "../../src/effects/coalPop";
import {
    ChestAnsweredEvent,
    type ChestAnswer,
} from "../../src/landmarks/chest";
import { readChestLidTurn } from "../../src/landmarks/chestLid";
import { chestMoment, readLidRattle } from "../../src/landmarks/chestMoment";
import { LandmarkChestView } from "../../src/landmarks/LandmarkChestView";
import { PayTier } from "../../src/landmarks/pay";
import { ChestRefusal } from "../../src/landmarks/record";

//  A landmark's chest stands its body and lid, and plays its opener's
//  moment on the page's clock: the lid rattles on its latch, swings by the
//  time since the answer, and the embers burst on the frame the lid clears
//  the rim, however far apart the frames fall.

const page = vi.hoisted(() => ({
    offersShare: true,
    spawn: vi.fn(),
    now: 0,
    frame: undefined as ((state: unknown, delta: number) => void) | undefined,
    hear: undefined as
        ((answer: { entity: Entity; record: ChestAnswer }) => void) | undefined,
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ModelView: ({ name }: { name: string }) => <span>{name}</span>,
        useCharacter: () => ({}),
        useEvent: (event: unknown, handler: typeof page.hear) => {
            if (event === ChestAnsweredEvent) page.hear = handler;
        },
        useParticles: () => ({ spawn: page.spawn }),
        useTrait: () => ({ site: "camp" }),
        useWorldRead: () => !page.offersShare,
    };
});

vi.mock("../../src/landmarks/ChestGlow", () => ({
    ChestGlow: ({ onEnd }: { onEnd: () => void }) => (
        <button onClick={onEnd}>chest glow</button>
    ),
}));

vi.mock("@react-three/fiber", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@react-three/fiber")>()),
    useFrame: (callback: typeof page.frame) => {
        page.frame = callback;
    },
}));

//  The lid's hinge group draws as a page element here: give it the
//  rotation a three.js group holds, so the view's turn can be read.
const rotations = new WeakMap<object, { x: number }>();
beforeEach(() => {
    page.now = 0;
    page.offersShare = true;
    page.spawn.mockClear();
    vi.spyOn(performance, "now").mockImplementation(() => page.now);
    Object.defineProperty(HTMLElement.prototype, "rotation", {
        configurable: true,
        get(this: object) {
            const held = rotations.get(this) ?? { x: 0 };
            rotations.set(this, held);
            return held;
        },
    });
});
afterEach(() => {
    vi.mocked(performance.now).mockRestore();
    Reflect.deleteProperty(HTMLElement.prototype, "rotation");
});

const chest = {
    get: (trait: unknown) =>
        trait === TransformTrait
            ? { position: { x: 1, y: 2, z: 3 } }
            : undefined,
} as unknown as Entity;

const accepted = (tier: PayTier): ChestAnswer => ({
    stacks: [],
    tier,
    refusal: "",
    opensAtSeconds: 0,
});

/** Runs the page's clock to `ms` and draws one frame there. */
function frameAt(ms: number) {
    const delta = (ms - page.now) / 1000;
    page.now = ms;
    act(() => page.frame?.({}, delta));
}

function hearOwn(record: ChestAnswer) {
    const hear = page.hear;
    if (!hear)
        throw new Error("The chest view did not subscribe to its answers.");
    act(() => hear({ entity: chest, record }));
}

it("stands the body and its lid, and grows the burst with the opener's tier, with no burst for other chests or refusals", () => {
    const view = render(<LandmarkChestView entity={chest} />);
    expect(view.getByText("landmark-chest-body")).toBeTruthy();
    expect(view.getByText("landmark-chest-lid")).toBeTruthy();
    act(() =>
        page.hear?.({
            entity: {} as unknown as Entity,
            record: accepted(PayTier.Hoard),
        }),
    );
    for (const refusal of [ChestRefusal.BagFull, ChestRefusal.OpenedThisClear])
        hearOwn({ ...accepted(PayTier.Hoard), tier: "", refusal });
    frameAt(chestMoment.spillAtMs * 2);
    expect(page.spawn).not.toHaveBeenCalled();
    expect(view.queryByText("chest glow")).toBeNull();
    for (const tier of [PayTier.Floor, PayTier.Draw, PayTier.Hoard]) {
        const answeredAt = page.now;
        hearOwn(accepted(tier));
        frameAt(answeredAt + chestMoment.spillAtMs);
        act(() => view.getByText("chest glow").click());
    }
    const counts = page.spawn.mock.calls.map(([effect, burst]) => {
        expect(effect).toBe(coalPop);
        expect(burst.at).toEqual({ x: 1, y: 2.65, z: 3 });
        return burst.count as number;
    });
    expect(counts).toHaveLength(3);
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[1]).toBeGreaterThan(counts[0]);
    expect(counts[2]).toBeGreaterThan(counts[1]);
    page.offersShare = false;
    view.rerender(<LandmarkChestView entity={chest} />);
    //  Emptied, the same two models stand: the lid turns open on its hinge
    //  and no model is swapped, so nothing loads or vanishes.
    expect(view.getByText("landmark-chest-body")).toBeTruthy();
    expect(view.getByText("landmark-chest-lid")).toBeTruthy();
});

it("rattles the lid on its latch, swings it by the time since the answer, and bursts once as it clears the rim, frames far apart or not", () => {
    const view = render(<LandmarkChestView entity={chest} />);
    //  The lid's model stands in a group that sets it off its hinge, and
    //  that group in the hinge's, which the view turns.
    const lid = view
        .getByText("landmark-chest-lid")
        .closest("group")?.parentElement;
    if (!lid) throw new Error("The lid stands on no hinge.");
    const turn = () =>
        -(lid as unknown as { rotation: { x: number } }).rotation.x;
    frameAt(10);
    hearOwn(accepted(PayTier.Floor));
    page.offersShare = false;
    view.rerender(<LandmarkChestView entity={chest} />);
    const answeredAt = page.now;
    //  On the latch.
    frameAt(answeredAt + 50);
    expect(turn()).toBeCloseTo(readLidRattle(50));
    //  A frame that straddles the latch's end swings only the time past it.
    frameAt(answeredAt + chestMoment.swingAtMs + 50);
    expect(turn()).toBeCloseTo(readChestLidTurn(50 / chestMoment.lidMs));
    expect(page.spawn).not.toHaveBeenCalled();
    //  The frame at the spill was missed: the next frame bursts, once.
    frameAt(answeredAt + chestMoment.spillAtMs + 300);
    expect(page.spawn).toHaveBeenCalledTimes(1);
    frameAt(answeredAt + 2_000);
    expect(page.spawn).toHaveBeenCalledTimes(1);
    expect(turn()).toBeCloseTo(readChestLidTurn(1));
    //  Offered again, as at a dawn, the lid swings shut.
    page.offersShare = true;
    view.rerender(<LandmarkChestView entity={chest} />);
    frameAt(answeredAt + 2_100);
    expect(turn()).toBeLessThan(readChestLidTurn(1));
});
