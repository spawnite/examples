import { isMotionReduced, useSettings } from "@spawnite/engine";
import { m } from "motion/react";
import { useEffect, useRef } from "react";

/** How strongly the opening's veil hides the glade behind the title and
 *  the movement controls: the blur in pixels and the darkness laid over
 *  it, as the alpha of the soil brown. */
export const openingVeil = {
    blurPixels: 5,
    darkness: 0.3,
    /** Seconds the veil takes to come in, as the title or the controls
     *  grow. */
    inSeconds: 0.35,
    /** Seconds the veil takes to clear once either is dismissed, shorter
     *  than its coming in, so the world is back as the card shrinks. */
    outSeconds: 0.2,
};

const veiled = {
    backdropFilter: `blur(${openingVeil.blurPixels}px)`,
    backgroundColor: `rgb(20 12 6 / ${openingVeil.darkness})`,
};
const clear = {
    backdropFilter: "blur(0px)",
    backgroundColor: "rgb(20 12 6 / 0)",
};

/** The screen's mask layer, from which the hole is cut. */
const screenLayer = "linear-gradient(#000, #000)";

/** The hole's mask layer: a box of `width` by `height` with corners of
 *  `radius`, all in pixels. */
function drawHole(width: number, height: number, radius: number) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}"/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** The element the veil keeps clear, and whether its hole is round. */
export interface VeilHole {
    element: Element;
    isRound: boolean;
}

/** What `OpeningVeil` takes: the hole it keeps clear, read each frame. */
interface OpeningVeilProps {
    findHole: () => VeilHole | null;
}

//  The blur is the page's own backdrop-filter over the canvas, which
//  every browser the game runs in draws, so no render pass of its own.
/** Blurs and slightly darkens the whole screen behind the opening's
 *  title or controls, with a hole that follows the element `findHole`
 *  finds each frame, in its shape, so that element stays sharp. It takes no press. */
export function OpeningVeil({ findHole }: OpeningVeilProps) {
    const veilRef = useRef<HTMLDivElement>(null);
    const isReduced = isMotionReduced(useSettings());
    useEffect(() => {
        let frame = 0;
        const place = () => {
            frame = requestAnimationFrame(place);
            const veil = veilRef.current;
            if (!veil) return;
            const found = findHole();
            const hole = found?.element.getBoundingClientRect();
            if (!found || !hole || hole.width === 0) {
                veil.style.removeProperty("mask-image");
                return;
            }
            //  The hole is the element's own border box and corners, so
            //  the veil runs up to its border. A growing element's box is
            //  scaled, and its corners with it.
            const scale =
                found.element instanceof HTMLElement &&
                found.element.offsetWidth > 0
                    ? hole.width / found.element.offsetWidth
                    : 1;
            const radius = found.isRound
                ? Math.min(hole.width, hole.height) / 2
                : Math.min(
                      parseFloat(
                          getComputedStyle(found.element).borderTopLeftRadius,
                      ) * scale || 0,
                      Math.min(hole.width, hole.height) / 2,
                  );
            veil.style.setProperty(
                "mask-image",
                `${screenLayer}, ${drawHole(hole.width, hole.height, radius)}`,
            );
            veil.style.setProperty(
                "mask-size",
                `100% 100%, ${hole.width}px ${hole.height}px`,
            );
            veil.style.setProperty(
                "mask-position",
                `0 0, ${hole.left}px ${hole.top}px`,
            );
            veil.style.setProperty("mask-repeat", "no-repeat");
            veil.style.setProperty("mask-composite", "exclude");
        };
        place();
        return () => cancelAnimationFrame(frame);
    }, [findHole]);
    return (
        <m.div
            ref={veilRef}
            data-opening-veil
            aria-hidden
            className="fixed inset-0 z-40"
            style={{ pointerEvents: "none" }}
            initial={clear}
            animate={{
                ...veiled,
                transition: {
                    duration: isReduced ? 0 : openingVeil.inSeconds,
                    ease: "easeOut",
                },
            }}
            exit={{
                ...clear,
                transition: {
                    duration: isReduced ? 0 : openingVeil.outSeconds,
                    ease: "easeOut",
                },
            }}
        />
    );
}
