// @vitest-environment jsdom
import { CommandStatus } from "@spawnite/engine/core";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StagePending } from "../../../src/hud/private/stagePending";
import {
    useStagePresses,
    type PressResult,
    type StagePressOptions,
} from "../../../src/hud/private/useStagePresses";
import {
    PrivateBotSkill,
    PrivateMatchRefusal,
} from "../../../src/lobby/matchRoomRecord";
import { Side } from "../../../src/rules/sides";

/** One press the test answers by hand. */
interface Sent {
    what: string;
    answer: (result: PressResult) => Promise<void>;
}

/** Senders that record each press and wait for the test's answer. */
function makeSenders() {
    const sent: Sent[] = [];
    const record = (what: string) =>
        new Promise<PressResult>((resolve) => {
            sent.push({
                what,
                answer: async (result) => {
                    await act(async () => {
                        resolve(result);
                        await Promise.resolve();
                    });
                },
            });
        });
    return {
        sent,
        senders: {
            side: (side: Side) => record(`side ${side}`),
            start: (skill: PrivateBotSkill) => record(`start ${skill}`),
            back: () => record("back"),
            pick: (skill: PrivateBotSkill) => record(`pick ${skill}`),
        },
    };
}

const accepted = { status: CommandStatus.Accepted };
const sideFull = {
    status: CommandStatus.Refused,
    reason: PrivateMatchRefusal.SideFull,
};

function mount(senders: StagePressOptions["senders"]) {
    return renderHook((props: StagePressOptions) => useStagePresses(props), {
        initialProps: {
            senders,
            mySide: Side.Orange,
            roomSkill: PrivateBotSkill.Standard,
        },
    });
}

describe("the stage's presses on a mounted page", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("drops a Start pressed during a switch the room refuses, keeps the refusal, and sends a fresh Start", async () => {
        const { sent, senders } = makeSenders();
        const { result } = mount(senders);
        act(() => result.current.chooseSide(Side.Blue));
        act(() => result.current.start());
        expect(sent.map((each) => each.what)).toEqual(["side blue"]);
        await sent[0].answer(sideFull);
        expect(result.current.refusal).toBe(PrivateMatchRefusal.SideFull);
        expect(sent).toHaveLength(1);
        act(() => result.current.start());
        expect(sent.map((each) => each.what)).toEqual([
            "side blue",
            "start standard",
        ]);
        //  The refusal stays while the fresh Start waits, and the waiting
        //  line never takes its place.
        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(result.current.refusal).toBe(PrivateMatchRefusal.SideFull);
        await sent[1].answer(accepted);
        expect(result.current.refusal).toBeNull();
    });

    it("sends one of two presses made in one frame", () => {
        const { sent, senders } = makeSenders();
        const { result } = mount(senders);
        act(() => {
            result.current.start();
            result.current.back();
        });
        expect(sent.map((each) => each.what)).toEqual(["start standard"]);
    });

    it("shows a waiting line only after a quarter second", () => {
        const { senders } = makeSenders();
        const { result } = mount(senders);
        act(() => result.current.back());
        expect(result.current.pending).toBeNull();
        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(result.current.pending).toBe(StagePending.Back);
    });

    it("holds the gate after an accepted switch until the page draws the side", async () => {
        const { sent, senders } = makeSenders();
        const { result, rerender } = mount(senders);
        act(() => result.current.chooseSide(Side.Blue));
        await sent[0].answer(accepted);
        act(() => result.current.start());
        expect(sent).toHaveLength(1);
        rerender({
            senders,
            mySide: Side.Blue,
            roomSkill: PrivateBotSkill.Standard,
        });
        act(() => result.current.start());
        expect(sent.map((each) => each.what)).toEqual([
            "side blue",
            "start standard",
        ]);
    });

    it("sends no Start while a pick waits, and Start with the leader's latest pick once it is drawn (rounds 4, 5 and 8)", async () => {
        const { sent, senders } = makeSenders();
        const { result } = mount(senders);
        act(() => result.current.chooseSkill(PrivateBotSkill.Pro));
        act(() => result.current.chooseSkill(PrivateBotSkill.Rookie));
        expect(result.current.pickedSkill).toBe(PrivateBotSkill.Rookie);
        act(() => result.current.start());
        act(() => result.current.back());
        expect(sent.map((each) => each.what)).toEqual(["pick pro"]);
        await sent[0].answer(accepted);
        expect(sent[1].what).toBe("pick rookie");
        act(() => result.current.start());
        expect(sent).toHaveLength(2);
        await sent[1].answer(accepted);
        act(() => result.current.start());
        expect(sent.map((each) => each.what)).toEqual([
            "pick pro",
            "pick rookie",
            "start rookie",
        ]);
    });

    it("keeps a refusal through a pick the page sends by itself", async () => {
        const { sent, senders } = makeSenders();
        const { result } = mount(senders);
        act(() => result.current.chooseSide(Side.Blue));
        await sent[0].answer(sideFull);
        act(() => result.current.chooseSkill(PrivateBotSkill.Pro));
        act(() => result.current.chooseSkill(PrivateBotSkill.Rookie));
        await sent[1].answer(accepted);
        expect(sent[2].what).toBe("pick rookie");
        await sent[2].answer(accepted);
        expect(result.current.refusal).toBe(PrivateMatchRefusal.SideFull);
    });

    it("takes no pick while a press waits", () => {
        const { sent, senders } = makeSenders();
        const { result } = mount(senders);
        act(() => result.current.chooseSide(Side.Blue));
        act(() => result.current.chooseSkill(PrivateBotSkill.Pro));
        expect(sent.map((each) => each.what)).toEqual(["side blue"]);
    });

    it("clears the waiting line when the answer comes, so a refusal takes no waiting line's place", async () => {
        const { sent, senders } = makeSenders();
        const { result } = mount(senders);
        act(() => result.current.back());
        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(result.current.pending).toBe(StagePending.Back);
        await sent[0].answer({
            status: CommandStatus.Refused,
            reason: PrivateMatchRefusal.Busy,
        });
        expect(result.current.pending).toBeNull();
        expect(result.current.refusal).toBe(PrivateMatchRefusal.Busy);
    });

    it("opens after an accepted switch the page never draws, once its time ends", async () => {
        const { sent, senders } = makeSenders();
        const { result } = mount(senders);
        act(() => result.current.chooseSide(Side.Blue));
        await sent[0].answer(accepted);
        act(() => result.current.start());
        expect(sent).toHaveLength(1);
        act(() => {
            vi.advanceTimersByTime(2100);
        });
        act(() => result.current.start());
        expect(sent.map((each) => each.what)).toEqual([
            "side blue",
            "start standard",
        ]);
    });
});
