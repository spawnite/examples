// @vitest-environment node
import { stepSeconds } from "@spawnite/engine/core";
import { test } from "@spawnite/engine/testing";
import { use, useState } from "react";
import { describe, expect } from "vitest";
import { commitWrites, untilCommitted } from "./runInAct";

const flag = "IS_REACT_ACT_ENVIRONMENT";
const readFlag = (): unknown => Reflect.get(globalThis, flag);

let show: (isShown: boolean) => void = () => undefined;
const never = new Promise<void>(() => undefined);

/** Never commits, as a part whose file never loads. */
function Loading() {
    use(never);
    return null;
}

function Field() {
    const [isShown, setIsShown] = useState(false);
    show = setIsShown;
    return isShown ? <Loading /> : null;
}

describe("a test's wait for its scene", () => {
    test("ends once the step before it has committed, React's act flag back on", async ({
        scene,
    }) => {
        const field = await scene(Field);
        stepSeconds(field, 0.1);
        expect(readFlag()).toBe(false);
        await untilCommitted(field);
        expect(readFlag()).toBe(true);
    });

    test("opens its act before it first waits, so a write just before it draws there too", async ({
        scene,
    }) => {
        const field = await scene(Field);
        const order: string[] = [];
        const committed = commitWrites(field, () => order.push("write"));
        //  Where React draws what a test wrote just before the call.
        queueMicrotask(() => order.push("draw"));
        await committed;
        expect(order).toEqual(["write", "draw"]);
    });

    test("fails over an act flag that is off with nothing left to commit, and names it", async ({
        scene,
    }) => {
        const field = await scene(Field);
        Reflect.set(globalThis, flag, false);
        try {
            await expect(
                untilCommitted(field, { limitSeconds: 0.2 }),
            ).rejects.toThrow("left React's act flag off");
        } finally {
            Reflect.set(globalThis, flag, true);
        }
    });

    test("fails over a commit still pending at its limit, and names it", async ({
        scene,
    }) => {
        const field = await scene(Field);
        await expect(
            commitWrites(field, () => show(true), { limitSeconds: 0.2 }),
        ).rejects.toThrow("still has a commit pending");
    });
});
