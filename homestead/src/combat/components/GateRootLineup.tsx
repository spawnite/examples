import { create } from "zustand";
import type { GateRootVariant } from "../gateRoot";
import { GateRoot } from "./GateRoot";

/** One Gate Root of the lineup: its kind and where it stands. */
export interface LineupPlace {
    variant: GateRootVariant;
    position: [number, number, number];
}

/** The Gate Roots a tester lined up, which a devtools action fills and
 *  no shipped scene starts with. */
export const gateRootLineup = create<{ places: LineupPlace[] }>(() => ({
    places: [],
}));

/** Every Gate Root the lineup holds, each at its place. */
export function GateRootLineup() {
    const places = gateRootLineup((state) => state.places);
    return places.map(({ variant, position }) => (
        <GateRoot
            key={`${variant} ${position.join()}`}
            variant={variant}
            position={position}
        />
    ));
}
