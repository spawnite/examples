import { useEffect } from "react";
import { pixelifySans } from "@spawnite/assets/fonts";
import { useHeadless } from "@spawnite/engine";

/** The pixel face the damage numbers and the combo count are set in, by
 *  the family name their CSS gives. */
export const numberFace = "Pixelify Sans";

/** Preloads the face on mount, outside a headless world, which has no page. */
export function useNumberFace() {
    const headless = useHeadless();
    useEffect(() => {
        if (!headless) preloadNumberFace();
    }, [headless]);
}

/** Writes the face into the page once and starts its load, so the first
 *  number to show is already set in it. A failed load leaves the CSS's
 *  fallback face and says so. */
function preloadNumberFace() {
    if (document.querySelector("style[data-number-face]")) return;
    const element = document.createElement("style");
    element.dataset.numberFace = "";
    element.textContent = `@font-face { font-family: "${numberFace}"; src: url("${pixelifySans}") format("truetype"); font-weight: 400 700; }`;
    document.head.append(element);
    //  jsdom has no font set.
    document.fonts
        ?.load(`400 1em "${numberFace}"`)
        .catch((error: unknown) =>
            console.warn(
                `homestead: ${numberFace} did not load from ${pixelifySans}, so the numbers use the fallback face`,
                error,
            ),
        );
}
