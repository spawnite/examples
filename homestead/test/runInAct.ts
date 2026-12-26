import { performance } from "node:perf_hooks";
import { clearTimeout, setImmediate, setTimeout } from "node:timers";
import type { MountedScene } from "@spawnite/engine/core";
import { settleHeadlessScene } from "@spawnite/engine/testing";
import { act } from "react";

/** Runs `work`, writes a test makes by hand on a mounted scene, such as a
 *  join or a trait's set, inside React's act, so React draws what they
 *  change before it returns and prints no act warning. A step just before
 *  holds React's act flag off until its own renders have drawn. An act
 *  warns under that hold, and the writes warn of nothing, so `work` then
 *  runs as it is. */
export function runInAct<Result>(work: () => Result): Result {
    if (Reflect.get(globalThis, "IS_REACT_ACT_ENVIRONMENT") !== true)
        return work();
    let made: { result: Result } | undefined;
    act(() => {
        made = { result: work() };
    });
    if (!made) throw new Error("React's act ran no work");
    return made.result;
}

/** How a wait for a scene ends where the scene never draws. */
interface WaitOptions {
    /** The real seconds the wait may take before it fails its test. */
    limitSeconds?: number;
}

/** Whether React's act flag is off, as a step of a mounted scene holds it
 *  until its renders commit. */
const isActFlagOff = () =>
    Reflect.get(globalThis, "IS_REACT_ACT_ENVIRONMENT") === false;

/** Runs `work` on `mounted`, writes a test makes by hand and any step beside
 *  them, and waits until all it changed has drawn and React's act flag is
 *  back on. The scene hears of a write a turn after it, such as the clock's
 *  hour, so a test that awaits anything before its next step writes here. */
export async function commitWrites(
    mounted: MountedScene,
    work: () => unknown = () => undefined,
    { limitSeconds = 20 }: WaitOptions = {},
) {
    //  ponytail: past the limit the test fails, and React's act stays open
    //  under the wait, so a later settle in the file fails too. An engine
    //  settle that can be cancelled would close it.
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            reject(
                new Error(
                    `The mounted scene still has a commit pending after ${limitSeconds} s: a part of it waits on something that never loads.`,
                ),
            );
        }, limitSeconds * 1000);
    });
    const run = async () => {
        await work();
    };
    const settle = async () => {
        if (isActFlagOff()) {
            await settleHeadlessScene(mounted, run);
            return;
        }
        //  The settle waits a turn before its own act, and a write made
        //  just before this call would draw in that turn, outside it.
        await act(run);
        await settleHeadlessScene(mounted);
    };
    try {
        await Promise.race([settle(), late]);
    } finally {
        clearTimeout(timer);
    }
    //  The step's hold of the flag ends some turns after its last commit.
    const until = performance.now() + limitSeconds * 1000;
    while (isActFlagOff()) {
        if (performance.now() > until)
            throw new Error(
                "The mounted scene has no commit pending, and something left React's act flag off: a test that turns the flag off turns it back on, and a view mounts and unmounts once the step before it has committed.",
            );
        await new Promise((resolve) => setImmediate(resolve));
    }
}

/** Waits until the steps of `mounted` before it have committed. React warns
 *  of an act, or a second view's mount, that starts before then. */
export async function untilCommitted(
    mounted: MountedScene,
    options?: WaitOptions,
) {
    if (isActFlagOff()) await commitWrites(mounted, undefined, options);
}
