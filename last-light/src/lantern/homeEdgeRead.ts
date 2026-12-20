import { postClearMetres } from "../home/rules";
import { readLightRadius, type LanternLevel } from "./lantern";

//  Where a home's light ends, for the home's members: a line a few screen
//  pixels wide on the ground, the same width from inside or outside the
//  light and at any distance, so it never reads as a band near the camera.
//  Faint by day, so a member building in the light sees where it ends, and
//  gone as the lamp's light rises, where the light's own edge on the
//  ground takes over; faint at every hour while the light is out. Drawn, not lit: one line, one draw, no light and no
//  shadow. Rust's and Valheim's build areas show their edge while a build
//  tool is out (from memory); this one stands faint all day, since the
//  light is the home. With the hammer out the line brightens at every hour,
//  and a small red ring marks the post while it is what refuses the piece
//  aimed. Provisional look values, for the play check.

/** The edge's look: its colour, screen pixels across, and how much of it
 *  shows by day. */
export const homeEdgeLook = {
    color: "#f3d9a8",
    lineWidth: 2,
    opacity: 0.25,
} as const;

/** Points round the edge: about 60 cm apart at a level-7 home's 19 m, so
 *  the line keeps to the ground between them. */
export const homeEdgePoints = 192;

/** Metres the line stands over the ground, so the ground never hides it. */
export const homeEdgeLift = 0.06;

/** The edge's look with the hammer out, and the ring at the post while
 *  the post is what refuses the piece aimed: the refusal's red, thin, so
 *  the ghost still leads. */
export const buildingEdgeLook = {
    edge: { lineWidth: 3, opacity: 0.75 },
    refusingRing: { color: "#ff4a2e", lineWidth: 3, opacity: 0.9 },
} as const;

/** A line drawn on the ground round the lantern's foot. */
export interface EdgeRing {
    radius: number;
    color: string;
    lineWidth: number;
    opacity: number;
}

/** The edge one player sees round one home, or null for none. */
export interface HomeEdge extends EdgeRing {
    /** Whether the hammer is out, which keeps the line whole at night. */
    isBuilding: boolean;
    /** The ring at the post, drawn while the post refuses the piece
     *  aimed, or null. */
    postRing: EdgeRing | null;
}

/** The edge `playerId` sees round a home of `members` at `level`: at its
 *  light's radius for a member, none for anyone else, brighter while
 *  `isBuilding`, with the post's ring while `isRingRefusing`, the post
 *  being what refuses the piece aimed. */
export function readHomeEdge({
    members,
    level,
    playerId,
    isBuilding = false,
    isRingRefusing = false,
}: {
    members: readonly string[];
    level: LanternLevel;
    playerId: string;
    isBuilding?: boolean;
    isRingRefusing?: boolean;
}): HomeEdge | null {
    if (playerId === "" || !members.includes(playerId)) return null;
    const radius = readLightRadius(level);
    if (!isBuilding)
        return { radius, ...homeEdgeLook, isBuilding, postRing: null };
    return {
        radius,
        ...homeEdgeLook,
        ...buildingEdgeLook.edge,
        isBuilding,
        postRing: isRingRefusing
            ? { radius: postClearMetres, ...buildingEdgeLook.refusingRing }
            : null,
    };
}

/** How much of the edge shows at the lamp share `lampShare`: its day
 *  opacity by day, none once the lamp throws its whole light. Whole at
 *  every hour where the home's light is out, `isPooled` false, since no
 *  pool's edge stands in for it. */
export const readHomeEdgeOpacity = (
    opacity: number,
    lampShare: number,
    isPooled = true,
) => opacity * (1 - (isPooled ? lampShare : 0));

/** How much of `edge` shows on a frame at the lamp share `lampShare`:
 *  its building look at every hour while the hammer is out, the line a
 *  piece may not cross, and otherwise its fade by the lamp's light. */
export const readHomeEdgeFrameOpacity = (
    edge: HomeEdge,
    lampShare: number,
    isPooled: boolean,
) =>
    edge.isBuilding
        ? edge.opacity
        : readHomeEdgeOpacity(edge.opacity, lampShare, isPooled);

/** The edge's points round `center` at `radius`, each on the ground
 *  `readHeightAt` reads, `homeEdgeLift` over it, relative to the center,
 *  closed by the first point again. */
export function layHomeEdge(
    center: { x: number; y: number; z: number },
    radius: number,
    readHeightAt: (at: { x: number; z: number }) => number,
): [number, number, number][] {
    const points: [number, number, number][] = [];
    for (let index = 0; index <= homeEdgePoints; index++) {
        const angle = ((index % homeEdgePoints) / homeEdgePoints) * Math.PI * 2;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        const height = readHeightAt({ x: center.x + x, z: center.z + z });
        points.push([x, height - center.y + homeEdgeLift, z]);
    }
    return points;
}
