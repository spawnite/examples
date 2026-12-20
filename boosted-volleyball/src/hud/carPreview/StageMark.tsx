import { useLayoutEffect } from "react";
import type { PreviewLook } from "./showroomLook";
import { commitStudioCar } from "./studioOpening";

/** Says that a stage with no car of its own, as a point effect's, is in the
 *  canvas. It mounts last, beside what it speaks for. */
export function StageMark({ look }: { look: PreviewLook }) {
    useLayoutEffect(() => commitStudioCar(look), [look]);
    return null;
}
