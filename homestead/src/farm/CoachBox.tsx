import { m } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";

/** What `CoachBox` takes: the element it follows, found each frame, and
 *  what it draws over it. */
interface CoachBoxProps {
    findTarget: () => Element | null;
    children: ReactNode;
}

/** How far the box stands out from its element, in pixels. */
const boxOutset = 6;

/** A box that follows a HUD element each frame, as the kit's `HudMarker`
 *  rings one, for what a coach draws on or beside it, such as the move
 *  stick's ghost knob or the bag's line. It takes no press, so a thumb
 *  reaches the element under it, and hides while the element is off the
 *  page. What it holds is read as it stands, so a picture alone hides
 *  itself. */
export function CoachBox({ findTarget, children }: CoachBoxProps) {
    const boxRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let frame = 0;
        const place = () => {
            frame = requestAnimationFrame(place);
            const box = boxRef.current;
            if (!box) return;
            const target = findTarget()?.getBoundingClientRect();
            if (!target || target.width === 0) {
                box.style.display = "none";
                return;
            }
            box.style.display = "block";
            box.style.transform = `translate(${target.left - boxOutset}px, ${target.top - boxOutset}px)`;
            box.style.width = `${target.width + boxOutset * 2}px`;
            box.style.height = `${target.height + boxOutset * 2}px`;
        };
        place();
        return () => cancelAnimationFrame(frame);
    }, [findTarget]);
    //  Fixed to the viewport, where the element's box is measured, over
    //  the veil, as `HudMarker` stands.
    return (
        <m.div
            ref={boxRef}
            className="fixed top-0 left-0 z-50"
            style={{ display: "none", pointerEvents: "none" }}
        >
            {children}
        </m.div>
    );
}
