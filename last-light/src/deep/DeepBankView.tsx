import { useLoadingHold } from "@spawnite/engine";
import { useEffect, useState } from "react";
import type * as BankDraw from "./DeepBankDraw";

//  The bank's material is in `DeepBankDraw`, out of the first load with
//  three's WebGPU build and its node library.

/** The bank's drawing code once it has landed. */
let landed: typeof BankDraw | undefined;
let loading: Promise<typeof BankDraw> | undefined;

/** Fetches the bank's drawing code, once a page. */
export function loadBankDraw() {
    loading ??= import("./DeepBankDraw").then((draw) => (landed = draw));
    return loading;
}

/** The bank's drawing code did not load, so this page cannot draw the
 *  bank every other page draws, and it stops on the game's failure
 *  screen, whose button reloads the page: a browser keeps a failed
 *  import's answer for the page's life, so only a reload tries it again. */
export class DeepBankLoadError extends Error {
    constructor(cause: unknown) {
        super(
            "The Deep's fog bank could not load its code. Reload the page to try again.",
            { cause },
        );
        this.name = "DeepBankLoadError";
    }
}

/** The bank of the burn's smoke along the Deep's line, as a camera in the
 *  valley sees it. The page's loading screen holds till its code lands,
 *  so the first frame shows the bank and it never draws in late. */
export function DeepBankView() {
    const [draw, setDraw] = useState(landed);
    const [failure, setFailure] = useState<unknown>();
    useEffect(() => {
        let isMounted = true;
        loadBankDraw().then(
            (loaded) => isMounted && setDraw(loaded),
            (error: unknown) => isMounted && setFailure(error),
        );
        return () => {
            isMounted = false;
        };
    }, []);
    useLoadingHold("the Deep's fog bank", !draw);
    if (failure !== undefined) throw new DeepBankLoadError(failure);
    if (!draw) return null;
    return <draw.DeepBankDraw />;
}
