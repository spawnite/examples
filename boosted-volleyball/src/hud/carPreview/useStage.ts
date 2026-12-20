import { useEffect, useState } from "react";
import { BodyFile, usePreviewFile } from "./bodyFiles";
import type { PreviewLook } from "./showroomLook";
import type { ShowroomSetup } from "./showroomSetup";
import { cancelStudioChange, changeStudio } from "./studioOpening";

/** What a page asks the studio to show. */
export interface StageRequest {
    setup: ShowroomSetup;
    look: PreviewLook;
}

/** What the studio draws: the car's look, or its set alone while the car's
 *  file is on the way. */
export interface Stage extends StageRequest {
    hasCar: boolean;
}

/** How long a late file leaves the car before it on the stage. Past it the
 *  page names another car, so the old one would pass for it. */
const clearStageMs = 250;

/** The stage for what the page asks. The same car changes at once. Another
 *  car brings its own set, so both stay as they are until its file is here
 *  and the engine has built all of it. */
export function useStage({ setup, look }: StageRequest): Stage {
    const file = usePreviewFile(look.bodyKey);
    const isReady = setup.isEffect || file === BodyFile.Ready;
    const [drawn, setDrawn] = useState<Stage>({
        setup,
        look,
        hasCar: isReady,
    });
    const isSameCar =
        drawn.hasCar &&
        drawn.look.bodyKey === look.bodyKey &&
        drawn.setup.studio === setup.studio;
    // The drawn car follows the page, so what a change holds on the screen is
    // the car as it last stood.
    if (isSameCar && (drawn.look !== look || drawn.setup !== setup))
        setDrawn({ setup, look, hasCar: true });
    useEffect(() => {
        if (isSameCar) return;
        if (isReady)
            return changeStudio(() => setDrawn({ setup, look, hasCar: true }));
        if (!drawn.hasCar) return;
        const timer = window.setTimeout(
            () => setDrawn((stage) => ({ ...stage, hasCar: false })),
            clearStageMs,
        );
        return () => window.clearTimeout(timer);
    }, [isSameCar, isReady, setup, look, drawn.hasCar]);
    useEffect(() => cancelStudioChange, []);
    return drawn;
}
