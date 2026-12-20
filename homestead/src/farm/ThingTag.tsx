import { Anchor, Panel, type Position } from "@spawnite/engine";
import type { ReactNode } from "react";

//  The kit's WorldTag keeps its plate inside the screen and off the HUD,
//  which a marker the player is led to wants. A thing's own label is the
//  thing's, so it stands on its point, is cut at the screen's edge and
//  passes under the HUD as the thing does, as Roblox's BillboardGui,
//  Unity's world-space canvas and Godot's Label3D leave a label.

/** What `ThingTag` takes. */
export interface ThingTagProps {
    /** Metres from its parent to the point it stands centred on. */
    position: Position;
    /** Classes on its plate. */
    className: string;
    children: ReactNode;
}

/** A thing's own label over the world, such as a crate's card or a
 *  sign's price, that leaves the screen with its thing and keeps off the
 *  other labels near it. */
export function ThingTag({ position, className, children }: ThingTagProps) {
    return (
        <group position={position}>
            <Panel anchor={Anchor.At} keepApart className={className}>
                {children}
            </Panel>
        </group>
    );
}
