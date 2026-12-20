import type { PropsWithChildren } from "react";
import { InCanvas, Views } from "@spawnite/engine";
import { QuickHud } from "./QuickHud";
import { QuickPresses } from "./QuickPresses";

/** The quick use plugin's component, beside the game's own children. */
export function QuickUseView({ children }: PropsWithChildren) {
    return (
        <>
            {children}
            <Views>
                <QuickHud />
            </Views>
            <InCanvas>
                <Views>
                    <QuickPresses />
                </Views>
            </InCanvas>
        </>
    );
}
