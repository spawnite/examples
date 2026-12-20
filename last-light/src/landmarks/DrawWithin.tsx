import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Object3D, type Group, type LOD } from "three";

/** What `DrawWithin` takes. */
export interface DrawWithinProps {
    /** Metres from the camera within which `children` draw. */
    reach: number;
    children: ReactNode;
}

//  three's `LOD` with an empty level at `reach`: a plain mesh, such as an
//  ember's bead, draws only where a player can see it, as an
//  `<InstancedModel>`'s `cullDistance` does for its copies, and pops,
//  so it holds only what stands a few pixels or less at `reach`.
/** Draws `children` only while the camera stands within `reach` metres of
 *  where this stands. */
export function DrawWithin({ reach, children }: DrawWithinProps) {
    const level = useRef<LOD>(null);
    const near = useRef<Group>(null);
    useLayoutEffect(() => {
        const lod = level.current;
        const held = near.current;
        if (!lod || !held) return;
        const none = new Object3D();
        //  Hidden until the camera first passes `reach`, so the hold reads
        //  from the near level on the first frame.
        none.visible = false;
        lod.addLevel(held, 0);
        //  Back in only a tenth inside `reach`, as the engine's cull holds
        //  a tenth past its own, so a camera hovering there never blinks it.
        lod.addLevel(none, reach, 0.1);
        return () => {
            lod.levels.length = 0;
            lod.remove(none);
            held.visible = true;
        };
    }, [reach]);
    return (
        <lOD ref={level}>
            <group ref={near}>{children}</group>
        </lOD>
    );
}
